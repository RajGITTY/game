/* ==========================================================================
   Aethergard: Elemental FPS - World Generator
   Per-level layouts, ranged casters, and a final-level boss.
   ========================================================================== */

import * as THREE from 'three';
import { ParticleManager } from './particles.js';
import { Audio } from './audio.js';
import { AI } from './ai.js';

// Exports for physics, main, and audio
export const colliders = [];
export const orbs = [];          // Walking elemental enemies (+ boss)
export const coins = [];         // Floating gold coins
export const activeShields = []; // Guard domes on wrong element hit
export const clouds = [];         // Floating background ambience
export const healthKits = [];    // Floating health kits
export const enemyBolts = [];    // Incoming projectiles fired at the player

// Enemy archetypes (color + weakness). Casters fire ranged bolts.
const ENEMY_CONFIGS = [
  { type: 'fire', weakness: 'freeze', color: 0xff3300, ranged: false },
  { type: 'freeze', weakness: 'fire', color: 0x33ccff, ranged: true },
  { type: 'lightning', weakness: 'earth', color: 0xffdd00, ranged: true },
  { type: 'earth', weakness: 'lightning', color: 0x55ff55, ranged: false },
  { type: 'arcane', weakness: 'arcane', color: 0xcc33ff, ranged: true }
];

// -------------------------------------------------------------------------
// Level layouts: each defines warp pipes (cylinders) + platform rows (boxes).
// A "platform" is a row of 2-unit blocks along an axis at a fixed coord.
// -------------------------------------------------------------------------
// NOTE: standable tops are kept within the player's double-jump reach (~8u).
// Pipes peak around 6.5 and platforms step up so taller spots are also
// reachable by hopping pipe -> platform. Nothing here is a dead end.
const LAYOUTS = {
  plains: {
    pipes: [
      { x: -16, z: -16, h: 3.0 }, { x: 16, z: -8, h: 4.5 },
      { x: -12, z: 12, h: 6.0 }, { x: 14, z: 16, h: 3.5 }
    ],
    platforms: [
      { axis: 'x', fixed: -20, top: 4.0, from: -6, to: 6, questionAt: 0 },
      { axis: 'x', fixed: 4, top: 5.5, from: -16, to: -10, questionAt: -10 },
      { axis: 'x', fixed: 10, top: 6.5, from: 10, to: 16, questionAt: 10 }
    ]
  },
  dunes: {
    pipes: [
      { x: -20, z: -10, h: 3.5 }, { x: 20, z: -10, h: 5.0 },
      { x: 0, z: -24, h: 4.5 }, { x: -10, z: 18, h: 3.0 }, { x: 12, z: 16, h: 6.0 }
    ],
    platforms: [
      { axis: 'z', fixed: -22, top: 5.0, from: -6, to: 6, questionAt: 0 },
      { axis: 'x', fixed: 14, top: 3.5, from: -6, to: 2, questionAt: -2 },
      { axis: 'x', fixed: 0, top: 6.5, from: 6, to: 14, questionAt: 10 }
    ]
  },
  caverns: {
    pipes: [
      { x: -14, z: -14, h: 4.5 }, { x: 14, z: -14, h: 5.5 },
      { x: -14, z: 14, h: 5.5 }, { x: 14, z: 14, h: 4.5 }, { x: 0, z: 0, h: 6.5 }
    ],
    platforms: [
      { axis: 'x', fixed: -22, top: 4.0, from: -4, to: 4, questionAt: 0 },
      { axis: 'x', fixed: 22, top: 4.0, from: -4, to: 4, questionAt: 0 },
      { axis: 'z', fixed: 0, top: 5.5, from: -10, to: -2, questionAt: -6 }
    ]
  },
  peaks: {
    pipes: [
      { x: -18, z: -18, h: 3.0 }, { x: -18, z: 18, h: 5.5 },
      { x: 18, z: -18, h: 5.5 }, { x: 18, z: 18, h: 3.0 }
    ],
    platforms: [
      { axis: 'x', fixed: -10, top: 4.0, from: -10, to: -2, questionAt: -6 },
      { axis: 'x', fixed: 0, top: 5.5, from: 2, to: 10, questionAt: 6 },
      { axis: 'x', fixed: 10, top: 6.5, from: -4, to: 4, questionAt: 0 }
    ]
  },
  citadel: {
    pipes: [
      { x: -16, z: 0, h: 5.5 }, { x: 16, z: 0, h: 5.5 },
      { x: 0, z: -16, h: 5.5 }, { x: 0, z: 16, h: 5.5 },
      { x: -12, z: -12, h: 4.0 }, { x: 12, z: 12, h: 4.0 }
    ],
    platforms: [
      { axis: 'x', fixed: -22, top: 6.0, from: -4, to: 4, questionAt: 0 },
      { axis: 'x', fixed: 22, top: 6.0, from: -4, to: 4, questionAt: 0 }
    ]
  }
};

const _ZERO = new THREE.Vector3();

// Default level theming/difficulty (overridden per-level by levels.js configs)
const DEFAULT_CONFIG = {
  layout: 'plains',
  boss: false,
  groundBase: '#55aa33',
  groundBlade: '#66bb44',
  brickTint: 0xffffff,
  pipeColor: 0x00a800,
  ambientColor: 0xddeeff,
  ambientIntensity: 0.95,
  sunColor: 0xfff8ee,
  sunIntensity: 1.2,
  enemyMax: 8,
  enemySpeedMul: 1.0,
  enemyDamage: 20
};

