import { Engine } from '@/core/Engine';

const container = document.getElementById('app')!;
const engine = new Engine(container);
engine.start();

// Hot module replacement
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    engine.dispose();
  });
}
