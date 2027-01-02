export type ColdOpenPhase =
  | 'idle'
  | 'car'
  | 'forestWalk'
  | 'approach'
  | 'walkIn'
  | 'jumpscare'
  | 'drag'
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

const CAR_DURATION = 12.1; // Syncs first half of intro_protagonist_id.wav (24.85 s)
const FOREST_WALK_DURATION = 13.0; // Completes intro_protagonist_id.wav smoothly (25.1 s total)
const APPROACH_DURATION = 5.4; // Begins muffled cry_for_help_id.wav (11.11 s)
const WALK_IN_DURATION = 6.0; // Lets cry_for_help_id.wav finish before jumpscare (11.4 s total)
const JUMPSCARE_DURATION = 0.68; // 0.5-0.8 s target
const DRAG_DURATION = 4.1; // Low ground drag sway toward dark doorway threshold
const WAKEUP_DURATION = 17.7; // Matches wakeup_id.wav (17.40 s)

// Diorama-local choreography anchors matching IntroDiorama.ts
const LURE_TREE_LOCAL: Vec3 = { x: 1.65, y: 0, z: -30.5 };
const HOUSE_DOOR_LOCAL: Vec3 = { x: -5.8, y: 0, z: -25.4 };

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
      this.advancePhase('drag');
      return;
    }

    if (this.phase === 'drag' && this.phaseTime >= DRAG_DURATION) {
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
      const posZ = origin.z + lerp(-7.8, -22.5, walkT);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 4.9) * 0.045;
      const sway = reducedMotion ? 0 : Math.sin(this.phaseTime * 2.45) * 0.08;
      const lookPan = reducedMotion ? 0 : Math.sin(this.phaseTime * 1.15) * 0.72;
      const subVisible = u > 0.06 && u < 0.92 && storyLines.length > 1;
      return {
        phase: 'forestWalk',
        active: true,
        cameraPos: { x: origin.x + 0.15 + sway, y: origin.y + 1.6 + bob, z: posZ },
        lookAt: {
          x: origin.x + lookPan + walkT * 0.55,
          y: origin.y + 1.48 + bob * 0.4,
          z: posZ - 11.0,
        },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 2.45) * 0.014,
        eyelidClose: 0,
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

    const lureX = origin.x + LURE_TREE_LOCAL.x;
    const lureZ = origin.z + LURE_TREE_LOCAL.z;
    const doorX = origin.x + HOUSE_DOOR_LOCAL.x;
    const doorZ = origin.z + HOUSE_DOOR_LOCAL.z;
    const approachStart: Vec3 = { x: origin.x + 0.15, y: 1.6, z: origin.z - 22.5 };
    const approachEnd: Vec3 = { x: origin.x + 0.35, y: 1.58, z: origin.z - 26.2 };
    const creepEnd: Vec3 = { x: origin.x + 0.95, y: 1.56, z: origin.z - 28.0 };

    if (this.phase === 'approach') {
      const u = clamp01(this.phaseTime / APPROACH_DURATION);
      const t = smoothstep(u);
      const posX = lerp(approachStart.x, approachEnd.x, t);
      const posZ = lerp(approachStart.z, approachEnd.z, t);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 4.0) * 0.036 * (1 - t * 0.35);
      const sway = reducedMotion ? 0 : Math.sin(this.phaseTime * 2.0) * 0.045;
      const eyeY = lerp(approachStart.y, approachEnd.y, t) + bob;
      const arriveLine = storyLines[2] ?? storyLines[storyLines.length - 1] ?? '';
      const subtitleVisible = u > 0.08 && u < 0.92 && arriveLine.length > 0;
      const treeLookX = lerp(origin.x + 0.7, lureX, smoothstep(u));
      const treeLookZ = lerp(origin.z - 33.5, lureZ, smoothstep(u));

      return {
        phase: 'approach',
        active: true,
        cameraPos: { x: posX + sway, y: eyeY, z: posZ },
        lookAt: { x: treeLookX, y: origin.y + 1.55 + bob * 0.35, z: treeLookZ },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 1.6) * 0.012,
        eyelidClose: 0,
        letterbox: 1,
        flash: 0,
        subtitleText: arriveLine,
        subtitleVisible,
        subtitleItalic: false,
        showMonster: false,
        monsterPos: { x: lureX + 0.9, y: 0, z: lureZ - 0.6 },
        monsterFacing: { x: -0.45, y: 0, z: 0.9 },
      };
    }

    if (this.phase === 'walkIn') {
      const u = clamp01(this.phaseTime / WALK_IN_DURATION);
      const moveT = smoothstep(clamp01((u - 0.16) / 0.84));
      const posX = lerp(approachEnd.x, creepEnd.x, moveT);
      const posZ = lerp(approachEnd.z, creepEnd.z, moveT);
      const bob = reducedMotion ? 0 : Math.sin(this.phaseTime * 3.8) * 0.028 * (0.25 + moveT * 0.75);
      const eyeY = lerp(approachEnd.y, creepEnd.y, moveT) + bob;
      // Gently turn toward the shadow edge behind the big lure tree.
      const glance = reducedMotion ? 0 : Math.sin(u * Math.PI) * 0.38;
      const cryVisible = this.phaseTime > 0.15 && this.phaseTime < WALK_IN_DURATION - 0.3;

      return {
        phase: 'walkIn',
        active: true,
        cameraPos: { x: posX, y: eyeY, z: posZ },
        lookAt: {
          x: lureX + 0.35 + glance,
          y: origin.y + 1.52 + bob * 0.35,
          z: lureZ + 0.25,
        },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 1.8) * 0.014,
        eyelidClose: 0,
        letterbox: 1,
        flash: 0,
        subtitleText: cryHelpLine,
        subtitleVisible: cryVisible,
        subtitleItalic: true,
        showMonster: false,
        monsterPos: { x: lureX + 0.9, y: 0, z: lureZ - 0.6 },
        monsterFacing: { x: -0.45, y: 0, z: 0.9 },
      };
    }

    if (this.phase === 'jumpscare') {
      const u = clamp01(this.phaseTime / JUMPSCARE_DURATION);
      const shakeAmp = reducedMotion ? 0.012 : (1 - u * 0.35) * 0.115;
      const shakeX = Math.sin(this.phaseTime * 74) * shakeAmp;
      const shakeY = Math.cos(this.phaseTime * 91) * shakeAmp * 0.8;
      const lungeT = smoothstep(u);
      const monsterPos: Vec3 = {
        x: lerp(lureX + 0.88, origin.x + 1.18, lungeT),
        y: 0,
        z: lerp(lureZ - 0.55, origin.z - 29.05, lungeT),
      };
      const faceDx = creepEnd.x - monsterPos.x;
      const faceDz = creepEnd.z - monsterPos.z;
      const faceLen = Math.hypot(faceDx, faceDz) || 1;
      const lungeFacing: Vec3 = { x: faceDx / faceLen, y: 0, z: faceDz / faceLen };
      const flashPeak = reducedMotion ? 0.22 : 0.68;
      const flash = u < 0.18 ? lerp(flashPeak, 0, u / 0.18) : u > 0.42 && u < 0.58 ? flashPeak * 0.38 : 0;
      return {
        phase: 'jumpscare',
        active: true,
        cameraPos: { x: creepEnd.x + shakeX * 0.45, y: creepEnd.y + shakeY, z: creepEnd.z + shakeX },
        lookAt: { x: monsterPos.x, y: origin.y + 1.72 + shakeY * 0.7, z: monsterPos.z },
        roll: reducedMotion ? 0 : Math.sin(this.phaseTime * 56) * 0.08,
        eyelidClose: 0,
        letterbox: 1,
        flash,
        subtitleText: '',
        subtitleVisible: false,
        subtitleItalic: false,
        showMonster: true,
        monsterPos,
        monsterFacing: lungeFacing,
      };
    }

    if (this.phase === 'drag') {
      const u = clamp01(this.phaseTime / DRAG_DURATION);
      const dropT = smoothstep(clamp01(u / 0.16));
      const dragT = smoothstep(clamp01((u - 0.12) / 0.88));
      // Subtle rhythmic pull-and-settle cadence along the dirt toward the doorway.
      const tug = reducedMotion ? 0 : Math.sin(this.phaseTime * 5.2) * 0.14;
      const sway = reducedMotion ? 0 : Math.sin(this.phaseTime * 2.6) * 0.18;
      const camX = lerp(creepEnd.x, doorX + 0.45, dragT) + sway * 0.35;
      const camZ = lerp(creepEnd.z, doorZ + 0.3, dragT) + tug * 0.15;
      const lowY = origin.y + lerp(creepEnd.y, 0.36, dropT) + (reducedMotion ? 0 : Math.abs(Math.sin(this.phaseTime * 5.2)) * 0.055);
      const lookX = lerp(origin.x + 1.18, doorX - 0.25, smoothstep(clamp01(u / 0.32)));
      const lookZ = lerp(origin.z - 29.05, doorZ, smoothstep(clamp01(u / 0.32)));
      const lookY = origin.y + lerp(1.3, 0.92, dropT) + (reducedMotion ? 0 : Math.sin(this.phaseTime * 3.1) * 0.08);
      const fadeBlack = u > 0.68 ? clamp01((u - 0.68) / 0.32) : 0;
      const monsterStart: Vec3 = { x: origin.x + 1.18, y: 0, z: origin.z - 29.05 };
      return {
        phase: 'drag',
        active: true,
        cameraPos: { x: camX, y: lowY, z: camZ },
        lookAt: { x: lookX, y: lookY, z: lookZ },
        roll: reducedMotion ? 0.08 : 0.14 * dropT + Math.sin(this.phaseTime * 2.9) * 0.11,
        eyelidClose: fadeBlack,
        letterbox: 1,
        flash: 0,
        subtitleText: '',
        subtitleVisible: false,
        subtitleItalic: false,
        showMonster: u < 0.22,
        monsterPos: monsterStart,
        monsterFacing: { x: -0.2, y: 0, z: 0.98 },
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
