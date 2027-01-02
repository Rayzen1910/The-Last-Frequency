import {
  MAP_ASPECT,
  MAP_SIZE,
  clampMapViewBox,
  createWorldMapModel,
  panMapViewBox,
  projectWorldPoint,
  zoomMapViewBox,
  type MapViewBox,
  type PlacedLabel,
  type ProjectedBuilding,
  type ProjectedFeature,
  type ProjectedFootprint,
  type ProjectedRoad,
  type ProjectedRegion,
  type WorldMapModel,
  type WorldMapState,
} from './MapGeometry';
import { AREA_LAYOUTS, type WorldPoint } from '../world/AreaLayout';
import type { GameArea } from '../gameplay/SaveGame';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const ZOOM_TIER_FAR_MAX = 480;
export const ZOOM_TIER_NEAR_MAX = 240;

export type MapZoomTier = 'far' | 'mid' | 'near';

export interface WorldMapLabels {
  readonly areaName: (area: GameArea) => string;
  readonly landmarkName: (id: string, defaultName: string) => string;
  readonly structureName?: (id: string, fallback: string) => string;
  readonly explored: string;
  readonly undiscovered: string;
  readonly player: string;
  readonly objective: string;
  readonly optional: string;
  readonly safeRoom: string;
  readonly locked: string;
  readonly landmark: string;
  readonly road: string;
  readonly trail: string;
  readonly building: string;
  readonly dragHint: string;
  readonly zoomHint: string;
  readonly noDiscoveries: string;
  readonly locationDetails: string;
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string>>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

function pointsAttr(points: readonly WorldPoint[]): string {
  return points.map((point) => `${point.x.toFixed(2)},${point.z.toFixed(2)}`).join(' ');
}

const PROJECTED_WIDTH = MAP_SIZE.width / 154;

const TERRAIN_FILL: Record<GameArea, string> = {
  'radio-station': '#3f3a24',
  village: '#3c2f24',
  forest: '#173024',
  facility: '#2f2c36',
};

const TERRAIN_STROKE: Record<GameArea, string> = {
  'radio-station': '#b39a54',
  village: '#9a7b58',
  forest: '#5d8468',
  facility: '#a24e54',
};

const ROAD_STYLE: Record<
  ProjectedRoad['kind'],
  { readonly stroke: string; readonly casing: string; readonly dash: string; readonly opacity: number }
> = {
  access: { stroke: '#c4ab78', casing: '#241f16', dash: 'none', opacity: 0.95 },
  road: { stroke: '#b39c6d', casing: '#211c14', dash: 'none', opacity: 0.95 },
  lane: { stroke: '#a58d62', casing: '#1f1a13', dash: 'none', opacity: 0.9 },
  alley: { stroke: '#8f7f60', casing: '#1c1812', dash: 'none', opacity: 0.8 },
  trail: { stroke: '#77916d', casing: '#122017', dash: '5 4', opacity: 0.9 },
  footpath: { stroke: '#6d8564', casing: '#101c14', dash: '3 4', opacity: 0.85 },
  restricted: { stroke: '#8b2a2a', casing: '#210b0b', dash: '7 4', opacity: 0.95 },
  service: { stroke: '#7f8272', casing: '#181a18', dash: 'none', opacity: 0.8 },
  corridor: { stroke: '#a2605a', casing: '#1b1112', dash: 'none', opacity: 0.9 },
};

type LabelGroup = {
  readonly element: SVGGElement;
  readonly x: number;
  readonly y: number;
};

export class WorldMapView {
  private readonly svg: SVGSVGElement;
  private readonly locations: HTMLUListElement;
  private readonly regions: HTMLUListElement;
  private readonly details: HTMLElement;
  private readonly instructions: HTMLElement;
  private readonly defs: SVGDefsElement;
  private readonly dynamicDefs: SVGGElement;
  private readonly transform: SVGGElement;
  private readonly labelsLayer: SVGGElement;
  private readonly playerGroup: SVGGElement;
  private readonly playerMarker: SVGCircleElement;
  private readonly playerArrow: SVGGElement;
  private readonly objectiveGroup: SVGGElement;
  private readonly objectiveMarker: SVGCircleElement;
  private readonly objectiveDiamond: SVGGElement;
  private readonly labelGroups: LabelGroup[] = [];
  private viewBox: MapViewBox = { x: 0, y: 0, width: MAP_SIZE.width, height: MAP_SIZE.height };
  private pointer: { id: number; x: number; y: number } | null = null;
  private labels: WorldMapLabels | null = null;

