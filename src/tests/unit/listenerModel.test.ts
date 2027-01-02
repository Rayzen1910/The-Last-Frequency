import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createListenerModel,
  findClipByCandidates,
  LISTENER_DEFAULT_HEIGHT,
  normalizeGauntTransform,
  resolveListenerAnimation,
} from '../../render/ListenerModel';

describe('ListenerModel', () => {
  const gauntClips = ['Attack', 'Attack2', 'Death', 'Hit', 'Idle', 'Run', 'Scream', 'Walk'];

  it('matches animation clips case-insensitively with exact priority', () => {
    expect(findClipByCandidates(['gaunt_walk_loop', 'Walk', 'idle'], ['walk'])).toBe('Walk');
    expect(findClipByCandidates(['Armature|RUN_cycle', 'idle_base'], ['run'])).toBe('Armature|RUN_cycle');
    expect(findClipByCandidates(['Idle', 'Walk'], ['scream'])).toBeNull();
  });

  it('maps Listener AI states to Gaunt animations with expected playback speed', () => {
    expect(resolveListenerAnimation(gauntClips, 'DORMANT')?.name).toBe('Idle');
    expect(resolveListenerAnimation(gauntClips, 'SEARCHING')?.name).toBe('Idle');
    expect(resolveListenerAnimation(gauntClips, 'ROAMING')?.name).toBe('Walk');
    expect(resolveListenerAnimation(gauntClips, 'INVESTIGATING')?.name).toBe('Walk');
    expect(resolveListenerAnimation(gauntClips, 'STALKING')?.name).toBe('Walk');
    expect(resolveListenerAnimation(gauntClips, 'CHASING')?.name).toBe('Run');
    expect(resolveListenerAnimation(gauntClips, 'RETREATING')?.name).toBe('Walk');
    expect(resolveListenerAnimation(gauntClips, 'RECOVERING')?.name).toBe('Walk');
    expect(resolveListenerAnimation(gauntClips, 'STALKING')!.timeScale).toBeLessThan(
      resolveListenerAnimation(gauntClips, 'CHASING')!.timeScale,
    );
  });

  it('normalizes model height and seats bounding box bottom flush at y = 0', () => {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5));
    // Deliberately offset upward from floor so min.y = 0.25
    body.position.y = 1.25;
    group.add(body);

    const result = normalizeGauntTransform(group, LISTENER_DEFAULT_HEIGHT);
    const box = new THREE.Box3().setFromObject(group);
    const size = new THREE.Vector3();
    box.getSize(size);

    expect(size.y).toBeCloseTo(LISTENER_DEFAULT_HEIGHT, 4);
    expect(box.min.y).toBeCloseTo(0, 4);
    expect(result.scale).toBeCloseTo(LISTENER_DEFAULT_HEIGHT / 2, 4);
  });

  it('falls back safely to placeholder in headless node environment', () => {
    const model = createListenerModel({ autoLoad: false });
    expect(model.isLoaded).toBe(false);
    expect(model.root.children.length).toBeGreaterThan(0);
    expect(() => model.setState('CHASING')).not.toThrow();
    expect(() => model.triggerAction('attack')).not.toThrow();
    expect(() => model.setDanger(0.8)).not.toThrow();
    expect(() => model.update(0.016)).not.toThrow();
  });
});
