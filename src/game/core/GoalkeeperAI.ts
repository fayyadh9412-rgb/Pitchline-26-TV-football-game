import {
  BallState,
  DifficultyLevel,
  PitchDimensions,
  PlayerState,
} from '../types.ts';
import { angleLerp, predictBallAtPlaneX } from './PhysicsSystem.ts';

export interface GKDecision {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  dive: 'none' | 'left' | 'right';
  distribute: boolean;
}

const REACTION_DELAY: Record<DifficultyLevel, number> = {
  amateur: 0.24,
  'semi-pro': 0.17,
  professional: 0.12,
  'world-class': 0.08,
};

export class GoalkeeperAI {
  public computeDecision(
    gk: PlayerState,
    ball: BallState,
    pitch: PitchDimensions,
    difficulty: DifficultyLevel,
    dt: number,
    simTime = Infinity,
  ): GKDecision {
    const defendDir = gk.team === 'home' ? -1 : 1; // -X for home, +X for away
    const goalX = defendDir * pitch.halfLength;

    // Holding the ball after a save: pause briefly, then distribute safely
    if (gk.hasBall) {
      gk.facing = angleLerp(gk.facing, defendDir === -1 ? 0 : Math.PI, 8 * dt);
      return {
        moveX: 0,
        moveZ: 0,
        sprint: false,
        dive: 'none',
        distribute: gk.gkHoldTimer <= 0.1,
      };
    }

    // Already diving — let PlayerController finish the animation arc
    if ((gk.action === 'gk_dive_left' || gk.action === 'gk_dive_right') && gk.actionTimer > 0) {
      return { moveX: 0, moveZ: 0, sprint: false, dive: 'none', distribute: false };
    }

    // Face the ball while positioning
    const toBallX = ball.pos.x - gk.pos.x;
    const toBallZ = ball.pos.z - gk.pos.z;
    const distToBall = Math.hypot(toBallX, toBallZ);

    // 1. Check incoming shot trajectory toward the goalkeeper's line
    const interceptX = goalX - defendDir * 1.1;
    const pred = predictBallAtPlaneX(ball, interceptX, 1.35);
    const ballSpeed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const isThreateningShot =
      ball.ownerId === null &&
      pred.willReach &&
      ballSpeed > 9.5 &&
      Math.abs(pred.z) <= pitch.goalHalfWidth + 1.1 &&
      pred.y <= pitch.goalHeight + 0.9;

    if (isThreateningShot) {
      gk.gkReactionTimer += dt;
      const delay = REACTION_DELAY[difficulty];
      if (gk.gkReactionTimer >= delay && pred.time < 0.78) {
        const dz = pred.z - gk.pos.z;
        const absDz = Math.abs(dz);
        // Dive if ball is passing just beyond standing stride reach
        if (absDz > 0.75 && absDz < 4.6) {
          // Convert world Z offset to goalkeeper's local left/right
          const fx = Math.cos(gk.facing);
          const fz = Math.sin(gk.facing);
          const rightDot = -fz * 0 + fx * dz;
          return {
            moveX: 0,
            moveZ: Math.sign(dz),
            sprint: true,
            dive: rightDot < 0 ? 'left' : 'right',
            distribute: false,
          };
        }
        // Sidestep rapidly directly onto the intercept line
        const tx = interceptX;
        const tz = Math.max(-pitch.goalHalfWidth + 0.4, Math.min(pitch.goalHalfWidth - 0.4, pred.z));
        return this.steerToward(gk, tx, tz, true);
      }
    } else {
      gk.gkReactionTimer = Math.max(0, gk.gkReactionTimer - dt * 2);
    }

    // 2. Sweep loose slow balls inside the penalty box when safe
    const ballInBox =
      (gk.team === 'home' ? ball.pos.x < -pitch.halfLength + pitch.penaltyLength * 0.72 : ball.pos.x > pitch.halfLength - pitch.penaltyLength * 0.72) &&
      Math.abs(ball.pos.z) < pitch.penaltyWidth * 0.34;
    const justKickedBySelf =
      gk.kickCooldown > 0 ||
      (ball.lastTouchPlayerId === gk.id && Number.isFinite(simTime) && simTime - ball.lastKickTime < 1.25);
    if (ball.ownerId === null && ballInBox && ballSpeed < 7.5 && distToBall < 9.5 && !justKickedBySelf) {
      return this.steerToward(gk, ball.pos.x, ball.pos.z, true);
    }

    // 3. Angle-bisector positioning: stand between the ball and center of goal
    const ballDistFromGoal = Math.abs(ball.pos.x - goalX);
    const stepOut = Math.min(
      pitch.sixYardLength * 0.92,
      Math.max(0.85, 4.8 - ballDistFromGoal * 0.045),
    );
    const targetX = goalX - defendDir * stepOut;
    const angleRatio = stepOut / Math.max(4, ballDistFromGoal);
    const clampedZ = Math.max(
      -pitch.goalHalfWidth * 0.78,
      Math.min(pitch.goalHalfWidth * 0.78, ball.pos.z * angleRatio * 1.45),
    );

    const decision = this.steerToward(gk, targetX, clampedZ, Math.abs(clampedZ - gk.pos.z) > 1.8);
    // Keep facing the ball even when nearly stationary
    if (Math.abs(decision.moveX) < 0.08 && Math.abs(decision.moveZ) < 0.08) {
      gk.facing = angleLerp(gk.facing, Math.atan2(toBallZ, toBallX), 10 * dt);
    }
    return decision;
  }

  public executeDive(gk: PlayerState, side: 'left' | 'right', difficulty: DifficultyLevel): void {
    const defendDir = gk.team === 'home' ? -1 : 1;
    gk.facing = defendDir === -1 ? 0 : Math.PI;
    const sideSign = side === 'left' ? -1 : 1;
    const diveSpeed = (difficulty === 'world-class' ? 8.2 : difficulty === 'professional' ? 7.4 : 6.4) * (0.9 + (gk.profile.ovr / 100) * 0.16);
    const sx = -Math.sin(gk.facing) * sideSign;
    const sz = Math.cos(gk.facing) * sideSign;
    gk.vel.x = sx * diveSpeed * 0.25;
    gk.vel.z = sz * diveSpeed;
    gk.action = side === 'left' ? 'gk_dive_left' : 'gk_dive_right';
    gk.actionDuration = 0.62;
    gk.actionTimer = 0.62;
    gk.gkDiveDir = sideSign;
    gk.gkReactionTimer = 0;
  }

  private steerToward(gk: PlayerState, tx: number, tz: number, sprint: boolean): GKDecision {
    const dx = tx - gk.pos.x;
    const dz = tz - gk.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.22) {
      return { moveX: 0, moveZ: 0, sprint: false, dive: 'none', distribute: false };
    }
    const mag = Math.min(1, dist / 1.1);
    return {
      moveX: (dx / dist) * mag,
      moveZ: (dz / dist) * mag,
      sprint: sprint && dist > 0.9,
      dive: 'none',
      distribute: false,
    };
  }
}
