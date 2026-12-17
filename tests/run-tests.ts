import { BallController } from '../src/game/core/BallController.ts';
import { GoalkeeperAI } from '../src/game/core/GoalkeeperAI.ts';
import { MatchEngine } from '../src/game/core/MatchEngine.ts';
import { MatchRulesManager } from '../src/game/core/MatchRulesManager.ts';
import {
  PhysicsSystem,
  createBall,
  resolvePlayerPlayerCollisions,
  sanitizeBall,
} from '../src/game/core/PhysicsSystem.ts';
import { PlayerController, createPlayerState } from '../src/game/core/PlayerController.ts';
import {
  BACK_DEBOUNCE_MS,
  LONG_PRESS_THRESHOLD_MS,
  RemoteInputManager,
} from '../src/game/input/RemoteInputManager.ts';
import {
  advanceManagerRound,
  applyPlayerCareerXP,
  createManagerCareer,
  createPlayerCareer,
  getNextManagerFixture,
} from '../src/game/modes/CareerManager.ts';
import { LIVE_CHALLENGES } from '../src/game/modes/Challenges.ts';
import {
  createKnockoutTournament,
  createWorldCup48,
  getNextUserTournamentMatch,
  recordTournamentUserResult,
} from '../src/game/modes/TournamentManager.ts';
import { buildPitchLinesGeometry } from '../src/game/rendering/StadiumBuilder.ts';
import { SAVE_KEY, SaveSystem, StorageAdapter } from '../src/game/storage/SaveSystem.ts';
import { CLUB_TEAMS, INTERNATIONAL_TEAMS } from '../src/game/teams.ts';
import {
  MatchConfig,
  PHYSICS_CONSTANTS,
  PITCH_11V11,
  PlayerProfile,
  createNeutralInput,
} from '../src/game/types.ts';
import { moveFocusIndex } from '../src/ui/UIManager.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${msg} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

function makeProfile(id: string, role: PlayerProfile['role'] = 'CM', ovr = 82): PlayerProfile {
  return {
    id,
    name: `Player ${id}`,
    number: 10,
    role,
    ovr,
    pace: ovr,
    shooting: ovr,
    passing: ovr,
    dribbling: ovr,
    defending: ovr,
    physical: ovr,
    preferredFoot: 'right',
    height: 1.82,
    skinTone: '#d8a47f',
    hairColor: '#1f1b18',
    hairStyle: 1,
  };
}

function makeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    mode: 'quick',
    format: '11v11',
    homeTeam: CLUB_TEAMS[0],
    awayTeam: CLUB_TEAMS[1],
    awayUseAwayKit: false,
    weather: 'sunny',
    difficulty: 'professional',
    preset: 'authentic',
    halfLengthSeconds: 60,
    localTwoPlayer: false,
    ...overrides,
  };
}

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

const DT = PHYSICS_CONSTANTS.FIXED_DT;
const R = PHYSICS_CONSTANTS.BALL_RADIUS;
const P = PITCH_11V11;

console.log('\nPitchline FC — Automated QA Suite\n');

// 1. Ball collision & trajectory stability
test('1. Ball gravity, ground contact, micro-bounce termination, and no floating/tunneling', () => {
  const phys = new PhysicsSystem();
  const ball = createBall();
  ball.pos.y = 5.0;
  ball.vel.y = 0;
  let bounces = 0;
  for (let i = 0; i < 420; i++) {
    phys.stepBall(ball, [], P, DT, false, {
      onGroundBounce: () => { bounces++; },
    });
    assert(ball.pos.y >= R - 1e-6, `Ball tunneled below ground: y=${ball.pos.y}`);
    assert(Number.isFinite(ball.pos.y) && Number.isFinite(ball.vel.y), 'Ball became NaN');
  }
  assert(bounces >= 2 && bounces < 30, `Expected finite bounce count, got ${bounces}`);
  assert(Math.abs(ball.pos.y - R) < 1e-4, `Ball still floating after settling: y=${ball.pos.y}`);
  assertEqual(ball.motionState, 'stationary', 'Ball should settle to stationary');
});

test('1b. Ball NaN recovery and velocity clamp', () => {
  const ball = createBall();
  ball.pos.x = Number.NaN;
  ball.vel.x = 250;
  ball.vel.y = 0;
  ball.vel.z = 0;
  ball.spin.y = Number.POSITIVE_INFINITY;
  sanitizeBall(ball, P);
  assertEqual(ball.pos.x, 0, 'NaN pos reset to 0');
  assertEqual(ball.spin.y, 0, 'Non-finite spin reset to 0');
  const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  assert(speed <= PHYSICS_CONSTANTS.MAX_BALL_SPEED + 1e-5, `Speed exceeded max clamp: ${speed}`);
});

test('1c. Dry vs wet grass rolling friction differs', () => {
  const phys = new PhysicsSystem();
  const dry = createBall();
  const wet = createBall();
  dry.vel.x = 18;
  wet.vel.x = 18;
  for (let i = 0; i < 90; i++) {
    phys.stepBall(dry, [], P, DT, false);
    phys.stepBall(wet, [], P, DT, true);
  }
  assert(Math.abs(wet.pos.x - dry.pos.x) > 0.25, `Expected dry/wet travel difference (dry=${dry.pos.x}, wet=${wet.pos.x})`);
});

test('1d. Magnus effect curves spinning airborne ball laterally', () => {
  const phys = new PhysicsSystem();
  const straight = createBall();
  const curved = createBall();
  straight.pos.y = 1.5;
  straight.vel = { x: 24, y: 4, z: 0 };
  curved.pos.y = 1.5;
  curved.vel = { x: 24, y: 4, z: 0 };
  curved.spin.y = 32;
  for (let i = 0; i < 45; i++) {
    phys.stepBall(straight, [], P, DT, false);
    phys.stepBall(curved, [], P, DT, false);
  }
  assert(Math.abs(straight.pos.z) < 0.05, 'Unspun ball should fly straight');
  assert(Math.abs(curved.pos.z) > 0.35, `Spinning ball should curve via Magnus (z=${curved.pos.z})`);
});

// 2. Post/crossbar CCD & exterior net blocking
test('2. High-speed shot (38 m/s) collides with goalpost via CCD and rebounds', () => {
  const phys = new PhysicsSystem();
  const ball = createBall();
  ball.pos = { x: P.halfLength - 2.0, y: 1.2, z: P.goalHalfWidth };
  ball.vel = { x: 38, y: 0, z: 0 };
  let postHits = 0;
  for (let i = 0; i < 20; i++) {
    phys.stepBall(ball, [], P, DT, false, {
      onPostHit: () => { postHits++; },
    });
  }
  assert(postHits >= 1, 'Expected goalpost collision callback on 38 m/s shot');
  assert(ball.vel.x < 0, `Ball should rebound toward pitch after hitting post front (vx=${ball.vel.x})`);
  assertEqual(ball.inGoal, null, 'Post hit must not register a goal');
});

