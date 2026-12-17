import * as THREE from 'three';
import { MatchEngine } from '../core/MatchEngine.ts';
import { CameraMode, GraphicsPreset, KitColors, PitchDimensions, PlayerActionState, PlayerState, WeatherType } from '../types.ts';
import { CameraManager } from './CameraManager.ts';
import { IRenderSystem } from './IRenderSystem.ts';
import { PerformanceManager, formatBackendLabel, probeGpuFromContext } from './PerformanceManager.ts';
import { hexLuminance } from './Textures.ts';

interface DrawableItem {
  depth: number;
  kind: 'player' | 'ball' | 'goal';
  player?: PlayerState;
  px?: number;
  py?: number;
  pz?: number;
  facing?: number;
  action?: PlayerActionState;
  stride?: number;
  side?: 'home' | 'away';
  isReplay?: boolean;
}

interface ProjectedPoint {
  x: number;
  y: number;
  w: number;
  ok: boolean;
}

// Clip-space scratch buffers (zero GC in hot polygon/line loops)
const _inX = new Float32Array(32);
const _inY = new Float32Array(32);
const _inZ = new Float32Array(32);
const _inW = new Float32Array(32);
const _outX = new Float32Array(32);
const _outY = new Float32Array(32);
const _outZ = new Float32Array(32);
const _outW = new Float32Array(32);

/**
 * Genuine 3D perspective-projected Canvas 2D fallback renderer.
 * Activates automatically ONLY when Android TV WebView blocks BOTH WebGL2 and WebGL1
 * (e.g. Chromium GPU blocklist on 1 GB RAM Xiaomi Mi TV Stick builds).
 * Uses Three.js pure-JS PerspectiveCamera + CameraManager matrices with zero WebGL calls
 * and exact clip-space near-plane clipping across all 5 broadcast cameras.
 */
export class Canvas3DFallback implements IRenderSystem {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  public readonly perf: PerformanceManager;
  public readonly backendLabel: string;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly camMgr = new CameraManager();
  private readonly vpMatrix = new THREE.Matrix4();

  private cw = 854;
  private ch = 480;
  private weather: WeatherType = 'night';
  private homeColor = '#dc2626';
  private awayColor = '#2563eb';
  private drawQueue: DrawableItem[] = [];
  private disposed = false;

  constructor(container: HTMLElement, initialGraphics: GraphicsPreset, fallbackReason?: string) {
    this.container = container;
    const probe = probeGpuFromContext(null, 'canvas3d');
    this.perf = new PerformanceManager(initialGraphics, probe);
    this.backendLabel = formatBackendLabel(probe, fallbackReason);

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';

    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('2D canvas rendering context is unavailable.');
    }
    this.ctx = ctx;

    container.innerHTML = '';
    container.appendChild(this.canvas);

