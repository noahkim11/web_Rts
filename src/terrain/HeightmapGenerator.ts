import { Noise2D } from '@/utils/Noise';

export interface HeightmapConfig {
  seed: string | number;
  baseScale: number;      // World-space scale of noise (larger = gentler hills)
  heightScale: number;    // Max terrain height
  octaves: number;        // Noise detail layers
  lacunarity: number;     // Frequency multiplier per octave
  gain: number;           // Amplitude multiplier per octave
}

const DEFAULT_CONFIG: HeightmapConfig = {
  seed: 'construction-site',
  baseScale: 0.005,
  heightScale: 30,
  octaves: 5,
  lacunarity: 2.0,
  gain: 0.45,
};

export class HeightmapGenerator {
  private noise: Noise2D;
  private config: HeightmapConfig;

  constructor(config: Partial<HeightmapConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.noise = new Noise2D(this.config.seed);
  }

  /** Get terrain height at world position (x, z) */
  getHeight(x: number, z: number): number {
    const nx = x * this.config.baseScale;
    const nz = z * this.config.baseScale;
    const h = this.noise.fbm(nx, nz, this.config.octaves, this.config.lacunarity, this.config.gain);

    // Remap [-1,1] to [0,1] then scale
    return ((h + 1) * 0.5) * this.config.heightScale;
  }

  /**
   * Generate a grid of heights for a chunk.
   * @param originX World-space X origin of chunk
   * @param originZ World-space Z origin of chunk
   * @param size World-space size of chunk
   * @param resolution Number of vertices per side
   * @param output Pre-allocated Float32Array to fill (resolution * resolution)
   */
  generateGrid(
    originX: number,
    originZ: number,
    size: number,
    resolution: number,
    output: Float32Array,
  ): void {
    const step = size / (resolution - 1);
    let idx = 0;
    for (let iz = 0; iz < resolution; iz++) {
      const wz = originZ + iz * step;
      for (let ix = 0; ix < resolution; ix++) {
        const wx = originX + ix * step;
        output[idx++] = this.getHeight(wx, wz);
      }
    }
  }
}
