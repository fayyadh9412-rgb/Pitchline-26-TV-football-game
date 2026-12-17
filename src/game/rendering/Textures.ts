import * as THREE from 'three';
import { KitColors, PitchDimensions, WeatherType } from '../types.ts';

export const PITCH_PAD_X_RATIO = 110 / 2048;
export const PITCH_PAD_Y_RATIO = 90 / 1280;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * Generates a strict power-of-two FIFA-proportioned pitch albedo texture (WebGL1-safe:
 * avoids CPU NPOT rescaling and supports mipmaps cleanly on Mali-450 / Mali-G31).
 */
export function createPitchTexture(
  pitch: PitchDimensions,
  maxAniso: number,
  lowMem = false,
): THREE.CanvasTexture {
  const W = lowMem ? 1024 : 2048;
  const H = lowMem ? 512 : 1024;
  const [canvas, ctx] = makeCanvas(W, H);

  const padX = W * PITCH_PAD_X_RATIO;
  const padY = H * PITCH_PAD_Y_RATIO;
  const fieldW = W - padX * 2;
  const fieldH = H - padY * 2;

  // Base apron grass (vibrant light stadium green)
  ctx.fillStyle = '#43a33b';
  ctx.fillRect(0, 0, W, H);

  // Alternating vertical mowed stripes
  const stripes = 18;
  const stripeW = fieldW / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#4db844' : '#5ec953';
    ctx.fillRect(padX + i * stripeW, padY, stripeW + 1, fieldH);
  }

  // Subtle horizontal cross-cut sheen
  const hStripes = 10;
  const hStripeH = fieldH / hStripes;
  for (let j = 0; j < hStripes; j++) {
    ctx.fillStyle = j % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.024)';
    ctx.fillRect(padX, padY + j * hStripeH, fieldW, hStripeH);
  }

  // Fine organic turf speckle (deterministic pseudo-random; scaled down on low-RAM TVs)
  let s = 1337;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const speckleCount = lowMem ? 4000 : 14000;
  for (let i = 0; i < speckleCount; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(225,255,185,0.08)' : 'rgba(32,96,30,0.055)';
    ctx.fillRect(x, y, 2, 2);
  }

  const mx = fieldW / pitch.length;
  const mz = fieldH / pitch.width;

  // Subtle realistic goal-mouth wear
  const drawWear = (cx: number, cy: number, rx: number, ry: number) => {
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    grad.addColorStop(0, 'rgba(148, 128, 82, 0.16)');
    grad.addColorStop(1, 'rgba(148, 128, 82, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawWear(padX + 2.2 * mx, H / 2, 4.5 * mx, 5.2 * mz);
  drawWear(W - padX - 2.2 * mx, H / 2, 4.5 * mx, 5.2 * mz);

  // Crisp chalk pitch markings (use ellipses with mx/mz so circles are true in 3D world space)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.lineWidth = Math.max(lowMem ? 3.5 : 5, 0.22 * Math.min(mx, mz));
  ctx.lineCap = 'square';

  // Outer boundary
  ctx.strokeRect(padX, padY, fieldW, fieldH);

  // Halfway line & center circle
  ctx.beginPath();
  ctx.moveTo(W / 2, padY);
  ctx.lineTo(W / 2, H - padY);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(W / 2, H / 2, pitch.centerCircleRadius * mx, pitch.centerCircleRadius * mz, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(W / 2, H / 2, Math.max(3, 0.34 * mx), Math.max(3, 0.34 * mz), 0, 0, Math.PI * 2);
  ctx.fill();

  const drawEnd = (isLeft: boolean) => {
    const gx = isLeft ? padX : W - padX;
    const dir = isLeft ? 1 : -1;

    // 18-yard box
    const pw = pitch.penaltyLength * mx;
    const ph = pitch.penaltyWidth * mz;
    ctx.strokeRect(isLeft ? gx : gx - pw, H / 2 - ph / 2, pw, ph);

    // 6-yard box
    const sw = pitch.sixYardLength * mx;
    const sh = pitch.sixYardWidth * mz;
    ctx.strokeRect(isLeft ? gx : gx - sw, H / 2 - sh / 2, sw, sh);

    // Penalty spot
    const spotX = gx + dir * pitch.penaltySpotDist * mx;
    ctx.beginPath();
    ctx.ellipse(spotX, H / 2, Math.max(2.6, 0.30 * mx), Math.max(2.6, 0.30 * mz), 0, 0, Math.PI * 2);
    ctx.fill();

    // Penalty arc (only outside the box)
    const arcRx = pitch.centerCircleRadius * mx;
    const arcRy = pitch.centerCircleRadius * mz;
    const boxEdgeDist = pitch.penaltyLength - pitch.penaltySpotDist;
    if (pitch.centerCircleRadius > boxEdgeDist) {
      const ang = Math.acos(boxEdgeDist / pitch.centerCircleRadius);
      ctx.beginPath();
      if (isLeft) ctx.ellipse(spotX, H / 2, arcRx, arcRy, 0, -ang, ang);
      else ctx.ellipse(spotX, H / 2, arcRx, arcRy, 0, Math.PI - ang, Math.PI + ang);
      ctx.stroke();
    }

    // Corner arcs
    const crx = 1.15 * mx;
    const cry = 1.15 * mz;
    ctx.beginPath();
    if (isLeft) ctx.ellipse(gx, padY, crx, cry, 0, 0, Math.PI / 2);
    else ctx.ellipse(gx, padY, crx, cry, 0, Math.PI / 2, Math.PI);
    ctx.stroke();

    ctx.beginPath();
    if (isLeft) ctx.ellipse(gx, H - padY, crx, cry, 0, -Math.PI / 2, 0);
    else ctx.ellipse(gx, H - padY, crx, cry, 0, Math.PI, Math.PI * 1.5);
    ctx.stroke();
  };

  drawEnd(true);
  drawEnd(false);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(lowMem ? 2 : 8, Math.max(1, maxAniso));
  tex.needsUpdate = true;
  return tex;
}

export function createGrassBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  let s = 4201;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const v = Math.floor(90 + rand() * 85);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 2, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 18);
  tex.anisotropy = Math.min(4, Math.max(1, maxAniso));
  return tex;
}

