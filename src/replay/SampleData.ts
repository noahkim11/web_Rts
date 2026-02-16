import { TelemetryFile, TelemetryFrame } from './TelemetryData';
import { ROUTES, getZone } from '@/zones/ZoneData';
import { LoadingEvent } from '@/vehicles/Excavator';

export interface SessionDefinition {
  id: string;
  name: string;
  color: number;
  traceColor: number;
  routeId: string;
  telemetry: TelemetryFile;
}

export interface GenerationResult {
  sessions: SessionDefinition[];
  loadingSchedule: LoadingEvent[];
}

// ── Constants ──

const FPS = 30;
const LOADING_DURATION = 10; // seconds for excavator to load one truck
const SHORT_DRIVE_TIME = 2.5; // seconds for park ↔ loading spot drive
const NUM_TRIPS = 3;

// Positions within the loading zone
export const EXCAVATOR_POS: [number, number] = [-65, -48];
const LOADING_SPOT: [number, number] = [-57, -50];
const QUEUE_APPROACH: [number, number] = [-42, -50];
const TRUCK_PARKS: [number, number][] = [
  [-48, -54],
  [-48, -46],
  [-42, -50],
];

// ── Truck configs ──

interface TruckConfig {
  routeId: string;
  sessionId: string;
  name: string;
  color: number;
  traceColor: number;
  dumpDwell: number;
}

const TRUCK_CONFIGS: TruckConfig[] = [
  {
    routeId: 'route-a',
    sessionId: 'session-1',
    name: 'Deere 460E #1 — Route Alpha',
    color: 0xe8a317,
    traceColor: 0xffcc00,
    dumpDwell: 12,
  },
  {
    routeId: 'route-b',
    sessionId: 'session-2',
    name: 'Deere 460E #2 — Route Beta',
    color: 0x2ecc71,
    traceColor: 0x00ff88,
    dumpDwell: 20,
  },
  {
    routeId: 'route-c',
    sessionId: 'session-3',
    name: 'Deere 460E #3 — Route Gamma',
    color: 0x3498db,
    traceColor: 0x00ccff,
    dumpDwell: 8,
  },
];

// ── Math utilities ──

function headingToQuat(heading: number): [number, number, number, number] {
  const h = heading * 0.5;
  return [0, Math.sin(h), 0, Math.cos(h)];
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function buildSmoothPath(waypoints: [number, number][]): [number, number][] {
  const n = waypoints.length;
  if (n < 2) return [...waypoints];

  const raw: [number, number][] = [];
  const subsPerSeg = 20;

  for (let i = 0; i < n - 1; i++) {
    const p0 = waypoints[Math.max(0, i - 1)];
    const p1 = waypoints[i];
    const p2 = waypoints[i + 1];
    const p3 = waypoints[Math.min(n - 1, i + 2)];

    for (let j = 0; j < subsPerSeg; j++) {
      const t = j / subsPerSeg;
      raw.push([
        catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        catmullRom(p0[1], p1[1], p2[1], p3[1], t),
      ]);
    }
  }
  raw.push(waypoints[n - 1]);

  const cumDist: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const dx = raw[i][0] - raw[i - 1][0];
    const dz = raw[i][1] - raw[i - 1][1];
    cumDist.push(cumDist[i - 1] + Math.sqrt(dx * dx + dz * dz));
  }

  const totalDist = cumDist[cumDist.length - 1];
  const numSamples = Math.max(2, Math.ceil(totalDist / 2));
  const result: [number, number][] = [];

  let rawIdx = 0;
  for (let i = 0; i <= numSamples; i++) {
    const targetDist = (i / numSamples) * totalDist;
    while (rawIdx < raw.length - 2 && cumDist[rawIdx + 1] < targetDist) rawIdx++;
    const segLen = cumDist[rawIdx + 1] - cumDist[rawIdx];
    const t = segLen > 0 ? (targetDist - cumDist[rawIdx]) / segLen : 0;
    result.push([
      raw[rawIdx][0] + (raw[rawIdx + 1][0] - raw[rawIdx][0]) * t,
      raw[rawIdx][1] + (raw[rawIdx + 1][1] - raw[rawIdx][1]) * t,
    ]);
  }
  return result;
}