test('2b. Exterior side and back nets block balls entering goal from outside', () => {
  const phys = new PhysicsSystem();
  // Side net attack
  const sideBall = createBall();
  sideBall.pos = { x: P.halfLength + 1.0, y: 1.0, z: P.goalHalfWidth + 0.9 };
  sideBall.vel = { x: 0, y: 0, z: -18 };
  for (let i = 0; i < 25; i++) phys.stepBall(sideBall, [], P, DT, false);
  assert(sideBall.pos.z >= P.goalHalfWidth + R - 0.02, `Side net penetrated: z=${sideBall.pos.z}`);
  assertEqual(sideBall.inGoal, null, 'Side net hit cannot score');

  // Back net attack from behind the goal
  const backBall = createBall();
  const backX = P.halfLength + P.goalDepth;
  backBall.pos = { x: backX + 0.8, y: 1.0, z: 0 };
  backBall.vel = { x: -16, y: 0, z: 0 };
  for (let i = 0; i < 25; i++) phys.stepBall(backBall, [], P, DT, false);
  assert(backBall.pos.x >= backX + R - 0.02, `Back net penetrated from behind: x=${backBall.pos.x}`);
  assertEqual(backBall.inGoal, null, 'Back net hit from behind cannot score');
});

// 3. Goal detection
test('3. Partial goal-line crossing does not score; full crossing triggers once and net contains ball', () => {
  const phys = new PhysicsSystem();
  const ball = createBall();
  ball.pos = { x: P.halfLength - 0.5, y: 0.9, z: 0 };
  ball.vel = { x: 14, y: 0, z: 0 };
  let goals = 0;
  let lastSide: string | null = null;

  for (let i = 0; i < 4; i++) {
    phys.stepBall(ball, [], P, DT, false, {
      onGoalCrossed: (s) => { goals++; lastSide = s; },
    });
    if (ball.pos.x - R < P.halfLength) {
      assertEqual(goals, 0, 'Goal fired before whole ball crossed the line');
    }
  }
  for (let i = 0; i < 40; i++) {
    phys.stepBall(ball, [], P, DT, false, {
      onGoalCrossed: (s) => { goals++; lastSide = s; },
    });
  }
  assertEqual(goals, 1, 'Goal should fire exactly once');
  assertEqual(lastSide, 'away', 'Away team should concede when ball enters +X goal');
  assert(ball.pos.x <= P.halfLength + P.goalDepth - R + 0.02, `Ball escaped back net: x=${ball.pos.x}`);
});

// 4. Player movement & collision
test('4. Player acceleration, sprint stamina drain, stacked separation, and apron bounds', () => {
  const ctrl = new PlayerController();
  const a = createPlayerState(makeProfile('a'), 'home', 1, 'CM', 0, 0);
  const b = createPlayerState(makeProfile('b'), 'away', 1, 'CM', 0, 0);
  resolvePlayerPlayerCollisions([a, b], P);
  const sep = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
  assert(sep >= PHYSICS_CONSTANTS.PLAYER_RADIUS * 2 - 1e-4, `Stacked players failed to separate: ${sep}`);

  const initialStamina = a.stamina;
  for (let i = 0; i < 120; i++) {
    ctrl.stepPlayer(a, 1, 0, true, 'authentic', DT, false);
  }
  assert(a.pos.x > 10, `Player failed to accelerate forward: x=${a.pos.x}`);
  assert(a.stamina < initialStamina, 'Sprinting should drain stamina');

  a.pos.x = 999;
  a.pos.z = -999;
  resolvePlayerPlayerCollisions([a], P);
  assert(a.pos.x <= P.halfLength + 3.6 + 1e-4, 'Player exceeded X apron bound');
  assert(a.pos.z >= -(P.halfWidth + 3.2) - 1e-4, 'Player exceeded Z apron bound');
});

// 5. Passing & shooting
test('5. Passing target selection, ground pass, shot velocity, and contextual long press', () => {
  const bc = new BallController();
  const ball = createBall();
  const passer = createPlayerState(makeProfile('p1'), 'home', 5, 'CM', 0, 0);
  const aligned = createPlayerState(makeProfile('p2'), 'home', 9, 'ST', 14, 1);
  const sideways = createPlayerState(makeProfile('p3'), 'home', 7, 'RW', 2, 18);
  const players = [passer, aligned, sideways];

  const picked = bc.findBestPassTarget(passer, players, 1, 0);
  assertEqual(picked?.id, aligned.id, 'Should pick teammate aligned with aim');

  bc.attachToPlayer(ball, passer);
  const passRes = bc.groundPass(ball, passer, players, 1, 0, 'authentic', 1, true);
  assertEqual(passRes.type, 'pass', 'Ground pass returns pass type');
  assert(ball.vel.x > 8, `Pass should move toward target (vx=${ball.vel.x})`);
  assertEqual(ball.ownerId, null, 'Pass releases ownership');

  // Contextual long press in own half -> loft; near opponent goal -> shot
  passer.pos = { x: -25, y: 0, z: 0 };
  bc.attachToPlayer(ball, passer);
  const deepRes = bc.contextualLongPress(ball, passer, players, P, 1, 0, 0.7, 'authentic', 2, true);
  assertEqual(deepRes.type, 'loft', 'Long press in own half should loft');

  passer.pos = { x: P.halfLength - 18, y: 0, z: 0 };
  bc.attachToPlayer(ball, passer);
  const shotRes = bc.contextualLongPress(ball, passer, players, P, 1, 0, 0.75, 'authentic', 3, true);
  assertEqual(shotRes.type, 'shot', 'Long press near goal should shoot');
  const shotSpeed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  assert(shotSpeed > 18 && shotSpeed <= PHYSICS_CONSTANTS.MAX_BALL_SPEED, `Shot speed out of range: ${shotSpeed}`);
  assert(ball.vel.x > 0, 'Home shot should travel toward +X goal');
});

// 6. Goalkeeper interaction
test('6. GoalkeeperAI reacts to incoming shot after delay without teleporting', () => {
  const gkAI = new GoalkeeperAI();
  const gk = createPlayerState(makeProfile('gk', 'GK', 88), 'away', 0, 'GK', P.halfLength - 1.1, 0);
  gk.facing = Math.PI;
  const ball = createBall();
  ball.pos = { x: P.halfLength - 16, y: 1.0, z: 2.1 };
  ball.vel = { x: 24, y: 0, z: 0 };

  let dived = false;
  const startZ = gk.pos.z;
  for (let i = 0; i < 20; i++) {
    const dec = gkAI.computeDecision(gk, ball, P, 'world-class', DT);
    assert(Math.abs(gk.pos.z - startZ) < 1e-6, 'computeDecision must not teleport GK');
    if (dec.dive !== 'none') {
      dived = true;
      break;
    }
  }
  assert(dived, 'GoalkeeperAI should trigger a dive on a fast angled shot after reaction delay');
});

test('6b. MatchEngine goalkeeper saves/catches incoming shot', () => {
  const engine = new MatchEngine(makeConfig({ mode: 'quick' }));
  engine.phase = 'playing';
  const awayGK = engine.players.find((p) => p.team === 'away' && p.role === 'GK')!;
  awayGK.pos = { x: P.halfLength - 1.5, y: 0, z: 0 };
  awayGK.vel = { x: 0, y: 0, z: 0 };
  awayGK.facing = Math.PI;
  // Move other players away so nobody intercepts first
  for (const p of engine.players) {
    if (p.id !== awayGK.id) p.pos = { x: -20, y: 0, z: p.slotIndex * 2 };
  }
  engine.ball.ownerId = null;
  engine.ball.pos = { x: P.halfLength - 3.5, y: 0.9, z: 0 };
  engine.ball.vel = { x: 16, y: 0, z: 0 };
  const neutral = createNeutralInput();
  for (let i = 0; i < 25; i++) engine.fixedStep(DT, neutral, neutral);
  assert(engine.statsAway.saves >= 1 || engine.ball.ownerId === awayGK.id, 'Goalkeeper should save or catch moderate shot straight at them');
});

