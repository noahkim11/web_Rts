export type LayerCallback = (layer: string, visible: boolean) => void;

interface LayerDef {
  id: string;
  label: string;
  defaultOn: boolean;
}

const LAYERS: LayerDef[] = [
  { id: 'pathTrace', label: 'Path Trace', defaultOn: true },
  { id: 'plannedPath', label: 'Planned Path', defaultOn: true },
  { id: 'zones', label: 'Zones', defaultOn: true },
  { id: 'waypoints', label: 'Waypoints', defaultOn: false },
  { id: 'grid', label: 'Grid Overlay', defaultOn: false },
  { id: 'sensors', label: 'Sensor Data', defaultOn: false },
];

/**
 * Top-right panel with toggleable data layer checkboxes.
 */
export class LayersPanel {
  private el: HTMLDivElement;

  constructor(parent: HTMLElement, onChange: LayerCallback) {
    this.el = document.createElement('div');
    this.el.className = 'layers-panel panel';

    const header = document.createElement('div');
    header.className = 'panel-header';
    header.textContent = 'Data Layers';
    this.el.appendChild(header);

    for (const layer of LAYERS) {
      const toggle = document.createElement('div');
      toggle.className = 'layer-toggle';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = 'layer-' + layer.id;
      cb.checked = layer.defaultOn;

      const lbl = document.createElement('label');
      lbl.htmlFor = cb.id;
      lbl.textContent = layer.label;

      cb.addEventListener('change', () => {
        onChange(layer.id, cb.checked);
      });

      toggle.appendChild(cb);
      toggle.appendChild(lbl);
      this.el.appendChild(toggle);

      // Fire initial state
      onChange(layer.id, layer.defaultOn);
    }

    parent.appendChild(this.el);
  }
}
