import {
  BallState,
  DifficultyLevel,
  FORMATIONS,
  MatchFormat,
  PitchDimensions,
  PlayerInputCommand,
  PlayerState,
  TeamSide,
  TeamTactics,
} from '../types.ts';
import { createNeutralInput } from '../types.ts';

interface DifficultyTuning {
  thinkInterval: number;
  pressAggression: number;
  shootThreshold: number;
  passDelay: number;
  tackleChance: number;
}

const TUNING: Record<DifficultyLevel, DifficultyTuning> = {
  amateur: { thinkInterval: 0.28, pressAggression: 0.55, shootThreshold: 0.35, passDelay: 1.05, tackleChance: 0.3 },
  'semi-pro': { thinkInterval: 0.21, pressAggression: 0.72, shootThreshold: 0.48, passDelay: 0.78, tackleChance: 0.48 },
  professional: { thinkInterval: 0.15, pressAggression: 0.88, shootThreshold: 0.62, passDelay: 0.56, tackleChance: 0.65 },
  'world-class': { thinkInterval: 0.11, pressAggression: 1.0, shootThreshold: 0.76, passDelay: 0.4, tackleChance: 0.8 },
};

export interface AIActionSignal {
  pass: boolean;
  through: boolean;
  loft: boolean;
  shoot: boolean;
  shotPower: number;
  tackle: boolean;
  aimX: number;
  aimZ: number;
}

export class AIManager {
  private readonly outCmd: PlayerInputCommand = createNeutralInput();
  private readonly outSignal: AIActionSignal = {
    pass: false, through: false, loft: false, shoot: false,
    shotPower: 0.6, tackle: false, aimX: 1, aimZ: 0,
  };

  /**
   * Computes tactical formation home positions for a team given current ball position and mentality.
   */
  public computeFormationAnchor(
    player: PlayerState,
    ball: BallState,
    pitch: PitchDimensions,
    tactics: TeamTactics,
    format: MatchFormat,
    teamHasBall: boolean,
  ): void {
    const formId = format === '5v5' ? '1-2-1-1' : tactics.formation;
    const slots = FORMATIONS[formId] ?? FORMATIONS['4-3-3'];
    const slot = slots[Math.min(player.slotIndex, slots.length - 1)];
    const attackDir = player.team === 'home' ? 1 : -1;

    // Mentality shifts team shape forward or back
    const mentalityShift =
      tactics.mentality === 'all-out' ? 0.14 :
      tactics.mentality === 'attacking' ? 0.08 :
      tactics.mentality === 'defensive' ? -0.09 : 0;

    const pressShift =
      !teamHasBall && tactics.pressing === 'high-press' ? 0.09 :
      !teamHasBall && tactics.pressing === 'low-block' ? -0.10 : 0;

    // Normalize ball position along this team's attack axis (-1 own goal to +1 opp goal)
    const ballNx = (ball.pos.x * attackDir) / pitch.halfLength;
    const ballNz = ball.pos.z / pitch.halfWidth;

    let nx = slot.nx + mentalityShift + pressShift + (teamHasBall ? 0.07 : -0.05);
    // Compress/stretch with ball longitudinal position
    nx += ballNx * (slot.role === 'CB' || slot.role === 'LB' || slot.role === 'RB' ? 0.18 : 0.24);
    nx = Math.max(0.08, Math.min(0.92, nx));

    // Compact laterally when defending, hold width when attacking
    const widthScale = teamHasBall ? 1.06 : 0.82;
    let nz = slot.nz * widthScale + ballNz * 0.24;
    nz = Math.max(-0.46, Math.min(0.46, nz));

    player.aiHomePos.x = attackDir * (nx * pitch.length - pitch.halfLength);
    player.aiHomePos.z = nz * pitch.width;
  }

