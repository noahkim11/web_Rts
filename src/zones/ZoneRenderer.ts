import * as THREE from 'three';
import { ZONES, ROUTES, getZone, Zone, Route } from './ZoneData';

/**
 * Renders zone areas, labels, and route corridors in the 3D scene.
 * - Zones: translucent filled circles + colored ring borders on terrain
 * - Labels: billboard sprites with zone names
 * - Routes: dashed lines along waypoints
 */
export class ZoneRenderer {
  readonly group: THREE.Group;
  private disposables: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];

  constructor(getTerrainHeight: (x: number, z: number) => number) {
    this.group = new THREE.Group();

    // Render zones
    for (const zone of ZONES) {
      this.createZoneMesh(zone, getTerrainHeight);
      this.createZoneLabel(zone, getTerrainHeight);
    }

    // Render route corridors
    for (const route of ROUTES) {
      this.createRouteLane(route, getTerrainHeight);
    }
  }

  private createZoneMesh(zone: Zone, getHeight: (x: number, z: number) => number): void {
    const segments = 48;
    const y = getHeight(zone.position[0], zone.position[1]) + 0.15;

    // Filled circle
    const fillGeo = new THREE.CircleGeometry(zone.radius, segments);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color: zone.color,
      transparent: true,
      opacity: zone.type === 'loading' ? 0.12 : 0.10,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillMesh = new THREE.Mesh(fillGeo, fillMat);
    fillMesh.position.set(zone.position[0], y, zone.position[1]);
    this.group.add(fillMesh);
    this.disposables.push(fillMat);
    this.geometries.push(fillGeo);

    // Ring border
    const ringPoints: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const rx = zone.position[0] + Math.cos(angle) * zone.radius;
      const rz = zone.position[1] + Math.sin(angle) * zone.radius;
      const ry = getHeight(rx, rz) + 0.2;
      ringPoints.push(rx, ry, rz);
    }

    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPoints, 3));
    const ringMat = new THREE.LineDashedMaterial({
      color: zone.color,
      dashSize: 3,
      gapSize: 2,
      transparent: true,
      opacity: 0.6,
    });
    const ringLine = new THREE.Line(ringGeo, ringMat);
    ringLine.computeLineDistances();
    this.group.add(ringLine);
    this.disposables.push(ringMat);
    this.geometries.push(ringGeo);
  }

  private createZoneLabel(zone: Zone, getHeight: (x: number, z: number) => number): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;

    // Background pill
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    const textWidth = ctx.measureText(zone.name).width;
    roundRect(ctx, 128 - textWidth * 0.7 - 10, 8, textWidth * 1.4 + 20, 48, 8);
    ctx.fill();

    // Text
    ctx.font = 'bold 26px Arial';
    ctx.fillStyle = '#' + zone.color.toString(16).padStart(6, '0');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(zone.name, 128, 32);

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const spriteMat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      sizeAttenuation: true,
    });
    const sprite = new THREE.Sprite(spriteMat);
    const y = getHeight(zone.position[0], zone.position[1]) + 12;
    sprite.position.set(zone.position[0], y, zone.position[1]);
    sprite.scale.set(28, 7, 1);
    this.group.add(sprite);
    this.disposables.push(spriteMat);
  }

  private createRouteLane(route: Route, getHeight: (x: number, z: number) => number): void {
    const fromZone = getZone(route.from);
    const toZone = getZone(route.to);
    if (!fromZone || !toZone) return;

    const allPoints: [number, number][] = [
      fromZone.position,
      ...route.waypoints,
      toZone.position,
    ];

    const smoothed = catmullRomPath2D(allPoints, 10);
    const halfWidth = 3.5; // lane half-width in world units

    // Build ribbon mesh: triangle strip with left/right vertices
    const verts: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i < smoothed.length; i++) {
      const cur = smoothed[i];
      const y = getHeight(cur[0], cur[1]) + 0.12;

      // Tangent direction
      let tx: number, tz: number;
      if (i < smoothed.length - 1) {
        tx = smoothed[i + 1][0] - cur[0];
        tz = smoothed[i + 1][1] - cur[1];
      } else {
        tx = cur[0] - smoothed[i - 1][0];
        tz = cur[1] - smoothed[i - 1][1];
      }
      const len = Math.sqrt(tx * tx + tz * tz) || 1;
      // Perpendicular (rotate 90 degrees)
      const nx = -tz / len;
      const nz = tx / len;

      // Left and right vertices
      verts.push(cur[0] + nx * halfWidth, y, cur[1] + nz * halfWidth);
      verts.push(cur[0] - nx * halfWidth, y, cur[1] - nz * halfWidth);

      if (i < smoothed.length - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(indices);

    const mat = new THREE.MeshBasicMaterial({
      color: 0xaaaaaa,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.group.add(mesh);
    this.disposables.push(mat);
    this.geometries.push(geo);

    // Dashed center line
    const centerPositions: number[] = [];
    for (const pt of smoothed) {
      const y = getHeight(pt[0], pt[1]) + 0.18;
      centerPositions.push(pt[0], y, pt[1]);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(centerPositions, 3));
    const lineMat = new THREE.LineDashedMaterial({
      color: 0xcccccc,
      dashSize: 3,
      gapSize: 2.5,
      transparent: true,
      opacity: 0.25,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    line.computeLineDistances();
    this.group.add(line);
    this.disposables.push(lineMat);
    this.geometries.push(lineGeo);

    // Edge lines (lane boundaries)
    for (const side of [-1, 1]) {
      const edgePositions: number[] = [];
      for (let i = 0; i < smoothed.length; i++) {
        const cur = smoothed[i];
        const y = getHeight(cur[0], cur[1]) + 0.15;
        let tx: number, tz: number;
        if (i < smoothed.length - 1) {
          tx = smoothed[i + 1][0] - cur[0];
          tz = smoothed[i + 1][1] - cur[1];
        } else {
          tx = cur[0] - smoothed[i - 1][0];
          tz = cur[1] - smoothed[i - 1][1];
        }
        const len = Math.sqrt(tx * tx + tz * tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;
        edgePositions.push(
          cur[0] + nx * halfWidth * side,
          y,
          cur[1] + nz * halfWidth * side,
        );
      }
      const edgeGeo = new THREE.BufferGeometry();
      edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x999999,
        transparent: true,
        opacity: 0.2,
      });
      const edgeLine = new THREE.Line(edgeGeo, edgeMat);
      this.group.add(edgeLine);
      this.disposables.push(edgeMat);
      this.geometries.push(edgeGeo);
    }
  }

  dispose(): void {
    for (const m of this.disposables) m.dispose();
    for (const g of this.geometries) g.dispose();
  }
}

/** Simple rounded rectangle path */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Catmull-Rom interpolation on a 2D path, returning subdivided points */
function catmullRomPath2D(points: [number, number][], subdivisions: number): [number, number][] {
  const result: [number, number][] = [];
  const n = points.length;
  if (n < 2) return [...points];

  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];

    for (let j = 0; j < subdivisions; j++) {
      const t = j / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (
        (2 * p1[0]) +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
      );
      const z = 0.5 * (
        (2 * p1[1]) +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      result.push([x, z]);
    }
  }
  result.push(points[n - 1]);
  return result;
}
