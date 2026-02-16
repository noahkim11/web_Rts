import * as THREE from 'three';
import { TelemetryData, InterpolatedFrame } from './TelemetryData';
import { PathTrace } from './PathTrace';
import { PlannedPath } from './PlannedPath';
import { Truck } from '@/vehicles/Truck';
import { SessionDefinition } from './SampleData';
import { getZoneAtPosition, getRoute, getZone } from '@/zones/ZoneData';

export interface AutonomySession {
  id: string;
  name: string;
  color: number;
  routeId: string;
  telemetry: TelemetryData;
  truck: Truck;
  pathTrace: PathTrace;
  plannedPath: PlannedPath;
  enabled: boolean;
  lastFrame: InterpolatedFrame | null;
  zoneStatus: string;
}

export type SessionToggleCallback = (sessionId: string, enabled: boolean) => void;
export type SessionSelectCallback = (selectedIds: ReadonlySet<string>) => void;

/**
 * Manages multiple autonomy sessions.
 * Each session has its own truck, telemetry data, and path trace.
 * All share the same global playback time.
 * Supports multi-selection for telemetry display.
 */
export class SessionManager {
  readonly sessions: AutonomySession[] = [];
  private scene: THREE.Scene;
  private showPathTraces = true;
  private showPlannedPaths = true;
  private getTerrainHeight: (x: number, z: number) => number;

  /** Currently selected session IDs (shown in telemetry HUD) */
  readonly selectedIds: Set<string> = new Set();

  private selectListeners: SessionSelectCallback[] = [];

  constructor(scene: THREE.Scene, getTerrainHeight: (x: number, z: number) => number) {
    this.scene = scene;
    this.getTerrainHeight = getTerrainHeight;
  }

  addSession(def: SessionDefinition): AutonomySession {
    const telemetry = TelemetryData.fromJSON(def.telemetry);
    const truck = new Truck(def.color);
    const pathTrace = new PathTrace(this.scene, def.traceColor);
    const plannedPath = new PlannedPath(this.scene, telemetry, def.traceColor, this.getTerrainHeight);

    this.scene.add(truck.group);

    const session: AutonomySession = {
      id: def.id,
      name: def.name,
      color: def.color,
      routeId: def.routeId,
      telemetry,
      truck,
      pathTrace,
      plannedPath,
      enabled: true,
      lastFrame: null,
      zoneStatus: '--',
    };

    this.sessions.push(session);

    // Auto-select first session
    if (this.sessions.length === 1) {
      this.selectedIds.add(session.id);
      session.truck.setSelected(true);
    }

    return session;
  }

  /** Select a single session (clears previous selection) */
  select(sessionId: string | null): void {
    this.selectedIds.clear();
    if (sessionId) this.selectedIds.add(sessionId);
    this.notifySelectListeners();
  }

  /** Replace selection with multiple session IDs */
  selectMultiple(ids: string[]): void {
    this.selectedIds.clear();
    for (let i = 0; i < ids.length; i++) {
      this.selectedIds.add(ids[i]);
    }
    this.notifySelectListeners();
  }

  /** Toggle a single session in/out of the selection (for Ctrl+click) */
  toggleSelect(sessionId: string): void {
    if (this.selectedIds.has(sessionId)) {
      this.selectedIds.delete(sessionId);
    } else {
      this.selectedIds.add(sessionId);
    }
    this.notifySelectListeners();
  }

  private notifySelectListeners(): void {
    // Update truck selection bounding boxes
    for (let i = 0; i < this.sessions.length; i++) {
      const s = this.sessions[i];
      s.truck.setSelected(this.selectedIds.has(s.id));
    }

    for (let i = 0; i < this.selectListeners.length; i++) {
      this.selectListeners[i](this.selectedIds);
    }
  }

  onSelect(listener: SessionSelectCallback): () => void {
    this.selectListeners.push(listener);
    return () => {
      const idx = this.selectListeners.indexOf(listener);
      if (idx >= 0) this.selectListeners.splice(idx, 1);
    };
  }

  /** Get all selected sessions */
  getSelectedSessions(): AutonomySession[] {
    if (this.selectedIds.size === 0) return [];
    const result: AutonomySession[] = [];
    for (let i = 0; i < this.sessions.length; i++) {
      if (this.selectedIds.has(this.sessions[i].id)) {
        result.push(this.sessions[i]);
      }
    }
    return result;
  }

  /** Find which session owns a given Three.js object (for raycasting) */
  findSessionByObject(obj: THREE.Object3D): AutonomySession | null {
    // Walk up the parent chain to find a truck group
    let current: THREE.Object3D | null = obj;
    while (current) {
      for (let i = 0; i < this.sessions.length; i++) {
        if (this.sessions[i].truck.group === current) {
          return this.sessions[i];
        }
      }
      current = current.parent;
    }
    return null;
  }

  setEnabled(sessionId: string, enabled: boolean): void {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;
    session.enabled = enabled;
    session.truck.group.visible = enabled;
    session.pathTrace.visible = enabled && this.showPathTraces;
    session.plannedPath.visible = enabled && this.showPlannedPaths;
  }

  setPathTracesVisible(visible: boolean): void {
    this.showPathTraces = visible;
    for (let i = 0; i < this.sessions.length; i++) {
      const s = this.sessions[i];
      s.pathTrace.visible = s.enabled && visible;
    }
  }

  setPlannedPathsVisible(visible: boolean): void {
    this.showPlannedPaths = visible;
    for (let i = 0; i < this.sessions.length; i++) {
      const s = this.sessions[i];
      s.plannedPath.visible = s.enabled && visible;
    }
  }

  update(time: number, getTerrainHeight: (x: number, z: number) => number): void {
    for (let i = 0; i < this.sessions.length; i++) {
      const session = this.sessions[i];
      if (!session.enabled) continue;

      const frame = session.telemetry.sample(time);
      frame.pos[1] = getTerrainHeight(frame.pos[0], frame.pos[2]);
      session.lastFrame = frame;

      session.truck.applyFrame(frame);
      session.pathTrace.updateFromFrame(frame);
      session.plannedPath.update(frame.frameIndex);

      // Compute zone status
      const zone = getZoneAtPosition(frame.pos[0], frame.pos[2]);
      if (zone) {
        session.zoneStatus = zone.shortName;
      } else {
        const route = getRoute(session.routeId);
        const dest = route ? getZone(route.to) : null;
        session.zoneStatus = '\u2192 ' + (dest ? dest.shortName : 'Transit');
      }
    }
  }

  resetTraces(): void {
    for (let i = 0; i < this.sessions.length; i++) {
      this.sessions[i].pathTrace.reset();
    }
  }

  getMaxDuration(): number {
    let max = 0;
    for (let i = 0; i < this.sessions.length; i++) {
      if (this.sessions[i].telemetry.duration > max) {
        max = this.sessions[i].telemetry.duration;
      }
    }
    return max;
  }

  dispose(): void {
    for (const session of this.sessions) {
      this.scene.remove(session.truck.group);
      session.truck.dispose();
      session.pathTrace.dispose();
      session.plannedPath.dispose();
    }
    this.sessions.length = 0;
    this.selectListeners.length = 0;
  }
}
