import { describe, expect, it, vi } from 'vitest';
import {
  PLAYER_STATES,
  PLAYER_TRANSITIONS,
  PlayerStateMachine,
  type PlayerState,
} from '../../player/PlayerStateMachine';

describe('PlayerStateMachine', () => {
  it('starts in IDLE by default and accepts an explicit initial state', () => {
    const defaultFsm = new PlayerStateMachine();
    expect(defaultFsm.state).toBe('IDLE');
    expect(defaultFsm.is('IDLE')).toBe(true);

    const crouched = new PlayerStateMachine('CROUCHING');
    expect(crouched.state).toBe('CROUCHING');
  });

  it('throws for an unknown initial state', () => {
    expect(() => new PlayerStateMachine('FLYING' as PlayerState)).toThrow(/Unknown player state/);
  });

  it('allows valid transitions and updates state', () => {
    const fsm = new PlayerStateMachine();

    expect(fsm.canTransition('WALKING')).toBe(true);
    expect(fsm.transition('WALKING')).toBe(true);
    expect(fsm.state).toBe('WALKING');

    expect(fsm.transition('RUNNING')).toBe(true);
    expect(fsm.state).toBe('RUNNING');

    expect(fsm.transition('CROUCHING')).toBe(true);
    expect(fsm.state).toBe('CROUCHING');

    expect(fsm.transition('HIDING')).toBe(true);
    expect(fsm.state).toBe('HIDING');

    expect(fsm.transition('IDLE')).toBe(true);
    expect(fsm.state).toBe('IDLE');
  });

  it('refuses invalid transitions without changing state', () => {
    const fsm = new PlayerStateMachine('RUNNING');

    expect(fsm.canTransition('INTERACTING')).toBe(false);
    expect(fsm.transition('INTERACTING')).toBe(false);
    expect(fsm.state).toBe('RUNNING');

    expect(fsm.transition('CLIMBING')).toBe(false);
    expect(fsm.transition('HIDING')).toBe(false);
    expect(fsm.state).toBe('RUNNING');
  });

  it('refuses self-transitions for every state', () => {
    for (const state of PLAYER_STATES) {
      const fsm = new PlayerStateMachine(state);
      expect(fsm.canTransition(state)).toBe(false);
      expect(fsm.transition(state)).toBe(false);
      expect(fsm.state).toBe(state);
    }
  });

  it('treats DEAD as terminal: reachable from every state, exiting never', () => {
    for (const state of PLAYER_STATES) {
      if (state === 'DEAD') {
        const dead = new PlayerStateMachine('DEAD');
        for (const next of PLAYER_STATES) {
          expect(dead.transition(next)).toBe(false);
        }
        expect(dead.state).toBe('DEAD');
        continue;
      }

      const fsm = new PlayerStateMachine(state);
      expect(fsm.canTransition('DEAD')).toBe(true);
      expect(fsm.transition('DEAD')).toBe(true);
      expect(fsm.state).toBe('DEAD');

      for (const next of PLAYER_STATES) {
        expect(fsm.transition(next)).toBe(false);
      }
      expect(fsm.state).toBe('DEAD');
    }
  });

  it('keeps committed action states exiting only to IDLE or via STUNNED/DEAD', () => {
    for (const locked of ['INTERACTING', 'CLIMBING', 'HIDING'] as const) {
      expect([...PLAYER_TRANSITIONS[locked]].sort()).toEqual(['DEAD', 'IDLE', 'STUNNED'].sort());

      const fsm = new PlayerStateMachine(locked);
      expect(fsm.transition('WALKING')).toBe(false);
      expect(fsm.transition('RUNNING')).toBe(false);
      expect(fsm.transition('CROUCHING')).toBe(false);
      expect(fsm.state).toBe(locked);
    }
  });

  it('matches the expected transition table for representative states', () => {
    expect([...PLAYER_TRANSITIONS.IDLE].sort()).toEqual(
      ['CLIMBING', 'CROUCHING', 'DEAD', 'HIDING', 'INTERACTING', 'RUNNING', 'STUNNED', 'WALKING'].sort(),
    );
    expect([...PLAYER_TRANSITIONS.RUNNING].sort()).toEqual(
      ['CROUCHING', 'DEAD', 'IDLE', 'STUNNED', 'WALKING'].sort(),
    );
    expect([...PLAYER_TRANSITIONS.STUNNED].sort()).toEqual(['DEAD', 'IDLE'].sort());
    expect([...PLAYER_TRANSITIONS.DEAD]).toEqual([]);
  });

  it('notifies listeners only on successful transitions', () => {
    const listener = vi.fn();
    const fsm = new PlayerStateMachine('IDLE', listener);

    expect(fsm.transition('WALKING')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith('IDLE', 'WALKING');

    expect(fsm.transition('WALKING')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    expect(fsm.transition('INTERACTING')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith('WALKING', 'INTERACTING');

    expect(fsm.transition('RUNNING')).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(fsm.state).toBe('INTERACTING');
  });

  it('returns an idempotent unsubscribe from addListener', () => {
    const listener = vi.fn();
    const fsm = new PlayerStateMachine('IDLE');
    const unsubscribe = fsm.addListener(listener);

    expect(fsm.transition('WALKING')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    unsubscribe();
    expect(fsm.transition('RUNNING')).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reset forces a state without notifying listeners', () => {
    const listener = vi.fn();
    const fsm = new PlayerStateMachine('RUNNING', listener);

    fsm.reset('HIDING');
    expect(fsm.state).toBe('HIDING');
    expect(listener).not.toHaveBeenCalled();

    fsm.reset();
    expect(fsm.state).toBe('IDLE');
    expect(listener).not.toHaveBeenCalled();

    expect(() => fsm.reset('NOPE' as PlayerState)).toThrow(/Unknown player state/);
  });
});
