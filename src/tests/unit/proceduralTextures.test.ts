import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  createProceduralPBRMaps,
  disposeSurfaceMaps,
  generateProceduralPBRData,
  type SurfaceType,
} from '../../render/ProceduralTextures';
import { buildWorld } from '../../world/WorldBuilder';

const SURFACES: readonly SurfaceType[] = ['plaster', 'concrete', 'tile', 'wood', 'rust'];

function channelStats(buffer: Uint8Array): { min: number; max: number; mean: number } {
  let min = 255;
  let max = 0;
  let sum = 0;
  const count = buffer.length / 4;
  for (let i = 0; i < buffer.length; i += 4) {
    const v = buffer[i] ?? 0;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return { min: min / 255, max: max / 255, mean: sum / (count * 255) };
}

describe('generateProceduralPBRData', () => {
  it('generates deterministic RGBA buffers for every surface type', () => {
    for (const surface of SURFACES) {
      const a = generateProceduralPBRData(surface, 42, 16);
      const b = generateProceduralPBRData(surface, 42, 16);
      const expectedBytes = 16 * 16 * 4;

      expect(a.size).toBe(16);
      expect(a.albedo.length).toBe(expectedBytes);
      expect(a.normal.length).toBe(expectedBytes);
      expect(a.roughness.length).toBe(expectedBytes);
      expect(a.metalness.length).toBe(expectedBytes);

      expect(a.albedo).toEqual(b.albedo);
      expect(a.normal).toEqual(b.normal);
      expect(a.roughness).toEqual(b.roughness);
      expect(a.metalness).toEqual(b.metalness);
    }
  });

  it('produces unit-length outward-facing tangent-space normals', () => {
    for (const surface of SURFACES) {
      const data = generateProceduralPBRData(surface, 7, 32);
      for (let i = 0; i < data.normal.length; i += 4) {
        const nx = ((data.normal[i] ?? 128) / 255) * 2 - 1;
        const ny = ((data.normal[i + 1] ?? 128) / 255) * 2 - 1;
        const nz = ((data.normal[i + 2] ?? 255) / 255) * 2 - 1;
        const len = Math.hypot(nx, ny, nz);
        expect(len).toBeGreaterThan(0.95);
        expect(len).toBeLessThan(1.05);
        expect(nz).toBeGreaterThan(0);
        expect(data.normal[i + 3]).toBe(255);
      }
    }
  });

  it('calibrates roughness and metalness ranges for concrete, wood, tile, and rust', () => {
    const concrete = generateProceduralPBRData('concrete', 17, 64);
    const wood = generateProceduralPBRData('wood', 43, 64);
    const tile = generateProceduralPBRData('tile', 31, 64);
    const rust = generateProceduralPBRData('rust', 59, 64);

    const concreteRough = channelStats(concrete.roughness);
    const concreteMetal = channelStats(concrete.metalness);
    expect(concreteRough.mean).toBeGreaterThan(0.8);
    expect(concreteMetal.max).toBeLessThan(0.1);

    const woodRough = channelStats(wood.roughness);
    const woodMetal = channelStats(wood.metalness);
    expect(woodRough.mean).toBeGreaterThan(0.75);
    expect(woodMetal.max).toBeLessThan(0.05);

    const tileRough = channelStats(tile.roughness);
    const tileMetal = channelStats(tile.metalness);
    expect(tileRough.max - tileRough.min).toBeGreaterThan(0.25);
    expect(tileMetal.max).toBeLessThan(0.05);

    const rustRough = channelStats(rust.roughness);
    const rustMetal = channelStats(rust.metalness);
    expect(rustMetal.mean).toBeGreaterThan(concreteMetal.mean);
    expect(rustMetal.max).toBeGreaterThan(0.6);
    expect(rustRough.min).toBeLessThan(0.65);
    expect(rustRough.max).toBeGreaterThan(0.85);
  });

  it('rejects invalid texture sizes', () => {
    expect(() => generateProceduralPBRData('concrete', 1, 2)).toThrow();
    expect(() => generateProceduralPBRData('wood', 1, 15.5)).toThrow();
  });
});

describe('createProceduralPBRMaps', () => {
  it('assigns correct Three.js color spaces, wrapping, and disposes all maps', () => {
    const maps = createProceduralPBRMaps('rust', { size: 16, maxAnisotropy: 8, repeat: [3, 4] });
    expect(maps.color.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(maps.normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(maps.roughness.colorSpace).toBe(THREE.NoColorSpace);
    expect(maps.metalness.colorSpace).toBe(THREE.NoColorSpace);

    for (const tex of [maps.color, maps.normal, maps.roughness, maps.metalness]) {
      expect(tex.wrapS).toBe(THREE.RepeatWrapping);
      expect(tex.wrapT).toBe(THREE.RepeatWrapping);
      expect(tex.repeat.x).toBe(3);
      expect(tex.repeat.y).toBe(4);
      expect(tex.anisotropy).toBe(4);
    }

    const spies = [
      vi.spyOn(maps.color, 'dispose'),
      vi.spyOn(maps.normal, 'dispose'),
      vi.spyOn(maps.roughness, 'dispose'),
      vi.spyOn(maps.metalness, 'dispose'),
    ];
    disposeSurfaceMaps(maps);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('buildWorld PBR materials', () => {
  it('applies normal, roughness, and metalness maps to walls, floors, wood, and rusted metal', () => {
    const scene = new THREE.Scene();
    buildWorld(scene);

    let pbrMaterialCount = 0;
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
        const m = object.material;
        if (m.map && m.normalMap && m.roughnessMap && m.metalnessMap) {
          pbrMaterialCount += 1;
        }
      }
    });
    expect(pbrMaterialCount).toBeGreaterThan(20);
  });
});
