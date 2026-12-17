import {
  BallState,
  PHYSICS_CONSTANTS,
  PitchDimensions,
  PlayerState,
  TeamSide,
  Vec3,
} from '../types.ts';

export interface PhysicsStepCallbacks {
  onGroundBounce?: (speed: number) => void;
  onPostHit?: (pos: Vec3, speed: number) => void;
  onNetHit?: (side: TeamSide, pos: Vec3, speed: number) => void;
  onPlayerBallContact?: (player: PlayerState, ball: BallState, isKeeperSave: boolean, impactSpeed: number) => void;
  onGoalCrossed?: (concedingSide: TeamSide) => void;
}

const C = PHYSICS_CONSTANTS;
const BALL_AREA = Math.PI * C.BALL_RADIUS * C.BALL_RADIUS;

export function createBall(): BallState {
  return {
    pos: { x: 0, y: C.BALL_RADIUS, z: 0 },
    prevPos: { x: 0, y: C.BALL_RADIUS, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
    radius: C.BALL_RADIUS,
    motionState: 'stationary',
    ownerId: null,
    lastTouchTeam: null,
    lastTouchPlayerId: null,
    lastKickTime: -10,
    pickupCooldown: 0,
    inGoal: null,
    netImpactStrength: 0,
    netImpactPos: { x: 0, y: 1, z: 0 },
  };
}

function isFiniteVec3(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

export function sanitizeBall(ball: BallState, pitch: PitchDimensions): void {
  if (!isFiniteVec3(ball.pos)) {
    ball.pos.x = 0;
    ball.pos.y = ball.radius;
    ball.pos.z = 0;
  }
  if (!isFiniteVec3(ball.vel)) {
    ball.vel.x = 0;
    ball.vel.y = 0;
    ball.vel.z = 0;
  }
  if (!isFiniteVec3(ball.spin)) {
    ball.spin.x = 0;
    ball.spin.y = 0;
    ball.spin.z = 0;
  }
  if (ball.pos.y < ball.radius) {
    ball.pos.y = ball.radius;
  }
  if (ball.pos.y > 42) {
    ball.pos.y = 42;
    if (ball.vel.y > 0) ball.vel.y = 0;
  }
  const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  if (speed > C.MAX_BALL_SPEED) {
    const s = C.MAX_BALL_SPEED / speed;
    ball.vel.x *= s;
    ball.vel.y *= s;
    ball.vel.z *= s;
  }
  const spinMag = Math.hypot(ball.spin.x, ball.spin.y, ball.spin.z);
  if (spinMag > C.MAX_BALL_SPIN) {
    const s = C.MAX_BALL_SPIN / spinMag;
    ball.spin.x *= s;
    ball.spin.y *= s;
    ball.spin.z *= s;
  }
  const maxX = pitch.halfLength + 7.5;
  const maxZ = pitch.halfWidth + 6.5;
  if (ball.pos.x > maxX) {
    ball.pos.x = maxX;
    if (ball.vel.x > 0) ball.vel.x *= -0.35;
  } else if (ball.pos.x < -maxX) {
    ball.pos.x = -maxX;
    if (ball.vel.x < 0) ball.vel.x *= -0.35;
  }
  if (ball.pos.z > maxZ) {
    ball.pos.z = maxZ;
    if (ball.vel.z > 0) ball.vel.z *= -0.35;
  } else if (ball.pos.z < -maxZ) {
    ball.pos.z = -maxZ;
    if (ball.vel.z < 0) ball.vel.z *= -0.35;
  }
}

export function clampAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleLerp(current: number, target: number, t: number): number {
  const diff = clampAngle(target - current);
  return current + diff * Math.min(1, Math.max(0, t));
}

function closestPointOnSegment(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  out: Vec3,
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-10) {
    out.x = ax;
    out.y = ay;
    out.z = az;
    return;
  }
  let t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  out.x = ax + abx * t;
  out.y = ay + aby * t;
  out.z = az + abz * t;
}

// Reusable scratch vectors (zero per-step allocations)
const _closest: Vec3 = { x: 0, y: 0, z: 0 };

function resolveBallSegmentCollision(
  ball: BallState,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  segRadius: number,
  restitution: number,
  cb?: PhysicsStepCallbacks,
): boolean {
  closestPointOnSegment(
    ball.pos.x, ball.pos.y, ball.pos.z,
    ax, ay, az, bx, by, bz,
    _closest,
  );
  const dx = ball.pos.x - _closest.x;
  const dy = ball.pos.y - _closest.y;
  const dz = ball.pos.z - _closest.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  const minDist = ball.radius + segRadius;
  if (distSq >= minDist * minDist) return false;

  const dist = Math.sqrt(distSq);
  let nx = 0;
  let ny = 1;
  let nz = 0;
  if (dist > 1e-6) {
    nx = dx / dist;
    ny = dy / dist;
    nz = dz / dist;
  } else {
    // Fallback push toward pitch center
    nx = ball.pos.x >= 0 ? -1 : 1;
    ny = 0.2;
    nz = 0;
  }

  // Push cleanly outside cylinder
  const pen = minDist - dist + 0.002;
  ball.pos.x += nx * pen;
  ball.pos.y += ny * pen;
  ball.pos.z += nz * pen;

  const vn = ball.vel.x * nx + ball.vel.y * ny + ball.vel.z * nz;
  if (vn < 0) {
    const impulse = -(1 + restitution) * vn;
    ball.vel.x += impulse * nx;
    ball.vel.y += impulse * ny;
    ball.vel.z += impulse * nz;
    // Dampen spin slightly on metal impact
    ball.spin.x *= 0.65;
    ball.spin.y *= 0.65;
    ball.spin.z *= 0.65;
    cb?.onPostHit?.({ x: _closest.x, y: _closest.y, z: _closest.z }, -vn);
    return true;
  }
  return false;
}

function resolveGoalFrameAndNet(
  ball: BallState,
  prevX: number,
  prevY: number,
  prevZ: number,
  pitch: PitchDimensions,
  side: TeamSide,
  cb?: PhysicsStepCallbacks,
): void {
  const dir = side === 'home' ? -1 : 1; // home defends -X, away defends +X
  const goalX = dir * pitch.halfLength;
  const backX = dir * (pitch.halfLength + pitch.goalDepth);
  const gw = pitch.goalHalfWidth;
  const gh = pitch.goalHeight;
  const pr = pitch.postRadius;

  // Quick broadphase AABB around this goal
  if (side === 'home' && ball.pos.x > goalX + 1.2 && prevX > goalX + 1.2) return;
  if (side === 'away' && ball.pos.x < goalX - 1.2 && prevX < goalX - 1.2) return;
  if (Math.abs(ball.pos.z) > gw + 1.4 && Math.abs(prevZ) > gw + 1.4) return;

  // 1. Left post, right post, crossbar
  resolveBallSegmentCollision(ball, goalX, 0, -gw, goalX, gh, -gw, pr, C.RESTITUTION_POST, cb);
  resolveBallSegmentCollision(ball, goalX, 0, gw, goalX, gh, gw, pr, C.RESTITUTION_POST, cb);
  resolveBallSegmentCollision(ball, goalX, gh, -gw, goalX, gh, gw, pr, C.RESTITUTION_POST, cb);

  // 2. Determine whether ball is legally inside the goal volume
  const behindLineNow = side === 'home' ? ball.pos.x < goalX : ball.pos.x > goalX;
  const insideMouthPrev = Math.abs(prevZ) < gw && prevY < gh;
  const behindLinePrev = side === 'home' ? prevX < goalX : prevX > goalX;
  const insideDepthPrev = side === 'home' ? prevX > backX : prevX < backX;
  const wasInsideGoal = behindLinePrev && insideDepthPrev && insideMouthPrev;

  const r = ball.radius;
  const minX = Math.min(goalX, backX);
  const maxX = Math.max(goalX, backX);

  if (wasInsideGoal || (!behindLinePrev && behindLineNow && insideMouthPrev)) {
    // Contain inside net walls (back, left, right, roof)
    if (side === 'home' && ball.pos.x - r < backX) {
      const impact = Math.abs(ball.vel.x);
      ball.pos.x = backX + r;
      if (ball.vel.x < 0) ball.vel.x *= -C.RESTITUTION_NET;
      ball.vel.z *= 0.65;
      ball.vel.y *= 0.7;
      recordNetHit(ball, side, impact, cb);
    } else if (side === 'away' && ball.pos.x + r > backX) {
      const impact = Math.abs(ball.vel.x);
      ball.pos.x = backX - r;
      if (ball.vel.x > 0) ball.vel.x *= -C.RESTITUTION_NET;
      ball.vel.z *= 0.65;
      ball.vel.y *= 0.7;
      recordNetHit(ball, side, impact, cb);
    }

    if (ball.pos.z + r > gw) {
      const impact = Math.abs(ball.vel.z);
      ball.pos.z = gw - r;
      if (ball.vel.z > 0) ball.vel.z *= -C.RESTITUTION_NET;
      ball.vel.x *= 0.7;
      recordNetHit(ball, side, impact, cb);
    } else if (ball.pos.z - r < -gw) {
      const impact = Math.abs(ball.vel.z);
      ball.pos.z = -gw + r;
      if (ball.vel.z < 0) ball.vel.z *= -C.RESTITUTION_NET;
      ball.vel.x *= 0.7;
      recordNetHit(ball, side, impact, cb);
    }

    if (ball.pos.y + r > gh) {
      const impact = Math.abs(ball.vel.y);
      ball.pos.y = gh - r;
      if (ball.vel.y > 0) ball.vel.y *= -C.RESTITUTION_NET;
      ball.vel.x *= 0.75;
      recordNetHit(ball, side, impact, cb);
    }

    // Check full-ball goal-line crossing
    const fullyOver =
      side === 'home'
        ? ball.pos.x + r <= goalX
        : ball.pos.x - r >= goalX;
    if (fullyOver && ball.inGoal === null && Math.abs(ball.pos.z) <= gw && ball.pos.y <= gh) {
      ball.inGoal = side;
      cb?.onGoalCrossed?.(side);
    }
  } else {
    // Ball is OUTSIDE the goal box: prevent entering through side, back, or top netting
    const inXSpan = ball.pos.x + r > minX && ball.pos.x - r < maxX;
    const inZSpan = ball.pos.z + r > -gw && ball.pos.z - r < gw;
    const inYSpan = ball.pos.y - r < gh;
    if (inXSpan && inZSpan && inYSpan && behindLineNow) {
      // Push out through the nearest exterior face
      const dLeft = Math.abs(ball.pos.z - (-gw));
      const dRight = Math.abs(ball.pos.z - gw);
      const dTop = Math.abs(ball.pos.y - gh);
      const dBack = Math.abs(ball.pos.x - backX);
      const minD = Math.min(dLeft, dRight, dTop, dBack);
      if (minD === dLeft) {
        ball.pos.z = -gw - r - 0.002;
        if (ball.vel.z > 0) ball.vel.z *= -0.22;
      } else if (minD === dRight) {
        ball.pos.z = gw + r + 0.002;
        if (ball.vel.z < 0) ball.vel.z *= -0.22;
      } else if (minD === dTop) {
        ball.pos.y = gh + r + 0.002;
        if (ball.vel.y < 0) ball.vel.y *= -0.25;
      } else {
        ball.pos.x = side === 'home' ? backX - r - 0.002 : backX + r + 0.002;
        if ((side === 'home' && ball.vel.x > 0) || (side === 'away' && ball.vel.x < 0)) {
          ball.vel.x *= -0.22;
        }
      }
      recordNetHit(ball, side, Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z) * 2, cb);
    }
  }
}

