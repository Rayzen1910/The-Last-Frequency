import { describe, expect, it } from 'vitest';
import { InteractionSystem, type Interactable } from '../../world/Interactable';

describe('InteractionSystem', () => {
  it('finds the nearest available target and rejects unavailable actions', () => {
    const system = new InteractionSystem();
    let enabled = false;
    let used = false;
    const target: Interactable = {
      id: 'cabinet', position: { x: 1, y: 0, z: 0 }, radius: 2,
      canInteract: () => enabled,
      interact: () => { used = true; return true; },
      getPrompt: () => 'Open cabinet',
    };
    system.register(target);
    expect(system.nearest({ x: 0, y: 0, z: 0 })).toBeNull();
    expect(system.interact('cabinet')).toBe(false);
    enabled = true;
    expect(system.nearest({ x: 0, y: 0, z: 0 })?.id).toBe('cabinet');
    expect(system.interact('cabinet')).toBe(true);
    expect(used).toBe(true);
  });

  it('selects only reachable targets under the view ray and respects occlusion', () => {
    const system = new InteractionSystem();
    const target: Interactable = {
      id: 'radio', position: { x: 0.1, y: 1.5, z: -1.6 }, radius: 2,
      canInteract: () => true,
      interact: () => true,
      getPrompt: () => 'Use radio',
    };
    const offAxis: Interactable = {
      ...target, id: 'off-axis', position: { x: 0.8, y: 1.5, z: -1.5 },
    };
    system.register(target);
    system.register(offAxis);
    const origin = { x: 0, y: 1.5, z: 0 };
    const forward = { x: 0, y: 0, z: -1 };

    expect(system.nearestInView(origin, forward, 2.2, 0.35)?.id).toBe('radio');
    expect(system.nearestInView(origin, forward, 1, 0.35)).toBeNull();
    expect(system.nearestInView(origin, forward, 2.2, 1)?.id).toBe('off-axis');
    expect(system.nearestInView(origin, forward, 2.2, 0.35, (entry) => entry.id === 'radio'))
      .toBeNull();
  });
});
