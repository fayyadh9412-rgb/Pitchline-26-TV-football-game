import {
  BallState,
  GameplayPreset,
  PHYSICS_CONSTANTS,
  PitchDimensions,
  PlayerState,
} from '../types.ts';

const C = PHYSICS_CONSTANTS;

export interface KickResult {
  type: 'pass' | 'loft' | 'through' | 'cross' | 'shot' | 'chip' | 'clear';
  power: number;
  targetPlayerId: string | null;
}

export class BallController {
  public attachToPlayer(ball: BallState, player: PlayerState, players?: PlayerState[]): void {
    if (players && ball.ownerId && ball.ownerId !== player.id) {
      for (let i = 0; i < players.length; i++) {
        if (players[i].id === ball.ownerId) {
          players[i].hasBall = false;
          break;
        }
      }
    }
    ball.ownerId = player.id;
    ball.lastTouchTeam = player.team;
    ball.lastTouchPlayerId = player.id;
    ball.pickupCooldown = 0;
    ball.inGoal = null;
    player.hasBall = true;
    this.updateDribblePosition(ball, player, 0.016);
  }

  public releaseFromPlayer(ball: BallState, player: PlayerState, cooldown = 0.18): void {
    if (ball.ownerId === player.id) {
      ball.ownerId = null;
    }
    player.hasBall = false;
    ball.lastTouchTeam = player.team;
    ball.lastTouchPlayerId = player.id;
    ball.pickupCooldown = cooldown;
  }

  /**
   * Keeps the ball physically in front of the dribbling player's stride foot
   * with subtle touch rhythm (not glued magnetically to the pelvis).
   */
  public updateDribblePosition(ball: BallState, player: PlayerState, dt: number): void {
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const fx = Math.cos(player.facing);
    const fz = Math.sin(player.facing);
    const rx = -fz;
    const rz = fx;

    // Goalkeeper holds ball in hands briefly after a catch
    if (player.role === 'GK' && player.gkHoldTimer > 0) {
      ball.pos.x = player.pos.x + fx * 0.42;
      ball.pos.y = 1.15;
      ball.pos.z = player.pos.z + fz * 0.42;
      ball.vel.x = player.vel.x;
      ball.vel.y = 0;
      ball.vel.z = player.vel.z;
      ball.spin.x = 0;
      ball.spin.y = 0;
      ball.spin.z = 0;
      return;
    }

    // Dribble lead grows slightly with sprint speed; alternates slightly with preferred foot
    const lead = 0.56 + Math.min(0.44, speed * 0.048) + Math.sin(player.stridePhase * 2) * 0.05;
    const footSign = player.profile.preferredFoot === 'right' ? 1 : -1;
    const lateral = footSign * 0.14 * (1 - Math.min(0.6, speed / 12));

    const targetX = player.pos.x + fx * lead + rx * lateral;
    const targetZ = player.pos.z + fz * lead + rz * lateral;

    const blend = 1 - Math.exp(-22 * dt);
    ball.pos.x += (targetX - ball.pos.x) * blend;
    ball.pos.z += (targetZ - ball.pos.z) * blend;
    ball.pos.y = C.BALL_RADIUS;

    ball.vel.x = player.vel.x;
    ball.vel.y = 0;
    ball.vel.z = player.vel.z;

    if (speed > 0.1) {
      ball.spin.z = -ball.vel.x / ball.radius;
      ball.spin.x = ball.vel.z / ball.radius;
      ball.spin.y = 0;
    }
  }

