import * as THREE from 'three';
import { PlayerActionState, PlayerState } from '../types.ts';
import { PlayerRig } from './PlayerMeshBuilder.ts';

/**
 * Procedural skeletal kinematics & motion blending controller.
 * Synchronizes stride swing directly with player.stridePhase (derived from actual ground speed)
 * to minimize foot sliding, and smoothly blends action overrides (kick, tackle, dive, celebrate).
 */
export class AnimationController {
  public updateRig(
    rig: PlayerRig,
    p: PlayerState,
    dt: number,
    overrideAction?: PlayerActionState,
    overrideStride?: number,
    simTime = 0,
  ): void {
    const action = overrideAction ?? p.action;
    const stride = overrideStride ?? p.stridePhase;
    const speed = overrideAction ? (action === 'sprint' ? 1 : action === 'jog' || action === 'dribble' ? 0.65 : action === 'walk' ? 0.28 : 0) : p.speedNorm;
    const damp = (cur: number, target: number, lambda = 16) => THREE.MathUtils.damp(cur, target, lambda, dt);

    // Default neutral targets
    let bodyRotX = 0;
    let bodyRotZ = 0;
    let bodyPosY = 0;
    let torsoRotX = 0.04;
    let torsoRotY = 0;
    let headRotX = 0;

    let lHipX = 0;
    let rHipX = 0;
    let lKneeX = 0;
    let rKneeX = 0;

    let lShX = 0;
    let rShX = 0;
    let lShZ = 0.08;
    let rShZ = -0.08;
    let lElbX = -0.18;
    let rElbX = -0.18;

    const swing = Math.sin(stride);
    const swingCos = Math.cos(stride);

    if (action === 'idle') {
      const breathe = Math.sin(simTime * 2.4 + p.slotIndex) * 0.025;
      torsoRotX = 0.04 + breathe;
      lShZ = 0.1 + breathe;
      rShZ = -0.1 - breathe;
    } else if (action === 'walk' || action === 'jog' || action === 'sprint' || action === 'dribble') {
      const amp = action === 'sprint' ? 0.96 : action === 'jog' ? 0.68 : action === 'dribble' ? 0.56 : 0.34;
      lHipX = swing * amp;
      rHipX = -swing * amp;
      // Realistic knee flexion on trailing/recovery leg (positive X bends shin backward for +Z forward)
      lKneeX = Math.max(0, -swingCos) * amp * 1.15;
      rKneeX = Math.max(0, swingCos) * amp * 1.15;
      // Vertical pelvis bounce synchronized with stride frequency (double speed)
      bodyPosY = Math.abs(swing) * (action === 'sprint' ? 0.095 : 0.05);
      // Athletic forward lean when accelerating/sprinting
      torsoRotX = 0.08 + speed * (action === 'dribble' ? 0.24 : 0.32);
      torsoRotY = -swing * amp * 0.2;
      // Counter-swinging bent arms
      lShX = -swing * amp * 0.85;
      rShX = swing * amp * 0.85;
      lElbX = -0.55 - speed * 0.65;
      rElbX = -0.55 - speed * 0.65;
      lShZ = 0.12 + speed * 0.08;
      rShZ = -0.12 - speed * 0.08;
    }

    // One-shot action overrides
    if (action === 'kick' || action === 'pass') {
      const prog = 1 - p.actionTimer / Math.max(0.05, p.actionDuration);
      // Wind-up (0..0.35) -> strike/follow-through (0.35..1.0)
      const kickArc = prog < 0.35
        ? -Math.sin((prog / 0.35) * Math.PI * 0.5) * (action === 'kick' ? 1.15 : 0.68)
        : Math.sin(((prog - 0.35) / 0.65) * Math.PI) * (action === 'kick' ? 1.25 : 0.78);
      const kneeBend = prog < 0.35 ? 1.1 : 0.15;
      if (p.actionFoot === 'right') {
        rHipX = -kickArc;
        rKneeX = kneeBend;
        lHipX = 0.22;
        lKneeX = 0.18;
        torsoRotY = -kickArc * 0.28;
        lShZ = 0.55;
      } else {
        lHipX = -kickArc;
        lKneeX = kneeBend;
        rHipX = 0.22;
        rKneeX = 0.18;
        torsoRotY = kickArc * 0.28;
        rShZ = -0.55;
      }
      torsoRotX = action === 'kick' ? -0.12 : 0.16;
    } else if (action === 'tackle') {
      torsoRotX = 0.36;
      rHipX = -1.05;
      rKneeX = 0.1;
      lHipX = 0.55;
      lKneeX = 0.75;
      bodyPosY = -0.14;
      lShZ = 0.65;
      rShZ = -0.65;
    } else if (action === 'slide') {
      bodyRotX = -1.25;
      bodyPosY = 0.22;
      rHipX = -0.45;
      rKneeX = 0.05;
      lHipX = -0.25;
      lKneeX = 1.15;
      lShX = 0.8;
      rShX = -0.6;
      lShZ = 0.7;
      rShZ = -0.5;
    } else if (action === 'jump') {
      torsoRotX = 0.18;
      lHipX = -0.55;
      rHipX = -0.35;
      lKneeX = 0.95;
      rKneeX = 0.85;
      lShZ = 0.9;
      rShZ = -0.9;
      lShX = -0.9;
      rShX = -0.9;
    } else if (action === 'gk_dive_left' || action === 'gk_dive_right') {
      const sign = action === 'gk_dive_left' ? 1 : -1;
      bodyRotZ = sign * 1.42;
      bodyPosY = 0.42;
      lShX = -2.85;
      rShX = -2.85;
      lShZ = 0.12;
      rShZ = -0.12;
      lElbX = -0.1;
      rElbX = -0.1;
      lHipX = -0.15;
      rHipX = 0.2;
      lKneeX = 0.25;
      rKneeX = 0.35;
    } else if (action === 'gk_catch') {
      torsoRotX = 0.22;
      lShX = -1.25;
      rShX = -1.25;
      lElbX = -1.0;
      rElbX = -1.0;
      lShZ = -0.18;
      rShZ = 0.18;
    } else if (action === 'celebrate') {
      const hop = Math.abs(Math.sin(simTime * 7.5 + p.slotIndex));
      bodyPosY = hop * 0.28;
      lShX = -2.6;
      rShX = -2.6;
      lShZ = 0.48;
      rShZ = -0.48;
      lElbX = -0.3;
      rElbX = -0.3;
      headRotX = -0.25;
    } else if (action === 'disappointed' || action === 'stunned') {
      torsoRotX = 0.42;
      headRotX = 0.35;
      lShZ = 0.45;
      rShZ = -0.45;
      lElbX = -1.1;
      rElbX = -1.1;
    }

    const rate = action === 'kick' || action === 'slide' || action.startsWith('gk_dive') ? 26 : 16;
    rig.bodyPivot.rotation.x = damp(rig.bodyPivot.rotation.x, bodyRotX, rate);
    rig.bodyPivot.rotation.z = damp(rig.bodyPivot.rotation.z, bodyRotZ, rate);
    rig.bodyPivot.position.y = damp(rig.bodyPivot.position.y, bodyPosY, rate);

    rig.torso.rotation.x = damp(rig.torso.rotation.x, torsoRotX, rate);
    rig.torso.rotation.y = damp(rig.torso.rotation.y, torsoRotY, rate);
    rig.head.rotation.x = damp(rig.head.rotation.x, headRotX, 12);

    rig.leftHip.rotation.x = damp(rig.leftHip.rotation.x, lHipX, rate);
    rig.rightHip.rotation.x = damp(rig.rightHip.rotation.x, rHipX, rate);
    rig.leftKnee.rotation.x = damp(rig.leftKnee.rotation.x, lKneeX, rate);
    rig.rightKnee.rotation.x = damp(rig.rightKnee.rotation.x, rKneeX, rate);

    rig.leftShoulder.rotation.x = damp(rig.leftShoulder.rotation.x, lShX, rate);
    rig.rightShoulder.rotation.x = damp(rig.rightShoulder.rotation.x, rShX, rate);
    rig.leftShoulder.rotation.z = damp(rig.leftShoulder.rotation.z, lShZ, rate);
    rig.rightShoulder.rotation.z = damp(rig.rightShoulder.rotation.z, rShZ, rate);
    rig.leftElbow.rotation.x = damp(rig.leftElbow.rotation.x, lElbX, rate);
    rig.rightElbow.rotation.x = damp(rig.rightElbow.rotation.x, rElbX, rate);

    // Scale contact shadow softly if airborne
    const heightFade = Math.max(0.45, 1 - p.pos.y * 0.45);
    rig.shadow.scale.setScalar(heightFade);
  }
}
