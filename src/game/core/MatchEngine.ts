import {
  BallState,
  CameraMode,
  FORMATIONS,
  HUDMatchSnapshot,
  MatchConfig,
  MatchEvent,
  MatchPhase,
  MatchStats,
  PHYSICS_CONSTANTS,
  PITCH_11V11,
  PITCH_5V5,
  PitchDimensions,
  PlayerInputCommand,
  PlayerProfile,
  PlayerState,
  ReplayFrame,
  TeamSide,
  TeamTactics,
  Vec2,
  createEmptyStats,
  createNeutralInput,
} from '../types.ts';
import { AIManager } from './AIManager.ts';
import { BallController } from './BallController.ts';
import { GoalkeeperAI } from './GoalkeeperAI.ts';
import { MatchRulesManager } from './MatchRulesManager.ts';
import { PhysicsSystem, createBall, resolvePlayerPlayerCollisions } from './PhysicsSystem.ts';
import { PlayerController, createPlayerState } from './PlayerController.ts';

export interface MatchAudioEvent {
  type: 'kick' | 'pass' | 'whistle_short' | 'whistle_long' | 'whistle_double' | 'post' | 'net' | 'goal' | 'save' | 'bounce' | 'card' | 'miss';
  intensity?: number;
}

const REPLAY_CAPACITY = 210; // ~3.5 seconds at 60Hz

export class MatchEngine {
  public readonly config: MatchConfig;
  public readonly pitch: PitchDimensions;
  public readonly physics = new PhysicsSystem();
  public readonly ballCtrl = new BallController();
  public readonly playerCtrl = new PlayerController();
  public readonly ai = new AIManager();
  public readonly gkAI = new GoalkeeperAI();
  public readonly rules = new MatchRulesManager();

  public ball: BallState;
  public players: PlayerState[] = [];
  public homeBench: PlayerProfile[] = [];
  public awayBench: PlayerProfile[] = [];
  public homeTactics: TeamTactics;
  public awayTactics: TeamTactics;

  public phase: MatchPhase = 'kickoff';
  public half: 1 | 2 | 3 | 4 = 1;
  public clockSeconds = 0; // real seconds inside current half
  public simTime = 0;
  public phaseTimer = 0;
  public addedTimeMinutes = 0;
  public scoreHome = 0;
  public scoreAway = 0;
  public restartTeam: TeamSide | null = 'home';
  public setPieceSpot: Vec2 = { x: 0, z: 0 };
  public setPieceTakerId: string | null = null;
  public setPieceAimAngle = 0;
  public lastScorerTeam: TeamSide | null = null;

  public bannerText: string | null = null;
  public bannerSubtext: string | null = null;
  public bannerTone: HUDMatchSnapshot['bannerTone'] = 'accent';
  public bannerTimer = 0;

  public statsHome: MatchStats = createEmptyStats();
  public statsAway: MatchStats = createEmptyStats();
  public events: MatchEvent[] = [];
  private nextEventId = 1;

  public p1Id: string | null = null;
  public p2Id: string | null = null;
  public smartAssist = true;
  public paused = false;
  public activeCamera: CameraMode = 'broadcast';
  public qualityAIIntervalScale = 1.0;
  public passTargetId: string | null = null;

  // Replay ring buffer (pre-allocated)
  private replayBuffer: ReplayFrame[] = [];
  private replayWriteIdx = 0;
  private replayCount = 0;
  public replaySnapshot: ReplayFrame[] = [];
  public replayPlayIdx = 0;

  // Penalty shootout state
  public shootoutActive = false;
  public shootoutHome: Array<boolean | null> = [];
  public shootoutAway: Array<boolean | null> = [];
  private shootoutTurn: TeamSide = 'home';

  // Crowd reaction excitement (0..1) read by RenderingSystem
  public crowdExcitement = 0.22;
  private lastShotTeam: TeamSide | null = null;
  private lastShotTime = -10;
  private lastPassTeam: TeamSide | null = null;
  private lastPassTime = -10;
  private audioQueue: MatchAudioEvent[] = [];
  private accumulator = 0;
  private lastInputP1: PlayerInputCommand = createNeutralInput();
  private lastInputP2: PlayerInputCommand = createNeutralInput();
  private onMatchFinished?: () => void;

  constructor(config: MatchConfig, onMatchFinished?: () => void) {
    this.config = config;
    this.onMatchFinished = onMatchFinished;
    this.pitch = config.format === '5v5' ? PITCH_5V5 : PITCH_11V11;
    this.ball = createBall();

    this.homeTactics = {
      formation: config.format === '5v5' ? '1-2-1-1' : (config.homeTactics?.formation ?? config.homeTeam.formation),
      mentality: config.homeTactics?.mentality ?? 'balanced',
      pressing: config.homeTactics?.pressing ?? 'balanced',
      subsUsed: 0,
      maxSubs: config.format === '5v5' ? 2 : 5,
    };
    this.awayTactics = {
      formation: config.format === '5v5' ? '1-2-1-1' : (config.awayTactics?.formation ?? config.awayTeam.formation),
      mentality: config.awayTactics?.mentality ?? 'balanced',
      pressing: config.awayTactics?.pressing ?? 'balanced',
      subsUsed: 0,
      maxSubs: config.format === '5v5' ? 2 : 5,
    };

    this.scoreHome = config.initialScoreHome ?? 0;
    this.scoreAway = config.initialScoreAway ?? 0;
    if (config.startMinute && config.startMinute > 45) {
      this.half = 2;
      this.clockSeconds = ((config.startMinute - 45) / 45) * config.halfLengthSeconds;
    } else if (config.startMinute) {
      this.clockSeconds = (config.startMinute / 45) * config.halfLengthSeconds;
    }

    this.spawnTeams();
    this.initKickoff('home', config.mode === 'attract');
  }

  private spawnTeams(): void {
    const count = this.config.format === '5v5' ? 5 : 11;
    this.players = [];

    const homeForm = FORMATIONS[this.homeTactics.formation] ?? FORMATIONS['4-3-3'];
    const awayForm = FORMATIONS[this.awayTactics.formation] ?? FORMATIONS['4-3-3'];

    const homeStarters = this.config.homeTeam.roster.slice(0, count);
    const awayStarters = this.config.awayTeam.roster.slice(0, count);
    this.homeBench = this.config.homeTeam.roster.slice(count);
    this.awayBench = this.config.awayTeam.roster.slice(count);

    homeStarters.forEach((prof, idx) => {
      const slot = homeForm[idx] ?? homeForm[homeForm.length - 1];
      this.players.push(createPlayerState(prof, 'home', idx, slot.role, -10 - idx, slot.nz * this.pitch.width));
    });
    awayStarters.forEach((prof, idx) => {
      const slot = awayForm[idx] ?? awayForm[awayForm.length - 1];
      this.players.push(createPlayerState(prof, 'away', idx, slot.role, 10 + idx, slot.nz * this.pitch.width));
    });
  }

  public isWet(): boolean {
    return this.config.weather === 'rainy';
  }

  public getActiveKit(side: TeamSide) {
    const t = side === 'home' ? this.config.homeTeam : this.config.awayTeam;
    const useAway = side === 'home' ? this.config.homeUseAwayKit : this.config.awayUseAwayKit;
    return useAway ? t.awayKit : t.homeKit;
  }

