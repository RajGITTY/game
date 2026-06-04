/* ==========================================================================
   Aethergard: Elemental FPS - Level Progression Definitions
   --------------------------------------------------------------------------
   Each level is a "survive the clock" arena. Hold out against escalating
   elemental golems until the timer runs out, then warp to the next trial.
   Difficulty scales: more foes, faster chases, harder hits, denser fog.
   ========================================================================== */

export const LEVELS = [
  {
    id: 1,
    name: 'MUSHROOM PLAINS',
    subtitle: 'A gentle green courtyard to find your footing.',
    layout: 'plains',
    boss: false,
    // Survival
    surviveTime: 40,
    // Sky & atmosphere
    skyColor: 0x5c94fc,        // Classic vibrant blue
    fogColor: 0x5c94fc,
    fogDensity: 0.010,
    ambientColor: 0xddeeff,
    ambientIntensity: 0.95,
    sunColor: 0xfff8ee,
    sunIntensity: 1.2,
    // Terrain palette
    groundBase: '#55aa33',
    groundBlade: '#66bb44',
    brickTint: 0xffffff,
    pipeColor: 0x00a800,
    // Combat
    enemyMax: 6,
    enemySpeedMul: 1.0,
    enemyDamage: 15,
    healthKitInterval: 14
  },
  {
    id: 2,
    name: 'SUNBAKED DUNES',
    subtitle: 'Scorching sands. The golems march faster here.',
    layout: 'dunes',
    boss: false,
    surviveTime: 45,
    skyColor: 0xe8b860,
    fogColor: 0xf0cd80,
    fogDensity: 0.015,
    ambientColor: 0xfff0d0,
    ambientIntensity: 1.0,
    sunColor: 0xffe8b0,
    sunIntensity: 1.35,
    groundBase: '#c8a24a',
    groundBlade: '#d8b25a',
    brickTint: 0xe8c890,
    pipeColor: 0xc08020,
    enemyMax: 7,
    enemySpeedMul: 1.15,
    enemyDamage: 18,
    healthKitInterval: 15
  },
  {
    id: 3,
    name: 'EMBER CAVERNS',
    subtitle: 'Down in the lava dark. Watch the shadows move.',
    layout: 'caverns',
    boss: false,
    surviveTime: 50,
    skyColor: 0x401010,
    fogColor: 0x2a0808,
    fogDensity: 0.028,
    ambientColor: 0xffaa88,
    ambientIntensity: 0.7,
    sunColor: 0xff7744,
    sunIntensity: 1.0,
    groundBase: '#3a201a',
    groundBlade: '#5a2a1a',
    brickTint: 0x884433,
    pipeColor: 0x993311,
    enemyMax: 8,
    enemySpeedMul: 1.3,
    enemyDamage: 20,
    healthKitInterval: 16
  },
  {
    id: 4,
    name: 'FROSTBITE PEAKS',
    subtitle: 'A frozen summit. They are quick and they are angry.',
    layout: 'peaks',
    boss: false,
    surviveTime: 55,
    skyColor: 0xbfe8ff,
    fogColor: 0xcfe8f5,
    fogDensity: 0.020,
    ambientColor: 0xe8f4ff,
    ambientIntensity: 1.1,
    sunColor: 0xffffff,
    sunIntensity: 1.3,
    groundBase: '#cfe0ea',
    groundBlade: '#e8f2f8',
    brickTint: 0xaaccdd,
    pipeColor: 0x4488aa,
    enemyMax: 9,
    enemySpeedMul: 1.45,
    enemyDamage: 22,
    healthKitInterval: 17
  },
  {
    id: 5,
    name: 'VOID CITADEL',
    subtitle: 'The final trial. Slay the Void Titan to win.',
    layout: 'citadel',
    boss: true,
    surviveTime: 75,
    skyColor: 0x1a0830,
    fogColor: 0x12041f,
    fogDensity: 0.024,
    ambientColor: 0xc8a8ff,
    ambientIntensity: 0.8,
    sunColor: 0xaa66ff,
    sunIntensity: 1.1,
    groundBase: '#241636',
    groundBlade: '#3a2456',
    brickTint: 0x6644aa,
    pipeColor: 0x6622aa,
    enemyMax: 10,
    enemySpeedMul: 1.6,
    enemyDamage: 25,
    healthKitInterval: 18
  }
];

export const LEVEL_COUNT = LEVELS.length;