class WorldGenerator {
  constructor() {
    this.scene = null;
    this.config = DEFAULT_CONFIG;
    this.enemySpeedMul = 1.0;
    this.allowRespawn = true;

    this.platformTops = []; // derived patrol/coin anchors
    this.pipeTops = [];
    this.boss = null;

    // Materials
    this.grassMaterial = null;
    this.brickMaterial = null;
    this.questionMaterial = null;
    this.pipeMaterial = null;
    this.goldMaterial = null;
    this.cloudMaterial = null;
  }

  init(scene, config) {
    this.scene = scene;
    this.config = Object.assign({}, DEFAULT_CONFIG, config || {});
    this.enemySpeedMul = this.config.enemySpeedMul;
    this.allowRespawn = true;
    this.clear();

    const layout = LAYOUTS[this.config.layout] || LAYOUTS.plains;

    // Reset the tactical AI director for this level's difficulty
    AI.setLevel(this.config);

    this.createProceduralMaterials();
    this.setupLighting();
    this.buildGround();
    this.buildWarpPipes(layout.pipes);
    this.buildPlatforms(layout.platforms);
    this.spawnCoins();
    this.spawnClouds();
    this.spawnWalkingEnemies();
    if (this.config.boss) this.spawnBoss();
  }

  clear() {
    colliders.length = 0;
    this.platformTops = [];
    this.pipeTops = [];
    this.boss = null;

    const removeList = (list) => {
      list.forEach(item => {
        const mesh = item.mesh || item;
        this.scene?.remove(mesh);
        mesh.traverse(child => {
          if (child.isMesh) {
            child.geometry.dispose();
            if (Array.isArray(child.material)) {
              child.material.forEach(m => m.dispose());
            } else {
              child.material.dispose();
            }
          }
        });
      });
      list.length = 0;
    };

    removeList(orbs);
    removeList(coins);
    removeList(activeShields);
    removeList(clouds);
    removeList(healthKits);

    // Enemy bolts are simple meshes
    enemyBolts.forEach(b => {
      this.scene?.remove(b.mesh);
      b.mesh.geometry.dispose();
      b.mesh.material.dispose();
    });
    enemyBolts.length = 0;
  }

