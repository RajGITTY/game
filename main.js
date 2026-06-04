/* ==========================================================================
   Aethergard: Elemental FPS - Core Coordinator
   First-person, multi-level survival shooter with a hint of 8-bit.
   ========================================================================== */

import * as THREE from 'three';
import { Audio } from './audio.js';
import { ParticleManager } from './particles.js';
import { Physics } from './physics.js';
import { Input } from './controls.js';
import { World, orbs, coins, activeShields, clouds, colliders, healthKits, enemyBolts } from './world.js';
import { LEVELS, LEVEL_COUNT } from './levels.js';
import { AI } from './ai.js';

let scene, camera, renderer;
let clock = new THREE.Clock();
let gameState = 'MENU'; // MENU | PLAYING | PAUSED | LEVELCOMPLETE | GAMEOVER
let score = 0;
let coinsCount = 0;

// Level progression state
let currentLevel = 0;          // 0-indexed into LEVELS
let levelConfig = LEVELS[0];
let timerValue = 0;            // survive countdown for the active level
let scoreAtLevelStart = 0;     // checkpoint score for retries
let enemiesDefeated = 0;       // run-wide tally for the summary screen
let bannerTimeout = null;

// Player Health states
let playerHealth = 100;
const maxHealth = 100;
let iframeTimer = 0;
let healthKitSpawnTimer = 15.0;

// Retro Blaster gun view objects
let blasterGroup;
let blasterRecoil = 0;
let fireCooldown = 0; // FPS-style fire pacing

// Game-feel state
let shakeMag = 0;              // screen shake magnitude (decays)
let baseFOV = 70;
let combo = 0;                 // consecutive-kill streak
let comboTimer = 0;            // window before the streak resets
let wasSprinting = false;
const _proj = new THREE.Vector3(); // reused for world->screen projection

// Retro post-processing (subtle scanlines + color banding, keeps 3D crisp)
let renderTarget, postScene, postCamera, postMaterial;

// Spell munitions configs
const spells = [
  {
    name: 'Incendio',
    type: 'fire',
    color: 0xff3300, // Red
    trailColor: 0xff9900,
    speed: 40,
    size: 0.3,
    lightColor: 0xff3300,
    lightIntensity: 3.5,
    soundType: 'fire'
  },
  {
    name: 'Glacius',
    type: 'freeze',
    color: 0x33ccff, // Frost Blue
    trailColor: 0xaaddff,
    speed: 58,
    size: 0.2,
    lightColor: 0x0099ff,
    lightIntensity: 2.2,
    soundType: 'freeze'
  },
  {
    name: 'Fulgur',
    type: 'lightning',
    color: 0xffd700, // Yellow
    trailColor: 0xffffff,
    speed: 95,
    size: 0.15,
    lightColor: 0xffea55,
    lightIntensity: 4.0,
    soundType: 'lightning'
  },
  {
    name: 'Terram',
    type: 'earth',
    color: 0x55ff55, // Green
    trailColor: 0x8b5a2b, // Brown debris
    speed: 28,
    size: 0.5,
    lightColor: 0x33aa33,
    lightIntensity: 1.8,
    soundType: 'earth'
  },
  {
    name: 'Arcanus',
    type: 'arcane',
    color: 0xcc33ff, // Violet
    trailColor: 0xff88ff,
    speed: 46,
    size: 0.28,
    lightColor: 0xaa22ff,
    lightIntensity: 3.0,
    soundType: 'arcane'
  }
];
let selectedSpellIndex = 0;
const spellBolts = [];

function init3D() {
  const container = document.getElementById('game-container');

  // Scene setup (sky/fog applied per-level in applyLevelTheme)
  scene = new THREE.Scene();
  scene.background = new THREE.Color(LEVELS[0].skyColor);
  scene.fog = new THREE.FogExp2(LEVELS[0].fogColor, LEVELS[0].fogDensity);

  // Camera setup
  camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);
  scene.add(camera);

  // WebGL Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.insertBefore(renderer.domElement, container.firstChild);

  // Initialize modular subcomponents with the first level's theme
  ParticleManager.init(scene);
  World.init(scene, LEVELS[0]);
  Physics.reset();

  // Subtle retro CRT-ish post-processing
  setupPostProcessing();

  // Pointer lock input registration
  Input.init(renderer.domElement, {
    onSpellChange: (val, isRelative) => {
      if (isRelative) {
        selectedSpellIndex = (selectedSpellIndex + val + spells.length) % spells.length;
      } else {
        selectedSpellIndex = val;
      }
      updateActiveSpellSlot();
    },
    onSpellCast: () => {
      castSpell();
    },
    onPause: () => {
      pauseGame();
    },
    onResume: () => {
      resumeGame();
    }
  });

  // Render first-person retro blaster gun
  createBlaster();

  // Resize listener
  window.addEventListener('resize', onWindowResize);
}

