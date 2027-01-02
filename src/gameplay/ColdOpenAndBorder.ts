export type ColdOpenPhase =
  | 'idle'
  | 'story'
  | 'walk'
  | 'jumpscare'
  | 'faint'
  | 'wakeup'
  | 'done';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WorldBoundsRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface BorderState {
  /** 0 = safely inside, 1 = touching outer boundary */
  readonly intensity: number;
  /** Unit vector nudging player gently back toward Desa Wanasetra */
  readonly nudgeX: number;
  readonly nudgeZ: number;
  /** Target yaw pointing toward the village center (in Three.js Y-up look convention) */
  readonly targetYaw: number;
  readonly nearBorder: boolean;
}

export const WORLD_BORDER_WARNING_MARGIN = 11;
export const WORLD_BORDER_HARD_MARGIN = 2.2;

const VILLAGE_CENTER_X = -26;
const VILLAGE_CENTER_Z = -22;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Pure calculation of outer village boundary fog-static pressure and gentle return vector.
 */
export function computeBorderState(
  x: number,
  z: number,
  bounds: WorldBoundsRect,
): BorderState {
  const distLeft = x - bounds.minX;
  const distRight = bounds.maxX - x;
  const distTop = z - bounds.minZ;
  const distBottom = bounds.maxZ - z;
  const minDist = Math.min(distLeft, distRight, distTop, distBottom);

  if (minDist >= WORLD_BORDER_WARNING_MARGIN) {
    return { intensity: 0, nudgeX: 0, nudgeZ: 0, targetYaw: 0, nearBorder: false };
  }

  const span = Math.max(0.001, WORLD_BORDER_WARNING_MARGIN - WORLD_BORDER_HARD_MARGIN);
  const raw = clamp01((WORLD_BORDER_WARNING_MARGIN - minDist) / span);
  const intensity = smoothstep(raw);

  const toCenterX = VILLAGE_CENTER_X - x;
  const toCenterZ = VILLAGE_CENTER_Z - z;
  const len = Math.hypot(toCenterX, toCenterZ) || 1;
  const nudgeX = toCenterX / len;
  const nudgeZ = toCenterZ / len;
  const targetYaw = Math.atan2(-nudgeX, -nudgeZ);

  return { intensity, nudgeX, nudgeZ, targetYaw, nearBorder: intensity > 0.08 };
}

export interface ColdOpenFrame {
  readonly phase: ColdOpenPhase;
  readonly active: boolean;
  readonly cameraPos: Vec3;
  readonly lookAt: Vec3;
  readonly roll: number;
  /** 0 = eyes wide open, 1 = eyes fully shut */
  readonly eyelidClose: number;
  /** 0 = no flash, 1 = bright jumpscare flash */
  readonly flash: number;
  readonly storyText: string;
  readonly storyVisible: boolean;
  readonly captionVisible: boolean;
  readonly showMonster: boolean;
  readonly monsterPos: Vec3;
  readonly monsterFacing: Vec3;
}

export interface ColdOpenCallbacks {
  readonly storyLines: readonly string[];
  readonly walkStart: Vec3;
  readonly walkMid: Vec3;
  readonly walkEnd: Vec3;
  readonly wakeSpawn: Vec3;
  readonly wakeYaw: number;
  onPhaseChange?: (phase: ColdOpenPhase) => void;
  onComplete?: (skipped: boolean) => void;
}

const STORY_CHARS_PER_SEC = 44;
const STORY_HOLD_SECONDS = 1.65;
const WALK_DURATION = 4.2;
const JUMPSCARE_DURATION = 0.68; // 0.5-0.8 s target
const FAINT_DURATION = 1.35;
const WAKEUP_DURATION = 1.75;

/**
 * Lightweight scripted cold-open sequence controller (engine-agnostic).
 * Phases: story -> walk -> jumpscare -> faint -> wakeup -> done.
 */
export class ColdOpenSequence {
  private phase: ColdOpenPhase = 'idle';
  private phaseTime = 0;
  private storyChars = 0;
  private storyHold = 0;
  private readonly fullStoryText: string;
  private readonly callbacks: ColdOpenCallbacks;

  constructor(callbacks: ColdOpenCallbacks) {
    this.callbacks = callbacks;
    this.fullStoryText = callbacks.storyLines.join('\n\n');
  }

  get currentPhase(): ColdOpenPhase {
    return this.phase;
  }

