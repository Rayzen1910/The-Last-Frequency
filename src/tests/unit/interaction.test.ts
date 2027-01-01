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
});
