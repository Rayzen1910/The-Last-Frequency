import * as THREE from 'three';

export type SurfaceType = 'plaster' | 'concrete' | 'tile' | 'wood' | 'rust' | 'grass' | 'dirt';

export interface ProceduralPBRData {
  readonly size: number;
  readonly albedo: Uint8Array;
  readonly normal: Uint8Array;
  readonly roughness: Uint8Array;
  readonly metalness: Uint8Array;
}

export interface SurfaceMaps {
  readonly color: THREE.DataTexture;
  readonly normal: THREE.DataTexture;
  readonly roughness: THREE.DataTexture;
  readonly metalness: THREE.DataTexture;
  readonly normalScale: THREE.Vector2;
}

export const DEFAULT_PBR_TEXTURE_SIZE = 128;

const DEFAULT_SURFACE_SEEDS: Record<SurfaceType, number> = {
  plaster: 7,
  concrete: 17,
  tile: 31,
  wood: 43,
  rust: 59,
  grass: 73,
  dirt: 89,
};

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Deterministic integer hash mapped to [0, 1]. */
function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  n = (n ^ (n >>> 16)) >>> 0;
  return n / 4294967296;
}

/** Seamlessly tileable 2D value noise over [0, 1)^2 with integer period. */
function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);

  const wx0 = ((x0 % period) + period) % period;
  const wy0 = ((y0 % period) + period) % period;
  const wx1 = (wx0 + 1) % period;
  const wy1 = (wy0 + 1) % period;

  const n00 = hash2D(wx0, wy0, seed);
  const n10 = hash2D(wx1, wy0, seed);
  const n01 = hash2D(wx0, wy1, seed);
  const n11 = hash2D(wx1, wy1, seed);

  return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
}

/** Multi-octave seamlessly tileable fractal Brownian motion in [0, 1]. */
function periodicFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amplitude = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i += 1) {
    sum += periodicNoise(u, v, period, seed + i * 97) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    period *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

function toByte(value: number): number {
  return Math.round(clamp01(value) * 255);
}

function setPixel(buffer: Uint8Array, index: number, r: number, g: number, b: number, a = 1): void {
  const offset = index * 4;
  buffer[offset] = toByte(r);
  buffer[offset + 1] = toByte(g);
  buffer[offset + 2] = toByte(b);
  buffer[offset + 3] = toByte(a);
}

/** Build a seamlessly wrapped tangent-space normal map from a heightfield. */
function buildNormalMap(heightField: Float32Array, size: number, strength: number): Uint8Array {
  const normal = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightField[wy * size + wx] ?? 0;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      // Sobel gradients in tangent space
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = -dy * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      setPixel(normal, y * size + x, nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5, 1);
    }
  }

  return normal;
}

/**
 * Pure, deterministic procedural PBR texture data generator (no DOM or Three.js).
 * Generates seamlessly tileable RGBA buffers for albedo, normal, roughness, and metalness
 * calibrated for the dark, damp palette of Desa Wanasetra (2009).
 */
