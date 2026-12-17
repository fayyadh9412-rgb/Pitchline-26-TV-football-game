import * as THREE from 'three';
import { CameraMode, MatchPhase, PitchDimensions, PlayerState } from '../types.ts';

const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _currentLook = new THREE.Vector3(0, 0, 0);

/**
 * Manages all 5 professional football broadcast cameras + attract-mode menu orbit.
 * Uses smooth exponential damping and strict stadium-clearance clamping so the camera
 * never clips through stands or snaps abruptly.
 */
export class CameraManager {
  private initialized = false;
  private orbitAngle = 0.45;

  public reset(): void {
    this.initialized = false;
  }

  public update(
    camera: THREE.PerspectiveCamera,
    mode: CameraMode,
    phase: MatchPhase,
    pitch: PitchDimensions,
    ballX: number,
    ballY: number,
    ballZ: number,
    ballVx: number,
    ballVz: number,
    focusedPlayer: PlayerState | null,
    isAttract: boolean,
    dt: number,
    simTime: number,
  ): void {
    const isRush = pitch.length < 70;
    const scale = isRush ? 0.66 : 1.0;

    if (isAttract) {
      // Majestic slow cinematic stadium orbit behind the Android TV menu
      this.orbitAngle += dt * 0.085;
      const rx = pitch.halfLength * 0.62;
      const rz = pitch.halfWidth * 0.92;
      _desiredPos.set(
        Math.cos(this.orbitAngle) * rx,
        16.5 * scale + Math.sin(simTime * 0.25) * 2.2,
        Math.sin(this.orbitAngle) * rz + 10,
      );
      // Keep mostly on south-east / south-west side so main stand & floodlights frame the pitch
      if (_desiredPos.z < 12) _desiredPos.z = 12 + (12 - _desiredPos.z) * 0.4;
      _desiredLook.set(ballX * 0.35, 1.4, ballZ * 0.25);
      camera.fov = THREE.MathUtils.damp(camera.fov, 44, 4, dt);
      camera.updateProjectionMatrix();
      this.applyDamped(camera, dt, 2.2);
      return;
    }

    // Special dramatic camera during penalty kick
    if (phase === 'penalty' || phase === 'penalties_shootout') {
      const attackDir = ballX >= 0 ? 1 : -1;
      const goalX = attackDir * pitch.halfLength;
      _desiredPos.set(ballX - attackDir * 7.8, 3.1, ballZ * 0.25);
      _desiredLook.set(goalX, 1.35, 0);
      camera.fov = THREE.MathUtils.damp(camera.fov, 42, 6, dt);
      camera.updateProjectionMatrix();
      this.applyDamped(camera, dt, 5.5);
      return;
    }

    // Automatic Goal Replay orbit camera
    const activeMode: CameraMode = phase === 'goal_replay' || phase === 'goal_scored' ? 'replay' : mode;

    const leadX = THREE.MathUtils.clamp(ballVx * 0.34, -8, 8);
    const leadZ = THREE.MathUtils.clamp(ballVz * 0.22, -4, 4);
    const fx = THREE.MathUtils.clamp(ballX + leadX, -pitch.halfLength * 0.9, pitch.halfLength * 0.9);
    const fz = THREE.MathUtils.clamp(ballZ + leadZ, -pitch.halfWidth * 0.72, pitch.halfWidth * 0.72);

    let targetFov = 38;
    let lambda = 4.6;

    if (activeMode === 'broadcast') {
      // Classic EA Sports FC elevated TV Broadcast telephoto angle
      const camX = THREE.MathUtils.clamp(fx * 0.74, -pitch.halfLength * 0.68, pitch.halfLength * 0.68);
      const camY = 23.5 * scale + Math.abs(fz) * 0.14;
      const camZ = pitch.halfWidth + 24.5 * scale + fz * 0.28;
      _desiredPos.set(camX, camY, camZ);
      _desiredLook.set(fx * 0.92, Math.min(2.2, ballY * 0.25) + 0.4, fz * 0.58);
      targetFov = isRush ? 40 : 35;
      lambda = 4.8;
    } else if (activeMode === 'dynamic') {
      // Closer, punchier, more immersive action follow camera
      const camX = THREE.MathUtils.clamp(fx * 0.86, -pitch.halfLength * 0.78, pitch.halfLength * 0.78);
      const camY = 14.8 * scale + ballY * 0.15;
      const camZ = THREE.MathUtils.clamp(fz + 24.5 * scale, pitch.halfWidth * 0.55, pitch.halfWidth + 24);
      _desiredPos.set(camX, camY, camZ);
      _desiredLook.set(fx, 0.9 + ballY * 0.2, fz * 0.82);
      targetFov = 42;
      lambda = 6.2;
    } else if (activeMode === 'tactical') {
      // High wide co-op view showing full passing lanes & defensive shape
      const camX = THREE.MathUtils.clamp(fx * 0.52, -pitch.halfLength * 0.48, pitch.halfLength * 0.48);
      const camY = 34.0 * scale;
      const camZ = pitch.halfWidth + 32.0 * scale;
      _desiredPos.set(camX, camY, camZ);
      _desiredLook.set(fx * 0.65, 0, fz * 0.35);
      targetFov = 40;
      lambda = 3.8;
    } else if (activeMode === 'player') {
      // Over-the-shoulder / Pro camera anchored behind controlled player looking toward goal/ball
      const px = focusedPlayer ? focusedPlayer.pos.x : ballX;
      const pz = focusedPlayer ? focusedPlayer.pos.z : ballZ;
      const attackDir = focusedPlayer ? (focusedPlayer.team === 'home' ? 1 : -1) : 1;
      _desiredPos.set(px - attackDir * 12.5, 5.2, pz + 7.5);
      _desiredLook.set(ballX * 0.65 + (px + attackDir * 12) * 0.35, 1.15, ballZ * 0.65 + pz * 0.35);
      targetFov = 48;
      lambda = 6.0;
    } else {
      // Goal replay sweeping low-angle broadcast close-up
      const ang = simTime * 0.75 + (ballX >= 0 ? -0.9 : 2.2);
      const dist = 13.5;
      const rx = THREE.MathUtils.clamp(ballX + Math.cos(ang) * dist, -pitch.halfLength - 6, pitch.halfLength + 6);
      const rz = THREE.MathUtils.clamp(ballZ + Math.sin(ang) * dist, -pitch.halfWidth + 2, pitch.halfWidth + 14);
      _desiredPos.set(rx, 4.6, rz);
      _desiredLook.set(ballX, Math.max(1.0, ballY + 0.4), ballZ);
      targetFov = 44;
      lambda = 5.2;
    }

    // Clamp height and keep inside clear sky envelope
    _desiredPos.y = Math.max(2.6, Math.min(48, _desiredPos.y));

    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 4, dt);
      camera.updateProjectionMatrix();
    }

    this.applyDamped(camera, dt, lambda);
  }

  private applyDamped(camera: THREE.PerspectiveCamera, dt: number, lambda: number): void {
    if (!this.initialized) {
      camera.position.copy(_desiredPos);
      _currentLook.copy(_desiredLook);
      camera.lookAt(_currentLook);
      this.initialized = true;
      return;
    }
    camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredPos.x, lambda, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredPos.y, lambda, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredPos.z, lambda, dt);

    _currentLook.x = THREE.MathUtils.damp(_currentLook.x, _desiredLook.x, lambda + 1.5, dt);
    _currentLook.y = THREE.MathUtils.damp(_currentLook.y, _desiredLook.y, lambda + 1.5, dt);
    _currentLook.z = THREE.MathUtils.damp(_currentLook.z, _desiredLook.z, lambda + 1.5, dt);

    camera.lookAt(_currentLook);
  }
}
