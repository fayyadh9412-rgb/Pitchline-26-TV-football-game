import * as THREE from 'three';
import { KitColors, PitchDimensions, WeatherType } from '../types.ts';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * Generates a crisp FIFA-proportioned pitch albedo texture with alternating mowed stripes,
 * organic turf noise, subtle penalty-area wear, and bright painted chalk markings.
 */
export function createPitchTexture(pitch: PitchDimensions, maxAniso: number): THREE.CanvasTexture {
  const W = 2048;
  const H = 1280;
  const [canvas, ctx] = makeCanvas(W, H);

  // Outer surround turf margin inside texture coordinates
  const padX = 110;
  const padY = 90;
  const fieldW = W - padX * 2;
  const fieldH = H - padY * 2;

  // Base apron grass
  ctx.fillStyle = '#255e2c';
  ctx.fillRect(0, 0, W, H);

  // Alternating vertical mowed stripes (18 bands for realistic stadium look)
  const stripes = 18;
  const stripeW = fieldW / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2f7a38' : '#378b40';
    ctx.fillRect(padX + i * stripeW, padY, stripeW + 1, fieldH);
  }

  // Subtle horizontal cross-cut sheen
  const hStripes = 10;
  const hStripeH = fieldH / hStripes;
  for (let j = 0; j < hStripes; j++) {
    ctx.fillStyle = j % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.025)';
    ctx.fillRect(padX, padY + j * hStripeH, fieldW, hStripeH);
  }

  // Fine organic turf speckle (deterministic pseudo-random)
  let s = 1337;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 18000; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(180,235,140,0.055)' : 'rgba(15,45,18,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle realistic goal-mouth wear
  const drawWear = (cx: number, cy: number, rx: number, ry: number) => {
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    grad.addColorStop(0, 'rgba(128, 108, 66, 0.22)');
    grad.addColorStop(1, 'rgba(128, 108, 66, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  const mx = fieldW / pitch.length;
  const mz = fieldH / pitch.width;
  drawWear(padX + 2.2 * mx, H / 2, 4.5 * mx, 5.2 * mz);
  drawWear(W - padX - 2.2 * mx, H / 2, 4.5 * mx, 5.2 * mz);

  // Crisp chalk pitch markings
  ctx.strokeStyle = 'rgba(246, 250, 248, 0.94)';
  ctx.fillStyle = 'rgba(246, 250, 248, 0.94)';
  ctx.lineWidth = Math.max(3, 0.14 * mx);
  ctx.lineCap = 'square';

  // Outer boundary
  ctx.strokeRect(padX, padY, fieldW, fieldH);

  // Halfway line & center circle
  ctx.beginPath();
  ctx.moveTo(W / 2, padY);
  ctx.lineTo(W / 2, H - padY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(W / 2, H / 2, pitch.centerCircleRadius * mx, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(W / 2, H / 2, Math.max(4, 0.25 * mx), 0, Math.PI * 2);
  ctx.fill();

  // Helper for left & right penalty boxes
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
    ctx.arc(spotX, H / 2, Math.max(3.5, 0.22 * mx), 0, Math.PI * 2);
    ctx.fill();

    // Penalty arc (only outside the box)
    const arcR = pitch.centerCircleRadius * mx;
    const boxEdgeDist = (pitch.penaltyLength - pitch.penaltySpotDist) * mx;
    if (arcR > boxEdgeDist) {
      const ang = Math.acos(boxEdgeDist / arcR);
      ctx.beginPath();
      if (isLeft) ctx.arc(spotX, H / 2, arcR, -ang, ang);
      else ctx.arc(spotX, H / 2, arcR, Math.PI - ang, Math.PI + ang);
      ctx.stroke();
    }

    // Corner arcs
    const cr = 1.15 * mx;
    ctx.beginPath();
    if (isLeft) ctx.arc(gx, padY, cr, 0, Math.PI / 2);
    else ctx.arc(gx, padY, cr, Math.PI / 2, Math.PI);
    ctx.stroke();

    ctx.beginPath();
    if (isLeft) ctx.arc(gx, H - padY, cr, -Math.PI / 2, 0);
    else ctx.arc(gx, H - padY, cr, Math.PI, Math.PI * 1.5);
    ctx.stroke();
  };

  drawEnd(true);
  drawEnd(false);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso);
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
  tex.anisotropy = Math.min(4, maxAniso);
  return tex;
}

export function createFootballTextures(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const W = 512;
  const H = 256;
  const [canvas, ctx] = makeCanvas(W, H);
  const [bCanvas, bCtx] = makeCanvas(W, H);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#dcdcdc';
  bCtx.fillRect(0, 0, W, H);

  // Geometric modern match-ball panel graphic so spin is clearly readable
  const drawPoly = (c: CanvasRenderingContext2D, cx: number, cy: number, r: number, sides: number, rot: number, fill: string, stroke: string) => {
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

  // Seam lattice
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  bCtx.strokeStyle = '#404040';
  bCtx.lineWidth = 4;
  for (let x = 0; x <= W; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 32, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + 32, 0); ctx.stroke();
    bCtx.beginPath(); bCtx.moveTo(x, 0); bCtx.lineTo(x + 32, H); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(x, H); bCtx.lineTo(x + 32, 0); bCtx.stroke();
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
    drawPoly(bCtx, x, y, 24, 5, -Math.PI / 2, '#b0b0b0', '#262626');
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export function createJerseyTexture(kit: KitColors, number: number, isGK: boolean): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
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
    // Subtle keeper chevron accent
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

  // Subtle chest crest on front (+Z maps roughly to x=64 on CylinderGeometry, back to x=192)
  ctx.fillStyle = kit.accent;
  ctx.beginPath();
  ctx.arc(88, 72, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Back squad number (clearly contrasting)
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

function hexLuminance(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function createAdBoardTexture(homeName: string, awayName: string, homeColor: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 96);
  const panels = [
    { bg: '#0b0f16', fg: '#b8f22d', text: 'PITCHLINE FC' },
    { bg: homeColor, fg: hexLuminance(homeColor) > 0.55 ? '#0b0f16' : '#ffffff', text: homeName.toUpperCase() },
    { bg: '#132033', fg: '#f8fafc', text: 'MATCHDAY LIVE' },
    { bg: '#1e293b', fg: '#b8f22d', text: awayName.toUpperCase() },
  ];
  const pw = 1024 / panels.length;
  panels.forEach((p, idx) => {
    ctx.fillStyle = p.bg;
    ctx.fillRect(idx * pw, 0, pw, 96);
    ctx.fillStyle = p.fg;
    ctx.font = 'bold 34px "Barlow Condensed", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.text, idx * pw + pw / 2, 48);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect((idx + 1) * pw - 2, 12, 2, 72);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

export function createNetTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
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
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createSkyTexture(weather: WeatherType): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(32, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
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
  ctx.fillRect(0, 0, 32, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFaceTexture(skinTone: string, hairColor: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = skinTone;
  ctx.fillRect(0, 0, 128, 128);
  // Subtle facial shading on front hemisphere (x around 32 in Three.js Sphere UV when facing +Z)
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, 0, 128, 22);
  // Eyes & eyebrows
  const cx = 64;
  ctx.fillStyle = '#18181b';
  ctx.fillRect(cx - 14, 58, 6, 4);
  ctx.fillRect(cx + 8, 58, 6, 4);
  ctx.fillStyle = hairColor;
  ctx.fillRect(cx - 16, 52, 10, 3);
  ctx.fillRect(cx + 6, 52, 10, 3);
  // Subtle nose bridge & mouth
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(cx - 2, 62, 4, 12);
  ctx.fillStyle = 'rgba(90,38,32,0.45)';
  ctx.fillRect(cx - 7, 80, 14, 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
