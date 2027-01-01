import type { Vec3 } from '../core/EventBus';

export interface NavigationBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface NavigationObstacle {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

interface Cell {
  readonly column: number;
  readonly row: number;
}

export class NavigationGrid {
  private readonly columns: number;
  private readonly rows: number;
  private readonly cells: readonly Vec3[];
  private readonly walkable: Uint8Array;

  constructor(
    private readonly bounds: NavigationBounds,
    readonly spacing: number,
    private readonly obstacles: readonly NavigationObstacle[],
  ) {
    if (!Number.isFinite(spacing) || spacing <= 0) {
      throw new RangeError('Navigation grid spacing must be positive.');
    }
    this.columns = Math.floor((bounds.maxX - bounds.minX) / spacing) + 1;
    this.rows = Math.floor((bounds.maxZ - bounds.minZ) / spacing) + 1;
    if (this.columns < 1 || this.rows < 1) {
      throw new RangeError('Navigation bounds must have positive dimensions.');
    }
    this.cells = Array.from({ length: this.columns * this.rows }, (_, index) => {
      const column = index % this.columns;
      const row = Math.floor(index / this.columns);
      return {
        x: bounds.minX + column * spacing,
        y: 0,
        z: bounds.minZ + row * spacing,
      };
    });
    this.walkable = new Uint8Array(this.cells.length);
    this.cells.forEach((point, index) => {
      this.walkable[index] = this.obstacles.some((obstacle) => this.contains(obstacle, point)) ? 0 : 1;
    });
  }

  findPath(start: Vec3, goal: Vec3): readonly Vec3[] {
    const startCell = this.nearestCell(start);
    const goalCell = this.nearestCell(goal);
    if (startCell === null || goalCell === null) return [];

    const startIndex = this.index(startCell);
    const goalIndex = this.index(goalCell);
    const previous = new Int32Array(this.cells.length);
    previous.fill(-2);
    previous[startIndex] = -1;
    const queue = new Int32Array(this.cells.length);
    let head = 0;
    let tail = 0;
    queue[tail++] = startIndex;

    while (head < tail && previous[goalIndex] === -2) {
      const currentIndex = queue[head++];
      const current = this.cellAt(currentIndex);
      for (const [columnOffset, rowOffset] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const next: Cell = {
          column: current.column + columnOffset,
          row: current.row + rowOffset,
        };
        if (next.column < 0 || next.column >= this.columns || next.row < 0 || next.row >= this.rows) continue;
        const nextIndex = this.index(next);
        if (previous[nextIndex] !== -2 || this.walkable[nextIndex] === 0) continue;
        if (!this.segmentIsClear(this.cells[currentIndex], this.cells[nextIndex])) continue;
        previous[nextIndex] = currentIndex;
        queue[tail++] = nextIndex;
      }
    }
    if (previous[goalIndex] === -2) return [];

    const reversedIndices: number[] = [];
    for (let index = goalIndex; index !== -1; index = previous[index]) reversedIndices.push(index);
    reversedIndices.reverse();
    const route = reversedIndices.map((index) => this.cells[index]);
    const waypoints = this.smoothRoute(route);
    const last = waypoints[waypoints.length - 1] ?? start;
    if (this.segmentIsClear(last, goal) && Math.hypot(last.x - goal.x, last.z - goal.z) > 0.05) {
      waypoints.push({ x: goal.x, y: 0, z: goal.z });
    }
    return waypoints;
  }

  private nearestCell(point: Vec3): Cell | null {
    let nearest: Cell | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    const centerColumn = Math.round((point.x - this.bounds.minX) / this.spacing);
    const centerRow = Math.round((point.z - this.bounds.minZ) / this.spacing);
    const maxRadius = Math.max(this.columns, this.rows);
    for (let radius = 0; radius <= maxRadius; radius += 1) {
      for (let rowOffset = -radius; rowOffset <= radius; rowOffset += 1) {
        for (let columnOffset = -radius; columnOffset <= radius; columnOffset += 1) {
          if (Math.max(Math.abs(rowOffset), Math.abs(columnOffset)) !== radius) continue;
          const cell: Cell = { column: centerColumn + columnOffset, row: centerRow + rowOffset };
          if (cell.column < 0 || cell.column >= this.columns || cell.row < 0 || cell.row >= this.rows) continue;
          const index = this.index(cell);
          const candidate = this.cells[index];
          if (this.walkable[index] === 0 || !this.segmentIsClear(point, candidate)) continue;
          const distanceSquared = (candidate.x - point.x) ** 2 + (candidate.z - point.z) ** 2;
          if (distanceSquared < nearestDistance) {
            nearest = cell;
            nearestDistance = distanceSquared;
          }
        }
      }
      const lowerBoundForNextRing = Math.max(0, radius + 0.25) * this.spacing;
      if (nearest && nearestDistance <= lowerBoundForNextRing ** 2) break;
    }
    return nearest;
  }

  private smoothRoute(route: readonly Vec3[]): Vec3[] {
    if (route.length < 3) return [...route];
    const result: Vec3[] = [route[0]];
    let current = 0;
    while (current < route.length - 1) {
      let next = route.length - 1;
      while (next > current + 1 && !this.segmentIsClear(route[current], route[next])) next -= 1;
      result.push(route[next]);
      current = next;
    }
    return result;
  }

  private segmentIsClear(start: Vec3, end: Vec3): boolean {
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    const steps = Math.max(1, Math.ceil(length / (this.spacing / 4)));
    for (let step = 0; step <= steps; step += 1) {
      const fraction = step / steps;
      const point = {
        x: start.x + (end.x - start.x) * fraction,
        y: 0,
        z: start.z + (end.z - start.z) * fraction,
      };
      if (point.x < this.bounds.minX || point.x > this.bounds.maxX ||
        point.z < this.bounds.minZ || point.z > this.bounds.maxZ) return false;
      if (this.obstacles.some((obstacle) => this.contains(obstacle, point))) return false;
    }
    return true;
  }

  private contains(obstacle: NavigationObstacle, point: Vec3): boolean {
    return point.x >= obstacle.minX && point.x <= obstacle.maxX &&
      point.z >= obstacle.minZ && point.z <= obstacle.maxZ;
  }

  private index(cell: Cell): number {
    return cell.row * this.columns + cell.column;
  }

  private cellAt(index: number): Cell {
    return { column: index % this.columns, row: Math.floor(index / this.columns) };
  }

}
