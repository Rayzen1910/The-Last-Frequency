import type { GameArea } from '../gameplay/SaveGame';

export interface AreaLayout {
  readonly id: GameArea;
  readonly title: string;
  readonly centerX: number;
  readonly width: number;
  readonly depth: number;
  readonly ambientColor: number;
  readonly ambientIntensity: number;
}

export const AREA_LAYOUTS: readonly AreaLayout[] = [
  { id: 'radio-station', title: 'Stasiun Radio', centerX: 0, width: 20, depth: 32, ambientColor: 0xc8a858, ambientIntensity: 0.36 },
  { id: 'village', title: 'Desa Wanasetra', centerX: 32, width: 26, depth: 32, ambientColor: 0x6d8068, ambientIntensity: 0.2 },
  { id: 'forest', title: 'Hutan Terlarang', centerX: 64, width: 26, depth: 32, ambientColor: 0x395343, ambientIntensity: 0.13 },
  { id: 'facility', title: 'Fasilitas ECHO', centerX: 96, width: 26, depth: 32, ambientColor: 0x6b2830, ambientIntensity: 0.22 },
];

export function areaAt(x: number): GameArea {
  if (x < 16) return 'radio-station';
  if (x < 48) return 'village';
  if (x < 80) return 'forest';
  return 'facility';
}

export function areaSpawn(area: GameArea): { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) throw new Error(`Unknown game area: ${area}`);
  return { x: layout.centerX, y: 0, z: 0, yaw: -Math.PI / 2 };
}
