import type { GameArea } from '../gameplay/SaveGame';

export interface WorldPoint {
  readonly x: number;
  readonly z: number;
}

export interface AreaLayout {
  readonly id: GameArea;
  readonly title: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly rotationY: number;
  readonly legacyCenterX: number;
  readonly width: number;
  readonly depth: number;
  readonly ambientColor: number;
  readonly ambientIntensity: number;
}

export const WORLD_BOUNDS = {
  minX: -84,
  maxX: 70,
  minZ: -84,
  maxZ: 20,
} as const;

export const WORLD_LAYOUT_VERSION = 2;

export const AREA_LAYOUTS: readonly AreaLayout[] = [
  {
    id: 'radio-station', title: 'Stasiun Radio', centerX: 0, centerZ: 0, rotationY: Math.PI,
    legacyCenterX: 0, width: 20, depth: 32, ambientColor: 0xc8a858, ambientIntensity: 0.36,
  },
  {
    id: 'village', title: 'Desa Wanasetra', centerX: -40, centerZ: -20, rotationY: -Math.PI / 4,
    legacyCenterX: 32, width: 26, depth: 32, ambientColor: 0x6d8068, ambientIntensity: 0.2,
  },
  {
    id: 'forest', title: 'Hutan Terlarang', centerX: -54, centerZ: -55, rotationY: 0,
    legacyCenterX: 64, width: 26, depth: 32, ambientColor: 0x395343, ambientIntensity: 0.13,
  },
  {
    id: 'facility', title: 'Fasilitas ECHO', centerX: 33, centerZ: -55, rotationY: 0,
    legacyCenterX: 96, width: 26, depth: 32, ambientColor: 0x6b2830, ambientIntensity: 0.22,
  },
];

export interface WorldRoad {
  readonly id: string;
  readonly from: GameArea;
  readonly to: GameArea;
  readonly width: number;
  readonly points: readonly WorldPoint[];
}

export interface WorldLandmark {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly description: string;
  readonly kind: 'safe' | 'objective' | 'building' | 'landmark' | 'restricted' | 'exit';
  readonly position: WorldPoint;
}

export interface WorldBuilding {
  readonly id: string;
  readonly area: GameArea;
  readonly kind: 'house' | 'clinic' | 'school' | 'hall' | 'shop' | 'outpost';
  readonly title: string;
  readonly localX: number;
  readonly localZ: number;
  readonly width: number;
  readonly depth: number;
  readonly wallColor: number;
}

export function worldFromLocal(area: GameArea, localX: number, localZ: number): WorldPoint {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) throw new Error(`Unknown game area: ${area}`);
  const cosine = Math.cos(layout.rotationY);
  const sine = Math.sin(layout.rotationY);
  return {
    x: layout.centerX + localX * cosine + localZ * sine,
    z: layout.centerZ - localX * sine + localZ * cosine,
  };
}

export function worldFromLegacy(area: GameArea, x: number, z: number): WorldPoint {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) throw new Error(`Unknown game area: ${area}`);
  return worldFromLocal(area, x - layout.legacyCenterX, z);
}

export function worldToLocal(area: GameArea, x: number, z: number): WorldPoint {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) throw new Error(`Unknown game area: ${area}`);
  const dx = x - layout.centerX;
  const dz = z - layout.centerZ;
  return {
    x: dx * Math.cos(layout.rotationY) - dz * Math.sin(layout.rotationY),
    z: dx * Math.sin(layout.rotationY) + dz * Math.cos(layout.rotationY),
  };
}

export function legacyAreaAt(x: number): GameArea {
  if (x < 16) return 'radio-station';
  if (x < 48) return 'village';
  if (x < 80) return 'forest';
  return 'facility';
}

