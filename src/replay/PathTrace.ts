import * as THREE from 'three';
import { InterpolatedFrame } from './TelemetryData';

const MAX_POINTS = 10000;

/**
 * Renders a truck's path as a 3D line that grows as playback progresses.
 * Uses a pre-allocated buffer for GC-free updates.
 * Accepts a color to distinguish between sessions.
 */
export class PathTrace {
  private line: THREE.Line;
  private geometry: THREE.BufferGeometry;
  private positions: Float32Array;
  private pointCount = 0;
  lastFrameIndex = -1;

  constructor(private scene: THREE.Scene, color: number = 0x00ccff) {
    this.positions = new Float32Array(MAX_POINTS * 3);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3),
    );
    this.geometry.setDrawRange(0, 0);

    const material = new THREE.LineBasicMaterial({
      color,
      linewidth: 1,
      transparent: true,
      opacity: 0.7,
    });

    this.line = new THREE.Line(this.geometry, material);
    this.line.frustumCulled = false;
    this.scene.add(this.line);
  }

  /** Update with an interpolated frame directly (no PlaybackEngine dependency) */
  updateFromFrame(frame: InterpolatedFrame): void {
    if (frame.frameIndex <= this.lastFrameIndex) return;
    this.lastFrameIndex = frame.frameIndex;

    if (this.pointCount >= MAX_POINTS) return;

    const i = this.pointCount * 3;
    this.positions[i] = frame.pos[0];
    this.positions[i + 1] = frame.pos[1] + 0.3;
    this.positions[i + 2] = frame.pos[2];
    this.pointCount++;

    const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.geometry.setDrawRange(0, this.pointCount);
  }

  reset(): void {
    this.pointCount = 0;
    this.lastFrameIndex = -1;
    this.geometry.setDrawRange(0, 0);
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
