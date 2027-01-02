import * as THREE from 'three';
import type { ColdOpenPhase, Vec3 } from '../gameplay/ColdOpenAndBorder';

export const INTRO_DIORAMA_ORIGIN = Object.freeze({ x: -300, y: 0, z: 0 });

interface SmokeParticle {
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  vz: number;
  age: number;
  life: number;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function createSmokeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(215, 222, 228, 0.72)');
    grad.addColorStop(0.45, 'rgba(175, 186, 198, 0.34)');
    grad.addColorStop(1, 'rgba(140, 150, 165, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Isolated, disposable low-poly forest-road diorama for the cold-open intro.
 * Lives far off-map (x = -300) and never registers with gameplay colliders or ResourceRegistry.
 */
export class IntroDiorama {
  readonly group = new THREE.Group();
  readonly origin: Vec3 = INTRO_DIORAMA_ORIGIN;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly hazardBulbs: THREE.MeshStandardMaterial[] = [];
  private readonly hazardLights: THREE.PointLight[] = [];
  private readonly familyFigures: THREE.Group[] = [];
  private readonly walkFlashlight: THREE.SpotLight;
  private readonly walkFlashTarget = new THREE.Object3D();
  private readonly walkBeamCone: THREE.Mesh;

  private readonly smokeCount = 36;
  private readonly smokePositions: Float32Array;
  private readonly smokeGeometry: THREE.BufferGeometry;
  private readonly smokeParticles: SmokeParticle[] = [];
  private readonly smokeOrigin = new THREE.Vector3(0.0, 0.92, -5.25);

  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'IntroDiorama';
    this.group.position.set(this.origin.x, this.origin.y, this.origin.z);

    // Ground / wet forest road
    const groundGeo = this.trackGeo(new THREE.PlaneGeometry(54, 76));
    const groundMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x0c110e,
      roughness: 0.95,
      metalness: 0.05,
    }));
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.02, -16);
    this.group.add(ground);

    const roadGeo = this.trackGeo(new THREE.PlaneGeometry(6.2, 72));
    const roadMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x16191d,
      roughness: 0.38,
      metalness: 0.22,
    }));
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -16);
    this.group.add(road);

    // Subtle faded dashed center line
    const stripeGeo = this.trackGeo(new THREE.PlaneGeometry(0.14, 1.8));
    const stripeMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x5c5848,
      roughness: 0.72,
      metalness: 0.05,
    }));
    for (let z = 10; z >= -46; z -= 4.2) {
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(0, 0.008, z);
      this.group.add(stripe);
    }

    // Cool faint night fill lights scoped inside the diorama group (hidden when group.visible = false)
    const skyFill = new THREE.PointLight(0x3a4d68, 28, 34, 1.4);
    skyFill.position.set(4.5, 7.5, 1.5);
    this.group.add(skyFill);

    const roadRim = new THREE.PointLight(0x28364a, 24, 38, 1.5);
    roadRim.position.set(-2.5, 6.0, -18.0);
    this.group.add(roadRim);

    // Roadside dark trees
    this.buildTrees();

    // Stalled 2009 family MPV car
    this.buildCar();

    // 3 silhouetted family figures near the stalled car
    this.buildFamilySilhouettes();

    // Steam/smoke rising from the popped hood
    this.smokePositions = new Float32Array(this.smokeCount * 3);
    const rng = createSeededRandom(200909);
    for (let i = 0; i < this.smokeCount; i += 1) {
      const life = 2.0 + rng() * 1.8;
      this.smokeParticles.push({
        x: (rng() - 0.5) * 0.55,
        y: rng() * 1.5,
        z: (rng() - 0.5) * 0.4,
        vy: 0.48 + rng() * 0.34,
        vx: (rng() - 0.5) * 0.14,
        vz: -0.06 - rng() * 0.12,
        age: rng() * life,
        life,
      });
    }
    this.smokeGeometry = this.trackGeo(new THREE.BufferGeometry());
    this.smokeGeometry.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    const smokeTex = this.trackTex(createSmokeTexture());
    const smokeMat = this.trackMat(new THREE.PointsMaterial({
      map: smokeTex,
      size: 1.05,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      color: 0xc2ccd6,
    }));
    const smokePoints = new THREE.Points(this.smokeGeometry, smokeMat);
    smokePoints.position.copy(this.smokeOrigin);
    this.group.add(smokePoints);

    // Shot 2 handheld flashlight beam (attached inside diorama so it never touches player rig)
    this.walkFlashlight = new THREE.SpotLight(0xfff0d0, 88, 30, 0.48, 0.62, 1.3);
    this.walkFlashlight.visible = false;
    this.walkFlashlight.target = this.walkFlashTarget;
    this.group.add(this.walkFlashlight, this.walkFlashTarget);

    const beamGeo = this.trackGeo(new THREE.ConeGeometry(2.6, 12, 16, 1, true));
    beamGeo.translate(0, -6, 0);
    beamGeo.rotateX(Math.PI / 2);
    const beamMat = this.trackMat(new THREE.MeshBasicMaterial({
      color: 0xffecc8,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));
    this.walkBeamCone = new THREE.Mesh(beamGeo, beamMat);
    this.walkBeamCone.visible = false;
    this.group.add(this.walkBeamCone);

    this.group.visible = false;
    scene.add(this.group);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  private buildTrees(): void {
    const rng = createSeededRandom(4211);
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.3, 4.6, 6));
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x161210,
      roughness: 0.96,
    }));
    const canopyLowGeo = this.trackGeo(new THREE.ConeGeometry(1.9, 4.8, 7));
    const canopyTopGeo = this.trackGeo(new THREE.ConeGeometry(1.35, 3.6, 7));
    const canopyMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x0d1511,
      roughness: 0.95,
    }));

    for (let z = 11; z >= -46; z -= 3.6) {
      for (const side of [-1, 1] as const) {
        const tree = new THREE.Group();
        const x = side * (4.3 + rng() * 3.8);
        const zJitter = (rng() - 0.5) * 1.4;
        const scale = 0.85 + rng() * 0.65;
        tree.position.set(x, 0, z + zJitter);
        tree.scale.setScalar(scale);

        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = 2.3;
        tree.add(trunk);

        const low = new THREE.Mesh(canopyLowGeo, canopyMat);
        low.position.y = 4.9;
        low.rotation.y = rng() * Math.PI;
        tree.add(low);

        const top = new THREE.Mesh(canopyTopGeo, canopyMat);
        top.position.y = 7.4;
        top.rotation.y = rng() * Math.PI;
        tree.add(top);

        this.group.add(tree);
      }
    }
  }

  private buildCar(): void {
    const car = new THREE.Group();
    car.name = 'IntroFamilyCar';
    car.position.set(-0.35, 0, -3.2);
    car.rotation.y = 0.08;

    const bodyMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x1c222a,
      roughness: 0.42,
      metalness: 0.55,
    }));
    const glassMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x090e14,
      roughness: 0.16,
      metalness: 0.78,
    }));
    const trimMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x111214,
      roughness: 0.82,
      metalness: 0.2,
    }));

    // Lower chassis (classic boxy Indonesian MPV proportions)
    const lowerGeo = this.trackGeo(new THREE.BoxGeometry(1.72, 0.72, 4.18));
    const lower = new THREE.Mesh(lowerGeo, bodyMat);
    lower.position.set(0, 0.66, 0);
    car.add(lower);

    // Upper cabin
    const cabinGeo = this.trackGeo(new THREE.BoxGeometry(1.56, 0.68, 2.55));
    const cabin = new THREE.Mesh(cabinGeo, bodyMat);
    cabin.position.set(0, 1.32, 0.36);
    car.add(cabin);

    // Dark recessed window band
    const winGeo = this.trackGeo(new THREE.BoxGeometry(1.6, 0.44, 2.25));
    const win = new THREE.Mesh(winGeo, glassMat);
    win.position.set(0, 1.32, 0.36);
    car.add(win);

    // Popped front hood (angled open toward camera side / front -Z)
    const hoodPivot = new THREE.Group();
    hoodPivot.position.set(0, 1.02, -0.94);
    hoodPivot.rotation.x = 0.46;
    const hoodGeo = this.trackGeo(new THREE.BoxGeometry(1.58, 0.08, 1.06));
    const hood = new THREE.Mesh(hoodGeo, bodyMat);
    hood.position.set(0, 0.02, -0.52);
    hoodPivot.add(hood);
    car.add(hoodPivot);

    // Engine bay dark void beneath popped hood
    const bayGeo = this.trackGeo(new THREE.BoxGeometry(1.42, 0.26, 0.88));
    const bay = new THREE.Mesh(bayGeo, trimMat);
    bay.position.set(0, 0.88, -1.48);
    car.add(bay);

    // 4 wheels
    const wheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 14));
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wx of [-0.86, 0.86]) {
      for (const wz of [-1.32, 1.24]) {
        const wheel = new THREE.Mesh(wheelGeo, trimMat);
        wheel.position.set(wx, 0.32, wz);
        car.add(wheel);
      }
    }

    // Dim headlights piercing fog forward (-Z)
    const headBulbMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xffe8b0,
      emissive: 0xffd584,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }));
    const headBulbGeo = this.trackGeo(new THREE.BoxGeometry(0.3, 0.14, 0.06));
    const headConeGeo = this.trackGeo(new THREE.ConeGeometry(1.35, 11.5, 14, 1, true));
    headConeGeo.translate(0, -5.75, 0);
    headConeGeo.rotateX(Math.PI / 2);
    const headConeMat = this.trackMat(new THREE.MeshBasicMaterial({
      color: 0xffdfa0,
      transparent: true,
      opacity: 0.075,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }));

    for (const hx of [-0.58, 0.58]) {
      const bulb = new THREE.Mesh(headBulbGeo, headBulbMat);
      bulb.position.set(hx, 0.72, -2.09);
      car.add(bulb);

      const spot = new THREE.SpotLight(0xffe0a4, 34, 24, 0.42, 0.65, 1.4);
      spot.position.set(hx, 0.72, -2.14);
      const target = new THREE.Object3D();
      target.position.set(hx * 1.15, 0.3, -15);
      car.add(spot, target);
      spot.target = target;

      const cone = new THREE.Mesh(headConeGeo, headConeMat);
      cone.position.set(hx, 0.72, -2.16);
      car.add(cone);
    }

    // Blinking amber hazard lights (front & rear corners)
    const hazardGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.12, 0.08));
    for (const hz of [-2.08, 2.08]) {
      const rowMat = this.trackMat(new THREE.MeshStandardMaterial({
        color: 0xff9a1f,
        emissive: 0xff8c00,
        emissiveIntensity: 3.0,
        roughness: 0.3,
      }));
      this.hazardBulbs.push(rowMat);
      for (const hx of [-0.74, 0.74]) {
        const lamp = new THREE.Mesh(hazardGeo, rowMat);
        lamp.position.set(hx, 0.68, hz);
        car.add(lamp);
      }
      const hazardGlow = new THREE.PointLight(0xff8c1a, 14, 9.5, 1.7);
      hazardGlow.position.set(0, 0.8, hz + (hz < 0 ? -0.35 : 0.35));
      car.add(hazardGlow);
      this.hazardLights.push(hazardGlow);
    }

    // Subtle red tail lights
    const tailMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x7c1414,
      emissive: 0x9c1818,
      emissiveIntensity: 1.4,
      roughness: 0.4,
    }));
    const tailGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.14, 0.06));
    for (const tx of [-0.56, 0.56]) {
      const tail = new THREE.Mesh(tailGeo, tailMat);
      tail.position.set(tx, 0.82, 2.09);
      car.add(tail);
    }

    // Sync smoke origin in diorama-local space with the popped hood
    this.smokeOrigin.set(-0.35, 0.98, -4.65);
    this.group.add(car);
  }

  private buildFamilySilhouettes(): void {
    const silhouetteMat = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0x0f1216,
      roughness: 0.92,
      metalness: 0.05,
    }));
    const specs: ReadonlyArray<{ x: number; z: number; scale: number; yaw: number }> = [
      { x: 1.25, z: -2.6, scale: 1.0, yaw: -0.45 },   // father/adult near passenger door
      { x: 1.65, z: -1.55, scale: 0.92, yaw: -0.65 }, // mother/adult slightly closer
      { x: 1.18, z: -0.95, scale: 0.68, yaw: -0.3 },  // younger sibling
    ];
    const bodyGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.23, 0.96, 8));
    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.145, 10, 8));
    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.075, 0.58, 6));

    for (const spec of specs) {
      const fig = new THREE.Group();
      fig.position.set(spec.x, 0, spec.z);
      fig.rotation.y = spec.yaw;
      fig.scale.setScalar(spec.scale);

      const torso = new THREE.Mesh(bodyGeo, silhouetteMat);
      torso.position.y = 0.98;
      fig.add(torso);

      const head = new THREE.Mesh(headGeo, silhouetteMat);
      head.position.y = 1.62;
      fig.add(head);

      const leftLeg = new THREE.Mesh(legGeo, silhouetteMat);
      leftLeg.position.set(-0.09, 0.29, 0);
      fig.add(leftLeg);

      const rightLeg = new THREE.Mesh(legGeo, silhouetteMat);
      rightLeg.position.set(0.09, 0.29, 0);
      fig.add(rightLeg);

      this.familyFigures.push(fig);
      this.group.add(fig);
    }
  }

  setVisible(visible: boolean): void {
    if (this.disposed) return;
    this.group.visible = visible;
  }

  update(
    dt: number,
    elapsed: number,
    phase: ColdOpenPhase,
    cameraPos: Vec3,
    lookAt: Vec3,
    reducedMotion: boolean,
  ): void {
    if (this.disposed) return;
    const activeInDiorama = phase === 'car' || phase === 'forestWalk';
    this.group.visible = activeInDiorama;
    if (!activeInDiorama) return;

    // Blinking amber hazard lights (~1.6 Hz square wave with soft edge)
    const blinkPhase = (elapsed * 1.6) % 1;
    const blinkOn = blinkPhase < 0.45 ? 1 : 0.04;
    for (const mat of this.hazardBulbs) {
      mat.emissiveIntensity = blinkOn * 3.4;
    }
    for (const light of this.hazardLights) {
      light.intensity = blinkOn * 16;
    }

    // Gentle idle breathing sway for the 3 family silhouettes
    if (!reducedMotion) {
      for (let i = 0; i < this.familyFigures.length; i += 1) {
        const fig = this.familyFigures[i];
        fig.rotation.z = Math.sin(elapsed * (1.2 + i * 0.22) + i * 1.7) * 0.022;
      }
    }

    // Update rising hood steam/smoke particles
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    for (let i = 0; i < this.smokeCount; i += 1) {
      const p = this.smokeParticles[i];
      p.age += safeDt;
      if (p.age >= p.life) {
        p.age = 0;
        p.x = ((i * 37) % 100) / 100 * 0.56 - 0.28;
        p.y = 0;
        p.z = ((i * 53) % 100) / 100 * 0.36 - 0.18;
      } else {
        p.x += (p.vx + Math.sin(elapsed * 0.9 + i) * 0.06) * safeDt;
        p.y += p.vy * safeDt;
        p.z += p.vz * safeDt;
      }
      this.smokePositions[i * 3] = p.x;
      this.smokePositions[i * 3 + 1] = p.y;
      this.smokePositions[i * 3 + 2] = p.z;
    }
    const posAttr = this.smokeGeometry.getAttribute('position');
    if (posAttr instanceof THREE.BufferAttribute) {
      posAttr.needsUpdate = true;
    }

    // Handheld flashlight beam follows camera during Shot 2 (walking away into fog)
    const showWalkBeam = phase === 'forestWalk';
    this.walkFlashlight.visible = showWalkBeam;
    this.walkBeamCone.visible = showWalkBeam;
    if (showWalkBeam) {
      const lx = cameraPos.x - this.origin.x + 0.18;
      const ly = cameraPos.y - this.origin.y - 0.18;
      const lz = cameraPos.z - this.origin.z - 0.12;
      const tx = lookAt.x - this.origin.x;
      const ty = lookAt.y - this.origin.y - 0.08;
      const tz = lookAt.z - this.origin.z;

      this.walkFlashlight.position.set(lx, ly, lz);
      this.walkFlashTarget.position.set(tx, ty, tz);
      this.walkBeamCone.position.set(lx, ly, lz);
      this.walkBeamCone.lookAt(lookAt.x, lookAt.y - 0.08, lookAt.z);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.visible = false;
    this.group.parent?.remove(this.group);
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
    for (const tex of this.textures) {
      tex.dispose();
    }
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.hazardBulbs.length = 0;
    this.hazardLights.length = 0;
    this.familyFigures.length = 0;
  }
}
