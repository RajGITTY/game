/* ==========================================================================
   Aethergard: Elemental FPS - Enemy Tactical AI
   --------------------------------------------------------------------------
   Perception (line-of-sight + memory), a finite-state machine, steering
   behaviours (pursue/strafe/kite/separation/obstacle-flow), predictive
   leading shots, and a squad "director" that encircles the player and
   ramps pressure the longer you survive.

   The world integrator calls AI.think(enemy, ctx, dt) once per enemy per
   frame. think() writes enemy.vel.x/z + state flags and returns an action:
     { fire, aim, volley, spread, telegraph, summon }
   ========================================================================== */

import * as THREE from 'three';

// ---- tunables ------------------------------------------------------------
const TUNE = {
  groundSpeed: 3.4,      // base melee chase speed (×speedMul ×aggro)
  rangedSpeed: 2.9,      // base caster speed
  bossSpeed: 3.0,
  accel: 9.0,            // velocity smoothing toward desired
  lungeSpeed: 9.5,       // melee burst speed
  lungeRange: 4.2,       // distance at which melee commits a lunge
  preferredMin: 9.0,     // caster stand-off band (min)
  preferredMax: 16.0,    // caster stand-off band (max)
  losInterval: 0.18,     // perception refresh cadence
  separationRadius: 3.0,
  avoidRadius: 4.5,
  boltSpeed: 16.0
};

// ---- 2D geometry helpers (XZ plane) --------------------------------------
function segCircleHit(ax, az, bx, bz, cx, cz, r) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((cx - ax) * dx + (cz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = ax + t * dx, pz = az + t * dz;
  const ddx = cx - px, ddz = cz - pz;
  return (ddx * ddx + ddz * ddz) < r * r;
}

// Pipes (tall cylinders) are the cover that breaks line of sight.
function hasLineOfSight(ex, ez, px, pz, colliders) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.type !== 'cylinder') continue;        // floating boxes don't block ground LOS
    if (c.topY < 1.5) continue;
    if (segCircleHit(ex, ez, px, pz, c.x, c.z, c.radius * 0.92)) return false;
  }
  return true;
}

// ---- Squad director ------------------------------------------------------
class Director {
  constructor() { this.hardReset(); }

  hardReset() {
    this.time = 0;
    this.baseAggro = 0.4;
    this.aggression = 0.4;
    this.pressure = 0;      // set by main from player performance
    this.slotTimer = 0;
    this.lungeBudget = 1;
    this._lungeUsed = 0;
    this.threat = 0;        // 0..1, how hard the player is being pressed (for HUD)
  }

  // Called when a level loads
  setLevel(cfg) {
    this.time = 0;
    this.baseAggro = 0.35 + ((cfg.enemySpeedMul || 1) - 1) * 0.7;
    this.aggression = this.baseAggro;
    this.slotTimer = 0;
    this.threat = 0;
  }

  update(dt, ctx) {
    this.time += dt;
    // The longer you survive, the more coordinated and aggressive they get.
    this.aggression = Math.min(3.2, this.baseAggro + this.time * 0.018 + this.pressure);
    this.lungeBudget = 1 + Math.floor(this.aggression);
    this._lungeUsed = 0;

    this.slotTimer -= dt;
    if (this.slotTimer <= 0) {
      this.assignSlots(ctx);
      this.slotTimer = 0.55;
    }

    // Decay threat readout; spikes are added when enemies commit attacks.
    this.threat = Math.max(0, this.threat - dt * 0.6);
  }

  // Spread engaged ground enemies into encirclement slots around the player.
  assignSlots(ctx) {
    const chasers = ctx.enemies.filter(e =>
      !e.isSquashed && !e.onPlatform && !e.isBoss && e.ai && e.ai.engaged);
    chasers.forEach(e => {
      e.ai._ang = Math.atan2(e.mesh.position.z - ctx.playerPos.z, e.mesh.position.x - ctx.playerPos.x);
    });
    chasers.sort((a, b) => a.ai._ang - b.ai._ang);
    const n = chasers.length || 1;
    chasers.forEach((e, i) => { e.ai.slotAngle = (i / n) * Math.PI * 2; });
  }

  requestLunge() {
    if (this._lungeUsed < this.lungeBudget) { this._lungeUsed++; return true; }
    return false;
  }

