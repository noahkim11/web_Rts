import * as THREE from 'three';
import { InterpolatedFrame } from '@/replay/TelemetryData';

/**
 * Construction truck representation.
 * Built from simple geometry (box-based) — replace with GLTF model later.
 * Accepts a color to distinguish between sessions.
 */
export class Truck {
  readonly group: THREE.Group;
  private body: THREE.Mesh;
  private cab: THREE.Mesh;
  private bed: THREE.Mesh;
  private wheels: THREE.Mesh[] = [];
  private selectionBox: THREE.LineSegments;

  // Load bar
  private loadBarBg: THREE.Mesh;
  private loadBarFill: THREE.Mesh;
  private static readonly BAR_WIDTH = 3.0;
  private static readonly BAR_HEIGHT = 0.2;
  private static readonly BAR_Y = 3.6;

  // Pre-allocated quaternion to avoid GC
  private readonly quat = new THREE.Quaternion();

  constructor(color: number = 0xe8a317) {
    this.group = new THREE.Group();

    // Derive darker/lighter variants from base color
    const baseColor = new THREE.Color(color);
    const darkColor = baseColor.clone().multiplyScalar(0.8);
    const midColor = baseColor.clone().multiplyScalar(0.9);

    // Body — main chassis
    const bodyGeo = new THREE.BoxGeometry(3, 1.2, 7);
    const bodyMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.5, metalness: 0.3 });
    this.body = new THREE.Mesh(bodyGeo, bodyMat);
    this.body.position.set(0, 1.0, 0);
    this.body.castShadow = true;
    this.group.add(this.body);

    // Cab
    const cabGeo = new THREE.BoxGeometry(2.6, 1.4, 2.2);
    const cabMat = new THREE.MeshStandardMaterial({ color: darkColor, roughness: 0.4, metalness: 0.2 });
    this.cab = new THREE.Mesh(cabGeo, cabMat);
    this.cab.position.set(0, 2.3, 1.8);
    this.cab.castShadow = true;
    this.group.add(this.cab);

    // Bed / dump area
    const bedGeo = new THREE.BoxGeometry(2.8, 0.8, 3.5);
    const bedMat = new THREE.MeshStandardMaterial({ color: midColor, roughness: 0.6, metalness: 0.2 });
    this.bed = new THREE.Mesh(bedGeo, bedMat);
    this.bed.position.set(0, 2.0, -1.5);
    this.bed.castShadow = true;
    this.group.add(this.bed);

    // Wheels (4 wheels)
    const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8, metalness: 0.1 });

    const wheelPositions: [number, number, number][] = [
      [-1.5, 0.5, 2.2],
      [1.5, 0.5, 2.2],
      [-1.5, 0.5, -2.2],
      [1.5, 0.5, -2.2],
    ];

    for (const pos of wheelPositions) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(...pos);
      wheel.castShadow = true;
      this.wheels.push(wheel);
      this.group.add(wheel);
    }

    // Selection bounding box — computed from all child meshes in local space
    const bbox = new THREE.Box3();
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.computeBoundingBox();
        const childBox = child.geometry.boundingBox!.clone();
        childBox.translate(child.position);
        bbox.union(childBox);
      }
    });

    // Pad slightly so the wireframe doesn't z-fight with geometry
    bbox.expandByScalar(0.15);

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bbox.getSize(size);
    bbox.getCenter(center);

    const boxGeo = new THREE.BoxGeometry(size.x, size.y, size.z);
    const edges = new THREE.EdgesGeometry(boxGeo);
    const lineMat = new THREE.LineBasicMaterial({
      color: baseColor,
      linewidth: 1,
      transparent: true,
      opacity: 0.8,
      depthTest: true,
    });
    this.selectionBox = new THREE.LineSegments(edges, lineMat);
    this.selectionBox.position.copy(center);
    this.selectionBox.visible = false;
    this.selectionBox.raycast = () => {}; // Exclude from raycasting
    this.group.add(this.selectionBox);

    // Load bar — background
    const barBgGeo = new THREE.BoxGeometry(Truck.BAR_WIDTH, Truck.BAR_HEIGHT, 0.15);
    const barBgMat = new THREE.MeshBasicMaterial({
      color: 0x111111,
      transparent: true,
      opacity: 0.6,
      depthTest: true,
    });
    this.loadBarBg = new THREE.Mesh(barBgGeo, barBgMat);
    this.loadBarBg.position.set(0, Truck.BAR_Y, 0);
    this.loadBarBg.raycast = () => {};
    this.group.add(this.loadBarBg);

    // Load bar — fill
    const barFillGeo = new THREE.BoxGeometry(Truck.BAR_WIDTH, Truck.BAR_HEIGHT, 0.16);
    const barFillMat = new THREE.MeshBasicMaterial({
      color: 0x4caf50,
      transparent: true,
      opacity: 0.9,
    });
    this.loadBarFill = new THREE.Mesh(barFillGeo, barFillMat);
    this.loadBarFill.position.set(0, Truck.BAR_Y, 0);
    this.loadBarFill.scale.x = 0;
    this.loadBarFill.raycast = () => {};
    this.group.add(this.loadBarFill);
  }

  /** Show or hide the oriented selection bounding box */
  setSelected(selected: boolean): void {
    this.selectionBox.visible = selected;
  }

  /** Set the load bar fill level (0 = empty, 1 = full) */
  setLoad(level: number): void {
    const clamped = Math.max(0, Math.min(1, level));
    this.loadBarFill.scale.x = clamped;
    // Shift fill so it's left-aligned with the background
    this.loadBarFill.position.x = -Truck.BAR_WIDTH * (1 - clamped) * 0.5;
    this.loadBarBg.visible = true;
    this.loadBarFill.visible = clamped > 0.001;
  }

  /** Update truck transform from an interpolated telemetry frame */
  applyFrame(frame: InterpolatedFrame): void {
    this.group.position.set(frame.pos[0], frame.pos[1], frame.pos[2]);
    this.quat.set(frame.rot[0], frame.rot[1], frame.rot[2], frame.rot[3]);
    this.group.quaternion.copy(this.quat);

    // Animate wheel spin based on speed
    const wheelSpin = frame.speed * 0.1;
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheels[i].rotateX(wheelSpin);
    }

    // Update load bar
    this.setLoad(frame.load);
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (obj.material instanceof THREE.Material) {
          obj.material.dispose();
        }
      }
    });
  }
}
