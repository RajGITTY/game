/* ==========================================================================
   Aethergard: Archmage Trials - 8-Bit Retro Audio Engine
   ========================================================================== */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.musicGain = null;
    this.musicTimer = null;
    this.isMusicPlaying = false;
  }

  init() {
    if (this.ctx) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      this.ctx = new AudioContextClass();
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // Retro Laser Blasts
  playCast(type) {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      if (type === 'fire') {
        osc.frequency.setValueAtTime(600, now);
        osc.frequency.exponentialRampToValueAtTime(80, now + 0.15);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      } 
      else if (type === 'freeze') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1000, now);
        osc.frequency.linearRampToValueAtTime(400, now + 0.1);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      } 
      else if (type === 'lightning') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1600, now);
        osc.frequency.linearRampToValueAtTime(600, now + 0.06);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      } 
      else if (type === 'earth') {
        osc.frequency.setValueAtTime(250, now);
        osc.frequency.linearRampToValueAtTime(50, now + 0.22);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      } 
      else { // arcane
        osc.type = 'square';
        osc.frequency.setValueAtTime(450, now);
        osc.frequency.linearRampToValueAtTime(900, now + 0.14);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      }

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    } catch(e) {}
  }

  // Classic Mario Coin Sound (B5 -> E6)
  playCoin() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(987.77, now); // B5
      osc.frequency.setValueAtTime(1318.51, now + 0.08); // E6

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.setValueAtTime(0.12, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    } catch(e) {}
  }

  // Mario Jump Spring sound
  playJump() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(650, now + 0.16);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } catch(e) {}
  }

  // Goomba Squash crunch sound
  playSquash() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      
      // Synthesize a squish / low slide
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.linearRampToValueAtTime(30, now + 0.12);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      // Lowpass filter for muffled impact
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(300, now);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.13);
    } catch(e) {}
  }

  // Elemental Pop sound
  playPop() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(1400, now + 0.08);

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    } catch(e) {}
  }

  // Retro shield deflect noise clang
  playDeflect() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.linearRampToValueAtTime(950, now + 0.05);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.Q.value = 10;

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.16);
    } catch(e) {}
  }

  // Retro chiptune hurt/damage sound
  playHurt() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(70, now + 0.2);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.21);
    } catch(e) {}
  }

  // Retro chiptune power-up/heal sound
  playHeal() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(330, now); // E4
      osc.frequency.setValueAtTime(440, now + 0.08); // A4
      osc.frequency.setValueAtTime(554.37, now + 0.16); // C#5
      osc.frequency.setValueAtTime(659.25, now + 0.24); // E5

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.setValueAtTime(0.15, now + 0.08);
      gain.gain.setValueAtTime(0.15, now + 0.16);
      gain.gain.setValueAtTime(0.15, now + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 0.5);
    } catch(e) {}
  }


  // Triumphant 8-bit level-clear arpeggio jingle
  playLevelClear() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      // C major run up to a held high C (classic stage-clear fanfare)
      const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1046.50, 1318.51];
      notes.forEach((f, i) => {
        const t = now + i * 0.11;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.10, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.18);
      });

      // Triangle bass underpinning
      const bassT = now + 0.0;
      const bOsc = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bOsc.type = 'triangle';
      bOsc.frequency.setValueAtTime(130.81, bassT);
      bGain.gain.setValueAtTime(0.18, bassT);
      bGain.gain.exponentialRampToValueAtTime(0.001, bassT + 0.8);
      bOsc.connect(bGain);
      bGain.connect(this.ctx.destination);
      bOsc.start(bassT);
      bOsc.stop(bassT + 0.85);
    } catch(e) {}
  }

  // Generic short blip helper (keeps the new SFX terse)
  _blip(type, f0, f1, dur, vol, ramp) {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now);
      if (ramp === 'exp') osc.frequency.exponentialRampToValueAtTime(f1, now + dur);
      else osc.frequency.linearRampToValueAtTime(f1, now + dur);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch (e) {}
  }

  // Enemy projectile launch (menacing descending pew)
  playEnemyShoot() { this._blip('square', 320, 120, 0.18, 0.05, 'exp'); }

  // Sprint whoosh
  playDash() { this._blip('sawtooth', 180, 420, 0.14, 0.04, 'lin'); }

  // Tiny tick when a shot connects (hit marker)
  playHitMarker() { this._blip('square', 1400, 1700, 0.04, 0.06, 'lin'); }

  // Rising chirp as the combo climbs
  playCombo(level) {
    const base = 520 + Math.min(level, 8) * 70;
    this._blip('triangle', base, base * 1.5, 0.10, 0.07, 'lin');
  }

  // Heavy thud when the boss takes a weakness hit
  playBossHit() {
    this._blip('sawtooth', 200, 60, 0.16, 0.16, 'exp');
    this._blip('square', 600, 300, 0.10, 0.05, 'exp');
  }

  // Boss death explosion sweep
  playBossDefeat() {
    if (!this.ctx || this.ctx.state === 'suspended') return;
    try {
      const now = this.ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        const t = now + i * 0.08;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(400 - i * 50, t);
        osc.frequency.exponentialRampToValueAtTime(40, t + 0.25);
        gain.gain.setValueAtTime(0.14, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.27);
      }
    } catch (e) {}
  }

  // Bouncy Happy 8-bit Music Sequencer
  startMusic() {
    if (this.isMusicPlaying) return;
    this.isMusicPlaying = true;
    this.init();
    this.resume();

    if (!this.ctx) return;

    try {
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.015; // Soft chiptune backing
      this.musicGain.connect(this.ctx.destination);

      // Mario-esque Overworld melody (simplified)
      const melody = [
        659.25, 659.25, 0, 659.25, 0, 523.25, 659.25, 0,
        783.99, 0, 0, 0, 392.00, 0, 0, 0,
        
        523.25, 0, 0, 392.00, 0, 0, 329.63, 0,
        440.00, 0, 493.88, 0, 466.16, 440.00, 0, 0,
        
        392.00, 659.25, 783.99, 880.00, 0, 698.46, 783.99, 0,
        659.25, 0, 523.25, 587.33, 493.88, 0, 0, 0
      ];

      // Bass notes (triangle channel)
      const bass = [
        261.63, 0, 261.63, 0, 261.63, 0, 261.63, 0,
        196.00, 0, 196.00, 0, 196.00, 0, 196.00, 0,
        
        261.63, 0, 261.63, 0, 164.81, 0, 164.81, 0,
        220.00, 0, 220.00, 0, 174.61, 0, 196.00, 0,
        
        261.63, 0, 196.00, 0, 174.61, 0, 196.00, 0,
        261.63, 0, 196.00, 0, 261.63, 0, 0, 0
      ];

      let step = 0;
      const scheduleNext = () => {
        if (!this.isMusicPlaying || !this.ctx) return;

        const now = this.ctx.currentTime;

        // 1. Play Square Wave Lead
        const mFreq = melody[step % melody.length];
        if (mFreq > 0) {
          const mOsc = this.ctx.createOscillator();
          const mGain = this.ctx.createGain();
          
          mOsc.type = 'square';
          mOsc.frequency.setValueAtTime(mFreq, now);
          
          mGain.gain.setValueAtTime(0.04, now);
          mGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          
          mOsc.connect(mGain);
          mGain.connect(this.musicGain);
          mOsc.start(now);
          mOsc.stop(now + 0.18);
        }

        // 2. Play Triangle Wave Bass
        const bFreq = bass[step % bass.length];
        if (bFreq > 0) {
          const bOsc = this.ctx.createOscillator();
          const bGain = this.ctx.createGain();
          
          bOsc.type = 'triangle';
          bOsc.frequency.setValueAtTime(bFreq, now);
          
          bGain.gain.setValueAtTime(0.2, now);
          bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          
          bOsc.connect(bGain);
          bGain.connect(this.musicGain);
          bOsc.start(now);
          bOsc.stop(now + 0.18);
        }

        step++;
        this.musicTimer = setTimeout(scheduleNext, 180); // BPM speed
      };

      scheduleNext();
    } catch(e) {}
  }

  stopMusic() {
    this.isMusicPlaying = false;
    if (this.musicTimer) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.musicGain) {
      try { this.musicGain.disconnect(); } catch(e) {}
      this.musicGain = null;
    }
  }
}

export const Audio = new SoundEngine();