// 7. Offside & foul detection
test('7. Offside flags ahead attacker in 11v11, exempts 5v5, own half, and goal kicks', () => {
  const rules = new MatchRulesManager();
  const ball = createBall();
  const passer = createPlayerState(makeProfile('hp'), 'home', 5, 'CM', 10, 0);
  const attacker = createPlayerState(makeProfile('ha'), 'home', 9, 'ST', 35, 0);
  const def = createPlayerState(makeProfile('ad'), 'away', 2, 'CB', 28, 0);
  const gk = createPlayerState(makeProfile('ag'), 'away', 0, 'GK', 49, 0);
  const players = [passer, attacker, def, gk];

  ball.pos = { x: 10, y: R, z: 0 };
  rules.captureOffsideSnapshot(passer, ball, players, '11v11', false);
  assertEqual(rules.checkOffsideOnTouch(attacker), true, 'Attacker past 2nd-last defender should be offside');

  // Exempt restart
  rules.captureOffsideSnapshot(passer, ball, players, '11v11', true);
  assertEqual(rules.checkOffsideOnTouch(attacker), false, 'Goal kick/throw-in restart must exempt offside');

  // 5v5 Rush exemption
  rules.captureOffsideSnapshot(passer, ball, players, '5v5', false);
  assertEqual(rules.checkOffsideOnTouch(attacker), false, '5v5 Rush must exempt offside');

  // Own half exemption
  passer.pos.x = -20;
  ball.pos.x = -20;
  attacker.pos.x = -5;
  def.pos.x = -12;
  rules.captureOffsideSnapshot(passer, ball, players, '11v11', false);
  assertEqual(rules.checkOffsideOnTouch(attacker), false, 'Attacker in own half cannot be offside');
});

test('7b. Tackle foul evaluation awards yellow, DOGSO red, and penalty inside box', () => {
  const rules = new MatchRulesManager();
  const tackler = createPlayerState(makeProfile('t'), 'away', 2, 'CB', P.halfLength - 10, 0);
  const victim = createPlayerState(makeProfile('v'), 'home', 9, 'ST', P.halfLength - 9.5, 0);
  const gk = createPlayerState(makeProfile('g', 'GK'), 'away', 0, 'GK', P.halfLength - 1, 0);
  const otherDef = createPlayerState(makeProfile('d2'), 'away', 3, 'CB', P.halfLength - 5, 2);
  tackler.vel.x = 8;

  const clean = rules.evaluateTackleFoul(tackler, victim, true, true, P, [tackler, victim, gk, otherDef]);
  assertEqual(clean.isFoul, false, 'Clean tackle is not a foul');

  const slideBox = rules.evaluateTackleFoul(tackler, victim, true, false, P, [tackler, victim, gk, otherDef]);
  assertEqual(slideBox.isFoul, true, 'Missed slide tackle is a foul');
  assertEqual(slideBox.isPenalty, true, 'Foul inside penalty area awards penalty');
  assertEqual(slideBox.card, 'yellow', 'Reckless slide with cover awards yellow');

  const dogso = rules.evaluateTackleFoul(tackler, victim, true, false, P, [tackler, victim, gk]);
  assertEqual(dogso.card, 'red', 'Last-man slide tackle awards straight red');
});

// 8. Remote button handling (Xiaomi Mi TV Stick)
test('8. RemoteInputManager short/long press, repeat suppression, BACK debounce, context guard, focus reset', () => {
  let now = 1000;
  let backCount = 0;
  const mgr = new RemoteInputManager(() => now);
  mgr.setCallbacks({ onBack: () => { backCount++; } });

  // Context switch menu -> match activates 180ms guard
  mgr.setContext('match');
  mgr.handleButtonDown('CENTER');
  now += 60;
  mgr.handleButtonUp('CENTER');
  assertEqual(mgr.pollMatchInputs().p1.shortPressTriggered, false, 'Context guard must block leaked menu OK press');

  // After guard: short press (< 220ms)
  now += 300;
  mgr.handleButtonDown('CENTER');
  now += 90;
  mgr.handleButtonUp('CENTER');
  const shortPoll = mgr.pollMatchInputs().p1;
  assertEqual(shortPoll.shortPressTriggered, true, 'Short press should trigger');
  assertEqual(mgr.pollMatchInputs().p1.shortPressTriggered, false, 'Short press must be consumed once');

  // Long press (>= 220ms) with Android key-repeat events ignored
  now += 200;
  mgr.handleButtonDown('CENTER', false);
  now += 150;
  mgr.handleButtonDown('CENTER', true);
  now += LONG_PRESS_THRESHOLD_MS + 100;
  mgr.handleButtonDown('CENTER', true);
  mgr.handleButtonUp('CENTER');
  const longPoll = mgr.pollMatchInputs().p1;
  assertEqual(longPoll.longPressReleased, true, 'Long press should fire on release');
  assert(longPoll.longPressPower >= 0.25 && longPoll.longPressPower <= 1, `Invalid long press power: ${longPoll.longPressPower}`);

  // BACK debounce and repeat suppression
  mgr.handleButtonDown('BACK', false);
  mgr.handleButtonDown('BACK', true);
  mgr.handleButtonUp('BACK');
  now += 50;
  mgr.handleButtonDown('BACK', false);
  mgr.handleButtonUp('BACK');
  assertEqual(backCount, 1, 'BACK repeat and rapid double-tap must be suppressed');
  now += BACK_DEBOUNCE_MS + 10;
  mgr.handleButtonDown('BACK', false);
  assertEqual(backCount, 2, 'BACK allowed after debounce window');

  // Focus loss clears held buttons
  mgr.handleButtonDown('RIGHT');
  assertEqual(mgr.isHeld('RIGHT'), true, 'RIGHT should be held');
  mgr.clearAll();
  assertEqual(mgr.isHeld('RIGHT'), false, 'clearAll must release all held buttons');
});

// 9. Menu focus navigation
test('9. moveFocusIndex handles empty list, grid movement, and wrapping', () => {
  assertEqual(moveFocusIndex(0, 0, 3, 'RIGHT'), -1, 'Empty list returns -1');
  assertEqual(moveFocusIndex(0, 6, 3, 'RIGHT'), 1, 'Move right inside row');
  assertEqual(moveFocusIndex(2, 6, 3, 'RIGHT'), 0, 'Wrap right to row start');
  assertEqual(moveFocusIndex(0, 6, 3, 'LEFT'), 2, 'Wrap left to row end');
  assertEqual(moveFocusIndex(1, 6, 3, 'DOWN'), 4, 'Move down one row');
  assertEqual(moveFocusIndex(4, 6, 3, 'DOWN'), 1, 'Wrap down to top row');
  assertEqual(moveFocusIndex(1, 6, 3, 'UP'), 4, 'Wrap up to bottom row');
});

