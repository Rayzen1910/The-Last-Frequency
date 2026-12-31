/**
 * Ref-counted registry for shared disposable resources (Three.js BufferGeometry,
 * Material, Texture, ...). The registry is engine-agnostic: any object with a
 * synchronous `dispose()` method satisfies {@link DisposableResource}.
 *
 * A resource is disposed exactly once, when its reference count reaches zero or
 * when {@link ResourceRegistry.disposeAll} is called. Resources shared between
 * levels therefore survive until the last owner releases them.
 */
export interface DisposableResource {
  dispose(): void;
}

export class ResourceRegistry<T extends DisposableResource = DisposableResource> {
  private readonly refCounts = new Map<T, number>();
  private readonly disposedResources = new WeakSet<T>();

  /** Register one ownership reference. Re-registering increments the count. */
  register(resource: T): T {
    if (this.disposedResources.has(resource)) {
      throw new Error('Cannot register a disposed resource');
    }

    const current = this.refCounts.get(resource) ?? 0;
    this.refCounts.set(resource, current + 1);
    return resource;
  }

  /** Register one reference for every resource. Fails atomically if any is disposed. */
  registerAll(resources: readonly T[]): readonly T[] {
    for (const resource of resources) {
      if (this.disposedResources.has(resource)) {
        throw new Error('Cannot register a disposed resource');
      }
    }

    for (const resource of resources) {
      this.register(resource);
    }
    return resources;
  }

  /**
   * Drop one ownership reference. When the last reference is released the
   * resource is marked disposed before `dispose()` runs and `true` is returned.
   * Returns `false` when the resource is untracked or still referenced.
   */
  release(resource: T): boolean {
    const current = this.refCounts.get(resource);
    if (current === undefined) {
      return false;
    }

    if (current > 1) {
      this.refCounts.set(resource, current - 1);
      return false;
    }

    this.refCounts.delete(resource);
    this.disposedResources.add(resource);
    resource.dispose();
    return true;
  }

  /** Release one reference for each resource; returns how many were disposed. */
  releaseAll(resources: readonly T[]): number {
    let disposed = 0;
    for (const resource of resources) {
      if (this.release(resource)) {
        disposed += 1;
      }
    }
    return disposed;
  }

  /** Current reference count; `0` when the resource is untracked. */
  refCount(resource: T): number {
    return this.refCounts.get(resource) ?? 0;
  }

  isRegistered(resource: T): boolean {
    return this.refCounts.has(resource);
  }

  isDisposed(resource: T): boolean {
    return this.disposedResources.has(resource);
  }

  /** Number of currently tracked resources (distinct objects). */
  get size(): number {
    return this.refCounts.size;
  }

  /**
   * Force-dispose every tracked resource exactly once, regardless of ref count.
   * Bookkeeping is cleared up front so it stays consistent even if a `dispose()`
   * throws; all remaining resources are still disposed and the first error is
   * rethrown afterwards.
   */
  disposeAll(): number {
    const resources = [...this.refCounts.keys()];
    this.refCounts.clear();

    let disposed = 0;
    let firstError: unknown;
    for (const resource of resources) {
      if (this.disposedResources.has(resource)) {
        continue;
      }
      this.disposedResources.add(resource);
      disposed += 1;
      try {
        resource.dispose();
      } catch (error) {
        if (firstError === undefined) {
          firstError = error;
        }
      }
    }

    if (firstError !== undefined) {
      throw firstError;
    }
    return disposed;
  }
}