// Full-screen retro pass: faint scanlines, mild color banding, soft vignette
function setupPostProcessing() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  renderTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat
  });

  postScene = new THREE.Scene();
  postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  postMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: renderTarget.texture },
      uResY: { value: size.y }
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uResY;
      varying vec2 vUv;
      void main() {
        vec3 col = texture2D(tDiffuse, vUv).rgb;
        // Mild color banding for a retro palette feel (keeps detail)
        col = floor(col * 32.0 + 0.5) / 32.0;
        // Faint scanlines tied to real pixel rows
        float scan = 0.95 + 0.05 * sin(vUv.y * uResY * 3.14159265);
        col *= scan;
        // Soft vignette
        vec2 d = vUv - 0.5;
        col *= 1.0 - dot(d, d) * 0.22;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial);
  quad.frustumCulled = false;
  postScene.add(quad);
}

function renderFrame() {
  if (!renderer || !scene || !camera) return;
  if (renderTarget && postScene) {
    renderer.setRenderTarget(renderTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
  } else {
    renderer.render(scene, camera);
  }
}

// Apply a level's sky/fog theme to the scene
function applyLevelTheme(cfg) {
  scene.background = new THREE.Color(cfg.skyColor);
  scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
}

// 3D Retro Blaster Raygun Model Creation
function createBlaster() {
  blasterGroup = new THREE.Group();

  // 1. Dark grey textured grip handle
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x222225, roughness: 0.8 });
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.05), gripMat);
  grip.position.set(0.24, -0.22, -0.6);
  grip.rotation.x = Math.PI / 12;
  blasterGroup.add(grip);

  // 2. Futuristic chrome sphere receiver body
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x88888b, metalness: 0.8, roughness: 0.15 });
  const receiver = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), bodyMat);
  receiver.position.set(0.24, -0.13, -0.6);
  blasterGroup.add(receiver);

  // 3. Colored blaster gun barrel cylinder
  const activeColor = spells[selectedSpellIndex].color;
  const barrelMat = new THREE.MeshStandardMaterial({
    color: activeColor,
    emissive: activeColor,
    emissiveIntensity: 0.2,
    roughness: 0.4
  });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.38, 8), barrelMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0.24, -0.13, -0.79);
  blasterGroup.add(barrel);

  // 4. Energy muzzle crystal sphere
  const crystalMat = new THREE.MeshBasicMaterial({ color: activeColor });
  const crystal = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), crystalMat);
  crystal.position.set(0.24, -0.13, -0.98);
  blasterGroup.add(crystal);

  camera.add(blasterGroup);
}

function updateActiveSpellSlot() {
  const slots = document.querySelectorAll('.spell-slot');
  slots.forEach((s, idx) => {
    if (idx === selectedSpellIndex) {
      s.classList.add('active');
    } else {
      s.classList.remove('active');
    }
  });

  // Switch blaster barrel & tip colors to match elements
  if (blasterGroup) {
    const spellColor = spells[selectedSpellIndex].color;
    blasterGroup.children[2].material.color.setHex(spellColor);
    blasterGroup.children[2].material.emissive?.setHex(spellColor);
    blasterGroup.children[3].material.color.setHex(spellColor);
  }
}

// ---- Game-feel helpers ---------------------------------------------------

function addShake(amount) {
  shakeMag = Math.min(0.9, Math.max(shakeMag, amount));
}

// Flash the reticle as a hit marker
function hitMarker() {
  const reticle = document.getElementById('reticle');
  if (!reticle) return;
  reticle.classList.add('hit');
  setTimeout(() => reticle.classList.remove('hit'), 130);
}

// Briefly expand the crosshair (firing/impact)
function pulseReticle() {
  const reticle = document.getElementById('reticle');
  if (!reticle) return;
  reticle.classList.add('firing');
  setTimeout(() => reticle.classList.remove('firing'), 90);
}

// Floating world-anchored text popup (damage/score/combo)
function spawnPopup(worldPos, text, color) {
  if (!renderer || !camera) return;
  _proj.copy(worldPos);
  _proj.project(camera);
  if (_proj.z > 1) return; // behind camera

  const sx = (_proj.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_proj.y * 0.5 + 0.5) * window.innerHeight;

  const el = document.createElement('div');
  el.className = 'popup';
  el.textContent = text;
  el.style.left = sx + 'px';
  el.style.top = sy + 'px';
  el.style.color = color || '#ffffff';
  document.getElementById('game-container').appendChild(el);
  setTimeout(() => el.remove(), 850);
}