export function areaAt(x: number, z: number): GameArea {
  let closest = AREA_LAYOUTS[0];
  let closestDistance = Number.POSITIVE_INFINITY;
  for (const area of AREA_LAYOUTS) {
    const dx = x - area.centerX;
    const dz = z - area.centerZ;
    const cosine = Math.cos(area.rotationY);
    const sine = Math.sin(area.rotationY);
    const localX = dx * cosine - dz * sine;
    const localZ = dx * sine + dz * cosine;
    if (Math.abs(localX) <= area.width / 2 && Math.abs(localZ) <= area.depth / 2) {
      return area.id;
    }
    const centerDistance = dx * dx + dz * dz;
    if (centerDistance < closestDistance) {
      closest = area;
      closestDistance = centerDistance;
    }
  }
  const facility = AREA_LAYOUTS.find((area) => area.id === 'facility');
  if (
    facility &&
    x < facility.centerX - facility.width / 2 &&
    x >= facility.centerX - facility.width / 2 - 4 &&
    Math.abs(z - facility.centerZ) <= facility.depth / 2 + 2
  ) {
    return 'forest';
  }
  return closest.id;
}

export function areaPolygon(area: AreaLayout): readonly WorldPoint[] {
  const halfWidth = area.width / 2;
  const halfDepth = area.depth / 2;
  return [
    worldFromLocal(area.id, -halfWidth, -halfDepth),
    worldFromLocal(area.id, halfWidth, -halfDepth),
    worldFromLocal(area.id, halfWidth, halfDepth),
    worldFromLocal(area.id, -halfWidth, halfDepth),
  ];
}

export function areaSpawn(area: GameArea): { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) throw new Error(`Unknown game area: ${area}`);
  const position = worldFromLocal(area, 0, area === 'radio-station' ? 13 : 0);
  return { ...position, y: 0, yaw: layout.rotationY - Math.PI / 2 };
}

const pointFromLegacy = (area: GameArea, x: number, z: number): WorldPoint => worldFromLegacy(area, x, z);

export const WORLD_ROADS: readonly WorldRoad[] = [
  {
    id: 'station-village-road',
    from: 'radio-station',
    to: 'village',
    width: 3,
    points: [
      worldFromLocal('radio-station', 10, 0),
      { x: -14, z: -2 },
      { x: -22, z: -7 },
      worldFromLocal('village', 13, 0),
    ],
  },
  {
    id: 'village-forest-trail',
    from: 'village',
    to: 'forest',
    width: 2.4,
    points: [
      worldFromLocal('village', -13, 0),
      { x: -53, z: -33 },
      { x: -61, z: -44 },
      worldFromLocal('forest', -13, 0),
    ],
  },
  {
    id: 'forest-facility-trail',
    from: 'forest',
    to: 'facility',
    width: 2.8,
    points: [
      worldFromLocal('forest', 13, 0),
      { x: -29, z: -54 },
      { x: -12, z: -55 },
      { x: 3, z: -55 },
      worldFromLocal('facility', -13, 0),
    ],
  },
];

