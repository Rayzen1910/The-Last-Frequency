import { describe, expect, it } from 'vitest';
import { Slice, TARGET_FREQUENCY } from '../../gameplay/Slice';

describe('Slice', () => {
  it('wins only with note, genset and the right frequency', () => {
    const s = new Slice();
    s.tune(TARGET_FREQUENCY - s.frequency);
    expect(s.useRadio()).toBe(false);
    s.noteRead = s.gensetOn = true;
    expect(s.useRadio()).toBe(true);
  });
  it('ignores mimic sounds', () => {
    const s = new Slice();
    s.hear({ type: 'mimic', position: { x: 0, y: 0, z: 0 }, radius: 99, intensity: 1, source: 'listener_mimic' });
    s.update(1, { x: 0, y: 0, z: 9 }, false);
    expect(s.listener.z).toBe(-13);
  });
});