// 10. Match state transitions, substitutions, modes & tournaments
test('10. MatchEngine spawn counts, kickoff -> playing -> halftime -> fulltime, shootout kick #1, and substitution', () => {
  const rush = new MatchEngine(makeConfig({ format: '5v5', mode: 'rush' }));
  assertEqual(rush.players.length, 10, '5v5 Rush spawns 10 players');

  let finishedCalled = 0;
  const eng = new MatchEngine(makeConfig({ format: '11v11', halfLengthSeconds: 5 }), () => { finishedCalled++; });
  assertEqual(eng.players.length, 22, '11v11 spawns 22 players');
  assertEqual(eng.phase, 'kickoff', 'Starts in kickoff');

  // Substitution
  const out = eng.players.find((p) => p.team === 'home' && p.role !== 'GK')!;
  const benchIn = eng.homeBench[0];
  const subOk = eng.makeSubstitution('home', out.id, benchIn.id);
  assertEqual(subOk, true, 'Valid substitution should succeed');
  assertEqual(eng.homeTactics.subsUsed, 1, 'subsUsed increments');
  assertEqual(out.profile.id, benchIn.id, 'Player profile swapped to incoming sub');

  // Step through kickoff via short press after timer
  const neutral = createNeutralInput();
  for (let i = 0; i < 40; i++) eng.fixedStep(DT, neutral, neutral);
  eng.fixedStep(DT, { ...neutral, shortPressTriggered: true }, neutral);
  assertEqual(eng.phase, 'playing', 'Kickoff transitions to playing');

  // Force clock to end of half 1 -> halftime
  eng.clockSeconds = eng.config.halfLengthSeconds + 20;
  eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.phase, 'halftime', 'End of half 1 transitions to halftime');

  // Skip halftime -> half 2 kickoff -> playing -> fulltime
  eng.fixedStep(DT, { ...neutral, shortPressTriggered: true }, neutral);
  assertEqual(eng.half, 2, 'Advances to half 2');
  eng.phase = 'playing';
  eng.clockSeconds = eng.config.halfLengthSeconds + 20;
  eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.phase, 'fulltime', 'End of half 2 transitions to fulltime');
  assertEqual(finishedCalled, 1, 'onMatchFinished callback invoked once');

  // Penalty shootout kick #1 resolves cleanly (shootoutActive fix)
  const ko = new MatchEngine(makeConfig({ knockout: true }));
  ko.startPenaltyShootout();
  assertEqual(ko.shootoutActive, true, 'Shootout marked active');
  assertEqual(ko.phase, 'penalties_shootout', 'Enters penalties_shootout');
  for (let i = 0; i < 50; i++) ko.fixedStep(DT, neutral, neutral);
  ko.fixedStep(DT, { ...neutral, longPressReleased: true, longPressPower: 0.7 }, neutral);
  for (let i = 0; i < 200 && ko.shootoutHome.length === 0; i++) {
    ko.fixedStep(DT, neutral, neutral);
  }
  assertEqual(ko.shootoutHome.length, 1, 'First shootout kick must be recorded in shootoutHome');
});

test('10b. World Championship (48 teams, 12 groups) and Knockout Cup advance to champion', () => {
  assertEqual(INTERNATIONAL_TEAMS.length, 48, 'Exactly 48 international teams');
  const userId = INTERNATIONAL_TEAMS[0].id;
  let wc = createWorldCup48(userId);
  assertEqual(wc.groups.length, 12, '48-team World Cup has 12 groups');
  const seen = new Set<string>();
  for (const g of wc.groups) {
    assertEqual(g.rows.length, 4, `Group ${g.name} has 4 teams`);
    for (const r of g.rows) seen.add(r.teamId);
  }
  assertEqual(seen.size, 48, 'All 48 teams in World Cup are unique');

  // Win every match through group stage + R32 -> Final
  let guard = 0;
  while (wc.stage !== 'finished' && guard < 15) {
    const next = getNextUserTournamentMatch(wc);
    assert(next !== null, `Expected next WC match in stage ${wc.stage}`);
    wc = recordTournamentUserResult(wc, next.homeId === userId ? 3 : 0, next.awayId === userId ? 3 : 0);
    guard++;
  }
  assertEqual(wc.stage, 'finished', 'World Cup completes');
  assertEqual(wc.championId, userId, 'Winning every match crowns user World Champion');

  let cup = createKnockoutTournament(CLUB_TEAMS[0].id, 8);
  assertEqual(cup.stage, 'knockout', 'Knockout Cup starts in knockout stage');
  const nm = getNextUserTournamentMatch(cup);
  assert(nm !== null, 'Knockout Cup has opening fixture');
  cup = recordTournamentUserResult(cup, nm.homeId === CLUB_TEAMS[0].id ? 2 : 0, nm.awayId === CLUB_TEAMS[0].id ? 2 : 0);
  assert(cup.bracket.some((b) => b.winnerId === CLUB_TEAMS[0].id), 'User win recorded in bracket');
});

test('10c. Manager Career, Player Career XP leveling, and Live Challenges', () => {
  let mc = createManagerCareer(CLUB_TEAMS[0].id, 'Coach');
  assertEqual(mc.currentRound, 0, 'Manager career starts at round index 0');
  const fix = getNextManagerFixture(mc);
  assert(fix !== null, 'Manager career generates opening fixture');
  mc = advanceManagerRound(mc, fix.homeId === mc.clubId ? 2 : 0, fix.awayId === mc.clubId ? 2 : 0);
  assertEqual(mc.currentRound, 1, 'Manager career advances round');
  const row = mc.table.find((r) => r.teamId === mc.clubId)!;
  assertEqual(row.points, 3, 'Winning opening fixture awards 3 points');

  let pc = createPlayerCareer(CLUB_TEAMS[0].id, 'finisher', 'Test Pro', 9);
  const startLvl = pc.level;
  let leveled = false;
  for (let i = 0; i < 6; i++) {
    const res = applyPlayerCareerXP(pc, 2, true, false);
    pc = res.updated;
    if (res.leveledUp) leveled = true;
  }
  assert(leveled && pc.level > startLvl, 'Player career XP should level up pro');
  assert(LIVE_CHALLENGES.length >= 4, 'At least 4 curated Live Challenges');
});

// 11. Save/load & headless performance stress test
test('11. SaveSystem round-trip, corrupt JSON recovery, and reset', () => {
  const storage = createMemoryStorage();
  const sys = new SaveSystem(storage);
  const data = sys.load();
  data.settings.difficulty = 'world-class';
  data.settings.muted = true;
  assertEqual(sys.save(data), true, 'Save writes cleanly');

  const reloaded = sys.load();
  assertEqual(reloaded.settings.difficulty, 'world-class', 'Reload preserves difficulty');
  assertEqual(reloaded.settings.muted, true, 'Reload preserves muted');

  storage.setItem(SAVE_KEY, '{corrupt json!!!');
  const recovered = sys.load();
  assertEqual(recovered.settings.difficulty, 'semi-pro', 'Corrupt JSON falls back to defaults');

  const reset = sys.reset();
  assertEqual(reset.settings.muted, false, 'Reset restores default settings');
});

