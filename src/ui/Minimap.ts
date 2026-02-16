import * as THREE from 'three';
import { AutonomySession } from '@/replay/SessionManager';
import { ZONES, ROUTES, getZone } from '@/zones/ZoneData';

const MINIMAP_SIZE = 164;
const WORLD_EXTENT = 300; // half-size: covers -300..+300 in world units

/**
 * 2D canvas minimap showing:
 * - Terrain heightmap (pre-rendered once)
 * - Truck positions as colored dots
 * - Camera frustum as white outline
 * Click/drag to pan the main camera.
 */
export class Minimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private terrainImageData: ImageData;
  private isDragging = false;
  private onClickWorld: (worldX: number, worldZ: number) => void;

  // Pre-allocated for frustum projection
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ray = new THREE.Ray();
  private readonly intersection = new THREE.Vector3();
  private readonly ndcCorners: THREE.Vector2[] = [
    new THREE.Vector2(-1, -1),
    new THREE.Vector2(1, -1),
    new THREE.Vector2(1, 1),
    new THREE.Vector2(-1, 1),
  ];

  // Temp matrices for unprojection
  private readonly invProjView = new THREE.Matrix4();
  private readonly tempVec4 = new THREE.Vector4();

  constructor(
    parent: HTMLElement,
    getHeight: (x: number, z: number) => number,
    onClickWorld: (worldX: number, worldZ: number) => void,
  ) {
    this.onClickWorld = onClickWorld;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap-canvas';
    this.canvas.width = MINIMAP_SIZE;
    this.canvas.height = MINIMAP_SIZE;
    this.ctx = this.canvas.getContext('2d')!;

    parent.appendChild(this.canvas);

    // Pre-render terrain
    this.terrainImageData = this.ctx.createImageData(MINIMAP_SIZE, MINIMAP_SIZE);
    this.renderTerrain(getHeight);

    // Click/drag to pan camera
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    this.canvas.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
  }

  private renderTerrain(getHeight: (x: number, z: number) => number): void {
    const data = this.terrainImageData.data;
    const size = MINIMAP_SIZE;
    const extent2 = WORLD_EXTENT * 2;

    for (let py = 0; py < size; py++) {
      const wz = ((py / size) - 0.5) * extent2;
      for (let px = 0; px < size; px++) {
        const wx = ((px / size) - 0.5) * extent2;

        const h = getHeight(wx, wz);
        // Height is roughly 0–30 (heightScale=30). Map to earthy tones.
        const n = Math.max(0, Math.min(1, h / 30));
        const r = 28 + Math.floor(n * 50);
        const g = 24 + Math.floor(n * 42);
        const b = 16 + Math.floor(n * 24);

        const idx = (py * size + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
  }

  update(sessions: readonly AutonomySession[], camera: THREE.PerspectiveCamera): void {
    const ctx = this.ctx;
    const size = MINIMAP_SIZE;
    const extent2 = WORLD_EXTENT * 2;

    // Blit terrain background
    ctx.putImageData(this.terrainImageData, 0, 0);

    // Draw zones
    for (let i = 0; i < ZONES.length; i++) {
      const zone = ZONES[i];
      const zx = ((zone.position[0] / extent2) + 0.5) * size;
      const zy = ((zone.position[1] / extent2) + 0.5) * size;
      const zr = (zone.radius / extent2) * size;

      const color = '#' + zone.color.toString(16).padStart(6, '0');

      // Filled circle
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.arc(zx, zy, zr, 0, Math.PI * 2);
      ctx.fill();

      // Border
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(zx, zy, zr, 0, Math.PI * 2);
      ctx.stroke();

      // Label
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = '#fff';
      ctx.font = '8px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(zone.shortName, zx, zy);
    }
    ctx.globalAlpha = 1;

    // Draw route corridors with lane width
    const laneWorldWidth = 7; // matches 3D lane width (halfWidth * 2)
    const lanePx = (laneWorldWidth / extent2) * size;
    for (let i = 0; i < ROUTES.length; i++) {
      const route = ROUTES[i];
      const fromZone = getZone(route.from);
      const toZone = getZone(route.to);
      if (!fromZone || !toZone) continue;

      const pts: [number, number][] = [
        fromZone.position,
        ...route.waypoints,
        toZone.position,
      ];

      // Lane fill
      ctx.strokeStyle = 'rgba(180,180,180,0.15)';
      ctx.lineWidth = lanePx;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let j = 0; j < pts.length; j++) {
        const px = ((pts[j][0] / extent2) + 0.5) * size;
        const py = ((pts[j][1] / extent2) + 0.5) * size;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Center dashed line
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 0.5;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      for (let j = 0; j < pts.length; j++) {
        const px = ((pts[j][0] / extent2) + 0.5) * size;
        const py = ((pts[j][1] / extent2) + 0.5) * size;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw path traces as thin lines
    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      if (!s.enabled || !s.lastFrame) continue;

      const color = '#' + s.color.toString(16).padStart(6, '0');
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 1;

      // Draw trace line using the path trace geometry if available
      // (Simplified: just draw the current position as a dot below)
    }
    ctx.globalAlpha = 1;

    // Draw truck positions
    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      if (!s.enabled || !s.lastFrame) continue;

      const px = ((s.lastFrame.pos[0] / extent2) + 0.5) * size;
      const py = ((s.lastFrame.pos[2] / extent2) + 0.5) * size;

      const color = '#' + s.color.toString(16).padStart(6, '0');

      // Glow
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();

      // Dot
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw camera frustum
    this.drawCameraFrustum(camera, ctx, size, extent2);
  }

  private drawCameraFrustum(
    camera: THREE.PerspectiveCamera,
    ctx: CanvasRenderingContext2D,
    size: number,
    extent2: number,
  ): void {
    // Compute inverse projection-view matrix
    this.invProjView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.invProjView.invert();

    const points: { x: number; y: number }[] = [];

    for (let i = 0; i < 4; i++) {
      const ndc = this.ndcCorners[i];

      // Unproject NDC to world ray (near point)
      this.tempVec4.set(ndc.x, ndc.y, -1, 1);
      this.tempVec4.applyMatrix4(this.invProjView);
      this.tempVec4.divideScalar(this.tempVec4.w);
      const nearX = this.tempVec4.x;
      const nearY = this.tempVec4.y;
      const nearZ = this.tempVec4.z;

      // Far point
      this.tempVec4.set(ndc.x, ndc.y, 1, 1);
      this.tempVec4.applyMatrix4(this.invProjView);
      this.tempVec4.divideScalar(this.tempVec4.w);

      // Ray direction
      this.ray.origin.set(nearX, nearY, nearZ);
      this.ray.direction.set(
        this.tempVec4.x - nearX,
        this.tempVec4.y - nearY,
        this.tempVec4.z - nearZ,
      ).normalize();

      // Intersect with Y=0 ground plane
      if (this.ray.intersectPlane(this.groundPlane, this.intersection)) {
        const px = ((this.intersection.x / extent2) + 0.5) * size;
        const py = ((this.intersection.z / extent2) + 0.5) * size;

        // Clamp to minimap bounds
        points.push({
          x: Math.max(0, Math.min(size, px)),
          y: Math.max(0, Math.min(size, py)),
        });
      }
    }

    if (points.length >= 3) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  private worldFromPixel(e: MouseEvent): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const extent2 = WORLD_EXTENT * 2;
    return {
      x: ((px / MINIMAP_SIZE) - 0.5) * extent2,
      z: ((py / MINIMAP_SIZE) - 0.5) * extent2,
    };
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    this.isDragging = true;
    const w = this.worldFromPixel(e);
    this.onClickWorld(w.x, w.z);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isDragging) return;
    const w = this.worldFromPixel(e);
    this.onClickWorld(w.x, w.z);
  };

  private onMouseUp = (): void => {
    this.isDragging = false;
  };

  dispose(): void {
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
  }
}
