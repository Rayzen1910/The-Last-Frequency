import type { ResourceRegistry } from './ResourceRegistry';

export type LevelLifecycleState =
  | 'idle'
  | 'loaded'
  | 'initialized'
  | 'active'
  | 'inactive'
  | 'disposed';

/**
 * Contract every level must satisfy. The manager enforces the lifecycle order:
 * `load -> initialize -> activate -> deactivate -> dispose`.
 */
export interface Level {
  readonly id: string;
  load(): void | Promise<void>;
  initialize(): void | Promise<void>;
  activate(): void | Promise<void>;
  deactivate(): void | Promise<void>;
  dispose(): void | Promise<void>;
}

export class LevelLifecycleError extends Error {
  readonly operation: string;
  readonly state: LevelLifecycleState;
  readonly expected: readonly LevelLifecycleState[];

  constructor(
    operation: string,
    state: LevelLifecycleState,
    expected: readonly LevelLifecycleState[],
    message?: string,
  ) {
    super(
      message ??
        `Cannot ${operation} level from state "${state}" (expected: ${expected.join(', ')})`,
    );
    this.name = 'LevelLifecycleError';
    this.operation = operation;
    this.state = state;
    this.expected = [...expected];
  }
}

/**
 * Owns the active level lifecycle. Levels release their own shared resources
 * through the optional {@link ResourceRegistry}; the manager never force-disposes
 * shared assets because other levels may still reference them.
 */
export class LevelManager<TLevel extends Level = Level> {
  private lifecycleState: LevelLifecycleState = 'idle';
  private level: TLevel | null = null;
  private readonly resourceRegistry: ResourceRegistry | undefined;

  constructor(registry?: ResourceRegistry) {
    this.resourceRegistry = registry;
  }

  get state(): LevelLifecycleState {
    return this.lifecycleState;
  }

  get currentLevel(): TLevel | null {
    return this.level;
  }

  get registry(): ResourceRegistry | undefined {
    return this.resourceRegistry;
  }

  async load(level: TLevel): Promise<void> {
    this.assertState('load', ['idle', 'disposed']);
    await level.load();
    this.level = level;
    this.lifecycleState = 'loaded';
  }

  async initialize(): Promise<void> {
    this.assertState('initialize', ['loaded']);
    const level = this.requireLevel('initialize');
    await level.initialize();
    this.lifecycleState = 'initialized';
  }

  async activate(): Promise<void> {
    this.assertState('activate', ['initialized']);
    const level = this.requireLevel('activate');
    await level.activate();
    this.lifecycleState = 'active';
  }

  async deactivate(): Promise<void> {
    this.assertState('deactivate', ['active']);
    const level = this.requireLevel('deactivate');
    await level.deactivate();
    this.lifecycleState = 'inactive';
  }

  async dispose(): Promise<void> {
    this.assertState('dispose', ['inactive']);
    const level = this.requireLevel('dispose');
    await level.dispose();
    this.level = null;
    this.lifecycleState = 'disposed';
  }

  private assertState(operation: string, expected: readonly LevelLifecycleState[]): void {
    if (!expected.includes(this.lifecycleState)) {
      throw new LevelLifecycleError(operation, this.lifecycleState, expected);
    }
  }

  private requireLevel(operation: string): TLevel {
    if (this.level === null) {
      throw new LevelLifecycleError(operation, this.lifecycleState, [
        'loaded',
        'initialized',
        'active',
        'inactive',
      ]);
    }
    return this.level;
  }
}
