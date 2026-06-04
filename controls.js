/* ==========================================================================
   Aethergard: Archmage Trials - User Inputs
   ========================================================================== */

import { Physics } from './physics.js';

class InputHandler {
  constructor() {
    this.keys = {};
    this.isLocked = false;
    this.domElement = null;
    this.mouseSensitivity = 0.0022;
    
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onMouseMove = this.onMouseMove.bind(this);
    this.onMouseWheel = this.onMouseWheel.bind(this);
    this.onMouseDown = this.onMouseDown.bind(this);
    this.onPointerLockChange = this.onPointerLockChange.bind(this);
    this.onBlur = this.clearKeys.bind(this);
    
    // Callbacks assigned by main.js
    this.onSpellChange = null;
    this.onSpellCast = null;
    this.onPause = null;
    this.onResume = null;
  }

  init(domElement, callbacks) {
    this.domElement = domElement;
    this.onSpellChange = callbacks.onSpellChange;
    this.onSpellCast = callbacks.onSpellCast;
    this.onPause = callbacks.onPause;
    this.onResume = callbacks.onResume;

    // Listeners
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('wheel', this.onMouseWheel);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  onKeyDown(e) {
    const key = e.key.toLowerCase();
    this.keys[key] = true;
    
    // Direct slot keys 1-5
    if (e.key >= '1' && e.key <= '5') {
      const idx = parseInt(e.key) - 1;
      if (this.onSpellChange) this.onSpellChange(idx);
    }

    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      e.preventDefault();
    }
  }

  onKeyUp(e) {
    const key = e.key.toLowerCase();
    this.keys[key] = false;
  }

  onMouseMove(e) {
    if (!this.isLocked) return;
    
    let mx = e.movementX;
    let my = e.movementY;
    
    // Vendor prefixed fallbacks for older/different browsers
    if (mx === undefined) mx = e.mozMovementX || e.webkitMovementX || 0;
    if (my === undefined) my = e.mozMovementY || e.webkitMovementY || 0;
    
    // Ignore tiny sub-pixel mouse drift to prevent continuous turning
    if (Math.abs(mx) < 0.1) mx = 0;
    if (Math.abs(my) < 0.1) my = 0;
    
    Physics.yaw -= mx * this.mouseSensitivity;
    Physics.pitch -= my * this.mouseSensitivity;
    Physics.pitch = Math.max(-Math.PI / 2.1, Math.min(Math.PI / 2.1, Physics.pitch));
  }

  onMouseWheel(e) {
    if (!this.isLocked || !this.onSpellChange) return;
    
    const dir = e.deltaY > 0 ? 1 : -1;
    this.onSpellChange(dir, true); // true indicates relative shift
  }

  onMouseDown(e) {
    if (this.isLocked && e.button === 0 && this.onSpellCast) {
      this.onSpellCast();
    }
  }

  onPointerLockChange() {
    if (document.pointerLockElement === this.domElement) {
      this.isLocked = true;
      document.addEventListener('mousemove', this.onMouseMove);
      if (this.onResume) this.onResume();
    } else {
      this.isLocked = false;
      document.removeEventListener('mousemove', this.onMouseMove);
      this.clearKeys();
      if (this.onPause) this.onPause();
    }
  }

  clearKeys() {
    this.keys = {};
  }

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('wheel', this.onMouseWheel);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('mousemove', this.onMouseMove);
  }
}

export const Input = new InputHandler();
export { InputHandler };
