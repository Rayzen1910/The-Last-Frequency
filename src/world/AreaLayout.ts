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
  readonly kind: 'road' | 'trail' | 'alley' | 'corridor';
  readonly width: number;
  readonly points: readonly WorldPoint[];
}

export interface WorldLandmark {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly description: string;
  readonly kind: 'safe' | 'objective' | 'optional' | 'building' | 'landmark' | 'locked' | 'restricted' | 'exit';
  readonly position: WorldPoint;
}

export interface WorldFootprint {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly kind: 'major-building' | 'room' | 'clearing' | 'restricted';
  readonly localX: number;
  readonly localZ: number;
  readonly width: number;
  readonly depth: number;
  readonly rotationY?: number;
  readonly revealWithArea?: boolean;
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
    id: 'station-perimeter-road',
    from: 'radio-station',
    to: 'radio-station',
    kind: 'road',
    width: 2.4,
    points: [
      worldFromLocal('radio-station', -13, -17),
      worldFromLocal('radio-station', 13, -17),
      worldFromLocal('radio-station', 14, -5),
      worldFromLocal('radio-station', 14, 14),
      worldFromLocal('radio-station', -14, 14),
      worldFromLocal('radio-station', -14, -5),
      worldFromLocal('radio-station', -13, -17),
    ],
  },
  {
    id: 'station-village-road',
    from: 'radio-station',
    to: 'village',
    kind: 'road',
    width: 3,
    points: [
      worldFromLocal('radio-station', 10, 0),
      { x: -14, z: -2 },
      { x: -22, z: -7 },
      { x: -30, z: -13 },
      worldFromLocal('village', 13, 0),
    ],
  },
  {
    id: 'village-main-road',
    from: 'village',
    to: 'village',
    kind: 'road',
    width: 2.7,
    points: [
      worldFromLocal('village', -12, -9),
      worldFromLocal('village', -5, -4),
      worldFromLocal('village', 2, 1),
      worldFromLocal('village', 12, 8),
      worldFromLocal('village', 13, 12),
    ],
  },
  {
    id: 'village-cross-street',
    from: 'village',
    to: 'village',
    kind: 'road',
    width: 2,
    points: [
      worldFromLocal('village', -10, 8),
      worldFromLocal('village', -2, 2),
      worldFromLocal('village', 6, -4),
      worldFromLocal('village', 12, -11),
    ],
  },
  {
    id: 'village-clinic-lane',
    from: 'village',
    to: 'village',
    kind: 'alley',
    width: 1.1,
    points: [
      worldFromLocal('village', 1, -3),
      worldFromLocal('village', 5, -7),
      worldFromLocal('village', 8, -11),
    ],
  },
  {
    id: 'village-school-alley',
    from: 'village',
    to: 'village',
    kind: 'alley',
    width: 1,
    points: [
      worldFromLocal('village', -8, 1),
      worldFromLocal('village', -4, 5),
      worldFromLocal('village', -2, 11),
    ],
  },
  {
    id: 'village-riverside-lane',
    from: 'village',
    to: 'village',
    kind: 'alley',
    width: 1,
    points: [
      worldFromLocal('village', -11, -11),
      worldFromLocal('village', -8, -7),
      worldFromLocal('village', -4, -5),
    ],
  },
  {
    id: 'village-forest-trail',
    from: 'village',
    to: 'forest',
    kind: 'trail',
    width: 2.4,
    points: [
      worldFromLocal('village', -13, 0),
      { x: -53, z: -33 },
      { x: -61, z: -44 },
      worldFromLocal('forest', -13, 0),
    ],
  },
  {
    id: 'forest-main-trail',
    from: 'forest',
    to: 'forest',
    kind: 'trail',
    width: 1.8,
    points: [
      worldFromLocal('forest', -13, 12),
      worldFromLocal('forest', -9, 7),
      worldFromLocal('forest', -3, 2),
      worldFromLocal('forest', 2, -3),
      worldFromLocal('forest', 8, -8),
      worldFromLocal('forest', 13, -12),
    ],
  },
  {
    id: 'forest-east-trail',
    from: 'forest',
    to: 'forest',
    kind: 'trail',
    width: 1.2,
    points: [
      worldFromLocal('forest', 1, 0),
      worldFromLocal('forest', 6, 2),
      worldFromLocal('forest', 12, 5),
    ],
  },
  {
    id: 'forest-watchtower-path',
    from: 'forest',
    to: 'forest',
    kind: 'trail',
    width: 0.9,
    points: [
      worldFromLocal('forest', -9, 5),
      worldFromLocal('forest', -7, 2),
      worldFromLocal('forest', -6, 0),
    ],
  },
  {
    id: 'forest-campsite-path',
    from: 'forest',
    to: 'forest',
    kind: 'trail',
    width: 0.8,
    points: [
      worldFromLocal('forest', 4, -3),
      worldFromLocal('forest', 9, -1),
      worldFromLocal('forest', 13, 1),
    ],
  },
  {
    id: 'forest-clearing-path',
    from: 'forest',
    to: 'forest',
    kind: 'trail',
    width: 0.7,
    points: [
      worldFromLocal('forest', -3, 2),
      worldFromLocal('forest', 1, 5),
      worldFromLocal('forest', 4, 8),
    ],
  },
  {
    id: 'forest-facility-trail',
    from: 'forest',
    to: 'facility',
    kind: 'trail',
    width: 2.8,
    points: [
      worldFromLocal('forest', 13, 0),
      { x: -29, z: -54 },
      { x: -12, z: -55 },
      { x: 3, z: -55 },
      worldFromLocal('facility', -13, 0),
    ],
  },
  {
    id: 'facility-service-road',
    from: 'facility',
    to: 'facility',
    kind: 'road',
    width: 2,
    points: [
      worldFromLocal('facility', -14, 14),
      worldFromLocal('facility', -8, 14),
      worldFromLocal('facility', 0, 14),
      worldFromLocal('facility', 10, 14),
    ],
  },
  {
    id: 'facility-tunnel-spine',
    from: 'facility',
    to: 'facility',
    kind: 'corridor',
    width: 1.5,
    points: [
      worldFromLocal('facility', -11, 0),
      worldFromLocal('facility', -5, 0),
      worldFromLocal('facility', 2, 0),
      worldFromLocal('facility', 9, 0),
    ],
  },
];

