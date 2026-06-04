/* ==========================================================================
   Aethergard: Archmage Trials - Player Platforming Physics
   ========================================================================== */

import * as THREE from 'three';
import { colliders } from './world.js';

class PhysicsEngine {
  constructor() {
    this.height = 2.0; // Camera eye-height
    this.radius = 1.0; // Player cylinder radius
    this.gravity = 28.0;
    this.jumpForce = 15.0; // Single jump apex ~4 units
    this.moveSpeed = 16.0;
    this.sprintSpeed = 25.0; // Hold Shift to sprint
    this.isSprinting = false;

    // Double jump: a fresh air-jump roughly doubles reachable height (~8 units)
    this.maxJumps = 2;
    this.jumpsLeft = 2;
    this.jumpHeld = false;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.knockbackVelocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.canJump = true;
  }

  reset() {
    // Start facing North (yaw = 0) at the south area boundary
    this.position.set(0, this.height, 35);
    this.velocity.set(0, 0, 0);
    this.knockbackVelocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.canJump = true;
    this.jumpsLeft = this.maxJumps;
    this.jumpHeld = false;
  }

  // Restore air-jumps (called when bouncing off a stomped enemy)
  refreshJumps() {
    this.jumpsLeft = this.maxJumps;
  }

  // Horizontal pushbacks
  checkCollision(nextPos) {
    const limitX = 38.5;
    const limitZ = 38.5; // 80x80 courtyard bounds
    
    // 1. Boundary Wall clamps
    if (nextPos.x < -limitX) nextPos.x = -limitX;
    if (nextPos.x > limitX) nextPos.x = limitX;
    if (nextPos.z < -limitZ) nextPos.z = -limitZ;
    if (nextPos.z > limitZ) nextPos.z = limitZ;
    
    const playerMinY = nextPos.y - this.height;
    const playerMaxY = nextPos.y;
    
    // 2. Platform Obstacle pushbacks
    colliders.forEach(col => {
      // Check height overlap first
      if (playerMinY < col.topY && playerMaxY > col.bottomY) {
        if (col.type === 'cylinder') {
          const dx = nextPos.x - col.x;
          const dz = nextPos.z - col.z;
          const dist = Math.sqrt(dx*dx + dz*dz);
          const rLimit = col.radius + this.radius;
          
          if (dist < rLimit) {
            const pushX = dx / dist;
            const pushZ = dz / dist;
            nextPos.x = col.x + pushX * rLimit;
            nextPos.z = col.z + pushZ * rLimit;
          }
        } 
        else if (col.type === 'box') {
          const minX = col.minX - this.radius;
          const maxX = col.maxX + this.radius;
          const minZ = col.minZ - this.radius;
          const maxZ = col.maxZ + this.radius;
          
          if (nextPos.x > minX && nextPos.x < maxX && nextPos.z > minZ && nextPos.z < maxZ) {
            // Push out along shortest axis
            const dx1 = nextPos.x - minX;
            const dx2 = maxX - nextPos.x;
            const dz1 = nextPos.z - minZ;
            const dz2 = maxZ - nextPos.z;
            const minOverlap = Math.min(dx1, dx2, dz1, dz2);
            
            if (minOverlap === dx1) nextPos.x = minX;
            else if (minOverlap === dx2) nextPos.x = maxX;
            else if (minOverlap === dz1) nextPos.z = minZ;
            else nextPos.z = maxZ;
          }
        }
      }
    });
  }

