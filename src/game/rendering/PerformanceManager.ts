import { GraphicsPreset } from '../types.ts';

export type QualityTier = 'low' | 'medium' | 'high';
export type RenderBackend = 'webgl2' | 'webgl1' | 'canvas3d';

export interface PerformanceProfile {
  tier: QualityTier;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  maxPixelRatio: number;
  minRenderScale: number;
  aiIntervalScale: number;
  rainCount: number;
  maxBackbufferWidth: number;
  maxBackbufferHeight: number;
}

const TIER_PROFILES: Record<QualityTier, PerformanceProfile> = {
  low: {
    tier: 'low',
    shadowMapSize: 512,
    shadowsEnabled: false,
    maxPixelRatio: 1.0,
    minRenderScale: 0.5,
    aiIntervalScale: 1.55,
    rainCount: 140,
    maxBackbufferWidth: 1280,
    maxBackbufferHeight: 720,
  },
  medium: {
    tier: 'medium',
    shadowMapSize: 1024,
    shadowsEnabled: true,
    maxPixelRatio: 1.35,
    minRenderScale: 0.72,
    aiIntervalScale: 1.1,
    rainCount: 520,
    maxBackbufferWidth: 1920,
    maxBackbufferHeight: 1080,
  },
  high: {
    tier: 'high',
    shadowMapSize: 2048,
    shadowsEnabled: true,
    maxPixelRatio: 1.85,
    minRenderScale: 0.85,
    aiIntervalScale: 1.0,
    rainCount: 900,
    maxBackbufferWidth: 2560,
    maxBackbufferHeight: 1440,
  },
};

export interface GpuProbeResult {
  backend: RenderBackend;
  isSoftwareGl: boolean;
  isLowEndTv: boolean;
  isWebGL1: boolean;
  isCanvasFallback: boolean;
  lowMem: boolean;
  supportsInstancing: boolean;
  supportsHighpFrag: boolean;
  maxTextureSize: number;
  rendererString: string;
  recommendedTier: QualityTier;
}

const LOW_END_GPU_RE =
  /Mali-4|Mali-T6|Mali-T7|Mali-T8|Mali-G31|Mali-G51|PowerVR|VideoCore|Vivante|Immersion|Adreno \(TM\) 3|Adreno \(TM\) 4|Adreno \(TM\) 50/i;

function getDeviceHardwareHints(): { cores: number; deviceMemoryGb: number } {
  if (typeof navigator === 'undefined') return { cores: 4, deviceMemoryGb: 4 };
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    cores: nav.hardwareConcurrency || 4,
    deviceMemoryGb: typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : 4,
  };
}

/**
 * Inspects an already-created live WebGL context without allocating or losing a throwaway context.
 * On low-RAM Android TV WebViews (e.g. Xiaomi Mi TV Stick Mali-450/G31), back-to-back context
 * creation and WEBGL_lose_context calls can exhaust the single GPU slot.
 */
export function probeGpuFromContext(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null,
  backend: RenderBackend,
): GpuProbeResult {
  const { cores, deviceMemoryGb } = getDeviceHardwareHints();

  if (!gl || backend === 'canvas3d') {
    return {
      backend: 'canvas3d',
      isSoftwareGl: false,
      isLowEndTv: true,
      isWebGL1: false,
      isCanvasFallback: true,
      lowMem: true,
      supportsInstancing: false,
      supportsHighpFrag: false,
      maxTextureSize: 1024,
      rendererString: '3D Perspective Canvas',
      recommendedTier: 'low',
    };
  }

  let gpu = 'Unknown GPU';
  let maxTextureSize = 2048;
  let supportsInstancing = backend === 'webgl2';
  let supportsHighpFrag = backend === 'webgl2';

  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    gpu = String(gl.getParameter(param) ?? 'Unknown GPU');
  } catch {
    gpu = backend === 'webgl1' ? 'WebGL 1 GPU' : 'WebGL 2 GPU';
  }

  try {
    const mts = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
    if (Number.isFinite(mts) && mts >= 256) maxTextureSize = mts;
  } catch {
    // Keep conservative default
  }

  if (backend === 'webgl1') {
    try {
      supportsInstancing = Boolean(gl.getExtension('ANGLE_instanced_arrays'));
    } catch {
      supportsInstancing = false;
    }
    try {
      const fmt = gl.getShaderPrecisionFormat?.(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      supportsHighpFrag = Boolean(fmt && fmt.precision > 0);
    } catch {
      supportsHighpFrag = false;
    }
  }

  const isWebGL1 = backend === 'webgl1';
  const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  // Real low-end TV/mobile GPUs (Mi TV Stick 1080p Mali-450 MP3 is WebGL1-only; 4K is Mali-G31 MP2)
  const isLowEndTv =
    !isSoftwareGl &&
    (isWebGL1 || LOW_END_GPU_RE.test(gpu) || deviceMemoryGb <= 1.5 || maxTextureSize <= 2048);
  const lowMem = !isSoftwareGl && (isLowEndTv || deviceMemoryGb <= 2);

  let recommendedTier: QualityTier = 'high';
  if (isSoftwareGl) {
    // Keep scene content identical on software GL; the renderer guard disables AA/shadows/pacing only.
    recommendedTier = 'medium';
  } else if (isLowEndTv || cores <= 4) {
    recommendedTier = 'low';
  } else if (/Mali-G5|Mali-G7|Adreno \(TM\) 6|Intel|Apple GPU/i.test(gpu)) {
    recommendedTier = 'medium';
  }

  return {
    backend,
    isSoftwareGl,
    isLowEndTv,
    isWebGL1,
    isCanvasFallback: false,
    lowMem,
    supportsInstancing,
    supportsHighpFrag,
    maxTextureSize,
    rendererString: gpu,
    recommendedTier,
  };
}