function recordNetHit(ball: BallState, side: TeamSide, impact: number, cb?: PhysicsStepCallbacks): void {
  if (impact > 1.2) {
    ball.netImpactStrength = Math.min(1, Math.max(ball.netImpactStrength, impact / 22));
    ball.netImpactPos.x = ball.pos.x;
    ball.netImpactPos.y = ball.pos.y;
    ball.netImpactPos.z = ball.pos.z;
    cb?.onNetHit?.(side, ball.netImpactPos, impact);
  }
}

function resolveBallPlayerCollisions(
  ball: BallState,
  players: PlayerState[],
  cb?: PhysicsStepCallbacks,
): void {
  if (ball.ownerId !== null) return;

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.sentOff) continue;

    // Skip briefly for the player who just kicked the ball so it exits cleanly
    if (ball.pickupCooldown > 0 && ball.lastTouchPlayerId === p.id) continue;

    const isKeeper = p.role === 'GK';
    const isDiving = p.action === 'gk_dive_left' || p.action === 'gk_dive_right';
    const isJumping = p.action === 'jump';

    // Extended reach for diving goalkeeper (hands & torso sphere)
    if (isKeeper && isDiving) {
      const diveSign = p.action === 'gk_dive_left' ? -1 : 1;
      const sideX = -Math.sin(p.facing) * diveSign;
      const sideZ = Math.cos(p.facing) * diveSign;
      const reachDist = 1.05;
      const hx = p.pos.x + sideX * reachDist;
      const hy = Math.max(0.45, p.pos.y + 0.95);
      const hz = p.pos.z + sideZ * reachDist;
      const dx = ball.pos.x - hx;
      const dy = ball.pos.y - hy;
      const dz = ball.pos.z - hz;
      const reachR = 0.72 + ball.radius;
      if (dx * dx + dy * dy + dz * dz <= reachR * reachR) {
        const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
        cb?.onPlayerBallContact?.(p, ball, true, speed);
        if (ball.ownerId !== null) return;
        // Skip body capsule check on the same substep if the diving parry already handled contact
        if (ball.lastTouchPlayerId === p.id && ball.pickupCooldown > 0) continue;
      }
    }

    // Standard player vertical capsule check
    const bodyHeight = (isJumping ? p.profile.height + 0.55 : p.profile.height) + (isKeeper ? 0.32 : 0.05);
    const baseY = p.pos.y;
    if (ball.pos.y - ball.radius > baseY + bodyHeight || ball.pos.y + ball.radius < baseY - 0.05) {
      continue;
    }

    const dx = ball.pos.x - p.pos.x;
    const dz = ball.pos.z - p.pos.z;
    const distSq = dx * dx + dz * dz;
    const bodyR = isKeeper ? C.PLAYER_RADIUS + 0.16 : C.PLAYER_RADIUS;
    const minDist = bodyR + ball.radius;

    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      let nx = Math.cos(p.facing);
      let nz = Math.sin(p.facing);
      if (dist > 1e-5) {
        nx = dx / dist;
        nz = dz / dist;
      }

      // Separate cleanly to guarantee ball never gets stuck inside body
      const pen = minDist - dist + 0.012;
      ball.pos.x += nx * pen;
      ball.pos.z += nz * pen;

      const preVx = ball.vel.x;
      const preVy = ball.vel.y;
      const preVz = ball.vel.z;
      const relVx = preVx - p.vel.x;
      const relVz = preVz - p.vel.z;
      const impactSpeed = Math.hypot(relVx, preVy, relVz);

      const isKeeperSave = isKeeper && ball.lastTouchTeam !== p.team && impactSpeed > 7.5 && Math.abs(p.pos.x) > 15;
      cb?.onPlayerBallContact?.(p, ball, isKeeperSave, impactSpeed);
      if (ball.ownerId !== null) return;

      // If callback explicitly redirected the ball (e.g. GK parry or header), skip stale rebound
      if (
        Math.abs(ball.vel.x - preVx) > 0.05 ||
        Math.abs(ball.vel.y - preVy) > 0.05 ||
        Math.abs(ball.vel.z - preVz) > 0.05
      ) {
        continue;
      }

      // Physical rebound if the callback didn't assign ownership or redirect the ball
      const vn = relVx * nx + relVz * nz;
      if (vn < 0) {
        const bounce = isKeeper ? 0.38 : 0.28;
        ball.vel.x -= (1 + bounce) * vn * nx;
        ball.vel.z -= (1 + bounce) * vn * nz;
        ball.vel.y *= 0.65;
        ball.lastTouchTeam = p.team;
        ball.lastTouchPlayerId = p.id;
        ball.pickupCooldown = Math.max(ball.pickupCooldown, 0.10);
      }
    }
  }
}