    this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 1.2, 460);
    this.updateResolution();
  }

  private updateResolution(): void {
    const cssW = this.container.clientWidth || window.innerWidth || 1280;
    const cssH = Math.max(1, this.container.clientHeight || window.innerHeight || 720);
    const dpr = this.perf.getEffectivePixelRatio(cssW, cssH);
    this.cw = Math.max(320, Math.min(960, Math.round(cssW * dpr)));
    this.ch = Math.max(180, Math.min(540, Math.round(cssH * dpr)));
    if (this.canvas.width !== this.cw) this.canvas.width = this.cw;
    if (this.canvas.height !== this.ch) this.canvas.height = this.ch;
    this.camera.aspect = this.cw / this.ch;
    this.camera.updateProjectionMatrix();
  }

  public loadMatch(engine: MatchEngine): void {
    this.weather = engine.config.weather;
    this.homeColor = engine.getActiveKit('home').primary;
    this.awayColor = engine.getActiveKit('away').primary;
    this.camMgr.reset();
  }

  public resize(): void {
    if (this.disposed) return;
    this.updateResolution();
  }

  public applyGraphicsPreset(preset: GraphicsPreset): void {
    this.perf.setPreset(preset);
    this.updateResolution();
  }

  private project(wx: number, wy: number, wz: number, out: ProjectedPoint): boolean {
    const m = this.vpMatrix.elements;
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cz = m[2] * wx + m[6] * wy + m[10] * wz + m[14];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (cz + cw <= 0.001 || cw <= 0.05) {
      out.ok = false;
      return false;
    }
    const invW = 1 / cw;
    out.x = (cx * invW * 0.5 + 0.5) * this.cw;
    out.y = (0.5 - cy * invW * 0.5) * this.ch;
    out.w = cw;
    out.ok = true;
    return true;
  }

  /** Sutherland-Hodgman clip against WebGL near plane (z_clip + w_clip >= 0). */
  private fillQuad(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    x3: number, y3: number, z3: number,
    fillStyle: string,
  ): void {
    const m = this.vpMatrix.elements;
    _inX[0] = m[0] * x0 + m[4] * y0 + m[8] * z0 + m[12];
    _inY[0] = m[1] * x0 + m[5] * y0 + m[9] * z0 + m[13];
    _inZ[0] = m[2] * x0 + m[6] * y0 + m[10] * z0 + m[14];
    _inW[0] = m[3] * x0 + m[7] * y0 + m[11] * z0 + m[15];

    _inX[1] = m[0] * x1 + m[4] * y1 + m[8] * z1 + m[12];
    _inY[1] = m[1] * x1 + m[5] * y1 + m[9] * z1 + m[13];
    _inZ[1] = m[2] * x1 + m[6] * y1 + m[10] * z1 + m[14];
    _inW[1] = m[3] * x1 + m[7] * y1 + m[11] * z1 + m[15];

    _inX[2] = m[0] * x2 + m[4] * y2 + m[8] * z2 + m[12];
    _inY[2] = m[1] * x2 + m[5] * y2 + m[9] * z2 + m[13];
    _inZ[2] = m[2] * x2 + m[6] * y2 + m[10] * z2 + m[14];
    _inW[2] = m[3] * x2 + m[7] * y2 + m[11] * z2 + m[15];

    _inX[3] = m[0] * x3 + m[4] * y3 + m[8] * z3 + m[12];
    _inY[3] = m[1] * x3 + m[5] * y3 + m[9] * z3 + m[13];
    _inZ[3] = m[2] * x3 + m[6] * y3 + m[10] * z3 + m[14];
    _inW[3] = m[3] * x3 + m[7] * y3 + m[11] * z3 + m[15];

    let outLen = 0;
    const n = 4;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dA = _inZ[i] + _inW[i];
      const dB = _inZ[j] + _inW[j];
      const insideA = dA >= 0;
      const insideB = dB >= 0;
      if (insideA) {
        _outX[outLen] = _inX[i];
        _outY[outLen] = _inY[i];
        _outZ[outLen] = _inZ[i];
        _outW[outLen] = _inW[i];
        outLen++;
      }
      if (insideA !== insideB) {
        const t = dA / (dA - dB);
        _outX[outLen] = _inX[i] + (_inX[j] - _inX[i]) * t;
        _outY[outLen] = _inY[i] + (_inY[j] - _inY[i]) * t;
        _outZ[outLen] = _inZ[i] + (_inZ[j] - _inZ[i]) * t;
        _outW[outLen] = _inW[i] + (_inW[j] - _inW[i]) * t;
        outLen++;
      }
    }
    if (outLen < 3) return;

    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < outLen; i++) {
      const invW = 1 / Math.max(0.05, _outW[i]);
      const sx = (_outX[i] * invW * 0.5 + 0.5) * this.cw;
      const sy = (0.5 - _outY[i] * invW * 0.5) * this.ch;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }

  private strokeLine(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
  ): void {
    const m = this.vpMatrix.elements;
    let ax = m[0] * x0 + m[4] * y0 + m[8] * z0 + m[12];
    let ay = m[1] * x0 + m[5] * y0 + m[9] * z0 + m[13];
    const az = m[2] * x0 + m[6] * y0 + m[10] * z0 + m[14];
    let aw = m[3] * x0 + m[7] * y0 + m[11] * z0 + m[15];

    let bx = m[0] * x1 + m[4] * y1 + m[8] * z1 + m[12];
    let by = m[1] * x1 + m[5] * y1 + m[9] * z1 + m[13];
    const bz = m[2] * x1 + m[6] * y1 + m[10] * z1 + m[14];
    let bw = m[3] * x1 + m[7] * y1 + m[11] * z1 + m[15];

    const dA = az + aw;
    const dB = bz + bw;
    if (dA < 0 && dB < 0) return;
    if (dA < 0) {
      const t = dA / (dA - dB);
      ax += (bx - ax) * t;
      ay += (by - ay) * t;
      aw += (bw - aw) * t;
    } else if (dB < 0) {
      const t = dB / (dB - dA);
      bx += (ax - bx) * t;
      by += (ay - by) * t;
      bw += (aw - bw) * t;
    }

    const invA = 1 / Math.max(0.05, aw);
    const invB = 1 / Math.max(0.05, bw);
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo((ax * invA * 0.5 + 0.5) * this.cw, (0.5 - ay * invA * 0.5) * this.ch);
    ctx.lineTo((bx * invB * 0.5 + 0.5) * this.cw, (0.5 - by * invB * 0.5) * this.ch);
    ctx.stroke();
  }

  private strokeGroundArc(cx: number, cz: number, r: number, a0: number, a1: number, segs: number, y = 0.02): void {
    let px = cx + Math.cos(a0) * r;
    let pz = cz + Math.sin(a0) * r;
    for (let i = 1; i <= segs; i++) {
      const a = a0 + ((a1 - a0) * i) / segs;
      const nx = cx + Math.cos(a) * r;
      const nz = cz + Math.sin(a) * r;
      this.strokeLine(px, y, pz, nx, y, nz);
      px = nx;
      pz = nz;
    }
  }

  private drawSkyAndFloodlights(pitch: PitchDimensions): void {
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, 0, this.ch * 0.72);
    if (this.weather === 'sunny') {
      grad.addColorStop(0, '#1d5ea8');
      grad.addColorStop(0.6, '#6da9dc');
      grad.addColorStop(1, '#c8e0ef');
    } else if (this.weather === 'cloudy') {
      grad.addColorStop(0, '#4f5d6b');
      grad.addColorStop(0.6, '#84929e');
      grad.addColorStop(1, '#b6c0c9');
    } else if (this.weather === 'rainy') {
      grad.addColorStop(0, '#1d2733');
      grad.addColorStop(0.6, '#364556');
      grad.addColorStop(1, '#526273');
    } else {
      grad.addColorStop(0, '#060a14');
      grad.addColorStop(0.55, '#0e1a30');
      grad.addColorStop(1, '#1d304d');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.cw, this.ch);

    // Subtle floodlight beams at night / rain
    const isLit = this.weather === 'night' || this.weather === 'rainy';
    const pylonH = pitch.length < 70 ? 25 : 36;
    const p: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = sx * (pitch.halfLength + 17);
        const pz = sz * (pitch.halfWidth + 15);
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = Math.max(2, this.cw * 0.004);
        this.strokeLine(px, 0, pz, px, pylonH, pz);
        if (this.project(px, pylonH, pz, p)) {
          const r = Math.max(8, (this.cw * 2.2) / Math.max(15, p.w));
          if (isLit) {
            const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, r * 3.8);
            g.addColorStop(0, 'rgba(255,248,225,0.92)');
            g.addColorStop(0.35, 'rgba(220,235,255,0.32)');
            g.addColorStop(1, 'rgba(220,235,255,0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(p.x, p.y, r * 3.8, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = isLit ? '#fff9e6' : '#cbd5e1';
          ctx.fillRect(p.x - r * 0.65, p.y - r * 0.3, r * 1.3, r * 0.6);
        }
      }
    }
  }

  private drawStandsAndPitch(pitch: PitchDimensions, simTime: number, excitement: number): void {
    const hl = pitch.halfLength;
    const hw = pitch.halfWidth;
    const ctx = this.ctx;

    // Outer apron
    const apronColor = this.weather === 'rainy' ? '#2c6834' : this.weather === 'night' ? '#317638' : '#36823a';
    this.fillQuad(
      -hl - 28, -0.05, -hw - 26,
      hl + 28, -0.05, -hw - 26,
      hl + 28, -0.05, hw + 26,
      -hl - 28, -0.05, hw + 26,
      apronColor,
    );

    // Mowed grass stripes (vibrant light stadium green)
    const stripes = 18;
    const sw = pitch.length / stripes;
    const cEven = this.weather === 'rainy' ? '#3f9c3d' : this.weather === 'night' ? '#46ad41' : this.weather === 'cloudy' ? '#49b243' : '#4db844';
    const cOdd = this.weather === 'rainy' ? '#4dad49' : this.weather === 'night' ? '#56bf4d' : this.weather === 'cloudy' ? '#59c450' : '#5ec953';
    const cBorder = this.weather === 'rainy' ? '#388b36' : this.weather === 'night' ? '#3f9a3a' : '#43a33b';
    // Base green border around field
    this.fillQuad(-hl - 5, 0, -hw - 4, hl + 5, 0, -hw - 4, hl + 5, 0, hw + 4, -hl - 5, 0, hw + 4, cBorder);
    for (let i = 0; i < stripes; i++) {
      const x0 = -hl + i * sw;
      const x1 = x0 + sw;
      this.fillQuad(x0, 0.005, -hw, x1, 0.005, -hw, x1, 0.005, hw, x0, 0.005, hw, i % 2 === 0 ? cEven : cOdd);
    }

    // Crisp chalk pitch markings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.lineWidth = Math.max(1.8, this.cw * 0.0028);
    const yL = 0.02;
    this.strokeLine(-hl, yL, -hw, hl, yL, -hw);
    this.strokeLine(hl, yL, -hw, hl, yL, hw);
    this.strokeLine(hl, yL, hw, -hl, yL, hw);
    this.strokeLine(-hl, yL, hw, -hl, yL, -hw);
    this.strokeLine(0, yL, -hw, 0, yL, hw);
    this.strokeGroundArc(0, 0, pitch.centerCircleRadius, 0, Math.PI * 2, 28, yL);
    this.strokeGroundArc(0, 0, 0.36, 0, Math.PI * 2, 8, yL);

    for (const dir of [-1, 1]) {
      const gx = dir * hl;
      const px = gx - dir * pitch.penaltyLength;
      const ph = pitch.penaltyWidth * 0.5;
      this.strokeLine(gx, yL, -ph, px, yL, -ph);
      this.strokeLine(px, yL, -ph, px, yL, ph);
      this.strokeLine(px, yL, ph, gx, yL, ph);

      const sx = gx - dir * pitch.sixYardLength;
      const sh = pitch.sixYardWidth * 0.5;
      this.strokeLine(gx, yL, -sh, sx, yL, -sh);
      this.strokeLine(sx, yL, -sh, sx, yL, sh);
      this.strokeLine(sx, yL, sh, gx, yL, sh);

      const spotX = gx - dir * pitch.penaltySpotDist;
      const boxEdge = pitch.penaltyLength - pitch.penaltySpotDist;
      if (pitch.centerCircleRadius > boxEdge) {
        const ang = Math.acos(boxEdge / pitch.centerCircleRadius);
        if (dir === -1) this.strokeGroundArc(spotX, 0, pitch.centerCircleRadius, -ang, ang, 10, yL);
        else this.strokeGroundArc(spotX, 0, pitch.centerCircleRadius, Math.PI - ang, Math.PI + ang, 10, yL);
      }
      this.strokeGroundArc(spotX, 0, 0.35, 0, Math.PI * 2, 6, yL);

      const cr = 1.15;
      if (dir === -1) {
        this.strokeGroundArc(gx, -hw, cr, 0, Math.PI / 2, 6, yL);
        this.strokeGroundArc(gx, hw, cr, -Math.PI / 2, 0, 6, yL);
      } else {
        this.strokeGroundArc(gx, -hw, cr, Math.PI / 2, Math.PI, 6, yL);
        this.strokeGroundArc(gx, hw, cr, Math.PI, Math.PI * 1.5, 6, yL);
      }
    }

    // Stadium stands (skip the stand behind the camera so it never obscures the view)
    const drawCrowdStand = (
      xA: number, zA: number,
      xB: number, zB: number,
      outX: number, outZ: number,
      height: number,
      depth: number,
      hasRoof: boolean,
    ) => {
      // Lower wall + fascia
      this.fillQuad(xA, 0, zA, xB, 0, zB, xB, 2.0, zB, xA, 2.0, zA, '#1f2937');
      this.fillQuad(xA, 1.55, zA, xB, 1.55, zB, xB, 2.05, zB, xA, 2.05, zA, this.homeColor);
      // Sloped seating bowl
      const bxA = xA + outX * depth;
      const bzA = zA + outZ * depth;
      const bxB = xB + outX * depth;
      const bzB = zB + outZ * depth;
      this.fillQuad(xA, 2.05, zA, xB, 2.05, zB, bxB, height, bzB, bxA, height, bzA, '#242e3e');

      // Tiered animated crowd bands (lightweight alternating color strips)
      const rows = 5;
      const pulse = Math.sin(simTime * (3 + excitement * 6)) * (0.08 + excitement * 0.25);
      for (let r = 0; r < rows; r++) {
        const t0 = (r + 0.25) / rows;
        const t1 = (r + 0.68) / rows;
        const ry0 = 2.05 + (height - 2.05) * t0 + Math.abs(pulse * ((r % 2) === 0 ? 1 : 0.6));
        const ry1 = 2.05 + (height - 2.05) * t1 + Math.abs(pulse * ((r % 2) === 0 ? 1 : 0.6));
        const segs = 10;
        for (let s = 0; s < segs; s++) {
          const u0 = s / segs;
          const u1 = (s + 0.88) / segs;
          const sx0 = xA + (xB - xA) * u0 + outX * depth * t0;
          const sz0 = zA + (zB - zA) * u0 + outZ * depth * t0;
          const sx1 = xA + (xB - xA) * u1 + outX * depth * t0;
          const sz1 = zA + (zB - zA) * u1 + outZ * depth * t0;
          const tx0 = xA + (xB - xA) * u0 + outX * depth * t1;
          const tz0 = zA + (zB - zA) * u0 + outZ * depth * t1;
          const tx1 = xA + (xB - xA) * u1 + outX * depth * t1;
          const tz1 = zA + (zB - zA) * u1 + outZ * depth * t1;
          const pick = (r * 3 + s) % 5;
          const col = pick < 2 ? this.homeColor : pick === 2 ? '#cbd5e1' : pick === 3 ? '#475569' : this.awayColor;
          this.fillQuad(sx0, ry0, sz0, sx1, ry0, sz1, tx1, ry1, tz1, tx0, ry1, tz0, col);
        }
      }

      if (hasRoof) {
        const ry = height + 4.5;
        this.fillQuad(bxA, height, bzA, bxB, height, bzB, bxB, ry, bzB, bxA, ry, bzA, '#111827');
        this.fillQuad(
          bxA, ry, bzA, bxB, ry, bzB,
          xB + outX * (depth * 0.15), ry - 0.8, zB + outZ * (depth * 0.15),
          xA + outX * (depth * 0.15), ry - 0.8, zA + outZ * (depth * 0.15),
          '#182232',
        );
      }
    };

    const isRush = pitch.length < 70;
    const standH = isRush ? 9 : 14;
    const standD = isRush ? 9 : 14;
    if (this.camera.position.z > -hw) {
      drawCrowdStand(-hl - 6, -hw - 8, hl + 6, -hw - 8, 0, -1, standH, standD, true);
    }
    if (this.camera.position.z < hw * 0.4) {
      drawCrowdStand(hl + 6, hw + 9, -hl - 6, hw + 9, 0, 1, standH * 0.65, standD * 0.7, false);
    }
    if (this.camera.position.x > -hl + 2) {
      drawCrowdStand(-hl - 9, hw + 6, -hl - 9, -hw - 6, -1, 0, standH * 0.9, standD * 0.9, true);
    }
    if (this.camera.position.x < hl - 2) {
      drawCrowdStand(hl + 9, -hw - 6, hl + 9, hw + 6, 1, 0, standH * 0.9, standD * 0.9, true);
    }

    // Perimeter LED ad boards (north, west, east)
    const adColors = ['#0b0f16', this.homeColor, '#132033', '#b8f22d'];
    const drawAdStrip = (xA: number, zA: number, xB: number, zB: number, segs: number) => {
      for (let i = 0; i < segs; i++) {
        const u0 = i / segs;
        const u1 = (i + 1) / segs;
        const ax = xA + (xB - xA) * u0;
        const az = zA + (zB - zA) * u0;
        const bx = xA + (xB - xA) * u1;
        const bz = zA + (zB - zA) * u1;
        this.fillQuad(ax, 0, az, bx, 0, bz, bx, 0.95, bz, ax, 0.95, az, adColors[i % adColors.length]);
      }
    };
    drawAdStrip(-hl - 2, -hw - 4.4, hl + 2, -hw - 4.4, 8);
    drawAdStrip(-hl - 5.8, hw + 1, -hl - 5.8, -hw - 1, 5);
    drawAdStrip(hl + 5.8, -hw - 1, hl + 5.8, hw + 1, 5);
  }

  private drawGoal(pitch: PitchDimensions, side: 'home' | 'away'): void {
    const dir = side === 'home' ? -1 : 1;
    const gx = dir * pitch.halfLength;
    const bx = gx + dir * pitch.goalDepth;
    const gw = pitch.goalHalfWidth;
    const gh = pitch.goalHeight;
    const ctx = this.ctx;

    // Translucent goal nets (back, sides, roof)
    const netFill = 'rgba(241, 245, 249, 0.24)';
    this.fillQuad(bx, 0, -gw, bx, 0, gw, bx, gh, gw, bx, gh, -gw, netFill);
    this.fillQuad(gx, 0, -gw, bx, 0, -gw, bx, gh, -gw, gx, gh, -gw, 'rgba(241,245,249,0.16)');
    this.fillQuad(gx, 0, gw, bx, 0, gw, bx, gh, gw, gx, gh, gw, 'rgba(241,245,249,0.16)');
    this.fillQuad(gx, gh, -gw, bx, gh, -gw, bx, gh, gw, gx, gh, gw, 'rgba(241,245,249,0.2)');

    // Light net mesh lines
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
    ctx.lineWidth = 0.8;
    for (let i = 1; i <= 5; i++) {
      const z = -gw + (gw * 2 * i) / 6;
      this.strokeLine(bx, 0, z, bx, gh, z);
      this.strokeLine(gx, gh, z, bx, gh, z);
    }
    this.strokeLine(bx, gh * 0.5, -gw, bx, gh * 0.5, gw);

    // Rear stanchions
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.lineWidth = Math.max(1.2, this.cw * 0.002);
    this.strokeLine(gx, gh, -gw, bx, gh, -gw);
    this.strokeLine(gx, gh, gw, bx, gh, gw);
    this.strokeLine(bx, 0, -gw, bx, gh, -gw);
    this.strokeLine(bx, 0, gw, bx, gh, gw);
    this.strokeLine(bx, gh, -gw, bx, gh, gw);

    // Front posts & crossbar
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2.2, this.cw * 0.004);
    this.strokeLine(gx, 0, -gw, gx, gh, -gw);
    this.strokeLine(gx, 0, gw, gx, gh, gw);
    this.strokeLine(gx, gh, -gw, gx, gh, gw);
  }

  private drawPlayer(
    p: PlayerState,
    kit: KitColors,
    wx: number,
    wy: number,
    wz: number,
    facing: number,
    action: PlayerActionState,
    stride: number,
    simTime: number,
  ): void {
    const ctx = this.ctx;
    const isGK = p.profile.role === 'GK';
    const h = p.profile.height;
    const s = h / 1.8;

    const fx = Math.cos(facing);
    const fz = Math.sin(facing);
    const rx = Math.sin(facing);
    const rz = -Math.cos(facing);

    // Subtle body tilt for dives, slides, and sprint lean
    let tiltR = 0;
    let tiltF = action === 'sprint' ? 0.22 : action === 'jog' || action === 'dribble' ? 0.14 : 0.04;
    let baseY = wy;
    if (action === 'gk_dive_left') { tiltR = 1.25; baseY = wy + 0.35; }
    else if (action === 'gk_dive_right') { tiltR = -1.25; baseY = wy + 0.35; }
    else if (action === 'slide') { tiltF = -1.05; baseY = wy + 0.2; }
    else if (action === 'celebrate') { baseY = wy + Math.abs(Math.sin(simTime * 7.5 + p.slotIndex)) * 0.25; }

    const toWorld = (lx: number, ly: number, lz: number, out: ProjectedPoint): boolean => {
      const slx = lx * s;
      const sly = ly * s;
      const slz = lz * s;
      // Rotate softly in local frame
      const tx = slx + sly * Math.sin(tiltR) * 0.85;
      const ty = sly * Math.cos(tiltR) * Math.cos(tiltF) - slz * Math.sin(tiltF) * 0.35;
      const tz = slz + sly * Math.sin(tiltF) * 0.85;
      return this.project(
        wx + rx * tx + fx * tz,
        Math.max(0.02, baseY + ty),
        wz + rz * tx + fz * tz,
        out,
      );
    };

    const pBase: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pHead: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    if (!this.project(wx, Math.max(0, wy), wz, pBase)) return;
    if (!toWorld(0, 1.68, 0, pHead)) return;

    const hPx = Math.max(6, Math.hypot(pBase.x - pHead.x, pBase.y - pHead.y) * 1.08);
    if (pBase.x < -hPx || pBase.x > this.cw + hPx || pBase.y < -hPx || pBase.y > this.ch + hPx * 2) return;

    const swing =
      action === 'sprint' || action === 'jog' || action === 'dribble' || action === 'walk'
        ? Math.sin(stride) * (action === 'sprint' ? 0.38 : action === 'walk' ? 0.14 : 0.26)
        : 0;
    const kickOffset = action === 'kick' || action === 'pass' ? 0.42 : action === 'tackle' ? 0.5 : 0;

    const pHip: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pNeck: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pLFoot: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pRFoot: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pLHand: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pRHand: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pLSh: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const pRSh: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };

    toWorld(0, 0.88, 0, pHip);
    toWorld(0, 1.48, 0, pNeck);
    toWorld(-0.12, 0.04, -swing + (p.actionFoot === 'left' ? kickOffset : 0), pLFoot);
    toWorld(0.12, 0.04, swing + (p.actionFoot === 'right' ? kickOffset : 0), pRFoot);
    toWorld(-0.24, 1.42, 0, pLSh);
    toWorld(0.24, 1.42, 0, pRSh);
    const armY = action === 'celebrate' || action.startsWith('gk_dive') ? 1.82 : 0.92;
    toWorld(-0.30, armY, swing * 0.7, pLHand);
    toWorld(0.30, armY, -swing * 0.7, pRHand);

    const jerseyCol = isGK ? kit.gkPrimary : kit.primary;
    const secondaryCol = isGK ? kit.gkSecondary : kit.secondary;
    const shortsCol = isGK ? kit.gkSecondary : kit.shorts;
    const socksCol = isGK ? kit.gkPrimary : kit.socks;
    const limbW = Math.max(1.6, hPx * 0.11);

    ctx.lineCap = 'round';

    // Legs (shorts upper + sock lower)
    if (pHip.ok) {
      const drawLeg = (foot: ProjectedPoint) => {
        if (!foot.ok) return;
        const mx = (pHip.x + foot.x) * 0.5;
        const my = (pHip.y + foot.y) * 0.5;
        ctx.strokeStyle = shortsCol;
        ctx.lineWidth = limbW * 1.2;
        ctx.beginPath(); ctx.moveTo(pHip.x, pHip.y); ctx.lineTo(mx, my); ctx.stroke();
        ctx.strokeStyle = socksCol;
        ctx.lineWidth = limbW * 0.95;
        ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(foot.x, foot.y); ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath(); ctx.arc(foot.x, foot.y, Math.max(1.2, limbW * 0.6), 0, Math.PI * 2); ctx.fill();
      };
      drawLeg(pLFoot);
      drawLeg(pRFoot);
    }

    // Arms
    ctx.strokeStyle = isGK ? jerseyCol : p.profile.skinTone;
    ctx.lineWidth = Math.max(1.2, hPx * 0.085);
    if (pLSh.ok && pLHand.ok) {
      ctx.beginPath(); ctx.moveTo(pLSh.x, pLSh.y); ctx.lineTo(pLHand.x, pLHand.y); ctx.stroke();
    }
    if (pRSh.ok && pRHand.ok) {
      ctx.beginPath(); ctx.moveTo(pRSh.x, pRSh.y); ctx.lineTo(pRHand.x, pRHand.y); ctx.stroke();
    }

    // Torso (jersey + subtle outline for readability on TV)
    if (pHip.ok && pNeck.ok) {
      const torsoW = Math.max(3.2, hPx * 0.29);
      ctx.strokeStyle = 'rgba(11,15,22,0.45)';
      ctx.lineWidth = torsoW + 1.5;
      ctx.beginPath(); ctx.moveTo(pHip.x, pHip.y); ctx.lineTo(pNeck.x, pNeck.y); ctx.stroke();

      ctx.strokeStyle = jerseyCol;
      ctx.lineWidth = torsoW;
      ctx.beginPath(); ctx.moveTo(pHip.x, pHip.y); ctx.lineTo(pNeck.x, pNeck.y); ctx.stroke();

      if (!isGK && kit.pattern !== 'solid') {
        ctx.strokeStyle = secondaryCol;
        ctx.lineWidth = torsoW * 0.36;
        ctx.beginPath(); ctx.moveTo(pHip.x, pHip.y); ctx.lineTo(pNeck.x, pNeck.y); ctx.stroke();
      }

      if (hPx >= 24) {
        ctx.fillStyle = hexLuminance(jerseyCol) > 0.56 ? '#0f172a' : '#f8fafc';
        ctx.font = `bold ${Math.round(hPx * 0.22)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(p.profile.number), (pHip.x + pNeck.x) * 0.5, (pHip.y + pNeck.y) * 0.5);
      }
    }

    // Head & hair cap
    const headR = Math.max(2.1, hPx * 0.13);
    ctx.fillStyle = p.profile.skinTone;
    ctx.beginPath();
    ctx.arc(pHead.x, pHead.y, headR, 0, Math.PI * 2);
    ctx.fill();
    if (p.profile.hairStyle !== 0) {
      ctx.fillStyle = p.profile.hairColor;
      ctx.beginPath();
      ctx.arc(pHead.x, pHead.y - headR * 0.18, headR * 0.96, Math.PI, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawBall(bx: number, by: number, bz: number, radius: number, cameraMode: CameraMode, simTime: number): void {
    const p: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const visScale = cameraMode === 'tactical' ? 1.55 : cameraMode === 'broadcast' ? 1.35 : 1.18;
    const drawY = Math.max(radius * visScale, by);
    if (!this.project(bx, drawY, bz, p)) return;

    const pTop: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    this.project(bx, drawY + radius * visScale, bz, pTop);
    const r = Math.max(2.8, pTop.ok ? Math.abs(p.y - pTop.y) : 3.5);

    const ctx = this.ctx;
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(0.9, r * 0.2);
    ctx.stroke();

    if (r >= 3.2) {
      const ang = simTime * 6;
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(ang) * r * 0.35, p.y + Math.sin(ang) * r * 0.35, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawRain(simTime: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.36)';
    ctx.lineWidth = 1;
    const count = 90;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const seed = (i * 2654435761) >>> 0;
      const x = (((seed & 1023) / 1024) * this.cw - simTime * 110 + this.cw * 4) % this.cw;
      const y = ((((seed >>> 10) & 1023) / 1024) * this.ch + simTime * 460) % this.ch;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 5, y + 18);
    }
    ctx.stroke();
  }

  public render(
    engine: MatchEngine,
    cameraMode: CameraMode,
    alpha: number,
    dt: number,
    nowMs: number,
    p1Power: number,
  ): void {
    if (this.disposed) return;

    if (this.perf.recordFrame(dt, nowMs)) {
      this.updateResolution();
    }
    engine.qualityAIIntervalScale = this.perf.getProfile().aiIntervalScale;

    const isReplay = engine.phase === 'goal_replay' && engine.replaySnapshot.length > 0;
    const replayFrame = isReplay
      ? engine.replaySnapshot[Math.min(engine.replaySnapshot.length - 1, Math.floor(engine.replayPlayIdx))]
      : null;

    let bx = THREE.MathUtils.lerp(engine.ball.prevPos.x, engine.ball.pos.x, alpha);
    let by = THREE.MathUtils.lerp(engine.ball.prevPos.y, engine.ball.pos.y, alpha);
    let bz = THREE.MathUtils.lerp(engine.ball.prevPos.z, engine.ball.pos.z, alpha);
    if (replayFrame) {
      [bx, by, bz] = replayFrame.ballPos;
    }

    let focusedPlayer: PlayerState | null = null;
    for (let i = 0; i < engine.players.length; i++) {
      if (engine.players[i].isControlledBy === 1) {
        focusedPlayer = engine.players[i];
        break;
      }
    }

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
    this.camera.updateMatrixWorld();
    this.vpMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    // 1. Sky, stands, and FIFA pitch
    this.drawSkyAndFloodlights(engine.pitch);
    this.drawStandsAndPitch(engine.pitch, engine.simTime, engine.crowdExcitement);

    // 2. On-pitch indicators
    const ctx = this.ctx;
    const showIndicators = engine.config.mode !== 'attract' && !isReplay && engine.phase !== 'goal_scored';
    if (showIndicators && focusedPlayer) {
      ctx.strokeStyle = focusedPlayer.hasBall ? '#b8f22d' : '#f8fafc';
      ctx.lineWidth = 2.4;
      this.strokeGroundArc(focusedPlayer.pos.x, focusedPlayer.pos.z, 0.78, 0, Math.PI * 2, 16, 0.04);
      if (p1Power > 0.04) {
        ctx.strokeStyle = p1Power > 0.82 ? '#ef4444' : p1Power > 0.45 ? '#f59e0b' : '#b8f22d';
        ctx.lineWidth = 3.0;
        this.strokeGroundArc(focusedPlayer.pos.x, focusedPlayer.pos.z, 0.95 + p1Power * 0.4, 0, Math.PI * 2 * p1Power, 14, 0.05);
      }
    }
    const p2 = showIndicators && engine.p2Id ? engine.players.find((x) => x.id === engine.p2Id) : null;
    if (p2 && !p2.sentOff) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      this.strokeGroundArc(p2.pos.x, p2.pos.z, 0.78, 0, Math.PI * 2, 16, 0.04);
    }
    const passTarget = showIndicators && engine.passTargetId
      ? engine.players.find((x) => x.id === engine.passTargetId)
      : null;
    if (passTarget && !passTarget.sentOff) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.2;
      this.strokeGroundArc(passTarget.pos.x, passTarget.pos.z, 0.64, 0, Math.PI * 2, 14, 0.03);
    }
    const isSetPiece =
      engine.phase === 'kickoff' || engine.phase === 'throw_in' || engine.phase === 'goal_kick' ||
      engine.phase === 'corner_kick' || engine.phase === 'free_kick' || engine.phase === 'penalty' ||
      engine.phase === 'penalties_shootout';
    if (showIndicators && isSetPiece && engine.restartTeam && engine.isHumanTeam(engine.restartTeam)) {
      const ax = bx + Math.cos(engine.setPieceAimAngle) * 5.2;
      const az = bz + Math.sin(engine.setPieceAimAngle) * 5.2;
      ctx.strokeStyle = '#b8f22d';
      ctx.lineWidth = 3;
      this.strokeLine(bx, 0.08, bz, ax, 0.08, az);
    }

    // 3. Ground contact shadows & depth-sort queue
    this.drawQueue.length = 0;
    const tmp: ProjectedPoint = { x: 0, y: 0, w: 0, ok: false };
    const homeKit = engine.getActiveKit('home');
    const awayKit = engine.getActiveKit('away');

    ctx.fillStyle = 'rgba(5, 12, 8, 0.36)';
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      if (p.sentOff) continue;
      let px = THREE.MathUtils.lerp(p.prevPos.x, p.pos.x, alpha);
      let py = THREE.MathUtils.lerp(p.prevPos.y, p.pos.y, alpha);
      let pz = THREE.MathUtils.lerp(p.prevPos.z, p.pos.z, alpha);
      let facing = p.facing;
      let action = p.action;
      let stride = p.stridePhase;
      if (replayFrame && replayFrame.players[i]) {
        [px, py, pz, facing, action, stride] = replayFrame.players[i];
      }
      if (this.project(px, 0.02, pz, tmp)) {
        const sr = Math.max(2.5, (this.cw * 0.42) / Math.max(10, tmp.w));
        ctx.beginPath();
        ctx.ellipse(tmp.x, tmp.y, sr, sr * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        this.drawQueue.push({ depth: tmp.w, kind: 'player', player: p, px, py, pz, facing, action, stride });
      }
    }

    if (this.project(bx, 0.02, bz, tmp)) {
      const sr = Math.max(2, (this.cw * 0.24) / Math.max(10, tmp.w)) * Math.max(0.5, 1 - by * 0.08);
      ctx.beginPath();
      ctx.ellipse(tmp.x, tmp.y, sr, sr * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      this.drawQueue.push({ depth: tmp.w - 0.15, kind: 'ball' });
    }

    for (const side of ['home', 'away'] as const) {
      const gx = (side === 'home' ? -1 : 1) * (engine.pitch.halfLength + engine.pitch.goalDepth * 0.4);
      if (this.project(gx, 0.8, 0, tmp)) {
        this.drawQueue.push({ depth: tmp.w, kind: 'goal', side });
      } else if (Math.hypot(gx - this.camera.position.x, this.camera.position.z) < 18) {
        // Still draw goal if partially straddling the near plane right next to the camera
        this.drawQueue.push({ depth: 0.5, kind: 'goal', side });
      }
    }

    // Painter's algorithm (farthest first)
    this.drawQueue.sort((a, b) => b.depth - a.depth);
    for (let i = 0; i < this.drawQueue.length; i++) {
      const item = this.drawQueue[i];
      if (item.kind === 'player' && item.player) {
        const kit = item.player.team === 'home' ? homeKit : awayKit;
        this.drawPlayer(item.player, kit, item.px!, item.py!, item.pz!, item.facing!, item.action!, item.stride!, engine.simTime);
      } else if (item.kind === 'ball') {
        this.drawBall(bx, by, bz, engine.ball.radius, cameraMode, engine.simTime);
      } else if (item.kind === 'goal' && item.side) {
        this.drawGoal(engine.pitch, item.side);
      }
    }

    if (this.weather === 'rainy') {
      this.drawRain(engine.simTime);
    }
  }

  public scheduleNextFrame(cb: () => void, storeId: (id: number) => void): void {
    if (this.disposed) return;
    storeId(requestAnimationFrame(cb));
  }

  public dispose(): void {
    this.disposed = true;
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