export function formatBackendLabel(probe: GpuProbeResult, fallbackReason?: string): string {
  if (probe.isCanvasFallback) {
    return fallbackReason ? `3D Canvas (WebGL off)` : '3D Canvas Fallback';
  }
  const api = probe.isWebGL1 ? 'WebGL1' : 'WebGL2';
  const cleanGpu = probe.rendererString.replace(/^ANGLE \((.*)\)$/, '$1').trim();
  const shortGpu = cleanGpu.length > 32 ? `${cleanGpu.slice(0, 31)}…` : cleanGpu;
  return `${api} · ${shortGpu}`;
}

export class PerformanceManager {
  public readonly probe: GpuProbeResult;
  public activeTier: QualityTier;
  public renderScale = 1.0;
  public fps = 60;
  private frameTimes: number[] = [];
  private lastAdjustTime = 0;

  constructor(initialPreset: GraphicsPreset = 'auto', probe?: GpuProbeResult) {
    this.probe = probe ?? probeGpuFromContext(null, 'canvas3d');
    this.activeTier = initialPreset === 'auto' ? this.probe.recommendedTier : initialPreset;
    this.renderScale = this.getInitialRenderScale();
  }

  private getInitialRenderScale(): number {
    if (this.probe.isSoftwareGl) return 1.0;
    if (this.probe.isCanvasFallback) return this.activeTier === 'low' ? 0.8 : 0.9;
    if (this.activeTier === 'low' && (this.probe.isWebGL1 || this.probe.isLowEndTv)) return 0.78;
    return 1.0;
  }

  public setPreset(preset: GraphicsPreset): PerformanceProfile {
    this.activeTier = preset === 'auto' ? this.probe.recommendedTier : preset;
    this.renderScale = this.getInitialRenderScale();
    this.frameTimes.length = 0;
    return this.getProfile();
  }

  public getProfile(): PerformanceProfile {
    const base = TIER_PROFILES[this.activeTier];
    if (this.activeTier === 'low' && (this.probe.isWebGL1 || this.probe.isLowEndTv || this.probe.isCanvasFallback)) {
      return {
        ...base,
        maxBackbufferWidth: 960,
        maxBackbufferHeight: 540,
      };
    }
    return base;
  }

  /**
   * True when running on constrained real GPUs/TV sticks (never triggered solely by software GL
   * so desktop/headless visuals keep full PBR fidelity).
   */
  public useLowCostShading(): boolean {
    if (this.probe.isSoftwareGl) return false;
    return this.probe.isWebGL1 || this.probe.isLowEndTv || this.activeTier === 'low';
  }

  public useLowMemoryTextures(): boolean {
    if (this.probe.isSoftwareGl) return false;
    return this.probe.lowMem || this.probe.isWebGL1 || this.activeTier === 'low';
  }

  /**
   * Records frame delta and adjusts dynamic resolution scale gently when running on real GPUs.
   * Returns true if pixel ratio / backbuffer size should be updated.
   */
  public recordFrame(dtSeconds: number, nowMs: number): boolean {
    if (dtSeconds <= 0 || dtSeconds > 1) return false;
    this.frameTimes.push(dtSeconds);
    if (this.frameTimes.length > 30) this.frameTimes.shift();

    const avgDt = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.fps = Math.min(144, Math.max(1, 1 / avgDt));

    if (this.probe.isSoftwareGl) {
      this.renderScale = 1.0;
      return false;
    }

    if (nowMs - this.lastAdjustTime < 1500 || this.frameTimes.length < 18) return false;
    const profile = this.getProfile();
    const prev = this.renderScale;

    if (this.fps < 27 && this.renderScale > profile.minRenderScale) {
      this.renderScale = Math.max(profile.minRenderScale, this.renderScale - 0.08);
    } else if (this.fps < 46 && this.activeTier === 'high' && this.renderScale > 0.85) {
      this.renderScale = Math.max(0.85, this.renderScale - 0.05);
    } else if (this.fps > 52 && this.renderScale < 1.0) {
      this.renderScale = Math.min(1.0, this.renderScale + 0.05);
    }

    if (Math.abs(this.renderScale - prev) > 0.005) {
      this.lastAdjustTime = nowMs;
      return true;
    }
    return false;
  }

  public getEffectivePixelRatio(cssW?: number, cssH?: number): number {
    if (this.probe.isSoftwareGl) return 1.0;
    const profile = this.getProfile();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    let capped = Math.min(profile.maxPixelRatio, dpr);

    if (cssW && cssH && cssW > 0 && cssH > 0) {
      const capW = profile.maxBackbufferWidth / cssW;
      const capH = profile.maxBackbufferHeight / cssH;
      capped = Math.min(capped, capW, capH);
    }

    return Math.max(0.35, capped * this.renderScale);
  }
}