  /**
   * Smart teammate selection along the player's aim vector (essential for Mi TV Stick D-pad).
   */
  public findBestPassTarget(
    passer: PlayerState,
    players: PlayerState[],
    aimX: number,
    aimZ: number,
    maxRange = 46,
    minRange = 2.8,
  ): PlayerState | null {
    const aimLen = Math.hypot(aimX, aimZ);
    const dxAim = aimLen > 0.15 ? aimX / aimLen : Math.cos(passer.facing);
    const dzAim = aimLen > 0.15 ? aimZ / aimLen : Math.sin(passer.facing);

    let best: PlayerState | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < players.length; i++) {
      const t = players[i];
      if (t.team !== passer.team || t.id === passer.id || t.sentOff) continue;
      const vx = t.pos.x - passer.pos.x;
      const vz = t.pos.z - passer.pos.z;
      const dist = Math.hypot(vx, vz);
      if (dist < minRange || dist > maxRange) continue;
      const dot = (vx / dist) * dxAim + (vz / dist) * dzAim;
      if (dot < 0.22) continue; // outside ~77 deg cone

      // Favor alignment strongly, moderate distance, slight bonus for open teammates
      const distScore = 1 - Math.abs(dist - 16) / maxRange;
      let opponentPenalty = 0;
      for (let j = 0; j < players.length; j++) {
        const opp = players[j];
        if (opp.team === passer.team || opp.sentOff) continue;
        const od = Math.hypot(opp.pos.x - t.pos.x, opp.pos.z - t.pos.z);
        if (od < 3.2) opponentPenalty += (3.2 - od) * 0.18;
      }
      const score = dot * 2.4 + distScore * 0.55 - opponentPenalty;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  public groundPass(
    ball: BallState,
    passer: PlayerState,
    players: PlayerState[],
    aimX: number,
    aimZ: number,
    preset: GameplayPreset,
    simTime: number,
    smartAssist: boolean,
    explicitTarget?: PlayerState | null,
  ): KickResult {
    const target = explicitTarget !== undefined
      ? explicitTarget
      : smartAssist
        ? this.findBestPassTarget(passer, players, aimX, aimZ, 42)
        : null;

    let dirX = Math.cos(passer.facing);
    let dirZ = Math.sin(passer.facing);
    let dist = 16;

    if (target) {
      // Lead the receiver slightly based on their velocity
      const rawDist = Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z);
      const flightTime = Math.min(0.95, rawDist / 18);
      const lx = target.pos.x + target.vel.x * flightTime * 0.45 - ball.pos.x;
      const lz = target.pos.z + target.vel.z * flightTime * 0.45 - ball.pos.z;
      dist = Math.max(2, Math.hypot(lx, lz));
      dirX = lx / dist;
      dirZ = lz / dist;
    } else if (Math.hypot(aimX, aimZ) > 0.15) {
      const len = Math.hypot(aimX, aimZ);
      dirX = aimX / len;
      dirZ = aimZ / len;
    }

    const paceMult = preset === 'competitive' ? 1.12 : 1.0;
    const passSkill = 0.85 + (passer.profile.passing / 100) * 0.22;
    const speed = Math.min(25.5, Math.max(10.5, (10.2 + dist * 0.48) * paceMult * passSkill));

    this.applyKick(ball, passer, dirX, dirZ, speed, 0.35, 0, simTime, 'pass');
    return { type: 'pass', power: Math.min(1, speed / 26), targetPlayerId: target?.id ?? null };
  }

  public throughBall(
    ball: BallState,
    passer: PlayerState,
    players: PlayerState[],
    aimX: number,
    aimZ: number,
    preset: GameplayPreset,
    simTime: number,
  ): KickResult {
    const target = this.findBestPassTarget(passer, players, aimX, aimZ, 48, 4);
    const attackDir = passer.team === 'home' ? 1 : -1;
    let dirX = Math.hypot(aimX, aimZ) > 0.15 ? aimX : attackDir;
    let dirZ = Math.hypot(aimX, aimZ) > 0.15 ? aimZ : 0;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dLen;
    dirZ /= dLen;
    let dist = 24;

    if (target) {
      const lx = target.pos.x + (target.vel.x * 0.95 + attackDir * 4.5) - ball.pos.x;
      const lz = target.pos.z + target.vel.z * 0.65 - ball.pos.z;
      dist = Math.max(4, Math.hypot(lx, lz));
      dirX = lx / dist;
      dirZ = lz / dist;
    }

    const paceMult = preset === 'competitive' ? 1.1 : 1.0;
    const speed = Math.min(27, Math.max(13, (12 + dist * 0.45) * paceMult));
    this.applyKick(ball, passer, dirX, dirZ, speed, 0.5, 0, simTime, 'pass');
    return { type: 'through', power: Math.min(1, speed / 27), targetPlayerId: target?.id ?? null };
  }

