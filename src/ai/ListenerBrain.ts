import type { SoundEvent, Vec3 } from '../core/EventBus';

export type ListenerState =
  | 'DORMANT'
  | 'ROAMING'
  | 'INVESTIGATING'
  | 'SEARCHING'
  | 'STALKING'
  | 'CHASING'
  | 'RETREATING'
  | 'RECOVERING';

export interface ListenerSnapshot {
  readonly state: ListenerState;
  readonly position: Vec3;
  readonly lastKnownPlayer: Vec3 | null;
  readonly confidence: number;
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const copy = (point: Vec3): Vec3 => ({ x: point.x, y: point.y, z: point.z });

export class ListenerBrain {
  state: ListenerState = 'DORMANT';
  position: Vec3;
  lastKnownPlayer: Vec3 | null = null;
  confidence = 0;
  private goal: Vec3 | null = null;
  private stateTime = 0;
  private lostTargetTime = 0;

  constructor(start: Vec3, private readonly waypoints: readonly Vec3[]) {
    this.position = copy(start);
  }

  hear(event: SoundEvent, nowSeconds: number): void {
    if (event.source === 'listener_mimic' || event.radius <= 0 || event.intensity <= 0) return;
    if (this.state === 'RECOVERING' || this.state === 'RETREATING') return;
    const range = event.radius * Math.min(1, event.intensity);
    if (distance(this.position, event.position) > range) return;
    this.goal = copy(event.position);
    this.confidence = Math.max(this.confidence, Math.min(0.7, event.intensity * 0.65));
    this.state = 'INVESTIGATING';
    this.stateTime = Math.max(0, nowSeconds);
  }

  update(dt: number, player: Vec3, visible: boolean, enabled: boolean, nowSeconds: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!enabled) {
      this.state = 'DORMANT';
      this.goal = null;
      this.confidence = 0;
      return;
    }
    this.stateTime += dt;
    this.confidence = Math.max(0, this.confidence - dt * 0.012);

    const gap = distance(this.position, player);
    if (visible && gap < 6) {
      this.lastKnownPlayer = copy(player);
      this.goal = copy(player);
      this.confidence = Math.min(1, this.confidence + dt * 0.7);
      this.lostTargetTime = 0;
      this.state = this.confidence >= 0.65 ? 'CHASING' : 'STALKING';
    } else if (this.state === 'CHASING' || this.state === 'STALKING') {
      this.lostTargetTime += dt;
      if (this.lostTargetTime >= 1.5) {
        this.state = 'SEARCHING';
        this.goal = this.lastKnownPlayer ? copy(this.lastKnownPlayer) : null;
        this.stateTime = nowSeconds;
      }
    }

    if (this.goal) {
      const target = this.navigationTarget(this.goal);
      const remaining = distance(this.position, target);
      const speed = this.state === 'CHASING' ? 2.2 : this.state === 'STALKING' ? 0.85 : 1.25;
      const amount = Math.min(remaining, speed * dt);
      if (remaining > 0.08 && amount + 1e-6 < remaining) {
        this.position = {
          x: this.position.x + (target.x - this.position.x) / remaining * amount,
          y: this.position.y + (target.y - this.position.y) / remaining * amount,
          z: this.position.z + (target.z - this.position.z) / remaining * amount,
        };
      } else {
        this.position = copy(target);
        const finalDistance = distance(target, this.goal);
        if (finalDistance < 0.08) this.goal = null;
        else this.position = copy(target);
        if (this.state === 'INVESTIGATING') {
          if (this.goal === null) {
            this.state = 'SEARCHING';
            this.stateTime = nowSeconds;
          }
        }
      }
    }

    if (this.state === 'SEARCHING' && nowSeconds - this.stateTime > 4) {
      this.goal = this.nearestWaypoint();
      this.state = this.goal ? 'ROAMING' : 'RECOVERING';
      this.stateTime = nowSeconds;
    } else if (this.state === 'ROAMING' && this.goal === null) {
      this.goal = this.nearestWaypoint();
    } else if (this.state === 'ROAMING' && nowSeconds - this.stateTime > 8) {
      this.state = 'RECOVERING';
      this.stateTime = nowSeconds;
    } else if (this.state === 'RECOVERING' && nowSeconds - this.stateTime > 3) {
      this.state = 'ROAMING';
      this.stateTime = nowSeconds;
      this.goal = this.nearestWaypoint();
    } else if (this.state === 'RETREATING' && nowSeconds - this.stateTime > 4) {
      this.state = 'RECOVERING';
      this.stateTime = nowSeconds;
      this.goal = this.nearestWaypoint();
    }
  }

  retreat(nowSeconds: number): void {
    this.state = 'RETREATING';
    this.stateTime = nowSeconds;
    this.confidence = Math.min(this.confidence, 0.25);
    this.goal = this.nearestWaypoint();
  }

  snapshot(): ListenerSnapshot {
    return {
      state: this.state,
      position: copy(this.position),
      lastKnownPlayer: this.lastKnownPlayer ? copy(this.lastKnownPlayer) : null,
      confidence: this.confidence,
    };
  }

  private nearestWaypoint(): Vec3 | null {
    if (!this.waypoints.length) return null;
    return copy(this.waypoints.reduce((best, point) =>
      distance(this.position, point) < distance(this.position, best) ? point : best));
  }

  private navigationTarget(goal: Vec3): Vec3 {
    const boundaries = [16, 48, 80];
    if (Math.abs(goal.x - this.position.x) > 4) {
      const direction = Math.sign(goal.x - this.position.x);
      const boundary = direction > 0
        ? boundaries.find((x) => x > this.position.x && x < goal.x)
        : [...boundaries].reverse().find((x) => x < this.position.x && x > goal.x);
      if (boundary !== undefined) return { x: boundary + direction * 0.5, y: 0, z: 0 };
      if (Math.abs(this.position.z) > 0.5) return { x: this.position.x, y: 0, z: 0 };
    }
    return goal;
  }
}