function speedProfile(normalizedT: number): number {
  const rampUp = 0.1;
  const rampDown = 0.1;
  let factor: number;
  if (normalizedT < rampUp) factor = normalizedT / rampUp;
  else if (normalizedT > 1 - rampDown) factor = (1 - normalizedT) / rampDown;
  else factor = 1;
  factor = factor * factor * (3 - 2 * factor);
  return 1.5 + factor * 7.5; // 1.5–9 m/s
}

// ── Travel time computation ──

function computeTravelTime(path: [number, number][]): number {
  if (path.length < 2) return 0;
  const segDists: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0];
    const dz = path[i][1] - path[i - 1][1];
    segDists.push(Math.sqrt(dx * dx + dz * dz));
  }
  const totalDist = segDists.reduce((a, b) => a + b, 0);
  let cumDist = 0;
  let time = 0;
  for (let i = 0; i < segDists.length; i++) {
    cumDist += segDists[i];
    time += segDists[i] / speedProfile(cumDist / totalDist);
  }
  return time;
}

// ── Frame generation ──

function buildFramesFromPath(
  path: [number, number][],
  timeOffset: number,
  prevFrames: TelemetryFrame[],
  loadLevel = 0,
): TelemetryFrame[] {
  if (path.length < 2) return [];

  const segDists: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i][0] - path[i - 1][0];
    const dz = path[i][1] - path[i - 1][1];
    segDists.push(Math.sqrt(dx * dx + dz * dz));
  }
  const totalDist = segDists.reduce((a, b) => a + b, 0);

  const pathTimes: number[] = [0];
  let cumDist = 0;
  for (let i = 0; i < segDists.length; i++) {
    cumDist += segDists[i];
    const speed = speedProfile(cumDist / totalDist);
    pathTimes.push(pathTimes[i] + segDists[i] / speed);
  }
  const totalTime = pathTimes[pathTimes.length - 1];

  const dt = 1 / FPS;
  const frames: TelemetryFrame[] = [];
  let pathIdx = 0;

  for (let t = dt; t <= totalTime; t += dt) {
    while (pathIdx < pathTimes.length - 2 && pathTimes[pathIdx + 1] < t) pathIdx++;

    const segTime = pathTimes[pathIdx + 1] - pathTimes[pathIdx];
    const alpha = segTime > 0 ? (t - pathTimes[pathIdx]) / segTime : 0;

    const x = path[pathIdx][0] + (path[pathIdx + 1][0] - path[pathIdx][0]) * alpha;
    const z = path[pathIdx][1] + (path[pathIdx + 1][1] - path[pathIdx][1]) * alpha;

    const lookAhead = Math.min(pathIdx + 1, path.length - 1);
    const dx = path[lookAhead][0] - path[Math.max(0, pathIdx)][0];
    const dz = path[lookAhead][1] - path[Math.max(0, pathIdx)][1];
    const heading = Math.atan2(dx, dz);

    const normalizedT = Math.min(1, t / totalTime);
    const speed = speedProfile(normalizedT);

    let steer = 0;
    const allPrev = prevFrames.length > 0 ? prevFrames : frames;
    const lastFrame = frames.length > 0 ? frames[frames.length - 1] : allPrev[allPrev.length - 1];
    if (lastFrame) {
      const prevHeading = Math.atan2(
        2 * (lastFrame.rot[3] * lastFrame.rot[1]),
        1 - 2 * (lastFrame.rot[1] * lastFrame.rot[1]),
      );
      let dHeading = heading - prevHeading;
      if (dHeading > Math.PI) dHeading -= Math.PI * 2;
      if (dHeading < -Math.PI) dHeading += Math.PI * 2;
      steer = Math.max(-1, Math.min(1, dHeading * 3));
    }

    frames.push({
      t: timeOffset + t,
      pos: [x, 0, z],
      rot: headingToQuat(heading),
      speed,
      steer,
      load: loadLevel,
    });
  }
  return frames;
}

function buildDwellFrames(
  x: number, z: number, heading: number,
  duration: number, timeOffset: number,
  loadFrom = 0, loadTo = 0,
): TelemetryFrame[] {
  const dt = 1 / FPS;
  const frames: TelemetryFrame[] = [];
  const rot = headingToQuat(heading);
  for (let t = dt; t <= duration; t += dt) {
    const alpha = duration > 0 ? t / duration : 1;
    const load = loadFrom + (loadTo - loadFrom) * alpha;
    frames.push({ t: timeOffset + t, pos: [x, 0, z], rot, speed: 0, steer: 0, load });
  }
  return frames;
}