export function createFootballTextures(
  lowMem = false,
  includeBump = true,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture | null } {
  const scale = lowMem ? 0.5 : 1;
  const W = 512;
  const H = 256;
  const [canvas, ctx] = makeCanvas(W * scale, H * scale);
  ctx.scale(scale, scale);

  let bCanvas: HTMLCanvasElement | null = null;
  let bCtx: CanvasRenderingContext2D | null = null;
  if (includeBump) {
    [bCanvas, bCtx] = makeCanvas(W * scale, H * scale);
    bCtx.scale(scale, scale);
    bCtx.fillStyle = '#dcdcdc';
    bCtx.fillRect(0, 0, W, H);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, W, H);

  const drawPoly = (
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    sides: number,
    rot: number,
    fill: string,
    stroke: string,
  ) => {
    c.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.85;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = 4;
    c.stroke();
  };

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  if (bCtx) {
    bCtx.strokeStyle = '#404040';
    bCtx.lineWidth = 4;
  }
  for (let x = 0; x <= W; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 32, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + 32, 0); ctx.stroke();
    if (bCtx) {
      bCtx.beginPath(); bCtx.moveTo(x, 0); bCtx.lineTo(x + 32, H); bCtx.stroke();
      bCtx.beginPath(); bCtx.moveTo(x, H); bCtx.lineTo(x + 32, 0); bCtx.stroke();
    }
  }

  const pentagons: Array<[number, number, string]> = [
    [64, 64, '#111827'],
    [192, 64, '#0f172a'],
    [320, 64, '#111827'],
    [448, 64, '#0f172a'],
    [128, 128, '#1e293b'],
    [256, 128, '#111827'],
    [384, 128, '#1e293b'],
    [64, 192, '#111827'],
    [192, 192, '#0f172a'],
    [320, 192, '#111827'],
    [448, 192, '#0f172a'],
  ];
  for (const [x, y, col] of pentagons) {
    drawPoly(ctx, x, y, 24, 5, -Math.PI / 2, col, '#b8f22d');
    if (bCtx) drawPoly(bCtx, x, y, 24, 5, -Math.PI / 2, '#b0b0b0', '#262626');
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;

  let bumpMap: THREE.CanvasTexture | null = null;
  if (bCanvas) {
    bumpMap = new THREE.CanvasTexture(bCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;
  }
  return { map, bumpMap };
}

export function createJerseyTexture(
  kit: KitColors,
  number: number,
  isGK: boolean,
  lowMem = false,
): THREE.CanvasTexture {
  const size = lowMem ? 128 : 256;
  const [canvas, ctx] = makeCanvas(size, size);
  if (lowMem) ctx.scale(0.5, 0.5);

  const primary = isGK ? kit.gkPrimary : kit.primary;
  const secondary = isGK ? kit.gkSecondary : kit.secondary;

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 256, 256);

  if (!isGK) {
    ctx.fillStyle = secondary;
    if (kit.pattern === 'stripes') {
      for (let x = 0; x < 256; x += 36) ctx.fillRect(x, 0, 18, 256);
    } else if (kit.pattern === 'hoops') {
      for (let y = 0; y < 256; y += 36) ctx.fillRect(0, y, 256, 18);
    } else if (kit.pattern === 'sash') {
      ctx.save();
      ctx.translate(128, 128);
      ctx.rotate(-0.62);
      ctx.fillRect(-180, -28, 360, 56);
      ctx.restore();
    } else if (kit.pattern === 'half') {
      ctx.fillRect(128, 0, 128, 256);
    }
  } else {
    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.moveTo(0, 70); ctx.lineTo(128, 130); ctx.lineTo(256, 70);
    ctx.lineTo(256, 105); ctx.lineTo(128, 165); ctx.lineTo(0, 105);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Collar band & hem trim
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 0, 256, 18);
  ctx.fillStyle = kit.accent;
  ctx.fillRect(0, 240, 256, 16);

  // Chest crest
  ctx.fillStyle = kit.accent;
  ctx.beginPath();
  ctx.arc(88, 72, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Back squad number
  const lum = hexLuminance(primary);
  ctx.fillStyle = lum > 0.56 ? '#0f172a' : '#f8fafc';
  ctx.strokeStyle = lum > 0.56 ? 'rgba(255,255,255,0.6)' : 'rgba(15,23,42,0.75)';
  ctx.lineWidth = 5;
  ctx.font = 'bold 88px "Barlow Condensed", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText(String(number), 192, 138);
  ctx.fillText(String(number), 192, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function hexLuminance(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Strict power-of-two scrolling LED ad board texture (WebGL1 RepeatWrapping-safe). */
export function createAdBoardTexture(
  homeName: string,
  awayName: string,
  homeColor: string,
  lowMem = false,
): THREE.CanvasTexture {
  const W = lowMem ? 512 : 1024;
  const H = 64;
  const [canvas, ctx] = makeCanvas(W, H);
  if (lowMem) ctx.scale(0.5, 1);

  const panels = [
    { bg: '#0b0f16', fg: '#b8f22d', text: 'PITCHLINE FC' },
    { bg: homeColor, fg: hexLuminance(homeColor) > 0.55 ? '#0b0f16' : '#ffffff', text: homeName.toUpperCase() },
    { bg: '#132033', fg: '#f8fafc', text: 'MATCHDAY LIVE' },
    { bg: '#1e293b', fg: '#b8f22d', text: awayName.toUpperCase() },
  ];
  const pw = 1024 / panels.length;
  panels.forEach((p, idx) => {
    ctx.fillStyle = p.bg;
    ctx.fillRect(idx * pw, 0, pw, H);
    ctx.fillStyle = p.fg;
    ctx.font = 'bold 28px "Barlow Condensed", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.text, idx * pw + pw / 2, H / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect((idx + 1) * pw - 2, 8, 2, H - 16);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

/** Fallback crowd band texture used only when WebGL1 lacks ANGLE_instanced_arrays. */
export function createCrowdBandTexture(homeColor: string, awayColor: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#222b38';
  ctx.fillRect(0, 0, 256, 64);
  const palette = [homeColor, homeColor, homeColor, awayColor, '#e2e8f0', '#475569', '#94a3b8', '#0f172a'];
  let s = 7717;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 32; col++) {
      if (col % 16 === 8) continue;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      const x = col * 8 + 1;
      const y = row * 16 + 4 + Math.floor(rand() * 3);
      ctx.fillRect(x, y, 6, 9);
      ctx.fillStyle = '#d6b59c';
      ctx.fillRect(x + 2, y - 3, 2, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

export function createNetTexture(lowMem = false): THREE.CanvasTexture {
  const size = lowMem ? 64 : 128;
  const [canvas, ctx] = makeCanvas(size, size);
  if (lowMem) ctx.scale(0.5, 0.5);
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 3;
  const step = 16;
  for (let i = -128; i < 256; i += step) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 128, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + 128, 0); ctx.lineTo(i, 128); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(5, 12, 8, 0.56)');
  grad.addColorStop(0.55, 'rgba(5, 12, 8, 0.25)');
  grad.addColorStop(1, 'rgba(5, 12, 8, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function createSkyTexture(weather: WeatherType): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(32, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  if (weather === 'sunny') {
    grad.addColorStop(0, '#1d5ea8');
    grad.addColorStop(0.45, '#5b9bd5');
    grad.addColorStop(0.76, '#b7d6ee');
    grad.addColorStop(1, '#dce8e6');
  } else if (weather === 'cloudy') {
    grad.addColorStop(0, '#4f5d6b');
    grad.addColorStop(0.5, '#7c8a96');
    grad.addColorStop(0.82, '#a7b2bc');
    grad.addColorStop(1, '#bcc4cc');
  } else if (weather === 'rainy') {
    grad.addColorStop(0, '#1d2733');
    grad.addColorStop(0.5, '#324152');
    grad.addColorStop(0.82, '#4d5d6e');
    grad.addColorStop(1, '#586675');
  } else {
    grad.addColorStop(0, '#060a14');
    grad.addColorStop(0.48, '#0c1628');
    grad.addColorStop(0.8, '#172740');
    grad.addColorStop(1, '#23354f');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFaceTexture(skinTone: string, hairColor: string, lowMem = false): THREE.CanvasTexture {
  const size = lowMem ? 64 : 128;
  const [canvas, ctx] = makeCanvas(size, size);
  if (lowMem) ctx.scale(0.5, 0.5);
  ctx.fillStyle = skinTone;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, 0, 128, 22);
  const cx = 64;
  ctx.fillStyle = '#18181b';
  ctx.fillRect(cx - 14, 58, 6, 4);
  ctx.fillRect(cx + 8, 58, 6, 4);
  ctx.fillStyle = hairColor;
  ctx.fillRect(cx - 16, 52, 10, 3);
  ctx.fillRect(cx + 6, 52, 10, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(cx - 2, 62, 4, 12);
  ctx.fillStyle = 'rgba(90,38,32,0.45)';
  ctx.fillRect(cx - 7, 80, 14, 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
