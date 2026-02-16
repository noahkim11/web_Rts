import { SessionManager, AutonomySession } from '@/replay/SessionManager';
import {
  analyzeSession,
  SessionAnalysis,
  PHASE_COLORS,
  PHASE_LABELS,
  PhaseType,
} from '@/analysis/CycleAnalyzer';

const BAR_HEIGHT = 14;
const BAR_GAP = 3;
const LABEL_WIDTH = 52;
const STAT_COL_WIDTH = 56;
const CANVAS_PAD = 4;

/**
 * Compact cycle efficiency chart.
 * Shows stacked horizontal bars per cycle (color-coded by phase)
 * plus summary productivity metrics for each selected session.
 */
export class CycleChart {
  private el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private statsEl: HTMLDivElement;
  private legendEl: HTMLDivElement;
  private cachedAnalyses: Map<string, SessionAnalysis> = new Map();

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'cycle-chart panel';

    const header = document.createElement('div');
    header.className = 'panel-header';
    header.textContent = 'Cycle Efficiency';
    this.el.appendChild(header);

    // Phase legend
    this.legendEl = document.createElement('div');
    this.legendEl.className = 'cycle-legend';
    const phases: PhaseType[] = ['loading', 'hauling', 'dumping', 'returning'];
    for (const p of phases) {
      const item = document.createElement('span');
      item.className = 'cycle-legend-item';
      const dot = document.createElement('span');
      dot.className = 'cycle-legend-dot';
      dot.style.backgroundColor = PHASE_COLORS[p];
      const lbl = document.createElement('span');
      lbl.textContent = PHASE_LABELS[p];
      item.appendChild(dot);
      item.appendChild(lbl);
      this.legendEl.appendChild(item);
    }
    this.el.appendChild(this.legendEl);

    // Canvas for cycle bars
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cycle-canvas';
    this.canvas.width = 280;
    this.canvas.height = 10;
    this.ctx = this.canvas.getContext('2d')!;
    this.el.appendChild(this.canvas);

    // Stats summary
    this.statsEl = document.createElement('div');
    this.statsEl.className = 'cycle-stats';
    this.el.appendChild(this.statsEl);

    parent.appendChild(this.el);
  }

  update(sessionManager: SessionManager): void {
    const selected = sessionManager.getSelectedSessions();

    if (selected.length === 0) {
      this.canvas.height = 0;
      this.statsEl.innerHTML = '';
      return;
    }

    // Analyze each selected session (cached)
    const analyses: SessionAnalysis[] = [];
    for (const s of selected) {
      let a = this.cachedAnalyses.get(s.id);
      if (!a) {
        a = analyzeSession(s);
        this.cachedAnalyses.set(s.id, a);
      }
      analyses.push(a);
    }

    this.renderBars(analyses);
    this.renderStats(analyses);
  }

  private renderBars(analyses: SessionAnalysis[]): void {
    const ctx = this.ctx;
    const width = 280;

    // Count total rows needed
    let totalRows = 0;
    for (const a of analyses) {
      if (analyses.length > 1) totalRows++; // session label row
      totalRows += Math.max(1, a.cycles.length);
    }

    const height = totalRows * (BAR_HEIGHT + BAR_GAP) + CANVAS_PAD * 2;
    this.canvas.width = width;
    this.canvas.height = height;

    ctx.clearRect(0, 0, width, height);

    // Find max cycle time across all analyses for consistent scale
    let maxCycleTime = 0;
    for (const a of analyses) {
      for (const c of a.cycles) {
        if (c.totalTime > maxCycleTime) maxCycleTime = c.totalTime;
      }
    }
    if (maxCycleTime === 0) maxCycleTime = 1;

    const barAreaWidth = width - LABEL_WIDTH - STAT_COL_WIDTH - CANVAS_PAD * 2;
    let y = CANVAS_PAD;

    for (const a of analyses) {
      // Session label row if multi-select
      if (analyses.length > 1) {
        ctx.fillStyle = '#' + a.sessionColor.toString(16).padStart(6, '0');
        ctx.font = 'bold 10px Arial';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(
          a.sessionName.split(' — ')[0] || a.sessionName,
          CANVAS_PAD,
          y + BAR_HEIGHT / 2,
        );
        y += BAR_HEIGHT + BAR_GAP;
      }

      if (a.cycles.length === 0) {
        ctx.fillStyle = '#555';
        ctx.font = '10px Arial';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText('No complete cycles', LABEL_WIDTH, y + BAR_HEIGHT / 2);
        y += BAR_HEIGHT + BAR_GAP;
        continue;
      }

      for (const cycle of a.cycles) {
        // Cycle label
        ctx.fillStyle = '#888';
        ctx.font = '10px Arial';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(`C${cycle.index + 1}`, CANVAS_PAD, y + BAR_HEIGHT / 2);

        // Stacked bar
        let x = LABEL_WIDTH;
        for (const phase of cycle.phases) {
          const w = (phase.duration / maxCycleTime) * barAreaWidth;
          ctx.fillStyle = PHASE_COLORS[phase.type];
          ctx.globalAlpha = 0.85;
          roundRect(ctx, x, y, Math.max(1, w), BAR_HEIGHT, 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          x += w;
        }

        // Cycle time label
        ctx.fillStyle = '#aaa';
        ctx.font = '10px Arial';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'right';
        ctx.fillText(
          formatTime(cycle.totalTime),
          width - CANVAS_PAD,
          y + BAR_HEIGHT / 2,
        );

        y += BAR_HEIGHT + BAR_GAP;
      }
    }
  }

  private renderStats(analyses: SessionAnalysis[]): void {
    this.statsEl.innerHTML = '';

    for (const a of analyses) {
      const row = document.createElement('div');
      row.className = 'cycle-stats-row';

      if (analyses.length > 1) {
        const dot = document.createElement('span');
        dot.className = 'cycle-stats-dot';
        dot.style.backgroundColor = '#' + a.sessionColor.toString(16).padStart(6, '0');
        row.appendChild(dot);
      }

      row.appendChild(this.statCell('Cycles', `${a.cycles.length}`));
      row.appendChild(this.statCell('Avg Cycle', formatTime(a.avgCycleTime)));
      row.appendChild(this.statCell('Util', `${a.utilization.toFixed(0)}%`));
      row.appendChild(this.statCell('C/hr', a.cyclesPerHour.toFixed(1)));
      row.appendChild(this.statCell('Avg Spd', `${a.avgHaulSpeed.toFixed(1)}`));

      this.statsEl.appendChild(row);
    }
  }

  private statCell(label: string, value: string): HTMLSpanElement {
    const cell = document.createElement('span');
    cell.className = 'cycle-stat-cell';
    const lbl = document.createElement('span');
    lbl.className = 'cycle-stat-label';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = 'cycle-stat-value';
    val.textContent = value;
    cell.appendChild(lbl);
    cell.appendChild(val);
    return cell;
  }
}

function formatTime(seconds: number): string {
  if (seconds < 60) return seconds.toFixed(0) + 's';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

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