function buildShortDrive(
  from: [number, number],
  to: [number, number],
  timeOffset: number,
  loadLevel = 0,
): TelemetryFrame[] {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const dist = Math.sqrt(dx * dx + dz * dz);
  const heading = Math.atan2(dx, dz);
  const rot = headingToQuat(heading);
  const duration = SHORT_DRIVE_TIME;
  const dt = 1 / FPS;
  const frames: TelemetryFrame[] = [];

  for (let t = dt; t <= duration; t += dt) {
    const alpha = t / duration;
    const smooth = alpha * alpha * (3 - 2 * alpha);
    const speed = 6 * alpha * (1 - alpha) * (dist / duration);
    frames.push({
      t: timeOffset + t,
      pos: [from[0] + dx * smooth, 0, from[1] + dz * smooth],
      rot,
      speed,
      steer: 0,
      load: loadLevel,
    });
  }
  return frames;
}

function headingFrom(from: [number, number], to: [number, number]): number {
  return Math.atan2(to[0] - from[0], to[1] - from[1]);
}

// ── Queue simulation ──

interface TripSchedule {
  queueArriveTime: number;
  queueWaitDuration: number;
  loadStartTime: number;
  loadEndTime: number;
}

interface SimEvent {
  time: number;
  truckIndex: number;
  type: 'arrive_loading' | 'depart_loading' | 'arrive_dump' | 'depart_dump';
}

function simulateQueue(
  configs: TruckConfig[],
  forwardTravelTimes: number[],
  returnTravelTimes: number[],
): { truckTrips: TripSchedule[][]; loadingEvents: LoadingEvent[] } {
  const events: SimEvent[] = [];
  for (let i = 0; i < configs.length; i++) {
    events.push({ time: 0, truckIndex: i, type: 'arrive_loading' });
  }
  events.sort((a, b) => a.time - b.time);

  let excavatorFreeAt = 0;
  const truckTrips: TripSchedule[][] = configs.map(() => []);
  const loadingEvents: LoadingEvent[] = [];
  const tripsRemaining = configs.map(() => NUM_TRIPS);

  while (events.length > 0) {
    const ev = events.shift()!;
    const i = ev.truckIndex;

    switch (ev.type) {
      case 'arrive_loading': {
        if (tripsRemaining[i] <= 0) break;
        const queueWait = Math.max(0, excavatorFreeAt - ev.time);
        const loadStart = ev.time + queueWait + SHORT_DRIVE_TIME;
        const loadEnd = loadStart + LOADING_DURATION;
        excavatorFreeAt = loadEnd;

        truckTrips[i].push({
          queueArriveTime: ev.time,
          queueWaitDuration: queueWait,
          loadStartTime: loadStart,
          loadEndTime: loadEnd,
        });

        loadingEvents.push({
          sessionId: configs[i].sessionId,
          startTime: loadStart,
          endTime: loadEnd,
        });

        events.push({ time: loadEnd, truckIndex: i, type: 'depart_loading' });
        events.sort((a, b) => a.time - b.time);
        break;
      }
      case 'depart_loading': {
        events.push({
          time: ev.time + forwardTravelTimes[i],
          truckIndex: i,
          type: 'arrive_dump',
        });
        events.sort((a, b) => a.time - b.time);
        break;
      }
      case 'arrive_dump': {
        events.push({
          time: ev.time + configs[i].dumpDwell,
          truckIndex: i,
          type: 'depart_dump',
        });
        events.sort((a, b) => a.time - b.time);
        break;
      }
      case 'depart_dump': {
        tripsRemaining[i]--;
        if (tripsRemaining[i] > 0) {
          events.push({
            time: ev.time + returnTravelTimes[i],
            truckIndex: i,
            type: 'arrive_loading',
          });
          events.sort((a, b) => a.time - b.time);
        }
        break;
      }
    }
  }

  loadingEvents.sort((a, b) => a.startTime - b.startTime);
  return { truckTrips, loadingEvents };
}

// ── Main generation ──