// Record a defeated foe: streak, score bonus, popup
function registerKill(worldPos) {
  enemiesDefeated += 1;

  // Combo streak
  combo = comboTimer > 0 ? combo + 1 : 1;
  comboTimer = 3.0;

  let bonus = 0;
  if (combo >= 2) {
    bonus = (combo - 1) * 5;
    score += bonus;
    document.getElementById('hud-score').innerText = score;
    Audio.playCombo(combo);
  }
  updateComboUI();

  if (worldPos) {
    const txt = combo >= 2 ? `+${20 + bonus}  x${combo}` : '+20';
    spawnPopup(worldPos, txt, combo >= 3 ? '#ffcc00' : '#55ff55');
  }
}

function updateComboUI() {
  const el = document.getElementById('combo-display');
  if (!el) return;
  if (combo >= 2 && comboTimer > 0) {
    el.innerText = `COMBO x${combo}`;
    el.classList.add('show');
    // pop animation restart
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  } else {
    el.classList.remove('show');
  }
}

function updateBossUI() {
  const wrap = document.getElementById('boss-bar');
  if (!wrap) return;
  const boss = World.boss;
  if (boss && !boss.isSquashed && boss.hp > 0) {
    wrap.classList.add('show');
    const pct = Math.max(0, (boss.hp / boss.maxHp) * 100);
    document.getElementById('boss-bar-fill').style.width = pct + '%';
  } else {
    wrap.classList.remove('show');
  }
}

function castSpell() {
  if (gameState !== 'PLAYING') return;
  if (fireCooldown > 0) return; // FPS fire pacing

  const spell = spells[selectedSpellIndex];
  Audio.playCast(spell.soundType);

  fireCooldown = 0.15;
  blasterRecoil = 0.28;
  addShake(0.06);
  pulseReticle();

  // Retrieve gun tip location in global coordinates
  const tipGlobalPos = new THREE.Vector3();
  blasterGroup.children[3].getWorldPosition(tipGlobalPos);

  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);

  // Muzzle flash
  ParticleManager.spawnSpellBurst(tipGlobalPos, spell.color);

  // Bullet Mesh
  const boltMat = new THREE.MeshBasicMaterial({ color: spell.color });
  const bolt = new THREE.Mesh(new THREE.SphereGeometry(spell.size, 6, 6), boltMat);
  bolt.position.copy(tipGlobalPos);
  scene.add(bolt);

  // Point light source on bullet
  const light = new THREE.PointLight(spell.lightColor, spell.lightIntensity, 10, 0.8);
  bolt.add(light);

  spellBolts.push({
    mesh: bolt,
    velocity: dir.multiplyScalar(spell.speed),
    type: spell.type,
    color: spell.color,
    trailColor: spell.trailColor,
    age: 0,
    maxAge: 2.2
  });
}

// ---- Level lifecycle -----------------------------------------------------

function startGame() {
  Audio.init();
  Audio.resume();
  Audio.startMusic();

  // Fresh run from level 1
  score = 0;
  coinsCount = 0;
  enemiesDefeated = 0;
  currentLevel = 0;

  loadLevel(0);
}

function loadLevel(index) {
  currentLevel = index;
  levelConfig = LEVELS[index];
  scoreAtLevelStart = score;

  // Per-level reset
  timerValue = levelConfig.surviveTime;
  selectedSpellIndex = 0;
  playerHealth = 100;
  iframeTimer = 0;
  fireCooldown = 0;
  healthKitSpawnTimer = (levelConfig.healthKitInterval || 15) * 0.6;

  // Reset game-feel state
  combo = 0;
  comboTimer = 0;
  shakeMag = 0;
  wasSprinting = false;
  if (camera) { camera.fov = baseFOV; camera.updateProjectionMatrix(); }
  updateComboUI();
  updateBossUI();
  const danger0 = document.getElementById('danger-vignette');
  if (danger0) danger0.style.opacity = '0';

  updateActiveSpellSlot();
  updateHealthUI();

  // HUD text
  document.getElementById('hud-score').innerText = score;
  document.getElementById('hud-coins').innerText = coinsCount;
  document.getElementById('hud-timer').innerText = levelConfig.boss ? 'BOSS' : Math.ceil(timerValue);
  document.querySelector('.survive-panel .hud-label').innerText = levelConfig.boss ? 'OBJECTIVE' : 'SURVIVE';
  document.getElementById('hud-level').innerText = `${levelConfig.id}/${LEVEL_COUNT}`;

  // Toggle overlays
  document.getElementById('start-screen').classList.remove('active');
  document.getElementById('game-over-screen').classList.remove('active');
  document.getElementById('pause-screen').classList.remove('active');
  document.getElementById('level-complete-screen').classList.remove('active');
  document.getElementById('hud').classList.add('active');

  // Rebuild the themed world + reset player
  applyLevelTheme(levelConfig);
  Physics.reset();
  Input.clearKeys();

  // Clean old bullets
  spellBolts.forEach(b => scene.remove(b.mesh));
  spellBolts.length = 0;

  World.init(scene, levelConfig);

  // Intro banner
  showLevelBanner(levelConfig);

  renderer.domElement.requestPointerLock();
  gameState = 'PLAYING';
  clock.getDelta();
}

