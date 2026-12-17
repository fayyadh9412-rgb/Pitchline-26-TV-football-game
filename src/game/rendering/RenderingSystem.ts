import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MatchEngine } from '../core/MatchEngine.ts';
import { CameraMode, GraphicsPreset, WeatherType } from '../types.ts';
import { AnimationController } from './AnimationController.ts';
import { CameraManager } from './CameraManager.ts';
import { IRenderSystem } from './IRenderSystem.ts';
import {
  GpuProbeResult,
  PerformanceManager,
  RenderBackend,
  formatBackendLabel,
  probeGpuFromContext,
} from './PerformanceManager.ts';
import { PlayerRig, buildPlayerRig } from './PlayerMeshBuilder.ts';
import { StadiumHandles, buildStadium } from './StadiumBuilder.ts';
import { createContactShadowTexture, createFootballTextures, createSkyTexture } from './Textures.ts';

// Pre-allocated math helpers (zero GC inside render loop)
const _spinAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();

interface ContextCandidate {
  id: 'webgl2' | 'webgl' | 'experimental-webgl';
  backend: RenderBackend;
  attrs: WebGLContextAttributes;
}

interface AcquiredRenderer {
  renderer: THREE.WebGLRenderer;
  probe: GpuProbeResult;
  antialias: boolean;
}

