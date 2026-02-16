/**
 * Telemetry data format for construction truck replay.
 *
 * JSON structure:
 * {
 *   "metadata": { "vehicle": "Deere 460E", "site": "Site Alpha", "date": "2025-03-15" },
 *   "frames": [
 *     {
 *       "t": 0.0,
 *       "pos": [x, y, z],
 *       "rot": [x, y, z, w],      // quaternion
 *       "speed": 5.2,              // m/s
 *       "steer": 0.15,             // -1 to 1
 *       "sensors": {               // optional per-frame sensor data
 *         "lidar": [...],
 *         "gps_accuracy": 0.02
 *       }
 *     },
 *     ...
 *   ]
 * }
 */

export interface TelemetryFrame {
  t: number;                        // Timestamp in seconds from start
  pos: [number, number, number];    // World position [x, y, z]
  rot: [number, number, number, number]; // Rotation quaternion [x, y, z, w]
  speed: number;                    // m/s
  steer: number;                    // Steering angle normalized [-1, 1]
  load?: number;                    // Load level 0–1 (0 = empty, 1 = full)
  sensors?: Record<string, unknown>;
}

export interface TelemetryMetadata {
  vehicle: string;
  site: string;
  date: string;
  [key: string]: unknown;
}

export interface TelemetryFile {
  metadata: TelemetryMetadata;
  frames: TelemetryFrame[];
}

export interface InterpolatedFrame {
  pos: [number, number, number];
  rot: [number, number, number, number];
  speed: number;
  steer: number;
  load: number;
  frameIndex: number;             // Lower frame index used for interpolation
  t: number;
}

export class TelemetryData {
  readonly metadata: TelemetryMetadata;
  readonly frames: TelemetryFrame[];
  readonly duration: number;
  readonly frameCount: number;

  constructor(data: TelemetryFile) {
    this.metadata = data.metadata;
    this.frames = data.frames;
    this.frameCount = data.frames.length;
    this.duration = data.frames.length > 0 ? data.frames[data.frames.length - 1].t : 0;
  }

  static async loadFromUrl(url: string): Promise<TelemetryData> {
    const response = await fetch(url);
    const data = await response.json();
    return new TelemetryData(data);
  }

  static fromJSON(data: TelemetryFile): TelemetryData {
    return new TelemetryData(data);
  }

  /**
   * Find the frame index for a given time using binary search.
   * Returns the index of the frame at or just before `time`.
   */
  findFrameIndex(time: number): number {
    if (time <= 0) return 0;
    if (time >= this.duration) return this.frameCount - 1;

    let lo = 0;
    let hi = this.frameCount - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.frames[mid].t <= time) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  /**
   * Get interpolated frame data at an arbitrary time.
   * Uses linear interpolation for position/speed/steer and
   * spherical linear interpolation (slerp) for rotation.
   */
  sample(time: number): InterpolatedFrame {
    const idx = this.findFrameIndex(time);

    if (idx >= this.frameCount - 1) {
      const f = this.frames[this.frameCount - 1];
      return { pos: [...f.pos], rot: [...f.rot], speed: f.speed, steer: f.steer, load: f.load ?? 0, frameIndex: idx, t: f.t };
    }

    const f0 = this.frames[idx];
    const f1 = this.frames[idx + 1];
    const dt = f1.t - f0.t;
    const alpha = dt > 0 ? (time - f0.t) / dt : 0;

    const l0 = f0.load ?? 0;
    const l1 = f1.load ?? 0;

    return {
      pos: [
        f0.pos[0] + (f1.pos[0] - f0.pos[0]) * alpha,
        f0.pos[1] + (f1.pos[1] - f0.pos[1]) * alpha,
        f0.pos[2] + (f1.pos[2] - f0.pos[2]) * alpha,
      ],
      rot: slerpQuat(f0.rot, f1.rot, alpha),
      speed: f0.speed + (f1.speed - f0.speed) * alpha,
      steer: f0.steer + (f1.steer - f0.steer) * alpha,
      load: l0 + (l1 - l0) * alpha,
      frameIndex: idx,
      t: time,
    };
  }
}

/** Quaternion slerp — avoids THREE.Quaternion allocation in hot path */
function slerpQuat(
  a: [number, number, number, number],
  b: [number, number, number, number],
  t: number,
): [number, number, number, number] {
  let ax = a[0], ay = a[1], az = a[2], aw = a[3];
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];

  let dot = ax * bx + ay * by + az * bz + aw * bw;

  // Ensure shortest path
  if (dot < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw;
    dot = -dot;
  }

  let s0: number, s1: number;
  if (dot > 0.9995) {
    // Linear interpolation for very close quaternions
    s0 = 1 - t;
    s1 = t;
  } else {
    const omega = Math.acos(dot);
    const sinOmega = Math.sin(omega);
    s0 = Math.sin((1 - t) * omega) / sinOmega;
    s1 = Math.sin(t * omega) / sinOmega;
  }

  const rx = s0 * ax + s1 * bx;
  const ry = s0 * ay + s1 * by;
  const rz = s0 * az + s1 * bz;
  const rw = s0 * aw + s1 * bw;

  // Normalize
  const len = Math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw);
  return [rx / len, ry / len, rz / len, rw / len];
}