export function resolvePlayerPlayerCollisions(players: PlayerState[], pitch: PitchDimensions): void {
  const minDist = C.PLAYER_RADIUS * 2.02;
  const minDistSq = minDist * minDist;

  // 2 relaxation passes prevent chains from overlapping
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < players.length; i++) {
      const a = players[i];
      if (a.sentOff) continue;
      for (let j = i + 1; j < players.length; j++) {
        const b = players[j];
        if (b.sentOff) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDistSq) {
          const dist = Math.sqrt(distSq);
          let nx = 1;
          let nz = 0;
          if (dist > 1e-5) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            // Deterministic tie-breaker so players never stack at identical coords
            const angle = ((i * 73 + j * 31) % 360) * (Math.PI / 180);
            nx = Math.cos(angle);
            nz = Math.sin(angle);
          }
          const overlap = (minDist - dist) * 0.505;
          a.pos.x -= nx * overlap;
          a.pos.z -= nz * overlap;
          b.pos.x += nx * overlap;
          b.pos.z += nz * overlap;

          // Subtle momentum damping along collision axis
          const rvx = b.vel.x - a.vel.x;
          const rvz = b.vel.z - a.vel.z;
          const vn = rvx * nx + rvz * nz;
          if (vn < 0) {
            const imp = -vn * 0.45;
            a.vel.x -= nx * imp;
            a.vel.z -= nz * imp;
            b.vel.x += nx * imp;
            b.vel.z += nz * imp;
          }
        }
      }
    }
  }

  // Clamp players inside stadium apron and keep out of goal interiors during normal play
  const boundX = pitch.halfLength + 3.6;
  const boundZ = pitch.halfWidth + 3.2;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p.sentOff) continue;
    if (!isFiniteVec3(p.pos)) {
      p.pos.x = 0;
      p.pos.y = 0;
      p.pos.z = 0;
    }
    if (!isFiniteVec3(p.vel)) {
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
    }
    if (p.pos.y < 0) p.pos.y = 0;
    if (p.pos.x > boundX) { p.pos.x = boundX; if (p.vel.x > 0) p.vel.x = 0; }
    if (p.pos.x < -boundX) { p.pos.x = -boundX; if (p.vel.x < 0) p.vel.x = 0; }
    if (p.pos.z > boundZ) { p.pos.z = boundZ; if (p.vel.z > 0) p.vel.z = 0; }
    if (p.pos.z < -boundZ) { p.pos.z = -boundZ; if (p.vel.z < 0) p.vel.z = 0; }

    // Keep players from walking through the back of the goal
    if (Math.abs(p.pos.z) < pitch.goalHalfWidth - 0.1) {
      const maxIn = pitch.halfLength + 1.1;
      if (p.pos.x > maxIn) { p.pos.x = maxIn; if (p.vel.x > 0) p.vel.x = 0; }
      if (p.pos.x < -maxIn) { p.pos.x = -maxIn; if (p.vel.x < 0) p.vel.x = 0; }
    }
  }
}