  public initKickoff(team: TeamSide, isAttract = false): void {
    this.rules.clearOffside();
    this.restartTeam = team;
    this.setPieceSpot = { x: 0, z: 0 };
    const taker = this.rules.positionForKickoff(
      this.players, this.ball, this.pitch, team,
      this.homeTactics, this.awayTactics, this.config.format,
    );
    this.setPieceTakerId = taker?.id ?? null;
    this.setPieceAimAngle = team === 'home' ? 0 : Math.PI;
    this.phase = isAttract ? 'playing' : 'kickoff';
    this.phaseTimer = isAttract ? 0 : (this.isHumanTeam(team) ? 0.45 : 0.9);
    if (isAttract && taker) {
      this.ballCtrl.attachToPlayer(this.ball, taker);
    }
    this.assignInitialControllers(taker);
    if (!isAttract) {
      this.showBanner(this.half === 1 && this.clockSeconds < 1 ? 'Kick-Off' : 'Restart', `${team === 'home' ? this.config.homeTeam.name : this.config.awayTeam.name}`, 'accent', 1.4);
      this.pushAudio('whistle_short', 0.8);
    }
  }

  private assignInitialControllers(preferred?: PlayerState | null): void {
    for (let i = 0; i < this.players.length; i++) this.players[i].isControlledBy = 0;
    if (this.config.mode === 'attract') {
      this.p1Id = null;
      this.p2Id = null;
      return;
    }

    if (this.config.playerLockedId) {
      const locked = this.players.find((p) => p.profile.id === this.config.playerLockedId || p.id === this.config.playerLockedId);
      if (locked) {
        this.p1Id = locked.id;
        locked.isControlledBy = 1;
      }
    }
    if (!this.p1Id) {
      const p1 = (preferred && preferred.team === 'home' ? preferred : null) ??
        this.players.find((p) => p.team === 'home' && !p.sentOff && p.role !== 'GK') ?? null;
      this.p1Id = p1?.id ?? null;
      if (p1) p1.isControlledBy = 1;
    }
    if (this.config.localTwoPlayer) {
      const p2 = (preferred && preferred.team === 'away' ? preferred : null) ??
        this.players.find((p) => p.team === 'away' && !p.sentOff && p.role !== 'GK') ?? null;
      this.p2Id = p2?.id ?? null;
      if (p2) p2.isControlledBy = 2;
    } else {
      this.p2Id = null;
    }
  }

  public isHumanTeam(team: TeamSide): boolean {
    if (this.config.mode === 'attract') return false;
    if (team === 'home') return true;
    return this.config.localTwoPlayer;
  }

  public drainAudioEvents(): MatchAudioEvent[] {
    if (this.audioQueue.length === 0) return [];
    const copy = this.audioQueue.slice();
    this.audioQueue.length = 0;
    return copy;
  }

  private pushAudio(type: MatchAudioEvent['type'], intensity = 1): void {
    this.audioQueue.push({ type, intensity });
  }

  private showBanner(text: string, subtext: string | null, tone: HUDMatchSnapshot['bannerTone'], duration: number): void {
    this.bannerText = text;
    this.bannerSubtext = subtext;
    this.bannerTone = tone;
    this.bannerTimer = duration;
  }

  private addEvent(type: MatchEvent['type'], team?: TeamSide, playerName?: string, detail?: string): void {
    this.events.push({
      id: this.nextEventId++,
      minute: this.getDisplayMinute(),
      type,
      team,
      playerName,
      detail,
      time: this.simTime,
    });
  }

  public getDisplayMinute(): number {
    const base = this.half === 1 ? 0 : this.half === 2 ? 45 : this.half === 3 ? 90 : 105;
    const span = this.half <= 2 ? 45 : 15;
    const halfDur = this.half <= 2 ? this.config.halfLengthSeconds : Math.max(45, this.config.halfLengthSeconds * 0.34);
    const prog = Math.min(span + this.addedTimeMinutes, Math.floor((this.clockSeconds / Math.max(1, halfDur)) * span));
    return Math.max(1, base + prog);
  }

  /**
   * Fixed-timestep advance using an accumulator. Safe against large frame spikes.
   */
  public advanceFrame(realDt: number, inputP1: PlayerInputCommand, inputP2: PlayerInputCommand): number {
    if (this.paused) return 0;
    const clampedDt = Math.min(0.1, Math.max(0, realDt));
    this.accumulator += clampedDt;
    const step = PHYSICS_CONSTANTS.FIXED_DT;

    // Copy inputs so discrete edge triggers only fire on the first fixed substep
    const p1 = { ...inputP1 };
    const p2 = { ...inputP2 };
    this.lastInputP1 = { ...inputP1 };
    this.lastInputP2 = { ...inputP2 };

    let steps = 0;
    while (this.accumulator >= step && steps < 6) {
      this.fixedStep(step, p1, p2);
      p1.shortPressTriggered = false;
      p1.longPressReleased = false;
      p1.loftPassTriggered = false;
      p1.throughBallTriggered = false;
      p1.slideTackleTriggered = false;
      p2.shortPressTriggered = false;
      p2.longPressReleased = false;
      p2.loftPassTriggered = false;
      p2.throughBallTriggered = false;
      p2.slideTackleTriggered = false;
      this.accumulator -= step;
      steps++;
    }
    return this.accumulator / step; // interpolation alpha
  }

