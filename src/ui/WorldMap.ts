import {
  AREA_LAYOUTS,
  WORLD_LANDMARKS,
  WORLD_ROADS,
  WORLD_BOUNDS,
  areaPolygon,
  type WorldPoint,
} from '../world/AreaLayout';
import type { GameArea } from '../gameplay/SaveGame';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_WIDTH = 640;
const MAP_HEIGHT = 440;

export interface WorldMapState {
  readonly player: WorldPoint;
  readonly objective: WorldPoint | null;
  readonly discoveredAreas: ReadonlySet<GameArea>;
  readonly discoveredLandmarks: ReadonlySet<string>;
}

export interface WorldMapLabels {
  readonly areaName: (area: GameArea) => string;
  readonly landmarkName: (id: string, defaultName: string) => string;
  readonly player: string;
  readonly objective: string;
  readonly dragHint: string;
  readonly zoomHint: string;
  readonly noDiscoveries: string;
}

interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function mapCoordinates(point: WorldPoint): WorldPoint {
  return {
    x: (point.x - WORLD_BOUNDS.minX) / (WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX) * MAP_WIDTH,
    z: (point.z - WORLD_BOUNDS.minZ) / (WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ) * MAP_HEIGHT,
  };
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
  private readonly instructions: HTMLElement;
  private readonly transform: SVGGElement;
  private readonly playerMarker: SVGCircleElement;
  private readonly objectiveMarker: SVGCircleElement;
  private viewBox: ViewBox = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };
  private pointer: { id: number; x: number; y: number } | null = null;
  private labels: WorldMapLabels | null = null;

  constructor(
    private readonly dialog: HTMLDialogElement,
    svg: SVGSVGElement,
    locations: HTMLUListElement,
    instructions: HTMLElement,
  ) {
    this.svg = svg;
    this.locations = locations;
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
    this.svg.setAttribute('viewBox', `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`);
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
    const player = mapCoordinates(position);
    this.playerMarker.setAttribute('cx', String(player.x));
    this.playerMarker.setAttribute('cy', String(player.z));
    if (objective) {
      const target = mapCoordinates(objective);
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
    this.transform.replaceChildren();
    this.locations.replaceChildren();
    for (const area of AREA_LAYOUTS) {
      if (!state.discoveredAreas.has(area.id)) continue;
      const points = areaPolygon(area).map(mapCoordinates);
      const polygon = svgElement('polygon', {
        points: points.map((point) => `${point.x},${point.z}`).join(' '),
        fill: area.id === 'radio-station' ? '#3d3829' : '#26312a',
        stroke: '#7c876f',
        'stroke-width': '1.2',
        'stroke-dasharray': '5 3',
      });
      this.transform.append(polygon);
      const center = mapCoordinates({ x: area.centerX, z: area.centerZ });
      const areaLabel = svgElement('text', {
        x: String(center.x),
        y: String(center.z),
        fill: '#c9c8b7',
        'font-size': '11',
        'text-anchor': 'middle',
      });
      areaLabel.textContent = labels.areaName(area.id);
      this.transform.append(areaLabel);
    }

    for (const road of WORLD_ROADS) {
      if (!state.discoveredAreas.has(road.from) || !state.discoveredAreas.has(road.to)) continue;
      const points = road.points.map(mapCoordinates);
      const route = svgElement('polyline', {
        points: points.map((point) => `${point.x},${point.z}`).join(' '),
        fill: 'none',
        stroke: '#8d8065',
        'stroke-width': String(road.width * 2.8),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        opacity: '0.72',
      });
      this.transform.append(route);
    }

    const discovered = WORLD_LANDMARKS.filter((landmark) => state.discoveredLandmarks.has(landmark.id));
    for (const landmark of discovered) {
      const point = mapCoordinates(landmark.position);
      const marker = svgElement('circle', {
        cx: String(point.x),
        cy: String(point.z),
        r: landmark.kind === 'safe' ? '4.4' : '3.2',
        fill: landmark.kind === 'safe' ? '#c8a858' : '#b4b5a2',
        stroke: '#0b0d0c',
        'stroke-width': '1.5',
      });
      const title = svgElement('title', {});
      title.textContent = labels.landmarkName(landmark.id, landmark.title);
      marker.append(title);
      this.transform.append(marker);

      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = labels.landmarkName(landmark.id, landmark.title);
      button.addEventListener('click', () => this.centerOn(point));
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
    const width = Math.min(440, MAP_WIDTH);
    const height = width * MAP_HEIGHT / MAP_WIDTH;
    this.viewBox = {
      x: Math.max(0, Math.min(MAP_WIDTH - width, point.x - width / 2)),
      y: Math.max(0, Math.min(MAP_HEIGHT - height, point.z - height / 2)),
      width,
      height,
    };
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
      this.viewBox.x -= (event.clientX - this.pointer.x) / bounds.width * this.viewBox.width;
      this.viewBox.y -= (event.clientY - this.pointer.y) / bounds.height * this.viewBox.height;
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
      const nextWidth = Math.max(320, Math.min(MAP_WIDTH, this.viewBox.width * factor));
      const nextHeight = nextWidth * MAP_HEIGHT / MAP_WIDTH;
      const scale = nextWidth / this.viewBox.width;
      this.viewBox = {
        x: anchorX - (anchorX - this.viewBox.x) * scale,
        y: anchorY - (anchorY - this.viewBox.y) * scale,
        width: nextWidth,
        height: nextHeight,
      };
      this.applyViewBox();
    }, { passive: false });
    this.svg.addEventListener('keydown', (event) => {
      if (event.key === '+' || event.key === '=') {
        this.viewBox.width = Math.max(320, this.viewBox.width * 0.88);
        this.viewBox.height = this.viewBox.width * MAP_HEIGHT / MAP_WIDTH;
        this.applyViewBox();
      } else if (event.key === '-') {
        this.viewBox.width = Math.min(MAP_WIDTH, this.viewBox.width * 1.14);
        this.viewBox.height = this.viewBox.width * MAP_HEIGHT / MAP_WIDTH;
        this.applyViewBox();
      } else if (event.key.startsWith('Arrow')) {
        const step = this.viewBox.width * 0.06;
        if (event.key === 'ArrowLeft') this.viewBox.x -= step;
        if (event.key === 'ArrowRight') this.viewBox.x += step;
        if (event.key === 'ArrowUp') this.viewBox.y -= step;
        if (event.key === 'ArrowDown') this.viewBox.y += step;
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