export const WORLD_LANDMARKS: readonly WorldLandmark[] = [
  { id: 'station-main-entrance', area: 'radio-station', title: 'Pintu Masuk Stasiun', description: 'Pintu utama menghadap jalan menuju desa.', kind: 'landmark', position: worldFromLocal('radio-station', 10, 0) },
  { id: 'station-control', area: 'radio-station', title: 'Ruang Kontrol Radio', description: 'Pemancar utama dan meja frekuensi.', kind: 'objective', position: worldFromLocal('radio-station', 8, -12) },
  { id: 'station-workbench', area: 'radio-station', title: 'Meja Kerja', description: 'Meja dengan catatan frekuensi siaran.', kind: 'objective', position: worldFromLocal('radio-station', 3, 12) },
  { id: 'station-safe-room', area: 'radio-station', title: 'Ruang Aman', description: 'Tempat menyimpan permainan dan memulihkan diri.', kind: 'safe', position: worldFromLocal('radio-station', 0, 13) },
  { id: 'station-generator', area: 'radio-station', title: 'Ruang Genset', description: 'Generator tua di sisi barat stasiun.', kind: 'objective', position: worldFromLocal('radio-station', -8, -11) },
  { id: 'station-storage', area: 'radio-station', title: 'Gudang Stasiun', description: 'Ruang penyimpanan di bagian barat stasiun.', kind: 'optional', position: worldFromLocal('radio-station', -6, 1) },
  { id: 'village-clinic', area: 'village', title: 'Klinik Desa', description: 'Bangunan klinik kecil yang ditinggalkan.', kind: 'building', position: worldFromLocal('village', 7, -11) },
  { id: 'village-school', area: 'village', title: 'Sekolah', description: 'Ruang kelas dan administrasi sekolah.', kind: 'building', position: worldFromLocal('village', -2, 9) },
  { id: 'village-hall', area: 'village', title: 'Balai Desa', description: 'Arsip komunitas dan pengumuman lama.', kind: 'objective', position: worldFromLocal('village', 10, 10) },
  { id: 'village-residential-east', area: 'village', title: 'Permukiman Timur', description: 'Deretan rumah di sisi timur desa.', kind: 'landmark', position: worldFromLocal('village', 9, 3) },
  { id: 'village-residential-west', area: 'village', title: 'Permukiman Barat', description: 'Rumah-rumah lama di tepi gang.', kind: 'landmark', position: worldFromLocal('village', -8, -8) },
  { id: 'village-abandoned-shop', area: 'village', title: 'Warung Tutup', description: 'Warung kecil di dekat persimpangan desa.', kind: 'optional', position: worldFromLocal('village', 2, -8) },
  { id: 'forest-watchtower', area: 'forest', title: 'Menara Pengawas', description: 'Landmark yang terlihat dari jalur hutan.', kind: 'landmark', position: pointFromLegacy('forest', 58, 0) },
  { id: 'forest-campsite', area: 'forest', title: 'Perkemahan', description: 'Peralatan dan catatan para peneliti.', kind: 'landmark', position: worldFromLocal('forest', 9, -1) },
  { id: 'forest-clearing', area: 'forest', title: 'Tanah Lapang', description: 'Celah sunyi di antara pepohonan.', kind: 'optional', position: worldFromLocal('forest', 1, 5) },
  { id: 'forest-outpost', area: 'forest', title: 'Pos Riset ECHO', description: 'Pos komunikasi proyek di tepi hutan.', kind: 'objective', position: worldFromLocal('forest', 10, -7) },
  { id: 'facility-entrance', area: 'facility', title: 'Pintu Fasilitas', description: 'Pintu keamanan menuju kompleks bawah tanah.', kind: 'locked', position: pointFromLegacy('facility', 89, -8) },
  { id: 'facility-archive', area: 'facility', title: 'Arsip ECHO', description: 'Dokumen penelitian dan rekaman Project ECHO.', kind: 'objective', position: pointFromLegacy('facility', 100, 1) },
  { id: 'facility-transmission', area: 'facility', title: 'Ruang Transmisi', description: 'Pemancar bawah tanah dan jalur akhir.', kind: 'exit', position: pointFromLegacy('facility', 105, 11) },
  { id: 'facility-security', area: 'facility', title: 'Keamanan', description: 'Panel daya dan pengunci akses kompleks.', kind: 'locked', position: pointFromLegacy('facility', 90, -7) },
  { id: 'facility-laboratory', area: 'facility', title: 'Laboratorium', description: 'Ruang penelitian Project ECHO.', kind: 'restricted', position: pointFromLegacy('facility', 100, -12) },
  { id: 'facility-generator', area: 'facility', title: 'Infrastruktur Generator', description: 'Jalur servis listrik kompleks bawah tanah.', kind: 'optional', position: worldFromLegacy('facility', 87, 8) },
];

