import * as THREE from 'three';
import { TerrainChunk } from './TerrainChunk';
import { HeightmapGenerator, HeightmapConfig } from './HeightmapGenerator';
import { ObjectPool } from '@/utils/ObjectPool';

export interface TerrainConfig {
  chunkSize: number;        // World units per chunk side
  viewDistance: number;      // Chunks visible in each direction from camera
  highResolution: number;    // Vertices per side for near chunks
  lowResolution: number;     // Vertices per side for far chunks
  highResDistance: number;   // Chunk distance threshold for high res
  heightmap: Partial<HeightmapConfig>;
}

const DEFAULT_TERRAIN: TerrainConfig = {
  chunkSize: 64,
  viewDistance: 5,
  highResolution: 33,
  lowResolution: 9,
  highResDistance: 2,
  heightmap: {},
};

/**
 * Manages terrain chunks around the camera position.
 * Pools and recycles chunks as camera moves (treadmill pattern).
 */
export class TerrainManager {
  private config: TerrainConfig;
  private heightmap: HeightmapGenerator;
  private scene: THREE.Scene;

  private activeChunks: Map<string, TerrainChunk> = new Map();
  private highResPool: ObjectPool<TerrainChunk>;
  private lowResPool: ObjectPool<TerrainChunk>;

  private material: THREE.MeshStandardMaterial;

  // Track last update position to avoid unnecessary rebuilds
  private lastCX = Infinity;
  private lastCZ = Infinity;

  // Pre-allocated for update loop
  private readonly neededKeys: Set<string> = new Set();

  constructor(scene: THREE.Scene, config: Partial<TerrainConfig> = {}) {
    this.config = { ...DEFAULT_TERRAIN, ...config };
    this.scene = scene;
    this.heightmap = new HeightmapGenerator(this.config.heightmap);

    this.material = new THREE.MeshStandardMaterial({
      color: 0x8b7355,
      roughness: 0.9,
      metalness: 0.0,
      flatShading: false,
    });

    const cs = this.config.chunkSize;
    this.highResPool = new ObjectPool(
      () => new TerrainChunk(cs, this.config.highResolution, this.material),
      (c) => c.deactivate(),
      4,
    );
    this.lowResPool = new ObjectPool(
      () => new TerrainChunk(cs, this.config.lowResolution, this.material),
      (c) => c.deactivate(),
      8,
    );
  }

  /** Call each frame with the camera's world-space look target */
  update(focusX: number, focusZ: number): void {
    const cs = this.config.chunkSize;
    const cx = Math.floor(focusX / cs);
    const cz = Math.floor(focusZ / cs);

    // Skip if camera hasn't moved to a new chunk
    if (cx === this.lastCX && cz === this.lastCZ) return;
    this.lastCX = cx;
    this.lastCZ = cz;

    const vd = this.config.viewDistance;
    const hrd = this.config.highResDistance;

    // Determine which chunks we need
    this.neededKeys.clear();
    for (let dz = -vd; dz <= vd; dz++) {
      for (let dx = -vd; dx <= vd; dx++) {
        const key = `${cx + dx},${cz + dz}`;
        this.neededKeys.add(key);
      }
    }

    // Release chunks no longer needed
    for (const [key, chunk] of this.activeChunks) {
      if (!this.neededKeys.has(key)) {
        this.scene.remove(chunk.mesh);
        const dist = Math.max(
          Math.abs(chunk.cx - cx),
          Math.abs(chunk.cz - cz),
        );
        if (dist <= hrd) {
          this.highResPool.release(chunk);
        } else {
          this.lowResPool.release(chunk);
        }
        this.activeChunks.delete(key);
      }
    }

    // Create/acquire chunks that are needed
    for (let dz = -vd; dz <= vd; dz++) {
      for (let dx = -vd; dx <= vd; dx++) {
        const chunkX = cx + dx;
        const chunkZ = cz + dz;
        const key = `${chunkX},${chunkZ}`;

        if (this.activeChunks.has(key)) continue;

        const dist = Math.max(Math.abs(dx), Math.abs(dz));
        const isHighRes = dist <= hrd;
        const pool = isHighRes ? this.highResPool : this.lowResPool;
        const chunk = pool.acquire();

        chunk.build(chunkX, chunkZ, this.heightmap);
        this.scene.add(chunk.mesh);
        this.activeChunks.set(key, chunk);
      }
    }
  }

  /** Get terrain height at any world position */
  getHeightAt(worldX: number, worldZ: number): number {
    const cs = this.config.chunkSize;
    const cx = Math.floor(worldX / cs);
    const cz = Math.floor(worldZ / cs);
    const key = `${cx},${cz}`;

    const chunk = this.activeChunks.get(key);
    if (chunk) {
      const h = chunk.getHeightAt(worldX, worldZ);
      if (h !== null) return h;
    }

    // Fallback: compute directly from heightmap
    return this.heightmap.getHeight(worldX, worldZ);
  }

  dispose(): void {
    for (const [, chunk] of this.activeChunks) {
      this.scene.remove(chunk.mesh);
      chunk.dispose();
    }
    this.activeChunks.clear();
    this.material.dispose();
  }
}