function showLevelBanner(cfg) {
  const banner = document.getElementById('level-banner');
  if (!banner) return;
  document.getElementById('banner-level').innerText = `LEVEL ${cfg.id} / ${LEVEL_COUNT}`;
  document.getElementById('banner-name').innerText = cfg.name;
  document.getElementById('banner-sub').innerText = cfg.subtitle;
  document.getElementById('banner-goal').innerText = cfg.boss ? 'SLAY THE VOID TITAN' : `SURVIVE ${cfg.surviveTime}s`;
  banner.classList.add('show');
  if (bannerTimeout) clearTimeout(bannerTimeout);
  bannerTimeout = setTimeout(() => banner.classList.remove('show'), 2600);
}

function pauseGame() {
  // Only pause from active play (ignore pointer-lock drops during transitions)
  if (gameState !== 'PLAYING') return;
  gameState = 'PAUSED';
  document.getElementById('pause-screen').classList.add('active');
}

function resumeGame() {
  // Only resume an actual pause; transitions manage their own state
  if (gameState !== 'PAUSED') return;
  gameState = 'PLAYING';
  document.getElementById('pause-screen').classList.remove('active');
  clock.getDelta();
}

function levelComplete() {
  gameState = 'LEVELCOMPLETE';
  World.allowRespawn = false;
  Audio.playLevelClear();
  document.exitPointerLock();
  const dangerLC = document.getElementById('danger-vignette');
  if (dangerLC) dangerLC.style.opacity = '0';

  const isFinal = currentLevel >= LEVEL_COUNT - 1;

  if (isFinal) {
    // Whole run cleared -> victory ending
    triggerEnding(true);
    return;
  }

  // Level cleared interstitial
  document.getElementById('hud').classList.remove('active');
  document.getElementById('lc-cleared-level').innerText = levelConfig.name;
  document.getElementById('lc-score').innerText = score + ' PTS';
  document.getElementById('lc-next-name').innerText = LEVELS[currentLevel + 1].name;
  document.getElementById('level-complete-screen').classList.add('active');
}

function triggerGameOver() {
  // Player died -> ending screen with retry-from-this-level
  triggerEnding(false);
}

function triggerEnding(isVictory) {
  gameState = 'GAMEOVER';
  Audio.stopMusic();
  document.exitPointerLock();
  document.getElementById('hud').classList.remove('active');
  const dangerEnd = document.getElementById('danger-vignette');
  if (dangerEnd) dangerEnd.style.opacity = '0';

  document.getElementById('val-final-score').innerText = score + ' PTS';
  document.getElementById('val-final-coins').innerText = coinsCount;
  document.getElementById('val-enemies-vanquished').innerText = enemiesDefeated;

  let rank = 'Recruit';
  if (score >= 400) rank = 'Elemental Legend 👑';
  else if (score >= 250) rank = 'Storm Captain ⭐';
  else if (score >= 120) rank = 'Field Soldier 🎖️';
  document.getElementById('val-wizard-rank').innerText = rank;

  const title = document.getElementById('game-over-title');
  const subtitle = document.getElementById('game-over-subtitle');
  const crest = document.getElementById('game-over-crest');
  const restartBtn = document.getElementById('btn-restart');

  if (isVictory) {
    title.innerText = 'ALL TRIALS CLEARED';
    title.style.color = '#ffcc00';
    subtitle.innerText = `You conquered all ${LEVEL_COUNT} levels!`;
    crest.innerText = '👑';
    restartBtn.innerText = 'PLAY AGAIN';
    pendingRestart = 'full';
  } else {
    title.innerText = 'DEFEATED';
    title.style.color = '#ff3333';
    subtitle.innerText = `You fell on ${levelConfig.name}`;
    crest.innerText = '💀';
    restartBtn.innerText = 'RETRY LEVEL';
    pendingRestart = 'retry';
  }

  document.getElementById('game-over-screen').classList.add('active');
}

