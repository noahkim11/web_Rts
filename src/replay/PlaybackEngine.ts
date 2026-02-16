import { TelemetryData, InterpolatedFrame } from './TelemetryData';

export type PlaybackState = 'stopped' | 'playing' | 'paused';

export interface PlaybackEvent {
  type: 'stateChange' | 'timeUpdate' | 'speedChange';
  state?: PlaybackState;
  time?: number;
  speed?: number;
}

export type PlaybackListener = (event: PlaybackEvent) => void;

/**
 * Controls playback of telemetry data.
 * Supports play, pause, seek, and variable speed.
 * Deterministic: given a time, always produces the same frame.
 */
export class PlaybackEngine {
  private telemetry: TelemetryData | null = null;
  private currentTime = 0;
  private playbackSpeed = 1.0;
  private state: PlaybackState = 'stopped';
  private listeners: PlaybackListener[] = [];
  private lastFrame: InterpolatedFrame | null = null;

  get isPlaying(): boolean {
    return this.state === 'playing';
  }

  get isPaused(): boolean {
    return this.state === 'paused';
  }

  get isStopped(): boolean {
    return this.state === 'stopped';
  }

  get time(): number {
    return this.currentTime;
  }

  get speed(): number {
    return this.playbackSpeed;
  }

  get duration(): number {
    return this.telemetry?.duration ?? 0;
  }

  get progress(): number {
    if (!this.telemetry || this.telemetry.duration === 0) return 0;
    return this.currentTime / this.telemetry.duration;
  }

  get frame(): InterpolatedFrame | null {
    return this.lastFrame;
  }

  load(telemetry: TelemetryData): void {
    this.telemetry = telemetry;
    this.currentTime = 0;
    this.state = 'paused';
    this.lastFrame = telemetry.sample(0);
    this.emit({ type: 'stateChange', state: this.state });
    this.emit({ type: 'timeUpdate', time: 0 });
  }

  play(): void {
    if (!this.telemetry || this.state === 'playing') return;
    this.state = 'playing';
    this.emit({ type: 'stateChange', state: this.state });
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.emit({ type: 'stateChange', state: this.state });
  }

  togglePlayPause(): void {
    if (this.state === 'playing') {
      this.pause();
    } else {
      this.play();
    }
  }

  stop(): void {
    this.state = 'stopped';
    this.currentTime = 0;
    if (this.telemetry) {
      this.lastFrame = this.telemetry.sample(0);
    }
    this.emit({ type: 'stateChange', state: this.state });
    this.emit({ type: 'timeUpdate', time: 0 });
  }

  /** Seek to a specific time in seconds */
  seek(time: number): void {
    if (!this.telemetry) return;
    this.currentTime = Math.max(0, Math.min(time, this.telemetry.duration));
    this.lastFrame = this.telemetry.sample(this.currentTime);
    this.emit({ type: 'timeUpdate', time: this.currentTime });
  }

  /** Seek to a normalized position [0, 1] */
  seekProgress(progress: number): void {
    if (!this.telemetry) return;
    this.seek(progress * this.telemetry.duration);
  }

  setSpeed(speed: number): void {
    this.playbackSpeed = Math.max(0.1, Math.min(speed, 10));
    this.emit({ type: 'speedChange', speed: this.playbackSpeed });
  }

  /** Call each frame with delta time. Advances playback and returns current frame. */
  update(delta: number): InterpolatedFrame | null {
    if (!this.telemetry) return null;

    if (this.state === 'playing') {
      this.currentTime += delta * this.playbackSpeed;

      if (this.currentTime >= this.telemetry.duration) {
        this.currentTime = this.telemetry.duration;
        this.state = 'paused';
        this.emit({ type: 'stateChange', state: this.state });
      }

      this.lastFrame = this.telemetry.sample(this.currentTime);
      this.emit({ type: 'timeUpdate', time: this.currentTime });
    }

    return this.lastFrame;
  }

  onEvent(listener: PlaybackListener): () => void {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  private emit(event: PlaybackEvent): void {
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i](event);
    }
  }
}
