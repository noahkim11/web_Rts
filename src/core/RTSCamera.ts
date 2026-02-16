import * as THREE from 'three';

/**
 * RTS-style camera with:
 * - Middle mouse drag to pan
 * - Right mouse drag to rotate (orbit)
 * - Scroll wheel to zoom
 * - Keyboard: WASD/arrow keys to pan, Q/E to rotate
 * - Top-down toggle (T key)
 */

interface CameraState {
  target: THREE.Vector3;
  spherical: THREE.Spherical;
  targetSpherical: THREE.Spherical;
  targetPosition: THREE.Vector3;
}

const ZOOM_SPEED = 0.08;
const PAN_SPEED = 0.8;
const ROTATE_SPEED = 0.005;
const KEY_PAN_SPEED = 50;
const KEY_ROTATE_SPEED = 2.0;
const LERP_FACTOR = 8;
const MIN_DISTANCE = 5;
const MAX_DISTANCE = 300;
const MIN_POLAR = 0.1;
const MAX_POLAR = Math.PI / 2 - 0.05;

export class RTSCamera {
  readonly camera: THREE.PerspectiveCamera;
  private state: CameraState;
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;

  // Input tracking — pre-allocated to avoid GC
  private keys: Set<string> = new Set();
  private isMiddleDown = false;
  private isRightDown = false;
  private prevMouseX = 0;
  private prevMouseY = 0;

  // Reusable vectors — avoid allocation in update loop
  private readonly panOffset = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  // Follow mode
  private followTarget: THREE.Object3D | null = null;
  private followLerp = 0; // 0 = free, 1 = fully locked
  private readonly followLocalOffset = new THREE.Vector3(0, 4.0, -1.0);
  private readonly followLookAhead = new THREE.Vector3(0, 2.5, 18);
  private readonly followWorldPos = new THREE.Vector3();
  private readonly followWorldLook = new THREE.Vector3();
  private onFollowChange: (() => void) | null = null;

  constructor(container: HTMLElement, canvas: HTMLCanvasElement) {
    this.container = container;
    this.canvas = canvas;

    this.camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / container.clientHeight,
      0.1,
      1000,
    );

    // Initial position: looking at origin from above at an angle
    this.state = {
      target: new THREE.Vector3(0, 0, 0),
      spherical: new THREE.Spherical(60, Math.PI / 4, Math.PI / 4),
      targetSpherical: new THREE.Spherical(60, Math.PI / 4, Math.PI / 4),
      targetPosition: new THREE.Vector3(0, 0, 0),
    };

    this.applySpherical();

    // Bind events
    canvas.addEventListener('mousedown', this.onMouseDown);
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  update(delta: number): void {
    // Follow mode
    if (this.followTarget) {
      this.followLerp = Math.min(1, this.followLerp + delta * 3);
      const t = smoothstep(this.followLerp);

      // Compute world-space camera position and look-at from truck's local space
      this.followWorldPos.copy(this.followLocalOffset);
      this.followTarget.localToWorld(this.followWorldPos);
      this.followWorldLook.copy(this.followLookAhead);
      this.followTarget.localToWorld(this.followWorldLook);

      // Lerp camera toward follow position
      this.camera.position.lerp(this.followWorldPos, t);
      // Blend look-at: interpolate target point then look at it
      this.state.target.lerp(this.followWorldLook, t);
      this.camera.lookAt(this.state.target);
      return;
    }

    // Transition out of follow mode
    if (this.followLerp > 0) {
      this.followLerp = Math.max(0, this.followLerp - delta * 4);
    }

    const lerpT = 1 - Math.exp(-LERP_FACTOR * delta);

    // Keyboard panning
    this.handleKeyboard(delta);

    // Smooth interpolation toward targets
    this.state.spherical.radius = THREE.MathUtils.lerp(
      this.state.spherical.radius,
      this.state.targetSpherical.radius,
      lerpT,
    );
    this.state.spherical.phi = THREE.MathUtils.lerp(
      this.state.spherical.phi,
      this.state.targetSpherical.phi,
      lerpT,
    );
    this.state.spherical.theta = THREE.MathUtils.lerp(
      this.state.spherical.theta,
      this.state.targetSpherical.theta,
      lerpT,
    );
    this.state.target.lerp(this.state.targetPosition, lerpT);

    this.applySpherical();
  }

  /** Pan the camera to look at a world XZ position (smooth lerp) */
  panTo(worldX: number, worldZ: number): void {
    this.stopFollow();
    this.state.targetPosition.set(worldX, 0, worldZ);
  }

  /** Get the current camera look-at target */
  get target(): THREE.Vector3 {
    return this.state.target;
  }

