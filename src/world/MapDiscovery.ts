import type { GameArea } from '../gameplay/SaveGame';
import { AREA_LAYOUTS, WORLD_LANDMARKS, type WorldPoint } from './AreaLayout';

const AREA_SAVE_PREFIX = 'map-area:';
const LOCATION_SAVE_PREFIX = 'map-location:';

export class MapDiscovery {
  private readonly areas = new Set<GameArea>(['radio-station']);
  private readonly locations = new Set<string>();

  get discoveredAreas(): ReadonlySet<GameArea> {
    return this.areas;
  }

  get discoveredLandmarks(): ReadonlySet<string> {
    return this.locations;
  }

  discoverNearby(area: GameArea, player: WorldPoint, radius = 9): boolean {
    let changed = !this.areas.has(area);
    this.areas.add(area);
    for (const landmark of WORLD_LANDMARKS) {
      if (landmark.area !== area || this.locations.has(landmark.id)) continue;
      if (Math.hypot(landmark.position.x - player.x, landmark.position.z - player.z) > radius) continue;
      this.locations.add(landmark.id);
      changed = true;
    }
    return changed;
  }

  toWorldState(): Readonly<Record<string, boolean>> {
    const state: Record<string, boolean> = {};
    for (const area of this.areas) state[`${AREA_SAVE_PREFIX}${area}`] = true;
    for (const location of this.locations) state[`${LOCATION_SAVE_PREFIX}${location}`] = true;
    return state;
  }

  restore(worldState: Readonly<Record<string, boolean | number | string>>, currentArea: GameArea): void {
    this.areas.clear();
    this.locations.clear();
    this.areas.add('radio-station');
    for (const area of AREA_LAYOUTS) {
      if (worldState[`${AREA_SAVE_PREFIX}${area.id}`] === true) this.areas.add(area.id);
    }
    for (const landmark of WORLD_LANDMARKS) {
      if (worldState[`${LOCATION_SAVE_PREFIX}${landmark.id}`] === true) this.locations.add(landmark.id);
    }
    this.areas.add(currentArea);
  }
}
