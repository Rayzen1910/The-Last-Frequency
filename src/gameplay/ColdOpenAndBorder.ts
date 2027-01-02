export type ColdOpenPhase =
  | 'idle'
  | 'car'
  | 'forestWalk'
  | 'approach'
  | 'walkIn'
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
  /** 0 = hidden, 1 = cinematic letterbox visible */
  readonly letterbox: number;
  /** 0 = no flash, 1 = bright jumpscare flash */
  readonly flash: number;
  readonly subtitleText: string;
  readonly subtitleVisible: boolean;
  readonly subtitleItalic: boolean;
  readonly showMonster: boolean;
  readonly monsterPos: Vec3;
  readonly monsterFacing: Vec3;
}

export interface ColdOpenCallbacks {
  readonly storyLines: readonly string[];
  readonly cryHelpLine: string;
  readonly wakeThought: string;
  readonly walkStart: Vec3;
  readonly walkMid: Vec3;
  readonly walkEnd: Vec3;
  readonly wakeSpawn: Vec3;
  readonly wakeYaw: number;
  readonly dioramaOrigin?: Vec3;
  onPhaseChange?: (phase: ColdOpenPhase) => void;
  onComplete?: (skipped: boolean) => void;
}

const CAR_DURATION = 11.8; // Syncs first half of intro_protagonist_id.wav (24.17 s)
const FOREST_WALK_DURATION = 12.6; // Completes intro_protagonist_id.wav smoothly
const APPROACH_DURATION = 4.6; // Begins muffled cry_for_help_id.wav (8.91 s)
const WALK_IN_DURATION = 4.8; // Lets cry_for_help_id.wav finish before jumpscare
const JUMPSCARE_DURATION = 0.68; // 0.5-0.8 s target
const FAINT_DURATION = 1.35;
const WAKEUP_DURATION = 15.6; // Matches wakeup_id.wav (15.41 s)

/**
 * Lightweight scripted cold-open sequence controller (engine-agnostic).
 * Phases: car -> forestWalk -> approach -> walkIn -> jumpscare -> faint -> wakeup -> done.
 */
export class ColdOpenSequence {
  private phase: ColdOpenPhase = 'idle';
  private phaseTime = 0;
  private readonly callbacks: ColdOpenCallbacks;

  constructor(callbacks: ColdOpenCallbacks) {
    this.callbacks = callbacks;
  }

  get currentPhase(): ColdOpenPhase {
    return this.phase;
  }