test('11b. 600-tick (~10s) headless 11v11 stress simulation stays finite and bounded', () => {
  const engine = new MatchEngine(makeConfig({ mode: 'attract', weather: 'rainy' }));
  const neutral = createNeutralInput();
  const t0 = Date.now();
  for (let i = 0; i < 600; i++) {
    engine.fixedStep(DT, neutral, neutral);
    assert(Number.isFinite(engine.ball.pos.x) && Number.isFinite(engine.ball.pos.y) && Number.isFinite(engine.ball.pos.z), `Ball NaN at tick ${i}`);
    assert(engine.ball.pos.y >= R - 1e-4, `Ball below ground at tick ${i}`);
    for (const p of engine.players) {
      assert(Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z), `Player NaN at tick ${i}`);
      assert(Math.abs(p.pos.x) <= P.halfLength + 4, `Player X out of bounds at tick ${i}`);
      assert(Math.abs(p.pos.z) <= P.halfWidth + 4, `Player Z out of bounds at tick ${i}`);
    }
  }
  const elapsedMs = Date.now() - t0;
  assert(elapsedMs < 4000, `600 headless ticks took too long: ${elapsedMs}ms`);
});

// 12. Post-goal kickoff & set-piece prevPos reset + P1 controller retention
test('12. Kickoff after goal syncs ball.prevPos to center spot and keeps a valid P1 controller', () => {
  const eng = new MatchEngine(makeConfig({ format: '11v11' }));
  const neutral = createNeutralInput();
  // Simulate a goal inside away net
  eng.phase = 'playing';
  eng.ball.ownerId = null;
  eng.ball.pos.x = P.halfLength - 0.1;
  eng.ball.pos.y = 1.0;
  eng.ball.pos.z = 0;
  eng.ball.prevPos.x = P.halfLength - 0.5;
  eng.ball.vel.x = 18;
  eng.ball.vel.y = 0;
  eng.ball.vel.z = 0;
  eng.ball.lastTouchTeam = 'home';

  for (let i = 0; i < 10 && eng.phase === 'playing'; i++) {
    eng.fixedStep(DT, neutral, neutral);
  }
  assertEqual(eng.phase, 'goal_scored', 'Ball crossing goal line triggers goal_scored');

  // Skip celebration to trigger away kickoff
  eng.fixedStep(DT, { ...neutral, shortPressTriggered: true }, neutral);
  assertEqual(eng.phase, 'kickoff', 'Transitions to post-goal kickoff');
  assertEqual(eng.restartTeam, 'away', 'Conceding away team takes kickoff');
  assert(Math.hypot(eng.ball.pos.x, eng.ball.pos.z) < 1e-4, 'Ball is at center spot');
  assert(
    Math.hypot(eng.ball.prevPos.x - eng.ball.pos.x, eng.ball.prevPos.y - eng.ball.pos.y, eng.ball.prevPos.z - eng.ball.pos.z) < 1e-4,
    `ball.prevPos must match ball.pos on kickoff (no goal-to-center bounce); got prevPos=(${eng.ball.prevPos.x}, ${eng.ball.prevPos.z})`,
  );

  // Stay synced across waiting ticks
  for (let i = 0; i < 20; i++) {
    eng.fixedStep(DT, neutral, neutral);
    assert(
      Math.hypot(eng.ball.prevPos.x - eng.ball.pos.x, eng.ball.prevPos.z - eng.ball.pos.z) < 1e-4,
      `ball.prevPos drifted during kickoff wait tick ${i}`,
    );
  }

  // P1 must still have an active controlled home outfield player when away kicks off
  const p1Players = eng.players.filter((p) => p.isControlledBy === 1);
  assertEqual(p1Players.length, 1, 'Exactly one player must remain marked isControlledBy === 1');
  assertEqual(p1Players[0].team, 'home', 'P1 controlled player must be on home team');
  assert(p1Players[0].role !== 'GK', 'P1 controlled player on defending kickoff must be outfield');
  assertEqual(p1Players[0].id, eng.p1Id, 'p1Id matches controlled player');
});

// 13. Goal-kick defender lane clearance, clean exit, and parry stale-rebound prevention
test('13. Goal kick clears own defenders from lane, exits cleanly, and parry velocity is not reversed', () => {
  const eng = new MatchEngine(makeConfig({ format: '11v11' }));
  const neutral = createNeutralInput();
  // Send ball behind home goal line (touched by away) -> home goal kick
  eng.phase = 'playing';
  const homeGK = eng.players.find((p) => p.team === 'home' && p.role === 'GK')!;
  // Deliberately crowd a home CB right in front of the six-yard spot
  const homeCB = eng.players.find((p) => p.team === 'home' && p.role === 'CB')!;
  homeCB.pos.x = -P.halfLength + P.sixYardLength + 1.2;
  homeCB.pos.z = 3.2;

  eng.ball.ownerId = null;
  eng.ball.pos.x = -P.halfLength - 0.5;
  eng.ball.pos.y = 0.5;
  eng.ball.pos.z = 10;
  eng.ball.prevPos.x = -P.halfLength - 0.2;
  eng.ball.vel.x = -5;
  eng.ball.lastTouchTeam = 'away';

  eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.phase, 'goal_kick', 'Should award home goal kick');
  assertEqual(eng.restartTeam, 'home', 'Home takes the goal kick');
  assertEqual(eng.setPieceTakerId, homeGK.id, 'Goalkeeper must be the goal-kick taker');
  assert(
    Math.hypot(eng.ball.prevPos.x - eng.ball.pos.x, eng.ball.prevPos.z - eng.ball.pos.z) < 1e-4,
    'Goal kick resets ball.prevPos to set-piece spot',
  );

  // Every non-taker teammate must be at least 7m clear of the goal-kick spot
  for (const p of eng.players) {
    if (p.id === homeGK.id) continue;
    if (p.team === 'home') {
      const d = Math.hypot(p.pos.x - eng.setPieceSpot.x, p.pos.z - eng.setPieceSpot.z);
      assert(d >= 7.0, `Home ${p.role} too close to goal-kick spot (${d.toFixed(2)}m)`);
    } else if (p.role !== 'GK') {
      const distGoal = p.pos.x - (-P.halfLength);
      assert(distGoal >= P.penaltyLength + 1.8, `Away ${p.role} must be outside penalty box (${distGoal.toFixed(2)}m)`);
    }
  }

  // Wait timer out, then take a long goal kick
  for (let i = 0; i < 40; i++) eng.fixedStep(DT, neutral, neutral);
  eng.fixedStep(DT, { ...neutral, longPressReleased: true, longPressPower: 0.7 }, neutral);
  assertEqual(eng.phase, 'playing', 'Goal kick transitions to playing');
  assert(
    Math.hypot(eng.ball.prevPos.x - eng.ball.pos.x, eng.ball.prevPos.z - eng.ball.pos.z) < 1e-4,
    'ball.prevPos synced immediately on goal-kick release',
  );
  // Advance 0.5s: ball must travel well upfield without bouncing back to GK
  for (let i = 0; i < 30; i++) eng.fixedStep(DT, neutral, neutral);
  assert(eng.ball.pos.x > eng.setPieceSpot.x + 8, `Goal kick should travel upfield, stuck at x=${eng.ball.pos.x.toFixed(2)}`);
  assert(eng.ball.ownerId !== homeGK.id, 'Goal kick must not bounce back into GK hands');
  assert(eng.p1Id !== homeGK.id, 'P1 controller should switch off GK after goal kick');

  // Verify PhysicsSystem does NOT overwrite a GK parry velocity with stale rebound
  const phys = new PhysicsSystem();
  const ball = createBall();
  const gk = createPlayerState(CLUB_TEAMS[0].roster[0], 'away', 0, 'GK', 50, 0);
  gk.facing = Math.PI;
  ball.pos.x = 50 - (PHYSICS_CONSTANTS.PLAYER_RADIUS + 0.16 + R) + 0.02;
  ball.pos.y = 1.0;
  ball.pos.z = 0;
  ball.vel.x = 30;
  ball.vel.y = 0;
  ball.vel.z = 0;
  ball.lastTouchTeam = 'home';
  phys.stepBall(ball, [gk], P, DT, false, {
    onPlayerBallContact: (p, b) => {
      b.vel.x = -10;
      b.vel.y = 3.2;
      b.vel.z = 11;
      b.lastTouchTeam = p.team;
      b.lastTouchPlayerId = p.id;
      b.pickupCooldown = 0.25;
    },
  });
  // If stale rebound ran, vel.x would have been blasted to ~-50 instead of staying near -10
  assert(ball.vel.x < -6 && ball.vel.x > -14, `Parry vel.x should not be corrupted by stale rebound (got ${ball.vel.x.toFixed(2)})`);
  assert(ball.vel.z > 8, `Parry vel.z should deflect wide (got ${ball.vel.z.toFixed(2)})`);
});