export class PhysicsSystem {
  public stepBall(
    ball: BallState,
    players: PlayerState[],
    pitch: PitchDimensions,
    dt: number,
    isWet: boolean,
    cb?: PhysicsStepCallbacks,
  ): void {
    ball.prevPos.x = ball.pos.x;
    ball.prevPos.y = ball.pos.y;
    ball.prevPos.z = ball.pos.z;

    if (ball.pickupCooldown > 0) {
      ball.pickupCooldown = Math.max(0, ball.pickupCooldown - dt);
    }
    if (ball.netImpactStrength > 0) {
      ball.netImpactStrength = Math.max(0, ball.netImpactStrength - dt * 2.4);
    }

    // If a player currently owns/dribbles the ball, BallController positions it smoothly
    if (ball.ownerId !== null) {
      const owner = players.find((p) => p.id === ball.ownerId);
      if (owner && !owner.sentOff) {
        const horizSpeed = Math.hypot(owner.vel.x, owner.vel.z);
        ball.motionState = horizSpeed > 0.15 ? 'rolling' : 'stationary';
        ball.inGoal = null;
        sanitizeBall(ball, pitch);
        return;
      } else {
        ball.ownerId = null;
      }
    }

    sanitizeBall(ball, pitch);

    const speed0 = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const travel = speed0 * dt;
    const minSubsteps = C.SUBSTEPS;
    const adaptive = Math.ceil(travel / (ball.radius * 0.45));
    const substeps = Math.max(minSubsteps, Math.min(16, adaptive));
    const subDt = dt / substeps;

    const restitution = isWet ? C.RESTITUTION_WET : C.RESTITUTION_DRY;
    const rollFriction = isWet ? C.ROLL_FRICTION_WET : C.ROLL_FRICTION_DRY;
    const bounceGrassDecel = isWet ? C.GRASS_SLIDE_DECEL_WET : C.GRASS_SLIDE_DECEL_DRY;

    for (let s = 0; s < substeps; s++) {
      if (ball.ownerId !== null) break;

      const prevX = ball.pos.x;
      const prevY = ball.pos.y;
      const prevZ = ball.pos.z;

      const onGround = ball.pos.y <= ball.radius + 0.004 && Math.abs(ball.vel.y) <= C.MIN_BOUNCE_SPEED;

      if (!onGround) {
        // Gravity
        ball.vel.y -= C.GRAVITY * subDt;

        // Quadratic air drag: Fd = 0.5 * rho * Cd * A * |v| * (-v)
        const vMag = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
        if (vMag > 0.01) {
          const dragFactor = (0.5 * C.AIR_DENSITY * C.DRAG_COEFF * BALL_AREA * vMag) / C.BALL_MASS;
          const damp = Math.max(0, 1 - dragFactor * subDt);
          ball.vel.x *= damp;
          ball.vel.y *= damp;
          ball.vel.z *= damp;
        }

        // Magnus effect: Fm = Cm * (spin x vel) / mass
        const mx = ball.spin.y * ball.vel.z - ball.spin.z * ball.vel.y;
        const my = ball.spin.z * ball.vel.x - ball.spin.x * ball.vel.z;
        const mz = ball.spin.x * ball.vel.y - ball.spin.y * ball.vel.x;
        const magnusScale = (C.MAGNUS_COEFF / C.BALL_MASS) * subDt * 18;
        ball.vel.x += mx * magnusScale;
        ball.vel.y += my * magnusScale * 0.45; // restrained vertical dip/lift
        ball.vel.z += mz * magnusScale;

        // Gentle aerodynamic spin decay
        const spinDecay = Math.exp(-0.45 * subDt);
        ball.spin.x *= spinDecay;
        ball.spin.y *= spinDecay;
        ball.spin.z *= spinDecay;
      } else {
        // Rolling on grass
        ball.pos.y = ball.radius;
        ball.vel.y = 0;
        const hSpeed = Math.hypot(ball.vel.x, ball.vel.z);
        if (hSpeed > C.SLEEP_SPEED) {
          // Slight velocity-dependent rolling resistance (realistic deceleration curve)
          const decel = (rollFriction + hSpeed * 0.08) * subDt;
          const nextSpeed = Math.max(0, hSpeed - decel);
          const ratio = nextSpeed / hSpeed;
          ball.vel.x *= ratio;
          ball.vel.z *= ratio;

          // Match visual rolling angular velocity to linear ground velocity (no-slip rolling)
          ball.spin.z = -ball.vel.x / ball.radius;
          ball.spin.x = ball.vel.z / ball.radius;
          ball.spin.y *= Math.exp(-3.5 * subDt);
        } else {
          ball.vel.x = 0;
          ball.vel.z = 0;
          ball.spin.x = 0;
          ball.spin.y = 0;
          ball.spin.z = 0;
        }
      }

      // Integrate position
      ball.pos.x += ball.vel.x * subDt;
      ball.pos.y += ball.vel.y * subDt;
      ball.pos.z += ball.vel.z * subDt;

      // Ground contact & bounce
      if (ball.pos.y < ball.radius) {
        ball.pos.y = ball.radius;
        const downSpeed = -ball.vel.y;
        if (downSpeed > C.MIN_BOUNCE_SPEED) {
          ball.vel.y = downSpeed * restitution;
          ball.vel.x *= bounceGrassDecel;
          ball.vel.z *= bounceGrassDecel;
          // Topspin/backspin subtly affects bounce pace
          ball.vel.x -= ball.spin.z * 0.015;
          ball.vel.z += ball.spin.x * 0.015;
          ball.spin.x *= 0.72;
          ball.spin.z *= 0.72;
          cb?.onGroundBounce?.(downSpeed);
        } else {
          ball.vel.y = 0;
        }
      }

      // Goalposts, crossbars, nets, and exact goal-line crossing
      resolveGoalFrameAndNet(ball, prevX, prevY, prevZ, pitch, 'home', cb);
      resolveGoalFrameAndNet(ball, prevX, prevY, prevZ, pitch, 'away', cb);

      // Player body and goalkeeper collisions (skip once the ball is inside a goal)
      if (ball.inGoal === null) {
        resolveBallPlayerCollisions(ball, players, cb);
      }
    }

    // Update motion state
    if (ball.ownerId === null) {
      const hSpeed = Math.hypot(ball.vel.x, ball.vel.z);
      const vSpeed = Math.abs(ball.vel.y);
      if (ball.pos.y > ball.radius + 0.35 || vSpeed > 2.2) {
        ball.motionState = 'flying';
      } else if (ball.pos.y > ball.radius + 0.02 || vSpeed > 0.15) {
        ball.motionState = 'bouncing';
      } else if (hSpeed > C.SLEEP_SPEED) {
        ball.motionState = 'rolling';
      } else {
        ball.motionState = 'stationary';
      }
    }

    sanitizeBall(ball, pitch);
  }
}

