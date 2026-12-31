/**
 * Injectable frame scheduler. The default implementation wraps
 * `requestAnimationFrame`; tests can supply a deterministic fake.
 */
export interface FrameScheduler {
  requestFrame(callback: (timestampMs: number) => void): number;
  cancelFrame(handle: number): void;
}

export interface GameLoopOptions {
  /** Fixed simulation step in seconds. Defaults to 1/60. */
  readonly fixedStep?: number;
  /** Largest frame delta (seconds) accepted before clamping. Defaults to 0.25. */
  readonly maxFrameDelta?: number;
  /** Maximum fixed updates executed per animation frame. Defaults to 5. */
  readonly maxSubsteps?: number;
  /** Fixed-step update callback (`fixedDelta` is always `fixedStep`). */
  readonly update: (fixedDelta: number) => void;
  /** Optional render callback receiving interpolation alpha (0..1) and frame delta. */
  readonly render?: (alpha: number, frameDelta: number) => void;
  /** Optional scheduler override (requestAnimationFrame wrapper by default). */
  readonly scheduler?: FrameScheduler;
}

const DEFAULT_FIXED_STEP = 1 / 60;
const DEFAULT_MAX_FRAME_DELTA = 0.25;
const DEFAULT_MAX_SUBSTEPS = 5;
/** Tolerance for floating-point accumulator comparisons (seconds). */
const STEP_EPSILON = 1e-9;

const defaultScheduler: FrameScheduler = {
  requestFrame(callback) {
    return globalThis.requestAnimationFrame(callback);
  },
  cancelFrame(handle) {
    globalThis.cancelAnimationFrame(handle);
  },
};

/**
 * Fixed-timestep game loop with a delta accumulator.
 * - Clamps large frame deltas (tab switches, stalls) to `maxFrameDelta`.
 * - Executes at most `maxSubsteps` fixed updates per frame and drops any
 *   remaining whole-step backlog to avoid the spiral-of-death.
 * - Exposes `interpolationAlpha` for render interpolation.
 * Pure TypeScript: no rendering or engine imports.
 */
export class GameLoop {
  readonly fixedStep: number;
  readonly maxFrameDelta: number;
  readonly maxSubsteps: number;

  private readonly update: (fixedDelta: number) => void;
  private readonly render: ((alpha: number, frameDelta: number) => void) | undefined;
  private readonly scheduler: FrameScheduler;

  private running = false;
  private accumulator = 0;
  private lastTimestampMs: number | null = null;
  private frameHandle: number | null = null;

  constructor(options: GameLoopOptions) {
    const fixedStep = options.fixedStep ?? DEFAULT_FIXED_STEP;
    const maxFrameDelta = options.maxFrameDelta ?? DEFAULT_MAX_FRAME_DELTA;
    const maxSubsteps = options.maxSubsteps ?? DEFAULT_MAX_SUBSTEPS;

    if (!Number.isFinite(fixedStep) || fixedStep <= 0) {
      throw new RangeError('fixedStep must be a positive finite number');
    }
    if (!Number.isFinite(maxFrameDelta) || maxFrameDelta <= 0) {
      throw new RangeError('maxFrameDelta must be a positive finite number');
    }
    if (!Number.isInteger(maxSubsteps) || maxSubsteps < 1) {
      throw new RangeError('maxSubsteps must be an integer >= 1');
    }

    this.fixedStep = fixedStep;
    this.maxFrameDelta = maxFrameDelta;
    this.maxSubsteps = maxSubsteps;
    this.update = options.update;
    this.render = options.render;
    this.scheduler = options.scheduler ?? defaultScheduler;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Leftover accumulator expressed as a fraction of one fixed step (0..1). */
  get interpolationAlpha(): number {
    return clamp01(this.accumulator / this.fixedStep);
  }

  /** Start scheduling frames. No-op when already running. */
  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.accumulator = 0;
    this.lastTimestampMs = null;
    this.scheduleNextFrame();
  }

  /** Stop scheduling frames and cancel any pending callback. */
  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    if (this.frameHandle !== null) {
      this.scheduler.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.lastTimestampMs = null;
  }

  private scheduleNextFrame(): void {
    if (!this.running) {
      return;
    }
    this.frameHandle = this.scheduler.requestFrame((timestampMs) => {
      this.handleFrame(timestampMs);
    });
  }

  private handleFrame(timestampMs: number): void {
    if (!this.running) {
      return;
    }
    this.frameHandle = null;

    if (this.lastTimestampMs === null) {
      // First frame only establishes the time baseline.
      this.lastTimestampMs = timestampMs;
      this.scheduleNextFrame();
      return;
    }

    const rawDelta = (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;
    const frameDelta = clamp(rawDelta, 0, this.maxFrameDelta);

    this.accumulator += frameDelta;

    let steps = 0;
    while (this.accumulator + STEP_EPSILON >= this.fixedStep && steps < this.maxSubsteps) {
      this.update(this.fixedStep);
      this.accumulator -= this.fixedStep;
      if (this.accumulator < 0) {
        this.accumulator = 0;
      }
      steps += 1;
    }

    if (steps === this.maxSubsteps && this.accumulator + STEP_EPSILON >= this.fixedStep) {
      // Drop the remaining backlog so a long stall cannot create a growing spiral.
      this.accumulator = 0;
    }

    const alpha = this.interpolationAlpha;
    if (this.render !== undefined) {
      this.render(alpha, frameDelta);
    }

    this.scheduleNextFrame();
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}