export const WORLD_FOOTPRINTS: readonly WorldFootprint[] = [
  { id: 'radio-station-building', area: 'radio-station', title: 'Stasiun Radio', kind: 'major-building', localX: 0, localZ: 0, width: 20, depth: 32, revealWithArea: true },
  { id: 'station-control-room', area: 'radio-station', title: 'Ruang Kontrol', kind: 'room', localX: 6, localZ: -10, width: 7, depth: 10, revealWithArea: true },
  { id: 'station-generator-room', area: 'radio-station', title: 'Ruang Genset', kind: 'room', localX: -7, localZ: -10, width: 5, depth: 10, revealWithArea: true },
  { id: 'station-safe-room', area: 'radio-station', title: 'Ruang Aman', kind: 'room', localX: 0, localZ: 12, width: 12, depth: 8, revealWithArea: true },
  { id: 'underground-facility-footprint', area: 'facility', title: 'Fasilitas Bawah Tanah', kind: 'major-building', localX: 0, localZ: 0, width: 26, depth: 32, revealWithArea: true },
  { id: 'facility-security-zone', area: 'facility', title: 'Keamanan', kind: 'restricted', localX: -6, localZ: -7, width: 6, depth: 8, revealWithArea: true },
  { id: 'facility-laboratory-zone', area: 'facility', title: 'Laboratorium', kind: 'restricted', localX: 4, localZ: -11, width: 9, depth: 8, revealWithArea: true },
  { id: 'facility-archive-zone', area: 'facility', title: 'Arsip ECHO', kind: 'room', localX: 4, localZ: 1, width: 10, depth: 10, revealWithArea: true },
  { id: 'facility-transmission-zone', area: 'facility', title: 'Ruang Transmisi', kind: 'room', localX: 8, localZ: 11, width: 9, depth: 7, revealWithArea: true },
  { id: 'forest-clearing-east', area: 'forest', title: 'Tanah Lapang Timur', kind: 'clearing', localX: 1, localZ: 5, width: 7, depth: 6, revealWithArea: true },
  { id: 'forest-clearing-north', area: 'forest', title: 'Tanah Lapang Utara', kind: 'clearing', localX: -8, localZ: 9, width: 5, depth: 5, revealWithArea: true },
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
  { id: 'house-riverside', area: 'village', kind: 'house', title: 'Rumah Keluarga Wiryo', localX: -9, localZ: -9, width: 4.4, depth: 4.2, wallColor: 0x514638 },
  { id: 'house-lane', area: 'village', kind: 'house', title: 'Rumah di Gang', localX: -9, localZ: 0, width: 4, depth: 3.8, wallColor: 0x62503e },
  { id: 'house-north', area: 'village', kind: 'house', title: 'Rumah Ujung Desa', localX: -8, localZ: 10, width: 4.2, depth: 4, wallColor: 0x574a3b },
  { id: 'house-market', area: 'village', kind: 'house', title: 'Rumah Dekat Pasar', localX: 1, localZ: 5, width: 4, depth: 4, wallColor: 0x5d503e },
  { id: 'clinic', area: 'village', kind: 'clinic', title: 'Klinik Desa', localX: 7, localZ: -11, width: 5.2, depth: 4.6, wallColor: 0x626052 },
  { id: 'school', area: 'village', kind: 'school', title: 'Sekolah', localX: -2, localZ: 9, width: 6, depth: 4.8, wallColor: 0x5b5140 },
  { id: 'village-hall', area: 'village', kind: 'hall', title: 'Balai Desa', localX: 10, localZ: 10, width: 5.5, depth: 4.8, wallColor: 0x594634 },
  { id: 'shop', area: 'village', kind: 'shop', title: 'Warung Tutup', localX: 2, localZ: -8, width: 4.5, depth: 3.8, wallColor: 0x574639 },
  { id: 'research-outpost', area: 'forest', kind: 'outpost', title: 'Pos Riset ECHO', localX: 10, localZ: -7, width: 4.6, depth: 4, wallColor: 0x3e463d },
];