  bump(amount) { this.threat = Math.min(1, this.threat + amount); }
}

const director = new Director();

// ---- per-enemy AI brain --------------------------------------------------
function ensureBrain(enemy) {
  if (enemy.ai) return enemy.ai;
  enemy.ai = {
    state: 'PATROL',
    engaged: false,
    losTimer: Math.random() * TUNE.losInterval,
    hasLOS: false,
    lastKnown: new THREE.Vector3().copy(enemy.mesh.position),
    seenEver: false,
    reacquire: 0,            // reaction delay after regaining sight
    slotAngle: Math.random() * Math.PI * 2,
    strafeDir: Math.random() < 0.5 ? 1 : -1,
    strafeFlip: 1.5 + Math.random() * 2.0,
    fireState: 'idle',
    fireCharge: 0,
    fireCooldown: 1.0 + Math.random() * 2.0,
    preferredMin: TUNE.preferredMin + (Math.random() * 2 - 1),
    preferredMax: TUNE.preferredMax + (Math.random() * 3 - 1),
    lungeCooldown: 1.0 + Math.random(),
    lungeTimer: 0,
    telegraphTimer: 0,
    lungeDir: new THREE.Vector3(),
    bossPhase: 1
  };
  return enemy.ai;
}

const _desired = new THREE.Vector3();
const _tmp = new THREE.Vector3();

// Add neighbour separation so enemies don't stack into one blob.
function addSeparation(enemy, ctx, out) {
  const ex = enemy.mesh.position.x, ez = enemy.mesh.position.z;
  for (let i = 0; i < ctx.enemies.length; i++) {
    const o = ctx.enemies[i];
    if (o === enemy || o.isSquashed) continue;
    const dx = ex - o.mesh.position.x;
    const dz = ez - o.mesh.position.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 0.0001 && d2 < TUNE.separationRadius * TUNE.separationRadius) {
      const d = Math.sqrt(d2);
      const w = (TUNE.separationRadius - d) / TUNE.separationRadius;
      out.x += (dx / d) * w * 1.6;
      out.z += (dz / d) * w * 1.6;
    }
  }
}

// Flow around pipes instead of bouncing off them.
function addObstacleAvoidance(enemy, ctx, out) {
  const ex = enemy.mesh.position.x, ez = enemy.mesh.position.z;
  for (let i = 0; i < ctx.colliders.length; i++) {
    const c = ctx.colliders[i];
    if (c.type !== 'cylinder') continue;
    const dx = ex - c.x, dz = ez - c.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 0.001;
    const reach = c.radius + TUNE.avoidRadius;
    if (d < reach) {
      const w = (reach - d) / TUNE.avoidRadius;
      out.x += (dx / d) * w * 2.2;
      out.z += (dz / d) * w * 2.2;
    }
  }
}

function smoothVel(enemy, dx, dz, maxSpeed, dt) {
  // clamp desired to maxSpeed
  const m = Math.sqrt(dx * dx + dz * dz);
  if (m > maxSpeed) { dx = dx / m * maxSpeed; dz = dz / m * maxSpeed; }
  const k = Math.min(1, TUNE.accel * dt);
  enemy.vel.x += (dx - enemy.vel.x) * k;
  enemy.vel.z += (dz - enemy.vel.z) * k;
}

// Predict where to aim given target motion and projectile travel time.
function leadAim(fromPos, playerPos, playerVel, boltSpeed, inaccuracy) {
  const dist = fromPos.distanceTo(playerPos);
  const t = dist / boltSpeed;
  const aim = playerPos.clone();
  aim.x += playerVel.x * t;
  aim.z += playerVel.z * t;
  aim.y -= 1.0; // chest height
  if (inaccuracy > 0) {
    aim.x += (Math.random() * 2 - 1) * inaccuracy;
    aim.z += (Math.random() * 2 - 1) * inaccuracy;
  }
  return aim;
}

const NO_ACTION = { fire: false, aim: null, volley: 0, spread: 0, telegraph: false, summon: false };

