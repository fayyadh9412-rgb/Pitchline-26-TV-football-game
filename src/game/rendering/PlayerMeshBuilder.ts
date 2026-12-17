import * as THREE from 'three';
import { KitColors, PlayerProfile } from '../types.ts';
import { createFaceTexture, createJerseyTexture } from './Textures.ts';

export interface PlayerRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  shadow: THREE.Mesh;
  jerseyMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

interface SharedPlayerGeometries {
  torso: THREE.CylinderGeometry;
  pelvis: THREE.CylinderGeometry;
  neck: THREE.CylinderGeometry;
  head: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  hairTop: THREE.BoxGeometry;
  hairAfro: THREE.SphereGeometry;
  upperArm: THREE.CylinderGeometry;
  sleeve: THREE.CylinderGeometry;
  forearm: THREE.CylinderGeometry;
  hand: THREE.BoxGeometry;
  glove: THREE.BoxGeometry;
  shortLeg: THREE.CylinderGeometry;
  thighSkin: THREE.CylinderGeometry;
  sock: THREE.CylinderGeometry;
  boot: THREE.BoxGeometry;
  shadow: THREE.PlaneGeometry;
}

let sharedGeo: SharedPlayerGeometries | null = null;

function getSharedGeo(): SharedPlayerGeometries {
  if (sharedGeo) return sharedGeo;
  sharedGeo = {
    torso: new THREE.CylinderGeometry(0.21, 0.165, 0.50, 10),
    pelvis: new THREE.CylinderGeometry(0.165, 0.175, 0.18, 10),
    neck: new THREE.CylinderGeometry(0.06, 0.068, 0.09, 8),
    head: new THREE.SphereGeometry(0.125, 12, 10),
    hairCap: new THREE.SphereGeometry(0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairTop: new THREE.BoxGeometry(0.15, 0.075, 0.19),
    hairAfro: new THREE.SphereGeometry(0.165, 10, 8),
    sleeve: new THREE.CylinderGeometry(0.062, 0.056, 0.19, 8),
    upperArm: new THREE.CylinderGeometry(0.05, 0.044, 0.12, 8),
    forearm: new THREE.CylinderGeometry(0.043, 0.036, 0.25, 8),
    hand: new THREE.BoxGeometry(0.055, 0.075, 0.04),
    glove: new THREE.BoxGeometry(0.085, 0.11, 0.065),
    shortLeg: new THREE.CylinderGeometry(0.088, 0.076, 0.27, 8),
    thighSkin: new THREE.CylinderGeometry(0.071, 0.06, 0.14, 8),
    sock: new THREE.CylinderGeometry(0.058, 0.044, 0.36, 8),
    boot: new THREE.BoxGeometry(0.095, 0.07, 0.22),
    shadow: new THREE.PlaneGeometry(1.15, 1.15),
  };
  return sharedGeo;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function cachedMat(key: string, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial(params);
    matCache.set(key, m);
  }
  return m;
}

/**
 * Builds an articulated 12+ part human football player rig with grounded bottom-center pivot (y = 0 at soles).
 * Local forward axis is +Z inside the rig; RenderingSystem rotates root.rotation.y so local +Z aligns with player.facing.
 */
export function buildPlayerRig(
  profile: PlayerProfile,
  kit: KitColors,
  shadowTex: THREE.CanvasTexture,
  castShadow: boolean,
): PlayerRig {
  const g = getSharedGeo();
  const isGK = profile.role === 'GK';
  const heightScale = profile.height / 1.80;

  const root = new THREE.Group();

  // Soft grounded contact shadow
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const shadow = new THREE.Mesh(g.shadow, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  // Body pivot scaled to player's real height (sole stays at y = 0)
  const bodyPivot = new THREE.Group();
  bodyPivot.scale.setScalar(heightScale);
  root.add(bodyPivot);

  const skinMat = cachedMat(`skin_${profile.skinTone}`, {
    color: profile.skinTone,
    roughness: 0.72,
    metalness: 0.0,
  });
  const hairMat = cachedMat(`hair_${profile.hairColor}`, {
    color: profile.hairColor,
    roughness: 0.85,
    metalness: 0.02,
  });
  const sleeveColor = isGK ? kit.gkPrimary : kit.primary;
  const sleeveMat = cachedMat(`sleeve_${sleeveColor}`, {
    color: sleeveColor,
    roughness: 0.78,
    metalness: 0.0,
  });
  const shortsMat = cachedMat(`shorts_${isGK ? kit.gkSecondary : kit.shorts}`, {
    color: isGK ? kit.gkSecondary : kit.shorts,
    roughness: 0.8,
    metalness: 0.0,
  });
  const socksMat = cachedMat(`socks_${isGK ? kit.gkPrimary : kit.socks}`, {
    color: isGK ? kit.gkPrimary : kit.socks,
    roughness: 0.82,
    metalness: 0.0,
  });
  const bootColors = ['#111827', '#f8fafc', '#ef4444', '#b8f22d', '#38bdf8', '#f59e0b'];
  const bootColor = bootColors[profile.number % bootColors.length];
  const bootMat = cachedMat(`boot_${bootColor}`, {
    color: bootColor,
    roughness: 0.35, // glossy synthetic leather contrast vs matte fabric
    metalness: 0.12,
  });
  const gloveMat = cachedMat('gk_glove', {
    color: '#f8fafc',
    roughness: 0.45,
    metalness: 0.05,
  });

  const jerseyTex = createJerseyTexture(kit, profile.number, isGK);
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.76,
    metalness: 0.0,
  });

  const faceTex = createFaceTexture(profile.skinTone, profile.hairColor);
  const headMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.68,
    metalness: 0.0,
  });

  const setShadow = (m: THREE.Mesh) => {
    m.castShadow = castShadow;
    m.receiveShadow = false;
  };

  // Hips / pelvis at y = 0.88m
  const hips = new THREE.Group();
  hips.position.set(0, 0.88, 0);
  bodyPivot.add(hips);

  const pelvisMesh = new THREE.Mesh(g.pelvis, shortsMat);
  pelvisMesh.position.y = 0.02;
  setShadow(pelvisMesh);
  hips.add(pelvisMesh);

  // Torso
  const torso = new THREE.Group();
  torso.position.set(0, 0.10, 0);
  hips.add(torso);

  const torsoMesh = new THREE.Mesh(g.torso, jerseyMat);
  torsoMesh.position.y = 0.25;
  torsoMesh.rotation.y = Math.PI * 0.5; // align chest crest to +Z, number to -Z
  torsoMesh.scale.set(1.06, 1, 0.78);
  setShadow(torsoMesh);
  torso.add(torsoMesh);

  // Neck & Head
  const neckMesh = new THREE.Mesh(g.neck, skinMat);
  neckMesh.position.set(0, 0.53, 0);
  torso.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, 0.67, 0);
  torso.add(head);

  const headMesh = new THREE.Mesh(g.head, headMat);
  headMesh.rotation.y = -Math.PI / 2; // align face texture center to +Z
  headMesh.scale.set(0.92, 1.05, 0.96);
  setShadow(headMesh);
  head.add(headMesh);

  // 5 distinct procedural hairstyles
  if (profile.hairStyle === 1) {
    const cap = new THREE.Mesh(g.hairCap, hairMat);
    cap.position.y = 0.015;
    head.add(cap);
  } else if (profile.hairStyle === 2) {
    const cap = new THREE.Mesh(g.hairCap, hairMat);
    cap.position.y = 0.02;
    head.add(cap);
    const top = new THREE.Mesh(g.hairTop, hairMat);
    top.position.set(0, 0.115, 0.02);
    head.add(top);
  } else if (profile.hairStyle === 3) {
    const afro = new THREE.Mesh(g.hairAfro, hairMat);
    afro.position.set(0, 0.055, -0.02);
    head.add(afro);
  } else if (profile.hairStyle === 4) {
    const cap = new THREE.Mesh(g.hairCap, hairMat);
    cap.position.y = 0.01;
    cap.scale.set(1.04, 1.08, 1.12);
    head.add(cap);
  }

  // Arms builder
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.25, 0.45, 0);
    torso.add(shoulder);

    const sleeve = new THREE.Mesh(g.sleeve, sleeveMat);
    sleeve.position.y = -0.09;
    setShadow(sleeve);
    shoulder.add(sleeve);

    const upper = new THREE.Mesh(g.upperArm, isGK ? sleeveMat : skinMat);
    upper.position.y = -0.23;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    shoulder.add(elbow);

    const fore = new THREE.Mesh(g.forearm, isGK ? sleeveMat : skinMat);
    fore.position.y = -0.125;
    setShadow(fore);
    elbow.add(fore);

    const hand = new THREE.Mesh(isGK ? g.glove : g.hand, isGK ? gloveMat : skinMat);
    hand.position.y = -0.27;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Legs builder (hip at 0.88 -> knee at 0.46 -> ankle at 0.07 -> boot sole at 0.0)
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.105, -0.02, 0);
    hips.add(hip);

    const shortLeg = new THREE.Mesh(g.shortLeg, shortsMat);
    shortLeg.position.y = -0.135;
    setShadow(shortLeg);
    hip.add(shortLeg);

    const thigh = new THREE.Mesh(g.thighSkin, skinMat);
    thigh.position.y = -0.33;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);

    const sock = new THREE.Mesh(g.sock, socksMat);
    sock.position.y = -0.18;
    setShadow(sock);
    knee.add(sock);

    const boot = new THREE.Mesh(g.boot, bootMat);
    boot.position.set(0, -0.405, 0.055); // sole rests at y = 0 in standing pose
    setShadow(boot);
    knee.add(boot);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    bodyPivot,
    hips,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    shadow,
    jerseyMat,
    dispose: () => {
      jerseyTex.dispose();
      jerseyMat.dispose();
      faceTex.dispose();
      headMat.dispose();
      shadowMat.dispose();
    },
  };
}
