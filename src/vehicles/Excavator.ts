import * as THREE from 'three';

export interface LoadingEvent {
  sessionId: string;
  startTime: number;
  endTime: number;
}

/**
 * Excavator at the loading zone.
 * Animates a digging/dumping cycle when loading a truck.
 */
export class Excavator {
  readonly group: THREE.Group;
  private upperGroup: THREE.Group;
  private boomPivot: THREE.Group;
  private schedule: LoadingEvent[] = [];

  private static readonly SCOOP_CYCLE = 4.5; // seconds per scoop

  constructor(
    position: [number, number],
    facingHeading: number,
    getTerrainHeight: (x: number, z: number) => number,
  ) {
    this.group = new THREE.Group();
    const y = getTerrainHeight(position[0], position[1]);
    this.group.position.set(position[0], y, position[1]);
    this.group.rotation.y = facingHeading;

    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.85 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xe8a317, roughness: 0.5, metalness: 0.2 });
    const darkYellow = new THREE.MeshStandardMaterial({ color: 0xc4880f, roughness: 0.55, metalness: 0.25 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.6, metalness: 0.3 });

    // Tracks
    const trackGeo = new THREE.BoxGeometry(0.7, 0.6, 5);
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(trackGeo, darkMat);
      track.position.set(side * 1.6, 0.3, 0);
      track.castShadow = true;
      this.group.add(track);
    }

    // Base platform
    const baseGeo = new THREE.BoxGeometry(3, 0.5, 4);
    const base = new THREE.Mesh(baseGeo, darkMat);
    base.position.set(0, 0.55, 0);
    base.castShadow = true;
    this.group.add(base);

    // Upper structure (slews)
    this.upperGroup = new THREE.Group();
    this.upperGroup.position.set(0, 0.8, 0);

    // Cab
    const cabGeo = new THREE.BoxGeometry(2.4, 1.8, 2.2);
    const cab = new THREE.Mesh(cabGeo, yellowMat);
    cab.position.set(0, 0.9, -0.4);
    cab.castShadow = true;
    this.upperGroup.add(cab);

    // Counterweight
    const cwGeo = new THREE.BoxGeometry(2.8, 1.0, 1.2);
    const cw = new THREE.Mesh(cwGeo, darkYellow);
    cw.position.set(0, 0.5, -1.8);
    cw.castShadow = true;
    this.upperGroup.add(cw);

    // Boom pivot
    this.boomPivot = new THREE.Group();
    this.boomPivot.position.set(0, 1.8, 0.7);

    // Boom arm
    const boomGeo = new THREE.BoxGeometry(0.45, 0.5, 6.5);
    const boom = new THREE.Mesh(boomGeo, yellowMat);
    boom.position.set(0, 0, 3.25);
    boom.castShadow = true;
    this.boomPivot.add(boom);

    // Stick (second arm segment)
    const stickPivot = new THREE.Group();
    stickPivot.position.set(0, -0.1, 6.5);

    const stickGeo = new THREE.BoxGeometry(0.35, 0.4, 4);
    const stick = new THREE.Mesh(stickGeo, yellowMat);
    stick.position.set(0, 0, 2);
    stick.castShadow = true;
    stickPivot.add(stick);

    // Bucket
    const bucketGeo = new THREE.BoxGeometry(2.0, 0.7, 1.2);
    const bucket = new THREE.Mesh(bucketGeo, metalMat);
    bucket.position.set(0, -0.2, 4.2);
    bucket.castShadow = true;
    stickPivot.add(bucket);

    this.boomPivot.add(stickPivot);
    this.upperGroup.add(this.boomPivot);
    this.group.add(this.upperGroup);
  }

  setSchedule(schedule: LoadingEvent[]): void {
    this.schedule = schedule;
  }

  update(time: number): void {
    let isLoading = false;
    for (let i = 0; i < this.schedule.length; i++) {
      if (time >= this.schedule[i].startTime && time < this.schedule[i].endTime) {
        isLoading = true;
        break;
      }
    }

    if (isLoading) {
      const cycleT = (time % Excavator.SCOOP_CYCLE) / Excavator.SCOOP_CYCLE;
      // Swing toward pile and back toward truck
      this.upperGroup.rotation.y = Math.cos(cycleT * Math.PI * 2) * 1.0;
      // Boom raises when swinging to truck, lowers when at pile
      this.boomPivot.rotation.x = Math.sin(cycleT * Math.PI * 2) * 0.25 - 0.05;
    } else {
      // Idle: facing forward, arm slightly raised
      this.upperGroup.rotation.y = 0;
      this.boomPivot.rotation.x = -0.2;
    }
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (obj.material instanceof THREE.Material) obj.material.dispose();
      }
    });
  }
}