let pendingRestart = 'full';

// ---- Gameplay updates ----------------------------------------------------

// 1. Gold Coins Overlaps
function updateCoinCollection() {
  const playerCenter = Physics.position.clone();
  playerCenter.y -= (Physics.height / 2);

  const collectionRadius = 1.6;

  for (let i = coins.length - 1; i >= 0; i--) {
    const coin = coins[i];
    const dist = playerCenter.distanceTo(coin.mesh.position);

    if (dist < collectionRadius) {
      score += 5;
      coinsCount += 1;

      document.getElementById('hud-score').innerText = score;
      document.getElementById('hud-coins').innerText = coinsCount;

      Audio.playCoin();

      const flash = document.getElementById('spell-flash');
      flash.classList.add('active-coin');
      setTimeout(() => flash.classList.remove('active-coin'), 60);

      ParticleManager.spawnSpellBurst(coin.mesh.position, 0xffdd00);

      scene.remove(coin.mesh);
      coin.mesh.geometry.dispose();
      coin.mesh.material.dispose();
      coins.splice(i, 1);
    }
  }
}

// 2. Jump Squashing
function updateEnemySquashing() {
  if (Physics.velocity.y >= 0) return;

  const playerFeetY = Physics.position.y - Physics.height;
  const squashRadius = 1.5;

  orbs.forEach(enemy => {
    if (enemy.isSquashed || enemy.isBoss) return; // the Titan can't be stomped

    const enemyTopY = enemy.mesh.position.y + 0.6;
    if (playerFeetY >= enemyTopY - 0.25 && playerFeetY <= enemyTopY + 0.8) {
      const dx = Physics.position.x - enemy.mesh.position.x;
      const dz = Physics.position.z - enemy.mesh.position.z;
      const dist2D = Math.sqrt(dx*dx + dz*dz);

      if (dist2D < squashRadius) {
        enemy.isSquashed = true;
        enemy.vel.set(0, 0, 0);

        Audio.playSquash();
        addShake(0.12);

        // Bounce player up and refresh the air-jump for stylish chains
        Physics.velocity.y = Physics.jumpForce * 0.85;
        Physics.refreshJumps();

        ParticleManager.spawnSpellBurst(enemy.mesh.position, enemy.color);
        score += 20;
        document.getElementById('hud-score').innerText = score;
        registerKill(enemy.mesh.position.clone());

        if (Math.random() < 0.3) {
          const dropY = enemy.onPlatform ? enemy.mesh.position.y : 1.0;
          World.spawnHealthKit(enemy.mesh.position.x, dropY, enemy.mesh.position.z);
        }
      }
    }
  });
}

