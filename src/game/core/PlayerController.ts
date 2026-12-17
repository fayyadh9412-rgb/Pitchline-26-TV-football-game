import {
  GameplayPreset,
  PHYSICS_CONSTANTS,
  PlayerProfile,
  PlayerRole,
  PlayerState,
  TeamSide,
} from '../types.ts';
import { angleLerp, clampAngle } from './PhysicsSystem.ts';

const C = PHYSICS_CONSTANTS;

export function createPlayerState(
  profile: PlayerProfile,
  team: TeamSide,
  slotIndex: number,
  role: PlayerRole,
  x: number,
  z: number,
): PlayerState {
  return {
    id: `${team}_${profile.id}`,
    profile,
    team,
    slotIndex,
    role,
    pos: { x, y: 0, z },
    prevPos: { x, y: 0, z },
    vel: { x: 0, y: 0, z: 0 },
    facing: team === 'home' ? 0 : Math.PI,
    stamina: 100,
    balance: 1,
    action: 'idle',
    actionTimer: 0,
    actionDuration: 0.3,
    actionFoot: profile.preferredFoot,
    kickCooldown: 0,
    tackleCooldown: 0,
    stunTimer: 0,
    hasBall: false,
    yellowCards: 0,
    redCard: false,
    sentOff: false,
    isControlledBy: 0,
    aiHomePos: { x, z },
    aiTargetPos: { x, z },
    aiNextThinkTime: 0,
    aiIntent: role === 'GK' ? 'gk_guard' : 'hold',
    aiMarkTargetId: null,
    gkReactionTimer: 0,
    gkDiveDir: 0,
    gkHoldTimer: 0,
    stridePhase: (slotIndex * 1.1) % (Math.PI * 2),
    speedNorm: 0,
  };
}