// 14. Throw-in aimed outward still enters the pitch cleanly (no infinite throw-in loop)
test('14. Throw-in aimed outward clamps inward and stays in play', () => {
  const eng = new MatchEngine(makeConfig({ format: '11v11' }));
  const neutral = createNeutralInput();
  eng.phase = 'playing';
  eng.ball.ownerId = null;
  eng.ball.pos.x = 12;
  eng.ball.pos.y = 0.3;
  eng.ball.pos.z = P.halfWidth + 0.4;
  eng.ball.lastTouchTeam = 'away';
  eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.phase, 'throw_in', 'Should trigger throw-in');
  assertEqual(eng.restartTeam, 'home', 'Home takes throw-in');

  // Wait timer while holding DOWN (outward toward +Z) and release throw
  for (let i = 0; i < 40; i++) eng.fixedStep(DT, { ...neutral, moveZ: 1 }, neutral);
  eng.fixedStep(DT, { ...neutral, moveZ: 1, shortPressTriggered: true }, neutral);
  assertEqual(eng.phase, 'playing', 'Throw-in transitions to playing');
  assert(eng.ball.vel.z < -2, `Throw-in must launch inward (-Z), got vz=${eng.ball.vel.z.toFixed(2)}`);
  assert(Math.abs(eng.ball.pos.z) < P.halfWidth - R, 'Throw-in release position must be strictly inside pitch');
  for (let i = 0; i < 15; i++) eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.phase, 'playing', 'Throw-in must remain in play without immediate re-throw loop');
});

// 15. 3-second idle AI takeover engages, pauses during goal_scored, takes set pieces, and yields on any input
test('15. Idle AI takeover engages at 3.0s, pauses on celebrations, takes set pieces, and releases on input', () => {
  const eng = new MatchEngine(makeConfig({ format: '11v11' }));
  const neutral = createNeutralInput();

  // During goal_scored, idle timer must NOT advance
  eng.phase = 'goal_scored';
  eng.phaseTimer = 10;
  for (let i = 0; i < 240; i++) eng.fixedStep(DT, neutral, neutral); // 4 seconds
  assertEqual(eng.p1AiTakeover, false, 'Idle takeover must not engage during goal_scored');
  assert(eng.p1IdleTimer < 0.01, 'Idle timer must stay paused during goal_scored');

  // Return to home kickoff: after 2.5s still human; after 3.1s AI takes over and executes kickoff
  eng.initKickoff('home', false);
  for (let i = 0; i < 150; i++) eng.fixedStep(DT, neutral, neutral); // 2.5s
  assertEqual(eng.p1AiTakeover, false, 'AI takeover should not engage before 3.0s');
  assertEqual(eng.phase, 'kickoff', 'Home kickoff waits for human before 3.0s');

  for (let i = 0; i < 40; i++) eng.fixedStep(DT, neutral, neutral); // +0.67s -> 3.17s
  assertEqual(eng.p1AiTakeover, true, 'AI takeover must engage after 3.0s idle');
  assertEqual(eng.phase, 'playing', 'AI takeover automatically takes the pending home kickoff');
  const hudAi = eng.buildHUDSnapshot(60, 1, 'medium');
  assertEqual(hudAi.p1AiTakeover, true, 'HUD snapshot reports p1AiTakeover = true');

  // Any input immediately returns control to the human
  eng.fixedStep(DT, { ...neutral, moveX: 0.8 }, neutral);
  assertEqual(eng.p1AiTakeover, false, 'D-pad input immediately disables AI takeover');
  assertEqual(eng.p1IdleTimer, 0, 'Idle timer resets to 0 on input');

  // If already in AI takeover when a goal happens, stay in AI takeover until input is pressed
  for (let i = 0; i < 190; i++) eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.p1AiTakeover, true, 'AI takeover re-engages after 3.0s idle');
  eng.phase = 'goal_scored';
  eng.phaseTimer = 5;
  for (let i = 0; i < 30; i++) eng.fixedStep(DT, neutral, neutral);
  assertEqual(eng.p1AiTakeover, true, 'Existing AI takeover persists through goal_scored');
});