  /**
   * Selects the closest non-GK, non-sent-off chaser per team so teammates don't swarm blindly.
   */
  public findClosestChaserId(
    players: PlayerState[],
    team: TeamSide,
    ball: BallState,
    excludeId?: string,
  ): string | null {
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.team !== team || p.sentOff || p.role === 'GK' || p.id === excludeId) continue;
      const d = Math.hypot(p.pos.x - ball.pos.x, p.pos.z - ball.pos.z);
      if (d < bestDist) {
        bestDist = d;
        bestId = p.id;
      }
    }
    return bestId;
  }

  /**
   * Evaluates one AI outfield player. Uses staggered think intervals for CPU efficiency on Mi TV Stick.
   */
  public evaluatePlayer(
    p: PlayerState,
    players: PlayerState[],
    ball: BallState,
    pitch: PitchDimensions,
    tactics: TeamTactics,
    format: MatchFormat,
    difficulty: DifficultyLevel,
    simTime: number,
    possessionTeam: TeamSide | null,
    primaryChaserId: string | null,
    secondaryChaserId: string | null,
    qualityIntervalScale: number,
  ): { input: PlayerInputCommand; signal: AIActionSignal } {
    const cmd = this.outCmd;
    cmd.moveX = 0; cmd.moveZ = 0; cmd.sprint = false;
    cmd.actionDown = false; cmd.actionHoldTime = 0;
    cmd.shortPressTriggered = false; cmd.longPressReleased = false; cmd.longPressPower = 0;
    cmd.loftPassTriggered = false; cmd.throughBallTriggered = false; cmd.slideTackleTriggered = false;

    const sig = this.outSignal;
    sig.pass = false; sig.through = false; sig.loft = false; sig.shoot = false;
    sig.shotPower = 0.6; sig.tackle = false; sig.aimX = Math.cos(p.facing); sig.aimZ = Math.sin(p.facing);

    if (p.sentOff || p.role === 'GK') return { input: cmd, signal: sig };

    const tune = TUNING[difficulty];
    const attackDir = p.team === 'home' ? 1 : -1;
    const teamHasBall = possessionTeam === p.team;
    const oppGoalX = attackDir * pitch.halfLength;

    // Staggered strategic decision refresh
    if (simTime >= p.aiNextThinkTime || p.hasBall) {
      const jitter = ((p.slotIndex * 37) % 10) * 0.009;
      p.aiNextThinkTime = simTime + (p.hasBall ? tune.thinkInterval * 0.6 : tune.thinkInterval * qualityIntervalScale) + jitter;

      this.computeFormationAnchor(p, ball, pitch, tactics, format, teamHasBall);

      if (p.hasBall) {
        this.decideWithBall(p, players, ball, pitch, tune, simTime, sig);
      } else if (possessionTeam === null && (p.id === primaryChaserId || p.id === secondaryChaserId)) {
        // Loose ball: primary chases predicted intercept, secondary supports
        p.aiIntent = 'chase';
        const lead = p.id === primaryChaserId ? 0.28 : 0.1;
        p.aiTargetPos.x = Math.max(-pitch.halfLength, Math.min(pitch.halfLength, ball.pos.x + ball.vel.x * lead));
        p.aiTargetPos.z = Math.max(-pitch.halfWidth, Math.min(pitch.halfWidth, ball.pos.z + ball.vel.z * lead));
      } else if (teamHasBall) {
        this.decideAttackingSupport(p, players, ball, pitch, attackDir);
      } else {
        this.decideDefending(p, players, ball, pitch, primaryChaserId, secondaryChaserId, tactics, attackDir);
      }
    }

    // Immediate tactical tackle check for close defenders
    if (!teamHasBall && possessionTeam !== null && ball.ownerId !== null && p.tackleCooldown <= 0) {
      const distBall = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
      if (distBall < 1.38 && p.id === primaryChaserId) {
        const roll = Math.abs(Math.sin(simTime * 19.7 + p.slotIndex * 3.1));
        if (roll < tune.tackleChance * 0.16) {
          sig.tackle = true;
          sig.aimX = ball.pos.x - p.pos.x;
          sig.aimZ = ball.pos.z - p.pos.z;
        }
      }
    }

    // Steer smoothly toward aiTargetPos
    let dx = p.aiTargetPos.x - p.pos.x;
    let dz = p.aiTargetPos.z - p.pos.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.38) {
      dx /= dist;
      dz /= dist;

      // Gentle teammate separation to prevent unnecessary clumping
      let sepX = 0;
      let sepZ = 0;
      for (let i = 0; i < players.length; i++) {
        const other = players[i];
        if (other.id === p.id || other.sentOff || other.team !== p.team) continue;
        const ox = p.pos.x - other.pos.x;
        const oz = p.pos.z - other.pos.z;
        const od = Math.hypot(ox, oz);
        if (od > 0.01 && od < 2.2) {
          const w = (2.2 - od) / 2.2;
          sepX += (ox / od) * w * 0.45;
          sepZ += (oz / od) * w * 0.45;
        }
      }

      const fx = dx + sepX;
      const fz = dz + sepZ;
      const fl = Math.hypot(fx, fz) || 1;
      const speedRamp = Math.min(1, dist / 2.0);
      cmd.moveX = (fx / fl) * speedRamp;
      cmd.moveZ = (fz / fl) * speedRamp;

      const urgent = p.aiIntent === 'chase' || p.aiIntent === 'press' || p.aiIntent === 'run' || (p.hasBall && dist > 6);
      cmd.sprint = urgent && dist > 3.2 && p.stamina > 22;
    }

    // Face opponent goal or ball when holding target
    if (p.hasBall && !sig.pass && !sig.shoot) {
      sig.aimX = oppGoalX - p.pos.x;
      sig.aimZ = -p.pos.z * 0.35;
    }

    return { input: cmd, signal: sig };
  }

  private decideWithBall(
    p: PlayerState,
    players: PlayerState[],
    ball: BallState,
    pitch: PitchDimensions,
    tune: DifficultyTuning,
    simTime: number,
    sig: AIActionSignal,
  ): void {
    const attackDir = p.team === 'home' ? 1 : -1;
    const oppGoalX = attackDir * pitch.halfLength;
    const distToGoal = Math.hypot(oppGoalX - p.pos.x, p.pos.z);

    // Count nearest pressing opponent
    let nearestOppDist = Infinity;
    let nearestOppX = 0;
    let nearestOppZ = 0;
    for (let i = 0; i < players.length; i++) {
      const opp = players[i];
      if (opp.team === p.team || opp.sentOff) continue;
      const d = Math.hypot(opp.pos.x - p.pos.x, opp.pos.z - p.pos.z);
      if (d < nearestOppDist) {
        nearestOppDist = d;
        nearestOppX = opp.pos.x;
        nearestOppZ = opp.pos.z;
      }
    }

    const heldLongEnough = simTime - ball.lastKickTime > tune.passDelay * 0.7;

    // 1. Shoot when in striking range with reasonable angle
    const shotRange = pitch.length * 0.27;
    if (distToGoal < shotRange && Math.abs(p.pos.z) < pitch.penaltyWidth * 0.44 && heldLongEnough) {
      const openness = nearestOppDist > 2.2 ? 1.0 : 0.6;
      const chance = openness * (1 - distToGoal / (shotRange * 1.15)) + 0.25;
      const roll = Math.abs(Math.sin(simTime * 11.3 + p.slotIndex));
      if (chance > (1 - tune.shootThreshold) && roll < 0.72) {
        sig.shoot = true;
        sig.shotPower = Math.min(0.9, Math.max(0.42, 0.38 + (distToGoal / shotRange) * 0.5));
        sig.aimX = attackDir;
        sig.aimZ = p.pos.z > 0 ? -0.75 : 0.75;
        return;
      }
    }

    // 2. Whip a cross from deep wide zones
    if (Math.abs(p.pos.z) > pitch.halfWidth * 0.6 && p.pos.x * attackDir > pitch.halfLength * 0.58 && heldLongEnough) {
      sig.loft = true;
      sig.shotPower = 0.62;
      sig.aimX = oppGoalX - 10 * attackDir - p.pos.x;
      sig.aimZ = -p.pos.z;
      return;
    }

    // 3. Look for a forward/open pass if pressured or after carrying
    const underPressure = nearestOppDist < 3.6;
    if ((underPressure && simTime - ball.lastKickTime > 0.35) || (heldLongEnough && Math.sin(simTime * 7.1 + p.slotIndex * 2) > 0.42)) {
      let bestMate: PlayerState | null = null;
      let bestScore = -Infinity;
      for (let i = 0; i < players.length; i++) {
        const m = players[i];
        if (m.team !== p.team || m.id === p.id || m.sentOff || m.role === 'GK') continue;
        const d = Math.hypot(m.pos.x - p.pos.x, m.pos.z - p.pos.z);
        if (d < 5.5 || d > 36) continue;
        const forwardGain = (m.pos.x - p.pos.x) * attackDir;
        let mateSpace = Infinity;
        for (let j = 0; j < players.length; j++) {
          const o = players[j];
          if (o.team === p.team || o.sentOff) continue;
          const od = Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z);
          if (od < mateSpace) mateSpace = od;
        }
        const score = forwardGain * 0.45 + Math.min(10, mateSpace) * 1.15 - Math.abs(d - 16) * 0.12;
        if (score > bestScore && (forwardGain > -4 || underPressure)) {
          bestScore = score;
          bestMate = m;
        }
      }
      if (bestMate) {
        const dx = bestMate.pos.x - p.pos.x;
        const dz = bestMate.pos.z - p.pos.z;
        const dist = Math.hypot(dx, dz);
        sig.aimX = dx;
        sig.aimZ = dz;
        if (dist > 28) {
          sig.loft = true;
          sig.shotPower = 0.65;
        } else if ((bestMate.pos.x - p.pos.x) * attackDir > 10 && bestMate.role === 'ST') {
          sig.through = true;
        } else {
          sig.pass = true;
        }
        return;
      }
    }

    // 4. Dribble into space toward goal while evading the nearest defender
    p.aiIntent = 'run';
    let evadeX = 0;
    let evadeZ = 0;
    if (nearestOppDist < 6.5) {
      const ex = p.pos.x - nearestOppX;
      const ez = p.pos.z - nearestOppZ;
      const el = Math.hypot(ex, ez) || 1;
      const w = (6.5 - nearestOppDist) * 1.4;
      evadeX = (ex / el) * w * 0.35;
      evadeZ = (ez / el) * w * 1.45;
    }
    p.aiTargetPos.x = Math.max(-pitch.halfLength + 3, Math.min(pitch.halfLength - 3, p.pos.x + attackDir * 12 + evadeX));
    p.aiTargetPos.z = Math.max(-pitch.halfWidth + 4, Math.min(pitch.halfWidth - 4, p.pos.z * 0.82 + evadeZ));
  }

  private decideAttackingSupport(
    p: PlayerState,
    players: PlayerState[],
    ball: BallState,
    pitch: PitchDimensions,
    attackDir: number,
  ): void {
    // Find opponent's second-last defender to stay mostly onside when making runs
    let oppMax1 = -Infinity;
    let oppMax2 = -Infinity;
    for (let i = 0; i < players.length; i++) {
      const o = players[i];
      if (o.team === p.team || o.sentOff) continue;
      const v = o.pos.x * attackDir;
      if (v > oppMax1) {
        oppMax2 = oppMax1;
        oppMax1 = v;
      } else if (v > oppMax2) {
        oppMax2 = v;
      }
    }
    const secondLast = Number.isFinite(oppMax2) ? oppMax2 : (Number.isFinite(oppMax1) ? oppMax1 : 0);
    const offsideLimit = Math.max(0, ball.pos.x * attackDir, secondLast) - 1.3;

    let tx = p.aiHomePos.x;
    let tz = p.aiHomePos.z;
    p.aiIntent = 'support';

    // Strikers & wingers make penetrative runs in behind
    if (p.role === 'ST' || p.role === 'LW' || p.role === 'RW') {
      const ballDist = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
      if (ballDist > 10 && ballDist < 42) {
        p.aiIntent = 'run';
        tx = Math.min(offsideLimit, tx * attackDir + 9) * attackDir;
        if (p.role === 'LW') tz = -pitch.halfWidth * 0.66;
        if (p.role === 'RW') tz = pitch.halfWidth * 0.66;
        // Cut inside to box if ball is on opposite wing
        if ((p.role === 'LW' && ball.pos.z > pitch.halfWidth * 0.4) || (p.role === 'RW' && ball.pos.z < -pitch.halfWidth * 0.4)) {
          tz *= 0.25;
        }
      }
    }

    // Clamp attacking run strictly to stay onside when in opponent half
    if (tx * attackDir > offsideLimit) {
      tx = offsideLimit * attackDir;
    }

    // Midfielders open diagonal passing triangles near ball
    if (p.role === 'CM' || p.role === 'CAM' || p.role === 'CDM') {
      const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z);
      if (d > 26) {
        tx = tx * 0.65 + (ball.pos.x + attackDir * 7) * 0.35;
        tz = tz * 0.7 + ball.pos.z * 0.3;
      }
    }

    p.aiTargetPos.x = Math.max(-pitch.halfLength + 2, Math.min(pitch.halfLength - 2, tx));
    p.aiTargetPos.z = Math.max(-pitch.halfWidth + 2, Math.min(pitch.halfWidth - 2, tz));
  }

  private decideDefending(
    p: PlayerState,
    players: PlayerState[],
    ball: BallState,
    pitch: PitchDimensions,
    primaryChaserId: string | null,
    secondaryChaserId: string | null,
    tactics: TeamTactics,
    attackDir: number,
  ): void {
    const ownGoalX = -attackDir * pitch.halfLength;
    if (p.id === primaryChaserId) {
      p.aiIntent = 'press';
      // Stay slightly goal-side of the ball carrier
      p.aiTargetPos.x = ball.pos.x - attackDir * 0.55;
      p.aiTargetPos.z = ball.pos.z + (0 - ball.pos.z) * 0.04;
      return;
    }

    if (p.id === secondaryChaserId && tactics.pressing === 'high-press') {
      p.aiIntent = 'press';
      p.aiTargetPos.x = ball.pos.x * 0.72 + ownGoalX * 0.28;
      p.aiTargetPos.z = ball.pos.z * 0.72 + p.aiHomePos.z * 0.28;
      return;
    }

    // Defenders mark nearest dangerous opponent in their zone
    if (p.role === 'CB' || p.role === 'LB' || p.role === 'RB' || p.role === 'CDM') {
      let nearestThreat: PlayerState | null = null;
      let bestDist = 11.5;
      for (let i = 0; i < players.length; i++) {
        const o = players[i];
        if (o.team === p.team || o.sentOff || o.hasBall || o.role === 'GK') continue;
        const d = Math.hypot(o.pos.x - p.aiHomePos.x, o.pos.z - p.aiHomePos.z);
        if (d < bestDist) {
          bestDist = d;
          nearestThreat = o;
        }
      }
      if (nearestThreat) {
        p.aiIntent = 'mark';
        p.aiMarkTargetId = nearestThreat.id;
        // Goal-side shading
        p.aiTargetPos.x = nearestThreat.pos.x - attackDir * 1.6;
        p.aiTargetPos.z = nearestThreat.pos.z * 0.92;
        return;
      }
    }

    p.aiIntent = 'recover';
    p.aiTargetPos.x = Math.max(-pitch.halfLength + 4, Math.min(pitch.halfLength - 4, p.aiHomePos.x));
    p.aiTargetPos.z = Math.max(-pitch.halfWidth + 2, Math.min(pitch.halfWidth - 2, p.aiHomePos.z));
  }
}