export function generateAllSessions(): GenerationResult {
  const sessions: SessionDefinition[] = [];

  // Build paths and travel times per truck
  const forwardPaths: [number, number][][] = [];
  const returnPaths: [number, number][][] = [];
  const forwardTravelTimes: number[] = [];
  const returnTravelTimes: number[] = [];

  for (let i = 0; i < TRUCK_CONFIGS.length; i++) {
    const cfg = TRUCK_CONFIGS[i];
    const route = ROUTES.find((r) => r.id === cfg.routeId)!;
    const toZone = getZone(route.to)!;

    const fwdWaypoints: [number, number][] = [
      LOADING_SPOT,
      QUEUE_APPROACH,
      ...route.waypoints,
      toZone.position,
    ];
    const retWaypoints: [number, number][] = [
      toZone.position,
      ...([...route.waypoints].reverse()),
      QUEUE_APPROACH,
      TRUCK_PARKS[i],
    ];

    const fwdPath = buildSmoothPath(fwdWaypoints);
    const retPath = buildSmoothPath(retWaypoints);
    forwardPaths.push(fwdPath);
    returnPaths.push(retPath);
    forwardTravelTimes.push(computeTravelTime(fwdPath));
    returnTravelTimes.push(computeTravelTime(retPath));
  }

  // Run queue simulation
  const { truckTrips, loadingEvents } = simulateQueue(
    TRUCK_CONFIGS,
    forwardTravelTimes,
    returnTravelTimes,
  );

  // Generate frames per truck
  for (let i = 0; i < TRUCK_CONFIGS.length; i++) {
    const cfg = TRUCK_CONFIGS[i];
    const route = ROUTES.find((r) => r.id === cfg.routeId)!;
    const toZone = getZone(route.to)!;
    const trips = truckTrips[i];
    const parkPos = TRUCK_PARKS[i];

    const headingAtPark = headingFrom(parkPos, EXCAVATOR_POS);
    const headingAtLoad = headingFrom(LOADING_SPOT, EXCAVATOR_POS);

    const allFrames: TelemetryFrame[] = [];

    // Initial frame
    allFrames.push({
      t: 0,
      pos: [parkPos[0], 0, parkPos[1]],
      rot: headingToQuat(headingAtPark),
      speed: 0,
      steer: 0,
    });

    for (let tripIdx = 0; tripIdx < trips.length; tripIdx++) {
      const trip = trips[tripIdx];
      let currentTime = trip.queueArriveTime;

      // 1. Queue wait at park position
      if (trip.queueWaitDuration > 0) {
        allFrames.push(...buildDwellFrames(
          parkPos[0], parkPos[1], headingAtPark,
          trip.queueWaitDuration, currentTime,
        ));
        currentTime += trip.queueWaitDuration;
      }

      // 2. Drive from park to loading spot (empty)
      allFrames.push(...buildShortDrive(parkPos, LOADING_SPOT, currentTime, 0));
      currentTime += SHORT_DRIVE_TIME;

      // 3. Loading dwell (ramp 0 → 1)
      allFrames.push(...buildDwellFrames(
        LOADING_SPOT[0], LOADING_SPOT[1], headingAtLoad,
        LOADING_DURATION, currentTime, 0, 1,
      ));
      currentTime += LOADING_DURATION;

      // 4. Forward haul (full)
      const fwd = buildFramesFromPath(forwardPaths[i], currentTime, allFrames, 1);
      allFrames.push(...fwd);
      if (fwd.length > 0) currentTime = fwd[fwd.length - 1].t;

      // 5. Dump dwell (ramp 1 → 0)
      const lastFwd = allFrames[allFrames.length - 1];
      const dumpHeading = Math.atan2(
        2 * (lastFwd.rot[3] * lastFwd.rot[1]),
        1 - 2 * (lastFwd.rot[1] * lastFwd.rot[1]),
      );
      allFrames.push(...buildDwellFrames(
        toZone.position[0], toZone.position[1], dumpHeading,
        cfg.dumpDwell, currentTime, 1, 0,
      ));
      currentTime += cfg.dumpDwell;

      // 6. Return haul (empty)
      const ret = buildFramesFromPath(returnPaths[i], currentTime, allFrames, 0);
      allFrames.push(...ret);
      if (ret.length > 0) currentTime = ret[ret.length - 1].t;
    }

    sessions.push({
      id: cfg.sessionId,
      name: cfg.name,
      color: cfg.color,
      traceColor: cfg.traceColor,
      routeId: cfg.routeId,
      telemetry: {
        metadata: {
          vehicle: cfg.name.split(' — ')[0] || cfg.name,
          site: 'Demo Site',
          date: '2025-03-15',
        },
        frames: allFrames,
      },
    });
  }

  return { sessions, loadingSchedule: loadingEvents };
}