export const WORLD_LANDMARKS: readonly WorldLandmark[] = [
  { id: 'station-control', area: 'radio-station', title: 'Ruang Kontrol Radio', description: 'Pemancar utama dan meja frekuensi.', kind: 'objective', position: worldFromLocal('radio-station', 8, -12) },
  { id: 'station-workbench', area: 'radio-station', title: 'Meja Kerja', description: 'Meja dengan catatan frekuensi siaran.', kind: 'objective', position: worldFromLocal('radio-station', 3, 12) },
  { id: 'station-safe-room', area: 'radio-station', title: 'Ruang Aman', description: 'Tempat menyimpan permainan dan memulihkan diri.', kind: 'safe', position: worldFromLocal('radio-station', 0, 13) },
  { id: 'station-generator', area: 'radio-station', title: 'Ruang Genset', description: 'Generator tua di sisi barat stasiun.', kind: 'objective', position: worldFromLocal('radio-station', -8, -11) },
  { id: 'village-clinic', area: 'village', title: 'Klinik Desa', description: 'Bangunan klinik kecil yang ditinggalkan.', kind: 'building', position: worldFromLocal('village', 7, -11) },
  { id: 'village-school', area: 'village', title: 'Sekolah', description: 'Ruang kelas dan administrasi sekolah.', kind: 'building', position: worldFromLocal('village', -2, 9) },
  { id: 'village-hall', area: 'village', title: 'Balai Desa', description: 'Arsip komunitas dan pengumuman lama.', kind: 'objective', position: worldFromLocal('village', 10, 10) },
  { id: 'forest-watchtower', area: 'forest', title: 'Menara Pengawas', description: 'Landmark yang terlihat dari jalur hutan.', kind: 'landmark', position: pointFromLegacy('forest', 58, 0) },
  { id: 'forest-campsite', area: 'forest', title: 'Perkemahan', description: 'Peralatan dan catatan para peneliti.', kind: 'landmark', position: pointFromLegacy('forest', 69, 3) },
  { id: 'forest-outpost', area: 'forest', title: 'Pos Riset ECHO', description: 'Pos komunikasi proyek di tepi hutan.', kind: 'objective', position: worldFromLocal('forest', 10, -7) },
  { id: 'facility-archive', area: 'facility', title: 'Arsip ECHO', description: 'Dokumen penelitian dan rekaman Project ECHO.', kind: 'objective', position: pointFromLegacy('facility', 100, 1) },
  { id: 'facility-transmission', area: 'facility', title: 'Ruang Transmisi', description: 'Pemancar bawah tanah dan jalur akhir.', kind: 'exit', position: pointFromLegacy('facility', 105, 11) },
  { id: 'facility-restricted', area: 'facility', title: 'Laboratorium Terbatas', description: 'Akses dikunci oleh sistem keamanan.', kind: 'restricted', position: pointFromLegacy('facility', 90, -7) },
];

export const LEGACY_LANDMARK_POSITIONS = {
  note: { x: 3, z: 12 },
  generator: { x: -8, z: -11 },
  radio: { x: 8, z: -12 },
  cassette: { x: 30, z: 9 },
  fuse: { x: 39, z: -11 },
  report: { x: 28, z: -2 },
  archiveKey: { x: 42, z: 10 },
  battery: { x: 65, z: 11 },
  panel: { x: 90, z: -7 },
  terminal: { x: 100, z: 1 },
  exit: { x: 110, z: 11 },
  truth: { x: 100, z: -12 },
  answer: { x: 105, z: 11 },
} as const;

export const WORLD_VEGETATION: readonly WorldPoint[] = [
  pointFromLegacy('forest', 53, -12),
  pointFromLegacy('forest', 57, -8),
  pointFromLegacy('forest', 72, 11),
  pointFromLegacy('forest', 76, -12),
  pointFromLegacy('forest', 52, 12),
  pointFromLegacy('forest', 69, 3),
  pointFromLegacy('forest', 59, 9),
  pointFromLegacy('forest', 76, 5),
];

export const WORLD_BUILDINGS: readonly WorldBuilding[] = [
  { id: 'house-riverside', area: 'village', kind: 'house', title: 'Rumah Keluarga Wiryo', localX: -8, localZ: -8, width: 4.4, depth: 4.2, wallColor: 0x514638 },
  { id: 'house-lane', area: 'village', kind: 'house', title: 'Rumah di Gang', localX: -4, localZ: -1, width: 4, depth: 3.8, wallColor: 0x62503e },
  { id: 'clinic', area: 'village', kind: 'clinic', title: 'Klinik Desa', localX: 7, localZ: -11, width: 5.2, depth: 4.6, wallColor: 0x626052 },
  { id: 'school', area: 'village', kind: 'school', title: 'Sekolah', localX: -2, localZ: 9, width: 6, depth: 4.8, wallColor: 0x5b5140 },
  { id: 'village-hall', area: 'village', kind: 'hall', title: 'Balai Desa', localX: 10, localZ: 10, width: 5.5, depth: 4.8, wallColor: 0x594634 },
  { id: 'shop', area: 'village', kind: 'shop', title: 'Warung Tutup', localX: 2, localZ: -8, width: 4.5, depth: 3.8, wallColor: 0x574639 },
  { id: 'research-outpost', area: 'forest', kind: 'outpost', title: 'Pos Riset ECHO', localX: 10, localZ: -7, width: 4.6, depth: 4, wallColor: 0x3e463d },
];
