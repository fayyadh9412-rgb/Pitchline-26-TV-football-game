import * as THREE from 'three';
import { PitchDimensions } from '../types.ts';
import {
  PITCH_PAD_X_RATIO,
  PITCH_PAD_Y_RATIO,
  createAdBoardTexture,
  createCrowdBandTexture,
  createGrassBumpTexture,
  createNetTexture,
  createPitchTexture,
} from './Textures.ts';

export type StadiumLitMaterial = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;

export interface StadiumHandles {
  group: THREE.Group;
  pitchMat: StadiumLitMaterial;
  adBoardTex: THREE.CanvasTexture;
  adBoardMat: StadiumLitMaterial;
  floodlightMat: StadiumLitMaterial;
  crowdMesh: THREE.InstancedMesh | null;
  crowdBasePositions: Float32Array;
  crowdPhases: Float32Array;
  homeBackNet: THREE.Mesh;
  awayBackNet: THREE.Mesh;
  homeBackNetBase: Float32Array;
  awayBackNetBase: Float32Array;
  cornerFlags: THREE.Mesh[];
  updateWeatherVisuals: (weather: 'sunny' | 'cloudy' | 'rainy' | 'night') => void;
  updateDynamic: (time: number, dt: number, excitement: number, netStrength: number, netPos: { x: number; y: number; z: number }) => void;
  dispose: () => void;
}

export interface StadiumBuildOptions {
  lowCostShading?: boolean;
  lowMem?: boolean;
  supportsInstancing?: boolean;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Builds a single merged BufferGeometry containing crisp 3D FIFA pitch markings
 * (touchlines, goal lines, halfway line, center circle & spot, penalty boxes,
 * 6-yard boxes, penalty spots & arcs, and corner arcs) at y = 0 facing +Y.
 * Rendered as one draw call so lines never mipmap away or z-fight on 16-bit TV GPUs.
 */
export function buildPitchLinesGeometry(pitch: PitchDimensions, lineWidth = 0.25): THREE.BufferGeometry {
  const positions: number[] = [];
  const hwLine = lineWidth * 0.5;
  const hl = pitch.halfLength;
  const hw = pitch.halfWidth;

  const pushTri = (
    ax: number, az: number,
    bx: number, bz: number,
    cx: number, cz: number,
  ) => {
    positions.push(ax, 0, az, bx, 0, bz, cx, 0, cz);
  };

  const addSegment = (x0: number, z0: number, x1: number, z1: number, extend = true) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return;
    const tx = dx / len;
    const tz = dz / len;
    const nx = -tz;
    const nz = tx;
    const ex = extend ? hwLine : 0;
    const ax = x0 - tx * ex;
    const az = z0 - tz * ex;
    const bx = x1 + tx * ex;
    const bz = z1 + tz * ex;
    const v0x = ax + nx * hwLine; const v0z = az + nz * hwLine;
    const v1x = ax - nx * hwLine; const v1z = az - nz * hwLine;
    const v2x = bx - nx * hwLine; const v2z = bz - nz * hwLine;
    const v3x = bx + nx * hwLine; const v3z = bz + nz * hwLine;
    pushTri(v0x, v0z, v2x, v2z, v1x, v1z);
    pushTri(v0x, v0z, v3x, v3z, v2x, v2z);
  };

  const addArc = (cx: number, cz: number, radius: number, a0: number, a1: number, segs: number) => {
    const ri = Math.max(0.01, radius - hwLine);
    const ro = radius + hwLine;
    const start = Math.min(a0, a1);
    const end = Math.max(a0, a1);
    for (let i = 0; i < segs; i++) {
      const t0 = start + ((end - start) * i) / segs;
      const t1 = start + ((end - start) * (i + 1)) / segs;
      const c0 = Math.cos(t0); const s0 = Math.sin(t0);
      const c1 = Math.cos(t1); const s1 = Math.sin(t1);
      const in0x = cx + c0 * ri; const in0z = cz + s0 * ri;
      const out0x = cx + c0 * ro; const out0z = cz + s0 * ro;
      const in1x = cx + c1 * ri; const in1z = cz + s1 * ri;
      const out1x = cx + c1 * ro; const out1z = cz + s1 * ro;
      pushTri(in0x, in0z, in1x, in1z, out1x, out1z);
      pushTri(in0x, in0z, out1x, out1z, out0x, out0z);
    }
  };

