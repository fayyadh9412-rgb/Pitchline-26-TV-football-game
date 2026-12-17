import {
  BallState,
  FORMATIONS,
  MatchFormat,
  MatchPhase,
  OffsideSnapshot,
  PHYSICS_CONSTANTS,
  PitchDimensions,
  PlayerState,
  TeamSide,
  TeamTactics,
  Vec2,
} from '../types.ts';

export interface OutOfBoundsDecision {
  phase: 'throw_in' | 'goal_kick' | 'corner_kick';
  restartTeam: TeamSide;
  spot: Vec2;
}

export interface FoulDecision {
  isFoul: boolean;
  isPenalty: boolean;
  card: 'none' | 'yellow' | 'red';
  severity: 'minor' | 'reckless' | 'serious';
}

export class MatchRulesManager {
  public readonly offside: OffsideSnapshot = {
    active: false,
    kickingTeam: 'home',
    offsideLineX: 0,
    flaggedPlayerIds: new Set<string>(),
  };

  public opposite(team: TeamSide): TeamSide {
    return team === 'home' ? 'away' : 'home';
  }

  public isInsidePenaltyBox(x: number, z: number, defendingSide: TeamSide, pitch: PitchDimensions): boolean {
    const halfW = pitch.penaltyWidth * 0.5;
    if (Math.abs(z) > halfW) return false;
    if (defendingSide === 'home') {
      return x <= -pitch.halfLength + pitch.penaltyLength && x >= -pitch.halfLength;
    }
    return x >= pitch.halfLength - pitch.penaltyLength && x <= pitch.halfLength;
  }

  /**
   * Captures which attacking teammates are in an offside position at the exact instant a teammate plays the ball.
   * Disabled in 5v5 Rush mode (authentic Rush rules) and on goal kicks / corners / throw-ins.
   */
  public captureOffsideSnapshot(
    passer: PlayerState,
    ball: BallState,
    players: PlayerState[],
    format: MatchFormat,
    exemptRestart = false,
  ): void {
    this.offside.flaggedPlayerIds.clear();
    if (format === '5v5' || exemptRestart) {
      this.offside.active = false;
      return;
    }

    const attackDir = passer.team === 'home' ? 1 : -1;
    let oppMax1 = -Infinity;
    let oppMax2 = -Infinity;
    for (let i = 0; i < players.length; i++) {
      const o = players[i];
      if (o.team === passer.team || o.sentOff) continue;
      const v = o.pos.x * attackDir;
      if (v > oppMax1) {
        oppMax2 = oppMax1;
        oppMax1 = v;
      } else if (v > oppMax2) {
        oppMax2 = v;
      }
    }
    const secondLast = Number.isFinite(oppMax2) ? oppMax2 : 0;
    const ballAlong = ball.pos.x * attackDir;
    // Offside line is the furthest forward of: halfway line (0), ball, and 2nd-last opponent
    const lineAlong = Math.max(0, ballAlong, secondLast);

    this.offside.kickingTeam = passer.team;
    this.offside.offsideLineX = lineAlong * attackDir;

    for (let i = 0; i < players.length; i++) {
      const mate = players[i];
      if (mate.team !== passer.team || mate.id === passer.id || mate.sentOff) continue;
      const mateAlong = mate.pos.x * attackDir;
      // 0.25m tolerance avoids frustrating hairline calls
      if (mateAlong > lineAlong + 0.25 && mateAlong > 0.2) {
        this.offside.flaggedPlayerIds.add(mate.id);
      }
    }
    this.offside.active = this.offside.flaggedPlayerIds.size > 0;
  }

  public checkOffsideOnTouch(receiver: PlayerState): boolean {
    if (!this.offside.active) return false;
    if (receiver.team !== this.offside.kickingTeam) {
      // Deliberate play by defender resets offside phase
      this.clearOffside();
      return false;
    }
    const flagged = this.offside.flaggedPlayerIds.has(receiver.id);
    this.clearOffside();
    return flagged;
  }

  public clearOffside(): void {
    this.offside.active = false;
    this.offside.flaggedPlayerIds.clear();
  }