  constructor(
    private readonly dialog: HTMLDialogElement,
    svg: SVGSVGElement,
    locations: HTMLUListElement,
    regions: HTMLUListElement,
    details: HTMLElement,
    instructions: HTMLElement,
  ) {
    this.svg = svg;
    this.locations = locations;
    this.regions = regions;
    this.details = details;
    this.instructions = instructions;

    this.defs = svgElement('defs', {});
    this.dynamicDefs = svgElement('g', { 'data-map-dynamic-defs': '' });
    this.defs.append(this.dynamicDefs);
    this.buildPatterns();

    this.transform = svgElement('g', { 'data-map-transform': '' });
    this.labelsLayer = svgElement('g', { 'data-map-labels-layer': '' });

    this.playerGroup = svgElement('g', { 'data-player-marker-group': '' });
    this.playerMarker = svgElement('circle', {
      r: '5',
      fill: '#d2ac58',
      stroke: '#0b0d0c',
      'stroke-width': '2',
      'data-player-marker': '',
    });
    this.playerArrow = svgElement('g', { 'data-player-arrow': '' });
    const arrowPath = svgElement('path', {
      d: 'M 0 -9.5 L 4.6 4.2 L 0 1.6 L -4.6 4.2 Z',
      fill: '#f2d795',
      stroke: '#0b0d0c',
      'stroke-width': '1.4',
      'stroke-linejoin': 'round',
    });
    this.playerArrow.append(arrowPath);
    this.playerGroup.append(this.playerMarker, this.playerArrow);

    this.objectiveGroup = svgElement('g', { 'data-objective-marker-group': '' });
    this.objectiveMarker = svgElement('circle', {
      r: '8',
      fill: 'none',
      stroke: '#b23a32',
      'stroke-width': '2.4',
      'stroke-dasharray': '3 2.4',
      'data-objective-marker': '',
      visibility: 'hidden',
    });
    const objectiveDiamond = svgElement('polygon', {
      points: '0,-4 4,0 0,4 -4,0',
      fill: '#b23a32',
      opacity: '0.85',
      'data-objective-ring': '',
    });
    // Keep the diamond as a child of the objective group, never inside the circle.
    this.objectiveDiamond = svgElement('g', { 'data-objective-diamond': '' });
    this.objectiveDiamond.append(objectiveDiamond);
    this.objectiveGroup.append(this.objectiveMarker, this.objectiveDiamond);

    this.svg.append(
      this.defs,
      this.transform,
      this.playerGroup,
      this.objectiveGroup,
      this.labelsLayer,
    );
    this.svg.setAttribute('viewBox', `0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`);
    this.attachPanAndZoom();
    this.applyViewBox();
  }

  private buildPatterns(): void {
    const grain = svgElement('pattern', {
      id: 'map-grain',
      width: '7',
      height: '7',
      patternUnits: 'userSpaceOnUse',
    });
    grain.append(
      svgElement('circle', { cx: '1', cy: '2', r: '0.35', fill: '#d8d0b6', opacity: '0.14' }),
      svgElement('circle', { cx: '4.5', cy: '5', r: '0.3', fill: '#000000', opacity: '0.2' }),
      svgElement('circle', { cx: '6', cy: '1.5', r: '0.25', fill: '#d8d0b6', opacity: '0.1' }),
    );
    const contour = svgElement('pattern', {
      id: 'map-contour',
      width: '8',
      height: '8',
      patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(32)',
    });
    contour.append(
      svgElement('path', {
        d: 'M 0 2 Q 2 0.6 4 2 T 8 2',
        fill: 'none',
        stroke: '#c8b78a',
        'stroke-width': '0.55',
        opacity: '0.3',
      }),
      svgElement('path', {
        d: 'M 0 6 Q 2 4.6 4 6 T 8 6',
        fill: 'none',
        stroke: '#c8b78a',
        'stroke-width': '0.45',
        opacity: '0.22',
      }),
    );
    const water = svgElement('pattern', {
      id: 'map-water-hatch',
      width: '6',
      height: '6',
      patternUnits: 'userSpaceOnUse',
    });
    water.append(
      svgElement('path', {
        d: 'M 0 1.5 Q 1.5 0.4 3 1.5 T 6 1.5',
        fill: 'none',
        stroke: '#9ec3c8',
        'stroke-width': '0.5',
        opacity: '0.42',
      }),
      svgElement('path', {
        d: 'M 0 4.5 Q 1.5 3.4 3 4.5 T 6 4.5',
        fill: 'none',
        stroke: '#9ec3c8',
        'stroke-width': '0.45',
        opacity: '0.32',
      }),
    );
    this.defs.append(grain, contour, water);
  }

