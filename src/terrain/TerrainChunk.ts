import * as THREE from 'three';
import { HeightmapGenerator } from './HeightmapGenerator';

export interface ChunkCoord {
  cx: number;
  cz: number;
}

/**
 * A single terrain tile. Geometry is generated from heightmap data.
 * Chunks are pooled and recycled as the camera moves.
 */
export class TerrainChunk {
  readonly mesh: THREE.Mesh;
  private geometry: THREE.BufferGeometry;
  private resolution: number;
  private heightData: Float32Array;

  cx = 0;
  cz = 0;
  active = false;

  constructor(
    private chunkSize: number,
    resolution: number,
    material: THREE.Material,
  ) {
    this.resolution = resolution;
    this.heightData = new Float32Array(resolution * resolution);

    // Create a reusable plane geometry
    this.geometry = new THREE.PlaneGeometry(
      chunkSize,
      chunkSize,
      resolution - 1,
      resolution - 1,
    );
    this.geometry.rotateX(-Math.PI / 2);

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
  }

  /** Build/rebuild this chunk at the given chunk coordinates */
  build(cx: number, cz: number, heightmap: HeightmapGenerator): void {
    this.cx = cx;
    this.cz = cz;

    const originX = cx * this.chunkSize;
    const originZ = cz * this.chunkSize;

    // Generate heights
    heightmap.generateGrid(
      originX,
      originZ,
      this.chunkSize,
      this.resolution,
      this.heightData,
    );

    // Apply to geometry vertices
    const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const vertices = posAttr.array as Float32Array;

    for (let i = 0; i < this.resolution * this.resolution; i++) {
      // PlaneGeometry rotated to XZ: positions are [x, y, z] where y = height
      vertices[i * 3 + 1] = this.heightData[i];
    }

    posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();

    // Position chunk in world space
    this.mesh.position.set(
      originX + this.chunkSize / 2,
      0,
      originZ + this.chunkSize / 2,
    );

    this.active = true;
    this.mesh.visible = true;
  }

  /** Get interpolated height at a world position within this chunk */
  getHeightAt(worldX: number, worldZ: number): number | null {
    const localX = worldX - this.cx * this.chunkSize;
    const localZ = worldZ - this.cz * this.chunkSize;

    if (localX < 0 || localX > this.chunkSize || localZ < 0 || localZ > this.chunkSize) {
      return null;
    }

    const step = this.chunkSize / (this.resolution - 1);
    const gx = localX / step;
    const gz = localZ / step;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);

    if (ix >= this.resolution - 1 || iz >= this.resolution - 1) {
      return this.heightData[Math.min(iz, this.resolution - 1) * this.resolution + Math.min(ix, this.resolution - 1)];
    }

    const fx = gx - ix;
    const fz = gz - iz;

    const h00 = this.heightData[iz * this.resolution + ix];
    const h10 = this.heightData[iz * this.resolution + ix + 1];
    const h01 = this.heightData[(iz + 1) * this.resolution + ix];
    const h11 = this.heightData[(iz + 1) * this.resolution + ix + 1];

    // Bilinear interpolation
    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fz;
  }

  deactivate(): void {
    this.active = false;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
