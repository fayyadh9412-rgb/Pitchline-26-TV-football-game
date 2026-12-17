import * as THREE from 'three';
import { PitchDimensions } from '../types.ts';
import { createAdBoardTexture, createGrassBumpTexture, createNetTexture, createPitchTexture } from './Textures.ts';

export interface StadiumHandles {
  group: THREE.Group;
  pitchMat: THREE.MeshStandardMaterial;
  adBoardTex: THREE.CanvasTexture;
  adBoardMat: THREE.MeshStandardMaterial;
  floodlightMat: THREE.MeshStandardMaterial;
  crowdMesh: THREE.InstancedMesh;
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

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export function buildStadium(
  pitch: PitchDimensions,
  homeName: string,
  awayName: string,
  homeColor: string,
  awayColor: string,
  maxAniso: number,
  receiveShadows: boolean,
): StadiumHandles {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Match the padding embedded in createPitchTexture (W=2048 padX=110, H=1280 padY=90)
  const scaleX = 2048 / (2048 - 220);
  const scaleZ = 1280 / (1280 - 180);
  const planeW = pitch.length * scaleX;
  const planeD = pitch.width * scaleZ;

  // 1. Far horizon terrain (prevents floating box in empty void)
  const outerGeo = track(new THREE.PlaneGeometry(520, 520));
  const outerMat = track(new THREE.MeshStandardMaterial({
    color: '#192a22',
    roughness: 0.96,
    metalness: 0.0,
  }));
  const outerGround = new THREE.Mesh(outerGeo, outerMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.18;
  group.add(outerGround);

  // 2. Stadium technical apron (athletic dark slate-blue turf surround)
  const apronGeo = track(new THREE.PlaneGeometry(pitch.length + 28, pitch.width + 24));
  const apronMat = track(new THREE.MeshStandardMaterial({
    color: '#18362a',
    roughness: 0.9,
    metalness: 0.02,
  }));
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.03;
  apron.receiveShadow = receiveShadows;
  group.add(apron);

  // 3. Main FIFA pitch surface
  const pitchTex = track(createPitchTexture(pitch, maxAniso));
  const bumpTex = track(createGrassBumpTexture(maxAniso));
  const pitchGeo = track(new THREE.PlaneGeometry(planeW, planeD));
  const pitchMat = track(new THREE.MeshStandardMaterial({
    map: pitchTex,
    bumpMap: bumpTex,
    bumpScale: 0.035,
    roughness: 0.84,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  }));
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = receiveShadows;
  group.add(pitchMesh);

  // 4. Perimeter LED Advertising Boards
  const adBoardTex = track(createAdBoardTexture(homeName, awayName, homeColor));
  const adBoardMat = track(new THREE.MeshStandardMaterial({
    map: adBoardTex,
    emissiveMap: adBoardTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.35,
    roughness: 0.38,
    metalness: 0.15,
  }));
  const adBackMat = track(new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.7, metalness: 0.3 }));

