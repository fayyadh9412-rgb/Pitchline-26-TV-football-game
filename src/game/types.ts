export type TeamSide = 'home' | 'away';

export type WeatherType = 'sunny' | 'cloudy' | 'rainy' | 'night';

export type GameplayPreset = 'competitive' | 'authentic';

export type DifficultyLevel = 'amateur' | 'semi-pro' | 'professional' | 'world-class';

export type MatchFormat = '11v11' | '5v5';

export type CameraMode = 'broadcast' | 'dynamic' | 'tactical' | 'player' | 'replay';

export type GraphicsPreset = 'auto' | 'low' | 'medium' | 'high';

export type FormationId =
  | '4-3-3'
  | '4-4-2'
  | '4-2-3-1'
  | '3-5-2'
  | '5-3-2'
  | '1-2-1-1';

export type Mentality = 'defensive' | 'balanced' | 'attacking' | 'all-out';

export type PressingStyle = 'low-block' | 'balanced' | 'high-press';

export type PlayerRole = 'GK' | 'CB' | 'LB' | 'RB' | 'CDM' | 'CM' | 'CAM' | 'LW' | 'RW' | 'ST';

export type BallMotionState = 'stationary' | 'rolling' | 'bouncing' | 'flying';

export type PlayerActionState =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'sprint'
  | 'dribble'
  | 'kick'
  | 'pass'
  | 'tackle'
  | 'slide'
  | 'jump'
  | 'gk_dive_left'
  | 'gk_dive_right'
  | 'gk_catch'
  | 'celebrate'
  | 'disappointed'
  | 'stunned';

export type MatchPhase =
  | 'attract'
  | 'kickoff'
  | 'playing'
  | 'goal_scored'
  | 'goal_replay'
  | 'throw_in'
  | 'goal_kick'
  | 'corner_kick'
  | 'free_kick'
  | 'penalty'
  | 'halftime'
  | 'fulltime'
  | 'penalties_shootout';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface PitchDimensions {
  length: number; // X axis (-halfLength to +halfLength)
  width: number;  // Z axis (-halfWidth to +halfWidth)
  halfLength: number;
  halfWidth: number;
  goalWidth: number;
  goalHalfWidth: number;
  goalHeight: number;
  goalDepth: number;
  postRadius: number;
  penaltyLength: number;
  penaltyWidth: number;
  sixYardLength: number;
  sixYardWidth: number;
  penaltySpotDist: number;
  centerCircleRadius: number;
}

export const PITCH_11V11: PitchDimensions = {
  length: 105,
  width: 68,
  halfLength: 52.5,
  halfWidth: 34,
  goalWidth: 7.32,
  goalHalfWidth: 3.66,
  goalHeight: 2.44,
  goalDepth: 2.4,
  postRadius: 0.065,
  penaltyLength: 16.5,
  penaltyWidth: 40.32,
  sixYardLength: 5.5,
  sixYardWidth: 18.32,
  penaltySpotDist: 11,
  centerCircleRadius: 9.15,
};

export const PITCH_5V5: PitchDimensions = {
  length: 58,
  width: 36,
  halfLength: 29,
  halfWidth: 18,
  goalWidth: 5.6,
  goalHalfWidth: 2.8,
  goalHeight: 2.2,
  goalDepth: 1.9,
  postRadius: 0.06,
  penaltyLength: 10,
  penaltyWidth: 22,
  sixYardLength: 4,
  sixYardWidth: 12,
  penaltySpotDist: 7.5,
  centerCircleRadius: 5.5,
};

export const PHYSICS_CONSTANTS = {
  FIXED_DT: 1 / 60,
  SUBSTEPS: 3, // 180 Hz internal physics resolution for rock-solid CCD
  BALL_RADIUS: 0.11, // FIFA size 5 (22cm diameter)
  BALL_MASS: 0.43, // kg
  GRAVITY: 9.81, // m/s^2
  AIR_DENSITY: 1.225, // kg/m^3
  DRAG_COEFF: 0.25,
  MAGNUS_COEFF: 0.00055,
  RESTITUTION_DRY: 0.62,
  RESTITUTION_WET: 0.56,
  RESTITUTION_POST: 0.78,
  RESTITUTION_NET: 0.14,
  ROLL_FRICTION_DRY: 1.55,
  ROLL_FRICTION_WET: 0.92, // faster skid on wet turf
  GRASS_SLIDE_DECEL_DRY: 0.84,
  GRASS_SLIDE_DECEL_WET: 0.93,
  MAX_BALL_SPEED: 38.5, // ~138 km/h hard strike ceiling (prevents spikes)
  MAX_BALL_SPIN: 55, // rad/s
  MIN_BOUNCE_SPEED: 0.42, // eliminates infinite micro-bouncing
  SLEEP_SPEED: 0.06,
  PLAYER_RADIUS: 0.42,
  PLAYER_HEIGHT: 1.82,
  MAX_PLAYER_SPEED: 10.2,
  EPSILON: 1e-5,
} as const;