  createProceduralMaterials() {
    const cfg = this.config;

    // 1. Ground Canvas (themed base + speckle blades)
    const grassCanvas = document.createElement('canvas');
    grassCanvas.width = 128;
    grassCanvas.height = 128;
    const gCtx = grassCanvas.getContext('2d');
    gCtx.fillStyle = cfg.groundBase;
    gCtx.fillRect(0, 0, 128, 128);
    gCtx.fillStyle = cfg.groundBlade;
    for (let i = 0; i < 40; i++) {
      const rx = Math.random() * 128;
      const ry = Math.random() * 128;
      gCtx.fillRect(rx, ry, 4, 8);
    }
    const grassTex = new THREE.CanvasTexture(grassCanvas);
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    this.grassMaterial = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.9, metalness: 0.1 });

    // 2. Brick Platform Canvas
    const brickCanvas = document.createElement('canvas');
    brickCanvas.width = 64;
    brickCanvas.height = 64;
    const bCtx = brickCanvas.getContext('2d');
    bCtx.fillStyle = '#c84c0c';
    bCtx.fillRect(0, 0, 64, 64);
    bCtx.fillStyle = '#000000';
    bCtx.fillRect(0, 30, 64, 4);
    bCtx.fillRect(0, 60, 64, 4);
    bCtx.fillRect(30, 0, 4, 30);
    bCtx.fillRect(60, 30, 4, 34);
    bCtx.fillStyle = '#ffaa66';
    bCtx.fillRect(1, 1, 28, 3);
    bCtx.fillRect(1, 1, 3, 28);
    bCtx.fillRect(1, 31, 58, 3);
    bCtx.fillRect(1, 31, 3, 28);
    const brickTex = new THREE.CanvasTexture(brickCanvas);
    this.brickMaterial = new THREE.MeshStandardMaterial({ map: brickTex, color: cfg.brickTint, roughness: 0.7, metalness: 0.1 });

    // 3. Question Block Canvas
    const qCanvas = document.createElement('canvas');
    qCanvas.width = 128;
    qCanvas.height = 128;
    const qCtx = qCanvas.getContext('2d');
    qCtx.fillStyle = '#fc9838';
    qCtx.fillRect(0, 0, 128, 128);
    qCtx.lineWidth = 8;
    qCtx.strokeStyle = '#441100';
    qCtx.strokeRect(4, 4, 120, 120);
    qCtx.font = 'bold 72px "Press Start 2P", Courier, monospace';
    qCtx.fillStyle = '#ffffff';
    qCtx.textAlign = 'center';
    qCtx.textBaseline = 'middle';
    qCtx.shadowColor = '#000000';
    qCtx.shadowBlur = 0;
    qCtx.shadowOffsetX = 6;
    qCtx.shadowOffsetY = 6;
    qCtx.fillText('?', 64, 64);
    qCtx.fillStyle = '#441100';
    qCtx.shadowColor = 'transparent';
    qCtx.fillRect(14, 14, 8, 8);
    qCtx.fillRect(106, 14, 8, 8);
    qCtx.fillRect(14, 106, 8, 8);
    qCtx.fillRect(106, 106, 8, 8);
    const qTex = new THREE.CanvasTexture(qCanvas);
    this.questionMaterial = new THREE.MeshStandardMaterial({ map: qTex, roughness: 0.5, metalness: 0.1 });

    // 4. Pipe, Gold, and Cloud
    this.pipeMaterial = new THREE.MeshStandardMaterial({ color: cfg.pipeColor, roughness: 0.3, metalness: 0.2 });
    this.goldMaterial = new THREE.MeshStandardMaterial({ color: 0xffcc00, metalness: 0.8, roughness: 0.1 });
    this.cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 });
  }

  setupLighting() {
    const cfg = this.config;
    const ambientLight = new THREE.AmbientLight(cfg.ambientColor, cfg.ambientIntensity);
    this.scene.add(ambientLight);

    const sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
    sun.position.set(30, 60, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 150;
    const d = 50;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    this.scene.add(sun);
  }

  buildGround() {
    const groundGeom = new THREE.BoxGeometry(80, 2, 80);
    const ground = new THREE.Mesh(groundGeom, this.grassMaterial);
    ground.position.y = -1.0;
    ground.receiveShadow = true;
    this.grassMaterial.map.repeat.set(16, 16);
    this.scene.add(ground);

    const fenceGeomN = new THREE.BoxGeometry(80, 6, 2);
    const fenceN = new THREE.Mesh(fenceGeomN, this.brickMaterial);
    fenceN.position.set(0, 3, -40);
    fenceN.castShadow = true;
    this.brickMaterial.map.repeat.set(20, 2);
    this.scene.add(fenceN);

    const fenceS = fenceN.clone();
    fenceS.position.set(0, 3, 40);
    this.scene.add(fenceS);

    const fenceGeomE = new THREE.BoxGeometry(2, 6, 80);
    const fenceE = new THREE.Mesh(fenceGeomE, this.brickMaterial);
    fenceE.position.set(40, 3, 0);
    fenceE.castShadow = true;
    this.scene.add(fenceE);

    const fenceW = fenceE.clone();
    fenceW.position.set(-40, 3, 0);
    this.scene.add(fenceW);
  }

  buildWarpPipes(pipeSpots) {
    pipeSpots.forEach(p => {
      const pipeGroup = new THREE.Group();
      pipeGroup.position.set(p.x, 0, p.z);

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, p.h, 16), this.pipeMaterial);
      shaft.position.y = p.h / 2;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      pipeGroup.add(shaft);

      const rimHeight = 0.8;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, rimHeight, 16), this.pipeMaterial);
      rim.position.y = p.h - rimHeight / 2;
      rim.castShadow = true;
      rim.receiveShadow = true;
      pipeGroup.add(rim);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.05, 12), new THREE.MeshBasicMaterial({ color: 0x051505 }));
      cap.position.y = p.h + 0.01;
      pipeGroup.add(cap);

      this.scene.add(pipeGroup);

      colliders.push({ type: 'cylinder', x: p.x, z: p.z, radius: 2.1, bottomY: 0, topY: p.h });
      this.pipeTops.push({ x: p.x, z: p.z, topY: p.h });
    });
  }

  buildPlatforms(platforms) {
    platforms.forEach(plat => {
      const blocks = [];
      for (let v = plat.from; v <= plat.to; v += 2) blocks.push(v);

      blocks.forEach(v => {
        const x = plat.axis === 'x' ? v : plat.fixed;
        const z = plat.axis === 'x' ? plat.fixed : v;
        const isQuestion = (v === plat.questionAt);

        const geom = new THREE.BoxGeometry(2.0, 2.0, 2.0);
        const mesh = new THREE.Mesh(geom, isQuestion ? this.questionMaterial : this.brickMaterial);
        mesh.position.set(x, plat.top - 1.0, z); // top - half-height
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);

        colliders.push({
          type: 'box',
          minX: x - 1.0, maxX: x + 1.0,
          minY: plat.top - 2.0, maxY: plat.top,
          minZ: z - 1.0, maxZ: z + 1.0,
          bottomY: plat.top - 2.0, topY: plat.top
        });
      });

      const mid = (plat.from + plat.to) / 2;
      this.platformTops.push({
        x: plat.axis === 'x' ? mid : plat.fixed,
        z: plat.axis === 'x' ? plat.fixed : mid,
        topY: plat.top,
        axis: plat.axis,
        min: plat.from + 0.5,
        max: plat.to - 0.5
      });
    });
  }

  spawnCoins() {
    const coinGeom = new THREE.CylinderGeometry(0.5, 0.5, 0.12, 8);
    coinGeom.rotateX(Math.PI / 2);

    const spots = [];

    // Two ground coin arcs near the play space
    [[-10, -10], [10, 22]].forEach(([cx, cz]) => {
      for (let i = -2; i <= 2; i++) {
        spots.push({ x: cx + i * 2.5, y: 1.2 + (2 - Math.abs(i)) * 0.7, z: cz });
      }
    });

    // A coin floating above each platform and pipe top
    this.platformTops.forEach(p => spots.push({ x: p.x, y: p.topY + 1.2, z: p.z }));
    this.pipeTops.forEach(p => spots.push({ x: p.x, y: p.topY + 1.2, z: p.z }));

    spots.forEach(pos => {
      const mesh = new THREE.Mesh(coinGeom, this.goldMaterial);
      mesh.position.set(pos.x, pos.y, pos.z);
      mesh.castShadow = true;
      this.scene.add(mesh);

      coins.push({
        mesh: mesh,
        baseY: pos.y,
        spinSpeed: 2.5 + Math.random() * 1.5,
        floatSeed: Math.random() * 50
      });
    });
  }

  spawnClouds() {
    for (let i = 0; i < 12; i++) {
      const cloudGroup = new THREE.Group();
      const cx = (Math.random() - 0.5) * 90;
      const cy = 20.0 + Math.random() * 10.0;
      const cz = (Math.random() - 0.5) * 90;
      cloudGroup.position.set(cx, cy, cz);

      const spheresCount = 3 + Math.floor(Math.random() * 3);
      for (let j = 0; j < spheresCount; j++) {
        const rad = 1.5 + Math.random() * 2.0;
        const sphereMesh = new THREE.Mesh(new THREE.SphereGeometry(rad, 8, 8), this.cloudMaterial);
        sphereMesh.position.set(
          (j - spheresCount / 2) * 1.8,
          (Math.random() - 0.5) * 0.5,
          (Math.random() - 0.5) * 0.8
        );
        cloudGroup.add(sphereMesh);
      }

      this.scene.add(cloudGroup);
      clouds.push({ mesh: cloudGroup, speed: 0.5 + Math.random() * 1.5 });
    }
  }

  spawnWalkingEnemies() {
    const enemyCount = this.config.enemyMax;
    const platformCount = Math.min(this.platformTops.length, Math.max(0, Math.floor(enemyCount / 3)));

    for (let i = 0; i < enemyCount; i++) {
      const conf = ENEMY_CONFIGS[Math.floor(Math.random() * ENEMY_CONFIGS.length)];

      let ex = 0, ez = 0, ey = 0.8;
      let onPlatform = false, patrolRange = null;

      if (i < platformCount) {
        const p = this.platformTops[i];
        onPlatform = true;
        ey = p.topY + 0.8;
        if (p.axis === 'x') { ex = p.x; ez = p.z; }
        else { ex = p.x; ez = p.z; }
        patrolRange = { min: p.min, max: p.max, axis: p.axis };
        // seed position within range
        if (p.axis === 'x') ex = p.min + Math.random() * (p.max - p.min);
        else ez = p.min + Math.random() * (p.max - p.min);
      } else {
        ex = (Math.random() - 0.5) * 60;
        ez = -25 + Math.random() * 50;
      }

      const enemy = this.createWalkingEnemyMesh(conf, ex, ey, ez, onPlatform, patrolRange);
      this.scene.add(enemy.mesh);
      orbs.push(enemy);
    }
  }

  createWalkingEnemyMesh(conf, x, y, z, onPlatform, patrolRange) {
    const group = new THREE.Group();
    const actualY = (conf.type === 'arcane' && !onPlatform) ? 2.5 : y;
    group.position.set(x, actualY, z);

    const coreGroup = new THREE.Group();
    coreGroup.name = 'core';
    group.add(coreGroup);

    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x2d2d34, roughness: 0.5, metalness: 0.8 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0x5a5a66, roughness: 0.4, metalness: 0.8 });
    const coreGlowMat = new THREE.MeshStandardMaterial({ color: conf.color, emissive: conf.color, emissiveIntensity: 1.2, roughness: 0.2 });
    const eyeGlowMat = new THREE.MeshBasicMaterial({ color: conf.color });
    const elementalMaterials = [coreGlowMat, eyeGlowMat];

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.6, 8), darkMetalMat);
    torso.position.y = 0.1; torso.castShadow = true; torso.receiveShadow = true;
    coreGroup.add(torso);

    const chestCore = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), coreGlowMat);
    chestCore.position.set(0, 0.18, 0.18);
    coreGroup.add(chestCore);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), silverMat);
    head.position.y = 0.5; head.castShadow = true;
    coreGroup.add(head);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 8), darkMetalMat);
    neck.position.y = 0.38;
    coreGroup.add(neck);

    const shoulderL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), darkMetalMat);
    shoulderL.position.set(-0.32, 0.3, 0); shoulderL.castShadow = true;
    coreGroup.add(shoulderL);
    const shoulderR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), darkMetalMat);
    shoulderR.position.set(0.32, 0.3, 0); shoulderR.castShadow = true;
    coreGroup.add(shoulderR);

    const armLGroup = new THREE.Group();
    armLGroup.position.set(-0.32, 0.2, 0);
    const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.35, 6), darkMetalMat);
    armL.position.y = -0.15; armL.castShadow = true;
    const handL = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), coreGlowMat);
    handL.position.y = -0.32;
    armLGroup.add(armL, handL);
    coreGroup.add(armLGroup);

    const armRGroup = new THREE.Group();
    armRGroup.position.set(0.32, 0.2, 0);
    const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.35, 6), darkMetalMat);
    armR.position.y = -0.15; armR.castShadow = true;
    const handR = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), coreGlowMat);
    handR.position.y = -0.32;
    armRGroup.add(armR, handR);
    coreGroup.add(armRGroup);

    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.2), darkMetalMat);
    hips.position.y = -0.25; hips.castShadow = true;
    coreGroup.add(hips);

    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), eyeGlowMat);
    eyeL.position.set(-0.08, 0.54, 0.14);
    coreGroup.add(eyeL);
    const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), eyeGlowMat);
    eyeR.position.set(0.08, 0.54, 0.14);
    coreGroup.add(eyeR);

    const pupilMatL = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const pupilMatR = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const pupilL = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), pupilMatL);
    pupilL.position.set(-0.08, 0.54, 0.185);
    coreGroup.add(pupilL);
    const pupilR = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), pupilMatR);
    pupilR.position.set(0.08, 0.54, 0.185);
    coreGroup.add(pupilR);

    const footMat = new THREE.MeshStandardMaterial({ color: 0x1d1d24, roughness: 0.8 });
    const legLGroup = new THREE.Group();
    legLGroup.position.set(-0.14, -0.3, 0);
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.4, 8), darkMetalMat);
    legL.position.y = -0.2; legL.castShadow = true;
    const footL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.22), footMat);
    footL.position.set(0, -0.4, 0.06); footL.castShadow = true;
    legLGroup.add(legL, footL);
    coreGroup.add(legLGroup);

    const legRGroup = new THREE.Group();
    legRGroup.position.set(0.14, -0.3, 0);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.4, 8), darkMetalMat);
    legR.position.y = -0.2; legR.castShadow = true;
    const footR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.22), footMat);
    footR.position.set(0, -0.4, 0.06); footR.castShadow = true;
    legRGroup.add(legR, footR);
    coreGroup.add(legRGroup);

    const accGroup = new THREE.Group();
    accGroup.name = 'acc';
    this.attachAccessories(conf.type, accGroup);
    coreGroup.add(accGroup);

    // Platform patrollers move along their patrol axis; ground roamers wander
    let vx, vz;
    if (onPlatform) {
      const alongZ = patrolRange && patrolRange.axis === 'z';
      vx = alongZ ? 0 : 1.6;
      vz = alongZ ? 1.6 : 0;
    } else {
      vx = (0.8 + Math.random() * 1.5) * (Math.random() < 0.5 ? -1 : 1);
      vz = (0.8 + Math.random() * 1.5) * (Math.random() < 0.5 ? -1 : 1);
    }

    return {
      mesh: group,
      core: coreGroup,
      accGroup: accGroup,
      feet: [legLGroup, legRGroup],
      type: conf.type,
      weakness: conf.weakness,
      color: conf.color,
      vel: new THREE.Vector3(vx, 0, vz),
      onPlatform: onPlatform,
      patrolRange: patrolRange,
      baseY: actualY,
      seed: Math.random() * 100,
      isSquashed: false,
      squashTimer: 0,
      pupilMaterials: [pupilMatL, pupilMatR],
      elementalMaterials: elementalMaterials,
      isChasing: false,
      isRanged: !!conf.ranged,
      fireTimer: 2.0 + Math.random() * 3.0,
      hitRadius: 1.6,
      isBoss: false
    };
  }

  // The Void Titan: a towering arcane golem with a health pool
  spawnBoss() {
    const conf = { type: 'arcane', weakness: 'arcane', color: 0xcc33ff, ranged: true };
    const boss = this.createWalkingEnemyMesh(conf, 0, 3.0, -22, false, null);

    boss.mesh.scale.setScalar(3.4);
    boss.mesh.position.set(0, 4.2, -28);
    boss.baseY = 4.2;
    boss.isBoss = true;
    boss.isRanged = true;
    boss.hp = 14;
    boss.maxHp = 14;
    boss.hitRadius = 3.2;
    boss.fireTimer = 2.5;
    boss.vel.set(0.6, 0, 0);

    // Menacing red boss aura light
    const aura = new THREE.PointLight(0xaa22ff, 2.5, 22, 1.0);
    aura.position.y = 0.4;
    boss.mesh.add(aura);

    this.scene.add(boss.mesh);
    orbs.push(boss);
    this.boss = boss;
  }

  attachAccessories(type, group) {
    if (type === 'fire') {
      const bladeGeom = new THREE.ConeGeometry(0.08, 0.6, 6);
      bladeGeom.translate(0, 0.3, 0);
      const bladeMat = new THREE.MeshStandardMaterial({ color: 0xff3300, emissive: 0xffaa00, emissiveIntensity: 1.5, roughness: 0.2 });
      const blade = new THREE.Mesh(bladeGeom, bladeMat);
      blade.position.set(0.32, -0.12, 0.1);
      blade.rotation.x = Math.PI / 3;
      group.add(blade);

      const plumeGeom = new THREE.ConeGeometry(0.05, 0.2, 5);
      plumeGeom.translate(0, 0.1, 0);
      const plumeMat = new THREE.MeshStandardMaterial({ color: 0xff5500, emissive: 0xff2200, emissiveIntensity: 1.0 });
      const plumeL = new THREE.Mesh(plumeGeom, plumeMat);
      plumeL.position.set(-0.32, 0.38, 0); plumeL.rotation.z = Math.PI / 6;
      const plumeR = new THREE.Mesh(plumeGeom, plumeMat);
      plumeR.position.set(0.32, 0.38, 0); plumeR.rotation.z = -Math.PI / 6;
      group.add(plumeL, plumeR);
    }
    else if (type === 'freeze') {
      const staffGroup = new THREE.Group();
      staffGroup.position.set(0.32, -0.12, 0.1);
      staffGroup.rotation.x = Math.PI / 4;
      const shaftMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), shaftMat);
      shaft.position.y = 0.1; staffGroup.add(shaft);
      const crystalMat = new THREE.MeshStandardMaterial({ color: 0x33ccff, emissive: 0x0099ff, emissiveIntensity: 1.5, roughness: 0.1 });
      const crystal = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.25, 5), crystalMat);
      crystal.position.y = 0.55; staffGroup.add(crystal);
      group.add(staffGroup);

      const crownGroup = new THREE.Group();
      crownGroup.position.set(0, 0.68, 0);
      const spikeGeom = new THREE.ConeGeometry(0.03, 0.15, 4);
      spikeGeom.translate(0, 0.075, 0);
      const iceMat = new THREE.MeshBasicMaterial({ color: 0x88e5ff });
      for (let j = 0; j < 5; j++) {
        const spike = new THREE.Mesh(spikeGeom, iceMat);
        const angle = (j / 5) * Math.PI * 2;
        spike.position.set(Math.cos(angle) * 0.12, 0, Math.sin(angle) * 0.12);
        spike.rotation.x = Math.sin(angle) * 0.3;
        spike.rotation.z = -Math.cos(angle) * 0.3;
        crownGroup.add(spike);
      }
      group.add(crownGroup);
    }
    else if (type === 'lightning') {
      const daggerMat = new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0xffea00, emissiveIntensity: 1.5, roughness: 0.1 });
      const daggerGeom = new THREE.ConeGeometry(0.03, 0.35, 4);
      daggerGeom.translate(0, 0.175, 0);
      const daggerL = new THREE.Mesh(daggerGeom, daggerMat);
      daggerL.position.set(-0.32, -0.12, 0.1); daggerL.rotation.x = Math.PI / 2.5;
      const daggerR = new THREE.Mesh(daggerGeom, daggerMat);
      daggerR.position.set(0.32, -0.12, 0.1); daggerR.rotation.x = Math.PI / 2.5;
      group.add(daggerL, daggerR);

      const hornMat = new THREE.MeshStandardMaterial({ color: 0xffea00, emissive: 0xffea00, emissiveIntensity: 0.8 });
      const hornGeom = new THREE.CylinderGeometry(0.02, 0.03, 0.25, 6);
      hornGeom.translate(0, 0.125, 0);
      const hornL = new THREE.Mesh(hornGeom, hornMat);
      hornL.position.set(-0.12, 0.65, 0.05); hornL.rotation.z = -Math.PI / 6; hornL.rotation.x = Math.PI / 12;
      const hornR = new THREE.Mesh(hornGeom, hornMat);
      hornR.position.set(0.12, 0.65, 0.05); hornR.rotation.z = Math.PI / 6; hornR.rotation.x = Math.PI / 12;
      group.add(hornL, hornR);
    }
    else if (type === 'earth') {
      const shieldMat = new THREE.MeshStandardMaterial({ color: 0x5a574e, roughness: 0.9 });
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.35, 0.08), shieldMat);
      shield.position.set(-0.45, -0.05, 0.08); shield.rotation.y = Math.PI / 6;
      group.add(shield);
      const spikeGeom = new THREE.ConeGeometry(0.04, 0.12, 5);
      spikeGeom.translate(0, 0.06, 0);
      const spikeL = new THREE.Mesh(spikeGeom, shieldMat);
      spikeL.position.set(-0.32, 0.38, 0);
      const spikeR = new THREE.Mesh(spikeGeom, shieldMat);
      spikeR.position.set(0.32, 0.38, 0);
      group.add(spikeL, spikeR);
    }
    else {
      const crownMat = new THREE.MeshStandardMaterial({ color: 0xcc33ff, emissive: 0xaa22ff, emissiveIntensity: 0.8 });
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 8), crownMat);
      crown.position.set(0, 0.78, 0);
      group.add(crown);
      const orbMat = new THREE.MeshStandardMaterial({ color: 0xcc33ff, emissive: 0xaa22ff, emissiveIntensity: 1.5, roughness: 0.1 });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), orbMat);
      orb.position.set(0.32, -0.12, 0.12);
      group.add(orb);
      const ringGeom = new THREE.TorusGeometry(0.38, 0.03, 6, 16);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xaa00ff });
      const ring = new THREE.Mesh(ringGeom, ringMat);
      ring.position.set(0, 0.1, -0.32);
      group.add(ring);
    }
  }

  spawnShield(pos) {
    if (!this.scene) return;
    const shieldGeom = new THREE.SphereGeometry(1.4, 10, 10);
    const shieldMat = new THREE.MeshBasicMaterial({ color: 0xff5555, transparent: true, opacity: 0.65, wireframe: true });
    const mesh = new THREE.Mesh(shieldGeom, shieldMat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    activeShields.push({ mesh: mesh, mat: shieldMat, age: 0, maxAge: 0.35 });
  }

  spawnHealthKit(x, y, z) {
    if (!this.scene) return;
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const boxMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), boxMat);
    box.castShadow = true; box.receiveShadow = true;
    group.add(box);

    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.72), redMat);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.72), redMat);
    group.add(crossH, crossV);

    const ringMat = new THREE.MeshStandardMaterial({ color: 0x22ff22, emissive: 0x22ff22, emissiveIntensity: 0.8, roughness: 0.2 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.05, 6, 16), ringMat);
    ring.rotation.x = Math.PI / 2;
    group.add(ring);

    const light = new THREE.PointLight(0x33ff33, 2.5, 6, 0.8);
    group.add(light);

    this.scene.add(group);
    healthKits.push({ mesh: group, baseY: y, spinSpeed: 2.0, floatSeed: Math.random() * 50 });
    ParticleManager.spawnSpellBurst(new THREE.Vector3(x, y, z), 0x55ff55);
  }

  // Spawn a slow, dodgeable projectile aimed at a target point
  spawnEnemyBolt(fromPos, toPos, color, damage, speed, silent) {
    if (!this.scene) return;
    if (!silent) Audio.playEnemyShoot();
    const mat = new THREE.MeshBasicMaterial({ color: color });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), mat);
    mesh.position.copy(fromPos);
    this.scene.add(mesh);

    const dir = toPos.clone().sub(fromPos).normalize();
    enemyBolts.push({
      mesh: mesh,
      velocity: dir.multiplyScalar(speed || 15),
      color: color,
      damage: damage,
      age: 0,
      maxAge: 4.0
    });
  }

  // Pincer reinforcement: pick an arena-edge point that flanks the player
  _flankSpawnPos(playerPos) {
    let ang;
    if (playerPos) ang = Math.atan2(playerPos.z, playerPos.x) + (Math.random() - 0.5) * Math.PI;
    else ang = Math.random() * Math.PI * 2;
    const r = 33;
    return {
      x: Math.max(-37, Math.min(37, Math.cos(ang) * r)),
      z: Math.max(-37, Math.min(37, Math.sin(ang) * r))
    };
  }

  // Boss summon: returns freshly created adds (caller keeps them alive)
  _spawnAdds(origin, count) {
    const made = [];
    for (let i = 0; i < count; i++) {
      const conf = ENEMY_CONFIGS[Math.floor(Math.random() * ENEMY_CONFIGS.length)];
      const ang = Math.random() * Math.PI * 2;
      const x = Math.max(-36, Math.min(36, origin.x + Math.cos(ang) * 6));
      const z = Math.max(-36, Math.min(36, origin.z + Math.sin(ang) * 6));
      const e = this.createWalkingEnemyMesh(conf, x, 0.8, z, false, null);
      this.scene.add(e.mesh);
      ParticleManager.spawnSpellBurst(e.mesh.position, 0xaa22ff);
      made.push(e);
    }
    return made;
  }

  // Flash the elemental glow + eyes while an enemy is winding up an attack
  _applyTelegraph(enemy, on, time) {
    if (!enemy.elementalMaterials) return;
    if (on) {
      const pulse = 1.8 + Math.sin(time * 30) * 1.4;
      enemy.elementalMaterials.forEach(m => { if (m.emissive) m.emissiveIntensity = pulse; });
      if (enemy.pupilMaterials) enemy.pupilMaterials.forEach(m => m.color.setHex(0xffffff));
      if (Math.random() < 0.4) ParticleManager.spawnTrailParticle(enemy.mesh.position, enemy.color);
      enemy._tele = true;
    } else if (enemy._tele) {
      enemy.elementalMaterials.forEach(m => { if (m.emissive) m.emissiveIntensity = 1.2; });
      enemy._tele = false;
    }
  }

  update(dt, playerPos, playerVel) {
    if (dt <= 0) return;
    const time = performance.now() * 0.001;

    // 1. Clouds
    clouds.forEach(c => {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > 50) c.mesh.position.x = -50;
    });

    // 2. Coins
    coins.forEach(coin => {
      coin.mesh.rotation.y += coin.spinSpeed * dt;
      coin.mesh.position.y = coin.baseY + Math.sin(time * 3.5 + coin.floatSeed) * 0.18;
    });

    // 3. Shields
    const remainingShields = [];
    activeShields.forEach(s => {
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.scene?.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
      } else {
        s.mesh.scale.addScalar(dt * 3.6);
        s.mat.opacity = 0.65 * (1.0 - (s.age / s.maxAge));
        remainingShields.push(s);
      }
    });
    activeShields.length = 0;
    activeShields.push(...remainingShields);

    // 4. Health kits
    const remainingKits = [];
    healthKits.forEach(kit => {
      kit.mesh.rotation.y += kit.spinSpeed * dt;
      kit.mesh.position.y = kit.baseY + Math.sin(time * 3.0 + kit.floatSeed) * 0.15;
      if (Math.random() < 0.08) ParticleManager.spawnTrailParticle(kit.mesh.position, 0x22ff22);
      remainingKits.push(kit);
    });
    healthKits.length = 0;
    healthKits.push(...remainingKits);

    // 5. Enemy projectiles (motion + lifetime; player-hit handled in main)
    const remainingBolts = [];
    enemyBolts.forEach(b => {
      b.age += dt;
      b.mesh.position.addScaledVector(b.velocity, dt);
      ParticleManager.spawnTrailParticle(b.mesh.position, b.color);
      const p = b.mesh.position;
      const dead = b.age >= b.maxAge || Math.abs(p.x) > 40 || Math.abs(p.z) > 40 || p.y < 0.2 || p.y > 32;
      if (dead) {
        this.scene?.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
      } else {
        remainingBolts.push(b);
      }
    });
    enemyBolts.length = 0;
    enemyBolts.push(...remainingBolts);

    // 6. Enemies — tactical AI (perception, FSM, steering, squad director)
    const ctx = {
      playerPos: playerPos,
      playerVel: playerVel || _ZERO,
      colliders: colliders,
      enemies: orbs,
      speedMul: this.enemySpeedMul,
      config: this.config,
      time: time
    };
    if (playerPos) AI.director.update(dt, ctx);

    const activeEnemies = [];
    orbs.forEach(enemy => {
      if (enemy.isSquashed) {
        enemy.squashTimer += dt;
        if (enemy.squashTimer >= 0.4) {
          this.scene?.remove(enemy.mesh);
          enemy.mesh.traverse(child => {
            if (child.isMesh) { child.geometry.dispose(); child.material.dispose(); }
          });
          if (enemy.isBoss) this.boss = null;

          if (this.allowRespawn && !enemy.isBoss) {
            // Pincer reinforcement: enter from an edge that flanks the player
            const spawn = this._flankSpawnPos(playerPos);
            const conf = ENEMY_CONFIGS[Math.floor(Math.random() * ENEMY_CONFIGS.length)];
            const newEnemy = this.createWalkingEnemyMesh(conf, spawn.x, 0.8, spawn.z, false, null);
            this.scene.add(newEnemy.mesh);
            ParticleManager.spawnSpellBurst(newEnemy.mesh.position, conf.color);
            activeEnemies.push(newEnemy);
          }
        } else {
          if (!enemy.isBoss) {
            enemy.mesh.scale.y = 0.15 * (1.0 - enemy.squashTimer / 0.4);
          } else {
            enemy.mesh.scale.multiplyScalar(0.90); // boss implodes
          }
          activeEnemies.push(enemy);
        }
        return;
      }

      // --- AI decides movement + actions ---
      let action = null;
      if (playerPos) {
        action = AI.think(enemy, ctx, dt);
      } else {
        enemy.vel.x *= 0.96; enemy.vel.z *= 0.96;
      }

      // --- firing (single shot or fanned volley) ---
      if (action && action.fire && action.aim) {
        const from = enemy.mesh.position.clone();
        from.y += enemy.isBoss ? 1.0 : 0.4;
        const dmg = Math.round((this.config.enemyDamage || 20) * (enemy.isBoss ? 0.7 : 0.55));
        const volley = action.volley || 1;
        if (volley > 1) {
          const spread = action.spread || 3.0;
          for (let s = 0; s < volley; s++) {
            const off = s - (volley - 1) / 2;
            const aim = action.aim.clone();
            aim.x += off * spread;
            this.spawnEnemyBolt(from, aim, enemy.color, dmg, 17, s !== 0);
          }
        } else {
          this.spawnEnemyBolt(from, action.aim, enemy.color, dmg, 16);
        }
      }

      // --- boss summons flanking adds ---
      if (action && action.summon) {
        const adds = this._spawnAdds(enemy.mesh.position, 2);
        adds.forEach(a => activeEnemies.push(a));
      }

      // --- telegraph + eye visuals ---
      this._applyTelegraph(enemy, action && action.telegraph, time);
      if (enemy.pupilMaterials && !(action && action.telegraph)) {
        const targetColor = enemy.isChasing ? 0xff0000 : 0x000000;
        enemy.pupilMaterials.forEach(m => m.color.setHex(targetColor));
      }
      if (enemy.isChasing && Math.random() < 0.1) {
        ParticleManager.spawnTrailParticle(enemy.mesh.position, enemy.color);
      }

      // --- locomotion animation ---
      const stepSpeed = enemy.isChasing ? 16.0 : 10.0;
      if (enemy.feet[0] && enemy.feet[1]) {
        enemy.feet[0].rotation.x = Math.sin(time * stepSpeed + enemy.seed) * 0.6;
        enemy.feet[1].rotation.x = -Math.sin(time * stepSpeed + enemy.seed) * 0.6;
      }
      enemy.core.rotation.z = Math.sin(time * 6.0 + enemy.seed) * 0.06;

      if (enemy.type === 'arcane') {
        const amp = enemy.isBoss ? 0.6 : 0.35;
        enemy.mesh.position.y = enemy.baseY + Math.sin(time * 3.0 + enemy.seed) * amp;
      }

      enemy.accGroup.rotation.y += dt * 1.8;
      enemy.mesh.position.addScaledVector(enemy.vel, dt);

      // --- bounds / patrol clamps (AI avoids cover; this is the safety net) ---
      if (enemy.onPlatform) {
        const posVal = enemy.mesh.position[enemy.patrolRange.axis];
        if (posVal > enemy.patrolRange.max) {
          enemy.mesh.position[enemy.patrolRange.axis] = enemy.patrolRange.max;
          enemy.vel[enemy.patrolRange.axis] = -Math.abs(enemy.vel[enemy.patrolRange.axis]);
        } else if (posVal < enemy.patrolRange.min) {
          enemy.mesh.position[enemy.patrolRange.axis] = enemy.patrolRange.min;
          enemy.vel[enemy.patrolRange.axis] = Math.abs(enemy.vel[enemy.patrolRange.axis]);
        }
      } else {
        const bound = 37.0;
        if (Math.abs(enemy.mesh.position.x) > bound) {
          enemy.mesh.position.x = Math.sign(enemy.mesh.position.x) * bound;
          enemy.vel.x *= -0.5;
        }
        if (Math.abs(enemy.mesh.position.z) > bound) {
          enemy.mesh.position.z = Math.sign(enemy.mesh.position.z) * bound;
          enemy.vel.z *= -0.5;
        }
        if (!enemy.isBoss) {
          for (let ci = 0; ci < colliders.length; ci++) {
            const col = colliders[ci];
            if (col.type !== 'cylinder') continue;
            const dx = enemy.mesh.position.x - col.x;
            const dz = enemy.mesh.position.z - col.z;
            const dd = Math.sqrt(dx * dx + dz * dz) || 0.001;
            const safety = col.radius + 0.9;
            if (dd < safety) {
              enemy.mesh.position.x = col.x + (dx / dd) * safety;
              enemy.mesh.position.z = col.z + (dz / dd) * safety;
            }
          }
        }
      }

      // face travel direction when moving
      if (Math.abs(enemy.vel.x) > 0.05 || Math.abs(enemy.vel.z) > 0.05) {
        enemy.core.rotation.y = Math.atan2(enemy.vel.x, enemy.vel.z);
      }

      activeEnemies.push(enemy);
    });

    orbs.length = 0;
    orbs.push(...activeEnemies);
  }
}

export const World = new WorldGenerator();
export { WorldGenerator };