  public loftedPassOrCross(
    ball: BallState,
    passer: PlayerState,
    players: PlayerState[],
    pitch: PitchDimensions,
    aimX: number,
    aimZ: number,
    power: number,
    simTime: number,
  ): KickResult {
    const attackDir = passer.team === 'home' ? 1 : -1;
    const isWideCross =
      Math.abs(passer.pos.z) > pitch.halfWidth * 0.45 &&
      passer.pos.x * attackDir > pitch.halfLength * 0.42;

    let dirX = Math.cos(passer.facing);
    let dirZ = Math.sin(passer.facing);
    let dist = 20 + power * 26;
    let targetId: string | null = null;

    if (isWideCross) {
      // Whip into the penalty box toward the striker/far post
      const boxX = attackDir * (pitch.halfLength - 9.5);
      const boxZ = passer.pos.z > 0 ? -1.8 : 1.8;
      const striker = players.find(
        (p) => p.team === passer.team && !p.sentOff && p.id !== passer.id && (p.role === 'ST' || p.role === 'LW' || p.role === 'RW'),
      );
      const tx = striker ? (striker.pos.x + boxX) * 0.5 : boxX;
      const tz = striker ? (striker.pos.z + boxZ) * 0.5 : boxZ;
      const lx = tx - ball.pos.x;
      const lz = tz - ball.pos.z;
      dist = Math.max(8, Math.hypot(lx, lz));
      dirX = lx / dist;
      dirZ = lz / dist;
      targetId = striker?.id ?? null;
    } else {
      const target = this.findBestPassTarget(passer, players, aimX, aimZ, 56, 8);
      if (target) {
        const lx = target.pos.x + target.vel.x * 0.7 - ball.pos.x;
        const lz = target.pos.z + target.vel.z * 0.7 - ball.pos.z;
        dist = Math.max(8, Math.hypot(lx, lz));
        dirX = lx / dist;
        dirZ = lz / dist;
        targetId = target.id;
      } else if (Math.hypot(aimX, aimZ) > 0.15) {
        const len = Math.hypot(aimX, aimZ);
        dirX = aimX / len;
        dirZ = aimZ / len;
      }
    }

    const horizSpeed = Math.min(26, Math.max(11, 10 + dist * 0.36 + power * 4));
    const loftVy = isWideCross ? 6.8 + power * 2.4 : 7.8 + power * 4.4;
    const curve = isWideCross ? (passer.pos.z > 0 ? 16 : -16) * attackDir : (passer.profile.preferredFoot === 'right' ? 8 : -8);
    this.applyKick(ball, passer, dirX, dirZ, horizSpeed, loftVy, curve, simTime, 'kick');
    return { type: isWideCross ? 'cross' : 'loft', power, targetPlayerId: targetId };
  }

  public shoot(
    ball: BallState,
    shooter: PlayerState,
    pitch: PitchDimensions,
    aimX: number,
    aimZ: number,
    power: number, // 0..1
    preset: GameplayPreset,
    simTime: number,
    smartAssist: boolean,
  ): KickResult {
    const clampedPower = Math.max(0.18, Math.min(1, power));
    const attackDir = shooter.team === 'home' ? 1 : -1;
    const goalX = attackDir * pitch.halfLength;

    // Assisted aim maps D-pad vertical input cleanly across the goal mouth
    let targetZ = 0;
    const aimLen = Math.hypot(aimX, aimZ);
    if (smartAssist || aimLen < 0.2) {
      const cornerSpread = pitch.goalHalfWidth * 0.84;
      if (Math.abs(aimZ) > 0.12) {
        targetZ = Math.sign(aimZ) * cornerSpread * Math.min(1, Math.abs(aimZ));
      } else {
        // Slight preference away from center
        targetZ = shooter.pos.z >= 0 ? -cornerSpread * 0.55 : cornerSpread * 0.55;
      }
    } else {
      // Manual/semi-assisted ray toward goal line
      const dx = aimX / aimLen;
      const dz = aimZ / aimLen;
      if (dx * attackDir > 0.15) {
        const t = (goalX - ball.pos.x) / dx;
        targetZ = ball.pos.z + dz * t;
      } else {
        targetZ = Math.sign(dz) * pitch.goalHalfWidth * 1.1;
      }
    }

    // Subtle human inaccuracy scaled by shooting stat & over-powering
    const shootSkill = shooter.profile.shooting / 100;
    const errorScale = preset === 'authentic' ? 1.1 : 0.65;
    const overPowerPenalty = clampedPower > 0.88 ? (clampedPower - 0.88) * 14 : 0;
    const fatiguePenalty = shooter.stamina < 30 ? (30 - shooter.stamina) * 0.025 : 0;
    const maxSpread = ((1.05 - shootSkill) * 1.9 + overPowerPenalty + fatiguePenalty) * errorScale;
    const deterministicJitter = Math.sin(simTime * 37.3 + shooter.pos.x * 5.1) * maxSpread;
    targetZ += deterministicJitter;

    const dx = goalX - ball.pos.x;
    const dz = targetZ - ball.pos.z;
    const dist = Math.max(1.5, Math.hypot(dx, dz));
    const dirX = dx / dist;
    const dirZ = dz / dist;

    const powerMult = (preset === 'competitive' ? 1.07 : 1.0) * (0.86 + shootSkill * 0.2);
    const speed = Math.min(C.MAX_BALL_SPEED - 1.5, (18.5 + clampedPower * 16.5) * powerMult);

    // Elevation scales with power and distance so low-power stays driven, high-power rises toward top corners
    const distLift = Math.min(2.6, dist * 0.065);
    const powerLift = 1.6 + clampedPower * 5.4 + (clampedPower > 0.9 ? (clampedPower - 0.9) * 16 : 0);
    const vy = Math.min(11.8, distLift + powerLift * 0.72);

    // Magnus curl: finesse inward from angled shots
    const curve = -Math.sign(shooter.pos.z || 1) * attackDir * (10 + clampedPower * 14);

    this.applyKick(ball, shooter, dirX, dirZ, speed, vy, curve, simTime, 'kick');
    return { type: 'shot', power: clampedPower, targetPlayerId: null };
  }