  show(state: WorldMapState, labels: WorldMapLabels): void {
    this.labels = labels;
    this.render(state);
    this.dialog.showModal();
    this.svg.focus();
  }

  refresh(state: WorldMapState, labels: WorldMapLabels): void {
    this.labels = labels;
    if (this.dialog.open) this.render(state);
  }

  hide(): void {
    if (this.dialog.open) this.dialog.close();
  }

  updatePlayer(position: WorldPoint, objective: WorldPoint | null, yaw?: number): void {
    const player = projectWorldPoint(position);
    this.playerMarker.setAttribute('cx', String(player.x));
    this.playerMarker.setAttribute('cy', String(player.z));
    const degrees = ((yaw ?? 0) * 180) / Math.PI;
    this.playerArrow.setAttribute(
      'transform',
      `translate(${player.x} ${player.z}) rotate(${degrees})`,
    );
    if (objective) {
      const target = projectWorldPoint(objective);
      this.objectiveMarker.setAttribute('cx', String(target.x));
      this.objectiveMarker.setAttribute('cy', String(target.z));
      this.objectiveMarker.setAttribute('visibility', 'visible');
      this.objectiveDiamond.setAttribute('transform', `translate(${target.x} ${target.z})`);
      this.objectiveDiamond.setAttribute('visibility', 'visible');
    } else {
      this.objectiveMarker.setAttribute('visibility', 'hidden');
      this.objectiveDiamond.setAttribute('visibility', 'hidden');
    }
  }

