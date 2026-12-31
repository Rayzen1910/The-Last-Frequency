import { describe, expect, it } from 'vitest';
import { ResourceRegistry, type DisposableResource } from '../../world/ResourceRegistry';

class FakeResource implements DisposableResource {
  calls = 0;
  shouldThrow = false;

  dispose(): void {
    this.calls += 1;
    if (this.shouldThrow) {
      throw new Error('boom');
    }
  }
}

describe('ResourceRegistry', () => {
  it('registers a resource with ref count 1 and increments on re-register', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const texture = new FakeResource();

    expect(registry.refCount(texture)).toBe(0);
    expect(registry.isRegistered(texture)).toBe(false);

    expect(registry.register(texture)).toBe(texture);
    expect(registry.refCount(texture)).toBe(1);
    expect(registry.size).toBe(1);

    registry.register(texture);
    expect(registry.refCount(texture)).toBe(2);
    expect(registry.size).toBe(1);
    expect(registry.isRegistered(texture)).toBe(true);
    expect(texture.calls).toBe(0);
  });

  it('disposes a shared resource only when the last reference is released', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const material = new FakeResource();
    registry.register(material);
    registry.register(material);

    expect(registry.release(material)).toBe(false);
    expect(material.calls).toBe(0);
    expect(registry.refCount(material)).toBe(1);

    expect(registry.release(material)).toBe(true);
    expect(material.calls).toBe(1);
    expect(registry.refCount(material)).toBe(0);
    expect(registry.isRegistered(material)).toBe(false);
    expect(registry.isDisposed(material)).toBe(true);
    expect(registry.size).toBe(0);
  });

  it('ignores release of untracked resources', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const orphan = new FakeResource();

    expect(registry.release(orphan)).toBe(false);
    expect(orphan.calls).toBe(0);
    expect(registry.size).toBe(0);
  });

  it('refuses to re-register a resource that was disposed by the registry', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const geometry = new FakeResource();
    registry.register(geometry);
    registry.release(geometry);

    expect(() => registry.register(geometry)).toThrow(/disposed resource/);
    expect(() => registry.registerAll([geometry])).toThrow(/disposed resource/);
    expect(registry.size).toBe(0);
  });

  it('registerAll and releaseAll aggregate multiple resources', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const first = new FakeResource();
    const second = new FakeResource();

    const registered = registry.registerAll([first, second]);
    expect(registered).toEqual([first, second]);
    expect(registry.size).toBe(2);

    const untracked = new FakeResource();
    expect(registry.releaseAll([first, second, untracked])).toBe(2);
    expect(first.calls).toBe(1);
    expect(second.calls).toBe(1);
    expect(untracked.calls).toBe(0);
    expect(registry.size).toBe(0);
  });

  it('disposeAll disposes every tracked resource once regardless of ref count', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const shared = new FakeResource();
    const other = new FakeResource();
    registry.register(shared);
    registry.register(shared);
    registry.register(other);

    expect(registry.disposeAll()).toBe(2);
    expect(shared.calls).toBe(1);
    expect(other.calls).toBe(1);
    expect(registry.size).toBe(0);
    expect(registry.isDisposed(shared)).toBe(true);
    expect(registry.isDisposed(other)).toBe(true);

    expect(registry.disposeAll()).toBe(0);
    expect(shared.calls).toBe(1);
  });

  it('keeps bookkeeping consistent when dispose throws', () => {
    const registry = new ResourceRegistry<FakeResource>();
    const broken = new FakeResource();
    broken.shouldThrow = true;
    registry.register(broken);

    expect(() => registry.release(broken)).toThrow('boom');
    expect(registry.isRegistered(broken)).toBe(false);
    expect(registry.isDisposed(broken)).toBe(true);
    expect(registry.size).toBe(0);
  });
});