export interface KitColors {
  primary: string;
  secondary: string;
  shorts: string;
  socks: string;
  accent: string;
  pattern: 'solid' | 'stripes' | 'hoops' | 'sash' | 'half';
  gkPrimary: string;
  gkSecondary: string;
}

export interface PlayerProfile {
  id: string;
  name: string;
  number: number;
  role: PlayerRole;
  ovr: number;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  preferredFoot: 'left' | 'right';
  height: number; // meters (1.68 - 2.00)
  skinTone: string;
  hairColor: string;
  hairStyle: 0 | 1 | 2 | 3 | 4;
}

export interface TeamData {
  id: string;
  name: string;
  shortName: string; // 3 letters
  category: 'club' | 'international';
  confederation: string;
  stadium: string;
  rating: number;
  attack: number;
  midfield: number;
  defense: number;
  formation: FormationId;
  homeKit: KitColors;
  awayKit: KitColors;
  roster: PlayerProfile[]; // 11 starters + 5 subs = 16
}

export interface BallState {
  pos: Vec3;
  prevPos: Vec3;
  vel: Vec3;
  spin: Vec3; // angular velocity rad/s
  radius: number;
  motionState: BallMotionState;
  ownerId: string | null;
  lastTouchTeam: TeamSide | null;
  lastTouchPlayerId: string | null;
  lastKickTime: number;
  pickupCooldown: number; // prevents instant recapture by kicker
  inGoal: TeamSide | null; // which team's goal net the ball is inside
  netImpactStrength: number;
  netImpactPos: Vec3;
}

export interface PlayerState {
  id: string;
  profile: PlayerProfile;
  team: TeamSide;
  slotIndex: number;
  role: PlayerRole;
  pos: Vec3;
  prevPos: Vec3;
  vel: Vec3;
  facing: number; // radians; 0 = +X, PI/2 = +Z
  stamina: number; // 0..100
  balance: number; // 0..1
  action: PlayerActionState;
  actionTimer: number;
  actionDuration: number;
  actionFoot: 'left' | 'right';
  kickCooldown: number;
  tackleCooldown: number;
  stunTimer: number;
  hasBall: boolean;
  yellowCards: number;
  redCard: boolean;
  sentOff: boolean;
  isControlledBy: 0 | 1 | 2; // 0=AI, 1=P1 (remote/kb/pad0), 2=P2 (pad1/kb2)
  // AI scratchpad (no allocations)
  aiHomePos: Vec2;
  aiTargetPos: Vec2;
  aiNextThinkTime: number;
  aiIntent: 'hold' | 'chase' | 'press' | 'mark' | 'support' | 'run' | 'recover' | 'gk_guard' | 'gk_sweep';
  aiMarkTargetId: string | null;
  gkReactionTimer: number;
  gkDiveDir: number; // -1 left, +1 right, 0 none
  gkHoldTimer: number;
  // Presentation feedback
  stridePhase: number;
  speedNorm: number;
}

export interface TeamTactics {
  formation: FormationId;
  mentality: Mentality;
  pressing: PressingStyle;
  subsUsed: number;
  maxSubs: number;
}

export interface MatchStats {
  possessionTicks: number;
  shots: number;
  shotsOnTarget: number;
  passesAttempted: number;
  passesCompleted: number;
  tacklesWon: number;
  fouls: number;
  corners: number;
  offsides: number;
  yellowCards: number;
  redCards: number;
  saves: number;
}

export interface MatchEvent {
  id: number;
  minute: number;
  type: 'goal' | 'yellow' | 'red' | 'sub' | 'save' | 'post' | 'offside' | 'foul' | 'penalty' | 'whistle' | 'corner' | 'halftime' | 'fulltime';
  team?: TeamSide;
  playerName?: string;
  detail?: string;
  time: number;
}

export interface OffsideSnapshot {
  active: boolean;
  kickingTeam: TeamSide;
  offsideLineX: number;
  flaggedPlayerIds: Set<string>;
}

