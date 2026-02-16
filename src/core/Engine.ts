import * as THREE from 'three';
import { RTSCamera } from './RTSCamera';
import { SceneSetup } from './SceneSetup';
import { TerrainManager } from '@/terrain/TerrainManager';
import { TelemetryData } from '@/replay/TelemetryData';
import { PlaybackEngine } from '@/replay/PlaybackEngine';
import { SessionManager } from '@/replay/SessionManager';
import { generateAllSessions, EXCAVATOR_POS } from '@/replay/SampleData';
import { UIManager } from '@/ui/UIManager';
import { QualitySettings } from '@/ui/SettingsPanel';
import { ZoneRenderer } from '@/zones/ZoneRenderer';
import { Excavator } from '@/vehicles/Excavator';

export class Engine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: RTSCamera;
  private clock: THREE.Clock;
  private container: HTMLElement;
  private animationFrameId: number | null = null;

  private terrain: TerrainManager;
  private playback: PlaybackEngine;
  private sessionManager: SessionManager;
  private grid: THREE.GridHelper;
  private zoneRenderer: ZoneRenderer;
  private excavator!: Excavator;
  private ui: UIManager;

  // Raycasting for vehicle selection
  private raycaster = new THREE.Raycaster();
  private mouseNDC = new THREE.Vector2();

  // Drag-box selection
  private selectionBox: HTMLDivElement;
  private dragStart: { x: number; y: number } | null = null;
  private isDragging = false;
  private static readonly DRAG_THRESHOLD = 5;

  // Pre-allocated for camera focus tracking
  private readonly cameraTarget = new THREE.Vector3();

  // Pre-allocated for screen projection
  private readonly projVec = new THREE.Vector3();

  // Track last frame index for seek-backward detection
  private lastGlobalFrameIndex = -1;

  constructor(container: HTMLElement) {
    this.container = container;
    this.clock = new THREE.Clock();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    // Scene
    this.scene = new THREE.Scene();
    SceneSetup.init(this.scene);

    // Grid (toggled via data layers)
    this.grid = new THREE.GridHelper(500, 100, 0x666666, 0x444444);
    this.grid.position.y = 0.05;
    (this.grid.material as THREE.Material).opacity = 0.25;
    (this.grid.material as THREE.Material).transparent = true;
    this.grid.visible = false;
    this.scene.add(this.grid);

    // Camera
    this.camera = new RTSCamera(container, this.renderer.domElement);

    // Terrain
    this.terrain = new TerrainManager(this.scene);

    // Session manager
    this.sessionManager = new SessionManager(this.scene, (x, z) => this.terrain.getHeightAt(x, z));
    this.loadSessions();

    // Zones
    this.zoneRenderer = new ZoneRenderer((x, z) => this.terrain.getHeightAt(x, z));
    this.scene.add(this.zoneRenderer.group);

    // Playback
    this.playback = new PlaybackEngine();

    const maxDuration = this.sessionManager.getMaxDuration();
    const dummyTelemetry = TelemetryData.fromJSON({
      metadata: { vehicle: '', site: '', date: '' },
      frames: [
        { t: 0, pos: [0, 0, 0], rot: [0, 0, 0, 1], speed: 0, steer: 0 },
        { t: maxDuration, pos: [0, 0, 0], rot: [0, 0, 0, 1], speed: 0, steer: 0 },
      ],
    });
    this.playback.load(dummyTelemetry);
    this.playback.play();

    // Reset traces on seek backward
    this.playback.onEvent((e) => {
      if (e.type === 'timeUpdate' && e.time !== undefined) {
        const currentFrameApprox = Math.floor(e.time * 30);
        if (currentFrameApprox < this.lastGlobalFrameIndex) {
          this.sessionManager.resetTraces();
        }
        this.lastGlobalFrameIndex = currentFrameApprox;
      }
    });

    // UI
    this.ui = new UIManager(container, {
      playback: this.playback,
      sessionManager: this.sessionManager,
      camera: this.camera.camera,
      getTerrainHeight: (x, z) => this.terrain.getHeightAt(x, z),
      onMinimapClick: (wx, wz) => this.camera.panTo(wx, wz),
      onSettingsChange: this.applySettings,
      onLayerToggle: this.onLayerToggle,
    });

    // Drag-box selection rectangle
    this.selectionBox = document.createElement('div');
    this.selectionBox.className = 'selection-box';
    container.appendChild(this.selectionBox);

    // Mouse events for drag-box / click-to-select
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    this.renderer.domElement.addEventListener('dblclick', this.onDoubleClick);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);

    // Keyboard shortcut for playback
    window.addEventListener('keydown', this.onPlaybackKey);

    // Resize handling
    window.addEventListener('resize', this.onResize);
  }

  private loadSessions(): void {
    const result = generateAllSessions();
    for (const def of result.sessions) {
      this.sessionManager.addSession(def);
    }

    // Excavator at the loading zone
    const heading = Math.atan2(
      -((-57) - EXCAVATOR_POS[0]), // LOADING_SPOT x
      -((-50) - EXCAVATOR_POS[1]), // LOADING_SPOT z
    );
    this.excavator = new Excavator(
      EXCAVATOR_POS,
      heading,
      (x, z) => this.terrain.getHeightAt(x, z),
    );
    this.excavator.setSchedule(result.loadingSchedule);
    this.scene.add(this.excavator.group);
  }

  start(): void {
    this.clock.start();
    this.tick();
  }

  private tick = (): void => {
    this.animationFrameId = requestAnimationFrame(this.tick);

    const delta = this.clock.getDelta();

    // Advance playback time
    this.playback.update(delta);
    const time = this.playback.time;

    // Update all sessions at current time
    this.sessionManager.update(time, (x, z) => this.terrain.getHeightAt(x, z));

    // Update excavator animation
    this.excavator.update(time);

    // Update terrain chunks around camera
    this.camera.camera.getWorldDirection(this.cameraTarget);
    this.terrain.update(
      this.camera.camera.position.x,
      this.camera.camera.position.z,
    );

    // Update camera
    this.camera.update(delta);

    // Update UI
    this.ui.update();

    this.renderer.render(this.scene, this.camera.camera);
  };

  /** Start of potential drag or click */
  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    e.preventDefault(); // prevent native image/canvas drag
    this.dragStart = { x: e.clientX, y: e.clientY };
    this.isDragging = false;
  };

  /** Draw selection rectangle while dragging */
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.dragStart) return;

    const dx = e.clientX - this.dragStart.x;
    const dy = e.clientY - this.dragStart.y;

    if (!this.isDragging) {
      if (Math.abs(dx) < Engine.DRAG_THRESHOLD && Math.abs(dy) < Engine.DRAG_THRESHOLD) return;
      this.isDragging = true;
      this.selectionBox.style.display = 'block';
    }

    const rect = this.container.getBoundingClientRect();
    const x1 = Math.min(this.dragStart.x, e.clientX) - rect.left;
    const y1 = Math.min(this.dragStart.y, e.clientY) - rect.top;
    const w = Math.abs(dx);
    const h = Math.abs(dy);

    this.selectionBox.style.left = x1 + 'px';
    this.selectionBox.style.top = y1 + 'px';
    this.selectionBox.style.width = w + 'px';
    this.selectionBox.style.height = h + 'px';
  };

  /** Complete drag-box or single click */
  private onMouseUp = (e: MouseEvent): void => {
    if (e.button !== 0 || !this.dragStart) return;

    if (this.isDragging) {
      this.finishDragSelect(e);
    } else {
      this.finishClickSelect(e);
    }

    this.dragStart = null;
    this.isDragging = false;
    this.selectionBox.style.display = 'none';
  };

  /** Select trucks whose screen positions fall inside the drag rectangle */
  private finishDragSelect(e: MouseEvent): void {
    const rect = this.container.getBoundingClientRect();
    const x1 = Math.min(this.dragStart!.x, e.clientX) - rect.left;
    const y1 = Math.min(this.dragStart!.y, e.clientY) - rect.top;
    const x2 = Math.max(this.dragStart!.x, e.clientX) - rect.left;
    const y2 = Math.max(this.dragStart!.y, e.clientY) - rect.top;

    const selected: string[] = [];
    const cam = this.camera.camera;

    for (let i = 0; i < this.sessionManager.sessions.length; i++) {
      const s = this.sessionManager.sessions[i];
      if (!s.enabled) continue;

      // Get truck world position
      s.truck.group.getWorldPosition(this.projVec);

      // Project to screen coordinates
      this.projVec.project(cam);

      // NDC to pixel
      const sx = (this.projVec.x * 0.5 + 0.5) * rect.width;
      const sy = (-this.projVec.y * 0.5 + 0.5) * rect.height;

      // Check if behind camera
      if (this.projVec.z > 1) continue;

      if (sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) {
        selected.push(s.id);
      }
    }

    if (selected.length > 0) {
      this.sessionManager.selectMultiple(selected);
    } else {
      this.sessionManager.select(null);
    }
  }

  /** Raycast click on canvas to select a single truck */
  private finishClickSelect(e: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouseNDC, this.camera.camera);

    const truckObjects: THREE.Object3D[] = [];
    for (let i = 0; i < this.sessionManager.sessions.length; i++) {
      const s = this.sessionManager.sessions[i];
      if (s.enabled) {
        s.truck.group.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            truckObjects.push(child);
          }
        });
      }
    }

    const intersects = this.raycaster.intersectObjects(truckObjects, false);
    if (intersects.length > 0) {
      const hit = intersects[0].object;
      const session = this.sessionManager.findSessionByObject(hit);
      if (session) {
        if (e.ctrlKey || e.metaKey) {
          this.sessionManager.toggleSelect(session.id);
        } else {
          this.sessionManager.select(session.id);
        }
      }
    } else {
      this.sessionManager.select(null);
    }
  };

  /** Double-click on a truck to enter ego/follow mode */
  private onDoubleClick = (e: MouseEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouseNDC, this.camera.camera);

    const truckObjects: THREE.Object3D[] = [];
    for (let i = 0; i < this.sessionManager.sessions.length; i++) {
      const s = this.sessionManager.sessions[i];
      if (s.enabled) {
        s.truck.group.traverse((child) => {
          if (child instanceof THREE.Mesh) truckObjects.push(child);
        });
      }
    }

    const intersects = this.raycaster.intersectObjects(truckObjects, false);
    if (intersects.length > 0) {
      const session = this.sessionManager.findSessionByObject(intersects[0].object);
      if (session) {
        this.sessionManager.select(session.id);
        this.camera.startFollow(session.truck.group);
      }
    }
  };

  private applySettings = (settings: QualitySettings): void => {
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.setPixelRatio(settings.pixelRatio);
  };

  private onLayerToggle = (layer: string, visible: boolean): void => {
    switch (layer) {
      case 'pathTrace':
        this.sessionManager.setPathTracesVisible(visible);
        break;
      case 'plannedPath':
        this.sessionManager.setPlannedPathsVisible(visible);
        break;
      case 'zones':
        this.zoneRenderer.group.visible = visible;
        break;
      case 'grid':
        this.grid.visible = visible;
        break;
      case 'waypoints':
        break;
      case 'sensors':
        break;
    }
  };

  private onResize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.resize(width, height);
    this.renderer.setSize(width, height);
  };

  private onPlaybackKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        this.playback.togglePlayPause();
        break;
      case 'BracketRight':
        this.playback.setSpeed(this.playback.speed * 1.5);
        break;
      case 'BracketLeft':
        this.playback.setSpeed(this.playback.speed / 1.5);
        break;
      case 'Home':
        this.playback.seek(0);
        break;
      case 'End':
        this.playback.seek(this.playback.duration);
        break;
    }
  };

  dispose(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
    }
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClick);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('resize', this.onResize);
    this.selectionBox.remove();
    window.removeEventListener('keydown', this.onPlaybackKey);
    this.ui.dispose();
    this.camera.dispose();
    this.terrain.dispose();
    this.zoneRenderer.dispose();
    this.excavator.dispose();
    this.sessionManager.dispose();
    this.renderer.dispose();
    this.container.removeChild(this.renderer.domElement);
  }
}
