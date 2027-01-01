import {
  MAP_ASPECT,
  MAP_SIZE,
  clampMapViewBox,
  createWorldMapModel,
  panMapViewBox,
  projectWorldPoint,
  zoomMapViewBox,
  type MapViewBox,
  type WorldMapState,
} from './MapGeometry';
import { AREA_LAYOUTS, type WorldPoint } from '../world/AreaLayout';
import type { GameArea } from '../gameplay/SaveGame';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface WorldMapLabels {
  readonly areaName: (area: GameArea) => string;
  readonly landmarkName: (id: string, defaultName: string) => string;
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

export class WorldMapView {
  private readonly svg: SVGSVGElement;
  private readonly locations: HTMLUListElement;
  private readonly regions: HTMLUListElement;
  private readonly details: HTMLElement;
  private readonly instructions: HTMLElement;
  private readonly transform: SVGGElement;
  private readonly playerMarker: SVGCircleElement;
  private readonly objectiveMarker: SVGCircleElement;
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
    this.transform = svgElement('g', { 'data-map-transform': '' });
    this.playerMarker = svgElement('circle', {
      r: '5',
      fill: '#c8a858',
      stroke: '#0b0d0c',
      'stroke-width': '2',
      'data-player-marker': '',
    });
    this.objectiveMarker = svgElement('circle', {
      r: '7',
      fill: 'none',
      stroke: '#8b1e1e',
      'stroke-width': '3',
      'stroke-dasharray': '3 2',
      'data-objective-marker': '',
      visibility: 'hidden',
    });
    this.svg.append(this.transform, this.objectiveMarker, this.playerMarker);
    this.svg.setAttribute('viewBox', `0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`);
    this.attachPanAndZoom();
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

  updatePlayer(position: WorldPoint, objective: WorldPoint | null): void {
    const player = projectWorldPoint(position);
    this.playerMarker.setAttribute('cx', String(player.x));
    this.playerMarker.setAttribute('cy', String(player.z));
    if (objective) {
      const target = projectWorldPoint(objective);
      this.objectiveMarker.setAttribute('cx', String(target.x));
      this.objectiveMarker.setAttribute('cy', String(target.z));
      this.objectiveMarker.setAttribute('visibility', 'visible');
    } else {
      this.objectiveMarker.setAttribute('visibility', 'hidden');
    }
  }

  private render(state: WorldMapState): void {
    const labels = this.labels;
    if (!labels) throw new Error('World map labels must be set before rendering.');
    const model = createWorldMapModel(state);
    this.transform.replaceChildren();
    this.locations.replaceChildren();
    this.regions.replaceChildren();
    this.details.textContent = labels.locationDetails;

    for (const region of model.regions) {
      const points = region.points;
      const polygon = svgElement('polygon', {
        points: points.map((point) => `${point.x},${point.z}`).join(' '),
        fill: region.id === 'radio-station' ? '#3d3829' : region.id === 'village' ? '#3b3028'
          : region.id === 'forest' ? '#1e3327' : '#29303a',
        'fill-opacity': region.discovered ? '0.42' : '0.2',
        stroke: region.id === 'radio-station' ? '#c8a858' : region.id === 'facility' ? '#8b4c48' : '#70806b',
        'stroke-width': region.discovered ? '2' : '1.4',
        'stroke-dasharray': region.discovered ? 'none' : '6 5',
        'data-map-region': region.id,
      });
      this.transform.append(polygon);
      const area = AREA_LAYOUTS.find((entry) => entry.id === region.id);
      if (!area) throw new Error(`Missing map label data for ${region.id}`);
      const center = projectWorldPoint({ x: area.centerX, z: area.centerZ });
      const areaLabel = svgElement('text', {
        x: String(center.x),
        y: String(center.z),
        fill: region.discovered ? '#e1d5ad' : '#b0b4a5',
        'font-size': region.discovered ? '13' : '11',
        'font-weight': region.discovered ? '700' : '500',
        'text-anchor': 'middle',
        'paint-order': 'stroke',
        stroke: '#0b0d0c',
        'stroke-width': '3',
        'data-map-region-label': region.id,
      });
      areaLabel.textContent = `${labels.areaName(region.id)}${region.discovered ? '' : ` · ${labels.undiscovered}`}`;
      this.transform.append(areaLabel);

      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${labels.areaName(region.id)} — ${region.discovered ? labels.explored : labels.undiscovered}`;
      button.addEventListener('click', () => this.centerOn(center));
      item.append(button);
      this.regions.append(item);
    }

    for (const road of model.roads) {
      const points = road.points;
      const route = svgElement('polyline', {
        points: points.map((point) => `${point.x},${point.z}`).join(' '),
        fill: 'none',
        stroke: road.kind === 'corridor' ? '#9a5550' : road.kind === 'alley' ? '#80765f'
          : road.kind === 'trail' ? '#71886a' : '#b09a70',
        'stroke-width': String(Math.max(1.2, road.width * MAP_SIZE.width / 154)),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'stroke-dasharray': road.kind === 'trail' || !road.discovered ? '5 4' : 'none',
        opacity: road.discovered ? '0.9' : '0.38',
        'data-map-road': road.id,
      });
      const title = svgElement('title', {});
      title.textContent = road.kind === 'road' ? labels.road : labels.trail;
      route.append(title);
      this.transform.append(route);
    }

    for (const footprint of model.footprints) {
      const shape = svgElement('polygon', {
        points: footprint.points.map((point) => `${point.x},${point.z}`).join(' '),
        fill: footprint.kind === 'restricted' ? '#8b1e1e' : '#a9a28d',
        'fill-opacity': footprint.discovered ? '0.12' : '0.035',
        stroke: footprint.kind === 'restricted' ? '#8b4c48' : '#aaa58e',
        'stroke-width': footprint.kind === 'major-building' ? '1.5' : '1',
        'stroke-dasharray': footprint.discovered ? 'none' : '3 3',
        opacity: footprint.discovered ? '0.9' : '0.32',
        'data-map-footprint': footprint.id,
      });
      const title = svgElement('title', {});
      title.textContent = footprint.discovered
        ? `${labels.landmark}: ${footprint.title}`
        : labels.undiscovered;
      shape.append(title);
      this.transform.append(shape);
    }

    for (const building of model.buildings) {
      const shape = svgElement('polygon', {
        points: building.points.map((point) => `${point.x},${point.z}`).join(' '),
        fill: building.discovered ? '#7a624b' : '#7a786c',
        'fill-opacity': building.discovered ? '0.52' : '0.08',
        stroke: building.discovered ? '#b39467' : '#72776e',
        'stroke-width': '1.4',
        opacity: building.discovered ? '0.95' : '0.28',
        'data-map-building': building.id,
      });
      const title = svgElement('title', {});
      title.textContent = building.discovered
        ? `${labels.building}: ${building.title}`
        : labels.undiscovered;
      shape.append(title);
      this.transform.append(shape);
    }

    const discovered = model.landmarks.filter((landmark) => landmark.discovered);
    for (const landmark of discovered) {
      const point = landmark.point;
      const markerColor = landmark.kind === 'safe' ? '#c8a858'
        : landmark.kind === 'objective' ? '#d9d2b7'
          : landmark.kind === 'optional' ? '#8f9b83'
            : landmark.kind === 'locked' || landmark.kind === 'restricted' ? '#8b1e1e'
              : '#a7b0a0';
      const marker = svgElement('circle', {
        cx: String(point.x),
        cy: String(point.z),
        r: landmark.kind === 'safe' || landmark.kind === 'objective' ? '5' : '3.6',
        fill: landmark.kind === 'locked' || landmark.kind === 'restricted' ? 'none' : markerColor,
        stroke: markerColor,
        'stroke-width': landmark.kind === 'objective' ? '2.5' : '1.7',
        'data-map-location': landmark.id,
      });
      const title = svgElement('title', {});
      title.textContent = labels.landmarkName(landmark.id, landmark.title);
      marker.append(title);
      this.transform.append(marker);

      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      const kindLabel = landmark.kind === 'safe' ? labels.safeRoom
        : landmark.kind === 'locked' || landmark.kind === 'restricted' ? labels.locked
          : landmark.kind === 'optional' ? labels.optional
            : landmark.kind === 'building' ? labels.building : labels.landmark;
      button.textContent = `${labels.landmarkName(landmark.id, landmark.title)} — ${kindLabel}`;
      button.addEventListener('click', () => {
        this.centerOn(point);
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
    this.instructions.textContent = `${labels.dragHint} · ${labels.zoomHint}`;
    this.playerMarker.setAttribute('aria-label', labels.player);
    this.objectiveMarker.setAttribute('aria-label', labels.objective);
    this.updatePlayer(state.player, state.objective);
    this.applyViewBox();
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

  private applyViewBox(): void {
    this.svg.setAttribute(
      'viewBox',
      `${this.viewBox.x} ${this.viewBox.y} ${this.viewBox.width} ${this.viewBox.height}`,
    );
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