  get isActive(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  start(): void {
    this.phase = 'story';
    this.phaseTime = 0;
    this.storyChars = 0;
    this.storyHold = 0;
    this.callbacks.onPhaseChange?.('story');
  }

  skip(): void {
    if (!this.isActive) return;
    this.phase = 'done';
    this.phaseTime = 0;
    this.callbacks.onPhaseChange?.('done');
    this.callbacks.onComplete?.(true);
  }

  private advancePhase(next: ColdOpenPhase): void {
    this.phase = next;
    this.phaseTime = 0;
    this.callbacks.onPhaseChange?.(next);
    if (next === 'done') {
      this.callbacks.onComplete?.(false);
    }
  }

  update(dt: number): void {
    if (!this.isActive) return;
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    this.phaseTime += safeDt;

    if (this.phase === 'story') {
      if (this.storyChars < this.fullStoryText.length) {
        this.storyChars = Math.min(this.fullStoryText.length, this.storyChars + safeDt * STORY_CHARS_PER_SEC);
      } else {
        this.storyHold += safeDt;
        if (this.storyHold >= STORY_HOLD_SECONDS) {
          this.advancePhase('walk');
        }
      }
      return;
    }

    if (this.phase === 'walk' && this.phaseTime >= WALK_DURATION) {
      this.advancePhase('jumpscare');
      return;
    }

    if (this.phase === 'jumpscare' && this.phaseTime >= JUMPSCARE_DURATION) {
      this.advancePhase('faint');
      return;
    }

    if (this.phase === 'faint' && this.phaseTime >= FAINT_DURATION) {
      this.advancePhase('wakeup');
      return;
    }

    if (this.phase === 'wakeup' && this.phaseTime >= WAKEUP_DURATION) {
      this.advancePhase('done');
    }
  }

  sample(reducedMotion: boolean): ColdOpenFrame {
    const { walkStart, walkMid, walkEnd, wakeSpawn, wakeYaw } = this.callbacks;
    const wakeDirX = -Math.sin(wakeYaw);
    const wakeDirZ = -Math.cos(wakeYaw);
    const wakeLook: Vec3 = {
      x: wakeSpawn.x + wakeDirX * 4,
      y: wakeSpawn.y + 1.55,
      z: wakeSpawn.z + wakeDirZ * 4,
    };

    if (this.phase === 'story') {
      return {
        phase: 'story',
        active: true,
        cameraPos: walkStart,
        lookAt: walkEnd,
        roll: 0,
        eyelidClose: 1,
        flash: 0,
        storyText: this.fullStoryText.slice(0, Math.floor(this.storyChars)),
        storyVisible: true,
        captionVisible: false,
        showMonster: false,
        monsterPos: { x: walkEnd.x, y: 0, z: walkEnd.z },
        monsterFacing: { x: -1, y: 0, z: 0 },
      };
    }

    const fwdXRaw = walkEnd.x - walkStart.x;
    const fwdZRaw = walkEnd.z - walkStart.z;
    const fwdLen = Math.hypot(fwdXRaw, fwdZRaw) || 1;
    const fwdX = fwdXRaw / fwdLen;
    const fwdZ = fwdZRaw / fwdLen;
    const monsterFacing: Vec3 = { x: -fwdX, y: 0, z: -fwdZ };

    if (this.phase === 'walk') {
      const u = clamp01(this.phaseTime / WALK_DURATION);
      const t = smoothstep(u);
      const posX =
        t < 0.5
          ? lerp(walkStart.x, walkMid.x, t * 2)
          : lerp(walkMid.x, walkEnd.x, (t - 0.5) * 2);
      const posZ =
        t < 0.5
          ? lerp(walkStart.z, walkMid.z, t * 2)
          : lerp(walkMid.z, walkEnd.z, (t - 0.5) * 2);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 5.2) * 0.045;
      const sway = reducedMotion ? 0 : Math.sin(this.phaseTime * 2.6) * 0.06;
      const eyeY = lerp(walkStart.y, walkEnd.y, t) + bob;
      return {
        phase: 'walk',
        active: true,
        cameraPos: { x: posX, y: eyeY, z: posZ + sway },
        lookAt: { x: walkEnd.x + fwdX * 4.0, y: 1.52 + bob * 0.5, z: walkEnd.z + fwdZ * 4.0 + sway * 1.4 },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 2.1) * 0.015,
        eyelidClose: clamp01(1 - u / 0.18),
        flash: 0,
        storyText: '',
        storyVisible: false,
        captionVisible: this.phaseTime > 0.7 && this.phaseTime < WALK_DURATION - 0.4,
        showMonster: false,
        monsterPos: { x: walkEnd.x + fwdX * 1.9, y: 0, z: walkEnd.z + fwdZ * 1.9 },
        monsterFacing,
      };
    }

