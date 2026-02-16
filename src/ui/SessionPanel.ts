import { AutonomySession, SessionToggleCallback, SessionManager } from '@/replay/SessionManager';

/**
 * Left-side panel for selecting which autonomy sessions are active.
 * - Checkbox: toggle session visibility (enable/disable)
 * - Click row: select session for telemetry display
 */
export class SessionPanel {
  private el: HTMLDivElement;
  private rows: Map<string, SessionRow> = new Map();
  private sessionManager: SessionManager;

  constructor(
    parent: HTMLElement,
    sessionManager: SessionManager,
    onChange: SessionToggleCallback,
  ) {
    this.sessionManager = sessionManager;

    this.el = document.createElement('div');
    this.el.className = 'session-panel panel';

    const header = document.createElement('div');
    header.className = 'panel-header';
    header.textContent = 'Autonomy Sessions';
    this.el.appendChild(header);

    const sessions = sessionManager.sessions;

    // "All" toggle
    const allRow = document.createElement('div');
    allRow.className = 'session-row session-row-all';

    const allCb = document.createElement('input');
    allCb.type = 'checkbox';
    allCb.id = 'session-all';
    allCb.checked = true;

    const allLabel = document.createElement('label');
    allLabel.htmlFor = allCb.id;
    allLabel.textContent = 'All Sessions';
    allLabel.className = 'session-label';

    allCb.addEventListener('change', () => {
      for (const session of sessions) {
        onChange(session.id, allCb.checked);
        const row = this.rows.get(session.id);
        if (row) row.checkbox.checked = allCb.checked;
      }
    });

    allRow.appendChild(allCb);
    allRow.appendChild(allLabel);
    this.el.appendChild(allRow);

    // Divider
    const divider = document.createElement('div');
    divider.className = 'session-divider';
    this.el.appendChild(divider);

    // Individual sessions
    for (const session of sessions) {
      const row = this.createSessionRow(session, onChange, allCb, sessions);
      this.rows.set(session.id, row);
    }

    // Listen for external selection changes (e.g. from clicking in 3D viewport)
    sessionManager.onSelect((selectedIds) => {
      this.updateSelectionHighlight(selectedIds);
    });

    // Initial highlight
    this.updateSelectionHighlight(sessionManager.selectedIds);

    parent.appendChild(this.el);
  }

  update(sessions: AutonomySession[]): void {
    for (const session of sessions) {
      const row = this.rows.get(session.id);
      if (!row) continue;

      if (session.lastFrame && session.enabled) {
        const speed = (session.lastFrame.speed * 3.6).toFixed(0);
        row.statsEl.textContent = speed + ' km/h';
        row.statsEl.style.opacity = '1';
      } else {
        row.statsEl.textContent = session.enabled ? '--' : 'off';
        row.statsEl.style.opacity = '0.4';
      }
    }
  }

  private updateSelectionHighlight(selectedIds: ReadonlySet<string>): void {
    for (const [id, row] of this.rows) {
      row.el.classList.toggle('selected', selectedIds.has(id));
    }
  }

  private createSessionRow(
    session: AutonomySession,
    onChange: SessionToggleCallback,
    allCb: HTMLInputElement,
    allSessions: AutonomySession[],
  ): SessionRow {
    const row = document.createElement('div');
    row.className = 'session-row';

    // Checkbox
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = 'session-' + session.id;
    cb.checked = session.enabled;

    // Color dot
    const dot = document.createElement('span');
    dot.className = 'session-dot';
    dot.style.backgroundColor = '#' + session.color.toString(16).padStart(6, '0');

    // Name
    const label = document.createElement('span');
    label.className = 'session-label';
    label.textContent = session.name;

    // Live speed stat
    const stats = document.createElement('span');
    stats.className = 'session-stats';
    stats.textContent = '--';

    // Checkbox toggles visibility
    cb.addEventListener('change', (e) => {
      e.stopPropagation();
      onChange(session.id, cb.checked);

      const allChecked = allSessions.every((s) => {
        const r = this.rows.get(s.id);
        return r ? r.checkbox.checked : true;
      });
      allCb.checked = allChecked;
      allCb.indeterminate = !allChecked && allSessions.some((s) => {
        const r = this.rows.get(s.id);
        return r ? r.checkbox.checked : false;
      });
    });

    // Clicking the row (not checkbox) selects for telemetry
    // Ctrl/Cmd+click toggles additive selection
    row.addEventListener('click', (e) => {
      if (e.target === cb) return; // Let checkbox handle its own click
      if (e.ctrlKey || e.metaKey) {
        this.sessionManager.toggleSelect(session.id);
      } else {
        this.sessionManager.select(session.id);
      }
    });

    row.appendChild(cb);
    row.appendChild(dot);
    row.appendChild(label);
    row.appendChild(stats);
    this.el.appendChild(row);

    return { el: row, checkbox: cb, statsEl: stats };
  }
}

interface SessionRow {
  el: HTMLDivElement;
  checkbox: HTMLInputElement;
  statsEl: HTMLSpanElement;
}