// 16. Holding OK while defending auto-chases opposing ball carrier, steals ball, and releasing OK does not kick it away
test('16. Hold OK on defense auto-chases, steals possession, and suppresses kick on release', () => {
  const eng = new MatchEngine(makeConfig({ format: '11v11' }));
  const neutral = createNeutralInput();
  eng.phase = 'playing';

  const defender = eng.players.find((p) => p.team === 'home' && p.role === 'CB')!;
  const attacker = eng.players.find((p) => p.team === 'away' && p.role === 'ST')!;
  // Clear other players away from center duel
  for (const p of eng.players) {
    if (p.id !== defender.id && p.id !== attacker.id && p.role !== 'GK') {
      p.pos.x = p.team === 'home' ? -35 : 35;
      p.pos.z = (p.slotIndex - 5) * 4;
      p.prevPos.x = p.pos.x;
      p.prevPos.z = p.pos.z;
    }
  }
  defender.pos.x = -3.8;
  defender.pos.z = 0;
  defender.prevPos.x = -3.8;
  defender.prevPos.z = 0;
  defender.profile = { ...defender.profile, defending: 95, pace: 92 };
  attacker.pos.x = 0.8;
  attacker.pos.z = 0;
  attacker.prevPos.x = 0.8;
  attacker.prevPos.z = 0;
  attacker.facing = Math.PI;
  attacker.profile = { ...attacker.profile, pace: 50, dribbling: 50 };

  eng.setControlled(1, defender);
  eng.ballCtrl.attachToPlayer(eng.ball, attacker, eng.players);

  // While holding OK on defense (even fully held), power must stay 0 and releasing at ~2.4m must NOT slide tackle/tackle/jump
  attacker.kickCooldown = 1.0;
  const holdDefFull = { ...neutral, actionDown: true, actionHoldTime: 0.95 };
  eng.advanceFrame(DT, holdDefFull, neutral);
  assertEqual(eng.getDisplayPower(1, holdDefFull), 0, 'Display power must stay 0 while holding OK on defense');
  assertEqual(eng.buildHUDSnapshot(60, 1, 'medium').p1Power, 0, 'HUD p1Power must stay 0 while holding OK on defense');
  defender.pos.x = attacker.pos.x - 2.4;
  defender.prevPos.x = defender.pos.x;
  attacker.kickCooldown = 1.0;
  eng.fixedStep(DT, { ...neutral, actionDown: false, longPressReleased: true, longPressPower: 1.0 }, neutral);
  const afterReleaseAction: string = defender.action;
  assert(
    afterReleaseAction !== 'slide' && afterReleaseAction !== 'tackle' && afterReleaseAction !== 'jump',
    `Releasing OK on defense must not slide tackle, tackle, or jump (got ${afterReleaseAction})`,
  );

  // Reset positions and hold OK continuously: defender chases, steals, stays at 0 power, and keeps ball on release
  defender.pos.x = -3.8;
  defender.pos.z = 0;
  defender.prevPos.x = -3.8;
  defender.prevPos.z = 0;
  defender.tackleCooldown = 0;
  attacker.pos.x = 0.8;
  attacker.pos.z = 0;
  attacker.prevPos.x = 0.8;
  attacker.prevPos.z = 0;
  attacker.facing = Math.PI;
  eng.ballCtrl.attachToPlayer(eng.ball, attacker, eng.players);
  const startDist = Math.hypot(attacker.pos.x - defender.pos.x, attacker.pos.z - defender.pos.z);
  let holdTime = 0;
  let closedIn = false;
  let stole = false;

  for (let i = 0; i < 150; i++) {
    holdTime += DT;
    // Keep attacker from passing away to test pure 1v1 chase & steal
    attacker.kickCooldown = 0.5;
    const cmd = { ...neutral, actionDown: true, actionHoldTime: holdTime };
    eng.fixedStep(DT, cmd, neutral);
    assertEqual(eng.getDisplayPower(1, cmd), 0, `Power must remain 0 throughout defensive chase (tick ${i})`);
    assert(String(defender.action) !== 'slide', `Defensive hold must never slide tackle (tick ${i})`);
    const d = Math.hypot(attacker.pos.x - defender.pos.x, attacker.pos.z - defender.pos.z);
    if (d < startDist - 1.5) closedIn = true;
    if (defender.hasBall && eng.ball.ownerId === defender.id) {
      stole = true;
      break;
    }
  }
  assert(closedIn, 'Defender must automatically sprint toward opposing ball carrier while holding OK');
  assert(stole, 'Defender must steal possession automatically while holding OK');

  // Releasing OK right after winning the ball must NOT accidentally kick/clear it away
  eng.fixedStep(DT, { ...neutral, actionDown: false, longPressReleased: true, longPressPower: 0.85 }, neutral);
  assertEqual(defender.hasBall, true, 'Defender must keep the ball after releasing OK right after stealing');
  assertEqual(eng.ball.ownerId, defender.id, 'Ball owner must remain the defender on release');

  // Starting a fresh hold OK while attacking with the ball DOES charge power normally
  const attackHold = { ...neutral, actionDown: true, actionHoldTime: 0.65 };
  eng.advanceFrame(DT, attackHold, neutral);
  assert(eng.getDisplayPower(1, attackHold) > 0.5, 'Fresh hold OK while attacking with the ball must charge power');
});

// 17. Auto-aim passing chooses best open, unblocked, onside attacking teammate (with 360-degree fallback)
test('17. Auto-aim passing avoids blocked/marked/offside teammates and falls back to best open option', () => {
  const bc = new BallController();
  const passer = createPlayerState(makeProfile('cm', 'CM', 84), 'home', 5, 'CM', 10, 0);
  passer.facing = 0;
  const blocked = createPlayerState(makeProfile('st_blk', 'ST', 84), 'home', 9, 'ST', 24, 0);
  const offside = createPlayerState(makeProfile('st_off', 'ST', 84), 'home', 10, 'ST', 38, -2);
  const openWing = createPlayerState(makeProfile('rw_open', 'RW', 84), 'home', 7, 'RW', 24, 11);
  const keeper = createPlayerState(makeProfile('gk_h', 'GK', 80), 'home', 0, 'GK', -40, 0);
  // Opponent directly in the passing lane to `blocked`, plus 2 defenders setting offside line at x=28
  const oppBlocker = createPlayerState(makeProfile('cb1', 'CB', 80), 'away', 2, 'CB', 17, 0.2);
  const oppLine = createPlayerState(makeProfile('cb2', 'CB', 80), 'away', 3, 'CB', 28, -4);
  const oppGk = createPlayerState(makeProfile('gk_a', 'GK', 80), 'away', 0, 'GK', 49, 0);

  const players = [passer, blocked, offside, openWing, keeper, oppBlocker, oppLine, oppGk];

  // Neutral D-pad: must skip lane-blocked `blocked` and offside `offside`, and pick `openWing`
  const neutralPick = bc.findBestPassTarget(passer, players, 0, 0, 48, 2.6, P, '11v11');
  assertEqual(neutralPick?.id, openWing.id, `Neutral auto-aim pass should pick openWing, got ${neutralPick?.id}`);

  // Holding D-pad straight right (blocked/offside lane) should still prefer `openWing` over running into blocker/offside
  const rightPick = bc.findBestPassTarget(passer, players, 1, 0, 48, 2.6, P, '11v11');
  assertEqual(rightPick?.id, openWing.id, `Aimed auto-aim pass should avoid blocked/offside and pick openWing, got ${rightPick?.id}`);

  // 360-degree fallback: if user aims straight backward where only `openWing` is in front (no teammate behind except far GK),
  // auto-aim still selects an open teammate instead of returning null and kicking into empty space.
  const isolated = [passer, openWing, oppGk];
  const fallbackPick = bc.findBestPassTarget(passer, isolated, -1, 0, 48, 2.6, P, '11v11');
  assertEqual(fallbackPick?.id, openWing.id, 'When no teammate is in the aimed cone, auto-aim falls back to best open teammate');
});

