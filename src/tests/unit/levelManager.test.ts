import { describe, expect, it } from 'vitest';
import { LevelLifecycleError, LevelManager, type Level } from '../../world/LevelManager';
import { ResourceRegistry } from '../../world/ResourceRegistry';

class FakeLevel implements Level {
  readonly id: string;
  readonly calls: string[] = [];
  failOn: string | null = null;

  constructor(id = 'radio_station') {
    this.id = id;
  }

  async load(): Promise<void> {
    this.record('load');
  }

  async initialize(): Promise<void> {
    this.record('initialize');
  }

  async activate(): Promise<void> {
    this.record('activate');
  }

  async deactivate(): Promise<void> {
    this.record('deactivate');
  }

  async dispose(): Promise<void> {
    this.record('dispose');
  }

  private record(hook: string): void {
    this.calls.push(hook);
    if (this.failOn === hook) {
      throw new Error(`${hook} failed`);
    }
  }
}

describe('LevelManager', () => {
  it('starts idle with no current level', () => {
    const manager = new LevelManager();
    expect(manager.state).toBe('idle');
    expect(manager.currentLevel).toBeNull();
  });

  it('enforces load -> initialize -> activate -> deactivate -> dispose in order', async () => {
    const manager = new LevelManager();
    const level = new FakeLevel();

    expect(manager.state).toBe('idle');

    await manager.load(level);
    expect(manager.state).toBe('loaded');
    expect(manager.currentLevel).toBe(level);

    await manager.initialize();
    expect(manager.state).toBe('initialized');

    await manager.activate();
    expect(manager.state).toBe('active');

    await manager.deactivate();
    expect(manager.state).toBe('inactive');

    await manager.dispose();
    expect(manager.state).toBe('disposed');
    expect(manager.currentLevel).toBeNull();

    expect(level.calls).toEqual(['load', 'initialize', 'activate', 'deactivate', 'dispose']);
  });

  it('rejects out-of-order calls without invoking hooks or mutating state', async () => {
    const manager = new LevelManager();
    const level = new FakeLevel();

    await expect(manager.initialize()).rejects.toBeInstanceOf(LevelLifecycleError);
    await expect(manager.activate()).rejects.toBeInstanceOf(LevelLifecycleError);
    await expect(manager.deactivate()).rejects.toBeInstanceOf(LevelLifecycleError);
    await expect(manager.dispose()).rejects.toBeInstanceOf(LevelLifecycleError);
    expect(manager.state).toBe('idle');

    await manager.load(level);
    await expect(manager.activate()).rejects.toBeInstanceOf(LevelLifecycleError);
    await expect(manager.deactivate()).rejects.toBeInstanceOf(LevelLifecycleError);
    await expect(manager.dispose()).rejects.toBeInstanceOf(LevelLifecycleError);
    expect(manager.state).toBe('loaded');

    await manager.initialize();
    await expect(manager.deactivate()).rejects.toBeInstanceOf(LevelLifecycleError);
    await expect(manager.dispose()).rejects.toBeInstanceOf(LevelLifecycleError);
    expect(manager.state).toBe('initialized');

    await manager.activate();
    await expect(manager.dispose()).rejects.toBeInstanceOf(LevelLifecycleError);
    expect(manager.state).toBe('active');

    await expect(manager.load(new FakeLevel('other'))).rejects.toBeInstanceOf(LevelLifecycleError);
    expect(level.calls).toEqual(['load', 'initialize', 'activate']);
  });

  it('exposes operation, state and expected states on lifecycle errors', async () => {
    const manager = new LevelManager();

    const error = await manager.activate().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LevelLifecycleError);
    if (error instanceof LevelLifecycleError) {
      expect(error.operation).toBe('activate');
      expect(error.state).toBe('idle');
      expect(error.expected).toEqual(['initialized']);
      expect(error.message).toContain('activate');
      expect(error.message).toContain('idle');
    }
  });

  it('keeps the previous state and allows retry when a hook fails', async () => {
    const manager = new LevelManager();
    const level = new FakeLevel();
    level.failOn = 'initialize';

    await manager.load(level);
    await expect(manager.initialize()).rejects.toThrow('initialize failed');
    expect(manager.state).toBe('loaded');

    level.failOn = null;
    await manager.initialize();
    expect(manager.state).toBe('initialized');
    expect(level.calls).toEqual(['load', 'initialize', 'initialize']);
  });

  it('allows loading a new level after the previous one was disposed', async () => {
    const manager = new LevelManager();
    const first = new FakeLevel('radio_station');
    const second = new FakeLevel('nearest_house');

    await manager.load(first);
    await manager.initialize();
    await manager.activate();
    await manager.deactivate();
    await manager.dispose();
    expect(manager.currentLevel).toBeNull();

    await manager.load(second);
    expect(manager.state).toBe('loaded');
    expect(manager.currentLevel).toBe(second);
    expect(second.calls).toEqual(['load']);
  });

  it('accepts an optional shared resource registry', () => {
    const manager = new LevelManager();
    expect(manager.registry).toBeUndefined();

    const registry = new ResourceRegistry();
    const withRegistry = new LevelManager(registry);
    expect(withRegistry.registry).toBe(registry);
  });
});