  get isActive(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  start(): void {
    this.phase = 'car';
    this.phaseTime = 0;
    this.callbacks.onPhaseChange?.('car');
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

    if (this.phase === 'car' && this.phaseTime >= CAR_DURATION) {
      this.advancePhase('forestWalk');
      return;
    }

    if (this.phase === 'forestWalk' && this.phaseTime >= FOREST_WALK_DURATION) {
      this.advancePhase('approach');
      return;
    }

    if (this.phase === 'approach' && this.phaseTime >= APPROACH_DURATION) {
      this.advancePhase('walkIn');
      return;
    }

    if (this.phase === 'walkIn' && this.phaseTime >= WALK_IN_DURATION) {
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
    const {
      storyLines,
      cryHelpLine,
      wakeThought,
      walkStart,
      walkMid,
      walkEnd,
      wakeSpawn,
      wakeYaw,
    } = this.callbacks;
    const wakeDirX = -Math.sin(wakeYaw);
    const wakeDirZ = -Math.cos(wakeYaw);
    const wakeLook: Vec3 = {
      x: wakeSpawn.x + wakeDirX * 4,
      y: wakeSpawn.y + 1.55,
      z: wakeSpawn.z + wakeDirZ * 4,
    };

    const fwdXRaw = walkEnd.x - walkStart.x;
    const fwdZRaw = walkEnd.z - walkStart.z;
    const fwdLen = Math.hypot(fwdXRaw, fwdZRaw) || 1;
    const fwdX = fwdXRaw / fwdLen;
    const fwdZ = fwdZRaw / fwdLen;
    const monsterFacing: Vec3 = { x: -fwdX, y: 0, z: -fwdZ };
    // Right vector perpendicular to forward path for subtle look-around & sway.
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const origin: Vec3 = this.callbacks.dioramaOrigin ?? { x: -300, y: 0, z: 0 };

    if (this.phase === 'car') {
      const u = clamp01(this.phaseTime / CAR_DURATION);
      const drift = smoothstep(u);
      const breathY = reducedMotion ? 0 : Math.sin(this.phaseTime * 1.4) * 0.035;
      const swayX = reducedMotion ? 0 : Math.sin(this.phaseTime * 0.75) * 0.14;
      const camX = origin.x + lerp(2.6, 2.05, drift) + swayX;
      const camY = origin.y + 1.54 + breathY;
      const camZ = origin.z + lerp(4.8, 3.6, drift);
      const subVisible = u > 0.06 && u < 0.94 && storyLines.length > 0;
      const eyeOpen = clamp01(1 - u / 0.18);
      return {
        phase: 'car',
        active: true,
        cameraPos: { x: camX, y: camY, z: camZ },
        lookAt: { x: origin.x + 0.15, y: origin.y + 1.12, z: origin.z - 3.3 },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 0.65) * 0.008,
        eyelidClose: eyeOpen,
        letterbox: clamp01(u / 0.14),
        flash: 0,
        subtitleText: storyLines[0] ?? '',
        subtitleVisible: subVisible,
        subtitleItalic: false,
        showMonster: false,
        monsterPos: { x: 0, y: 0, z: 0 },
        monsterFacing: { x: 0, y: 0, z: 1 },
      };
    }

    if (this.phase === 'forestWalk') {
      const u = clamp01(this.phaseTime / FOREST_WALK_DURATION);
      const walkT = smoothstep(u);
      const posZ = origin.z + lerp(-7.8, -23.5, walkT);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 4.9) * 0.045;
      const sway = reducedMotion ? 0 : Math.sin(this.phaseTime * 2.45) * 0.08;
      const lookPan = reducedMotion ? 0 : Math.sin(this.phaseTime * 1.15) * 0.85;
      const subVisible = u > 0.06 && u < 0.9 && storyLines.length > 1;
      // Soft dip to black right before cutting to Desa Wanasetra station exterior.
      const fadeOut = u > 0.86 ? clamp01((u - 0.86) / 0.14) : 0;
      return {
        phase: 'forestWalk',
        active: true,
        cameraPos: { x: origin.x + 0.15 + sway, y: origin.y + 1.6 + bob, z: posZ },
        lookAt: {
          x: origin.x + lookPan,
          y: origin.y + 1.48 + bob * 0.4,
          z: posZ - 11.5,
        },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 2.45) * 0.014,
        eyelidClose: fadeOut,
        letterbox: 1,
        flash: 0,
        subtitleText: storyLines[1] ?? '',
        subtitleVisible: subVisible,
        subtitleItalic: true,
        showMonster: false,
        monsterPos: { x: 0, y: 0, z: 0 },
        monsterFacing: { x: 0, y: 0, z: 1 },
      };
    }

    if (this.phase === 'approach') {
      const u = clamp01(this.phaseTime / APPROACH_DURATION);
      const t = smoothstep(u);
      const posX = lerp(walkStart.x, walkMid.x, t);
      const posZ = lerp(walkStart.z, walkMid.z, t);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 4.4) * 0.04;
      const sway = reducedMotion ? 0 : Math.sin(this.phaseTime * 2.2) * 0.05;
      const eyeY = lerp(walkStart.y, walkMid.y, t) + bob;
      const arriveLine = storyLines[2] ?? storyLines[storyLines.length - 1] ?? '';
      const subtitleVisible = u > 0.08 && u < 0.9 && arriveLine.length > 0;