function updateSpells(dt) {
  const remaining = [];
  const hitRadius = 1.0;

  spellBolts.forEach(bolt => {
    bolt.age += dt;

    if (bolt.age >= bolt.maxAge) {
      scene.remove(bolt.mesh);
      bolt.mesh.geometry.dispose();
      bolt.mesh.material.dispose();
    } else {
      bolt.mesh.position.addScaledVector(bolt.velocity, dt);
      const nextPos = bolt.mesh.position;

      ParticleManager.spawnTrailParticle(nextPos, bolt.trailColor);

      let hasHit = false;

      for (let i = 0; i < orbs.length; i++) {
        const enemy = orbs[i];
        if (enemy.isSquashed) continue;

        const reach = (enemy.hitRadius || 1.0) + 0.6;
        const dist = nextPos.distanceTo(enemy.mesh.position);
        if (dist < reach) {
          hasHit = true;

          if (bolt.type === enemy.weakness) {
            if (enemy.isBoss) {
              // Boss takes many weakness hits before falling
              enemy.hp -= 1;
              Audio.playBossHit();
              hitMarker();
              addShake(0.14);
              ParticleManager.spawnSpellBurst(nextPos, enemy.color);

              const flash = document.getElementById('spell-flash');
              flash.classList.add('active-hit');
              setTimeout(() => flash.classList.remove('active-hit'), 60);

              if (enemy.hp <= 0) {
                enemy.isSquashed = true;
                enemy.vel.set(0, 0, 0);
                score += 200;
                document.getElementById('hud-score').innerText = score;
                Audio.playBossDefeat();
                addShake(0.6);
                spawnPopup(enemy.mesh.position.clone(), 'TITAN SLAIN +200', '#ffcc00');
                registerKill(enemy.mesh.position.clone());
                for (let k = 0; k < 4; k++) ParticleManager.spawnSpellBurst(enemy.mesh.position, enemy.color);

                // Slaying the Titan wins the boss level (after a beat to enjoy it)
                setTimeout(() => { if (gameState === 'PLAYING') levelComplete(); }, 1500);
              } else {
                spawnPopup(nextPos.clone(), `${enemy.hp}/${enemy.maxHp}`, '#ff66ff');
              }
            } else {
              score += 20;
              document.getElementById('hud-score').innerText = score;

              Audio.playPop();
              Audio.playHitMarker();
              hitMarker();
              addShake(0.08);
              ParticleManager.spawnSpellBurst(enemy.mesh.position, enemy.color);

              const flash = document.getElementById('spell-flash');
              flash.classList.add('active-hit');
              setTimeout(() => flash.classList.remove('active-hit'), 80);

              enemy.isSquashed = true;
              enemy.vel.set(0, 0, 0);
              registerKill(enemy.mesh.position.clone());

              if (Math.random() < 0.3) {
                const dropY = enemy.onPlatform ? enemy.mesh.position.y : 1.0;
                World.spawnHealthKit(enemy.mesh.position.x, dropY, enemy.mesh.position.z);
              }
            }
          } else {
            World.spawnShield(enemy.mesh.position);
            Audio.playDeflect();

            const flash = document.getElementById('spell-flash');
            flash.classList.add('active-deflect');
            setTimeout(() => flash.classList.remove('active-deflect'), 90);
          }
          break;
        }
      }

      if (!hasHit) {
        const limitX = 39.5;
        const limitZ = 39.5;
        if (Math.abs(nextPos.x) >= limitX || Math.abs(nextPos.z) >= limitZ || nextPos.y <= 0.1 || nextPos.y >= 35) {
          hasHit = true;
          ParticleManager.spawnSpellBurst(nextPos, bolt.color);
        }

        if (!hasHit) {
          colliders.forEach(col => {
            if (hasHit) return;

            if (col.type === 'cylinder') {
              const dx = nextPos.x - col.x;
              const dz = nextPos.z - col.z;
              const dist2D = Math.sqrt(dx*dx + dz*dz);
              if (dist2D < col.radius && nextPos.y < col.topY && nextPos.y > col.bottomY) {
                hasHit = true;
                ParticleManager.spawnSpellBurst(nextPos, bolt.color);
              }
            }
            else if (col.type === 'box') {
              if (nextPos.x > col.minX && nextPos.x < col.maxX &&
                  nextPos.z > col.minZ && nextPos.z < col.maxZ &&
                  nextPos.y > col.bottomY && nextPos.y < col.topY) {
                hasHit = true;
                ParticleManager.spawnSpellBurst(nextPos, bolt.color);
              }
            }
          });
        }
      }

      if (hasHit) {
        scene.remove(bolt.mesh);
        bolt.mesh.geometry.dispose();
        bolt.mesh.material.dispose();
      } else {
        remaining.push(bolt);
      }
    }
  });

  spellBolts.length = 0;
  spellBolts.push(...remaining);
}

function updatePlayer(dt) {
  Physics.update(dt, Input.keys, () => {
    Audio.playJump();
  });

  camera.rotation.order = 'YXZ';
  camera.rotation.y = Physics.yaw;
  camera.rotation.x = Physics.pitch;
  camera.position.copy(Physics.position);

  // Screen shake (decays quickly) applied as a small positional jitter
  if (shakeMag > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shakeMag;
    camera.position.y += (Math.random() - 0.5) * shakeMag;
    camera.position.z += (Math.random() - 0.5) * shakeMag;
    shakeMag -= shakeMag * 8.0 * dt;
  } else {
    shakeMag = 0;
  }

  // Sprint FOV kick for a sense of speed
  const targetFOV = Physics.isSprinting ? baseFOV + 8 : baseFOV;
  if (Math.abs(camera.fov - targetFOV) > 0.05) {
    camera.fov += (targetFOV - camera.fov) * Math.min(1, 8 * dt);
    camera.updateProjectionMatrix();
  }
  if (Physics.isSprinting && !wasSprinting) Audio.playDash();
  wasSprinting = Physics.isSprinting;

  // Reticle reflects movement (subtle expand while moving fast)
  const reticle = document.getElementById('reticle');
  if (reticle) {
    const fast = Physics.isSprinting;
    reticle.classList.toggle('moving', fast);
  }

  // Blaster walking bob
  const hasWalked = Math.abs(Physics.velocity.x) > 0.1 || Math.abs(Physics.velocity.z) > 0.1;
  const walkTimer = performance.now() * 0.012;

  if (hasWalked && Physics.position.y <= Physics.height + 0.05) {
    blasterGroup.position.y = Math.sin(walkTimer) * 0.016;
    blasterGroup.position.x = Math.cos(walkTimer * 0.6) * 0.008;
  } else {
    blasterGroup.position.set(0, 0, 0);
  }

  // Blaster shooting recoil
  if (blasterRecoil > 0.002) {
    blasterRecoil -= 2.0 * dt;
    blasterGroup.position.z = blasterRecoil;
    blasterGroup.rotation.x = -blasterRecoil * 0.65;
  } else {
    blasterRecoil = 0;
    blasterGroup.position.z = 0;
    blasterGroup.rotation.x = 0;
  }
}