// ===========================================================================
export const AI = {
  director,

  reset() { director.hardReset(); },
  setLevel(cfg) { director.setLevel(cfg); },
  setPressure(p) { director.pressure = p; },
  get threat() { return director.threat; },

  think(enemy, ctx, dt) {
    const ai = ensureBrain(enemy);
    const pos = enemy.mesh.position;
    const player = ctx.playerPos;

    const dx = player.x - pos.x;
    const dz = player.z - pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz) || 0.0001;
    const aggro = director.aggression;

    // --- Perception (throttled line-of-sight + memory) ---
    ai.losTimer -= dt;
    if (ai.losTimer <= 0) {
      ai.losTimer = TUNE.losInterval;
      const aggroRange = enemy.isBoss ? 100 : (14 + aggro * 4);
      const inRange = dist < aggroRange;
      const los = inRange && hasLineOfSight(pos.x, pos.z, player.x, player.z, ctx.colliders);
      if (los) {
        if (!ai.hasLOS) ai.reacquire = Math.max(0.05, 0.35 - aggro * 0.08); // react time
        ai.hasLOS = true;
        ai.seenEver = true;
        ai.lastKnown.copy(player);
      } else {
        ai.hasLOS = false;
      }
    }
    if (ai.reacquire > 0) ai.reacquire -= dt;

    if (enemy.isBoss) return this._thinkBoss(enemy, ai, ctx, dt, dx, dz, dist);
    if (enemy.onPlatform) return this._thinkPlatform(enemy, ai, ctx, dt, dx, dz, dist);
    return enemy.isRanged
      ? this._thinkRanged(enemy, ai, ctx, dt, dx, dz, dist)
      : this._thinkMelee(enemy, ai, ctx, dt, dx, dz, dist);
  },

  // ----- melee bruiser: surround + telegraphed lunge -----
  _thinkMelee(enemy, ai, ctx, dt, dx, dz, dist) {
    const action = Object.assign({}, NO_ACTION);
    const player = ctx.playerPos;
    const aggro = director.aggression;
    const maxSpeed = TUNE.groundSpeed * ctx.speedMul * (1 + aggro * 0.16);

    ai.engaged = ai.seenEver;
    enemy.isChasing = ai.engaged;

    ai.lungeCooldown -= dt;

    // LUNGE in progress: commit a fast burst
    if (ai.state === 'LUNGE') {
      ai.lungeTimer -= dt;
      enemy.vel.x = ai.lungeDir.x * TUNE.lungeSpeed;
      enemy.vel.z = ai.lungeDir.z * TUNE.lungeSpeed;
      if (ai.lungeTimer <= 0) { ai.state = 'CHASE'; ai.lungeCooldown = 2.6 - aggro * 0.35; }
      return action;
    }
    // TELEGRAPH: brief wind-up before the lunge (fair tell)
    if (ai.state === 'TELEGRAPH') {
      ai.telegraphTimer -= dt;
      enemy.vel.x *= 0.6; enemy.vel.z *= 0.6;
      action.telegraph = true;
      if (ai.telegraphTimer <= 0) {
        ai.state = 'LUNGE';
        ai.lungeTimer = 0.34;
        // lunge toward predicted position
        const t = dist / TUNE.lungeSpeed;
        const tx = player.x + ctx.playerVel.x * t - enemy.mesh.position.x;
        const tz = player.z + ctx.playerVel.z * t - enemy.mesh.position.z;
        const m = Math.sqrt(tx * tx + tz * tz) || 1;
        ai.lungeDir.set(tx / m, 0, tz / m);
        director.bump(0.25);
      }
      return action;
    }

    if (!ai.seenEver) {
      // idle wander until it ever notices the player
      this._wander(enemy, dt);
      ai.state = 'PATROL';
      return action;
    }

    // Decide: lunge if close & a token is free, else surround-pursue
    if (dist < TUNE.lungeRange && ai.lungeCooldown <= 0 && director.requestLunge()) {
      ai.state = 'TELEGRAPH';
      ai.telegraphTimer = Math.max(0.16, 0.34 - aggro * 0.05);
      enemy.vel.x = 0; enemy.vel.z = 0;
      action.telegraph = true;
      return action;
    }

    ai.state = 'CHASE';
    // Aim for a slot around the player (encirclement) when far, straight in when near
    const standoff = dist > 8 ? 2.2 : 0;
    const tx = player.x + Math.cos(ai.slotAngle) * standoff;
    const tz = player.z + Math.sin(ai.slotAngle) * standoff;
    // pursue predicted position
    const lead = Math.min(0.5, dist / 14);
    _desired.set(
      (tx + ctx.playerVel.x * lead) - enemy.mesh.position.x,
      0,
      (tz + ctx.playerVel.z * lead) - enemy.mesh.position.z
    );
    if (_desired.lengthSq() > 0.0001) _desired.normalize().multiplyScalar(maxSpeed);
    addSeparation(enemy, ctx, _desired);
    addObstacleAvoidance(enemy, ctx, _desired);
    smoothVel(enemy, _desired.x, _desired.z, maxSpeed, dt);
    return action;
  },

  // ----- ranged caster: hold the band, strafe, kite, lead shots -----
  _thinkRanged(enemy, ai, ctx, dt, dx, dz, dist) {
    const action = Object.assign({}, NO_ACTION);
    const player = ctx.playerPos;
    const aggro = director.aggression;
    const maxSpeed = TUNE.rangedSpeed * ctx.speedMul * (1 + aggro * 0.14);
    ai.fireCooldown -= dt;

    ai.engaged = ai.hasLOS || (ai.seenEver && ai.state !== 'PATROL');
    enemy.isChasing = ai.engaged;

    // flip strafe direction periodically for unpredictable jukes
    ai.strafeFlip -= dt;
    if (ai.strafeFlip <= 0) { ai.strafeDir *= -1; ai.strafeFlip = 1.5 + Math.random() * 2.5; }

    if (!ai.hasLOS) {
      // No sight: move to last known position (investigate), don't fire
      if (!ai.seenEver) { this._wander(enemy, dt); ai.state = 'PATROL'; return action; }
      ai.state = 'INVESTIGATE';
      _desired.set(ai.lastKnown.x - enemy.mesh.position.x, 0, ai.lastKnown.z - enemy.mesh.position.z);
      if (_desired.lengthSq() > 1.0) _desired.normalize().multiplyScalar(maxSpeed);
      else _desired.set(0, 0, 0);
      addSeparation(enemy, ctx, _desired);
      addObstacleAvoidance(enemy, ctx, _desired);
      smoothVel(enemy, _desired.x, _desired.z, maxSpeed, dt);
      return action;
    }

    // Has sight: position within preferred band, strafing around a slot
    const dirX = dx / dist, dirZ = dz / dist;
    let radial = 0;
    if (dist > ai.preferredMax) { ai.state = 'APPROACH'; radial = 1; }
    else if (dist < ai.preferredMin) { ai.state = 'KITE'; radial = -1.2; }
    else { ai.state = 'STRAFE'; radial = 0; }

    // perpendicular strafe component + radial in/out
    const perpX = -dirZ * ai.strafeDir;
    const perpZ = dirX * ai.strafeDir;
    _desired.set(
      (dirX * radial + perpX * 0.9) * maxSpeed,
      0,
      (dirZ * radial + perpZ * 0.9) * maxSpeed
    );
    addSeparation(enemy, ctx, _desired);
    addObstacleAvoidance(enemy, ctx, _desired);
    smoothVel(enemy, _desired.x, _desired.z, maxSpeed, dt);

    // Firing: charge (telegraph) then release a leading shot
    if (ai.fireState === 'idle' && ai.fireCooldown <= 0 && ai.reacquire <= 0 && dist > 4) {
      ai.fireState = 'charging';
      ai.fireCharge = Math.max(0.18, 0.5 - aggro * 0.08);
    }
    if (ai.fireState === 'charging') {
      ai.fireCharge -= dt;
      action.telegraph = true;
      enemy.vel.x *= 0.7; enemy.vel.z *= 0.7; // brace while aiming
      if (ai.fireCharge <= 0) {
        ai.fireState = 'idle';
        ai.fireCooldown = Math.max(0.8, 2.4 - aggro * 0.4);
        const from = enemy.mesh.position.clone(); from.y += 0.4;
        action.fire = true;
        action.aim = leadAim(from, player, ctx.playerVel, TUNE.boltSpeed, Math.max(0, 1.6 - aggro * 0.4));
        director.bump(0.18);
      }
    }
    return action;
  },

  // ----- platform sentries: track along their rail, snipe with lead -----
  _thinkPlatform(enemy, ai, ctx, dt, dx, dz, dist) {
    const action = Object.assign({}, NO_ACTION);
    const aggro = director.aggression;
    const axis = enemy.patrolRange.axis;
    const toward = axis === 'x' ? Math.sign(dx) : Math.sign(dz);
    const speed = 1.8 * ctx.speedMul * (1 + aggro * 0.1);

    ai.engaged = ai.hasLOS;
    enemy.isChasing = ai.hasLOS;
    if (ai.hasLOS) enemy.vel[axis] = toward * speed;

    if (enemy.isRanged) {
      ai.fireCooldown -= dt;
      if (ai.fireState === 'idle' && ai.hasLOS && ai.fireCooldown <= 0 && ai.reacquire <= 0 && dist > 4) {
        ai.fireState = 'charging';
        ai.fireCharge = Math.max(0.2, 0.5 - aggro * 0.08);
      }
      if (ai.fireState === 'charging') {
        ai.fireCharge -= dt;
        action.telegraph = true;
        if (ai.fireCharge <= 0) {
          ai.fireState = 'idle';
          ai.fireCooldown = Math.max(1.0, 2.6 - aggro * 0.4);
          const from = enemy.mesh.position.clone(); from.y += 0.4;
          action.fire = true;
          action.aim = leadAim(from, ctx.playerPos, ctx.playerVel, TUNE.boltSpeed, Math.max(0, 1.4 - aggro * 0.4));
        }
      }
    }
    return action;
  },

  // ----- boss: two phases, fans of bolts, summons, charges -----
  _thinkBoss(enemy, ai, ctx, dt, dx, dz, dist) {
    const action = Object.assign({}, NO_ACTION);
    const player = ctx.playerPos;
    const aggro = director.aggression;
    const phase = (enemy.hp / enemy.maxHp <= 0.5) ? 2 : 1;
    ai.bossPhase = phase;
    enemy.bossPhase = phase;

    const maxSpeed = TUNE.bossSpeed * ctx.speedMul * (phase === 2 ? 1.5 : 1.0);
    enemy.isChasing = true;
    ai.engaged = true;

    const dirX = dx / dist, dirZ = dz / dist;
    // Phase 1: keep mid-range and strafe. Phase 2: press the attack.
    let radial = 0;
    if (phase === 1) {
      if (dist > 18) radial = 1; else if (dist < 11) radial = -1; else radial = 0;
    } else {
      radial = dist > 7 ? 1 : 0; // enraged: close in
    }
    ai.strafeFlip -= dt;
    if (ai.strafeFlip <= 0) { ai.strafeDir *= -1; ai.strafeFlip = 1.2 + Math.random() * 2; }
    const perpX = -dirZ * ai.strafeDir, perpZ = dirX * ai.strafeDir;
    _desired.set((dirX * radial + perpX * 0.7) * maxSpeed, 0, (dirZ * radial + perpZ * 0.7) * maxSpeed);
    addObstacleAvoidance(enemy, ctx, _desired);
    smoothVel(enemy, _desired.x, _desired.z, maxSpeed, dt);

    // Attacks
    ai.fireCooldown -= dt;
    if (ai.fireState === 'idle' && ai.fireCooldown <= 0) {
      ai.fireState = 'charging';
      ai.fireCharge = phase === 2 ? 0.4 : 0.6;
    }
    if (ai.fireState === 'charging') {
      ai.fireCharge -= dt;
      action.telegraph = true;
      if (ai.fireCharge <= 0) {
        ai.fireState = 'idle';
        ai.fireCooldown = phase === 2 ? 1.3 : 2.0;
        const from = enemy.mesh.position.clone(); from.y += 1.0;
        action.fire = true;
        action.aim = leadAim(from, player, ctx.playerVel, 17, 0.6);
        action.volley = phase === 2 ? 5 : 3;
        action.spread = phase === 2 ? 4.2 : 3.0;
        director.bump(0.5);

        // Phase 2 occasionally summons flanking adds
        if (phase === 2 && Math.random() < 0.5) action.summon = true;
      }
    }
    return action;
  },

  // gentle idle drift
  _wander(enemy, dt) {
    if (Math.abs(enemy.vel.x) < 0.05 && Math.abs(enemy.vel.z) < 0.05) {
      enemy.vel.x = (Math.random() * 2 - 1);
      enemy.vel.z = (Math.random() * 2 - 1);
    }
  }
};
