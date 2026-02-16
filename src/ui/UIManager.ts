import * as THREE from 'three';
import { PlaybackEngine } from '@/replay/PlaybackEngine';
import { SessionManager } from '@/replay/SessionManager';
import { TimelineBar } from './TimelineBar';
import { HUD } from './HUD';
import { Minimap } from './Minimap';
import { LayersPanel } from './LayersPanel';
import { SettingsPanel, QualitySettings } from './SettingsPanel';
import { SessionPanel } from './SessionPanel';
import { CycleChart } from './CycleChart';

export interface UIContext {
  playback: PlaybackEngine;
  sessionManager: SessionManager;
  camera: THREE.PerspectiveCamera;
  getTerrainHeight: (x: number, z: number) => number;
  onMinimapClick: (worldX: number, worldZ: number) => void;
  onSettingsChange: (settings: QualitySettings) => void;
  onLayerToggle: (layer: string, visible: boolean) => void;
}

/**
 * Creates and manages all DOM-based UI overlays.
 * Bottom command bar follows StarCraft-style layout:
 *   [Minimap | Telemetry | Playback Controls]
 * with a timeline scrub strip across the top.
 */
export class UIManager {
  private overlay: HTMLDivElement;
  private commandBar: HTMLDivElement;
  private timeline: TimelineBar;
  private hud: HUD;
  private minimap: Minimap;
  private layers: LayersPanel;
  private settings: SettingsPanel;
  private sessionPanel: SessionPanel;
  private cycleChart: CycleChart;
  private sessionManager: SessionManager;
  private camera: THREE.PerspectiveCamera;

  constructor(container: HTMLElement, ctx: UIContext) {
    this.sessionManager = ctx.sessionManager;
    this.camera = ctx.camera;

    // Main overlay
    this.overlay = document.createElement('div');
    this.overlay.className = 'ui-overlay';
    container.appendChild(this.overlay);

    // ── Command Bar (StarCraft-style bottom panel) ──
    this.commandBar = document.createElement('div');
    this.commandBar.className = 'command-bar';

    // Timeline scrub strip (full width at top of command bar)
    const scrubStrip = document.createElement('div');
    scrubStrip.className = 'command-bar-scrub';
    this.commandBar.appendChild(scrubStrip);

    // Three-column panel area
    const panels = document.createElement('div');
    panels.className = 'command-bar-panels';

    // Left: Minimap
    const leftPanel = document.createElement('div');
    leftPanel.className = 'command-bar-left';
    panels.appendChild(leftPanel);

    // Separator
    panels.appendChild(this.createBarSep());

    // Center: Telemetry
    const centerPanel = document.createElement('div');
    centerPanel.className = 'command-bar-center';
    panels.appendChild(centerPanel);

    // Separator
    panels.appendChild(this.createBarSep());

    // Right: Playback controls
    const rightPanel = document.createElement('div');
    rightPanel.className = 'command-bar-right';
    panels.appendChild(rightPanel);

    this.commandBar.appendChild(panels);
    this.overlay.appendChild(this.commandBar);

    // ── Instantiate sub-components into their slots ──
    this.minimap = new Minimap(leftPanel, ctx.getTerrainHeight, ctx.onMinimapClick);
    this.hud = new HUD(centerPanel);
    this.timeline = new TimelineBar(scrubStrip, rightPanel, ctx.playback);

    // ── Top-level panels (not part of command bar) ──
    this.layers = new LayersPanel(this.overlay, ctx.onLayerToggle);
    this.settings = new SettingsPanel(this.overlay, ctx.onSettingsChange);
    this.sessionPanel = new SessionPanel(
      this.overlay,
      ctx.sessionManager,
      (id, enabled) => ctx.sessionManager.setEnabled(id, enabled),
    );
    this.cycleChart = new CycleChart(this.overlay);
  }

  update(): void {
    this.hud.update(this.sessionManager);
    this.timeline.update();
    this.sessionPanel.update(this.sessionManager.sessions);
    this.minimap.update(this.sessionManager.sessions, this.camera);
    this.cycleChart.update(this.sessionManager);
  }

  dispose(): void {
    this.timeline.dispose();
    this.minimap.dispose();
    this.settings.dispose();
    this.overlay.remove();
  }

  private createBarSep(): HTMLDivElement {
    const sep = document.createElement('div');
    sep.className = 'command-bar-sep';
    return sep;
  }
}