  const addDisc = (cx: number, cz: number, radius: number, segs: number) => {
    for (let i = 0; i < segs; i++) {
      const t0 = (Math.PI * 2 * i) / segs;
      const t1 = (Math.PI * 2 * (i + 1)) / segs;
      pushTri(
        cx, cz,
        cx + Math.cos(t1) * radius, cz + Math.sin(t1) * radius,
        cx + Math.cos(t0) * radius, cz + Math.sin(t0) * radius,
      );
    }
  };

  // Outer touchlines & goal lines
  addSegment(-hl, -hw, hl, -hw);
  addSegment(hl, -hw, hl, hw);
  addSegment(hl, hw, -hl, hw);
  addSegment(-hl, hw, -hl, -hw);

  // Halfway line, center circle & center spot
  addSegment(0, -hw, 0, hw);
  addArc(0, 0, pitch.centerCircleRadius, 0, Math.PI * 2, 48);
  addDisc(0, 0, 0.36, 14);

  // Both penalty areas, 6-yard boxes, penalty spots, penalty arcs & corner arcs
  for (const dir of [-1, 1]) {
    const gx = dir * hl;
    const inward = -dir;

    const px = gx + inward * pitch.penaltyLength;
    const ph = pitch.penaltyWidth * 0.5;
    addSegment(gx, -ph, px, -ph);
    addSegment(px, -ph, px, ph);
    addSegment(px, ph, gx, ph);

    const sx = gx + inward * pitch.sixYardLength;
    const sh = pitch.sixYardWidth * 0.5;
    addSegment(gx, -sh, sx, -sh);
    addSegment(sx, -sh, sx, sh);
    addSegment(sx, sh, gx, sh);

    const spotX = gx + inward * pitch.penaltySpotDist;
    addDisc(spotX, 0, 0.32, 12);

    const boxEdgeDist = pitch.penaltyLength - pitch.penaltySpotDist;
    if (pitch.centerCircleRadius > boxEdgeDist) {
      const ang = Math.acos(boxEdgeDist / pitch.centerCircleRadius);
      if (dir === -1) addArc(spotX, 0, pitch.centerCircleRadius, -ang, ang, 18);
      else addArc(spotX, 0, pitch.centerCircleRadius, Math.PI - ang, Math.PI + ang, 18);
    }

    const cr = 1.15;
    if (dir === -1) {
      addArc(gx, -hw, cr, 0, Math.PI / 2, 8);
      addArc(gx, hw, cr, -Math.PI / 2, 0, 8);
    } else {
      addArc(gx, -hw, cr, Math.PI / 2, Math.PI, 8);
      addArc(gx, hw, cr, Math.PI, Math.PI * 1.5, 8);
    }
  }

  const geo = new THREE.BufferGeometry();
  const posArr = new Float32Array(positions);
  const normArr = new Float32Array(positions.length);
  for (let i = 1; i < normArr.length; i += 3) normArr[i] = 1;
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  geo.computeBoundingSphere();
  return geo;
}