/**
 * Predicts where a moving ball will intersect a target vertical plane X = planeX.
 * Used by GoalkeeperAI for realistic dive positioning without cheating/teleporting.
 */
export function predictBallAtPlaneX(
  ball: BallState,
  planeX: number,
  maxTime = 2.0,
): { willReach: boolean; time: number; y: number; z: number } {
  let x = ball.pos.x;
  let y = ball.pos.y;
  let z = ball.pos.z;
  let vx = ball.vel.x;
  let vy = ball.vel.y;
  let vz = ball.vel.z;

  const movingToward = (planeX > x && vx > 0.5) || (planeX < x && vx < -0.5);
  if (!movingToward) {
    return { willReach: false, time: Infinity, y: ball.radius, z: 0 };
  }

  const dt = 0.03;
  for (let t = dt; t <= maxTime; t += dt) {
    if (y > ball.radius + 0.01) {
      vy -= C.GRAVITY * dt;
    }
    const drag = 0.992;
    vx *= drag;
    vz *= drag;
    const nx = x + vx * dt;
    let ny = y + vy * dt;
    const nz = z + vz * dt;
    if (ny < ball.radius) {
      ny = ball.radius;
      vy = Math.abs(vy) > C.MIN_BOUNCE_SPEED ? -vy * 0.58 : 0;
    }
    if ((planeX >= x && planeX <= nx) || (planeX <= x && planeX >= nx)) {
      const frac = Math.abs(nx - x) > 1e-5 ? (planeX - x) / (nx - x) : 0;
      return {
        willReach: true,
        time: t - dt + frac * dt,
        y: y + (ny - y) * frac,
        z: z + (nz - z) * frac,
      };
    }
    x = nx;
    y = ny;
    z = nz;
  }

  return { willReach: false, time: Infinity, y: ball.radius, z: 0 };
}