function updateHealthUI() {
  const bar = document.getElementById('hud-health-bar');
  const val = document.getElementById('hud-health-val');
  if (bar && val) {
    bar.style.width = `${playerHealth}%`;
    val.innerText = `${playerHealth} HP`;
    if (playerHealth <= 30) {
      bar.classList.add('low-health');
    } else {
      bar.classList.remove('low-health');
    }
  }
}

function updateEnemyAttacks(dt) {
  if (iframeTimer > 0) {
    iframeTimer -= dt;
    const healthPanel = document.querySelector('.health-panel');
    if (healthPanel) {
      healthPanel.style.opacity = Math.floor(performance.now() * 0.015) % 2 === 0 ? '0.4' : '1.0';
    }
  } else {
    const healthPanel = document.querySelector('.health-panel');
    if (healthPanel) healthPanel.style.opacity = '1.0';
  }

  const playerCenter = Physics.position.clone();
  playerCenter.y -= 1.0;

  const dmg = levelConfig.enemyDamage || 20;

  orbs.forEach(enemy => {
    if (enemy.isSquashed) return;

    const enemyCenter = enemy.mesh.position.clone();
    if (enemy.type === 'arcane' && !enemy.isBoss) {
      enemyCenter.y -= 0.2;
    }

    const hitRadius = enemy.hitRadius || 1.6;
    const dist = playerCenter.distanceTo(enemyCenter);
    if (dist < hitRadius) {
      if (iframeTimer <= 0) {
        playerHealth = Math.max(0, playerHealth - dmg);
        updateHealthUI();
        Audio.playHurt();
        addShake(0.3);

        const flash = document.getElementById('spell-flash');
        if (flash) {
          flash.classList.add('active-hurt');
          setTimeout(() => flash.classList.remove('active-hurt'), 150);
        }

        const dx = Physics.position.x - enemy.mesh.position.x;
        const dz = Physics.position.z - enemy.mesh.position.z;
        const dist2D = Math.sqrt(dx * dx + dz * dz) || 1.0;
        Physics.applyKnockback(dx / dist2D, dz / dist2D, 18.0);

        iframeTimer = 1.2;

        if (playerHealth <= 0) {
          triggerGameOver();
        }
      }
    }
  });
}

// Incoming enemy projectiles hitting the player
function updateEnemyBolts() {
  const playerCenter = Physics.position.clone();
  playerCenter.y -= 1.0;
  const hitR = 1.3;

  for (let i = enemyBolts.length - 1; i >= 0; i--) {
    const b = enemyBolts[i];
    if (playerCenter.distanceTo(b.mesh.position) < hitR) {
      // Always consume the bolt; only wound outside i-frames
      ParticleManager.spawnSpellBurst(b.mesh.position, b.color);
      if (iframeTimer <= 0) {
        playerHealth = Math.max(0, playerHealth - b.damage);
        updateHealthUI();
        Audio.playHurt();
        addShake(0.28);

        const flash = document.getElementById('spell-flash');
        if (flash) {
          flash.classList.add('active-hurt');
          setTimeout(() => flash.classList.remove('active-hurt'), 150);
        }

        const dx = Physics.position.x - b.mesh.position.x;
        const dz = Physics.position.z - b.mesh.position.z;
        const d2 = Math.sqrt(dx * dx + dz * dz) || 1.0;
        Physics.applyKnockback(dx / d2, dz / d2, 10.0);

        iframeTimer = 1.0;
        if (playerHealth <= 0) triggerGameOver();
      }

      scene.remove(b.mesh);
      b.mesh.geometry.dispose();
      b.mesh.material.dispose();
      enemyBolts.splice(i, 1);
    }
  }
}

