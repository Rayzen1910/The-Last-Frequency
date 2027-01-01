export type StabilityZone = 'CALM' | 'SHAKEN' | 'CRITICAL';

export interface PlayerStatsSnapshot {
  readonly health: number;
  readonly stamina: number;
  readonly stability: number;
  readonly flashlightBattery: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export class PlayerStats {
  health = 100;
  stamina = 100;
  stability = 100;
  flashlightBattery = 100;

  get zone(): StabilityZone {
    if (this.stability >= 70) return 'CALM';
    if (this.stability >= 35) return 'SHAKEN';
    return 'CRITICAL';
  }

  update(dt: number, running: boolean, flashlightOn: boolean, safe: boolean): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.stamina = clamp(this.stamina + (running ? -24 : 16) * dt, 0, 100);
    this.flashlightBattery = clamp(this.flashlightBattery - (flashlightOn ? 1.7 : 0) * dt, 0, 100);
    this.stability = clamp(this.stability + (safe ? 5 : 0) * dt, 0, 100);
  }

  spendStamina(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0 || this.stamina < amount) return false;
    this.stamina -= amount;
    return true;
  }

  damage(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    this.health = clamp(this.health - amount, 0, 100);
    return this.health === 0;
  }

  recover(amount: number): void {
    if (!Number.isFinite(amount) || amount < 0) return;
    this.health = clamp(this.health + amount, 0, 100);
  }

  frighten(amount: number): void {
    if (Number.isFinite(amount) && amount > 0) {
      this.stability = clamp(this.stability - amount, 0, 100);
    }
  }

  rechargeFlashlight(amount: number): void {
    if (Number.isFinite(amount) && amount > 0) {
      this.flashlightBattery = clamp(this.flashlightBattery + amount, 0, 100);
    }
  }

  snapshot(): PlayerStatsSnapshot {
    return {
      health: this.health,
      stamina: this.stamina,
      stability: this.stability,
      flashlightBattery: this.flashlightBattery,
    };
  }

  restore(snapshot: PlayerStatsSnapshot): void {
    this.health = clamp(snapshot.health, 0, 100);
    this.stamina = clamp(snapshot.stamina, 0, 100);
    this.stability = clamp(snapshot.stability, 0, 100);
    this.flashlightBattery = clamp(snapshot.flashlightBattery, 0, 100);
  }
}
