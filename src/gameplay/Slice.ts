import type { SoundEvent, Vec3 } from '../core/EventBus';

export const TARGET_FREQUENCY = 97.3;
const HOME: Vec3 = { x: 0, y: 0, z: -13 };
const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

export class Slice {
  noteRead = false;
  gensetOn = false;
  frequency = 88.0;
  won = false;
  stability = 100;
  listener = { ...HOME };
  private goal: Vec3 | null = null;

  tune(delta: number): void {
    this.frequency = Math.round(Math.min(108, Math.max(88, this.frequency + delta)) * 10) / 10;
  }

  useRadio(): boolean {
    if (this.gensetOn && this.noteRead && this.frequency === TARGET_FREQUENCY) this.won = true;
    return this.won;
  }

  hear(event: SoundEvent): void {
    if (event.source === 'listener_mimic') return;
    if (dist(event.position, this.listener) <= event.radius) this.goal = { ...event.position };
  }

  /** Returns true when the Listener catches the player. */
  update(dt: number, player: Vec3, hidden: boolean): boolean {
    const gap = dist(player, this.listener);
    const sees = this.gensetOn && !hidden && gap < 6;
    if (sees) this.goal = { ...player };
    if (this.goal) {
      const left = dist(this.goal, this.listener);
      const step = Math.min(left, (sees ? 2.8 : 1.5) * dt);
      if (left > 0.05) {
        this.listener.x += ((this.goal.x - this.listener.x) / left) * step;
        this.listener.z += ((this.goal.z - this.listener.z) / left) * step;
      } else this.goal = null;
    }
    this.stability = Math.min(100, Math.max(0, this.stability + (gap < 7 ? -8 : 4) * dt));
    return this.gensetOn && !hidden && gap < 0.8;
  }

  respawn(): void {
    this.listener = { ...HOME };
    this.goal = null;
    this.stability = 100;
  }
}