  /**
   * Contextual long-press resolver for the single Center/OK button on the Mi TV Stick remote.
   * - Inside or near attacking third: charged shot toward goal.
   * - Wide in attacking half: whipped cross into the box.
   * - Own half / deep midfield: lofted long pass or clearance.
   */
  public contextualLongPress(
    ball: BallState,
    player: PlayerState,
    players: PlayerState[],
    pitch: PitchDimensions,
    aimX: number,
    aimZ: number,
    power: number,
    preset: GameplayPreset,
    simTime: number,
    smartAssist: boolean,
  ): KickResult {
    const attackDir = player.team === 'home' ? 1 : -1;
    const goalX = attackDir * pitch.halfLength;
    const distToGoal = Math.hypot(goalX - player.pos.x, player.pos.z);
    const maxShotDist = pitch.length * 0.36; // ~37m on 11v11, ~21m on 5v5
    const inAttackingHalf = player.pos.x * attackDir > -2;
    const isVeryWide = Math.abs(player.pos.z) > pitch.halfWidth * 0.62 && Math.abs(goalX - player.pos.x) < pitch.penaltyLength * 1.15;

    if (player.role === 'GK') {
      return this.loftedPassOrCross(ball, player, players, pitch, attackDir, aimZ * 0.5, Math.max(0.55, power), simTime);
    }
    if (isVeryWide && distToGoal > pitch.goalHalfWidth * 2.5) {
      return this.loftedPassOrCross(ball, player, players, pitch, aimX, aimZ, power, simTime);
    }
    if (inAttackingHalf && distToGoal <= maxShotDist) {
      return this.shoot(ball, player, pitch, aimX, aimZ, power, preset, simTime, smartAssist);
    }
    return this.loftedPassOrCross(ball, player, players, pitch, aimX, aimZ, power, simTime);
  }

  public applyKick(
    ball: BallState,
    player: PlayerState,
    dirX: number,
    dirZ: number,
    horizSpeed: number,
    vy: number,
    sideSpinY: number,
    simTime: number,
    anim: 'kick' | 'pass',
  ): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;

    this.releaseFromPlayer(ball, player, 0.22);
    player.gkHoldTimer = 0;

    // Position ball slightly ahead of kicking foot so it exits smoothly without self-collision
    ball.pos.x = player.pos.x + nx * (C.PLAYER_RADIUS + ball.radius + 0.12);
    ball.pos.z = player.pos.z + nz * (C.PLAYER_RADIUS + ball.radius + 0.12);
    if (ball.pos.y < C.BALL_RADIUS) ball.pos.y = C.BALL_RADIUS;

    ball.vel.x = nx * horizSpeed;
    ball.vel.y = vy;
    ball.vel.z = nz * horizSpeed;

    // Backspin on lofted shots, rolling spin on passes, sideSpinY for Magnus curve
    ball.spin.y = Math.max(-C.MAX_BALL_SPIN, Math.min(C.MAX_BALL_SPIN, sideSpinY));
    const backspin = vy > 2.5 ? 14 : -horizSpeed / ball.radius;
    ball.spin.x = -nz * backspin * 0.5;
    ball.spin.z = nx * backspin * 0.5;
    ball.lastKickTime = simTime;

    player.facing = Math.atan2(nz, nx);
    player.action = anim;
    player.actionDuration = anim === 'kick' ? 0.36 : 0.26;
    player.actionTimer = player.actionDuration;
    player.actionFoot = player.profile.preferredFoot;
    player.kickCooldown = 0.28;
  }
}
