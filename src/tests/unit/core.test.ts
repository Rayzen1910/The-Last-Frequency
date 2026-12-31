import { describe, expect, it } from 'vitest';
import { EventBus, type SoundEvent } from '../../core/EventBus';
import { GameLoop, type FrameScheduler } from '../../core/GameLoop';

const FOOTSTEP: SoundEvent = {
  type: 'footstep',
  position: { x: 1, y: 0, z: -2 },
  radius: 6,
  intensity: 0.7,
  source: 'player',
};

describe('EventBus', () => {
  it('delivers typed payloads only to matching event listeners', () => {
    const bus = new EventBus();
    const sounds: SoundEvent[] = [];
    let puzzleCalls = 0;

    bus.on('SOUND_EMITTED', (payload) => {
      sounds.push(payload);
    });
    bus.on('PUZZLE_SOLVED', () => {
      puzzleCalls += 1;
    });

    bus.emit('SOUND_EMITTED', FOOTSTEP);

    expect(sounds).toEqual([FOOTSTEP]);
    expect(sounds[0]).toBe(FOOTSTEP);
    expect(puzzleCalls).toBe(0);
  });

  it('supports every event in GameEventMap with its typed payload', () => {
    const bus = new EventBus();
    const received: string[] = [];

    bus.on('SOUND_EMITTED', () => received.push('SOUND_EMITTED'));
    bus.on('PLAYER_STATE_CHANGED', (payload) => {
      expect(payload).toEqual({ from: 'IDLE', to: 'WALKING' });
      received.push('PLAYER_STATE_CHANGED');
    });
    bus.on('MENTAL_ZONE_CHANGED', (payload) => {
      expect(payload).toEqual({ from: 'CALM', to: 'SHAKEN', stability: 68 });
      received.push('MENTAL_ZONE_CHANGED');
    });
    bus.on('INTERACTABLE_USED', (payload) => {
      expect(payload).toEqual({ interactableId: 'radio_station', type: 'radio' });
      received.push('INTERACTABLE_USED');
    });
    bus.on('PUZZLE_SOLVED', (payload) => {
      expect(payload).toEqual({ puzzleId: 'generator_restart' });
      received.push('PUZZLE_SOLVED');
    });
    bus.on('DIFFICULTY_UPDATED', (payload) => {
      expect(payload.score).toBe(50);
      expect(payload.mode).toBe('adaptive');
      received.push('DIFFICULTY_UPDATED');
    });

    bus.emit('SOUND_EMITTED', FOOTSTEP);
    bus.emit('PLAYER_STATE_CHANGED', { from: 'IDLE', to: 'WALKING' });
    bus.emit('MENTAL_ZONE_CHANGED', { from: 'CALM', to: 'SHAKEN', stability: 68 });
    bus.emit('INTERACTABLE_USED', { interactableId: 'radio_station', type: 'radio' });
    bus.emit('PUZZLE_SOLVED', { puzzleId: 'generator_restart' });
    bus.emit('DIFFICULTY_UPDATED', {
      score: 50,
      mode: 'adaptive',
      metrics: {
        deaths: 0,
        failedEncounters: 1,
        puzzleTime: 120,
        resourceEfficiency: 0.5,
        explorationRatio: 0.4,
      },
    });

    expect(received).toEqual([
      'SOUND_EMITTED',
      'PLAYER_STATE_CHANGED',
      'MENTAL_ZONE_CHANGED',
      'INTERACTABLE_USED',
      'PUZZLE_SOLVED',
      'DIFFICULTY_UPDATED',
    ]);
  });

  it('returns an idempotent unsubscribe from on', () => {
    const bus = new EventBus();
    let calls = 0;

    const unsubscribe = bus.on('PUZZLE_SOLVED', () => {
      calls += 1;
    });
    expect(bus.listenerCount('PUZZLE_SOLVED')).toBe(1);

    unsubscribe();
    unsubscribe();
    bus.emit('PUZZLE_SOLVED', { puzzleId: 'p1' });

    expect(calls).toBe(0);
    expect(bus.listenerCount('PUZZLE_SOLVED')).toBe(0);
  });

  it('off removes only the targeted handler and is safe when repeated', () => {
    const bus = new EventBus();
    let firstCalls = 0;
    let secondCalls = 0;
    const first = (): void => {
      firstCalls += 1;
    };
    const second = (): void => {
      secondCalls += 1;
    };

    bus.on('PUZZLE_SOLVED', first);
    bus.on('PUZZLE_SOLVED', second);

    bus.off('PUZZLE_SOLVED', first);
    bus.emit('PUZZLE_SOLVED', { puzzleId: 'p1' });
    expect(firstCalls).toBe(0);
    expect(secondCalls).toBe(1);

    bus.off('PUZZLE_SOLVED', first);
    bus.off('PUZZLE_SOLVED', second);
    expect(bus.listenerCount('PUZZLE_SOLVED')).toBe(0);
  });

  it('skips a listener removed by an earlier listener during the same emit', () => {
    const bus = new EventBus();
    const order: string[] = [];
    let unsubscribeSecond: () => void = () => {};

    bus.on('PUZZLE_SOLVED', () => {
      order.push('first');
      unsubscribeSecond();
    });
    unsubscribeSecond = bus.on('PUZZLE_SOLVED', () => {
      order.push('second');
    });
    bus.on('PUZZLE_SOLVED', () => {
      order.push('third');
    });

    bus.emit('PUZZLE_SOLVED', { puzzleId: 'p1' });

    expect(order).toEqual(['first', 'third']);
    expect(bus.listenerCount('PUZZLE_SOLVED')).toBe(2);
  });

  it('does not invoke listeners added during the current emit until the next emit', () => {
    const bus = new EventBus();
    let lateCalls = 0;
    let added = false;

    bus.on('INTERACTABLE_USED', () => {
      if (!added) {
        added = true;
        bus.on('INTERACTABLE_USED', () => {
          lateCalls += 1;
        });
      }
    });

    bus.emit('INTERACTABLE_USED', { interactableId: 'radio_01', type: 'radio' });
    expect(lateCalls).toBe(0);

    bus.emit('INTERACTABLE_USED', { interactableId: 'radio_01', type: 'radio' });
    expect(lateCalls).toBe(1);
  });

  it('clear removes one event or all events', () => {
    const bus = new EventBus();
    bus.on('PUZZLE_SOLVED', () => {});
    bus.on('SOUND_EMITTED', () => {});
    bus.on('MENTAL_ZONE_CHANGED', () => {});

    bus.clear('PUZZLE_SOLVED');
    expect(bus.listenerCount('PUZZLE_SOLVED')).toBe(0);
    expect(bus.listenerCount()).toBe(2);

    bus.clear();
    expect(bus.listenerCount()).toBe(0);
    expect(bus.listenerCount('SOUND_EMITTED')).toBe(0);
  });

  it('emitting an event with no listeners is a no-op', () => {
    const bus = new EventBus();
    expect(() => bus.emit('PUZZLE_SOLVED', { puzzleId: 'none' })).not.toThrow();
    expect(bus.listenerCount()).toBe(0);
  });
});