export interface MatchConfig {
  mode: 'quick' | 'rush' | 'career_manager' | 'career_player' | 'tournament' | 'world_cup' | 'challenge' | 'attract';
  format: MatchFormat;
  homeTeam: TeamData;
  awayTeam: TeamData;
  homeUseAwayKit?: boolean;
  awayUseAwayKit?: boolean;
  weather: WeatherType;
  difficulty: DifficultyLevel;
  preset: GameplayPreset;
  halfLengthSeconds: number; // e.g., 180s = 3 real min per 45 game min
  localTwoPlayer: boolean;
  playerLockedId?: string; // Player Career lock
  homeTactics?: Partial<TeamTactics>;
  awayTactics?: Partial<TeamTactics>;
  knockout?: boolean;
  challengeId?: string;
  initialScoreHome?: number;
  initialScoreAway?: number;
  startMinute?: number;
}

export interface ReplayFrame {
  time: number;
  ballPos: [number, number, number];
  ballSpin: [number, number, number];
  players: Array<[number, number, number, number, PlayerActionState, number]>; // x, y, z, facing, action, stridePhase
}

export interface GameSettings {
  graphics: GraphicsPreset;
  preset: GameplayPreset;
  difficulty: DifficultyLevel;
  camera: CameraMode;
  smartAssist: boolean;
  halfLengthSeconds: number;
  masterVolume: number;
  sfxVolume: number;
  crowdVolume: number;
  muted: boolean;
  showRadar: boolean;
  showControlsHint: boolean;
  showPerfOverlay: boolean;
}

export interface PlayerInputCommand {
  moveX: number; // -1..1 (world X right)
  moveZ: number; // -1..1 (world Z down-screen)
  sprint: boolean;
  actionDown: boolean;
  actionHoldTime: number; // seconds held
  shortPressTriggered: boolean;
  longPressReleased: boolean;
  longPressPower: number; // 0..1
  loftPassTriggered: boolean; // optional gamepad/kb shortcut
  throughBallTriggered: boolean; // optional gamepad/kb shortcut
  slideTackleTriggered: boolean; // optional gamepad/kb shortcut
}

export interface HUDMatchSnapshot {
  phase: MatchPhase;
  half: 1 | 2 | 3 | 4;
  displayMinute: number;
  addedTime: number;
  scoreHome: number;
  scoreAway: number;
  homeShort: string;
  awayShort: string;
  homeColor: string;
  awayColor: string;
  homeName: string;
  awayName: string;
  weather: WeatherType;
  camera: CameraMode;
  preset: GameplayPreset;
  format: MatchFormat;
  restartTeam: TeamSide | null;
  bannerText: string | null;
  bannerSubtext: string | null;
  bannerTone: 'accent' | 'neutral' | 'warn' | 'danger';
  p1PlayerName: string;
  p1PlayerNumber: number;
  p1PlayerRole: PlayerRole;
  p1Stamina: number;
  p1HasBall: boolean;
  p1Power: number; // 0..1
  p1ActionLabel: string;
  p1AiTakeover: boolean;
  p2Active: boolean;
  p2PlayerName: string;
  p2Stamina: number;
  p2Power: number;
  p2AiTakeover: boolean;
  ballNormX: number; // -1..1 for radar
  ballNormZ: number; // -1..1 for radar
  radarDots: Array<{ x: number; z: number; team: TeamSide; controlled: number; hasBall: boolean; gk: boolean }>;
  statsHome: MatchStats;
  statsAway: MatchStats;
  events: MatchEvent[];
  shootoutHome: Array<boolean | null>;
  shootoutAway: Array<boolean | null>;
  fps: number;
  renderScale: number;
  qualityTier: 'low' | 'medium' | 'high';
  setPieceAimAngle: number;
}

export interface FormationSlot {
  role: PlayerRole;
  nx: number; // 0.05 (own goal) to 0.90 (opponent box), flipped for away
  nz: number; // -0.45 (top wing) to +0.45 (bottom wing)
}