  /**
   * Checks if the whole ball has crossed a touchline or goal line outside the goal mouth.
   */
  public evaluateOutOfBounds(ball: BallState, pitch: PitchDimensions): OutOfBoundsDecision | null {
    if (ball.inGoal !== null) return null;
    const r = ball.radius;
    const lastTeam: TeamSide = ball.lastTouchTeam ?? 'home';
    const restartTeam = this.opposite(lastTeam);

    // Sidelines -> Throw-in
    if (ball.pos.z - r > pitch.halfWidth) {
      return {
        phase: 'throw_in',
        restartTeam,
        spot: {
          x: Math.max(-pitch.halfLength + 1.5, Math.min(pitch.halfLength - 1.5, ball.pos.x)),
          z: pitch.halfWidth - 0.15,
        },
      };
    }
    if (ball.pos.z + r < -pitch.halfWidth) {
      return {
        phase: 'throw_in',
        restartTeam,
        spot: {
          x: Math.max(-pitch.halfLength + 1.5, Math.min(pitch.halfLength - 1.5, ball.pos.x)),
          z: -pitch.halfWidth + 0.15,
        },
      };
    }

    // Goal lines -> Goal kick or Corner kick (if not inside goal mouth)
    const inGoalMouth = Math.abs(ball.pos.z) <= pitch.goalHalfWidth && ball.pos.y <= pitch.goalHeight;
    if (ball.pos.x + r < -pitch.halfLength && !inGoalMouth) {
      // Crossed home's goal line
      if (lastTeam === 'away') {
        return {
          phase: 'goal_kick',
          restartTeam: 'home',
          spot: { x: -pitch.halfLength + pitch.sixYardLength, z: ball.pos.z >= 0 ? 3.2 : -3.2 },
        };
      }
      return {
        phase: 'corner_kick',
        restartTeam: 'away',
        spot: { x: -pitch.halfLength + 0.35, z: ball.pos.z >= 0 ? pitch.halfWidth - 0.35 : -pitch.halfWidth + 0.35 },
      };
    }
    if (ball.pos.x - r > pitch.halfLength && !inGoalMouth) {
      // Crossed away's goal line
      if (lastTeam === 'home') {
        return {
          phase: 'goal_kick',
          restartTeam: 'away',
          spot: { x: pitch.halfLength - pitch.sixYardLength, z: ball.pos.z >= 0 ? 3.2 : -3.2 },
        };
      }
      return {
        phase: 'corner_kick',
        restartTeam: 'home',
        spot: { x: pitch.halfLength - 0.35, z: ball.pos.z >= 0 ? pitch.halfWidth - 0.35 : -pitch.halfWidth + 0.35 },
      };
    }

    return null;
  }