export class PlayerController {
  public stepPlayer(
    p: PlayerState,
    moveX: number,
    moveZ: number,
    sprint: boolean,
    preset: GameplayPreset,
    dt: number,
    isWet: boolean,
  ): void {
    p.prevPos.x = p.pos.x;
    p.prevPos.y = p.pos.y;
    p.prevPos.z = p.pos.z;

    if (p.sentOff) {
      p.pos.x = 0;
      p.pos.z = -90;
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      p.hasBall = false;
      p.isControlledBy = 0;
      return;
    }

    if (p.kickCooldown > 0) p.kickCooldown = Math.max(0, p.kickCooldown - dt);
    if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
    if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
    if (p.actionTimer > 0) p.actionTimer = Math.max(0, p.actionTimer - dt);
    if (p.gkHoldTimer > 0) p.gkHoldTimer = Math.max(0, p.gkHoldTimer - dt);
    p.balance = Math.min(1, p.balance + dt * 0.9);

    // Locked motion during slide tackle or goalkeeper dive
    const isSliding = p.action === 'slide' && p.actionTimer > 0;
    const isDiving = (p.action === 'gk_dive_left' || p.action === 'gk_dive_right') && p.actionTimer > 0;

    if (isSliding || isDiving) {
      const friction = isWet ? 0.965 : 0.92;
      const damp = Math.pow(friction, dt * 60);
      p.vel.x *= damp;
      p.vel.z *= damp;
      p.pos.x += p.vel.x * dt;
      p.pos.z += p.vel.z * dt;
      // Slight airborne arc during dive
      if (isDiving) {
        const prog = 1 - p.actionTimer / Math.max(0.05, p.actionDuration);
        p.pos.y = Math.sin(prog * Math.PI) * 0.55;
      }
      p.speedNorm = Math.hypot(p.vel.x, p.vel.z) / C.MAX_PLAYER_SPEED;
      return;
    }

    // Jump vertical arc
    if (p.action === 'jump' && p.actionTimer > 0) {
      const prog = 1 - p.actionTimer / Math.max(0.05, p.actionDuration);
      p.pos.y = Math.sin(prog * Math.PI) * 0.62;
    } else if (p.pos.y > 0) {
      p.pos.y = Math.max(0, p.pos.y - 6 * dt);
    }

    // Normalize movement input
    let ix = moveX;
    let iz = moveZ;
    const inputMag = Math.hypot(ix, iz);
    if (inputMag > 1) {
      ix /= inputMag;
      iz /= inputMag;
    }
    const clampedMag = Math.min(1, inputMag);

    const canSprint = sprint && p.stamina > 8 && clampedMag > 0.45 && p.stunTimer <= 0;
    const paceFactor = 0.78 + (p.profile.pace / 100) * 0.28;
    const dribblePenalty = p.hasBall ? (0.87 + (p.profile.dribbling / 100) * 0.08) : 1.0;
    const staminaFactor = preset === 'authentic'
      ? 0.72 + (p.stamina / 100) * 0.28
      : 0.86 + (p.stamina / 100) * 0.14;
    const presetSpeed = preset === 'competitive' ? 1.09 : 0.98;
    const stunFactor = p.stunTimer > 0 ? 0.35 : 1.0;

    const baseJog = 6.1;
    const baseSprint = 8.95;
    const targetMax = (canSprint ? baseSprint : baseJog) * paceFactor * dribblePenalty * staminaFactor * presetSpeed * stunFactor;
    const cappedMax = Math.min(C.MAX_PLAYER_SPEED, targetMax);

    // Turning radius: sharp 180-degree cuts slow the player momentarily for realistic momentum
    let turnSpeedPenalty = 1;
    if (clampedMag > 0.1) {
      const desiredFacing = Math.atan2(iz, ix);
      const angleDiff = Math.abs(clampAngle(desiredFacing - p.facing));
      const agility = preset === 'competitive' ? 12.5 : 8.8;
      const dribbleTurn = p.hasBall ? 0.84 : 1.0;
      p.facing = angleLerp(p.facing, desiredFacing, agility * dribbleTurn * dt);
      if (angleDiff > 1.1) {
        turnSpeedPenalty = preset === 'authentic' ? 0.68 : 0.82;
      }
    }

    const desiredVx = ix * cappedMax * turnSpeedPenalty;
    const desiredVz = iz * cappedMax * turnSpeedPenalty;

    const accel = (preset === 'competitive' ? 20 : 14.5) * (isWet ? 0.88 : 1.0);
    const decel = (preset === 'competitive' ? 22 : 16) * (isWet ? 0.84 : 1.0);

    const isAccel = clampedMag > 0.08;
    const rate = isAccel ? accel : decel;
    const blend = 1 - Math.exp(-rate * dt);
    p.vel.x += (desiredVx - p.vel.x) * blend;
    p.vel.z += (desiredVz - p.vel.z) * blend;

    const curSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (curSpeed < 0.05 && clampedMag < 0.05) {
      p.vel.x = 0;
      p.vel.z = 0;
    }

    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;

    // Stamina drain / recovery
    const drainScale = preset === 'authentic' ? 1.0 : 0.62;
    if (canSprint && curSpeed > 5.8) {
      p.stamina = Math.max(0, p.stamina - 4.8 * drainScale * dt);
    } else if (curSpeed < 2.2) {
      p.stamina = Math.min(100, p.stamina + 4.2 * dt);
    } else {
      p.stamina = Math.min(100, p.stamina + 1.1 * dt);
    }

    // Advance stride phase proportional to actual ground speed to eliminate foot sliding
    p.stridePhase += curSpeed * dt * 2.15;
    p.speedNorm = Math.min(1, curSpeed / 9.2);

    // Keep one-shot action animation until its timer finishes
    if (p.actionTimer > 0 && (
      p.action === 'kick' || p.action === 'pass' || p.action === 'tackle' ||
      p.action === 'jump' || p.action === 'gk_catch' || p.action === 'celebrate' ||
      p.action === 'disappointed'
    )) {
      return;
    }

    if (p.stunTimer > 0) {
      p.action = 'stunned';
    } else if (curSpeed < 0.25) {
      p.action = 'idle';
    } else if (p.hasBall) {
      p.action = 'dribble';
    } else if (curSpeed < 2.6) {
      p.action = 'walk';
    } else if (curSpeed < 6.7) {
      p.action = 'jog';
    } else {
      p.action = 'sprint';
    }
  }

  public startStandingTackle(p: PlayerState, dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    p.facing = Math.atan2(nz, nx);
    p.vel.x += nx * 2.4;
    p.vel.z += nz * 2.4;
    p.action = 'tackle';
    p.actionDuration = 0.34;
    p.actionTimer = 0.34;
    p.tackleCooldown = 0.72;
  }

  public startSlideTackle(p: PlayerState, dirX: number, dirZ: number): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    p.facing = Math.atan2(nz, nx);
    const speed = Math.max(7.8, Math.hypot(p.vel.x, p.vel.z) + 2.8);
    p.vel.x = nx * speed;
    p.vel.z = nz * speed;
    p.action = 'slide';
    p.actionDuration = 0.56;
    p.actionTimer = 0.56;
    p.tackleCooldown = 1.25;
  }

  public startJump(p: PlayerState): void {
    if (p.pos.y > 0.05) return;
    p.action = 'jump';
    p.actionDuration = 0.55;
    p.actionTimer = 0.55;
  }
}