export function generateProceduralPBRData(
  surface: SurfaceType,
  seed: number = DEFAULT_SURFACE_SEEDS[surface],
  size: number = DEFAULT_PBR_TEXTURE_SIZE,
): ProceduralPBRData {
  if (!Number.isInteger(size) || size < 4) {
    throw new Error(`Procedural PBR texture size must be an integer >= 4, received ${size}.`);
  }

  const pixelCount = size * size;
  const albedo = new Uint8Array(pixelCount * 4);
  const roughness = new Uint8Array(pixelCount * 4);
  const metalness = new Uint8Array(pixelCount * 4);
  const height = new Float32Array(pixelCount);

  let normalStrength = 2.6;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const idx = y * size + x;

      if (surface === 'concrete' || surface === 'plaster') {
        normalStrength = surface === 'concrete' ? 3.2 : 2.1;
        const baseNoise = periodicFbm(u, v, 4, 4, seed);
        const finePits = periodicFbm(u, v, 16, 2, seed + 131);
        const moldField = periodicFbm(u, v, 3, 3, seed + 277);
        const dampStreak = periodicFbm(u * 2, v * 0.5 + 0.13, 3, 3, seed + 419);

        // Moldy dark olive-gray patches concentrate near damp streaks
        const moldMask = clamp01((moldField * 0.7 + dampStreak * 0.35 - 0.54) * 3.4);
        const pitMask = finePits < 0.24 ? (0.24 - finePits) / 0.24 : 0;

        // Subtle crack line using ridged noise
        const crackNoise = Math.abs(periodicFbm(u, v, 5, 3, seed + 601) - 0.5);
        const crackMask = crackNoise < 0.014 ? 1 - crackNoise / 0.014 : 0;

        const baseShade = (surface === 'concrete' ? 0.68 : 0.76) + (baseNoise - 0.5) * 0.22;
        let r = baseShade * 0.96;
        let g = baseShade * 0.98;
        let b = baseShade * 0.9;

        // Dirty mold tint (dull muted olive-brown, readable in low light)
        r = lerp(r, 0.42, moldMask * 0.55);
        g = lerp(g, 0.5, moldMask * 0.55);
        b = lerp(b, 0.38, moldMask * 0.55);

        // Darken pits and cracks
        const darken = 1 - pitMask * 0.22 - crackMask * 0.48;
        r *= darken;
        g *= darken;
        b *= darken;

        const h = baseNoise * 0.55 + finePits * 0.35 - crackMask * 0.6 - pitMask * 0.25 + moldMask * 0.1;
        height[idx] = h;

        // Damp streaks are slightly smoother; mold/concrete pores are very rough
        const rough = clamp01(0.84 + (1 - dampStreak) * 0.12 + moldMask * 0.05 + pitMask * 0.06);
        const metal = clamp01(0.01 + (1 - moldMask) * 0.02);

        setPixel(albedo, idx, r, g, b);
        setPixel(roughness, idx, rough, rough, rough);
        setPixel(metalness, idx, metal, metal, metal);
      } else if (surface === 'wood') {
        normalStrength = 2.8;
        const plankCount = 4;
        const plankPos = v * plankCount;
        const plankIndex = Math.floor(plankPos);
        const plankLocal = plankPos - plankIndex;
        const plankSeam = plankLocal < 0.045 || plankLocal > 0.955 ? 1 : 0;

        // Elongated wood grain along U
        const warp = periodicFbm(u, v, 3, 3, seed + 53) * 0.14;
        const grainWave = Math.sin((v * 24 + warp * 12 + plankIndex * 1.7) * Math.PI * 2) * 0.5 + 0.5;
        const fiber = periodicFbm(u, v, 8, 3, seed + 191);
        const rotPatch = periodicFbm(u, v, 3, 3, seed + 347);
        const rotMask = clamp01((rotPatch - 0.56) * 3.0);

        const plankTint = 0.9 + (hash2D(plankIndex, 11, seed) - 0.5) * 0.16;
        let r = (0.64 + grainWave * 0.13 + (fiber - 0.5) * 0.15) * plankTint;
        let g = (0.54 + grainWave * 0.11 + (fiber - 0.5) * 0.12) * plankTint;
        let b = (0.42 + grainWave * 0.08 + (fiber - 0.5) * 0.1) * plankTint;

        // Damp rotting decay darkens and dulls wood without crushing to black
        r = lerp(r, 0.36, rotMask * 0.55);
        g = lerp(g, 0.33, rotMask * 0.55);
        b = lerp(b, 0.26, rotMask * 0.55);

        if (plankSeam > 0) {
          r *= 0.52;
          g *= 0.5;
          b *= 0.48;
        }

        height[idx] = grainWave * 0.35 + fiber * 0.35 - rotMask * 0.22 - plankSeam * 0.65;

        const rough = clamp01(0.76 + (1 - grainWave) * 0.12 + rotMask * 0.1 + plankSeam * 0.08);
        const metal = 0.01;

        setPixel(albedo, idx, r, g, b);
        setPixel(roughness, idx, rough, rough, rough);
        setPixel(metalness, idx, metal, metal, metal);
      } else if (surface === 'tile') {
        normalStrength = 3.0;
        const tiles = 4;
        const tx = u * tiles;
        const ty = v * tiles;
        const ix = Math.floor(tx);
        const iy = Math.floor(ty);
        const lx = tx - ix;
        const ly = ty - iy;

        const edgeDist = Math.min(lx, 1 - lx, ly, 1 - ly);
        const groutMask = edgeDist < 0.042 ? 1 : 0;
        const bevel = clamp01(edgeDist / 0.12);

        const grime = periodicFbm(u, v, 4, 4, seed + 89);
        const stain = periodicFbm(u, v, 2, 3, seed + 229);
        const tileShade = 0.72 + (hash2D(ix, iy, seed) - 0.5) * 0.12;

        // More grime collected near grout lines (softened so floor reads calmer under flashlight)
        const dirtMask = clamp01((grime * 0.6 + stain * 0.4 - 0.44) * 2.0 + (1 - bevel) * 0.28);

        let r = tileShade * 0.94;
        let g = tileShade * 0.95;
        let b = tileShade * 0.86;

        r = lerp(r, 0.44, dirtMask * 0.5);
        g = lerp(g, 0.42, dirtMask * 0.5);
        b = lerp(b, 0.35, dirtMask * 0.5);

        if (groutMask > 0) {
          r = 0.48 + grime * 0.07;
          g = 0.48 + grime * 0.07;
          b = 0.43 + grime * 0.06;
        }

        height[idx] = groutMask > 0 ? -0.24 : bevel * 0.36 + grime * 0.15;

        // Worn tile centers are slightly shinier; grime & grout are rough
        const rough = groutMask > 0
          ? 0.95
          : clamp01(0.56 + dirtMask * 0.36 + (grime - 0.5) * 0.12);
        const metal = 0.02;

        setPixel(albedo, idx, r, g, b);
        setPixel(roughness, idx, rough, rough, rough);
        setPixel(metalness, idx, metal, metal, metal);
      } else if (surface === 'grass') {
        normalStrength = 2.2;
        const patch = periodicFbm(u, v, 4, 4, seed);
        const tufts = periodicFbm(u, v, 16, 3, seed + 113);
        const damp = periodicFbm(u, v, 2, 3, seed + 251);
        // Subtle moss/olive variation near high value so material color (#3f4a3c) sets target albedo.
        const shade = 0.78 + patch * 0.22 + (tufts - 0.5) * 0.14;
        const r = clamp01(shade * (0.94 + (1 - damp) * 0.06));
        const g = clamp01(shade * (1.02 + damp * 0.06));
        const b = clamp01(shade * 0.9);
        height[idx] = patch * 0.45 + tufts * 0.55;
        const rough = clamp01(0.89 + (1 - damp) * 0.07);
        setPixel(albedo, idx, r, g, b);
        setPixel(roughness, idx, rough, rough, rough);
        setPixel(metalness, idx, 0, 0, 0);
      } else if (surface === 'dirt') {
        normalStrength = 2.6;
        const soil = periodicFbm(u, v, 4, 4, seed);
        const grit = periodicFbm(u, v, 16, 3, seed + 149);
        const pebbleField = periodicFbm(u, v, 8, 2, seed + 311);
        const pebble = pebbleField > 0.72 ? (pebbleField - 0.72) / 0.28 : 0;
        // Neutral-high variation so material color (#4c4135) sets target muted dirt albedo.
        const shade = 0.76 + soil * 0.24 + (grit - 0.5) * 0.14 + pebble * 0.08;
        const r = clamp01(shade * 1.03);
        const g = clamp01(shade * 0.98);
        const b = clamp01(shade * 0.9);
        height[idx] = soil * 0.4 + grit * 0.4 + pebble * 0.35;
        const rough = clamp01(0.9 + (1 - pebble) * 0.05 + (grit - 0.5) * 0.04);
        setPixel(albedo, idx, r, g, b);
        setPixel(roughness, idx, rough, rough, rough);
        setPixel(metalness, idx, 0, 0, 0);
      } else {
        // rust: dark iron/steel mottled with rough, non-metallic corrosion patches
        normalStrength = 3.4;
        const rustField = periodicFbm(u, v, 4, 4, seed + 71);
        const pits = periodicFbm(u, v, 12, 3, seed + 173);
        const streak = periodicFbm(u * 2, v * 0.5, 4, 3, seed + 307);

        const rustMask = clamp01((rustField * 0.68 + streak * 0.35 - 0.38) * 3.4);

        // Exposed dark metal (kept above pure black so specular/normal detail reads)
        const metalShade = 0.64 + (pits - 0.5) * 0.18;
        let r = metalShade * 0.9;
        let g = metalShade * 0.94;
        let b = metalShade * 0.92;

        // Dirty corroded rust (dark burnt sienna / dirty brown)
        const rustTone = 0.55 + pits * 0.28;
        r = lerp(r, 0.58 * rustTone + 0.14, rustMask);
        g = lerp(g, 0.31 * rustTone + 0.06, rustMask);
        b = lerp(b, 0.18 * rustTone + 0.04, rustMask);

        height[idx] = lerp(0.52 + pits * 0.12, 0.18 + (1 - pits) * 0.42, rustMask);

        // Exposed metal: semi-smooth and metallic; rust: rough and dielectric
        const rough = clamp01(lerp(0.42 + (1 - pits) * 0.16, 0.88 + pits * 0.1, rustMask));
        const metal = clamp01(lerp(0.84 - (1 - pits) * 0.14, 0.12 * (1 - pits * 0.6), rustMask));

        setPixel(albedo, idx, r, g, b);
        setPixel(roughness, idx, rough, rough, rough);
        setPixel(metalness, idx, metal, metal, metal);
      }
    }
  }

  const normal = buildNormalMap(height, size, normalStrength);

  return {
    size,
    albedo,
    normal,
    roughness,
    metalness,
  };
}

