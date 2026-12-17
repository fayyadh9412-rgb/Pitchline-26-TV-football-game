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

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  throw new Error(`${failed} automated test(s) failed`);
}
