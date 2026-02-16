import { PlaybackEngine } from '@/replay/PlaybackEngine';

/**
 * Timeline scrub bar + playback controls.
 * Track and controls are mounted into separate parent elements
 * so the command bar can position them independently.
 */
export class TimelineBar {
  readonly playback: PlaybackEngine;
  private progressEl: HTMLDivElement;
  private handleEl: HTMLDivElement;
  private trackEl: HTMLDivElement;
  private timeEl: HTMLSpanElement;
  private playBtn: HTMLButtonElement;
  private speedValueEl: HTMLSpanElement;

  private isScrubbing = false;
  private unsubscribe: (() => void) | null = null;

  constructor(trackParent: HTMLElement, controlsParent: HTMLElement, playback: PlaybackEngine) {
    this.playback = playback;

    // ── Track (goes in the scrub strip at top of command bar) ──
    this.trackEl = document.createElement('div');
    this.trackEl.className = 'timeline-track';

    this.progressEl = document.createElement('div');
    this.progressEl.className = 'timeline-progress';

    this.handleEl = document.createElement('div');
    this.handleEl.className = 'timeline-handle';

    this.trackEl.appendChild(this.progressEl);
    this.trackEl.appendChild(this.handleEl);
    trackParent.appendChild(this.trackEl);

    // ── Controls (go in the right panel of command bar) ──
    const controls = document.createElement('div');
    controls.className = 'timeline-controls';

    // Play/pause
    this.playBtn = document.createElement('button');
    this.playBtn.className = 'timeline-btn';
    this.playBtn.textContent = '\u25B6';
    this.playBtn.title = 'Play/Pause (Space)';
    controls.appendChild(this.playBtn);

    // Time display
    this.timeEl = document.createElement('span');
    this.timeEl.className = 'timeline-time';
    this.timeEl.textContent = '0:00.0 / 0:00.0';
    controls.appendChild(this.timeEl);

    // Speed controls
    const speedGroup = document.createElement('div');
    speedGroup.className = 'timeline-speed';

    const slowBtn = document.createElement('button');
    slowBtn.className = 'speed-btn';
    slowBtn.textContent = '\u25C0';
    slowBtn.title = 'Slower ([)';

    this.speedValueEl = document.createElement('span');
    this.speedValueEl.className = 'speed-value';
    this.speedValueEl.textContent = '1.0x';

    const fastBtn = document.createElement('button');
    fastBtn.className = 'speed-btn';
    fastBtn.textContent = '\u25B6';
    fastBtn.title = 'Faster (])';

    speedGroup.appendChild(slowBtn);
    speedGroup.appendChild(this.speedValueEl);
    speedGroup.appendChild(fastBtn);
    controls.appendChild(speedGroup);

    controlsParent.appendChild(controls);

    // Events
    this.playBtn.addEventListener('click', this.onPlayClick);
    slowBtn.addEventListener('click', this.onSlower);
    fastBtn.addEventListener('click', this.onFaster);
    this.trackEl.addEventListener('mousedown', this.onTrackDown);
    document.addEventListener('mousemove', this.onTrackMove);
    document.addEventListener('mouseup', this.onTrackUp);

    this.unsubscribe = playback.onEvent((e) => {
      if (e.type === 'stateChange') {
        this.playBtn.textContent = playback.isPlaying ? '\u23F8' : '\u25B6';
        this.playBtn.classList.toggle('active', playback.isPlaying);
      }
      if (e.type === 'speedChange') {
        this.speedValueEl.textContent = playback.speed.toFixed(1) + 'x';
      }
    });
  }

  update(): void {
    const pct = this.playback.progress * 100;
    this.progressEl.style.width = pct + '%';
    this.handleEl.style.left = pct + '%';
    this.timeEl.textContent = formatTime(this.playback.time) + ' / ' + formatTime(this.playback.duration);
  }

  dispose(): void {
    this.playBtn.removeEventListener('click', this.onPlayClick);
    document.removeEventListener('mousemove', this.onTrackMove);
    document.removeEventListener('mouseup', this.onTrackUp);
    this.unsubscribe?.();
  }

  private onPlayClick = (): void => {
    this.playback.togglePlayPause();
  };

  private onSlower = (): void => {
    this.playback.setSpeed(this.playback.speed / 1.5);
  };

  private onFaster = (): void => {
    this.playback.setSpeed(this.playback.speed * 1.5);
  };

  private onTrackDown = (e: MouseEvent): void => {
    this.isScrubbing = true;
    this.seekFromMouse(e);
  };

  private onTrackMove = (e: MouseEvent): void => {
    if (!this.isScrubbing) return;
    this.seekFromMouse(e);
  };

  private onTrackUp = (): void => {
    this.isScrubbing = false;
  };

  private seekFromMouse(e: MouseEvent): void {
    const rect = this.trackEl.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    this.playback.seekProgress(pct);
  }
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m + ':' + s.toFixed(1).padStart(4, '0');
}