  const addBoard = (w: number, x: number, z: number, rotY: number) => {
    const geo = track(new THREE.BoxGeometry(w, 0.95, 0.25));
    const mesh = new THREE.Mesh(geo, [adBackMat, adBackMat, adBackMat, adBackMat, adBoardMat, adBackMat]);
    mesh.position.set(x, 0.475, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
  };
  const adZ = pitch.halfWidth + 4.4;
  const adX = pitch.halfLength + 5.8;
  // North side (split for player tunnel)
  const segW = pitch.length * 0.46;
  addBoard(segW, -segW * 0.5 - 3.6, -adZ, 0);
  addBoard(segW, segW * 0.5 + 3.6, -adZ, 0);
  // South side
  addBoard(pitch.length + 2, 0, adZ, Math.PI);
  // West & East behind goals
  addBoard(pitch.width + 1, -adX, 0, Math.PI / 2);
  addBoard(pitch.width + 1, adX, 0, -Math.PI / 2);

  // 5. Goals (posts, crossbar, stanchions, deformable nets)
  const postMat = track(new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    roughness: 0.28,
    metalness: 0.28,
  }));
  const netTex = track(createNetTexture());
  const netMat = track(new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    alphaTest: 0.15,
    opacity: 0.88,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.0,
    depthWrite: false,
  }));

  const buildGoal = (side: 'home' | 'away') => {
    const dir = side === 'home' ? -1 : 1;
    const gx = dir * pitch.halfLength;
    const gw = pitch.goalHalfWidth;
    const gh = pitch.goalHeight;
    const gd = pitch.goalDepth;
    const pr = pitch.postRadius;

    const gGroup = new THREE.Group();
    const postGeo = track(new THREE.CylinderGeometry(pr, pr, gh, 12));
    const leftPost = new THREE.Mesh(postGeo, postMat);
    leftPost.position.set(gx, gh / 2, -gw);
    gGroup.add(leftPost);

    const rightPost = new THREE.Mesh(postGeo, postMat);
    rightPost.position.set(gx, gh / 2, gw);
    gGroup.add(rightPost);

    const barGeo = track(new THREE.CylinderGeometry(pr, pr, gw * 2 + pr * 2, 12));
    const crossbar = new THREE.Mesh(barGeo, postMat);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(gx, gh, 0);
    gGroup.add(crossbar);

    // Rear frame stanchions & bottom anchor tube
    const stanchionGeo = track(new THREE.CylinderGeometry(0.032, 0.032, gd, 8));
    const vertRearGeo = track(new THREE.CylinderGeometry(0.032, 0.032, gh, 8));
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
    const rearGround = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.032, gw * 2, 8)), postMat);
    rearGround.rotation.x = Math.PI / 2;
    rearGround.position.set(gx + dir * gd, 0.04, 0);
    gGroup.add(rearGround);

    // Subdivided deformable back net
    const backGeo = track(new THREE.PlaneGeometry(gw * 2, gh, 10, 6));
    const backNet = new THREE.Mesh(backGeo, netMat);
    backNet.position.set(gx + dir * gd, gh / 2, 0);
    backNet.rotation.y = side === 'home' ? Math.PI / 2 : -Math.PI / 2;
    gGroup.add(backNet);
    const backBase = new Float32Array((backGeo.attributes.position as THREE.BufferAttribute).array);

    // Side & roof nets
    const sideGeo = track(new THREE.PlaneGeometry(gd, gh, 4, 4));
    for (const zSign of [-1, 1]) {
      const sNet = new THREE.Mesh(sideGeo, netMat);
      sNet.position.set(gx + dir * (gd / 2), gh / 2, zSign * gw);
      gGroup.add(sNet);
    }
    const roofGeo = track(new THREE.PlaneGeometry(gd, gw * 2, 4, 8));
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
  const poleMat = track(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 }));
  const flagGeo = track(new THREE.PlaneGeometry(0.46, 0.32));
  flagGeo.translate(0.23, 0, 0);
  const flagMat = track(new THREE.MeshStandardMaterial({ color: '#b8f22d', side: THREE.DoubleSide, roughness: 0.65 }));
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
  const concreteMat = track(new THREE.MeshStandardMaterial({ color: '#27303f', roughness: 0.88, metalness: 0.06 }));
  const darkSteelMat = track(new THREE.MeshStandardMaterial({ color: '#141b26', roughness: 0.42, metalness: 0.72 }));
  const accentFasciaMat = track(new THREE.MeshStandardMaterial({ color: homeColor, roughness: 0.48, metalness: 0.15 }));
  const glassMat = track(new THREE.MeshStandardMaterial({
    color: '#64748b',
    transparent: true,
    opacity: 0.36,
    roughness: 0.15,
    metalness: 0.35,
    depthWrite: false,
  }));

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
  const seatPositions: Array<[number, number, number, number]> = []; // x, y, z, rotY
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

    // Lower retaining wall + team fascia stripe
    const wall = new THREE.Mesh(track(new THREE.BoxGeometry(length, 2.0, 0.8)), concreteMat);
    wall.position.set(0, 1.0, innerOffset);
    standGroup.add(wall);
    const fascia = new THREE.Mesh(track(new THREE.BoxGeometry(length, 0.45, 0.86)), accentFasciaMat);
    fascia.position.set(0, 1.85, innerOffset);
    standGroup.add(fascia);

    // Tiered risers
    const stepSpacingX = isRush ? 2.1 : 2.35;
    const seatCountX = Math.floor((length - 4) / stepSpacingX);

    for (let r = 0; r < rowsPerStand; r++) {
      const ry = 2.0 + r * rowRise;
      const rz = innerOffset + r * rowDepth + rowDepth * 0.5;
      const riser = new THREE.Mesh(track(new THREE.BoxGeometry(length, rowRise, rowDepth)), concreteMat);
      riser.position.set(0, ry - rowRise * 0.5, rz);
      standGroup.add(riser);

      // Populate spectator anchor slots
      if (r % 1 === 0) {
        for (let c = 0; c < seatCountX; c++) {
          // Leave subtle aisle gaps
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

    // Back structural wall
    const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(length + 1, totalHeight + (withUpperTier ? 8 : 3), 1.4)), darkSteelMat);
    backWall.position.set(0, (totalHeight + (withUpperTier ? 8 : 3)) * 0.5, innerOffset + totalDepth + 0.7);
    standGroup.add(backWall);

    // Optional upper tier & VIP concourse strip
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

    // Cantilevered steel roof canopy
    if (hasRoof) {
      const roofDepth = totalDepth + (withUpperTier ? 6.5 : 3.0);
      const roofMat = track(new THREE.MeshStandardMaterial({ color: '#1c2536', roughness: 0.45, metalness: 0.6 }));
      const roof = new THREE.Mesh(track(new THREE.BoxGeometry(length + 2.5, 0.65, roofDepth)), roofMat);
      roof.position.set(0, roofY, innerOffset + totalDepth * 0.42);
      roof.rotation.x = 0.08;
      standGroup.add(roof);

      const lip = new THREE.Mesh(track(new THREE.BoxGeometry(length + 2.5, 0.35, 0.5)), accentFasciaMat);
      lip.position.set(0, roofY - 0.55, innerOffset + totalDepth * 0.42 - roofDepth * 0.5);
      standGroup.add(lip);
    }

    // Orient stand around pitch
    if (axis === 'z') {
      standGroup.rotation.y = sign === -1 ? Math.PI : 0;
    } else {
      standGroup.rotation.y = sign === 1 ? Math.PI / 2 : -Math.PI / 2;
    }
    group.add(standGroup);
  };

  // North (far main stand — full upper tier + roof)
  buildStand(pitch.length + 12, pitch.halfWidth + 8.0, 'z', -1, true, !isRush);
  // South (camera-side stand — lower open terrace so broadcast camera never clips!)
  buildStand(pitch.length + 12, pitch.halfWidth + 9.2, 'z', 1, false, false);
  // West & East behind-goal stands
  buildStand(pitch.width + 14, pitch.halfLength + 9.6, 'x', -1, true, !isRush);
  buildStand(pitch.width + 14, pitch.halfLength + 9.6, 'x', 1, true, !isRush);

  // Corner bowl connectors (clean dark architectural towers)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new THREE.Mesh(track(new THREE.CylinderGeometry(8.5, 9.5, sz === -1 ? 22 : 12, 8)), darkSteelMat);
      corner.position.set(sx * (pitch.halfLength + 16), sz === -1 ? 11 : 6, sz * (pitch.halfWidth + 15));
      group.add(corner);
    }
  }

  // 9. Four Floodlight Pylons
  const floodlightMat = track(new THREE.MeshStandardMaterial({
    color: '#fff8e7',
    emissive: new THREE.Color('#fff5d6'),
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.1,
  }));
  const pylonGeo = track(new THREE.CylinderGeometry(0.45, 0.9, isRush ? 26 : 38, 8));
  const headGeo = track(new THREE.BoxGeometry(7.2, 3.6, 0.9));
  const lampGeo = track(new THREE.PlaneGeometry(6.4, 2.8));
  const pylonH = isRush ? 26 : 38;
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

  // 10. Animated InstancedMesh Crowd (single draw call!)
  const crowdGeo = track(new THREE.BoxGeometry(0.48, 0.88, 0.34));
  const crowdMat = track(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.0 }));
  const count = seatPositions.length;
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, count);
  const crowdBasePositions = new Float32Array(count * 3);
  const crowdRotY = new Float32Array(count);
  const crowdScales = new Float32Array(count * 3);
  const crowdPhases = new Float32Array(count);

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

  let crowdCursor = 0;
  let netWasDeformed = false;

  const updateWeatherVisuals = (weather: 'sunny' | 'cloudy' | 'rainy' | 'night') => {
    if (weather === 'rainy') {
      pitchMat.roughness = 0.36; // glossy wet turf
      pitchMat.metalness = 0.08;
      pitchMat.color.set('#d2e0d4');
      floodlightMat.emissiveIntensity = 1.65;
      adBoardMat.emissiveIntensity = 0.72;
    } else if (weather === 'night') {
      pitchMat.roughness = 0.68;
      pitchMat.metalness = 0.04;
      pitchMat.color.set('#e8f2ea');
      floodlightMat.emissiveIntensity = 2.4;
      adBoardMat.emissiveIntensity = 0.95;
    } else if (weather === 'cloudy') {
      pitchMat.roughness = 0.82;
      pitchMat.metalness = 0.02;
      pitchMat.color.set('#e6ece7');
      floodlightMat.emissiveIntensity = 0.75;
      adBoardMat.emissiveIntensity = 0.45;
    } else {
      pitchMat.roughness = 0.85;
      pitchMat.metalness = 0.01;
      pitchMat.color.set('#ffffff');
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
      // Pin outer edges to goal frame
      const edgeU = 1 - Math.abs(bx) / pitch.goalHalfWidth;
      const edgeV = 1 - Math.abs(by) / (pitch.goalHeight * 0.5);
      const pin = Math.max(0, Math.min(1, edgeU * edgeV * 2.2));
      const ripple = amp > 0.01 ? Math.sin(time * 24 + bx * 2.1 + by * 2.5) * amp * pin : 0;
      attr.setZ(i, bz - ripple);
    }
    attr.needsUpdate = true;
  };

  const updateDynamic = (time: number, dt: number, excitement: number, netStrength: number, netPos: { x: number; y: number; z: number }) => {
    // Scroll LED ad boards gently
    adBoardTex.offset.x = (adBoardTex.offset.x + dt * 0.035) % 1;

    // Flutter corner flags
    for (let i = 0; i < cornerFlags.length; i++) {
      cornerFlags[i].rotation.y = Math.sin(time * 5.2 + i * 1.4) * 0.35 + 0.25;
    }

    // Update a rolling slice of the instanced crowd each frame for ultra-low CPU cost
    if (count > 0) {
      const batch = Math.min(count, Math.max(120, Math.floor(count * 0.22)));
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
