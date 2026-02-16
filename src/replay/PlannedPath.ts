import * as THREE from 'three';
import { TelemetryData } from './TelemetryData';

/**
 * Renders the future/planned path of a vehicle as a dashed line.
 * The full path is pre-built from telemetry data at construction time.
 * Each frame, the draw range is updated to show only the portion
 * ahead of the current playback position.
 */
export class PlannedPath {
  private line: THREE.Line;
  private geometry: THREE.BufferGeometry;
  private totalPoints: number;
  private lastStartIndex = -1;

  constructor(
    private scene: THREE.Scene,
    telemetry: TelemetryData,
    color: number,
    getTerrainHeight: (x: number, z: number) => number,
  ) {
    this.totalPoints = telemetry.frameCount;

    // Pre-build positions for the entire path
    const positions = new Float32Array(this.totalPoints * 3);
    for (let i = 0; i < this.totalPoints; i++) {
      const frame = telemetry.frames[i];
      const idx = i * 3;
      positions[idx] = frame.pos[0];
      positions[idx + 1] = getTerrainHeight(frame.pos[0], frame.pos[2]) + 0.4;
      positions[idx + 2] = frame.pos[2];
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.LineDashedMaterial({
      color,
      dashSize: 2,
      gapSize: 1.5,
      transparent: true,
      opacity: 0.45,
    });

    this.line = new THREE.Line(this.geometry, material);
    this.line.computeLineDistances();
    this.line.frustumCulled = false;
    this.scene.add(this.line);
  }

  /** Update visible portion to show only the path ahead of currentFrameIndex */
  update(currentFrameIndex: number): void {
    if (currentFrameIndex === this.lastStartIndex) return;
    this.lastStartIndex = currentFrameIndex;

    const start = Math.min(currentFrameIndex + 1, this.totalPoints);
    const count = Math.max(0, this.totalPoints - start);
    this.geometry.setDrawRange(start, count);
  }

  set visible(v: boolean) {
    this.line.visible = v;
  }

  get visible(): boolean {
    return this.line.visible;
  }

  dispose(): void {
    this.scene.remove(this.line);
    this.geometry.dispose();
    (this.line.material as THREE.Material).dispose();
  }
}