  public fixedStep(dt: number, inputP1: PlayerInputCommand, inputP2: PlayerInputCommand): void {
    this.simTime += dt;
    this.crowdExcitement = Math.max(0.2, this.crowdExcitement - dt * 0.14);
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) {
        this.bannerText = null;
        this.bannerSubtext = null;
      }
    }

    if (this.phase === 'fulltime') {
      return;
    }

    if (this.phase === 'halftime') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0 || inputP1.shortPressTriggered) {
        this.startNextHalf();
      }
      return;
    }

    if (this.phase === 'goal_scored') {
      this.phaseTimer -= dt;
      // Let ball settle into the net and players animate celebration
      this.physics.stepBall(this.ball, this.players, this.pitch, dt, this.isWet());
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        if (p.sentOff) continue;
        p.action = p.team === this.lastScorerTeam ? 'celebrate' : 'disappointed';
        p.actionTimer = 1;
        this.playerCtrl.stepPlayer(p, 0, 0, false, this.config.preset, dt, this.isWet());
      }
      if (this.phaseTimer <= 0 || inputP1.shortPressTriggered) {
        if (this.replaySnapshot.length > 35 && this.config.mode !== 'attract' && this.phaseTimer <= 0) {
          this.phase = 'goal_replay';
          this.replayPlayIdx = 0;
          this.phaseTimer = 3.6;
          this.showBanner('Goal Replay', 'Press OK to skip', 'neutral', 3.6);
        } else {
          this.resumeAfterGoal();
        }
      }
      return;
    }

    if (this.phase === 'goal_replay') {
      this.phaseTimer -= dt;
      this.replayPlayIdx += 0.62; // dramatic slow-motion replay
      if (this.phaseTimer <= 0 || this.replayPlayIdx >= this.replaySnapshot.length - 1 || inputP1.shortPressTriggered) {
        this.bannerText = null;
        this.resumeAfterGoal();
      }
      return;
    }

    if (
      this.phase === 'kickoff' ||
      this.phase === 'throw_in' ||
      this.phase === 'goal_kick' ||
      this.phase === 'corner_kick' ||
      this.phase === 'free_kick' ||
      this.phase === 'penalty' ||
      this.phase === 'penalties_shootout'
    ) {
      this.stepSetPiece(dt, inputP1, inputP2);
      return;
    }

    // Active gameplay (`playing`)
    this.stepPlaying(dt, inputP1, inputP2);
  }

  private stepSetPiece(dt: number, inputP1: PlayerInputCommand, inputP2: PlayerInputCommand): void {
    this.phaseTimer = Math.max(0, this.phaseTimer - dt);
    const team = this.restartTeam ?? 'home';
    const taker = this.players.find((p) => p.id === this.setPieceTakerId) ?? null;
    const isHuman = this.isHumanTeam(team) && this.config.mode !== 'attract';
    const input = team === 'home' ? inputP1 : inputP2;
    const attackDir = team === 'home' ? 1 : -1;

    if (taker) {
      if (isHuman && !this.config.playerLockedId) {
        this.setControlled(team === 'home' ? 1 : 2, taker);
      }
      // Adjust aiming angle with D-pad
      if (Math.hypot(input.moveX, input.moveZ) > 0.15 && isHuman) {
        if (this.phase === 'penalty' || this.phase === 'penalties_shootout') {
          this.setPieceAimAngle += input.moveZ * attackDir * 1.45 * dt;
          const base = attackDir === 1 ? 0 : Math.PI;
          const rel = Math.max(-0.34, Math.min(0.34, this.setPieceAimAngle - base));
          this.setPieceAimAngle = base + rel;
        } else {
          this.setPieceAimAngle = Math.atan2(input.moveZ, input.moveX);
        }
        taker.facing = this.setPieceAimAngle;
      }
    }

    // Also let penalty goalkeeper shift slightly along the line
    if (this.phase === 'penalty' || this.phase === 'penalties_shootout') {
      const defTeam = this.rules.opposite(team);
      const gk = this.players.find((p) => p.team === defTeam && p.role === 'GK');
      if (gk) {
        const defInput = defTeam === 'home' ? inputP1 : inputP2;
        if (this.isHumanTeam(defTeam)) {
          gk.pos.z = Math.max(-this.pitch.goalHalfWidth + 0.6, Math.min(this.pitch.goalHalfWidth - 0.6, gk.pos.z + defInput.moveZ * 3.8 * dt));
        } else {
          gk.pos.z = Math.sin(this.simTime * 3.1) * 0.9;
        }
      }
    }

    // Subtle idle step so players remain grounded
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (!p.sentOff) {
        this.playerCtrl.stepPlayer(p, 0, 0, false, this.config.preset, dt, this.isWet());
      }
    }

    const humanFired = isHuman && this.phaseTimer <= 0 && (
      input.shortPressTriggered || input.longPressReleased ||
      (this.phase === 'kickoff' && Math.hypot(input.moveX, input.moveZ) > 0.4)
    );
    const aiFired = !isHuman && this.phaseTimer <= 0;

    if ((humanFired || aiFired) && taker) {
      const aimX = Math.cos(this.setPieceAimAngle);
      const aimZ = Math.sin(this.setPieceAimAngle);
      const power = input.longPressReleased ? Math.max(0.35, input.longPressPower) : 0.62;
      const isExemptOffside = this.phase === 'goal_kick' || this.phase === 'corner_kick' || this.phase === 'throw_in' || this.phase === 'kickoff';
      const wasShootout = this.phase === 'penalties_shootout';

      if (this.phase === 'kickoff') {
        this.ballCtrl.groundPass(this.ball, taker, this.players, aimX, aimZ, this.config.preset, this.simTime, true);
        this.pushAudio('pass', 0.7);
      } else if (this.phase === 'throw_in') {
        const distSpeed = 12 + power * 6;
        this.ball.pos.y = 1.6;
        this.ballCtrl.applyKick(this.ball, taker, aimX, aimZ, distSpeed, 3.2, 0, this.simTime, 'pass');
        this.pushAudio('pass', 0.5);
      } else if (this.phase === 'goal_kick') {
        if (input.shortPressTriggered && isHuman) {
          this.ballCtrl.groundPass(this.ball, taker, this.players, aimX, aimZ, this.config.preset, this.simTime, true);
        } else {
          this.ballCtrl.applyKick(this.ball, taker, aimX, aimZ, 22 + power * 8, 9.5 + power * 3, 0, this.simTime, 'kick');
        }
        this.pushAudio('kick', 0.9);
      } else if (this.phase === 'corner_kick') {
        const boxX = attackDir * (this.pitch.halfLength - 9.2);
        const boxZ = -Math.sign(this.setPieceSpot.z || 1) * 1.4;
        const dx = isHuman && input.longPressReleased ? aimX : boxX - this.ball.pos.x;
        const dz = isHuman && input.longPressReleased ? aimZ : boxZ - this.ball.pos.z;
        const curve = Math.sign(this.setPieceSpot.z || 1) * attackDir * 18;
        this.ballCtrl.applyKick(this.ball, taker, dx, dz, 19 + power * 7, 7.2 + power * 2.5, curve, this.simTime, 'kick');
        this.pushAudio('kick', 0.85);
      } else if (this.phase === 'free_kick') {
        const distGoal = Math.hypot(attackDir * this.pitch.halfLength - this.ball.pos.x, this.ball.pos.z);
        if ((input.longPressReleased || (!isHuman && distGoal < 30)) && distGoal < 36) {
          this.ballCtrl.shoot(this.ball, taker, this.pitch, aimX, aimZ, power, this.config.preset, this.simTime, true);
          this.recordShot(team);
          this.pushAudio('kick', 1);
        } else {
          this.ballCtrl.groundPass(this.ball, taker, this.players, aimX, aimZ, this.config.preset, this.simTime, true);
          this.pushAudio('pass', 0.8);
        }
      } else if (this.phase === 'penalty' || this.phase === 'penalties_shootout') {
        const penAimZ = isHuman ? Math.sin(this.setPieceAimAngle) * 1.5 : (Math.sin(this.simTime * 17) > 0 ? 0.7 : -0.7);
        this.ballCtrl.shoot(this.ball, taker, this.pitch, attackDir, penAimZ, isHuman ? power : 0.65, this.config.preset, this.simTime, true);
        this.recordShot(team);
        this.pushAudio('whistle_short', 0.6);
        this.pushAudio('kick', 1.0);
        // Trigger AI keeper dive
        const defTeam = this.rules.opposite(team);
        if (!this.isHumanTeam(defTeam)) {
          const gk = this.players.find((p) => p.team === defTeam && p.role === 'GK');
          if (gk) {
            const guess = Math.sin(this.simTime * 29.1) > 0 ? 'left' : 'right';
            this.gkAI.executeDive(gk, guess, this.config.difficulty);
          }
        }
      }

      if (!isExemptOffside && !wasShootout) {
        this.rules.captureOffsideSnapshot(taker, this.ball, this.players, this.config.format, false);
      } else {
        this.rules.clearOffside();
      }

      this.phase = 'playing';
      if (wasShootout) {
        this.phaseTimer = 2.8; // timeout for shootout kick resolution
      }
      this.bannerText = null;
      this.setPieceTakerId = null;
    }
  }

  private stepPlaying(dt: number, inputP1: PlayerInputCommand, inputP2: PlayerInputCommand): void {
    // Advance match clock (except attract mode or penalty shootout kick)
    if (this.config.mode !== 'attract' && !this.shootoutActive) {
      this.clockSeconds += dt;
      const halfDur = this.half <= 2 ? this.config.halfLengthSeconds : Math.max(45, this.config.halfLengthSeconds * 0.34);
      const span = this.half <= 2 ? 45 : 15;
      if (this.clockSeconds >= halfDur && this.addedTimeMinutes === 0) {
        this.addedTimeMinutes = this.config.format === '5v5' ? 1 : Math.min(5, 1 + Math.floor(this.events.length / 4));
      }
      const totalDur = halfDur * ((span + this.addedTimeMinutes) / span);
      if (this.clockSeconds >= totalDur) {
        this.endHalf();
        return;
      }
    } else if (this.shootoutActive) {
      // Penalty shootout resolution window
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0 || this.ball.ownerId !== null) {
        this.recordShootoutKick(false);
        return;
      }
    }

    const owner = this.ball.ownerId ? this.players.find((p) => p.id === this.ball.ownerId) ?? null : null;
    const possessionTeam: TeamSide | null = owner ? owner.team : null;
    if (possessionTeam === 'home') this.statsHome.possessionTicks++;
    else if (possessionTeam === 'away') this.statsAway.possessionTicks++;

    // Smart auto-switch when attacking team gets possession or on loose balls approaching player
    this.updateAutoSwitch(owner);

    const homeChaser1 = this.ai.findClosestChaserId(this.players, 'home', this.ball);
    const homeChaser2 = this.ai.findClosestChaserId(this.players, 'home', this.ball, homeChaser1 ?? undefined);
    const awayChaser1 = this.ai.findClosestChaserId(this.players, 'away', this.ball);
    const awayChaser2 = this.ai.findClosestChaserId(this.players, 'away', this.ball, awayChaser1 ?? undefined);

    // Update every player (human-controlled, GK AI, or outfield AI)
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.sentOff) continue;

      if (p.isControlledBy === 1 || p.isControlledBy === 2) {
        const inp = p.isControlledBy === 1 ? inputP1 : inputP2;
        this.stepHumanPlayer(p, inp, dt);
      } else if (p.role === 'GK') {
        const dec = this.gkAI.computeDecision(p, this.ball, this.pitch, this.config.difficulty, dt);
        if (dec.dive !== 'none') {
          this.gkAI.executeDive(p, dec.dive, this.config.difficulty);
        } else if (dec.distribute && p.hasBall) {
          const attackDir = p.team === 'home' ? 1 : -1;
          const res = this.ballCtrl.loftedPassOrCross(
            this.ball, p, this.players, this.pitch, attackDir, (Math.sin(this.simTime * 5) * 0.4), 0.72, this.simTime,
          );
          this.onPassFired(p, res.targetPlayerId);
          this.pushAudio('kick', 0.85);
        } else {
          this.playerCtrl.stepPlayer(p, dec.moveX, dec.moveZ, dec.sprint, this.config.preset, dt, this.isWet());
        }
      } else {
        const tactics = p.team === 'home' ? this.homeTactics : this.awayTactics;
        const c1 = p.team === 'home' ? homeChaser1 : awayChaser1;
        const c2 = p.team === 'home' ? homeChaser2 : awayChaser2;
        const { input, signal } = this.ai.evaluatePlayer(
          p, this.players, this.ball, this.pitch, tactics, this.config.format,
          this.config.difficulty, this.simTime, possessionTeam, c1, c2, this.qualityAIIntervalScale,
        );
        this.playerCtrl.stepPlayer(p, input.moveX, input.moveZ, input.sprint, this.config.preset, dt, this.isWet());

        if (p.hasBall && p.kickCooldown <= 0) {
          if (signal.shoot) {
            this.ballCtrl.shoot(this.ball, p, this.pitch, signal.aimX, signal.aimZ, signal.shotPower, this.config.preset, this.simTime, true);
            this.recordShot(p.team);
            this.rules.clearOffside();
            this.pushAudio('kick', 0.95);
          } else if (signal.loft) {
            const res = this.ballCtrl.loftedPassOrCross(this.ball, p, this.players, this.pitch, signal.aimX, signal.aimZ, signal.shotPower, this.simTime);
            this.onPassFired(p, res.targetPlayerId);
            this.pushAudio('kick', 0.75);
          } else if (signal.through) {
            const res = this.ballCtrl.throughBall(this.ball, p, this.players, signal.aimX, signal.aimZ, this.config.preset, this.simTime);
            this.onPassFired(p, res.targetPlayerId);
            this.pushAudio('pass', 0.8);
          } else if (signal.pass) {
            const res = this.ballCtrl.groundPass(this.ball, p, this.players, signal.aimX, signal.aimZ, this.config.preset, this.simTime, true);
            this.onPassFired(p, res.targetPlayerId);
            this.pushAudio('pass', 0.65);
          }
        } else if (signal.tackle && p.tackleCooldown <= 0) {
          this.attemptTackle(p, signal.aimX, signal.aimZ, false);
        }
      }

      // Sync dribble ball position for current owner
      if (p.hasBall && this.ball.ownerId === p.id) {
        this.ballCtrl.updateDribblePosition(this.ball, p, dt);
      }
    }

    // Update pass target indicator reticle for P1
    const p1 = this.p1Id ? this.players.find((p) => p.id === this.p1Id) ?? null : null;
    if (p1 && p1.hasBall) {
      const target = this.ballCtrl.findBestPassTarget(p1, this.players, inputP1.moveX, inputP1.moveZ);
      this.passTargetId = target?.id ?? null;
    } else {
      this.passTargetId = null;
    }

    // Separate overlapping players
    resolvePlayerPlayerCollisions(this.players, this.pitch);

    // Step ball physics with CCD and collision callbacks
    this.physics.stepBall(this.ball, this.players, this.pitch, dt, this.isWet(), {
      onGroundBounce: (speed) => {
        if (speed > 2.6) this.pushAudio('bounce', Math.min(1, speed / 14));
      },
      onPostHit: (_pos, speed) => {
        if (speed > 3) {
          this.pushAudio('post', Math.min(1, speed / 22));
          this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.45);
          this.addEvent('post', this.ball.lastTouchTeam ?? undefined, undefined, 'Off the woodwork');
        }
      },
      onNetHit: (_side, _pos, speed) => {
        if (speed > 3) this.pushAudio('net', Math.min(1, speed / 20));
      },
      onPlayerBallContact: (player, ball, isKeeperSave, impactSpeed) => {
        this.handleBallContact(player, ball, isKeeperSave, impactSpeed);
      },
      onGoalCrossed: (concedingSide) => {
        this.handleGoal(concedingSide);
      },
    });

    // If a goal happened inside physics step, phase already transitioned
    if (this.phase !== 'playing') return;

    // Record frame into replay ring buffer
    this.recordReplayFrame();

    // Check out-of-bounds (throw-in, goal kick, corner)
    const oob = this.rules.evaluateOutOfBounds(this.ball, this.pitch);
    if (oob) {
      if (this.shootoutActive) {
        this.recordShootoutKick(false);
        return;
      }
      if (this.config.mode === 'attract') {
        this.initKickoff(oob.restartTeam, true);
        return;
      }
      if (oob.phase === 'goal_kick' && this.simTime - this.lastShotTime < 3.0) {
        this.pushAudio('miss', 0.65);
        this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.25);
      }
      if (oob.phase === 'corner_kick') {
        if (oob.restartTeam === 'home') this.statsHome.corners++;
        else this.statsAway.corners++;
        this.addEvent('corner', oob.restartTeam);
      }
      this.enterSetPiece(oob.phase, oob.restartTeam, oob.spot);
    }
  }

  private stepHumanPlayer(p: PlayerState, inp: PlayerInputCommand, dt: number): void {
    // Smart Assist auto-sprints when chasing a loose ball or running into open space on the Mi TV Stick remote
    const moveMag = Math.hypot(inp.moveX, inp.moveZ);
    const autoSprint = this.smartAssist && moveMag > 0.7 && p.stamina > 24 && (
      !p.hasBall || this.hasOpenSpaceAhead(p)
    );
    const sprint = inp.sprint || autoSprint;

    this.playerCtrl.stepPlayer(p, inp.moveX, inp.moveZ, sprint, this.config.preset, dt, this.isWet());

    // GK holding ball: pressing OK distributes
    if (p.hasBall && p.kickCooldown <= 0) {
      if (inp.shortPressTriggered) {
        const res = this.ballCtrl.groundPass(this.ball, p, this.players, inp.moveX, inp.moveZ, this.config.preset, this.simTime, this.smartAssist);
        this.onPassFired(p, res.targetPlayerId);
        this.pushAudio('pass', 0.75);
      } else if (inp.throughBallTriggered) {
        const res = this.ballCtrl.throughBall(this.ball, p, this.players, inp.moveX, inp.moveZ, this.config.preset, this.simTime);
        this.onPassFired(p, res.targetPlayerId);
        this.pushAudio('pass', 0.85);
      } else if (inp.loftPassTriggered) {
        const res = this.ballCtrl.loftedPassOrCross(this.ball, p, this.players, this.pitch, inp.moveX, inp.moveZ, 0.65, this.simTime);
        this.onPassFired(p, res.targetPlayerId);
        this.pushAudio('kick', 0.8);
      } else if (inp.longPressReleased) {
        const res = this.ballCtrl.contextualLongPress(
          this.ball, p, this.players, this.pitch, inp.moveX, inp.moveZ,
          inp.longPressPower, this.config.preset, this.simTime, this.smartAssist,
        );
        if (res.type === 'shot') {
          this.recordShot(p.team);
          this.rules.clearOffside();
          this.pushAudio('kick', 0.7 + inp.longPressPower * 0.35);
          this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.25);
        } else {
          this.onPassFired(p, res.targetPlayerId);
          this.pushAudio('kick', 0.75);
        }
      }
    } else if (!p.hasBall) {
      // Defending / off-ball controls
      if (inp.shortPressTriggered) {
        // Switch to nearest appropriate defender (unless player-locked career)
        if (!this.config.playerLockedId || p.isControlledBy === 2) {
          this.switchToBestDefender(p.isControlledBy as 1 | 2, p.team, p.id);
        } else {
          // In Player Career, request a pass from AI teammate
          const owner = this.ball.ownerId ? this.players.find((x) => x.id === this.ball.ownerId) : null;
          if (owner && owner.team === p.team && owner.kickCooldown <= 0) {
            const res = this.ballCtrl.groundPass(this.ball, owner, this.players, p.pos.x - owner.pos.x, p.pos.z - owner.pos.z, this.config.preset, this.simTime, true, p);
            this.onPassFired(owner, res.targetPlayerId);
            this.pushAudio('pass', 0.7);
          }
        }
      }
      if (inp.slideTackleTriggered && p.tackleCooldown <= 0) {
        this.attemptTackle(p, inp.moveX || Math.cos(p.facing), inp.moveZ || Math.sin(p.facing), true);
      } else if (inp.longPressReleased && p.tackleCooldown <= 0) {
        const distBall = Math.hypot(this.ball.pos.x - p.pos.x, this.ball.pos.z - p.pos.z);
        // Header attempt if ball is airborne nearby
        if (this.ball.pos.y > 1.05 && distBall < 2.2) {
          this.playerCtrl.startJump(p);
        } else {
          const isSlide = inp.longPressPower > 0.72 && distBall > 1.5 && distBall < 3.4;
          const dx = this.ball.pos.x - p.pos.x;
          const dz = this.ball.pos.z - p.pos.z;
          this.attemptTackle(p, dx, dz, isSlide);
        }
      } else if (inp.actionDown && this.smartAssist && this.config.preset === 'authentic') {
        // Subtle jockey/press assist while holding Center button on defense
        const dx = this.ball.pos.x - p.pos.x;
        const dz = this.ball.pos.z - p.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.0 && d < 6.0 && moveMag < 0.2) {
          this.playerCtrl.stepPlayer(p, dx / d * 0.7, dz / d * 0.7, false, this.config.preset, dt * 0.5, this.isWet());
        }
      }
    }
  }

  private hasOpenSpaceAhead(p: PlayerState): boolean {
    const fx = Math.cos(p.facing);
    const fz = Math.sin(p.facing);
    for (let i = 0; i < this.players.length; i++) {
      const o = this.players[i];
      if (o.team === p.team || o.sentOff) continue;
      const dx = o.pos.x - p.pos.x;
      const dz = o.pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 4.5 && (dx * fx + dz * fz) / Math.max(0.1, d) > 0.45) return false;
    }
    return true;
  }

  private attemptTackle(tackler: PlayerState, dirX: number, dirZ: number, isSlide: boolean): void {
    if (isSlide) this.playerCtrl.startSlideTackle(tackler, dirX, dirZ);
    else this.playerCtrl.startStandingTackle(tackler, dirX, dirZ);

    const owner = this.ball.ownerId ? this.players.find((x) => x.id === this.ball.ownerId) ?? null : null;
    if (!owner || owner.team === tackler.team) {
      // Poke loose ball if within reach
      const db = Math.hypot(this.ball.pos.x - tackler.pos.x, this.ball.pos.z - tackler.pos.z);
      if (db < (isSlide ? 1.85 : 1.35) && this.ball.pos.y < 1.1) {
        this.ballCtrl.applyKick(this.ball, tackler, dirX, dirZ, 9.5, 0.8, 0, this.simTime, 'pass');
        this.pushAudio('pass', 0.6);
      }
      return;
    }

    const distOwner = Math.hypot(owner.pos.x - tackler.pos.x, owner.pos.z - tackler.pos.z);
    const reach = isSlide ? 1.95 : 1.48;
    if (distOwner > reach) return;

    const distBall = Math.hypot(this.ball.pos.x - tackler.pos.x, this.ball.pos.z - tackler.pos.z);
    const defSkill = (tackler.profile.defending - owner.profile.dribbling * 0.45) / 100;
    const fromFront = (Math.cos(tackler.facing) * Math.cos(owner.facing) + Math.sin(tackler.facing) * Math.sin(owner.facing)) < 0.25;
    const cleanChance = Math.max(0.28, Math.min(0.92, 0.56 + defSkill * 0.45 + (fromFront ? 0.16 : -0.22) + (distBall < distOwner ? 0.14 : -0.1) + (isSlide ? -0.14 : 0.08)));
    const roll = Math.abs(Math.sin(this.simTime * 53.7 + tackler.slotIndex * 7.3));
    const wonCleanly = roll < cleanChance;

    if (wonCleanly) {
      this.ballCtrl.releaseFromPlayer(this.ball, owner, 0.45);
      owner.stunTimer = 0.42;
      owner.balance = 0.35;
      this.ballCtrl.attachToPlayer(this.ball, tackler);
      if (tackler.team === 'home') this.statsHome.tacklesWon++;
      else this.statsAway.tacklesWon++;
      this.pushAudio('pass', 0.7);
      return;
    }

    // Evaluate foul
    const foul = this.rules.evaluateTackleFoul(tackler, owner, isSlide, false, this.pitch, this.players);
    if (foul.isFoul && this.config.mode !== 'attract') {
      owner.stunTimer = 0.75;
      if (tackler.team === 'home') this.statsHome.fouls++;
      else this.statsAway.fouls++;

      let cardLabel: string | undefined;
      if (foul.card === 'red') {
        tackler.redCard = true;
        tackler.sentOff = true;
        if (tackler.team === 'home') this.statsHome.redCards++;
        else this.statsAway.redCards++;
        cardLabel = `Red Card — ${tackler.profile.name}`;
        this.addEvent('red', tackler.team, tackler.profile.name);
        this.pushAudio('card', 1);
      } else if (foul.card === 'yellow') {
        tackler.yellowCards++;
        if (tackler.yellowCards >= 2) {
          tackler.redCard = true;
          tackler.sentOff = true;
          if (tackler.team === 'home') { this.statsHome.yellowCards++; this.statsHome.redCards++; }
          else { this.statsAway.yellowCards++; this.statsAway.redCards++; }
          cardLabel = `Second Yellow / Red — ${tackler.profile.name}`;
          this.addEvent('red', tackler.team, tackler.profile.name, 'Second yellow');
        } else {
          if (tackler.team === 'home') this.statsHome.yellowCards++;
          else this.statsAway.yellowCards++;
          cardLabel = `Yellow Card — ${tackler.profile.name}`;
          this.addEvent('yellow', tackler.team, tackler.profile.name);
        }
        this.pushAudio('card', 0.85);
      }

      this.addEvent('foul', tackler.team, tackler.profile.name, foul.isPenalty ? 'Penalty' : undefined);
      this.addedTimeMinutes = Math.min(6, this.addedTimeMinutes + 1);

      if (foul.isPenalty) {
        const attackDir = owner.team === 'home' ? 1 : -1;
        this.enterSetPiece('penalty', owner.team, { x: attackDir * (this.pitch.halfLength - this.pitch.penaltySpotDist), z: 0 }, cardLabel);
      } else {
        this.enterSetPiece('free_kick', owner.team, { x: owner.pos.x, z: owner.pos.z }, cardLabel);
      }
    }
  }

  private handleBallContact(player: PlayerState, ball: BallState, isKeeperSave: boolean, impactSpeed: number): void {
    // Check offside before awarding possession
    if (this.config.mode !== 'attract' && this.rules.checkOffsideOnTouch(player)) {
      if (player.team === 'home') this.statsHome.offsides++;
      else this.statsAway.offsides++;
      this.addEvent('offside', player.team, player.profile.name);
      this.enterSetPiece('free_kick', this.rules.opposite(player.team), {
        x: Math.max(-this.pitch.halfLength + 4, Math.min(this.pitch.halfLength - 4, player.pos.x)),
        z: Math.max(-this.pitch.halfWidth + 4, Math.min(this.pitch.halfWidth - 4, player.pos.z)),
      }, 'Offside');
      return;
    }

    // Track shot-on-target / save & pass completion
    if (this.lastPassTeam === player.team && this.simTime - this.lastPassTime < 3.5 && ball.lastTouchPlayerId !== player.id) {
      if (player.team === 'home') this.statsHome.passesCompleted++;
      else this.statsAway.passesCompleted++;
      this.lastPassTeam = null;
    }

    if (player.role === 'GK') {
      if (isKeeperSave || (this.lastShotTeam && this.lastShotTeam !== player.team && this.simTime - this.lastShotTime < 2.2)) {
        if (player.team === 'home') this.statsHome.saves++;
        else this.statsAway.saves++;
        if (this.lastShotTeam === 'home') this.statsHome.shotsOnTarget++;
        else if (this.lastShotTeam === 'away') this.statsAway.shotsOnTarget++;
        this.lastShotTeam = null;
        this.addEvent('save', player.team, player.profile.name);
        this.pushAudio('save', Math.min(1, impactSpeed / 24));
        this.crowdExcitement = Math.min(1, this.crowdExcitement + 0.42);

        // Hard shot -> realistic parry/deflection wide; moderate shot -> clean catch
        if (impactSpeed > 22.5) {
          const defendDir = player.team === 'home' ? -1 : 1;
          const outX = -defendDir * (6.5 + Math.min(6, (impactSpeed - 22) * 0.4));
          const outZ = (ball.pos.z >= player.pos.z ? 1 : -1) * (6 + impactSpeed * 0.18);
          ball.vel.x = outX;
          ball.vel.y = 3.2;
          ball.vel.z = outZ;
          ball.lastTouchTeam = player.team;
          ball.lastTouchPlayerId = player.id;
          ball.pickupCooldown = 0.25;
          return;
        }
      }
      // Clean catch
      this.ballCtrl.attachToPlayer(ball, player);
      player.gkHoldTimer = 1.45;
      player.action = 'gk_catch';
      player.actionDuration = 0.5;
      player.actionTimer = 0.5;
      if (this.isHumanTeam(player.team) && !this.config.playerLockedId) {
        this.setControlled(player.team === 'home' ? 1 : 2, player);
      }
      return;
    }

    // Outfield player control check (must be below chest height and not stunned)
    if (ball.pos.y <= 1.28 && player.stunTimer <= 0 && impactSpeed < 24) {
      this.ballCtrl.attachToPlayer(ball, player);
      if (this.isHumanTeam(player.team) && !this.config.playerLockedId) {
        this.setControlled(player.team === 'home' ? 1 : 2, player);
      }
    } else if (ball.pos.y > 1.28 && ball.pos.y <= 2.25) {
      // Airborne header deflection
      const attackDir = player.team === 'home' ? 1 : -1;
      ball.vel.x = attackDir * (9 + Math.min(7, impactSpeed * 0.35));
      ball.vel.y = 2.6;
      ball.vel.z = ball.vel.z * 0.4 + Math.sin(player.facing) * 3.5;
      ball.lastTouchTeam = player.team;
      ball.lastTouchPlayerId = player.id;
      ball.pickupCooldown = 0.22;
      this.playerCtrl.startJump(player);
      this.pushAudio('pass', 0.65);
    }
  }

  private onPassFired(passer: PlayerState, targetPlayerId: string | null): void {
    if (passer.team === 'home') this.statsHome.passesAttempted++;
    else this.statsAway.passesAttempted++;
    this.lastPassTeam = passer.team;
    this.lastPassTime = this.simTime;
    this.rules.captureOffsideSnapshot(passer, this.ball, this.players, this.config.format, false);

    // Smoothly pre-switch human controller to intended pass receiver if human team
    if (targetPlayerId && this.isHumanTeam(passer.team) && !this.config.playerLockedId) {
      const target = this.players.find((p) => p.id === targetPlayerId);
      if (target && !target.sentOff) {
        this.setControlled(passer.team === 'home' ? 1 : 2, target);
      }
    }
  }

  private recordShot(team: TeamSide): void {
    if (team === 'home') this.statsHome.shots++;
    else this.statsAway.shots++;
    this.lastShotTeam = team;
    this.lastShotTime = this.simTime;
  }

  private enterSetPiece(phase: MatchPhase, team: TeamSide, spot: Vec2, customBanner?: string): void {
    this.rules.clearOffside();
    this.phase = phase;
    this.restartTeam = team;
    this.setPieceSpot = { ...spot };
    const taker = this.rules.positionForSetPiece(phase, team, spot, this.players, this.ball, this.pitch);
    this.setPieceTakerId = taker?.id ?? null;
    this.setPieceAimAngle = taker ? taker.facing : (team === 'home' ? 0 : Math.PI);
    this.phaseTimer = this.isHumanTeam(team) ? 0.55 : 1.05;
    if (taker && this.isHumanTeam(team) && !this.config.playerLockedId) {
      this.setControlled(team === 'home' ? 1 : 2, taker);
    }
    const labels: Record<string, string> = {
      throw_in: 'Throw-In',
      goal_kick: 'Goal Kick',
      corner_kick: 'Corner Kick',
      free_kick: 'Free Kick',
      penalty: 'Penalty Kick',
      penalties_shootout: 'Penalty Shootout',
    };
    const teamName = team === 'home' ? this.config.homeTeam.name : this.config.awayTeam.name;
    this.showBanner(
      customBanner ?? labels[phase] ?? 'Restart',
      teamName,
      phase === 'penalty' ? 'danger' : customBanner?.includes('Card') ? 'warn' : 'neutral',
      2.0,
    );
    if (phase === 'free_kick' || phase === 'penalty') {
      this.pushAudio('whistle_short', 0.9);
    }
  }

  private handleGoal(concedingSide: TeamSide): void {
    const scoringSide = this.rules.opposite(concedingSide);
    if (this.shootoutActive) {
      this.pushAudio('goal', 1);
      this.recordShootoutKick(true);
      return;
    }

    if (this.config.mode === 'attract') {
      this.initKickoff(concedingSide, true);
      return;
    }

    if (scoringSide === 'home') {
      this.scoreHome++;
      this.statsHome.shotsOnTarget++;
    } else {
      this.scoreAway++;
      this.statsAway.shotsOnTarget++;
    }
    this.lastShotTeam = null;
    this.lastScorerTeam = scoringSide;
    const scorer = this.players.find((p) => p.id === this.ball.lastTouchPlayerId);
    const scorerName = scorer ? (scorer.team === scoringSide ? scorer.profile.name : `${scorer.profile.name} (OG)`) : 'Goal';
    const teamName = scoringSide === 'home' ? this.config.homeTeam.name : this.config.awayTeam.name;

    this.addEvent('goal', scoringSide, scorerName);
    this.showBanner('GOAL!', `${scorerName} · ${teamName}`, 'accent', 2.6);
    this.pushAudio('goal', 1.0);
    this.pushAudio('whistle_short', 0.7);
    this.crowdExcitement = 1.0;

    // Freeze replay ring buffer chronologically
    this.replaySnapshot = [];
    const start = (this.replayWriteIdx - this.replayCount + REPLAY_CAPACITY) % REPLAY_CAPACITY;
    for (let i = 0; i < this.replayCount; i++) {
      this.replaySnapshot.push(this.replayBuffer[(start + i) % REPLAY_CAPACITY]);
    }

    this.phase = 'goal_scored';
    this.phaseTimer = 2.4;
  }

  private resumeAfterGoal(): void {
    const conceding = this.lastScorerTeam ? this.rules.opposite(this.lastScorerTeam) : 'home';
    this.initKickoff(conceding, false);
  }

  private endHalf(): void {
    this.pushAudio('whistle_double', 0.95);
    this.rules.clearOffside();
    if (this.half === 1) {
      this.phase = 'halftime';
      this.phaseTimer = 3.2;
      this.addEvent('halftime');
      this.showBanner('Half-Time', `${this.config.homeTeam.shortName} ${this.scoreHome} – ${this.scoreAway} ${this.config.awayTeam.shortName}`, 'neutral', 3.2);
      return;
    }
    if (this.half === 2) {
      if (this.config.knockout && this.scoreHome === this.scoreAway) {
        this.phase = 'halftime';
        this.phaseTimer = 2.6;
        this.showBanner('Extra Time', 'Level after 90 minutes', 'accent', 2.6);
        return;
      }
      this.finishMatch();
      return;
    }
    if (this.half === 3) {
      this.phase = 'halftime';
      this.phaseTimer = 2.2;
      this.showBanner('Extra Time HT', `${this.scoreHome} – ${this.scoreAway}`, 'neutral', 2.2);
      return;
    }
    // End of 4th half (extra time 2nd half)
    if (this.scoreHome === this.scoreAway) {
      this.startPenaltyShootout();
    } else {
      this.finishMatch();
    }
  }

  private startNextHalf(): void {
    this.half = (this.half + 1) as 2 | 3 | 4;
    this.clockSeconds = 0;
    this.addedTimeMinutes = 0;
    // Slight halftime stamina recovery
    for (let i = 0; i < this.players.length; i++) {
      this.players[i].stamina = Math.min(100, this.players[i].stamina + 22);
    }
    this.initKickoff(this.half % 2 === 0 ? 'away' : 'home', false);
  }

  public startPenaltyShootout(): void {
    this.shootoutActive = true;
    this.shootoutHome = [];
    this.shootoutAway = [];
    this.shootoutTurn = 'home';
    this.queueNextShootoutKick();
  }

  private queueNextShootoutKick(): void {
    const team = this.shootoutTurn;
    const attackDir = team === 'home' ? 1 : -1;
    this.enterSetPiece('penalties_shootout', team, {
      x: attackDir * (this.pitch.halfLength - this.pitch.penaltySpotDist),
      z: 0,
    }, `Penalty Shootout · ${team === 'home' ? this.config.homeTeam.shortName : this.config.awayTeam.shortName}`);
  }

  private recordShootoutKick(scored: boolean): void {
    if (this.shootoutTurn === 'home') this.shootoutHome.push(scored);
    else this.shootoutAway.push(scored);

    const hGoals = this.shootoutHome.filter(Boolean).length;
    const aGoals = this.shootoutAway.filter(Boolean).length;
    const hTaken = this.shootoutHome.length;
    const aTaken = this.shootoutAway.length;

    const decided =
      (hTaken <= 5 && aTaken <= 5 && (hGoals > aGoals + (5 - aTaken) || aGoals > hGoals + (5 - hTaken))) ||
      (hTaken >= 5 && hTaken === aTaken && hGoals !== aGoals);

    if (decided) {
      if (hGoals > aGoals) this.scoreHome++;
      else this.scoreAway++;
      this.finishMatch();
      return;
    }

    this.shootoutTurn = this.rules.opposite(this.shootoutTurn);
    this.queueNextShootoutKick();
  }

  private finishMatch(): void {
    this.shootoutActive = false;
    this.phase = 'fulltime';
    this.addEvent('fulltime');
    this.pushAudio('whistle_long', 1.0);
    this.showBanner('Full-Time', `${this.config.homeTeam.shortName} ${this.scoreHome} – ${this.scoreAway} ${this.config.awayTeam.shortName}`, 'accent', 5);
    this.onMatchFinished?.();
  }

  private updateAutoSwitch(owner: PlayerState | null): void {
    if (this.config.mode === 'attract') return;
    if (owner && this.isHumanTeam(owner.team) && (!this.config.playerLockedId || owner.team === 'away')) {
      this.setControlled(owner.team === 'home' ? 1 : 2, owner);
    }
    // If defending and current controlled player is very far from ball (> 24m) while another is close (< 5m), assist-switch
    if (!this.config.playerLockedId && this.p1Id) {
      const cur = this.players.find((p) => p.id === this.p1Id);
      if (cur && !cur.hasBall) {
        const dCur = Math.hypot(cur.pos.x - this.ball.pos.x, cur.pos.z - this.ball.pos.z);
        if (dCur > 22) {
          const nearId = this.ai.findClosestChaserId(this.players, 'home', this.ball);
          if (nearId && nearId !== cur.id) {
            const near = this.players.find((p) => p.id === nearId);
            if (near && Math.hypot(near.pos.x - this.ball.pos.x, near.pos.z - this.ball.pos.z) < 7) {
              this.setControlled(1, near);
            }
          }
        }
      }
    }
  }

  public switchToBestDefender(slot: 1 | 2, team: TeamSide, currentId: string): void {
    const goalX = (team === 'home' ? -1 : 1) * this.pitch.halfLength;
    let best: PlayerState | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.team !== team || p.sentOff || p.role === 'GK' || p.id === currentId) continue;
      const distBall = Math.hypot(p.pos.x - this.ball.pos.x, p.pos.z - this.ball.pos.z);
      const goalSideBonus = Math.abs(p.pos.x - goalX) < Math.abs(this.ball.pos.x - goalX) ? -2.2 : 1.0;
      const score = distBall + goalSideBonus;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best) this.setControlled(slot, best);
  }

  public setControlled(slot: 1 | 2, player: PlayerState): void {
    const prevId = slot === 1 ? this.p1Id : this.p2Id;
    if (prevId === player.id) return;
    if (prevId) {
      const prev = this.players.find((p) => p.id === prevId);
      if (prev && prev.isControlledBy === slot) prev.isControlledBy = 0;
    }
    player.isControlledBy = slot;
    if (slot === 1) this.p1Id = player.id;
    else this.p2Id = player.id;
  }

  public makeSubstitution(team: TeamSide, outPlayerId: string, inBenchProfileId: string): boolean {
    const tactics = team === 'home' ? this.homeTactics : this.awayTactics;
    const bench = team === 'home' ? this.homeBench : this.awayBench;
    if (tactics.subsUsed >= tactics.maxSubs) return false;
    const outPlayer = this.players.find((p) => p.id === outPlayerId && p.team === team && !p.sentOff);
    const benchIdx = bench.findIndex((b) => b.id === inBenchProfileId);
    if (!outPlayer || benchIdx === -1) return false;

    const incoming = bench[benchIdx];
    const oldName = outPlayer.profile.name;
    bench.splice(benchIdx, 1, outPlayer.profile);
    outPlayer.profile = incoming;
    outPlayer.stamina = 100;
    outPlayer.yellowCards = 0;
    outPlayer.stunTimer = 0;
    tactics.subsUsed++;
    this.addEvent('sub', team, incoming.name, `for ${oldName}`);
    return true;
  }

  public updateTactics(team: TeamSide, patch: Partial<TeamTactics>): void {
    const target = team === 'home' ? this.homeTactics : this.awayTactics;
    Object.assign(target, patch);
    if (patch.formation) {
      const slots = FORMATIONS[patch.formation];
      if (slots) {
        this.players
          .filter((p) => p.team === team)
          .forEach((p) => {
            const slot = slots[Math.min(p.slotIndex, slots.length - 1)];
            p.role = slot.role;
          });
      }
    }
  }

  private recordReplayFrame(): void {
    let frame = this.replayBuffer[this.replayWriteIdx];
    if (!frame || frame.players.length !== this.players.length) {
      frame = {
        time: 0,
        ballPos: [0, 0, 0],
        ballSpin: [0, 0, 0],
        players: this.players.map(() => [0, 0, 0, 0, 'idle', 0]),
      };
      this.replayBuffer[this.replayWriteIdx] = frame;
    }
    frame.time = this.simTime;
    frame.ballPos[0] = this.ball.pos.x;
    frame.ballPos[1] = this.ball.pos.y;
    frame.ballPos[2] = this.ball.pos.z;
    frame.ballSpin[0] = this.ball.spin.x;
    frame.ballSpin[1] = this.ball.spin.y;
    frame.ballSpin[2] = this.ball.spin.z;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const slot = frame.players[i];
      slot[0] = p.pos.x;
      slot[1] = p.pos.y;
      slot[2] = p.pos.z;
      slot[3] = p.facing;
      slot[4] = p.action;
      slot[5] = p.stridePhase;
    }
    this.replayWriteIdx = (this.replayWriteIdx + 1) % REPLAY_CAPACITY;
    if (this.replayCount < REPLAY_CAPACITY) this.replayCount++;
  }

  public getActionLabelForPlayer(p: PlayerState | null): string {
    if (!p) return 'Watch';
    if (this.phase === 'penalty' || this.phase === 'penalties_shootout') return 'Hold OK: Shoot';
    if (this.phase === 'corner_kick' || this.phase === 'free_kick' || this.phase === 'goal_kick' || this.phase === 'throw_in' || this.phase === 'kickoff') {
      return 'OK: Take · Hold: Power';
    }
    if (p.hasBall) {
      const attackDir = p.team === 'home' ? 1 : -1;
      const distGoal = Math.hypot(attackDir * this.pitch.halfLength - p.pos.x, p.pos.z);
      const longAction = distGoal <= this.pitch.length * 0.36 ? 'Shoot' : 'Loft / Cross';
      return `OK: Pass · Hold: ${longAction}`;
    }
    return 'OK: Switch · Hold: Tackle';
  }

  public buildHUDSnapshot(fps: number, renderScale: number, qualityTier: 'low' | 'medium' | 'high'): HUDMatchSnapshot {
    const p1 = this.p1Id ? this.players.find((p) => p.id === this.p1Id) ?? null : null;
    const p2 = this.p2Id ? this.players.find((p) => p.id === this.p2Id) ?? null : null;
    const homeKit = this.getActiveKit('home');
    const awayKit = this.getActiveKit('away');

    return {
      phase: this.phase,
      half: this.half,
      displayMinute: this.getDisplayMinute(),
      addedTime: this.addedTimeMinutes,
      scoreHome: this.scoreHome,
      scoreAway: this.scoreAway,
      homeShort: this.config.homeTeam.shortName,
      awayShort: this.config.awayTeam.shortName,
      homeColor: homeKit.primary,
      awayColor: awayKit.primary,
      homeName: this.config.homeTeam.name,
      awayName: this.config.awayTeam.name,
      weather: this.config.weather,
      camera: this.activeCamera,
      preset: this.config.preset,
      format: this.config.format,
      restartTeam: this.restartTeam,
      bannerText: this.bannerText,
      bannerSubtext: this.bannerSubtext,
      bannerTone: this.bannerTone,
      p1PlayerName: p1 ? p1.profile.name : '',
      p1PlayerNumber: p1 ? p1.profile.number : 0,
      p1PlayerRole: p1 ? p1.role : 'ST',
      p1Stamina: p1 ? Math.round(p1.stamina) : 100,
      p1HasBall: p1 ? p1.hasBall : false,
      p1Power: this.lastInputP1.actionDown ? Math.min(1, Math.max(0, (this.lastInputP1.actionHoldTime - 0.14) / 0.72)) : 0,
      p1ActionLabel: this.getActionLabelForPlayer(p1),
      p2Active: this.config.localTwoPlayer && p2 !== null,
      p2PlayerName: p2 ? p2.profile.name : '',
      p2Stamina: p2 ? Math.round(p2.stamina) : 100,
      p2Power: this.lastInputP2.actionDown ? Math.min(1, Math.max(0, (this.lastInputP2.actionHoldTime - 0.14) / 0.72)) : 0,
      ballNormX: this.ball.pos.x / this.pitch.halfLength,
      ballNormZ: this.ball.pos.z / this.pitch.halfWidth,
      radarDots: this.players
        .filter((p) => !p.sentOff)
        .map((p) => ({
          x: p.pos.x / this.pitch.halfLength,
          z: p.pos.z / this.pitch.halfWidth,
          team: p.team,
          controlled: p.isControlledBy,
          hasBall: p.hasBall,
          gk: p.role === 'GK',
        })),
      statsHome: { ...this.statsHome },
      statsAway: { ...this.statsAway },
      events: this.events.slice(-12),
      shootoutHome: this.shootoutHome.slice(),
      shootoutAway: this.shootoutAway.slice(),
      fps: Math.round(fps),
      renderScale: Math.round(renderScale * 100) / 100,
      qualityTier,
      setPieceAimAngle: this.setPieceAimAngle,
    };
  }
}