class FakeScheduler implements FrameScheduler {
  private nextHandle = 1;
  private readonly callbacks = new Map<number, (timestampMs: number) => void>();

  requestFrame(callback: (timestampMs: number) => void): number {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.callbacks.set(handle, callback);
    return handle;
  }

  cancelFrame(handle: number): void {
    this.callbacks.delete(handle);
  }

  get pendingCount(): number {
    return this.callbacks.size;
  }

  frame(timestampMs: number): void {
    const entries = [...this.callbacks.entries()];
    const next = entries[0];
    if (next === undefined) {
      throw new Error('FakeScheduler: no frame scheduled');
    }
    const [handle, callback] = next;
    this.callbacks.delete(handle);
    callback(timestampMs);
  }
}

describe('GameLoop', () => {
  it('uses the first frame as a baseline and does not step on it', () => {
    const scheduler = new FakeScheduler();
    const updates: number[] = [];
    const loop = new GameLoop({
      fixedStep: 0.01,
      maxFrameDelta: 0.05,
      maxSubsteps: 5,
      scheduler,
      update: (dt) => updates.push(dt),
    });

    loop.start();
    scheduler.frame(0);

    expect(updates).toHaveLength(0);
    expect(scheduler.pendingCount).toBe(1);
    loop.stop();
  });

  it('clamps a large frame delta spike before accumulating fixed steps', () => {
    const scheduler = new FakeScheduler();
    const updates: number[] = [];
    const renders: Array<{ alpha: number; delta: number }> = [];
    const loop = new GameLoop({
      fixedStep: 0.01,
      maxFrameDelta: 0.05,
      maxSubsteps: 5,
      scheduler,
      update: (dt) => updates.push(dt),
      render: (alpha, delta) => renders.push({ alpha, delta }),
    });

    loop.start();
    scheduler.frame(0);
    scheduler.frame(1000); // one-second stall -> clamped to maxFrameDelta (0.05s)

    expect(updates).toHaveLength(5);
    for (const dt of updates) {
      expect(dt).toBe(0.01);
    }
    expect(renders).toHaveLength(1);
    expect(renders[0]?.delta).toBe(0.05);
    expect(renders[0]?.alpha).toBeCloseTo(0, 6);
    expect(loop.interpolationAlpha).toBeCloseTo(0, 6);
    expect(scheduler.pendingCount).toBe(1);

    loop.stop();
  });

  it('caps substeps and drops excess whole-step backlog after a long frame', () => {
    const scheduler = new FakeScheduler();
    let updateCount = 0;
    const loop = new GameLoop({
      fixedStep: 0.01,
      maxFrameDelta: 0.1,
      maxSubsteps: 3,
      scheduler,
      update: () => {
        updateCount += 1;
      },
    });

    loop.start();
    scheduler.frame(0);
    scheduler.frame(100); // 0.1s -> 3 capped updates; 0.07s excess backlog dropped

    expect(updateCount).toBe(3);
    expect(loop.interpolationAlpha).toBeLessThan(1);

    scheduler.frame(110); // 0.01s -> exactly one more fixed step
    expect(updateCount).toBe(4);

    loop.stop();
  });

  it('exposes interpolation alpha for the fractional remainder', () => {
    const scheduler = new FakeScheduler();
    let updateCount = 0;
    const renders: Array<{ alpha: number; delta: number }> = [];
    const loop = new GameLoop({
      fixedStep: 0.01,
      maxFrameDelta: 0.05,
      maxSubsteps: 5,
      scheduler,
      update: () => {
        updateCount += 1;
      },
      render: (alpha, delta) => renders.push({ alpha, delta }),
    });

    loop.start();
    scheduler.frame(0);
    scheduler.frame(15); // 0.015s -> 1 step, remainder 0.005s = alpha 0.5

    expect(updateCount).toBe(1);
    expect(loop.interpolationAlpha).toBeCloseTo(0.5, 6);
    expect(renders).toHaveLength(1);
    expect(renders[0]?.alpha).toBeCloseTo(0.5, 6);
    expect(renders[0]?.delta).toBeCloseTo(0.015, 6);

    loop.stop();
  });

  it('start/stop are idempotent, cancel pending frames and allow restart', () => {
    const scheduler = new FakeScheduler();
    let updateCount = 0;
    const loop = new GameLoop({
      fixedStep: 0.01,
      maxFrameDelta: 0.05,
      maxSubsteps: 5,
      scheduler,
      update: () => {
        updateCount += 1;
      },
    });

    loop.start();
    loop.start();
    expect(loop.isRunning).toBe(true);
    expect(scheduler.pendingCount).toBe(1);

    loop.stop();
    loop.stop();
    expect(loop.isRunning).toBe(false);
    expect(scheduler.pendingCount).toBe(0);

    loop.start();
    scheduler.frame(0);
    scheduler.frame(10);
    expect(updateCount).toBe(1);
    loop.stop();
  });

  it('validates constructor options', () => {
    const update = (): void => {};

    expect(() => new GameLoop({ update, fixedStep: 0 })).toThrow(RangeError);
    expect(() => new GameLoop({ update, fixedStep: Number.NaN })).toThrow(RangeError);
    expect(() => new GameLoop({ update, maxFrameDelta: -1 })).toThrow(RangeError);
    expect(() => new GameLoop({ update, maxSubsteps: 0 })).toThrow(RangeError);
    expect(() => new GameLoop({ update, maxSubsteps: 1.5 })).toThrow(RangeError);
  });
});