  /** Enter ego/follow mode: camera locks above the target's cab */
  startFollow(target: THREE.Object3D): void {
    this.followTarget = target;
    this.followLerp = 0;
    if (this.onFollowChange) this.onFollowChange();
  }

  /** Exit follow mode, returning to free RTS camera */
  stopFollow(): void {
    if (!this.followTarget) return;
    this.followTarget = null;
    // Seed RTS state from current camera position so there's no jump
    this.state.targetPosition.copy(this.state.target);
    const offset = this.camera.position.clone().sub(this.state.target);
    this.state.spherical.setFromVector3(offset);
    this.state.targetSpherical.copy(this.state.spherical);
    if (this.onFollowChange) this.onFollowChange();
  }

  get isFollowing(): boolean {
    return this.followTarget !== null;
  }

  /** Register a callback for follow mode changes */
  setFollowChangeCallback(cb: () => void): void {
    this.onFollowChange = cb;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  private applySpherical(): void {
    this.camera.position.setFromSpherical(this.state.spherical).add(this.state.target);
    this.camera.lookAt(this.state.target);
  }

  private handleKeyboard(delta: number): void {
    // Calculate camera-relative directions on XZ plane
    this.forward
      .set(0, 0, -1)
      .applyQuaternion(this.camera.quaternion)
      .setY(0)
      .normalize();
    this.right.crossVectors(this.forward, THREE.Object3D.DEFAULT_UP).normalize();

    const speed = KEY_PAN_SPEED * delta * (this.state.spherical.radius / 60);
    this.panOffset.set(0, 0, 0);

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.panOffset.add(this.forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown'))
      this.panOffset.sub(this.forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.panOffset.add(this.right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.panOffset.sub(this.right);

    if (this.panOffset.lengthSq() > 0) {
      this.panOffset.normalize().multiplyScalar(speed);
      this.state.targetPosition.add(this.panOffset);
    }

    // Q/E for orbit rotation
    if (this.keys.has('KeyQ'))
      this.state.targetSpherical.theta -= KEY_ROTATE_SPEED * delta;
    if (this.keys.has('KeyE'))
      this.state.targetSpherical.theta += KEY_ROTATE_SPEED * delta;
  }

  // --- Event handlers ---

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 1) {
      this.isMiddleDown = true;
      if (this.followTarget) this.stopFollow();
    } else if (e.button === 2) {
      this.isRightDown = true;
      if (this.followTarget) this.stopFollow();
    }
    this.prevMouseX = e.clientX;
    this.prevMouseY = e.clientY;
  };

  private onMouseMove = (e: MouseEvent): void => {
    const dx = e.clientX - this.prevMouseX;
    const dy = e.clientY - this.prevMouseY;
    this.prevMouseX = e.clientX;
    this.prevMouseY = e.clientY;

    if (this.isMiddleDown) {
      // Pan
      const scale = PAN_SPEED * (this.state.spherical.radius / 60);
      this.forward
        .set(0, 0, -1)
        .applyQuaternion(this.camera.quaternion)
        .setY(0)
        .normalize();
      this.right.crossVectors(this.forward, THREE.Object3D.DEFAULT_UP).normalize();

      this.state.targetPosition.addScaledVector(this.right, -dx * scale * 0.1);
      this.state.targetPosition.addScaledVector(this.forward, dy * scale * 0.1);
    }

    if (this.isRightDown) {
      // Orbit
      this.state.targetSpherical.theta -= dx * ROTATE_SPEED;
      this.state.targetSpherical.phi = THREE.MathUtils.clamp(
        this.state.targetSpherical.phi + dy * ROTATE_SPEED,
        MIN_POLAR,
        MAX_POLAR,
      );
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 1) this.isMiddleDown = false;
    if (e.button === 2) this.isRightDown = false;
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.followTarget) { this.stopFollow(); return; }
    const factor = 1 + Math.sign(e.deltaY) * ZOOM_SPEED;
    this.state.targetSpherical.radius = THREE.MathUtils.clamp(
      this.state.targetSpherical.radius * factor,
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);

    // Escape: exit follow mode
    if (e.code === 'Escape' && this.followTarget) {
      this.stopFollow();
      return;
    }

    // WASD exits follow mode
    if (this.followTarget && (
      e.code === 'KeyW' || e.code === 'KeyA' ||
      e.code === 'KeyS' || e.code === 'KeyD'
    )) {
      this.stopFollow();
    }

    // T: Toggle top-down view
    if (e.code === 'KeyT') {
      if (this.followTarget) this.stopFollow();
      const isTopDown = this.state.targetSpherical.phi < 0.2;
      this.state.targetSpherical.phi = isTopDown ? Math.PI / 4 : MIN_POLAR;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}
