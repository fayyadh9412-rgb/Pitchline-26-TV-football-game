import { GraphicsPreset } from '../types.ts';

export type QualityTier = 'low' | 'medium' | 'high';

export interface PerformanceProfile {
  tier: QualityTier;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  maxPixelRatio: number;
  minRenderScale: number;
  aiIntervalScale: number;
  rainCount: number;
}

const TIER_PROFILES: Record<QualityTier, PerformanceProfile> = {
  low: {
    tier: 'low',
    shadowMapSize: 512,
    shadowsEnabled: false,
    maxPixelRatio: 1.0,
    minRenderScale: 0.65,
    aiIntervalScale: 1.45,
    rainCount: 280,
  },
  medium: {
    tier: 'medium',
    shadowMapSize: 1024,
    shadowsEnabled: true,
    maxPixelRatio: 1.35,
    minRenderScale: 0.78,
    aiIntervalScale: 1.1,
    rainCount: 550,
  },
  high: {
    tier: 'high',
    shadowMapSize: 2048,
    shadowsEnabled: true,
    maxPixelRatio: 1.85,
    minRenderScale: 0.85,
    aiIntervalScale: 1.0,
    rainCount: 900,
  },
};

export interface GpuProbeResult {
  isSoftwareGl: boolean;
  rendererString: string;
  recommendedTier: QualityTier;
}

export function probeGpuCapabilities(): GpuProbeResult {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      return { isSoftwareGl: true, rendererString: 'Unavailable', recommendedTier: 'low' };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? 'Unknown');
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    // Low-end Android TV GPUs (Xiaomi Mi TV Stick 1080p Mali-450, 4K Mali-G31, PowerVR GE8300)
    const isLowEndTv = /Mali-4|Mali-T7|Mali-G31|Mali-G51|PowerVR|Adreno \(TM\) 3|Adreno \(TM\) 4|Adreno \(TM\) 50/i.test(gpu);
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;

    let recommendedTier: QualityTier = 'high';
    if (isSoftwareGl) recommendedTier = 'medium'; // scene content stays identical; software guard disables shadows/AA
    else if (isLowEndTv || cores <= 4) recommendedTier = 'low';
    else if (/Mali-G5|Mali-G7|Adreno \(TM\) 6|Intel|Apple GPU/i.test(gpu)) recommendedTier = 'medium';

    return { isSoftwareGl, rendererString: gpu, recommendedTier };
  } catch {
    return { isSoftwareGl: true, rendererString: 'ProbeError', recommendedTier: 'low' };
  }
}

export class PerformanceManager {
  public readonly probe: GpuProbeResult;
  public activeTier: QualityTier;
  public renderScale = 1.0;
  public fps = 60;
  private frameTimes: number[] = [];
  private lastAdjustTime = 0;

  constructor(initialPreset: GraphicsPreset = 'auto') {
    this.probe = probeGpuCapabilities();
    this.activeTier = initialPreset === 'auto' ? this.probe.recommendedTier : initialPreset;
  }

  public setPreset(preset: GraphicsPreset): PerformanceProfile {
    this.activeTier = preset === 'auto' ? this.probe.recommendedTier : preset;
    this.renderScale = 1.0;
    return this.getProfile();
  }

  public getProfile(): PerformanceProfile {
    return TIER_PROFILES[this.activeTier];
  }

  /**
   * Records frame delta and adjusts dynamic resolution scale gently when running on real GPUs.
   * Returns true if pixel ratio should be updated.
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

    if (nowMs - this.lastAdjustTime < 1500 || this.frameTimes.length < 20) return false;
    const profile = this.getProfile();
    const prev = this.renderScale;

    if (this.fps < 28 && this.renderScale > profile.minRenderScale) {
      this.renderScale = Math.max(profile.minRenderScale, this.renderScale - 0.08);
    } else if (this.fps < 46 && this.activeTier === 'high' && this.renderScale > 0.85) {
      this.renderScale = Math.max(0.85, this.renderScale - 0.05);
    } else if (this.fps > 55 && this.renderScale < 1.0) {
      this.renderScale = Math.min(1.0, this.renderScale + 0.05);
    }

    if (Math.abs(this.renderScale - prev) > 0.005) {
      this.lastAdjustTime = nowMs;
      return true;
    }
    return false;
  }

  public getEffectivePixelRatio(): number {
    if (this.probe.isSoftwareGl) return 1.0;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(this.getProfile().maxPixelRatio, dpr) * this.renderScale;
  }
}