  private render(state: WorldMapState): void {
    const labels = this.labels;
    if (!labels) throw new Error('World map labels must be set before rendering.');
    const model = createWorldMapModel(state);
    this.transform.replaceChildren();
    this.labelsLayer.replaceChildren();
    this.dynamicDefs.replaceChildren();
    this.labelGroups.length = 0;
    this.locations.replaceChildren();
    this.regions.replaceChildren();
    this.details.textContent = labels.locationDetails;

    // (1) Background wash + fine grain.
    this.transform.append(
      svgElement('rect', {
        x: '0',
        y: '0',
        width: String(MAP_SIZE.width),
        height: String(MAP_SIZE.height),
        fill: '#0b0f0d',
      }),
      svgElement('rect', {
        x: '0',
        y: '0',
        width: String(MAP_SIZE.width),
        height: String(MAP_SIZE.height),
        fill: 'url(#map-grain)',
        opacity: '0.8',
      }),
    );

    // (2) Terrain silhouettes.
    const terrainLayer = svgElement('g', { 'data-map-layer': 'terrain' });
    for (const region of model.regions) {
      terrainLayer.append(this.renderTerrain(region));
      const area = AREA_LAYOUTS.find((entry) => entry.id === region.id);
      if (!area) throw new Error(`Missing map label data for ${region.id}`);
      const center = projectWorldPoint({ x: area.centerX, z: area.centerZ });
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${labels.areaName(region.id)} — ${region.discovered ? labels.explored : labels.undiscovered}`;
      button.addEventListener('click', () => this.centerOn(center));
      item.append(button);
      this.regions.append(item);
    }
    this.transform.append(terrainLayer);

    // (3) Land features.
    const featureLayer = svgElement('g', { 'data-map-layer': 'features' });
    model.features.forEach((feature, index) => {
      featureLayer.append(this.renderFeature(feature, index));
    });
    this.transform.append(featureLayer);

    // (4) Roads + junction nodes.
    const roadLayer = svgElement('g', { 'data-map-layer': 'roads' });
    for (const road of model.roads) roadLayer.append(this.renderRoad(road, labels));
    for (const junction of model.junctions) {
      if (!junction.discovered) continue;
      roadLayer.append(this.renderJunction(junction.point, junction.kind, junction.id));
    }
    this.transform.append(roadLayer);

    // (5) Structures (footprint shells/rooms first, then opaque buildings).
    const structureLayer = svgElement('g', { 'data-map-layer': 'structures' });
    for (const footprint of model.footprints) structureLayer.append(this.renderFootprint(footprint, labels));
    for (const building of model.buildings) structureLayer.append(this.renderBuilding(building, labels));
    this.transform.append(structureLayer);

    // (6) Markers: landmarks (discovered solid, undiscovered hollow) + location list.
    const markerLayer = svgElement('g', { 'data-map-layer': 'markers' });
    const discovered = model.landmarks.filter((landmark) => landmark.discovered);
    for (const landmark of model.landmarks) {
      markerLayer.append(this.renderLandmarkMarker(landmark, labels));
    }
    this.transform.append(markerLayer);

    for (const landmark of discovered) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      const kindLabel = landmark.kind === 'safe' ? labels.safeRoom
        : landmark.kind === 'locked' || landmark.kind === 'restricted' ? labels.locked
          : landmark.kind === 'optional' ? labels.optional
            : landmark.kind === 'building' ? labels.building : labels.landmark;
      button.textContent = `${labels.landmarkName(landmark.id, landmark.title)} — ${kindLabel}`;
      button.addEventListener('click', () => {
        this.centerOn(landmark.point);
        this.details.textContent = `${labels.landmarkName(landmark.id, landmark.title)}: ${landmark.description}`;
      });
      item.append(button);
      this.locations.append(item);
    }
    if (discovered.length === 0) {
      const item = document.createElement('li');
      item.textContent = labels.noDiscoveries;
      this.locations.append(item);
    }

    // (7) Labels: region labels (always present) + placed model labels.
    this.renderLabels(model, labels);

    this.instructions.textContent = `${labels.dragHint} · ${labels.zoomHint}`;
    this.playerMarker.setAttribute('aria-label', labels.player);
    this.objectiveMarker.setAttribute('aria-label', labels.objective);
    this.updatePlayer(state.player, state.objective, state.playerYaw);
    this.applyViewBox();
  }

  private renderTerrain(region: ProjectedRegion): SVGGElement {
    const group = svgElement('g', {});
    const polygon = svgElement('polygon', {
      points: pointsAttr(region.terrain),
      fill: TERRAIN_FILL[region.id],
      'fill-opacity': region.discovered ? '0.78' : '0.34',
      stroke: TERRAIN_STROKE[region.id],
      'stroke-width': region.discovered ? '1.8' : '1.2',
      'stroke-opacity': region.discovered ? '0.9' : '0.55',
      'stroke-dasharray': region.discovered ? 'none' : '6 5',
      'stroke-linejoin': 'round',
      'data-map-region': region.id,
    });
    const title = svgElement('title', {});
    title.textContent = region.title;
    polygon.append(title);
    group.append(polygon);
    return group;
  }

  private renderFeature(feature: ProjectedFeature, index: number): SVGGElement {
    const group = svgElement('g', {
      'data-map-feature': feature.id,
      'data-feature-kind': feature.kind,
      opacity: feature.discovered ? '1' : '0.42',
    });
    if (feature.kind === 'water') {
      group.append(
        svgElement('polygon', {
          points: pointsAttr(feature.points),
          fill: '#213b42',
          'fill-opacity': '0.72',
          stroke: '#6f9aa2',
          'stroke-width': '1',
          'stroke-opacity': '0.7',
        }),
        svgElement('polygon', {
          points: pointsAttr(feature.points),
          fill: 'url(#map-water-hatch)',
          stroke: 'none',
        }),
      );
    } else if (feature.kind === 'field') {
      group.append(
        svgElement('polygon', {
          points: pointsAttr(feature.points),
          fill: '#4a4026',
          'fill-opacity': '0.34',
          stroke: '#8d7a4e',
          'stroke-width': '0.7',
          'stroke-dasharray': '2 3',
          'stroke-opacity': '0.55',
        }),
      );
    } else if (feature.kind === 'ridge') {
      group.append(
        svgElement('polygon', {
          points: pointsAttr(feature.points),
          fill: '#2a2b22',
          'fill-opacity': '0.45',
          stroke: '#8f8265',
          'stroke-width': '0.9',
          'stroke-opacity': '0.65',
        }),
        svgElement('polygon', {
          points: pointsAttr(feature.points),
          fill: 'url(#map-contour)',
          stroke: 'none',
        }),
      );
    } else {
      // Forest canopy: clipped cluster of small overlapping dark-green blobs.
      const clipId = `map-canopy-clip-${index}`;
      const clip = svgElement('clipPath', { id: clipId });
      clip.append(svgElement('polygon', { points: pointsAttr(feature.points) }));
      this.dynamicDefs.append(clip);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of feature.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minY) minY = p.z;
        if (p.z > maxY) maxY = p.z;
      }
      const w = maxX - minX;
      const h = maxY - minY;
      group.append(
        svgElement('polygon', {
          points: pointsAttr(feature.points),
          fill: '#10251a',
          'fill-opacity': '0.6',
          stroke: '#365c44',
          'stroke-width': '0.6',
          'stroke-opacity': '0.45',
        }),
      );
      const blobs = svgElement('g', { 'clip-path': `url(#${clipId})` });
      const offsets: readonly (readonly [number, number, number])[] = [
        [0.28, 0.32, 0.36],
        [0.68, 0.28, 0.32],
        [0.36, 0.68, 0.38],
        [0.72, 0.72, 0.3],
        [0.5, 0.5, 0.42],
        [0.18, 0.58, 0.24],
        [0.82, 0.52, 0.22],
      ];
      for (const [ox, oy, radius] of offsets) {
        blobs.append(
          svgElement('ellipse', {
            cx: (minX + w * ox).toFixed(2),
            cy: (minY + h * oy).toFixed(2),
            rx: (w * radius).toFixed(2),
            ry: (h * radius).toFixed(2),
            fill: '#173a29',
            'fill-opacity': '0.62',
          }),
        );
      }
      group.append(blobs);
    }
    return group;
  }

  private renderRoad(road: ProjectedRoad, labels: WorldMapLabels): SVGGElement {
    const style = ROAD_STYLE[road.kind];
    const group = svgElement('g', {
      'data-map-road': road.id,
      'data-road-kind': road.kind,
      opacity: String(road.discovered ? style.opacity : 0.28),
    });
    const points = pointsAttr(road.points);
    const width = Math.max(1.4, road.width * PROJECTED_WIDTH);
    const casingWidth = width + (road.kind === 'corridor' ? 1.6 : 2.2);
    const dash = road.discovered ? style.dash : '3 5';
    const casing = svgElement('polyline', {
      points,
      fill: 'none',
      stroke: style.casing,
      'stroke-width': String(casingWidth),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    const inner = svgElement('polyline', {
      points,
      fill: 'none',
      stroke: style.stroke,
      'stroke-width': String(road.kind === 'corridor' ? width * 0.42 : width),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-dasharray': dash,
    });
    group.append(casing, inner);
    if (road.kind === 'corridor') {
      group.append(
        svgElement('polyline', {
          points,
          fill: 'none',
          stroke: style.stroke,
          'stroke-width': String(width),
          'stroke-linecap': 'butt',
          'stroke-linejoin': 'round',
          'stroke-dasharray': `${width * 0.9} ${width * 1.1}`,
          opacity: '0.55',
        }),
      );
    }
    if (road.kind === 'restricted') {
      const mid = road.points[Math.floor(road.points.length / 2)];
      const next = road.points[Math.min(road.points.length - 1, Math.floor(road.points.length / 2) + 1)];
      if (mid && next) {
        const dx = next.x - mid.x;
        const dz = next.z - mid.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const ny = dx / len;
        group.append(
          svgElement('line', {
            x1: String(mid.x - nx * 4),
            y1: String(mid.z - ny * 4),
            x2: String(mid.x + nx * 4),
            y2: String(mid.z + ny * 4),
            stroke: '#b3453c',
            'stroke-width': '2',
          }),
        );
      }
    }
    const title = svgElement('title', {});
    title.textContent = road.kind === 'trail' || road.kind === 'footpath' ? labels.trail : labels.road;
    group.append(title);
    return group;
  }

  private renderJunction(point: WorldPoint, kind: 'fork' | 'cross' | 'gate', id: string): SVGGElement {
    const group = svgElement('g', { 'data-map-junction': id, 'data-junction-kind': kind });
    if (kind === 'gate') {
      group.append(
        svgElement('line', {
          x1: String(point.x - 3),
          y1: String(point.z),
          x2: String(point.x + 3),
          y2: String(point.z),
          stroke: '#c4ab78',
          'stroke-width': '1.8',
        }),
        svgElement('line', {
          x1: String(point.x),
          y1: String(point.z - 3),
          x2: String(point.x),
          y2: String(point.z + 3),
          stroke: '#c4ab78',
          'stroke-width': '1.8',
        }),
      );
    } else if (kind === 'cross') {
      group.append(
        svgElement('circle', {
          cx: String(point.x),
          cy: String(point.z),
          r: '2.2',
          fill: '#0b0d0c',
          stroke: '#c4ab78',
          'stroke-width': '1.1',
        }),
      );
    } else {
      group.append(
        svgElement('path', {
          d: `M ${point.x - 3} ${point.z} L ${point.x} ${point.z - 2.6} L ${point.x + 3} ${point.z} M ${point.x} ${point.z - 2.6} L ${point.x} ${point.z + 2.6}`,
          fill: 'none',
          stroke: '#b6a177',
          'stroke-width': '1.1',
        }),
      );
    }
    return group;
  }

  private renderDoorMark(door: { readonly x: number; readonly z: number; readonly angle?: number }): SVGLineElement {
    const angle = door.angle ?? 0;
    const fx = Math.cos(angle);
    const fy = Math.sin(angle);
    const px = -fy;
    const py = fx;
    return svgElement('line', {
      x1: String(door.x - px * 2.4),
      y1: String(door.z - py * 2.4),
      x2: String(door.x + px * 2.4),
      y2: String(door.z + py * 2.4),
      stroke: '#e6d9a8',
      'stroke-width': '1.3',
      'stroke-linecap': 'round',
    });
  }

  private renderFootprint(footprint: ProjectedFootprint, labels: WorldMapLabels): SVGGElement {
    const group = svgElement('g', {
      'data-map-footprint': footprint.id,
      'data-structure-kind': footprint.kind,
      opacity: footprint.discovered ? '1' : '0.34',
    });
    const fill = footprint.kind === 'restricted-room' ? '#4d1c20'
      : footprint.kind === 'room' ? '#5d5747'
        : footprint.kind === 'corridor' ? '#3e3a33'
          : footprint.kind === 'gate' ? '#7a4336'
            : footprint.kind === 'clearing' ? '#1e3a2a'
              : '#2f2c26';
    const stroke = footprint.kind === 'restricted-room' ? '#a94f4c'
      : footprint.kind === 'gate' ? '#c98a68'
        : footprint.kind === 'clearing' ? '#7f9a7d'
          : footprint.kind === 'fence' ? '#8a7758'
            : '#a39a80';
    const dashed = footprint.kind === 'restricted-room' || footprint.kind === 'clearing'
      || footprint.kind === 'corridor' || !footprint.discovered;
    const shape = svgElement('polygon', {
      points: pointsAttr(footprint.points),
      fill,
      'fill-opacity': footprint.kind === 'corridor' || footprint.kind === 'fence' ? '0.16' : '0.55',
      stroke,
      'stroke-width': footprint.kind === 'corridor' || footprint.kind === 'fence' ? '0.9' : '1.1',
      'stroke-dasharray': dashed ? '3 2.5' : 'none',
      'stroke-linejoin': 'round',
    });
    const title = svgElement('title', {});
    title.textContent = footprint.discovered
      ? `${labels.landmark}: ${this.structureTitle(labels, footprint.id, footprint.title)}`
      : labels.undiscovered;
    shape.append(title);
    group.append(shape);
    if (footprint.door) group.append(this.renderDoorMark(footprint.door));
    return group;
  }

  private renderBuilding(building: ProjectedBuilding, labels: WorldMapLabels): SVGGElement {
    const group = svgElement('g', {
      'data-map-building': building.id,
      'data-structure-kind': building.kind,
      opacity: building.discovered ? '1' : '0.32',
    });
    const fill = building.kind === 'tent' ? '#4d5a3d'
      : building.kind === 'tower' ? '#4a4030'
        : building.kind === 'clearing' ? '#1e3a2a'
          : building.kind === 'landmark' ? '#5b4a2c'
            : '#6d5a43';
    const stroke = building.kind === 'tent' ? '#9fae7e'
      : building.kind === 'tower' ? '#d2ac58'
        : building.kind === 'clearing' ? '#83a080'
          : building.kind === 'landmark' ? '#e0be6c'
            : '#c0a476';
    const shape = svgElement('polygon', {
      points: pointsAttr(building.points),
      fill,
      'fill-opacity': building.discovered ? '0.72' : '0.24',
      stroke,
      'stroke-width': building.kind === 'building' || building.kind === 'tower' ? '1.2' : '1',
      'stroke-dasharray': !building.discovered ? '4 3' : building.kind === 'clearing' ? '3 3' : 'none',
      'stroke-linejoin': 'round',
    });
    const title = svgElement('title', {});
    title.textContent = building.discovered
      ? `${labels.building}: ${this.structureTitle(labels, building.id, building.title)}`
      : labels.undiscovered;
    shape.append(title);
    group.append(shape);
    if (building.door) group.append(this.renderDoorMark(building.door));
    if (building.kind === 'tower') {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of building.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minY) minY = p.z;
        if (p.z > maxY) maxY = p.z;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      group.append(
        svgElement('circle', {
          cx: String(cx),
          cy: String(cy),
          r: '2.4',
          fill: '#0b0d0c',
          stroke,
          'stroke-width': '1',
        }),
        svgElement('path', {
          d: `M ${cx} ${cy - 3.4} L ${cx} ${cy + 3.4} M ${cx - 3.4} ${cy} L ${cx + 3.4} ${cy}`,
          stroke,
          'stroke-width': '0.9',
        }),
      );
    }
    return group;
  }

  private renderLandmarkMarker(
    landmark: WorldMapModel['landmarks'][number],
    labels: WorldMapLabels,
  ): SVGGElement {
    const point = landmark.point;
    const group = svgElement('g', {});
    if (!landmark.discovered) {
      group.append(
        svgElement('circle', {
          cx: String(point.x),
          cy: String(point.z),
          r: '2.2',
          fill: 'none',
          stroke: '#6e7868',
          'stroke-width': '0.8',
          opacity: '0.35',
        }),
      );
      return group;
    }
    const markerColor = landmark.kind === 'safe' ? '#d2ac58'
      : landmark.kind === 'objective' ? '#e6dfc6'
        : landmark.kind === 'optional' ? '#8f9b83'
          : landmark.kind === 'locked' || landmark.kind === 'restricted' ? '#b23a32'
            : '#a7b0a0';
    const locked = landmark.kind === 'locked' || landmark.kind === 'restricted';
    const marker = svgElement('circle', {
      cx: String(point.x),
      cy: String(point.z),
      r: landmark.kind === 'safe' || landmark.kind === 'objective' ? '4.6' : '3.4',
      fill: locked ? 'none' : markerColor,
      stroke: markerColor,
      'stroke-width': landmark.kind === 'objective' ? '2.2' : '1.5',
      'stroke-dasharray': locked ? '2.4 1.9' : 'none',
      'data-map-location': landmark.id,
    });
    const title = svgElement('title', {});
    title.textContent = labels.landmarkName(landmark.id, landmark.title);
    marker.append(title);
    group.append(marker);
    return group;
  }

  private structureTitle(labels: WorldMapLabels, id: string, fallback: string): string {
    return labels.structureName ? labels.structureName(id, fallback) : fallback;
  }

  private renderLabels(model: WorldMapModel, labels: WorldMapLabels): void {
    const placedByRegion = new Map<string, PlacedLabel>();
    for (const placed of model.labels) {
      if (placed.priority === 'region' && placed.id.startsWith('region-')) {
        placedByRegion.set(placed.id.slice('region-'.length), placed);
      }
    }

    for (const region of model.regions) {
      const placed = placedByRegion.get(region.id);
      const cx = placed ? placed.x + placed.width / 2 : region.labelAnchor.x;
      const cy = placed ? placed.y + placed.height / 2 : region.labelAnchor.z;
      const fontSize = region.discovered ? 13 : 11;
      const text = `${labels.areaName(region.id)}${region.discovered ? '' : ` · ${labels.undiscovered}`}`;
      const group = svgElement('g', {
        'data-map-region-label': region.id,
        'data-label-priority': 'region',
      });
      const textEl = svgElement('text', {
        x: String(cx),
        y: String(cy),
        fill: region.discovered ? '#e7dcb5' : '#b0b4a5',
        'font-size': String(fontSize),
        'font-weight': region.discovered ? '700' : '500',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'paint-order': 'stroke',
        stroke: '#0b0d0c',
        'stroke-width': '3.5',
        'stroke-linejoin': 'round',
      });
      textEl.textContent = text;
      group.append(textEl);
      this.labelsLayer.append(group);
      this.labelGroups.push({ element: group, x: cx, y: cy });
    }

    for (const placed of model.labels) {
      if (placed.priority === 'region') continue;
      let text = placed.text;
      if (placed.id.startsWith('structure-')) {
        const id = placed.id.slice('structure-'.length);
        text = this.structureTitle(labels, id, placed.text);
      } else if (placed.id.startsWith('landmark-')) {
        const id = placed.id.slice('landmark-'.length);
        text = labels.landmarkName(id, placed.text);
      }
      const cx = placed.x + placed.width / 2;
      const cy = placed.y + placed.height / 2;
      const group = svgElement('g', {
        'data-map-label': placed.id,
        'data-label-priority': placed.priority,
      });
      const textEl = svgElement('text', {
        x: String(cx),
        y: String(cy),
        fill: placed.priority === 'landmark' ? '#d7c9a2' : '#bdb9a4',
        'font-size': String(placed.fontSize),
        'font-weight': placed.priority === 'landmark' ? '600' : '400',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'paint-order': 'stroke',
        stroke: '#0b0d0c',
        'stroke-width': '2.4',
        'stroke-linejoin': 'round',
      });
      textEl.textContent = text;
      group.append(textEl);
      this.labelsLayer.append(group);
      this.labelGroups.push({ element: group, x: cx, y: cy });
    }
  }

  private centerOn(point: WorldPoint): void {
    const width = Math.min(470, MAP_SIZE.width);
    const height = width / MAP_ASPECT;
    this.viewBox = clampMapViewBox({
      x: point.x - width / 2,
      y: point.z - height / 2,
      width,
      height,
    });
    this.applyViewBox();
  }

  private zoomTier(width: number): MapZoomTier {
    if (width > ZOOM_TIER_FAR_MAX) return 'far';
    if (width <= ZOOM_TIER_NEAR_MAX) return 'near';
    return 'mid';
  }

  private applyViewBox(): void {
    this.svg.setAttribute(
      'viewBox',
      `${this.viewBox.x} ${this.viewBox.y} ${this.viewBox.width} ${this.viewBox.height}`,
    );
    this.svg.setAttribute('data-map-zoom-tier', this.zoomTier(this.viewBox.width));
    const k = Math.max(0.55, Math.min(2.4, this.viewBox.width / MAP_SIZE.width));
    for (const label of this.labelGroups) {
      label.element.setAttribute(
        'transform',
        `translate(${label.x} ${label.y}) scale(${k}) translate(${-label.x} ${-label.y})`,
      );
    }
  }

  private attachPanAndZoom(): void {
    this.svg.addEventListener('pointerdown', (event) => {
      this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.svg.setPointerCapture(event.pointerId);
    });
    this.svg.addEventListener('pointermove', (event) => {
      if (!this.pointer || this.pointer.id !== event.pointerId) return;
      const bounds = this.svg.getBoundingClientRect();
      this.viewBox = panMapViewBox(
        this.viewBox,
        event.clientX - this.pointer.x,
        event.clientY - this.pointer.y,
        bounds.width,
        bounds.height,
      );
      this.pointer.x = event.clientX;
      this.pointer.y = event.clientY;
      this.applyViewBox();
    });
    const clearPointer = (event: PointerEvent) => {
      if (this.pointer?.id === event.pointerId) this.pointer = null;
    };
    this.svg.addEventListener('pointerup', clearPointer);
    this.svg.addEventListener('pointercancel', clearPointer);
    this.svg.addEventListener('wheel', (event) => {
      event.preventDefault();
      const bounds = this.svg.getBoundingClientRect();
      const anchorX = this.viewBox.x + (event.clientX - bounds.left) / bounds.width * this.viewBox.width;
      const anchorY = this.viewBox.y + (event.clientY - bounds.top) / bounds.height * this.viewBox.height;
      const factor = event.deltaY < 0 ? 0.88 : 1.14;
      this.viewBox = zoomMapViewBox(this.viewBox, factor, anchorX, anchorY);
      this.applyViewBox();
    }, { passive: false });
    this.svg.addEventListener('keydown', (event) => {
      if (event.key === '+' || event.key === '=') {
        this.viewBox = zoomMapViewBox(
          this.viewBox,
          0.88,
          this.viewBox.x + this.viewBox.width / 2,
          this.viewBox.y + this.viewBox.height / 2,
        );
        this.applyViewBox();
      } else if (event.key === '-') {
        this.viewBox = zoomMapViewBox(
          this.viewBox,
          1.14,
          this.viewBox.x + this.viewBox.width / 2,
          this.viewBox.y + this.viewBox.height / 2,
        );
        this.applyViewBox();
      } else if (event.key.startsWith('Arrow')) {
        const step = this.viewBox.width * 0.06;
        const deltaX = event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;
        const deltaY = event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
        this.viewBox = panMapViewBox(this.viewBox, deltaX, deltaY, this.viewBox.width, this.viewBox.height);
        this.applyViewBox();
      } else {
        return;
      }
      event.preventDefault();
    });
    this.dialog.addEventListener('close', () => {
      this.pointer = null;
    });
  }
}