  update(dt, keys, onJumpSound) {
    if (dt <= 0) return;

    // Movement direction vectors based on yaw
    const forwardVec = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, this.yaw, 0));
    const rightVec = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, this.yaw, 0));
    
    const moveDirection = new THREE.Vector3();
    if (keys['w']) moveDirection.add(forwardVec);
    if (keys['s']) moveDirection.add(forwardVec.clone().negate());
    if (keys['d']) moveDirection.add(rightVec);
    if (keys['a']) moveDirection.add(rightVec.clone().negate());
    
    moveDirection.normalize();

    // Sprint only applies while actively moving forward-ish on foot
    const wantsSprint = (keys['shift'] || keys['shiftleft'] || keys['shiftright']);
    const isMoving = moveDirection.lengthSq() > 0.001;
    this.isSprinting = !!wantsSprint && isMoving;
    const speed = this.isSprinting ? this.sprintSpeed : this.moveSpeed;

    this.velocity.x = moveDirection.x * speed + this.knockbackVelocity.x;
    this.velocity.z = moveDirection.z * speed + this.knockbackVelocity.z;
    
    // Decay knockback velocity over time
    this.knockbackVelocity.x -= this.knockbackVelocity.x * 5.0 * dt;
    this.knockbackVelocity.z -= this.knockbackVelocity.z * 5.0 * dt;
    if (Math.abs(this.knockbackVelocity.x) < 0.05) this.knockbackVelocity.x = 0;
    if (Math.abs(this.knockbackVelocity.z) < 0.05) this.knockbackVelocity.z = 0;
    
    // Jump mechanics (edge-triggered, supports a mid-air double jump)
    const jumpDown = !!(keys[' '] || keys['spacebar']);
    if (jumpDown && !this.jumpHeld && this.jumpsLeft > 0) {
      this.velocity.y = this.jumpForce;
      this.jumpsLeft--;
      this.canJump = false;
      if (onJumpSound) onJumpSound();
    }
    this.jumpHeld = jumpDown;
    
    this.velocity.y -= this.gravity * dt;
    
    // Tentative next position
    const nextPos = this.position.clone().addScaledVector(this.velocity, dt);
    
    const playerFeetY = this.position.y - this.height;
    const nextFeetY = nextPos.y - this.height;
    
    let onPlatform = false;
    let highestLandY = 0; // default ground height is 0
    
    // 3. Vertical landing evaluation
    if (this.velocity.y <= 0) {
      colliders.forEach(col => {
        let insideFootprint = false;
        
        if (col.type === 'cylinder') {
          const dx = nextPos.x - col.x;
          const dz = nextPos.z - col.z;
          const dist = Math.sqrt(dx*dx + dz*dz);
          if (dist < col.radius + this.radius) {
            insideFootprint = true;
          }
        } 
        else if (col.type === 'box') {
          if (nextPos.x >= col.minX - this.radius && nextPos.x <= col.maxX + this.radius &&
              nextPos.z >= col.minZ - this.radius && nextPos.z <= col.maxZ + this.radius) {
            insideFootprint = true;
          }
        }
        
        if (insideFootprint) {
          // If feet Y were above platform top, and next Y goes below it
          if (playerFeetY >= col.topY - 0.05 && nextFeetY <= col.topY) {
            if (col.topY > highestLandY) {
              highestLandY = col.topY;
              onPlatform = true;
            }
          }
        }
      });
    }
    
    if (onPlatform) {
      nextPos.y = highestLandY + this.height;
      this.velocity.y = 0;
      this.canJump = true;
      this.jumpsLeft = this.maxJumps;
    } else if (nextPos.y <= this.height) {
      // Ground land
      nextPos.y = this.height;
      this.velocity.y = 0;
      this.canJump = true;
      this.jumpsLeft = this.maxJumps;
    }
    
    // 4. Apply horizontal collisions & bounds
    this.checkCollision(nextPos);
    
    this.position.copy(nextPos);
  }

  applyKnockback(dirX, dirZ, force) {
    this.knockbackVelocity.x = dirX * force;
    this.knockbackVelocity.z = dirZ * force;
    this.velocity.y = 6.0; // Give a small upward bounce too
    this.canJump = false;
    this.jumpsLeft = 1; // leave one air-jump to recover
  }
}

export const Physics = new PhysicsEngine();
export { PhysicsEngine };