function makeDataTexture(
  data: Uint8Array,
  size: number,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
  repeat: readonly [number, number],
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export interface ProceduralTextureOptions {
  readonly seed?: number;
  readonly size?: number;
  readonly maxAnisotropy?: number;
  readonly repeat?: readonly [number, number];
}

const NORMAL_SCALES: Record<SurfaceType, readonly [number, number]> = {
  plaster: [0.65, 0.65],
  concrete: [0.9, 0.9],
  tile: [0.85, 0.85],
  wood: [0.75, 0.75],
  rust: [0.95, 0.95],
  grass: [0.55, 0.55],
  dirt: [0.65, 0.65],
};

/** Create Three.js DataTextures (color, normal, roughness, metalness) for a surface type. */
export function createProceduralPBRMaps(
  surface: SurfaceType,
  options: ProceduralTextureOptions = {},
): SurfaceMaps {
  const size = options.size ?? DEFAULT_PBR_TEXTURE_SIZE;
  const seed = options.seed ?? DEFAULT_SURFACE_SEEDS[surface];
  const anisotropy = Math.max(1, Math.min(4, options.maxAnisotropy ?? 1));
  const repeat = options.repeat ?? [2, 2];

  const data = generateProceduralPBRData(surface, seed, size);
  const [nx, ny] = NORMAL_SCALES[surface];

  return {
    color: makeDataTexture(data.albedo, size, THREE.SRGBColorSpace, anisotropy, repeat),
    normal: makeDataTexture(data.normal, size, THREE.NoColorSpace, anisotropy, repeat),
    roughness: makeDataTexture(data.roughness, size, THREE.NoColorSpace, anisotropy, repeat),
    metalness: makeDataTexture(data.metalness, size, THREE.NoColorSpace, anisotropy, repeat),
    normalScale: new THREE.Vector2(nx, ny),
  };
}

/** Dispose all textures owned by a SurfaceMaps instance. */
export function disposeSurfaceMaps(maps: SurfaceMaps): void {
  maps.color.dispose();
  maps.normal.dispose();
  maps.roughness.dispose();
  maps.metalness.dispose();
}