function updateHealthKitsCollection(dt) {
  const playerCenter = Physics.position.clone();
  playerCenter.y -= 1.0;

  const collectionRadius = 1.6;

  for (let i = healthKits.length - 1; i >= 0; i--) {
    const kit = healthKits[i];
    const dist = playerCenter.distanceTo(kit.mesh.position);

    if (dist < collectionRadius) {
      playerHealth = Math.min(maxHealth, playerHealth + 30);
      updateHealthUI();
      Audio.playHeal();

      const flash = document.getElementById('spell-flash');
      if (flash) {
        flash.classList.add('active-heal');
        setTimeout(() => flash.classList.remove('active-heal'), 150);
      }

      ParticleManager.spawnSpellBurst(kit.mesh.position, 0x55ff55);

      scene.remove(kit.mesh);
      kit.mesh.traverse(child => {
        if (child.isMesh) {
          child.geometry.dispose();
          child.material.dispose();
        }
      });
      healthKits.splice(i, 1);
    }
  }
}

function spawnTimedHealthKit() {
  // Use the CURRENT level's real reachable tops so kits never float unreachably
  const tops = World.platformTops.concat(World.pipeTops);
  if (Math.random() < 0.55 || tops.length === 0) {
    // On the ground
    const sx = (Math.random() - 0.5) * 60;
    const sz = -25 + Math.random() * 50;
    World.spawnHealthKit(sx, 1.0, sz);
  } else {
    // Atop a pipe or platform that the player can actually jump to
    const t = tops[Math.floor(Math.random() * tops.length)];
    World.spawnHealthKit(t.x, t.topY + 1.0, t.z);
  }
}

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.1);

  if (gameState === 'PLAYING') {
    if (fireCooldown > 0) fireCooldown -= dt;

    // Boss levels are won by defeating the Titan, not by the clock
    const bossLevel = !!levelConfig.boss;
    if (!bossLevel) {
      timerValue -= dt;
      document.getElementById('hud-timer').innerText = Math.max(0, Math.ceil(timerValue));
    }

    if (!bossLevel && timerValue <= 0) {
      levelComplete();
    } else {
      // Combo streak window
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) { combo = 0; updateComboUI(); }
      }

      updatePlayer(dt);
      updateSpells(dt);

      // Feed the AI director: thriving players get pressed harder (more critical)
      const perf = (playerHealth > 70 ? 0.35 : 0) + Math.min(0.6, combo * 0.06);
      AI.setPressure(perf);

      World.update(dt, Physics.position, Physics.velocity);

      // Danger vignette pulses with how hard the squad is pressing you
      const danger = document.getElementById('danger-vignette');
      if (danger) danger.style.opacity = Math.min(0.6, AI.threat * 0.6).toFixed(2);

      updateCoinCollection();
      updateEnemySquashing();
      updateEnemyAttacks(dt);
      updateEnemyBolts();
      updateHealthKitsCollection(dt);
      updateBossUI();

      // Timed health kit spawns
      healthKitSpawnTimer -= dt;
      if (healthKitSpawnTimer <= 0) {
        const base = levelConfig.healthKitInterval || 15;
        healthKitSpawnTimer = base + Math.random() * base;
        spawnTimedHealthKit();
      }
    }
  }

  ParticleManager.update(dt);
  renderFrame();
}

function onWindowResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);

  if (renderTarget && postMaterial) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    renderTarget.setSize(size.x, size.y);
    postMaterial.uniforms.uResY.value = size.y;
  }
}

// Dom initializers
window.addEventListener('DOMContentLoaded', () => {
  init3D();
  animate();

  document.getElementById('btn-start').addEventListener('click', startGame);

  document.getElementById('btn-resume').addEventListener('click', () => {
    renderer.domElement.requestPointerLock();
  });

  document.getElementById('btn-restart').addEventListener('click', () => {
    if (pendingRestart === 'retry') {
      // Replay the failed level from its starting score
      Audio.startMusic();
      score = scoreAtLevelStart;
      document.getElementById('hud-score').innerText = score;
      loadLevel(currentLevel);
    } else {
      startGame();
    }
  });

  document.getElementById('btn-next-level').addEventListener('click', () => {
    loadLevel(currentLevel + 1);
  });

  // Click on spell HUD slot directly
  const slots = document.querySelectorAll('.spell-slot');
  slots.forEach(slot => {
    slot.addEventListener('click', () => {
      if (gameState !== 'PLAYING') return;
      selectedSpellIndex = parseInt(slot.getAttribute('data-spell'));
      updateActiveSpellSlot();
      Audio.playCast('freeze');
    });
  });
});
