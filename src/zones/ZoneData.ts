/**
 * Zone and route definitions for the construction site.
 * Zones are loading/unloading areas. Routes connect them.
 */

export interface Zone {
  id: string;
  name: string;
  shortName: string;
  type: 'loading' | 'unloading';
  position: [number, number]; // world [x, z]
  radius: number;
  color: number;
}

export interface Route {
  id: string;
  name: string;
  from: string; // zone id
  to: string;   // zone id
  waypoints: [number, number][]; // intermediate XZ waypoints (not including zone centers)
}

export const ZONES: Zone[] = [
  {
    id: 'loading',
    name: 'Loading Zone',
    shortName: 'Loading',
    type: 'loading',
    position: [-60, -50],
    radius: 25,
    color: 0x2196f3,
  },
  {
    id: 'unload-a',
    name: 'Dump Site Alpha',
    shortName: 'Dump A',
    type: 'unloading',
    position: [140, -80],
    radius: 20,
    color: 0xff5722,
  },
  {
    id: 'unload-b',
    name: 'Dump Site Beta',
    shortName: 'Dump B',
    type: 'unloading',
    position: [-100, 140],
    radius: 20,
    color: 0xff9800,
  },
  {
    id: 'unload-c',
    name: 'Dump Site Gamma',
    shortName: 'Dump C',
    type: 'unloading',
    position: [110, 130],
    radius: 20,
    color: 0xf44336,
  },
];

export const ROUTES: Route[] = [
  {
    id: 'route-a',
    name: 'Route Alpha',
    from: 'loading',
    to: 'unload-a',
    waypoints: [[0, -55], [40, -60], [80, -70], [110, -75]],
  },
  {
    id: 'route-b',
    name: 'Route Beta',
    from: 'loading',
    to: 'unload-b',
    waypoints: [[-65, -10], [-70, 30], [-80, 70], [-90, 110]],
  },
  {
    id: 'route-c',
    name: 'Route Gamma',
    from: 'loading',
    to: 'unload-c',
    waypoints: [[-20, -15], [10, 15], [40, 50], [70, 85]],
  },
];

/** Look up a zone by id */
export function getZone(id: string): Zone | undefined {
  return ZONES.find((z) => z.id === id);
}

/** Look up a route by id */
export function getRoute(id: string): Route | undefined {
  return ROUTES.find((r) => r.id === id);
}

/**
 * Determine which zone (if any) a world position is inside.
 * Returns the zone, or null if in transit.
 */
export function getZoneAtPosition(x: number, z: number): Zone | null {
  for (let i = 0; i < ZONES.length; i++) {
    const zone = ZONES[i];
    const dx = x - zone.position[0];
    const dz = z - zone.position[1];
    if (dx * dx + dz * dz <= zone.radius * zone.radius) {
      return zone;
    }
  }
  return null;
}