      return {
        phase: 'approach',
        active: true,
        cameraPos: { x: posX + rightX * sway, y: eyeY, z: posZ + rightZ * sway },
        lookAt: {
          x: walkEnd.x + fwdX * 3.5 + rightX * sway * 1.3,
          y: 1.56 + bob * 0.45,
          z: walkEnd.z + fwdZ * 3.5 + rightZ * sway * 1.3,
        },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 1.8) * 0.014,
        eyelidClose: clamp01(1 - u / 0.18),
        letterbox: 1,
        flash: 0,
        subtitleText: arriveLine,
        subtitleVisible,
        subtitleItalic: false,
        showMonster: false,
        monsterPos: { x: walkEnd.x + fwdX * 1.9, y: 0, z: walkEnd.z + fwdZ * 1.9 },
        monsterFacing,
      };
    }

    if (this.phase === 'walkIn') {
      const u = clamp01(this.phaseTime / WALK_IN_DURATION);
      // Pause briefly near the doorway as the muffled cry plays, then glide inside.
      const moveT = smoothstep(clamp01((u - 0.18) / 0.82));
      const posX = lerp(walkMid.x, walkEnd.x, moveT);
      const posZ = lerp(walkMid.z, walkEnd.z, moveT);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 4.8) * 0.032 * (0.3 + moveT * 0.7);
      // Subtle anxious glance around the dim interior once inside.
      const lookPan = reducedMotion ? 0 : Math.sin(clamp01((u - 0.45) / 0.55) * Math.PI * 1.6) * 0.85;
      const eyeY = lerp(walkMid.y, walkEnd.y, moveT) + bob;
      const cryVisible = this.phaseTime > 0.15 && this.phaseTime < WALK_IN_DURATION - 0.35;

      return {
        phase: 'walkIn',
        active: true,
        cameraPos: { x: posX, y: eyeY, z: posZ },
        lookAt: {
          x: walkEnd.x + fwdX * 4.0 + rightX * lookPan,
          y: 1.52 + bob * 0.4,
          z: walkEnd.z + fwdZ * 4.0 + rightZ * lookPan,
        },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 2.1) * 0.015,
        eyelidClose: 0,
        letterbox: 1,
        flash: 0,
        subtitleText: cryHelpLine,
        subtitleVisible: cryVisible,
        subtitleItalic: true,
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
        letterbox: 1,
        flash,
        subtitleText: '',
        subtitleVisible: false,
        subtitleItalic: false,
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
        letterbox: 1,
        flash: 0,
        subtitleText: '',
        subtitleVisible: false,
        subtitleItalic: false,
        showMonster: u < 0.65,
        monsterPos,
        monsterFacing,
      };
    }

    if (this.phase === 'wakeup') {
      const u = clamp01(this.phaseTime / WAKEUP_DURATION);
      const t = this.phaseTime;
      const rise = smoothstep(clamp01((t - 0.8) / 3.4));
      // Two soft eyelid blinks over the first ~2.8 s, then stay open for wakeup_id.wav.
      let eyelidClose = 0;
      if (t < 0.65) {
        eyelidClose = lerp(1, 0.35, t / 0.65);
      } else if (t < 1.05) {
        eyelidClose = lerp(0.35, 0.92, (t - 0.65) / 0.4);
      } else if (t < 1.95) {
        eyelidClose = lerp(0.92, 0.15, (t - 1.05) / 0.9);
      } else {
        eyelidClose = lerp(0.15, 0, clamp01((t - 1.95) / 0.95));
      }
      const eyeY = lerp(0.42, 1.6, rise);
      const wakeSubVisible = t > 0.9 && u < 0.96;
      return {
        phase: 'wakeup',
        active: true,
        cameraPos: { x: wakeSpawn.x, y: eyeY, z: wakeSpawn.z },
        lookAt: { x: wakeLook.x, y: lerp(0.95, 1.55, rise), z: wakeLook.z },
        roll: reducedMotion ? 0 : lerp(0.16, 0, rise),
        eyelidClose: clamp01(eyelidClose),
        letterbox: clamp01(1 - (u - 0.88) / 0.12),
        flash: 0,
        subtitleText: wakeThought,
        subtitleVisible: wakeSubVisible,
        subtitleItalic: true,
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
      letterbox: 0,
      flash: 0,
      subtitleText: '',
      subtitleVisible: false,
      subtitleItalic: false,
      showMonster: false,
      monsterPos: { x: 0, y: 0, z: 0 },
      monsterFacing: { x: 0, y: 0, z: 1 },
    };
  }
}
