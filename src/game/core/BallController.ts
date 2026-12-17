import {
  BallState,
  GameplayPreset,
  MatchFormat,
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
   * Smart auto-aim teammate selector (essential for Mi TV Stick remote).
   * Evaluates passing-lane clarity, marker openness, offside avoidance, attacking
   * progression, and D-pad alignment. When a direction is held, strongly prioritizes
   * teammates in that cone and falls back cleanly to the best open teammate anywhere
   * in range rather than kicking into empty space.
   */
  public findBestPassTarget(
    passer: PlayerState,
    players: PlayerState[],
    aimX: number,
    aimZ: number,
    maxRange = 48,
    minRange = 2.6,
    pitch?: PitchDimensions,
    format?: MatchFormat,
  ): PlayerState | null {
    const attackDir = passer.team === 'home' ? 1 : -1;
    const aimLen = Math.hypot(aimX, aimZ);
    const userAiming = aimLen > 0.2;
    const dxAim = userAiming ? aimX / aimLen : Math.cos(passer.facing);
    const dzAim = userAiming ? aimZ / aimLen : Math.sin(passer.facing);

    // Compute offside line from the 2nd-last opposing player (only when 11v11 and >=2 opponents present)
    let offsideLine = Infinity;
    if (format !== '5v5') {
      let max1 = -Infinity;
      let max2 = -Infinity;
      for (let i = 0; i < players.length; i++) {
        const o = players[i];
        if (o.team === passer.team || o.sentOff) continue;
        const along = o.pos.x * attackDir;
        if (along > max1) {
          max2 = max1;
          max1 = along;
        } else if (along > max2) {
          max2 = along;
        }
      }
      if (max2 > -Infinity) {
        offsideLine = Math.max(0, passer.pos.x * attackDir, max2);
      }
    }

    let bestPrimary: PlayerState | null = null;
    let bestPrimaryScore = -Infinity;
    let bestFallback: PlayerState | null = null;
    let bestFallbackScore = -Infinity;

    for (let i = 0; i < players.length; i++) {
      const t = players[i];
      if (t.team !== passer.team || t.id === passer.id || t.sentOff) continue;
      const vx = t.pos.x - passer.pos.x;
      const vz = t.pos.z - passer.pos.z;
      const dist = Math.hypot(vx, vz);
      if (dist < minRange || dist > maxRange) continue;

      const invDist = 1 / dist;
      const dot = (vx * invDist) * dxAim + (vz * invDist) * dzAim;

      // Evaluate opponent marking & passing-lane interception risk
      let minOppDist = Infinity;
      let lanePenalty = 0;
      const invDistSq = invDist * invDist;
      for (let j = 0; j < players.length; j++) {
        const opp = players[j];
        if (opp.team === passer.team || opp.sentOff) continue;
        const od = Math.hypot(opp.pos.x - t.pos.x, opp.pos.z - t.pos.z);
        if (od < minOppDist) minOppDist = od;

        const proj = ((opp.pos.x - passer.pos.x) * vx + (opp.pos.z - passer.pos.z) * vz) * invDistSq;
        if (proj > 0.08 && proj < 0.94) {
          const cx = passer.pos.x + vx * proj;
          const cz = passer.pos.z + vz * proj;
          const perp = Math.hypot(opp.pos.x - cx, opp.pos.z - cz);
          if (perp < 2.2) {
            lanePenalty += (2.2 - perp) * 1.15;
            if (perp < 0.95) lanePenalty += 1.4;
          }
        }
      }

      const openScore =
        minOppDist === Infinity
          ? 0.45
          : minOppDist < 1.8
            ? -1.6
            : minOppDist < 4.5
              ? -(4.5 - minOppDist) * 0.42
              : Math.min(0.85, (minOppDist - 4.5) * 0.14);

      const forwardDelta = (t.pos.x - passer.pos.x) * attackDir;
      const forwardScore = Math.max(-0.55, Math.min(1.35, forwardDelta / 22));
      const attackBonus = pitch
        ? Math.max(0, 1 - Math.hypot(attackDir * pitch.halfLength - t.pos.x, t.pos.z) / pitch.length) * 0.55
        : (t.pos.x * attackDir > 0 ? 0.22 : 0);
      const distScore = (1 - Math.abs(dist - 15) / maxRange) * 0.55;
      const offsidePenalty = t.pos.x * attackDir > offsideLine + 0.15 ? -4.5 : 0;
      const gkPenalty = t.role === 'GK' ? -2.4 : 0;

      const posScore = forwardScore + attackBonus + distScore + openScore - lanePenalty + offsidePenalty + gkPenalty;

      if (userAiming) {
        if (dot >= 0.15) {
          const score = dot * 2.1 + posScore;
          if (score > bestPrimaryScore) {
            bestPrimaryScore = score;
            bestPrimary = t;
          }
        }
        const fbScore = dot * 0.65 + posScore;
        if (fbScore > bestFallbackScore) {
          bestFallbackScore = fbScore;
          bestFallback = t;
        }
      } else {
        const score = posScore + dot * 0.35;
        if (score > bestPrimaryScore) {
          bestPrimaryScore = score;
          bestPrimary = t;
        }
      }
    }

    return bestPrimary ?? bestFallback;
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
    pitch?: PitchDimensions,
    format?: MatchFormat,
  ): KickResult {
    const target = explicitTarget !== undefined
      ? explicitTarget
      : smartAssist
        ? this.findBestPassTarget(passer, players, aimX, aimZ, 48, 2.6, pitch, format)
        : null;

    let dirX = Math.cos(passer.facing);
    let dirZ = Math.sin(passer.facing);
    let dist = 16;

    if (target) {
      // Lead the receiver slightly based on their velocity, clamped strictly inside the pitch
      const rawDist = Math.hypot(target.pos.x - passer.pos.x, target.pos.z - passer.pos.z);
      const flightTime = Math.min(0.95, rawDist / 18);
      let leadX = target.pos.x + target.vel.x * flightTime * 0.42;
      let leadZ = target.pos.z + target.vel.z * flightTime * 0.42;
      if (pitch) {
        leadX = Math.max(-pitch.halfLength + 1.0, Math.min(pitch.halfLength - 1.0, leadX));
        leadZ = Math.max(-pitch.halfWidth + 1.0, Math.min(pitch.halfWidth - 1.0, leadZ));
      }
      const lx = leadX - ball.pos.x;
      const lz = leadZ - ball.pos.z;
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
    const speed = Math.min(25.5, Math.max(10.5, (10.4 + dist * 0.48) * paceMult * passSkill));

    this.applyKick(ball, passer, dirX, dirZ, speed, 0.32, 0, simTime, 'pass');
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
    pitch?: PitchDimensions,
    format?: MatchFormat,
  ): KickResult {
    const target = this.findBestPassTarget(passer, players, aimX, aimZ, 50, 4, pitch, format);
    const attackDir = passer.team === 'home' ? 1 : -1;
    let dirX = Math.hypot(aimX, aimZ) > 0.15 ? aimX : attackDir;
    let dirZ = Math.hypot(aimX, aimZ) > 0.15 ? aimZ : 0;
    const dLen = Math.hypot(dirX, dirZ) || 1;
    dirX /= dLen;
    dirZ /= dLen;
    let dist = 24;

    if (target) {
      let leadX = target.pos.x + (target.vel.x * 0.9 + attackDir * 4.2);
      let leadZ = target.pos.z + target.vel.z * 0.6;
      if (pitch) {
        leadX = Math.max(-pitch.halfLength + 1.5, Math.min(pitch.halfLength - 1.5, leadX));
        leadZ = Math.max(-pitch.halfWidth + 1.2, Math.min(pitch.halfWidth - 1.2, leadZ));
      }
      const lx = leadX - ball.pos.x;
      const lz = leadZ - ball.pos.z;
      dist = Math.max(4, Math.hypot(lx, lz));
      dirX = lx / dist;
      dirZ = lz / dist;
    }

    const paceMult = preset === 'competitive' ? 1.1 : 1.0;
    const speed = Math.min(27, Math.max(13, (12 + dist * 0.45) * paceMult));
    this.applyKick(ball, passer, dirX, dirZ, speed, 0.48, 0, simTime, 'pass');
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
    format?: MatchFormat,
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
      const target = this.findBestPassTarget(passer, players, aimX, aimZ, 58, 7, pitch, format);
      if (target) {
        const lx = Math.max(-pitch.halfLength + 1.2, Math.min(pitch.halfLength - 1.2, target.pos.x + target.vel.x * 0.65)) - ball.pos.x;
        const lz = Math.max(-pitch.halfWidth + 1.2, Math.min(pitch.halfWidth - 1.2, target.pos.z + target.vel.z * 0.65)) - ball.pos.z;
        dist = Math.max(7, Math.hypot(lx, lz));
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
    players?: PlayerState[],
  ): KickResult {
    const clampedPower = Math.max(0.18, Math.min(1, power));
    const attackDir = shooter.team === 'home' ? 1 : -1;
    const goalX = attackDir * pitch.halfLength;
    const shootSkill = shooter.profile.shooting / 100;
    const safeHalf = Math.max(0.8, pitch.goalHalfWidth - ball.radius - pitch.postRadius - 0.42);
    const aimLen = Math.hypot(aimX, aimZ);

    let targetZ = 0;
    if (smartAssist || aimLen < 0.2) {
      // Auto-aim cleanly into the goal: respect strong D-pad up/down corner preference,
      // otherwise pick the more open corner away from the opposing goalkeeper (or far post).
      if (Math.abs(aimZ) > 0.32) {
        targetZ = Math.sign(aimZ) * safeHalf * Math.min(0.92, 0.45 + Math.abs(aimZ) * 0.48);
      } else {
        const oppGK = players?.find((p) => p.team !== shooter.team && p.role === 'GK' && !p.sentOff);
        if (oppGK && Math.abs(oppGK.pos.z) > 0.35) {
          targetZ = (oppGK.pos.z > 0 ? -1 : 1) * safeHalf * 0.78;
        } else {
          targetZ = (shooter.pos.z >= 0 ? -1 : 1) * safeHalf * 0.62;
        }
      }

      // Subtle skill-based placement variation clamped strictly inside the goal posts
      const fatiguePenalty = shooter.stamina < 30 ? (30 - shooter.stamina) * 0.012 : 0;
      const maxSpread = ((1.02 - shootSkill) * 0.45 + fatiguePenalty) * (preset === 'authentic' ? 1.0 : 0.65);
      const deterministicJitter = Math.sin(simTime * 37.3 + shooter.pos.x * 5.1) * maxSpread;
      targetZ = Math.max(-safeHalf, Math.min(safeHalf, targetZ + deterministicJitter));
    } else {
      // Manual/semi-assisted ray toward goal line
      const dxRay = aimX / aimLen;
      const dzRay = aimZ / aimLen;
      if (dxRay * attackDir > 0.15) {
        const t = (goalX - ball.pos.x) / dxRay;
        targetZ = ball.pos.z + dzRay * t;
      } else {
        targetZ = Math.sign(dzRay) * pitch.goalHalfWidth * 1.1;
      }
      const errorScale = preset === 'authentic' ? 1.1 : 0.65;
      const overPowerPenalty = clampedPower > 0.88 ? (clampedPower - 0.88) * 14 : 0;
      const fatiguePenalty = shooter.stamina < 30 ? (30 - shooter.stamina) * 0.025 : 0;
      const maxSpread = ((1.05 - shootSkill) * 1.9 + overPowerPenalty + fatiguePenalty) * errorScale;
      targetZ += Math.sin(simTime * 37.3 + shooter.pos.x * 5.1) * maxSpread;
    }

    const powerMult = (preset === 'competitive' ? 1.07 : 1.0) * (0.9 + shootSkill * 0.18);
    const speed = Math.min(C.MAX_BALL_SPEED - 1.5, (20.5 + clampedPower * 14.5) * powerMult);

    // Subtle inward Magnus curl on angled shots (kept modest on smartAssist so curve doesn't bend wide)
    const curve = smartAssist
      ? -Math.sign(shooter.pos.z || 1) * attackDir * (4.5 + clampedPower * 4.5)
      : -Math.sign(shooter.pos.z || 1) * attackDir * (10 + clampedPower * 14);

    // Estimate flight time under PhysicsSystem's quadratic air drag from exact launch position
    const approxDx = goalX - shooter.pos.x;
    const approxDz = targetZ - shooter.pos.z;
    const approxDist = Math.max(1.5, Math.hypot(approxDx, approxDz));
    const launchOffset = C.PLAYER_RADIUS + ball.radius + 0.12;
    const flightDist = Math.max(0.8, approxDist - launchOffset);
    const area = Math.PI * ball.radius * ball.radius;
    const kDrag = (0.5 * C.AIR_DENSITY * C.DRAG_COEFF * area) / C.BALL_MASS;
    const tFlight = kDrag > 1e-6
      ? Math.max(0.08, Math.min(2.2, (Math.exp(Math.min(1.6, kDrag * flightDist)) - 1) / (kDrag * speed)))
      : Math.max(0.08, flightDist / speed);

    // Compensate horizontal aim slightly for Magnus curl so smart-assisted shots stay strictly on target
    let aimTargetZ = targetZ;
    const magnusK = (C.MAGNUS_COEFF / C.BALL_MASS) * 18;
    const avgSpinFactor = Math.exp(-0.22 * tFlight);
    const avgSpeed = flightDist / tFlight;
    if (smartAssist) {
      const avgVx = (approxDx / approxDist) * avgSpeed;
      const curlAccelZ = -magnusK * (curve * avgSpinFactor) * avgVx;
      const driftZ = 0.5 * curlAccelZ * tFlight * tFlight;
      aimTargetZ = targetZ - driftZ;
    }

    const startX = shooter.pos.x + (approxDx / approxDist) * launchOffset;
    const startZ = shooter.pos.z + (approxDz / approxDist) * launchOffset;
    const dx = goalX - startX;
    const dz = aimTargetZ - startZ;
    const dist = Math.max(1.2, Math.hypot(dx, dz));
    const dirX = dx / dist;
    const dirZ = dz / dist;

    let vy: number;
    if (smartAssist) {
      // Physically solve vy so low power stays driven and full power rises cleanly beneath the crossbar
      const maxSafeY = Math.max(0.85, pitch.goalHeight - ball.radius - pitch.postRadius - 0.58);
      const targetY = Math.max(0.36, Math.min(maxSafeY, 0.36 + clampedPower * (maxSafeY - 0.36)));
      const startY = Math.max(C.BALL_RADIUS, ball.pos.y);
      const dragComp = 1 + 0.12 * kDrag * speed * tFlight;
      let rawVy = ((targetY - startY) / tFlight + 0.5 * C.GRAVITY * tFlight) * dragComp;
      // Subtract slight vertical lift caused by applyKick's backspin when rawVy > 2.5
      if (rawVy > 2.5) {
        const liftAccel = magnusK * 0.45 * (7 * avgSpinFactor) * avgSpeed;
        rawVy = Math.max(2.55, rawVy - 0.5 * liftAccel * tFlight);
      }
      vy = Math.max(0.45, Math.min(11.8, rawVy));
    } else {
      const distLift = Math.min(2.6, dist * 0.065);
      const powerLift = 1.6 + clampedPower * 5.4 + (clampedPower > 0.9 ? (clampedPower - 0.9) * 16 : 0);
      vy = Math.min(11.8, distLift + powerLift * 0.72);
    }

    this.applyKick(ball, shooter, dirX, dirZ, speed, vy, curve, simTime, 'kick');
    return { type: 'shot', power: clampedPower, targetPlayerId: null };
  }

  /**
   * Contextual long-press resolver for the single Center/OK button on the Mi TV Stick remote.
   * - Inside or near attacking third: charged shot auto-aimed toward goal.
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
    format?: MatchFormat,
  ): KickResult {
    const attackDir = player.team === 'home' ? 1 : -1;
    const goalX = attackDir * pitch.halfLength;
    const distToGoal = Math.hypot(goalX - player.pos.x, player.pos.z);
    const maxShotDist = pitch.length * 0.40; // ~42m on 11v11, ~23m on 5v5
    const inAttackingHalf = player.pos.x * attackDir > -2;
    const isVeryWide = Math.abs(player.pos.z) > pitch.halfWidth * 0.66 && Math.abs(goalX - player.pos.x) < pitch.penaltyLength;

    if (player.role === 'GK') {
      return this.loftedPassOrCross(ball, player, players, pitch, attackDir, aimZ * 0.5, Math.max(0.55, power), simTime, format);
    }
    if (isVeryWide && distToGoal > pitch.goalHalfWidth * 2.5) {
      return this.loftedPassOrCross(ball, player, players, pitch, aimX, aimZ, power, simTime, format);
    }
    if (inAttackingHalf && distToGoal <= maxShotDist) {
      return this.shoot(ball, player, pitch, aimX, aimZ, power, preset, simTime, smartAssist, players);
    }
    return this.loftedPassOrCross(ball, player, players, pitch, aimX, aimZ, power, simTime, format);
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
