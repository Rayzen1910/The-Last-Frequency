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

export interface ListenerPathfinder {
  findPath(start: Vec3, goal: Vec3): readonly Vec3[];
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const copy = (point: Vec3): Vec3 => ({ x: point.x, y: point.y, z: point.z });

export function isWithinHorizontalFieldOfView(
  observer: Vec3,
  forward: Vec3,
  target: Vec3,
  fovRadians: number,
): boolean {
  const forwardLength = Math.hypot(forward.x, forward.z);
  const targetX = target.x - observer.x;
  const targetZ = target.z - observer.z;
  const targetLength = Math.hypot(targetX, targetZ);
  if (!Number.isFinite(fovRadians) || forwardLength <= 1e-8 || targetLength <= 1e-8) return false;
  const halfFov = Math.max(0, Math.min(Math.PI * 2, fovRadians)) / 2;
  const facingDot = (forward.x * targetX + forward.z * targetZ) / (forwardLength * targetLength);
  return facingDot >= Math.cos(halfFov);
}

export class ListenerBrain {
  state: ListenerState = 'DORMANT';
  position: Vec3;
  lastKnownPlayer: Vec3 | null = null;
  confidence = 0;
  private goal: Vec3 | null = null;
  private plannedGoal: Vec3 | null = null;
  private route: Vec3[] = [];
  private routeIndex = 0;
  private stateTime = 0;
  private lostTargetTime = 0;

  constructor(
    start: Vec3,
    private readonly waypoints: readonly Vec3[],
    private readonly pathfinder: ListenerPathfinder = {
      findPath: (_start, goal) => [copy(goal)],
    },
  ) {
    this.position = copy(start);
  }

  hear(event: SoundEvent, nowSeconds: number): void {
    if (event.source === 'listener_mimic' || event.radius <= 0 || event.intensity <= 0) return;
    if (this.state === 'RECOVERING' || this.state === 'RETREATING') return;
    const range = event.radius * Math.min(1, event.intensity);
    if (distance(this.position, event.position) > range) return;
    if (!this.setGoal(event.position)) return;
    this.confidence = Math.max(this.confidence, Math.min(0.7, event.intensity * 0.65));
    this.state = 'INVESTIGATING';
    this.stateTime = nowSeconds;
  }

  update(dt: number, player: Vec3, visible: boolean, enabled: boolean, nowSeconds: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!enabled) {
      this.state = 'DORMANT';
      this.clearGoal();
      this.confidence = 0;
      return;
    }
    this.stateTime += dt;
    this.confidence = Math.max(0, this.confidence - dt * 0.012);

    const gap = distance(this.position, player);
    if (visible && gap < 6) {
      this.lastKnownPlayer = copy(player);
      this.setGoal(player);
      this.confidence = Math.min(1, this.confidence + dt * 0.7);
      this.lostTargetTime = 0;
      this.state = this.confidence >= 0.65 ? 'CHASING' : 'STALKING';
    } else if (this.state === 'CHASING' || this.state === 'STALKING') {
      this.lostTargetTime += dt;
      if (this.lostTargetTime >= 1.5) {
        this.state = 'SEARCHING';
        if (this.lastKnownPlayer) this.setGoal(this.lastKnownPlayer);
        else this.clearGoal();
        this.stateTime = nowSeconds;
      }
    }

    if (this.routeIndex < this.route.length) {
      const target = this.route[this.routeIndex];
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
        this.routeIndex += 1;
      }
    }
    if (this.routeIndex >= this.route.length && this.route.length > 0) {
      this.clearGoal();
      if (this.state === 'INVESTIGATING') {
        this.state = 'SEARCHING';
        this.stateTime = nowSeconds;
      }
    }

    if (this.state === 'SEARCHING' && nowSeconds - this.stateTime > 4) {
      const waypoint = this.nearestWaypoint();
      if (waypoint) this.setGoal(waypoint);
      this.state = this.goal ? 'ROAMING' : 'RECOVERING';
      this.stateTime = nowSeconds;
    } else if (this.state === 'ROAMING' && this.goal === null) {
      const waypoint = this.nearestWaypoint();
      if (waypoint) this.setGoal(waypoint);
    } else if (this.state === 'ROAMING' && nowSeconds - this.stateTime > 8) {
      this.state = 'RECOVERING';
      this.stateTime = nowSeconds;
    } else if (this.state === 'RECOVERING' && nowSeconds - this.stateTime > 3) {
      this.state = 'ROAMING';
      this.stateTime = nowSeconds;
      const waypoint = this.nearestWaypoint();
      if (waypoint) this.setGoal(waypoint);
    } else if (this.state === 'RETREATING' && nowSeconds - this.stateTime > 4) {
      this.state = 'RECOVERING';
      this.stateTime = nowSeconds;
      const waypoint = this.nearestWaypoint();
      if (waypoint) this.setGoal(waypoint);
    }
  }

  retreat(nowSeconds: number): void {
    this.state = 'RETREATING';
    this.stateTime = nowSeconds;
    this.confidence = Math.min(this.confidence, 0.25);
    const waypoint = this.nearestWaypoint();
    if (waypoint) this.setGoal(waypoint);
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

  private setGoal(goal: Vec3): boolean {
    if (this.plannedGoal && this.routeIndex < this.route.length &&
      distance(this.plannedGoal, goal) < 1.25) {
      this.goal = copy(goal);
      return true;
    }
    const route = this.pathfinder.findPath(this.position, goal);
    if (route.length === 0 && distance(this.position, goal) > 0.08) {
      this.clearGoal();
      return false;
    }
    this.goal = copy(goal);
    this.plannedGoal = copy(goal);
    this.route = route.map(copy);
    this.routeIndex = 0;
    return true;
  }

  private clearGoal(): void {
    this.goal = null;
    this.plannedGoal = null;
    this.route = [];
    this.routeIndex = 0;
  }
}