  /**
   * Evaluates a tackle impact when the tackler hits the opponent rather than cleanly winning the ball.
   */
  public evaluateTackleFoul(
    tackler: PlayerState,
    victim: PlayerState,
    isSlide: boolean,
    wonBallCleanly: boolean,
    pitch: PitchDimensions,
    players: PlayerState[],
  ): FoulDecision {
    if (wonBallCleanly) {
      return { isFoul: false, isPenalty: false, card: 'none', severity: 'minor' };
    }

    const fromBehindDot =
      Math.cos(tackler.facing) * Math.cos(victim.facing) +
      Math.sin(tackler.facing) * Math.sin(victim.facing);
    const isFromBehind = fromBehindDot > 0.55;
    const speed = Math.hypot(tackler.vel.x, tackler.vel.z);

    // Check DOGSO (last defender denial of obvious goal-scoring opportunity)
    const attackDir = victim.team === 'home' ? 1 : -1;
    let defendersAhead = 0;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.team === tackler.team && p.id !== tackler.id && !p.sentOff && p.role !== 'GK') {
        if (p.pos.x * attackDir > victim.pos.x * attackDir) defendersAhead++;
      }
    }
    const isLastMan = defendersAhead === 0 && victim.pos.x * attackDir > 4;

    const isPenalty = this.isInsidePenaltyBox(victim.pos.x, victim.pos.z, tackler.team, pitch);

    if (isSlide && isFromBehind && speed > 6.8) {
      return { isFoul: true, isPenalty, card: isLastMan ? 'red' : 'yellow', severity: isLastMan ? 'serious' : 'reckless' };
    }
    if (isSlide && isLastMan) {
      return { isFoul: true, isPenalty, card: 'red', severity: 'serious' };
    }
    if (isSlide) {
      return { isFoul: true, isPenalty, card: 'yellow', severity: 'reckless' };
    }
    if (isFromBehind && speed > 5.5) {
      return { isFoul: true, isPenalty, card: tackler.yellowCards > 0 ? 'yellow' : 'none', severity: 'minor' };
    }
    return { isFoul: true, isPenalty, card: 'none', severity: 'minor' };
  }

  public positionForKickoff(
    players: PlayerState[],
    ball: BallState,
    pitch: PitchDimensions,
    kickoffTeam: TeamSide,
    homeTactics: TeamTactics,
    awayTactics: TeamTactics,
    format: MatchFormat,
  ): PlayerState | null {
    ball.pos.x = 0;
    ball.pos.y = PHYSICS_CONSTANTS.BALL_RADIUS;
    ball.pos.z = 0;
    ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
    ball.spin.x = 0; ball.spin.y = 0; ball.spin.z = 0;
    ball.ownerId = null;
    ball.inGoal = null;
    ball.motionState = 'stationary';

    let taker: PlayerState | null = null;
    let secondTaker: PlayerState | null = null;

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.sentOff) continue;
      p.hasBall = false;
      p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
      p.pos.y = 0;
      p.action = 'idle';
      p.actionTimer = 0;
      p.stunTimer = 0;
      p.gkHoldTimer = 0;

      const tactics = p.team === 'home' ? homeTactics : awayTactics;
      const slots = FORMATIONS[format === '5v5' ? '1-2-1-1' : tactics.formation] ?? FORMATIONS['4-3-3'];
      const slot = slots[Math.min(p.slotIndex, slots.length - 1)];
      const dir = p.team === 'home' ? 1 : -1;

      // Compress into own half for kickoff
      const nx = Math.min(0.45, slot.nx * 0.62);
      p.pos.x = dir * (nx * pitch.length - pitch.halfLength);
      p.pos.z = slot.nz * pitch.width * 0.85;
      p.facing = p.team === 'home' ? 0 : Math.PI;

      // Keep defending team outside center circle
      const distCenter = Math.hypot(p.pos.x, p.pos.z);
      if (p.team !== kickoffTeam && distCenter < pitch.centerCircleRadius + 0.8) {
        p.pos.x = -dir * (pitch.centerCircleRadius + 1.2);
      }

      if (p.team === kickoffTeam && p.role !== 'GK') {
        if (!taker || p.role === 'ST') {
          if (taker && !secondTaker) secondTaker = taker;
          taker = p;
        } else if (!secondTaker) {
          secondTaker = p;
        }
      }
      p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y; p.prevPos.z = p.pos.z;
    }

    if (taker) {
      const dir = kickoffTeam === 'home' ? 1 : -1;
      taker.pos.x = -dir * 0.72;
      taker.pos.z = 0;
      taker.facing = dir === 1 ? 0 : Math.PI;
      taker.prevPos.x = taker.pos.x;
      taker.prevPos.z = taker.pos.z;
    }
    if (secondTaker) {
      const dir = kickoffTeam === 'home' ? 1 : -1;
      secondTaker.pos.x = -dir * 2.4;
      secondTaker.pos.z = 2.6;
      secondTaker.facing = dir === 1 ? 0 : Math.PI;
      secondTaker.prevPos.x = secondTaker.pos.x;
      secondTaker.prevPos.z = secondTaker.pos.z;
    }

    return taker;
  }

  public positionForSetPiece(
    phase: MatchPhase,
    restartTeam: TeamSide,
    spot: Vec2,
    players: PlayerState[],
    ball: BallState,
    pitch: PitchDimensions,
  ): PlayerState | null {
    ball.pos.x = spot.x;
    ball.pos.y = PHYSICS_CONSTANTS.BALL_RADIUS;
    ball.pos.z = spot.z;
    ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
    ball.spin.x = 0; ball.spin.y = 0; ball.spin.z = 0;
    ball.ownerId = null;
    ball.inGoal = null;
    ball.motionState = 'stationary';

    const attackDir = restartTeam === 'home' ? 1 : -1;
    let taker: PlayerState | null = null;
    let bestTakerDist = Infinity;

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.sentOff) continue;
      p.hasBall = false;
      p.vel.x = 0; p.vel.y = 0; p.vel.z = 0;
      p.pos.y = 0;
      p.action = 'idle';
      p.actionTimer = 0;
      p.stunTimer = 0;

      if (p.team === restartTeam) {
        if (phase === 'goal_kick' && p.role === 'GK') {
          taker = p;
        } else if (phase === 'penalty' || phase === 'penalties_shootout') {
          if (p.role !== 'GK' && (!taker || p.profile.shooting > taker.profile.shooting)) {
            taker = p;
          }
        } else if (p.role !== 'GK') {
          const d = Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z);
          if (d < bestTakerDist) {
            bestTakerDist = d;
            taker = p;
          }
        }
      }
    }

    const oppGoalX = attackDir * pitch.halfLength;
    const minDefDist = phase === 'throw_in' ? 3.5 : phase === 'corner_kick' ? 8.5 : 9.15;

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.sentOff || p === taker) continue;

      if (phase === 'penalty' || phase === 'penalties_shootout') {
        if (p.team !== restartTeam && p.role === 'GK') {
          p.pos.x = oppGoalX - attackDir * 0.4;
          p.pos.z = 0;
          p.facing = attackDir === 1 ? Math.PI : 0;
        } else if (p.role === 'GK') {
          p.pos.x = -oppGoalX + attackDir * 1.5;
          p.pos.z = 0;
        } else {
          // Wait cleanly outside the penalty arc
          const edgeX = oppGoalX - attackDir * (pitch.penaltyLength + 2.2 + (p.slotIndex % 3) * 1.4);
          p.pos.x = edgeX;
          p.pos.z = ((p.slotIndex - 5) * 2.1);
          p.facing = Math.atan2(spot.z - p.pos.z, spot.x - p.pos.x);
        }
      } else if (phase === 'corner_kick') {
        if (p.role === 'GK') {
          p.pos.x = (p.team === 'home' ? -1 : 1) * (pitch.halfLength - 1.2);
          p.pos.z = 0;
        } else if (p.team === restartTeam && (p.role === 'ST' || p.role === 'CB' || p.role === 'CM')) {
          p.pos.x = oppGoalX - attackDir * (6.5 + (p.slotIndex % 3) * 2.6);
          p.pos.z = ((p.slotIndex % 5) - 2) * 2.3;
        } else if (p.team !== restartTeam && (p.role === 'CB' || p.role === 'LB' || p.role === 'RB' || p.role === 'CDM')) {
          p.pos.x = oppGoalX - attackDir * (5.2 + (p.slotIndex % 3) * 2.2);
          p.pos.z = ((p.slotIndex % 5) - 2) * 2.4;
        }
      } else {
        // Push opponents back to legal minimum distance
        const dx = p.pos.x - spot.x;
        const dz = p.pos.z - spot.z;
        const d = Math.hypot(dx, dz);
        if (p.team !== restartTeam && d < minDefDist) {
          const nx = d > 0.1 ? dx / d : -attackDir;
          const nz = d > 0.1 ? dz / d : 0;
          p.pos.x = Math.max(-pitch.halfLength + 1, Math.min(pitch.halfLength - 1, spot.x + nx * (minDefDist + 0.4)));
          p.pos.z = Math.max(-pitch.halfWidth + 1, Math.min(pitch.halfWidth - 1, spot.z + nz * (minDefDist + 0.4)));
        }
        // Bring one friendly receiver nearby on throw-ins
        if (phase === 'throw_in' && p.team === restartTeam && p.role !== 'GK' && d > 18 && p.slotIndex % 3 === 1) {
          p.pos.x = Math.max(-pitch.halfLength + 3, Math.min(pitch.halfLength - 3, spot.x + attackDir * 6.5));
          p.pos.z = spot.z * 0.68;
        }
      }
      p.facing = Math.atan2(spot.z - p.pos.z, spot.x - p.pos.x);
      p.prevPos.x = p.pos.x; p.prevPos.z = p.pos.z;
    }

    if (taker) {
      if (phase === 'throw_in') {
        taker.pos.x = spot.x;
        taker.pos.z = spot.z + Math.sign(spot.z || 1) * 0.65;
        taker.facing = Math.atan2(-spot.z, attackDir * 0.4);
      } else if (phase === 'penalty' || phase === 'penalties_shootout') {
        taker.pos.x = spot.x - attackDir * 1.45;
        taker.pos.z = spot.z;
        taker.facing = attackDir === 1 ? 0 : Math.PI;
      } else {
        const toGoalX = oppGoalX - spot.x;
        const toGoalZ = 0 - spot.z;
        const l = Math.hypot(toGoalX, toGoalZ) || 1;
        taker.pos.x = spot.x - (toGoalX / l) * 0.95;
        taker.pos.z = spot.z - (toGoalZ / l) * 0.95;
        taker.facing = Math.atan2(toGoalZ, toGoalX);
      }
      taker.prevPos.x = taker.pos.x;
      taker.prevPos.z = taker.pos.z;
    }

    return taker;
  }
}
