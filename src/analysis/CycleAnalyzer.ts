import { AutonomySession } from '@/replay/SessionManager';
import { getZoneAtPosition } from '@/zones/ZoneData';

export type PhaseType = 'loading' | 'hauling' | 'dumping' | 'returning';

export interface CyclePhase {
  type: PhaseType;
  startTime: number;
  endTime: number;
  duration: number;
  distance: number;
  avgSpeed: number;
}

export interface Cycle {
  index: number;
  phases: CyclePhase[];
  totalTime: number;
}

export interface SessionAnalysis {
  sessionId: string;
  sessionName: string;
  sessionColor: number;
  routeId: string;
  cycles: Cycle[];
  totalTime: number;
  utilization: number;
  avgCycleTime: number;
  cyclesPerHour: number;
  avgHaulSpeed: number;
  totalDistance: number;
}

export const PHASE_COLORS: Record<PhaseType, string> = {
  loading: '#2196f3',
  hauling: '#4caf50',
  dumping: '#ff9800',
  returning: '#ab47bc',
};

export const PHASE_LABELS: Record<PhaseType, string> = {
  loading: 'Load',
  hauling: 'Haul',
  dumping: 'Dump',
  returning: 'Return',
};

/**
 * Analyze a session's telemetry to extract cycle phases and productivity metrics.
 *
 * Phase detection uses a state machine driven by zone presence:
 *   loading zone → hauling (transit) → dump zone → returning (transit) → loading zone ...
 */
export function analyzeSession(session: AutonomySession): SessionAnalysis {
  const frames = session.telemetry.frames;
  if (frames.length < 2) {
    return emptyAnalysis(session);
  }

  // Detect phases via zone transitions
  const phases: CyclePhase[] = [];
  let currentType: PhaseType = detectInitialPhase(frames[0]);
  let phaseStart = frames[0].t;
  let phaseDist = 0;

  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const pf = frames[i - 1];

    // Accumulate distance
    const dx = f.pos[0] - pf.pos[0];
    const dz = f.pos[2] - pf.pos[2];
    phaseDist += Math.sqrt(dx * dx + dz * dz);

    const nextType = detectPhaseType(f, currentType);

    if (nextType !== currentType) {
      // Close current phase
      const duration = f.t - phaseStart;
      if (duration > 0.1) {
        phases.push({
          type: currentType,
          startTime: phaseStart,
          endTime: f.t,
          duration,
          distance: phaseDist,
          avgSpeed: duration > 0 ? phaseDist / duration : 0,
        });
      }
      currentType = nextType;
      phaseStart = f.t;
      phaseDist = 0;
    }
  }

  // Close final phase
  const lastT = frames[frames.length - 1].t;
  const finalDuration = lastT - phaseStart;
  if (finalDuration > 0.1) {
    phases.push({
      type: currentType,
      startTime: phaseStart,
      endTime: lastT,
      duration: finalDuration,
      distance: phaseDist,
      avgSpeed: finalDuration > 0 ? phaseDist / finalDuration : 0,
    });
  }

  // Group phases into cycles
  // A cycle starts at a loading phase and ends when the next loading phase begins
  const cycles: Cycle[] = [];
  let cyclePhases: CyclePhase[] = [];

  for (const phase of phases) {
    if (phase.type === 'loading' && cyclePhases.length > 0) {
      // Previous phases form a complete or partial cycle
      if (hasHaulAndDump(cyclePhases)) {
        cycles.push(buildCycle(cycles.length, cyclePhases));
      }
      cyclePhases = [phase];
    } else {
      cyclePhases.push(phase);
    }
  }
  // Final group
  if (cyclePhases.length > 0 && hasHaulAndDump(cyclePhases)) {
    cycles.push(buildCycle(cycles.length, cyclePhases));
  }

  // Compute summary metrics
  const totalTime = lastT - frames[0].t;
  let movingTime = 0;
  let movingDist = 0;
  let haulTime = 0;
  let haulDist = 0;

  for (const phase of phases) {
    if (phase.type === 'hauling' || phase.type === 'returning') {
      movingTime += phase.duration;
      movingDist += phase.distance;
    }
    if (phase.type === 'hauling') {
      haulTime += phase.duration;
      haulDist += phase.distance;
    }
  }

  const utilization = totalTime > 0 ? (movingTime / totalTime) * 100 : 0;
  const avgCycleTime = cycles.length > 0
    ? cycles.reduce((s, c) => s + c.totalTime, 0) / cycles.length
    : 0;
  const cyclesPerHour = avgCycleTime > 0 ? 3600 / avgCycleTime : 0;
  const avgHaulSpeed = haulTime > 0 ? (haulDist / haulTime) * 3.6 : 0; // km/h

  return {
    sessionId: session.id,
    sessionName: session.name,
    sessionColor: session.color,
    routeId: session.routeId,
    cycles,
    totalTime,
    utilization,
    avgCycleTime,
    cyclesPerHour,
    avgHaulSpeed,
    totalDistance: movingDist,
  };
}

function detectInitialPhase(frame: { pos: [number, number, number] }): PhaseType {
  const zone = getZoneAtPosition(frame.pos[0], frame.pos[2]);
  if (zone) {
    return zone.type === 'loading' ? 'loading' : 'dumping';
  }
  return 'hauling';
}

function detectPhaseType(
  frame: { pos: [number, number, number]; speed: number },
  current: PhaseType,
): PhaseType {
  const zone = getZoneAtPosition(frame.pos[0], frame.pos[2]);

  if (zone) {
    if (zone.type === 'loading') return 'loading';
    return 'dumping';
  }

  // In transit — direction depends on what we just left
  if (current === 'loading') return 'hauling';
  if (current === 'dumping') return 'returning';
  // Still in same transit phase
  return current;
}

function hasHaulAndDump(phases: CyclePhase[]): boolean {
  let hasHaul = false;
  let hasDump = false;
  for (const p of phases) {
    if (p.type === 'hauling') hasHaul = true;
    if (p.type === 'dumping') hasDump = true;
  }
  return hasHaul || hasDump;
}

function buildCycle(index: number, phases: CyclePhase[]): Cycle {
  const totalTime = phases.reduce((s, p) => s + p.duration, 0);
  return { index, phases, totalTime };
}

function emptyAnalysis(session: AutonomySession): SessionAnalysis {
  return {
    sessionId: session.id,
    sessionName: session.name,
    sessionColor: session.color,
    routeId: session.routeId,
    cycles: [],
    totalTime: 0,
    utilization: 0,
    avgCycleTime: 0,
    cyclesPerHour: 0,
    avgHaulSpeed: 0,
    totalDistance: 0,
  };
}
