export interface QualitySettings {
  preset: 'low' | 'medium' | 'high' | 'ultra';
  viewDistance: number;     // Terrain view distance in chunks
  shadows: boolean;
  antialias: boolean;
  pixelRatio: number;
}

const PRESETS: Record<string, Omit<QualitySettings, 'preset'>> = {
  low:    { viewDistance: 3, shadows: false, antialias: false, pixelRatio: 1 },
  medium: { viewDistance: 5, shadows: true,  antialias: false, pixelRatio: 1 },
  high:   { viewDistance: 7, shadows: true,  antialias: true,  pixelRatio: Math.min(window.devicePixelRatio, 2) },
  ultra:  { viewDistance: 10, shadows: true, antialias: true,  pixelRatio: window.devicePixelRatio },
};

const STORAGE_KEY = 'rts-replay-settings';

type SettingsCallback = (settings: QualitySettings) => void;

/**
 * Slide-out settings panel on the right side.
 * Persists quality settings to localStorage.
 */
export class SettingsPanel {
  private panelEl: HTMLDivElement;
  private toggleBtn: HTMLButtonElement;
  private isOpen = false;
  private settings: QualitySettings;
  private onChange: SettingsCallback;

  private presetSelect!: HTMLSelectElement;
  private viewDistSlider!: HTMLInputElement;
  private viewDistLabel!: HTMLSpanElement;
  private shadowToggle!: HTMLInputElement;

  constructor(parent: HTMLElement, onChange: SettingsCallback) {
    this.onChange = onChange;
    this.settings = this.loadSettings();

    // Toggle button
    this.toggleBtn = document.createElement('button');
    this.toggleBtn.className = 'settings-toggle-btn';
    this.toggleBtn.innerHTML = '&#9881;';
    this.toggleBtn.title = 'Settings';
    this.toggleBtn.addEventListener('click', this.toggle);
    parent.appendChild(this.toggleBtn);

    // Panel
    this.panelEl = document.createElement('div');
    this.panelEl.className = 'settings-panel';
    this.buildContent();
    parent.appendChild(this.panelEl);

    // Fire initial settings
    onChange(this.settings);
  }

  private buildContent(): void {
    // Title
    const title = document.createElement('div');
    title.className = 'panel-header';
    title.textContent = 'Settings';
    title.style.fontSize = '13px';
    title.style.marginBottom = '14px';
    this.panelEl.appendChild(title);

    // Quality preset
    const qualGroup = this.createGroup('Quality');

    this.presetSelect = document.createElement('select');
    for (const key of Object.keys(PRESETS)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = key.charAt(0).toUpperCase() + key.slice(1);
      this.presetSelect.appendChild(opt);
    }
    this.presetSelect.value = this.settings.preset;
    this.presetSelect.addEventListener('change', () => {
      this.applyPreset(this.presetSelect.value as QualitySettings['preset']);
    });
    this.addRow(qualGroup, 'Preset', this.presetSelect);

    // View distance
    const renderGroup = this.createGroup('Rendering');

    this.viewDistSlider = document.createElement('input');
    this.viewDistSlider.type = 'range';
    this.viewDistSlider.min = '2';
    this.viewDistSlider.max = '12';
    this.viewDistSlider.value = this.settings.viewDistance.toString();
    this.viewDistLabel = document.createElement('span');
    this.viewDistLabel.textContent = this.settings.viewDistance.toString();
    this.viewDistLabel.style.minWidth = '20px';
    this.viewDistLabel.style.textAlign = 'right';

    this.viewDistSlider.addEventListener('input', () => {
      const v = parseInt(this.viewDistSlider.value);
      this.viewDistLabel.textContent = v.toString();
      this.settings.viewDistance = v;
      this.emitChange();
    });

    const vdRow = document.createElement('div');
    vdRow.className = 'settings-row';
    const vdLabel = document.createElement('label');
    vdLabel.textContent = 'View Distance';
    vdRow.appendChild(vdLabel);
    const vdRight = document.createElement('div');
    vdRight.style.display = 'flex';
    vdRight.style.alignItems = 'center';
    vdRight.style.gap = '6px';
    vdRight.appendChild(this.viewDistSlider);
    vdRight.appendChild(this.viewDistLabel);
    vdRow.appendChild(vdRight);
    renderGroup.appendChild(vdRow);

    // Shadows toggle
    this.shadowToggle = document.createElement('input');
    this.shadowToggle.type = 'checkbox';
    this.shadowToggle.checked = this.settings.shadows;
    this.shadowToggle.addEventListener('change', () => {
      this.settings.shadows = this.shadowToggle.checked;
      this.emitChange();
    });
    this.addSwitchRow(renderGroup, 'Shadows', this.shadowToggle);
  }

  private createGroup(title: string): HTMLDivElement {
    const group = document.createElement('div');
    group.className = 'settings-group';
    const t = document.createElement('div');
    t.className = 'settings-group-title';
    t.textContent = title;
    group.appendChild(t);
    this.panelEl.appendChild(group);
    return group;
  }

  private addRow(parent: HTMLElement, label: string, control: HTMLElement): void {
    const row = document.createElement('div');
    row.className = 'settings-row';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    row.appendChild(lbl);
    row.appendChild(control);
    parent.appendChild(row);
  }

  private addSwitchRow(parent: HTMLElement, label: string, input: HTMLInputElement): void {
    const row = document.createElement('div');
    row.className = 'settings-row';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    row.appendChild(lbl);

    const sw = document.createElement('label');
    sw.className = 'switch';
    sw.appendChild(input);
    const slider = document.createElement('span');
    slider.className = 'slider';
    sw.appendChild(slider);
    row.appendChild(sw);
    parent.appendChild(row);
  }

  private applyPreset(preset: QualitySettings['preset']): void {
    const p = PRESETS[preset];
    this.settings = { preset, ...p };
    this.viewDistSlider.value = p.viewDistance.toString();
    this.viewDistLabel.textContent = p.viewDistance.toString();
    this.shadowToggle.checked = p.shadows;
    this.emitChange();
  }

  private toggle = (): void => {
    this.isOpen = !this.isOpen;
    this.panelEl.classList.toggle('open', this.isOpen);
  };

  private emitChange(): void {
    this.saveSettings();
    this.onChange(this.settings);
  }

  private loadSettings(): QualitySettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    return { preset: 'high', ...PRESETS.high };
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch { /* ignore */ }
  }

  dispose(): void {
    this.toggleBtn.removeEventListener('click', this.toggle);
    this.panelEl.remove();
    this.toggleBtn.remove();
  }
}