// 18. Pass receiver automatically runs to intercept and collect the ball (both human-switched and AI-controlled)
test('18. Pass receiver automatically intercepts and traps incoming pass without user steering', () => {
  // Part A: standard match (P1 switches to receiver, user gives zero D-pad input after passing)
  const eng = new MatchEngine(makeConfig({ format: '11v11' }));
  const neutral = createNeutralInput();
  eng.phase = 'playing';
  const passer = eng.players.find((p) => p.team === 'home' && p.slotIndex === 4)!;
  const receiver = eng.players.find((p) => p.team === 'home' && p.slotIndex === 9)!;
  for (const p of eng.players) {
    if (p.id !== passer.id && p.id !== receiver.id) {
      p.pos.x = p.team === 'home' ? -42 : 44;
      p.pos.z = (p.slotIndex - 5) * 4.5;
      p.prevPos.x = p.pos.x;
      p.prevPos.z = p.pos.z;
    }
  }
  passer.pos.x = 0; passer.pos.z = 0; passer.prevPos.x = 0; passer.prevPos.z = 0; passer.facing = 0;
  receiver.pos.x = 16; receiver.pos.z = 2; receiver.prevPos.x = 16; receiver.prevPos.z = 2;
  receiver.vel.x = 2.0; receiver.vel.z = -1.5; // moving so pass is slightly led
  eng.setControlled(1, passer);
  eng.ballCtrl.attachToPlayer(eng.ball, passer, eng.players);

  eng.fixedStep(DT, { ...neutral, moveX: 1, shortPressTriggered: true }, neutral);
  assertEqual(eng.passReceiverId, receiver.id, 'Pass should register receiver as active passReceiverId');
  assertEqual(eng.p1Id, receiver.id, 'P1 should stay switched onto the higher-index receiver without mid-tick bounce');

  let receivedByTarget = false;
  for (let i = 0; i < 120; i++) {
    eng.fixedStep(DT, neutral, neutral);
    if (eng.ball.ownerId === receiver.id && receiver.hasBall) {
      receivedByTarget = true;
      break;
    }
  }
  assert(receivedByTarget, 'Human-switched receiver must automatically intercept and trap the pass with neutral input');

  // Part B: player-locked mode (receiver stays AI-controlled and must still auto-collect a through ball)
  const lockEng = new MatchEngine(makeConfig({ format: '11v11', playerLockedId: passer.id }));
  lockEng.phase = 'playing';
  const lp = lockEng.players.find((p) => p.team === 'home' && p.slotIndex === 4)!;
  const lr = lockEng.players.find((p) => p.team === 'home' && p.slotIndex === 9)!;
  for (const p of lockEng.players) {
    if (p.id !== lp.id && p.id !== lr.id) {
      p.pos.x = p.team === 'home' ? -42 : 44;
      p.pos.z = (p.slotIndex - 5) * 4.5;
      p.prevPos.x = p.pos.x;
      p.prevPos.z = p.pos.z;
    }
  }
  lp.pos.x = 0; lp.pos.z = 0; lp.prevPos.x = 0; lp.prevPos.z = 0; lp.facing = 0;
  lr.pos.x = 15; lr.pos.z = 1; lr.prevPos.x = 15; lr.prevPos.z = 1;
  lockEng.setControlled(1, lp);
  lockEng.ballCtrl.attachToPlayer(lockEng.ball, lp, lockEng.players);

  lockEng.fixedStep(DT, { ...neutral, moveX: 1, shortPressTriggered: true }, neutral);
  let aiReceived = false;
  for (let i = 0; i < 120; i++) {
    lockEng.fixedStep(DT, neutral, neutral);
    if (lockEng.ball.ownerId === lr.id && lr.hasBall) {
      aiReceived = true;
      break;
    }
  }
  assert(aiReceived, 'AI-controlled receiver must automatically sprint to intercept and collect the pass');
});

// 19. Auto-aim shooting targets the open corner away from the GK and lands inside the goal frame across distances & powers
test('19. Auto-aim shooting aims away from goalkeeper and lands on target across distances and powers', () => {
  const bc = new BallController();
  const physics = new PhysicsSystem();
  const shooter = createPlayerState(makeProfile('st', 'ST', 82), 'home', 9, 'ST', P.halfLength - 18, 0);
  const gkLeft = createPlayerState(makeProfile('gk', 'GK', 85), 'away', 0, 'GK', P.halfLength - 1.2, 1.8);
  const gkRight = createPlayerState(makeProfile('gk2', 'GK', 85), 'away', 0, 'GK', P.halfLength - 1.2, -1.8);

  // When GK stands at +Z, neutral auto-aim shot must aim toward -Z corner; vice versa for -Z
  const b1 = createBall();
  bc.attachToPlayer(b1, shooter);
  bc.shoot(b1, shooter, P, 1, 0, 0.65, 'authentic', 1.0, true, [shooter, gkLeft]);
  assert(b1.vel.z < -0.5, `Shot should aim toward -Z when GK is at +1.8 (vz=${b1.vel.z.toFixed(2)})`);

  const b2 = createBall();
  bc.attachToPlayer(b2, shooter);
  bc.shoot(b2, shooter, P, 1, 0, 0.65, 'authentic', 1.0, true, [shooter, gkRight]);
  assert(b2.vel.z > 0.5, `Shot should aim toward +Z when GK is at -1.8 (vz=${b2.vel.z.toFixed(2)})`);

  // Verify real physics trajectory crosses the goal line strictly inside the goal mouth (no GK)
  const cases: Array<[number, number, number]> = [
    [10, 0, 0.25],
    [12, 0, 0.35],
    [12, 0, 1.0],
    [22, -6, 0.65],
    [22, 7, 1.0],
    [32, 0, 0.75],
    [32, -8, 1.0],
    [38, 5, 1.0],
  ];
  for (const [dist, z, power] of cases) {
    shooter.pos = { x: P.halfLength - dist, y: 0, z };
    shooter.vel = { x: 0, y: 0, z: 0 };
    const ball = createBall();
    bc.attachToPlayer(ball, shooter);
    bc.shoot(ball, shooter, P, 1, 0, power, 'authentic', 2.5, true, [shooter]);
    let scored = false;
    let crossZ = 0;
    let crossY = 0;
    let crossed = false;
    for (let i = 0; i < 240; i++) {
      const prevX = ball.pos.x;
      physics.stepBall(ball, [], P, DT, false, {
        onGoalCrossed: (side) => { if (side === 'away') scored = true; },
      });
      if (!crossed && prevX <= P.halfLength && ball.pos.x >= P.halfLength) {
        crossed = true;
        crossZ = ball.pos.z;
        crossY = ball.pos.y;
      }
      if (scored) break;
    }
    assert(
      scored,
      `Auto-aim shot failed to score from dist=${dist}m z=${z} power=${power} (crossed=${crossed}, y=${crossY.toFixed(2)}, z=${crossZ.toFixed(2)})`,
    );
  }
});

// 20. 3D pitch lines geometry generates valid finite +Y triangles covering touchlines, center circle, and boxes
test('20. buildPitchLinesGeometry produces valid upward-facing finite triangles across full pitch', () => {
  const geo = buildPitchLinesGeometry(P, 0.25);
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  assert(pos && pos.count > 200 && pos.count % 3 === 0, `Expected >200 vertices in pitch lines mesh, got ${pos?.count}`);
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'Pitch line vertex must be finite');
    assert(Math.abs(y) < 1e-6, 'Pitch line geometry lies flat at local y=0');
    assert(norm.getY(i) === 1, 'Pitch line normal must point +Y');
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  // Check CCW winding yields +Y cross product on every triangle
  for (let i = 0; i < pos.count; i += 3) {
    const ax = pos.getX(i); const az = pos.getZ(i);
    const bx = pos.getX(i + 1); const bz = pos.getZ(i + 1);
    const cx = pos.getX(i + 2); const cz = pos.getZ(i + 2);
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    assert(crossY > 0, `Triangle ${i / 3} winding must face +Y (crossY=${crossY})`);
  }
  assert(minX <= -P.halfLength && maxX >= P.halfLength, `Lines must span full pitch X (${minX}..${maxX})`);
  assert(minZ <= -P.halfWidth && maxZ >= P.halfWidth, `Lines must span full pitch Z (${minZ}..${maxZ})`);
  geo.dispose();
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  throw new Error(`${failed} automated test(s) failed`);
}
