import { SessionManager, AutonomySession } from '@/replay/SessionManager';

/**
 * Telemetry display for selected vehicle(s).
 * Stacks rows vertically when multiple sessions are selected.
 * Renders directly into the provided parent element.
 */
export class HUD {
  private container: HTMLElement;
  private noSelection: HTMLSpanElement;
  private rowPool: TelemetryRow[] = [];
  private activeRows = 0;

  constructor(parent: HTMLElement) {
    this.container = parent;

    this.noSelection = document.createElement('span');
    this.noSelection.className = 'telemetry-empty';
    this.noSelection.textContent = 'Click a vehicle to view telemetry';
    this.container.appendChild(this.noSelection);
  }

  update(sessionManager: SessionManager): void {
    const selected = sessionManager.getSelectedSessions();

    if (selected.length === 0) {
      this.noSelection.style.display = '';
      this.hideAllRows();
      return;
    }

    this.noSelection.style.display = 'none';

    // Ensure enough rows exist
    while (this.rowPool.length < selected.length) {
      const row = new TelemetryRow();
      this.container.appendChild(row.el);
      this.rowPool.push(row);
    }

    // Update visible rows
    for (let i = 0; i < selected.length; i++) {
      const row = this.rowPool[i];
      row.el.style.display = '';
      this.updateRow(row, selected[i]);
    }

    // Hide extra rows
    for (let i = selected.length; i < this.activeRows; i++) {
      this.rowPool[i].el.style.display = 'none';
    }

    this.activeRows = selected.length;
  }

  private updateRow(row: TelemetryRow, session: AutonomySession): void {
    const colorHex = '#' + session.color.toString(16).padStart(6, '0');
    row.dotEl.style.backgroundColor = colorHex;
    row.nameEl.textContent = session.name;

    if (!session.enabled || !session.lastFrame) {
      row.speedVal.textContent = '--';
      row.posVal.textContent = '--';
      row.headingVal.textContent = '--';
      row.steerVal.textContent = '--';
      row.zoneVal.textContent = '--';
      return;
    }

    const frame = session.lastFrame;
    row.speedVal.textContent = (frame.speed * 3.6).toFixed(1) + ' km/h';
    row.posVal.textContent =
      frame.pos[0].toFixed(1) + ', ' +
      frame.pos[1].toFixed(1) + ', ' +
      frame.pos[2].toFixed(1);

    const heading = quatToYaw(frame.rot[0], frame.rot[1], frame.rot[2], frame.rot[3]);
    row.headingVal.textContent = ((heading * 180) / Math.PI).toFixed(1) + '\u00B0';
    row.steerVal.textContent = (frame.steer * 100).toFixed(0) + '%';
    row.zoneVal.textContent = session.zoneStatus;
  }

  private hideAllRows(): void {
    for (let i = 0; i < this.activeRows; i++) {
      this.rowPool[i].el.style.display = 'none';
    }
    this.activeRows = 0;
  }
}

/** A single telemetry row with all its DOM elements */
class TelemetryRow {
  readonly el: HTMLDivElement;
  readonly dotEl: HTMLSpanElement;
  readonly nameEl: HTMLSpanElement;
  readonly speedVal: HTMLSpanElement;
  readonly posVal: HTMLSpanElement;
  readonly headingVal: HTMLSpanElement;
  readonly steerVal: HTMLSpanElement;
  readonly zoneVal: HTMLSpanElement;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'telemetry-row';

    // Vehicle indicator (dot + name)
    const vehicleGroup = document.createElement('div');
    vehicleGroup.className = 'telemetry-vehicle';

    this.dotEl = document.createElement('span');
    this.dotEl.className = 'telemetry-dot';

    this.nameEl = document.createElement('span');
    this.nameEl.className = 'telemetry-name';
    this.nameEl.textContent = '--';

    vehicleGroup.appendChild(this.dotEl);
    vehicleGroup.appendChild(this.nameEl);
    this.el.appendChild(vehicleGroup);

    this.el.appendChild(createSep());

    this.speedVal = this.addCell('SPD');
    this.el.appendChild(createSep());
    this.posVal = this.addCell('POS');
    this.el.appendChild(createSep());
    this.headingVal = this.addCell('HDG');
    this.el.appendChild(createSep());
    this.steerVal = this.addCell('STR');
    this.el.appendChild(createSep());
    this.zoneVal = this.addCell('ZONE');
  }

  private addCell(label: string): HTMLSpanElement {
    const cell = document.createElement('div');
    cell.className = 'telemetry-cell';

    const lbl = document.createElement('span');
    lbl.className = 'telemetry-cell-label';
    lbl.textContent = label;

    const val = document.createElement('span');
    val.className = 'telemetry-cell-value';
    val.textContent = '--';

    cell.appendChild(lbl);
    cell.appendChild(val);
    this.el.appendChild(cell);

    return val;
  }
}

function createSep(): HTMLSpanElement {
  const sep = document.createElement('span');
  sep.className = 'telemetry-sep';
  return sep;
}

function quatToYaw(x: number, y: number, z: number, w: number): number {
  return Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z));
}
