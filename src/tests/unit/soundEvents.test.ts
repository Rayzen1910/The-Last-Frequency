import { describe, expect, it } from 'vitest';
import { SoundEventManager } from '../../audio/SoundEventManager';

describe('SoundEventManager', () => {
  it('stamps events and supports independent subscription cleanup', () => {
    const manager = new SoundEventManager(() => 12.5);
    const received: string[] = [];
    const unsubscribe = manager.subscribe((event) => received.push(event.id ?? ''));
    const event = manager.emit({
      type: 'footstep', position: { x: 1, y: 0, z: 2 }, radius: 8, intensity: 1, source: 'player',
    });
    unsubscribe();
    manager.emit({
      type: 'mimic', position: { x: 1, y: 0, z: 2 }, radius: 8, intensity: 1, source: 'listener_mimic',
    });
    expect(event.timestamp).toBe(12.5);
    expect(received).toEqual(['sound-1']);
  });

  it('rejects invalid event measurements rather than silently accepting them', () => {
    const manager = new SoundEventManager();
    expect(() => manager.emit({
      type: 'footstep', position: { x: Number.NaN, y: 0, z: 0 }, radius: 1, intensity: 1, source: 'player',
    })).toThrow(RangeError);
  });
});