function acquireWebGLRenderer(initialGraphics: GraphicsPreset): AcquiredRenderer {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null;
  const cores = nav?.hardwareConcurrency || 4;
  const devMem = typeof nav?.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : 4;
  // Hardware-capability check (never UA sniffing): skip MSAA first on 4-core / <=2GB devices (e.g. Mi TV Stick)
  const preferNoAA = initialGraphics === 'low' || cores <= 4 || devMem <= 2;

  const candidates: ContextCandidate[] = [];
  if (!preferNoAA) {
    candidates.push({
      id: 'webgl2',
      backend: 'webgl2',
      attrs: { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false },
    });
  }
  candidates.push(
    {
      id: 'webgl2',
      backend: 'webgl2',
      attrs: { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false },
    },
    {
      id: 'webgl2',
      backend: 'webgl2',
      attrs: { antialias: false, failIfMajorPerformanceCaveat: false },
    },
    {
      id: 'webgl2',
      backend: 'webgl2',
      attrs: {},
    },
    {
      id: 'webgl',
      backend: 'webgl1',
      attrs: { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false },
    },
    {
      id: 'webgl',
      backend: 'webgl1',
      attrs: { antialias: false, failIfMajorPerformanceCaveat: false },
    },
    {
      id: 'webgl',
      backend: 'webgl1',
      attrs: {},
    },
    {
      id: 'experimental-webgl',
      backend: 'webgl1',
      attrs: { antialias: false, failIfMajorPerformanceCaveat: false },
    },
  );

  const errors: string[] = [];

  for (const cand of candidates) {
    // Use a fresh canvas per attempt because Chromium sticky-locks a canvas to its first context ID
    const canvas = document.createElement('canvas');
    let rawGl: RenderingContext | null = null;
    try {
      rawGl = canvas.getContext(cand.id, cand.attrs);
    } catch (err) {
      errors.push(`${cand.id}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }

    if (!rawGl) continue;
    const gl = rawGl as WebGLRenderingContext | WebGL2RenderingContext;
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      errors.push(`${cand.id}: context immediately lost`);
      continue;
    }

    // Probe directly on the live context without allocating/losing a throwaway probe context
    const probe = probeGpuFromContext(gl, cand.backend);
    const useMediump = probe.isWebGL1 || !probe.supportsHighpFrag || probe.isLowEndTv;
    const antialias = Boolean(cand.attrs.antialias) && !probe.isSoftwareGl && !probe.isLowEndTv;

    try {
      const params: THREE.WebGLRendererParameters = {
        canvas,
        context: gl,
        antialias,
        alpha: false,
        depth: true,
        stencil: false,
        precision: useMediump ? 'mediump' : 'highp',
        powerPreference: cand.attrs.powerPreference ?? 'default',
        failIfMajorPerformanceCaveat: false,
      };
      const renderer =
        cand.backend === 'webgl1'
          ? new THREE.WebGL1Renderer(params)
          : new THREE.WebGLRenderer(params);

      return { renderer, probe, antialias };
    } catch (err) {
      errors.push(`${cand.id} init: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const summary = errors.length > 0 ? errors.slice(0, 3).join(' | ') : 'webgl2/webgl contexts returned null';
  throw new Error(`WebGL unavailable (${summary})`);
}

export class RenderingSystem implements IRenderSystem {
  private readonly container: HTMLElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly perf: PerformanceManager;
  public readonly backendLabel: string;
  public readonly camMgr = new CameraManager();
  public readonly animCtrl = new AnimationController();

  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly envRT: THREE.WebGLRenderTarget | null = null;
  private readonly skyMesh: THREE.Mesh;
  private skyTex: THREE.CanvasTexture | null = null;
  private readonly shadowTex: THREE.CanvasTexture;

  private readonly ballMesh: THREE.Mesh;
  private readonly ballShadow: THREE.Mesh;
  private readonly ballTextures: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture | null };

  // Diegetic 3D on-pitch indicators (zero clutter)
  private readonly p1Ring: THREE.Mesh;
  private readonly p1PowerArc: THREE.Mesh;
  private readonly p2Ring: THREE.Mesh;
  private readonly passTargetRing: THREE.Mesh;
  private readonly aimArrow: THREE.Group;

  // Pooled rain particle streaks
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly maxRain = 900;

  private stadium: StadiumHandles | null = null;
  private playerRigs = new Map<string, PlayerRig>();
  private lastEngine: MatchEngine | null = null;
  private activeLowCostShading: boolean;
  private currentWeather: WeatherType = 'night';
  private contextLost = false;
  private disposed = false;

  constructor(container: HTMLElement, initialGraphics: GraphicsPreset) {
    this.container = container;

    const acquired = acquireWebGLRenderer(initialGraphics);
    this.renderer = acquired.renderer;
    this.perf = new PerformanceManager(initialGraphics, acquired.probe);
    this.backendLabel = formatBackendLabel(acquired.probe);
    this.activeLowCostShading = this.perf.useLowCostShading();

    const isSoftwareGl = this.perf.probe.isSoftwareGl;
    const isWebGL1 = this.perf.probe.isWebGL1;
    const profile = this.perf.getProfile();

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const allowShadows = !isSoftwareGl && !isWebGL1 && profile.shadowsEnabled;
    this.renderer.shadowMap.enabled = allowShadows;
    this.renderer.shadowMap.type = profile.tier === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;

    const initW = container.clientWidth || window.innerWidth || 1280;
    const initH = Math.max(1, container.clientHeight || window.innerHeight || 720);
    this.renderer.setPixelRatio(this.perf.getEffectivePixelRatio(initW, initH));
    this.renderer.setSize(initW, initH, false);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c1628');
    this.scene.fog = new THREE.Fog('#172740', 115, 290);

    // Procedural RoomEnvironment reflections (skipped on WebGL1 / constrained TV GPUs; guarded against missing float RT support)
    if (!isWebGL1 && !this.perf.probe.isLowEndTv) {
      let pmrem: THREE.PMREMGenerator | null = null;
      try {
        pmrem = new THREE.PMREMGenerator(this.renderer);
        this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        this.scene.environment = this.envRT.texture;
      } catch {
        this.envRT = null;
        this.scene.environment = null;
      } finally {
        pmrem?.dispose();
      }
    }

    this.camera = new THREE.PerspectiveCamera(36, initW / initH, 1.2, 460);

    // Sky dome
    const skyGeo = new THREE.SphereGeometry(310, this.activeLowCostShading ? 12 : 20, this.activeLowCostShading ? 8 : 14);
    const skyMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    // 3-point stadium lighting rig (1 shadow caster for crisp performance)
    this.hemiLight = new THREE.HemisphereLight('#9ec5ff', '#458042', 0.88);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#fff2d6', 2.0);
    this.keyLight.position.set(38, 62, 42);
    this.keyLight.castShadow = allowShadows;
    this.keyLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 185;
    const d = 52;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight('#b6d4ff', 0.65);
    this.rimLight.position.set(-45, 36, -50);
    this.scene.add(this.rimLight);

    this.shadowTex = createContactShadowTexture();

    // Football mesh (single authoritative ball object — never duplicated!)
    const lowMem = this.perf.useLowMemoryTextures();
    this.ballTextures = createFootballTextures(lowMem, !this.activeLowCostShading);
    const ballGeo = new THREE.SphereGeometry(0.11, this.activeLowCostShading ? 12 : 18, this.activeLowCostShading ? 10 : 14);
    const ballMat = this.activeLowCostShading
      ? new THREE.MeshLambertMaterial({ map: this.ballTextures.map })
      : new THREE.MeshStandardMaterial({
          map: this.ballTextures.map,
          bumpMap: this.ballTextures.bumpMap ?? undefined,
          bumpScale: 0.008,
          roughness: 0.36,
          metalness: 0.05,
        });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = allowShadows;
    this.scene.add(this.ballMesh);

    this.ballShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.55, 0.55),
      new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.58,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.032;
    this.ballShadow.renderOrder = 3;
    this.scene.add(this.ballShadow);

    // On-pitch active player & aiming rings
    const ringSegs = this.activeLowCostShading ? 16 : 28;
    this.p1Ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.82, ringSegs),
      new THREE.MeshBasicMaterial({
        color: '#b8f22d',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.p1Ring.rotation.x = -Math.PI / 2;
    this.p1Ring.position.y = 0.044;
    this.p1Ring.renderOrder = 4;
    this.scene.add(this.p1Ring);

    this.p1PowerArc = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.08, ringSegs),
      new THREE.MeshBasicMaterial({
        color: '#f97316',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.p1PowerArc.rotation.x = -Math.PI / 2;
    this.p1PowerArc.position.y = 0.048;
    this.p1PowerArc.renderOrder = 4;
    this.p1PowerArc.visible = false;
    this.scene.add(this.p1PowerArc);

    this.p2Ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.82, ringSegs),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.p2Ring.rotation.x = -Math.PI / 2;
    this.p2Ring.position.y = 0.044;
    this.p2Ring.renderOrder = 4;
    this.p2Ring.visible = false;
    this.scene.add(this.p2Ring);

    this.passTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.50, 0.68, ringSegs),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.passTargetRing.rotation.x = -Math.PI / 2;
    this.passTargetRing.position.y = 0.038;
    this.passTargetRing.renderOrder = 4;
    this.passTargetRing.visible = false;
    this.scene.add(this.passTargetRing);

    // Set-piece aiming arrow
    this.aimArrow = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 0.22),
      new THREE.MeshBasicMaterial({
        color: '#b8f22d',
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      }),
    );
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.set(2.9, 0.055, 0);
    shaft.renderOrder = 5;
    this.aimArrow.add(shaft);
    const tipShape = new THREE.ConeGeometry(0.36, 0.85, 3);
    tipShape.rotateZ(-Math.PI / 2);
    const tip = new THREE.Mesh(
      tipShape,
      new THREE.MeshBasicMaterial({
        color: '#b8f22d',
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    );
    tip.position.set(5.6, 0.065, 0);
    tip.renderOrder = 5;
    this.aimArrow.add(tip);
    this.aimArrow.visible = false;
    this.scene.add(this.aimArrow);

    // Pooled rain streaks
    this.rainPositions = new Float32Array(this.maxRain * 2 * 3);
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#cbd5e1',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.initRainPool();
    this.scene.add(this.rainLines);
  }

  private getMaxAnisotropy(): number {
    try {
      return this.renderer.capabilities.getMaxAnisotropy() || 1;
    } catch {
      return 1;
    }
  }

  private updateResolution(): void {
    const w = this.container.clientWidth || window.innerWidth || 1280;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 720);
    this.renderer.setPixelRatio(this.perf.getEffectivePixelRatio(w, h));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private initRainPool(): void {
    for (let i = 0; i < this.maxRain; i++) {
      const x = (Math.random() - 0.5) * 90;
      const y = Math.random() * 26;
      const z = (Math.random() - 0.5) * 70;
      this.setRainDrop(i, x, y, z);
    }
  }

  private setRainDrop(i: number, x: number, y: number, z: number): void {
    const idx = i * 6;
    this.rainPositions[idx] = x;
    this.rainPositions[idx + 1] = y;
    this.rainPositions[idx + 2] = z;
    this.rainPositions[idx + 3] = x - 0.22;
    this.rainPositions[idx + 4] = y - 1.15;
    this.rainPositions[idx + 5] = z;
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = () => {
    this.contextLost = false;
    if (this.lastEngine && !this.disposed) {
      try {
        this.loadMatch(this.lastEngine);
      } catch {
        // Ignore if driver is still recovering
      }
    }
  };

  public applyGraphicsPreset(preset: GraphicsPreset): void {
    const profile = this.perf.setPreset(preset);
    const isSoftwareGl = this.perf.probe.isSoftwareGl;
    const isWebGL1 = this.perf.probe.isWebGL1;
    this.updateResolution();
    const allowShadows = !isSoftwareGl && !isWebGL1 && profile.shadowsEnabled;
    this.renderer.shadowMap.enabled = allowShadows;
    this.keyLight.castShadow = allowShadows;
    if (allowShadows && this.keyLight.shadow.mapSize.width !== profile.shadowMapSize) {
      this.keyLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    const nextLowCost = this.perf.useLowCostShading();
    if (nextLowCost !== this.activeLowCostShading && this.lastEngine) {
      this.activeLowCostShading = nextLowCost;
      this.loadMatch(this.lastEngine);
    } else if (this.stadium) {
      this.stadium.pitchMat.needsUpdate = true;
    }
  }

  public applyWeather(weather: WeatherType): void {
    this.currentWeather = weather;
    if (this.skyTex) this.skyTex.dispose();
    this.skyTex = createSkyTexture(weather);
    const skyMat = this.skyMesh.material as THREE.MeshBasicMaterial;
    skyMat.map = this.skyTex;
    skyMat.needsUpdate = true;

    // Slightly lift hemisphere light when PMREM IBL or PBR shading is disabled on low-end GPUs
    const hemiBoost = this.envRT === null || this.activeLowCostShading ? 1.28 : 1.0;

    const fog = this.scene.fog as THREE.Fog;
    if (weather === 'sunny') {
      this.scene.background = new THREE.Color('#b7d6ee');
      fog.color.set('#cfe2ee');
      fog.near = 140;
      fog.far = 340;
      this.keyLight.color.set('#fff4dc');
      this.keyLight.intensity = 2.35;
      this.keyLight.position.set(48, 72, 36);
      this.hemiLight.color.set('#b9dcff');
      this.hemiLight.groundColor.set('#569e4c');
      this.hemiLight.intensity = 0.95 * hemiBoost;
      this.rimLight.color.set('#dceeff');
      this.rimLight.intensity = 0.45;
      this.renderer.toneMappingExposure = 1.04;
      this.rainLines.visible = false;
    } else if (weather === 'cloudy') {
      this.scene.background = new THREE.Color('#95a3b0');
      fog.color.set('#9eaab5');
      fog.near = 110;
      fog.far = 285;
      this.keyLight.color.set('#f1f5f9');
      this.keyLight.intensity = 1.55;
      this.keyLight.position.set(22, 68, 28);
      this.hemiLight.color.set('#cbd5e1');
      this.hemiLight.groundColor.set('#4b8548');
      this.hemiLight.intensity = 1.15 * hemiBoost;
      this.rimLight.color.set('#e2e8f0');
      this.rimLight.intensity = 0.4;
      this.renderer.toneMappingExposure = 1.05;
      this.rainLines.visible = false;
    } else if (weather === 'rainy') {
      this.scene.background = new THREE.Color('#3b4a59');
      fog.color.set('#435363');
      fog.near = 75;
      fog.far = 225;
      this.keyLight.color.set('#dbeafe');
      this.keyLight.intensity = 1.75;
      this.keyLight.position.set(34, 58, 40);
      this.hemiLight.color.set('#94a3b8');
      this.hemiLight.groundColor.set('#3a6d42');
      this.hemiLight.intensity = 0.92 * hemiBoost;
      this.rimLight.color.set('#93c5fd');
      this.rimLight.intensity = 0.65;
      this.renderer.toneMappingExposure = 1.08;
      this.rainLines.visible = true;
    } else {
      this.scene.background = new THREE.Color('#0c1628');
      fog.color.set('#14233b');
      fog.near = 105;
      fog.far = 280;
      this.keyLight.color.set('#fff5e4');
      this.keyLight.intensity = 2.15;
      this.keyLight.position.set(40, 62, 46);
      this.hemiLight.color.set('#7aa7e8');
      this.hemiLight.groundColor.set('#3f7a46');
      this.hemiLight.intensity = 0.82 * hemiBoost;
      this.rimLight.color.set('#cfe4ff');
      this.rimLight.intensity = 0.78;
      this.renderer.toneMappingExposure = 1.12;
      this.rainLines.visible = false;
    }

    this.stadium?.updateWeatherVisuals(weather);
  }

  public loadMatch(engine: MatchEngine): void {
    this.lastEngine = engine;

    if (this.stadium) {
      this.scene.remove(this.stadium.group);
      this.stadium.dispose();
      this.stadium = null;
    }
    this.playerRigs.forEach((rig) => {
      this.scene.remove(rig.root);
      rig.dispose();
    });
    this.playerRigs.clear();

    const homeKit = engine.getActiveKit('home');
    const awayKit = engine.getActiveKit('away');
    const { isSoftwareGl, isWebGL1, isLowEndTv, supportsInstancing } = this.perf.probe;
    const allowShadows = !isSoftwareGl && !isWebGL1 && this.perf.getProfile().shadowsEnabled;
    const lowCostShading = this.perf.useLowCostShading();
    const lowMem = this.perf.useLowMemoryTextures();
    this.activeLowCostShading = lowCostShading;

    this.stadium = buildStadium(
      engine.pitch,
      engine.config.homeTeam.name,
      engine.config.awayTeam.name,
      homeKit.primary,
      awayKit.primary,
      this.getMaxAnisotropy(),
      allowShadows,
      { lowCostShading, lowMem, supportsInstancing },
    );
    this.scene.add(this.stadium.group);

    for (const p of engine.players) {
      const kit = p.team === 'home' ? homeKit : awayKit;
      const rig = buildPlayerRig(p.profile, kit, this.shadowTex, allowShadows, lowCostShading, lowMem);
      rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
      rig.root.rotation.y = Math.PI / 2 - p.facing;
      this.scene.add(rig.root);
      this.playerRigs.set(p.id, rig);
    }

    this.applyWeather(engine.config.weather);
    this.camMgr.reset();

    // Pre-warm shaders only on faster hardware WebGL2 GPUs (avoids long startup stall on Mali-450/G31 & software GL)
    if (!isSoftwareGl && !isWebGL1 && !isLowEndTv) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // Non-fatal; shaders will compile on demand
      }
    }
  }

  public resize(): void {
    if (this.disposed) return;
    this.updateResolution();
  }

  public render(engine: MatchEngine, cameraMode: CameraMode, alpha: number, dt: number, nowMs: number, p1Power: number): void {
    if (this.disposed || this.contextLost) return;

    if (this.perf.recordFrame(dt, nowMs)) {
      this.updateResolution();
    }
    engine.qualityAIIntervalScale = this.perf.getProfile().aiIntervalScale;

    const isReplay = engine.phase === 'goal_replay' && engine.replaySnapshot.length > 0;
    const replayFrame = isReplay
      ? engine.replaySnapshot[Math.min(engine.replaySnapshot.length - 1, Math.floor(engine.replayPlayIdx))]
      : null;

    // 1. Update ball transform & spin rotation
    let bx = THREE.MathUtils.lerp(engine.ball.prevPos.x, engine.ball.pos.x, alpha);
    let by = THREE.MathUtils.lerp(engine.ball.prevPos.y, engine.ball.pos.y, alpha);
    let bz = THREE.MathUtils.lerp(engine.ball.prevPos.z, engine.ball.pos.z, alpha);
    let sx = engine.ball.spin.x;
    let sy = engine.ball.spin.y;
    let sz = engine.ball.spin.z;
    if (replayFrame) {
      [bx, by, bz] = replayFrame.ballPos;
      [sx, sy, sz] = replayFrame.ballSpin;
    }

    const visScale = cameraMode === 'tactical' ? 1.48 : cameraMode === 'broadcast' ? 1.28 : 1.12;
    this.ballMesh.scale.setScalar(visScale);
    this.ballMesh.position.set(bx, Math.max(engine.ball.radius * visScale, by), bz);

    const spinMag = Math.hypot(sx, sy, sz);
    if (spinMag > 0.05) {
      _spinAxis.set(sx / spinMag, sy / spinMag, sz / spinMag);
      _deltaQuat.setFromAxisAngle(_spinAxis, spinMag * dt * (isReplay ? 0.6 : 1));
      this.ballMesh.quaternion.premultiply(_deltaQuat);
    }

    this.ballShadow.position.set(bx, 0.032, bz);
    const altScale = Math.max(0.45, 1.0 - by * 0.09) * visScale;
    this.ballShadow.scale.setScalar(altScale);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.15, 0.62 - by * 0.08);

    // 2. Update players
    let focusedPlayer = null;
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      const rig = this.playerRigs.get(p.id);
      if (!rig) continue;

      if (p.sentOff) {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;

      if (replayFrame && replayFrame.players[i]) {
        const [rx, ry, rz, rFacing, rAction, rStride] = replayFrame.players[i];
        rig.root.position.set(rx, ry, rz);
        rig.root.rotation.y = Math.PI / 2 - rFacing;
        this.animCtrl.updateRig(rig, p, dt, rAction, rStride, engine.simTime);
      } else {
        const px = THREE.MathUtils.lerp(p.prevPos.x, p.pos.x, alpha);
        const py = THREE.MathUtils.lerp(p.prevPos.y, p.pos.y, alpha);
        const pz = THREE.MathUtils.lerp(p.prevPos.z, p.pos.z, alpha);
        rig.root.position.set(px, py, pz);
        rig.root.rotation.y = Math.PI / 2 - p.facing;
        this.animCtrl.updateRig(rig, p, dt, undefined, undefined, engine.simTime);
      }

      if (p.isControlledBy === 1) focusedPlayer = p;
    }

    // 3. Update diegetic on-pitch indicators
    const showIndicators = engine.config.mode !== 'attract' && !isReplay && engine.phase !== 'goal_scored';
    if (showIndicators && focusedPlayer) {
      this.p1Ring.visible = true;
      this.p1Ring.position.set(focusedPlayer.pos.x, 0.044, focusedPlayer.pos.z);
      const ringMat = this.p1Ring.material as THREE.MeshBasicMaterial;
      ringMat.color.set(focusedPlayer.hasBall ? '#d9ff2e' : '#f8fafc');
      if (p1Power > 0.04) {
        this.p1PowerArc.visible = true;
        this.p1PowerArc.position.set(focusedPlayer.pos.x, 0.048, focusedPlayer.pos.z);
        this.p1PowerArc.scale.setScalar(0.82 + p1Power * 0.45);
        (this.p1PowerArc.material as THREE.MeshBasicMaterial).color.set(p1Power > 0.82 ? '#ef4444' : p1Power > 0.45 ? '#f59e0b' : '#b8f22d');
      } else {
        this.p1PowerArc.visible = false;
      }
    } else {
      this.p1Ring.visible = false;
      this.p1PowerArc.visible = false;
    }

    const p2 = engine.p2Id ? engine.players.find((x) => x.id === engine.p2Id) : null;
    if (showIndicators && p2 && !p2.sentOff) {
      this.p2Ring.visible = true;
      this.p2Ring.position.set(p2.pos.x, 0.044, p2.pos.z);
    } else {
      this.p2Ring.visible = false;
    }

    const passTarget = showIndicators && engine.passTargetId
      ? engine.players.find((x) => x.id === engine.passTargetId)
      : null;
    if (passTarget && !passTarget.sentOff) {
      this.passTargetRing.visible = true;
      this.passTargetRing.position.set(passTarget.pos.x, 0.038, passTarget.pos.z);
    } else {
      this.passTargetRing.visible = false;
    }

    const isSetPiece =
      engine.phase === 'kickoff' || engine.phase === 'throw_in' || engine.phase === 'goal_kick' ||
      engine.phase === 'corner_kick' || engine.phase === 'free_kick' || engine.phase === 'penalty' ||
      engine.phase === 'penalties_shootout';
    if (showIndicators && isSetPiece && engine.restartTeam && engine.isHumanTeam(engine.restartTeam)) {
      this.aimArrow.visible = true;
      this.aimArrow.position.set(bx, 0, bz);
      this.aimArrow.rotation.y = -engine.setPieceAimAngle;
    } else {
      this.aimArrow.visible = false;
    }

    // 4. Follow shadow frustum loosely around ball
    if (this.keyLight.castShadow) {
      const sxTarget = THREE.MathUtils.clamp(bx, -26, 26);
      const szTarget = THREE.MathUtils.clamp(bz, -14, 14);
      this.keyLight.target.position.set(sxTarget, 0, szTarget);
      this.keyLight.position.set(sxTarget + 36, 62, szTarget + 40);
    }

    // 5. Update stadium dynamic elements
    this.stadium?.updateDynamic(
      engine.simTime,
      dt,
      engine.crowdExcitement,
      engine.ball.netImpactStrength,
      engine.ball.netImpactPos,
    );

    // 6. Update rain droplets centered around ball
    if (this.currentWeather === 'rainy' && this.rainLines.visible) {
      const activeCount = this.perf.getProfile().rainCount;
      this.rainLines.geometry.setDrawRange(0, activeCount * 2);
      const fall = 24 * dt;
      for (let i = 0; i < activeCount; i++) {
        const idx = i * 6;
        let x = this.rainPositions[idx] - fall * 0.16;
        let y = this.rainPositions[idx + 1] - fall;
        let z = this.rainPositions[idx + 2];
        if (y < 0) {
          x = bx + (Math.random() - 0.5) * 85;
          y = 20 + Math.random() * 10;
          z = bz + (Math.random() - 0.5) * 60;
        }
        this.setRainDrop(i, x, y, z);
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // 7. Update camera
    this.camMgr.update(
      this.camera,
      cameraMode,
      engine.phase,
      engine.pitch,
      bx,
      by,
      bz,
      engine.ball.vel.x,
      engine.ball.vel.z,
      focusedPlayer,
      engine.config.mode === 'attract',
      dt,
      engine.simTime,
    );

    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Software-WebGL-safe frame pacing using WebGL2 fenceSync + 80ms breathing room.
   * On hardware GPUs (including Mali-450/G31 WebGL1/2), schedules standard requestAnimationFrame.
   */
  public scheduleNextFrame(cb: () => void, storeId: (id: number) => void): void {
    if (this.disposed) return;
    if (!this.perf.probe.isSoftwareGl) {
      storeId(requestAnimationFrame(cb));
      return;
    }
    if (!this.perf.probe.isWebGL1) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (this.disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (state === gl.UNSIGNALED) {
            storeId(window.setTimeout(poll, 5));
          } else {
            if (sync) gl.deleteSync(sync);
            storeId(window.setTimeout(cb, 80));
          }
        };
        storeId(window.setTimeout(poll, 5));
        return;
      }
    }
    storeId(window.setTimeout(cb, 90));
  }

  public dispose(): void {
    this.disposed = true;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.stadium?.dispose();
    this.playerRigs.forEach((r) => r.dispose());
    this.playerRigs.clear();
    this.envRT?.dispose();
    this.skyTex?.dispose();
    this.shadowTex.dispose();
    this.ballTextures.map.dispose();
    this.ballTextures.bumpMap?.dispose();
    this.renderer.dispose();
  }
}
