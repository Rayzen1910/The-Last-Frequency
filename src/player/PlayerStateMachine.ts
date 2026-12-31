/**
 * Pure TypeScript player finite state machine. Engine-agnostic: no Three.js or
 * rendering imports. The transition table is the single source of truth for
 * which player states may follow each other.
 */
export const PLAYER_STATES = [
  'IDLE',
  'WALKING',
  'RUNNING',
  'CROUCHING',
  'INTERACTING',
  'CLIMBING',
  'STUNNED',
  'HIDING',
  'DEAD',
] as const;

export type PlayerState = (typeof PLAYER_STATES)[number];

/**
 * Allowed transitions per state. `DEAD` is terminal.
 * - Interacting, climbing and hiding are committed actions: they only exit to
 *   IDLE or get interrupted by STUNNED/DEAD.
 * - Sprinting cannot start an interaction/hide/climb directly; it must slow down.
 * - STUNNED recovers to IDLE only and can always be interrupted by DEAD.
 */
export const PLAYER_TRANSITIONS: Readonly<Record<PlayerState, readonly PlayerState[]>> = {
  IDLE: ['WALKING', 'RUNNING', 'CROUCHING', 'INTERACTING', 'CLIMBING', 'HIDING', 'STUNNED', 'DEAD'],
  WALKING: ['IDLE', 'RUNNING', 'CROUCHING', 'INTERACTING', 'CLIMBING', 'HIDING', 'STUNNED', 'DEAD'],
  RUNNING: ['IDLE', 'WALKING', 'CROUCHING', 'STUNNED', 'DEAD'],
  CROUCHING: ['IDLE', 'WALKING', 'RUNNING', 'INTERACTING', 'HIDING', 'STUNNED', 'DEAD'],
  INTERACTING: ['IDLE', 'STUNNED', 'DEAD'],
  CLIMBING: ['IDLE', 'STUNNED', 'DEAD'],
  HIDING: ['IDLE', 'STUNNED', 'DEAD'],
  STUNNED: ['IDLE', 'DEAD'],
  DEAD: [],
};

export type PlayerStateListener = (from: PlayerState, to: PlayerState) => void;

export function isPlayerState(value: unknown): value is PlayerState {
  return typeof value === 'string' && (PLAYER_STATES as readonly string[]).includes(value);
}

export class PlayerStateMachine {
  private currentState: PlayerState;
  private readonly listeners = new Set<PlayerStateListener>();

  constructor(initialState: PlayerState = 'IDLE', listener?: PlayerStateListener) {
    if (!isPlayerState(initialState)) {
      throw new Error(`Unknown player state: ${String(initialState)}`);
    }
    this.currentState = initialState;
    if (listener !== undefined) {
      this.listeners.add(listener);
    }
  }

  get state(): PlayerState {
    return this.currentState;
  }

  /** True only when the current state explicitly allows `to` (never for self). */
  canTransition(to: PlayerState): boolean {
    return PLAYER_TRANSITIONS[this.currentState].includes(to);
  }

  /**
   * Apply a transition. Returns `false` and leaves state untouched when the
   * transition is not allowed. Listeners are notified only on success.
   */
  transition(to: PlayerState): boolean {
    if (!this.canTransition(to)) {
      return false;
    }

    const from = this.currentState;
    this.currentState = to;
    for (const listener of [...this.listeners]) {
      listener(from, to);
    }
    return true;
  }

  is(state: PlayerState): boolean {
    return this.currentState === state;
  }

  /** Returns an idempotent unsubscribe function. */
  addListener(listener: PlayerStateListener): () => void {
    this.listeners.add(listener);
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      this.listeners.delete(listener);
    };
  }

  /** Force-set a state without validation listeners (respawn / load snapshot). */
  reset(state: PlayerState = 'IDLE'): void {
    if (!isPlayerState(state)) {
      throw new Error(`Unknown player state: ${String(state)}`);
    }
    this.currentState = state;
  }
}