export function buildStadium(
  pitch: PitchDimensions,
  homeName: string,
  awayName: string,
  homeColor: string,
  awayColor: string,
  maxAniso: number,
  receiveShadows: boolean,
  options: StadiumBuildOptions = {},
): StadiumHandles {
  const { lowCostShading = false, lowMem = false, supportsInstancing = true } = options;

  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const makeLit = (params: {
    color?: string;
    map?: THREE.Texture | null;
    bumpMap?: THREE.Texture | null;
    bumpScale?: number;
    emissive?: THREE.Color;
    emissiveMap?: THREE.Texture | null;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    transparent?: boolean;
    alphaTest?: number;
    opacity?: number;
    side?: THREE.Side;
    depthWrite?: boolean;
    polygonOffset?: boolean;
    polygonOffsetFactor?: number;
    polygonOffsetUnits?: number;
  }): StadiumLitMaterial => {
    if (lowCostShading) {
      return track(
        new THREE.MeshLambertMaterial({
          color: params.color,
          map: params.map ?? undefined,
          emissive: params.emissive,
          emissiveMap: params.emissiveMap ?? undefined,
          emissiveIntensity: params.emissiveIntensity,
          transparent: params.transparent,
          alphaTest: params.alphaTest,
          opacity: params.opacity,
          side: params.side,
          depthWrite: params.depthWrite,
          polygonOffset: params.polygonOffset,
          polygonOffsetFactor: params.polygonOffsetFactor,
          polygonOffsetUnits: params.polygonOffsetUnits,
        }),
      );
    }
    return track(
      new THREE.MeshStandardMaterial({
        color: params.color,
        map: params.map ?? undefined,
        bumpMap: params.bumpMap ?? undefined,
        bumpScale: params.bumpScale,
        emissive: params.emissive,
        emissiveMap: params.emissiveMap ?? undefined,
        emissiveIntensity: params.emissiveIntensity,
        roughness: params.roughness ?? 0.8,
        metalness: params.metalness ?? 0.0,
        transparent: params.transparent,
        alphaTest: params.alphaTest,
        opacity: params.opacity,
        side: params.side,
        depthWrite: params.depthWrite,
        polygonOffset: params.polygonOffset,
        polygonOffsetFactor: params.polygonOffsetFactor,
        polygonOffsetUnits: params.polygonOffsetUnits,
      }),
    );
  };

  // Match the proportional padding embedded in createPitchTexture
  const scaleX = 1 / (1 - 2 * PITCH_PAD_X_RATIO);
  const scaleZ = 1 / (1 - 2 * PITCH_PAD_Y_RATIO);
  const planeW = pitch.length * scaleX;
  const planeD = pitch.width * scaleZ;

  // 1. Far horizon terrain (pushed well below pitch to avoid 16-bit depth-buffer z-fighting on TV GPUs)
  const outerGeo = track(new THREE.PlaneGeometry(520, 520));
  const outerMat = makeLit({
    color: '#2d5934',
    roughness: 0.96,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 4,
    polygonOffsetUnits: 4,
  });
  const outerGround = new THREE.Mesh(outerGeo, outerMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.6;
  outerGround.renderOrder = 0;
  group.add(outerGround);

  // 2. Stadium technical apron built as a 4-strip frame AROUND pitchMesh (zero overlap under the grass,
  //    eliminating 16-bit depth-buffer occlusion on Mali-450/G31 TV GPUs and cutting fill-rate overdraw)
  const apronMat = makeLit({
    color: '#36823a',
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  const apronTotalW = Math.max(planeW + 2, pitch.length + 28);
  const apronTotalD = Math.max(planeD + 2, pitch.width + 24);
  const apronSideX = (apronTotalW - planeW) * 0.5;
  const apronSideZ = (apronTotalD - planeD) * 0.5;
  const addApronStrip = (w: number, d: number, x: number, z: number) => {
    const stripGeo = track(new THREE.PlaneGeometry(w, d));
    const strip = new THREE.Mesh(stripGeo, apronMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(x, -0.015, z);
    strip.receiveShadow = receiveShadows;
    strip.renderOrder = 1;
    group.add(strip);
  };
  addApronStrip(apronTotalW, apronSideZ, 0, -(planeD + apronSideZ) * 0.5);
  addApronStrip(apronTotalW, apronSideZ, 0, (planeD + apronSideZ) * 0.5);
  addApronStrip(apronSideX, planeD, -(planeW + apronSideX) * 0.5, 0);
  addApronStrip(apronSideX, planeD, (planeW + apronSideX) * 0.5, 0);

  // 3. Main FIFA pitch surface (strict power-of-two texture, no positive polygonOffset push-back)
  const pitchTex = track(createPitchTexture(pitch, maxAniso, lowMem));
  const bumpTex = lowCostShading ? null : track(createGrassBumpTexture(maxAniso));
  const pitchGeo = track(new THREE.PlaneGeometry(planeW, planeD));
  const pitchMat = makeLit({
    map: pitchTex,
    bumpMap: bumpTex,
    bumpScale: 0.035,
    roughness: 0.82,
    metalness: 0.01,
  });
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = receiveShadows;
  pitchMesh.renderOrder = 1;
  group.add(pitchMesh);

  // 3b. Crisp single-draw-call 3D white pitch markings (always sharp at TV broadcast distance)
  const pitchLinesGeo = track(buildPitchLinesGeometry(pitch, lowMem ? 0.27 : 0.23));
  const pitchLinesMat = track(
    new THREE.MeshBasicMaterial({
      color: '#f8fcf9',
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    }),
  );
  const pitchLinesMesh = new THREE.Mesh(pitchLinesGeo, pitchLinesMat);
  pitchLinesMesh.position.y = 0.02;
  pitchLinesMesh.renderOrder = 2;
  pitchLinesMesh.frustumCulled = false;
  group.add(pitchLinesMesh);

  // 4. Perimeter LED Advertising Boards (strict power-of-two texture)
  const adBoardTex = track(createAdBoardTexture(homeName, awayName, homeColor, lowMem));
  const adBoardMat = makeLit({
    map: adBoardTex,
    emissiveMap: adBoardTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.35,
    roughness: 0.38,
    metalness: 0.15,
  });
  const adBackMat = makeLit({ color: '#111827', roughness: 0.7, metalness: 0.3 });

  const addBoard = (w: number, x: number, z: number, rotY: number) => {
    const geo = track(new THREE.BoxGeometry(w, 0.95, 0.25));
    const mesh = new THREE.Mesh(geo, [adBackMat, adBackMat, adBackMat, adBackMat, adBoardMat, adBackMat]);
    mesh.position.set(x, 0.475, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
  };
  const adZ = pitch.halfWidth + 4.4;
  const adX = pitch.halfLength + 5.8;
  const segW = pitch.length * 0.46;
  addBoard(segW, -segW * 0.5 - 3.6, -adZ, 0);
  addBoard(segW, segW * 0.5 + 3.6, -adZ, 0);
  addBoard(pitch.length + 2, 0, adZ, Math.PI);
  addBoard(pitch.width + 1, -adX, 0, Math.PI / 2);
  addBoard(pitch.width + 1, adX, 0, -Math.PI / 2);

  // 5. Goals (posts, crossbar, stanchions, deformable nets)
  const postMat = makeLit({ color: '#f8fafc', roughness: 0.28, metalness: 0.28 });
  const netTex = track(createNetTexture(lowMem));
  const netMat = makeLit({
    map: netTex,
    transparent: true,
    alphaTest: 0.15,
    opacity: 0.88,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.0,
    depthWrite: false,
  });

  const postSegs = lowCostShading ? 6 : 12;
  const thinSegs = lowCostShading ? 5 : 8;

  const buildGoal = (side: 'home' | 'away') => {
    const dir = side === 'home' ? -1 : 1;
    const gx = dir * pitch.halfLength;
    const gw = pitch.goalHalfWidth;
    const gh = pitch.goalHeight;
    const gd = pitch.goalDepth;
    const pr = pitch.postRadius;

    const gGroup = new THREE.Group();
    const postGeo = track(new THREE.CylinderGeometry(pr, pr, gh, postSegs));
    const leftPost = new THREE.Mesh(postGeo, postMat);
    leftPost.position.set(gx, gh / 2, -gw);
    gGroup.add(leftPost);

    const rightPost = new THREE.Mesh(postGeo, postMat);
    rightPost.position.set(gx, gh / 2, gw);
    gGroup.add(rightPost);

    const barGeo = track(new THREE.CylinderGeometry(pr, pr, gw * 2 + pr * 2, postSegs));
    const crossbar = new THREE.Mesh(barGeo, postMat);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(gx, gh, 0);
    gGroup.add(crossbar);

    const stanchionGeo = track(new THREE.CylinderGeometry(0.032, 0.032, gd, thinSegs));
    const vertRearGeo = track(new THREE.CylinderGeometry(0.032, 0.032, gh, thinSegs));
    for (const zSign of [-1, 1]) {
      const topBar = new THREE.Mesh(stanchionGeo, postMat);
      topBar.rotation.z = Math.PI / 2;
      topBar.position.set(gx + dir * (gd / 2), gh, zSign * gw);
      gGroup.add(topBar);

      const botBar = new THREE.Mesh(stanchionGeo, postMat);
      botBar.rotation.z = Math.PI / 2;
      botBar.position.set(gx + dir * (gd / 2), 0.04, zSign * gw);
      gGroup.add(botBar);

      const rearPost = new THREE.Mesh(vertRearGeo, postMat);
      rearPost.position.set(gx + dir * gd, gh / 2, zSign * gw);
      gGroup.add(rearPost);
    }
    const rearGround = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.032, gw * 2, thinSegs)), postMat);
    rearGround.rotation.x = Math.PI / 2;
    rearGround.position.set(gx + dir * gd, 0.04, 0);
    gGroup.add(rearGround);

    const backGeo = track(new THREE.PlaneGeometry(gw * 2, gh, lowCostShading ? 6 : 10, lowCostShading ? 4 : 6));
    const backNet = new THREE.Mesh(backGeo, netMat);
    backNet.position.set(gx + dir * gd, gh / 2, 0);
    backNet.rotation.y = side === 'home' ? Math.PI / 2 : -Math.PI / 2;
    gGroup.add(backNet);
    const backBase = new Float32Array((backGeo.attributes.position as THREE.BufferAttribute).array);

    const sideGeo = track(new THREE.PlaneGeometry(gd, gh, 2, 2));
    for (const zSign of [-1, 1]) {
      const sNet = new THREE.Mesh(sideGeo, netMat);
      sNet.position.set(gx + dir * (gd / 2), gh / 2, zSign * gw);
      gGroup.add(sNet);
    }
    const roofGeo = track(new THREE.PlaneGeometry(gd, gw * 2, 2, 4));
    const rNet = new THREE.Mesh(roofGeo, netMat);
    rNet.rotation.x = Math.PI / 2;
    rNet.position.set(gx + dir * (gd / 2), gh, 0);
    gGroup.add(rNet);

    group.add(gGroup);
    return { backNet, backBase };
  };

  const homeGoal = buildGoal('home');
  const awayGoal = buildGoal('away');

  // 6. Corner Flags
  const poleGeo = track(new THREE.CylinderGeometry(0.025, 0.025, 1.55, 6));
  const poleMat = makeLit({ color: '#f8fafc', roughness: 0.4 });
  const flagGeo = track(new THREE.PlaneGeometry(0.46, 0.32));
  flagGeo.translate(0.23, 0, 0);
  const flagMat = makeLit({ color: '#b8f22d', side: THREE.DoubleSide, roughness: 0.65 });
  const cornerFlags: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(sx * pitch.halfLength, 0.775, sz * pitch.halfWidth);
      group.add(pole);
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.set(sx * pitch.halfLength, 1.38, sz * pitch.halfWidth);
      group.add(flag);
      cornerFlags.push(flag);
    }
  }

  // 7. Player Tunnel & Team Dugouts (North touchline -Z)
  const concreteMat = makeLit({ color: '#27303f', roughness: 0.88, metalness: 0.06 });
  const darkSteelMat = makeLit({ color: '#141b26', roughness: 0.42, metalness: 0.72 });
  const roofMat = makeLit({ color: '#1c2536', roughness: 0.45, metalness: 0.6 });
  const accentFasciaMat = makeLit({ color: homeColor, roughness: 0.48, metalness: 0.15 });
  const glassMat = makeLit({
    color: '#64748b',
    transparent: true,
    opacity: 0.36,
    roughness: 0.15,
    metalness: 0.35,
    depthWrite: false,
  });

  // Fallback textured crowd riser material when WebGL1 lacks ANGLE_instanced_arrays
  let riserCrowdMat: StadiumLitMaterial | null = null;
  if (!supportsInstancing) {
    const crowdTex = track(createCrowdBandTexture(homeColor, awayColor));
    riserCrowdMat = makeLit({ map: crowdTex, roughness: 0.9, metalness: 0.0 });
  }

  const tunnelArch = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 3.8, 3.5)), darkSteelMat);
  tunnelArch.position.set(0, 1.9, -pitch.halfWidth - 6.8);
  group.add(tunnelArch);
  const tunnelHole = new THREE.Mesh(
    track(new THREE.BoxGeometry(4.4, 2.9, 3.7)),
    track(new THREE.MeshBasicMaterial({ color: '#05080f' })),
  );
  tunnelHole.position.set(0, 1.45, -pitch.halfWidth - 6.8);
  group.add(tunnelHole);

  for (const side of [-1, 1]) {
    const dx = side * 12;
    const dz = -pitch.halfWidth - 5.9;
    const bench = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.5, 0.8)), side === -1 ? accentFasciaMat : darkSteelMat);
    bench.position.set(dx, 0.45, dz);
    group.add(bench);
    const shelter = new THREE.Mesh(track(new THREE.BoxGeometry(7.6, 2.1, 1.4)), glassMat);
    shelter.position.set(dx, 1.15, dz - 0.1);
    group.add(shelter);
    const cap = new THREE.Mesh(track(new THREE.BoxGeometry(7.8, 0.14, 1.7)), darkSteelMat);
    cap.position.set(dx, 2.25, dz);
    group.add(cap);
  }

  // 8. Architectural Stadium Stands + Seat Tiers + Roof Canopy
  const seatPositions: Array<[number, number, number, number]> = [];
  const isRush = pitch.length < 70;
  const rowsPerStand = isRush ? 5 : 8;
  const rowDepth = 1.65;
  const rowRise = 1.15;

  const buildStand = (
    length: number,
    innerOffset: number,
    axis: 'x' | 'z',
    sign: -1 | 1,
    hasRoof: boolean,
    withUpperTier: boolean,
  ) => {
    const standGroup = new THREE.Group();
    const totalDepth = rowsPerStand * rowDepth;
    const totalHeight = rowsPerStand * rowRise + 1.8;

    const wall = new THREE.Mesh(track(new THREE.BoxGeometry(length, 2.0, 0.8)), concreteMat);
    wall.position.set(0, 1.0, innerOffset);
    standGroup.add(wall);
    const fascia = new THREE.Mesh(track(new THREE.BoxGeometry(length, 0.45, 0.86)), accentFasciaMat);
    fascia.position.set(0, 1.85, innerOffset);
    standGroup.add(fascia);

    const stepSpacingX = isRush ? 2.1 : 2.35;
    const seatCountX = Math.floor((length - 4) / stepSpacingX);

    for (let r = 0; r < rowsPerStand; r++) {
      const ry = 2.0 + r * rowRise;
      const rz = innerOffset + r * rowDepth + rowDepth * 0.5;
      const riserMat = riserCrowdMat
        ? [concreteMat, concreteMat, riserCrowdMat, concreteMat, riserCrowdMat, riserCrowdMat]
        : concreteMat;
      const riser = new THREE.Mesh(track(new THREE.BoxGeometry(length, rowRise, rowDepth)), riserMat);
      riser.position.set(0, ry - rowRise * 0.5, rz);
      standGroup.add(riser);

      if (supportsInstancing) {
        for (let c = 0; c < seatCountX; c++) {
          if (c % 12 === 6) continue;
          const sx = -length * 0.5 + 2.5 + c * stepSpacingX + ((r % 2) * 0.4);
          let wx = 0; let wz = 0; let rotY = 0;
          if (axis === 'z') {
            wx = sx * (sign === -1 ? 1 : -1);
            wz = sign * rz;
            rotY = sign === -1 ? 0 : Math.PI;
          } else {
            wx = sign * rz;
            wz = sx * (sign === 1 ? 1 : -1);
            rotY = sign === 1 ? -Math.PI / 2 : Math.PI / 2;
          }
          seatPositions.push([wx, ry + 0.45, wz, rotY]);
        }
      }
    }

    const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(length + 1, totalHeight + (withUpperTier ? 8 : 3), 1.4)), darkSteelMat);
    backWall.position.set(0, (totalHeight + (withUpperTier ? 8 : 3)) * 0.5, innerOffset + totalDepth + 0.7);
    standGroup.add(backWall);

    let roofY = totalHeight + 3.2;
    if (withUpperTier) {
      const vip = new THREE.Mesh(track(new THREE.BoxGeometry(length, 2.2, 2.2)), glassMat);
      vip.position.set(0, totalHeight + 1.2, innerOffset + totalDepth - 1.2);
      standGroup.add(vip);

      const upperFascia = new THREE.Mesh(track(new THREE.BoxGeometry(length, 0.7, 0.9)), accentFasciaMat);
      upperFascia.position.set(0, totalHeight + 2.5, innerOffset + totalDepth - 2.6);
      standGroup.add(upperFascia);

      const upperDeck = new THREE.Mesh(track(new THREE.BoxGeometry(length, 5.2, 7.5)), concreteMat);
      upperDeck.position.set(0, totalHeight + 5.2, innerOffset + totalDepth + 1.1);
      standGroup.add(upperDeck);
      roofY = totalHeight + 11.2;
    }

    if (hasRoof) {
      const roofDepth = totalDepth + (withUpperTier ? 6.5 : 3.0);
      const roof = new THREE.Mesh(track(new THREE.BoxGeometry(length + 2.5, 0.65, roofDepth)), roofMat);
      roof.position.set(0, roofY, innerOffset + totalDepth * 0.42);
      roof.rotation.x = 0.08;
      standGroup.add(roof);

      const lip = new THREE.Mesh(track(new THREE.BoxGeometry(length + 2.5, 0.35, 0.5)), accentFasciaMat);
      lip.position.set(0, roofY - 0.55, innerOffset + totalDepth * 0.42 - roofDepth * 0.5);
      standGroup.add(lip);
    }

    if (axis === 'z') {
      standGroup.rotation.y = sign === -1 ? Math.PI : 0;
    } else {
      standGroup.rotation.y = sign === 1 ? Math.PI / 2 : -Math.PI / 2;
    }
    group.add(standGroup);
  };

  buildStand(pitch.length + 12, pitch.halfWidth + 8.0, 'z', -1, true, !isRush);
  buildStand(pitch.length + 12, pitch.halfWidth + 9.2, 'z', 1, false, false);
  buildStand(pitch.width + 14, pitch.halfLength + 9.6, 'x', -1, true, !isRush);
  buildStand(pitch.width + 14, pitch.halfLength + 9.6, 'x', 1, true, !isRush);

  // Corner bowl connectors
  const cornerSegs = lowCostShading ? 6 : 8;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new THREE.Mesh(track(new THREE.CylinderGeometry(8.5, 9.5, sz === -1 ? 22 : 12, cornerSegs)), darkSteelMat);
      corner.position.set(sx * (pitch.halfLength + 16), sz === -1 ? 11 : 6, sz * (pitch.halfWidth + 15));
      group.add(corner);
    }
  }

  // 9. Four Floodlight Pylons
  const floodlightMat = makeLit({
    color: '#fff8e7',
    emissive: new THREE.Color('#fff5d6'),
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.1,
  });
  const pylonH = isRush ? 26 : 38;
  const pylonGeo = track(new THREE.CylinderGeometry(0.45, 0.9, pylonH, cornerSegs));
  const headGeo = track(new THREE.BoxGeometry(7.2, 3.6, 0.9));
  const lampGeo = track(new THREE.PlaneGeometry(6.4, 2.8));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (pitch.halfLength + 18);
      const pz = sz * (pitch.halfWidth + 16);
      const pylon = new THREE.Mesh(pylonGeo, darkSteelMat);
      pylon.position.set(px, pylonH / 2, pz);
      group.add(pylon);

      const head = new THREE.Mesh(headGeo, darkSteelMat);
      head.position.set(px, pylonH, pz);
      head.lookAt(0, 0, 0);
      group.add(head);

      const lamp = new THREE.Mesh(lampGeo, floodlightMat);
      lamp.position.set(0, 0, 0.48);
      head.add(lamp);
    }
  }

  // 10. Animated InstancedMesh Crowd (skipped safely if WebGL1 lacks ANGLE_instanced_arrays)
  const count = supportsInstancing ? seatPositions.length : 0;
  let crowdMesh: THREE.InstancedMesh | null = null;
  const crowdBasePositions = new Float32Array(count * 3);
  const crowdRotY = new Float32Array(count);
  const crowdScales = new Float32Array(count * 3);
  const crowdPhases = new Float32Array(count);

  if (count > 0) {
    const crowdGeo = track(new THREE.BoxGeometry(0.48, 0.88, 0.34));
    const crowdMat = makeLit({ roughness: 0.85, metalness: 0.0 });
    crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, count);
    disposables.push(crowdMesh);

    const palette = [homeColor, homeColor, homeColor, awayColor, '#e2e8f0', '#334155', '#475569', '#0f172a', '#94a3b8'];
    let seed = 9001;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const [x, y, z, rotY] = seatPositions[i];
      const sx = 0.88 + rand() * 0.24;
      const sy = 0.85 + rand() * 0.3;
      const sz = 0.9 + rand() * 0.2;
      crowdBasePositions[i * 3] = x;
      crowdBasePositions[i * 3 + 1] = y;
      crowdBasePositions[i * 3 + 2] = z;
      crowdRotY[i] = rotY;
      crowdScales[i * 3] = sx;
      crowdScales[i * 3 + 1] = sy;
      crowdScales[i * 3 + 2] = sz;
      crowdPhases[i] = rand() * Math.PI * 2;

      _dummy.position.set(x, y, z);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      crowdMesh.setMatrixAt(i, _dummy.matrix);

      const pick = palette[Math.floor(rand() * palette.length)];
      _color.set(pick);
      _color.offsetHSL(0, 0, (rand() - 0.5) * 0.08);
      crowdMesh.setColorAt(i, _color);
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
    if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
    crowdMesh.computeBoundingSphere();
    crowdMesh.frustumCulled = false;
    group.add(crowdMesh);
  }

  let crowdCursor = 0;
  let frameCounter = 0;
  let netWasDeformed = false;

  const setPbrPitch = (roughness: number, metalness: number) => {
    if (pitchMat instanceof THREE.MeshStandardMaterial) {
      pitchMat.roughness = roughness;
      pitchMat.metalness = metalness;
    }
  };

  const updateWeatherVisuals = (weather: 'sunny' | 'cloudy' | 'rainy' | 'night') => {
    if (weather === 'rainy') {
      setPbrPitch(0.36, 0.08);
      pitchMat.color.set('#d9ecd9');
      pitchLinesMat.color.set('#e6efe8');
      floodlightMat.emissiveIntensity = 1.65;
      adBoardMat.emissiveIntensity = 0.72;
    } else if (weather === 'night') {
      setPbrPitch(0.68, 0.03);
      pitchMat.color.set('#edf8ee');
      pitchLinesMat.color.set('#f4faf6');
      floodlightMat.emissiveIntensity = 2.4;
      adBoardMat.emissiveIntensity = 0.95;
    } else if (weather === 'cloudy') {
      setPbrPitch(0.80, 0.02);
      pitchMat.color.set('#f0f7f1');
      pitchLinesMat.color.set('#f2f6f3');
      floodlightMat.emissiveIntensity = 0.75;
      adBoardMat.emissiveIntensity = 0.45;
    } else {
      setPbrPitch(0.84, 0.01);
      pitchMat.color.set('#ffffff');
      pitchLinesMat.color.set('#ffffff');
      floodlightMat.emissiveIntensity = 0.25;
      adBoardMat.emissiveIntensity = 0.28;
    }
  };

  const deformNet = (mesh: THREE.Mesh, base: Float32Array, side: 'home' | 'away', strength: number, pos: { x: number; y: number; z: number }, time: number) => {
    const attr = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const isHitSide = (side === 'home' && pos.x < 0) || (side === 'away' && pos.x > 0);
    const amp = isHitSide ? strength * 0.65 : 0;
    for (let i = 0; i < attr.count; i++) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const bz = base[i * 3 + 2];
      const edgeU = 1 - Math.abs(bx) / pitch.goalHalfWidth;
      const edgeV = 1 - Math.abs(by) / (pitch.goalHeight * 0.5);
      const pin = Math.max(0, Math.min(1, edgeU * edgeV * 2.2));
      const ripple = amp > 0.01 ? Math.sin(time * 24 + bx * 2.1 + by * 2.5) * amp * pin : 0;
      attr.setZ(i, bz - ripple);
    }
    attr.needsUpdate = true;
  };

  const updateDynamic = (time: number, dt: number, excitement: number, netStrength: number, netPos: { x: number; y: number; z: number }) => {
    frameCounter++;
    adBoardTex.offset.x = (adBoardTex.offset.x + dt * 0.035) % 1;

    for (let i = 0; i < cornerFlags.length; i++) {
      cornerFlags[i].rotation.y = Math.sin(time * 5.2 + i * 1.4) * 0.35 + 0.25;
    }

    if (crowdMesh && count > 0 && (!lowCostShading || frameCounter % 2 === 0)) {
      const batch = lowCostShading
        ? Math.min(count, 64)
        : Math.min(count, Math.max(120, Math.floor(count * 0.22)));
      const hopAmp = 0.03 + excitement * 0.28;
      const hopFreq = 2.8 + excitement * 6.5;
      for (let k = 0; k < batch; k++) {
        const i = (crowdCursor + k) % count;
        const x = crowdBasePositions[i * 3];
        const y = crowdBasePositions[i * 3 + 1];
        const z = crowdBasePositions[i * 3 + 2];
        const wave = Math.abs(Math.sin(time * hopFreq + crowdPhases[i] + x * 0.06)) * hopAmp;
        _dummy.position.set(x, y + wave, z);
        _dummy.rotation.set(0, crowdRotY[i], 0);
        _dummy.scale.set(crowdScales[i * 3], crowdScales[i * 3 + 1], crowdScales[i * 3 + 2]);
        _dummy.updateMatrix();
        crowdMesh.setMatrixAt(i, _dummy.matrix);
      }
      crowdCursor = (crowdCursor + batch) % count;
      crowdMesh.instanceMatrix.needsUpdate = true;
    }

    if (netStrength > 0.01) {
      deformNet(homeGoal.backNet, homeGoal.backBase, 'home', netStrength, netPos, time);
      deformNet(awayGoal.backNet, awayGoal.backBase, 'away', netStrength, netPos, time);
      netWasDeformed = true;
    } else if (netWasDeformed) {
      deformNet(homeGoal.backNet, homeGoal.backBase, 'home', 0, netPos, time);
      deformNet(awayGoal.backNet, awayGoal.backBase, 'away', 0, netPos, time);
      netWasDeformed = false;
    }
  };

  return {
    group,
    pitchMat,
    adBoardTex,
    adBoardMat,
    floodlightMat,
    crowdMesh,
    crowdBasePositions,
    crowdPhases,
    homeBackNet: homeGoal.backNet,
    awayBackNet: awayGoal.backNet,
    homeBackNetBase: homeGoal.backBase,
    awayBackNetBase: awayGoal.backBase,
    cornerFlags,
    updateWeatherVisuals,
    updateDynamic,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