    if (this.phase === 'jumpscare') {
      const u = clamp01(this.phaseTime / JUMPSCARE_DURATION);
      const shakeAmp = reducedMotion ? 0.01 : (1 - u * 0.4) * 0.11;
      const shakeX = Math.sin(this.phaseTime * 72) * shakeAmp;
      const shakeY = Math.cos(this.phaseTime * 89) * shakeAmp * 0.8;
      const lungeDist = lerp(1.95, 1.15, smoothstep(u));
      const monsterPos: Vec3 = { x: walkEnd.x + fwdX * lungeDist, y: 0, z: walkEnd.z + fwdZ * lungeDist };
      const flashPeak = reducedMotion ? 0.22 : 0.65;
      const flash = u < 0.18 ? lerp(flashPeak, 0, u / 0.18) : u > 0.42 && u < 0.56 ? flashPeak * 0.35 : 0;
      return {
        phase: 'jumpscare',
        active: true,
        cameraPos: { x: walkEnd.x + shakeX * 0.4, y: walkEnd.y + shakeY, z: walkEnd.z + shakeX },
        lookAt: { x: monsterPos.x, y: 1.72 + shakeY * 0.7, z: monsterPos.z },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 54) * 0.075,
        eyelidClose: 0,
        flash,
        storyText: '',
        storyVisible: false,
        captionVisible: false,
        showMonster: true,
        monsterPos,
        monsterFacing,
      };
    }

    if (this.phase === 'faint') {
      const u = clamp01(this.phaseTime / FAINT_DURATION);
      const e = smoothstep(u);
      const fallY = lerp(walkEnd.y, 0.26, e);
      const monsterPos: Vec3 = { x: walkEnd.x + fwdX * 1.15, y: 0, z: walkEnd.z + fwdZ * 1.15 };
      return {
        phase: 'faint',
        active: true,
        cameraPos: { x: walkEnd.x + e * 0.25, y: fallY, z: walkEnd.z + e * 0.18 },
        lookAt: { x: monsterPos.x, y: lerp(1.6, 0.75, e), z: monsterPos.z + e * 0.4 },
        roll: reducedMotion ? e * 0.12 : e * 0.58,
        eyelidClose: clamp01(u * 1.35),
        flash: 0,
        storyText: '',
        storyVisible: false,
        captionVisible: false,
        showMonster: u < 0.65,
        monsterPos,
        monsterFacing,
      };
    }

    if (this.phase === 'wakeup') {
      const u = clamp01(this.phaseTime / WAKEUP_DURATION);
      const rise = smoothstep(clamp01((u - 0.15) / 0.85));
      // Two soft eyelid blinks before opening fully.
      let eyelidClose = 0;
      if (u < 0.22) {
        eyelidClose = lerp(1, 0.35, u / 0.22);
      } else if (u < 0.36) {
        eyelidClose = lerp(0.35, 0.92, (u - 0.22) / 0.14);
      } else if (u < 0.62) {
        eyelidClose = lerp(0.92, 0.18, (u - 0.36) / 0.26);
      } else {
        eyelidClose = lerp(0.18, 0, (u - 0.62) / 0.38);
      }
      const eyeY = lerp(0.42, 1.6, rise);
      return {
        phase: 'wakeup',
        active: true,
        cameraPos: { x: wakeSpawn.x, y: eyeY, z: wakeSpawn.z },
        lookAt: { x: wakeLook.x, y: lerp(0.95, 1.55, rise), z: wakeLook.z },
        roll: reducedMotion ? 0 : lerp(0.16, 0, rise),
        eyelidClose,
        flash: 0,
        storyText: '',
        storyVisible: false,
        captionVisible: false,
        showMonster: false,
        monsterPos: { x: 0, y: 0, z: 0 },
        monsterFacing: { x: 0, y: 0, z: 1 },
      };
    }

    return {
      phase: 'done',
      active: false,
      cameraPos: { x: wakeSpawn.x, y: 1.6, z: wakeSpawn.z },
      lookAt: wakeLook,
      roll: 0,
      eyelidClose: 0,
      flash: 0,
      storyText: '',
      storyVisible: false,
      captionVisible: false,
      showMonster: false,
      monsterPos: { x: 0, y: 0, z: 0 },
      monsterFacing: { x: 0, y: 0, z: 1 },
    };
  }
}