export const FORMATIONS: Record<FormationId, FormationSlot[]> = {
  '4-3-3': [
    { role: 'GK', nx: 0.04, nz: 0 },
    { role: 'LB', nx: 0.22, nz: -0.34 },
    { role: 'CB', nx: 0.19, nz: -0.12 },
    { role: 'CB', nx: 0.19, nz: 0.12 },
    { role: 'RB', nx: 0.22, nz: 0.34 },
    { role: 'CDM', nx: 0.36, nz: 0 },
    { role: 'CM', nx: 0.46, nz: -0.19 },
    { role: 'CM', nx: 0.46, nz: 0.19 },
    { role: 'LW', nx: 0.68, nz: -0.32 },
    { role: 'ST', nx: 0.72, nz: 0 },
    { role: 'RW', nx: 0.68, nz: 0.32 },
  ],
  '4-4-2': [
    { role: 'GK', nx: 0.04, nz: 0 },
    { role: 'LB', nx: 0.22, nz: -0.34 },
    { role: 'CB', nx: 0.19, nz: -0.12 },
    { role: 'CB', nx: 0.19, nz: 0.12 },
    { role: 'RB', nx: 0.22, nz: 0.34 },
    { role: 'LW', nx: 0.46, nz: -0.35 },
    { role: 'CM', nx: 0.42, nz: -0.12 },
    { role: 'CM', nx: 0.42, nz: 0.12 },
    { role: 'RW', nx: 0.46, nz: 0.35 },
    { role: 'ST', nx: 0.70, nz: -0.13 },
    { role: 'ST', nx: 0.70, nz: 0.13 },
  ],
  '4-2-3-1': [
    { role: 'GK', nx: 0.04, nz: 0 },
    { role: 'LB', nx: 0.22, nz: -0.34 },
    { role: 'CB', nx: 0.19, nz: -0.12 },
    { role: 'CB', nx: 0.19, nz: 0.12 },
    { role: 'RB', nx: 0.22, nz: 0.34 },
    { role: 'CDM', nx: 0.35, nz: -0.14 },
    { role: 'CDM', nx: 0.35, nz: 0.14 },
    { role: 'LW', nx: 0.56, nz: -0.31 },
    { role: 'CAM', nx: 0.56, nz: 0 },
    { role: 'RW', nx: 0.56, nz: 0.31 },
    { role: 'ST', nx: 0.73, nz: 0 },
  ],
  '3-5-2': [
    { role: 'GK', nx: 0.04, nz: 0 },
    { role: 'CB', nx: 0.19, nz: -0.24 },
    { role: 'CB', nx: 0.18, nz: 0 },
    { role: 'CB', nx: 0.19, nz: 0.24 },
    { role: 'LB', nx: 0.44, nz: -0.38 },
    { role: 'CDM', nx: 0.36, nz: 0 },
    { role: 'CM', nx: 0.46, nz: -0.15 },
    { role: 'CM', nx: 0.46, nz: 0.15 },
    { role: 'RB', nx: 0.44, nz: 0.38 },
    { role: 'ST', nx: 0.71, nz: -0.14 },
    { role: 'ST', nx: 0.71, nz: 0.14 },
  ],
  '5-3-2': [
    { role: 'GK', nx: 0.04, nz: 0 },
    { role: 'LB', nx: 0.25, nz: -0.38 },
    { role: 'CB', nx: 0.19, nz: -0.20 },
    { role: 'CB', nx: 0.18, nz: 0 },
    { role: 'CB', nx: 0.19, nz: 0.20 },
    { role: 'RB', nx: 0.25, nz: 0.38 },
    { role: 'CM', nx: 0.42, nz: -0.18 },
    { role: 'CDM', nx: 0.38, nz: 0 },
    { role: 'CM', nx: 0.42, nz: 0.18 },
    { role: 'ST', nx: 0.70, nz: -0.14 },
    { role: 'ST', nx: 0.70, nz: 0.14 },
  ],
  '1-2-1-1': [
    { role: 'GK', nx: 0.06, nz: 0 },
    { role: 'CB', nx: 0.26, nz: -0.22 },
    { role: 'CB', nx: 0.26, nz: 0.22 },
    { role: 'CM', nx: 0.48, nz: 0 },
    { role: 'ST', nx: 0.72, nz: 0 },
  ],
};

export function createEmptyStats(): MatchStats {
  return {
    possessionTicks: 0,
    shots: 0,
    shotsOnTarget: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    tacklesWon: 0,
    fouls: 0,
    corners: 0,
    offsides: 0,
    yellowCards: 0,
    redCards: 0,
    saves: 0,
  };
}

export function createNeutralInput(): PlayerInputCommand {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    actionDown: false,
    actionHoldTime: 0,
    shortPressTriggered: false,
    longPressReleased: false,
    longPressPower: 0,
    loftPassTriggered: false,
    throughBallTriggered: false,
    slideTackleTriggered: false,
  };
}
