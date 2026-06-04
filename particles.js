/* ==========================================================================
   Aethergard: Archmage Trials - Particle Effects Engine
   ========================================================================== */

import * as THREE from 'three';

class ParticleEngine {
  constructor() {
    this.scene = null;
    this.particles = [];
  }

  init(scene) {
    this.scene = scene;
    this.clear();
  }

  spawnSpellBurst(pos, color) {
    if (!this.scene) return;
    const count = 40;
    const mat = new THREE.PointsMaterial({
      color: color,
      size: 0.38,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending
    });
    
    const geom = new THREE.BufferGeometry();
    const positions = [];
    const velocities = [];
    
    for (let i = 0; i < count; i++) {
      positions.push(pos.x, pos.y, pos.z);
      
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos((Math.random() * 2) - 1);
      const speed = 4.0 + Math.random() * 8.0;
      
      velocities.push(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.sin(phi) * Math.sin(theta) * speed,
        Math.cos(phi) * speed
      );
    }
    
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const points = new THREE.Points(geom, mat);
    this.scene.add(points);
    
    this.particles.push({
      mesh: points,
      velocities: velocities,
      age: 0,
      lifetime: 0.7,
      initialOpacity: 0.85
    });
  }

  spawnTrailParticle(pos, color) {
    if (!this.scene) return;
    const mat = new THREE.PointsMaterial({
      color: color,
      size: 0.22,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute([pos.x, pos.y, pos.z], 3));
    
    const point = new THREE.Points(geom, mat);
    this.scene.add(point);
    
    this.particles.push({
      mesh: point,
      velocities: [(Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5],
      age: 0,
      lifetime: 0.4,
      initialOpacity: 0.7
    });
  }

  update(dt) {
    if (dt <= 0) return;
    const remaining = [];
    
    this.particles.forEach(p => {
      p.age += dt;
      if (p.age >= p.lifetime) {
        this.scene?.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
      } else {
        const posAttr = p.mesh.geometry.attributes.position;
        
        if (posAttr.count === 1) {
          posAttr.setX(0, posAttr.getX(0) + p.velocities[0] * dt);
          posAttr.setY(0, posAttr.getY(0) + p.velocities[1] * dt);
          posAttr.setZ(0, posAttr.getZ(0) + p.velocities[2] * dt);
        } else {
          for (let i = 0; i < posAttr.count; i++) {
            posAttr.setX(i, posAttr.getX(i) + p.velocities[i*3] * dt);
            posAttr.setY(i, posAttr.getY(i) + p.velocities[i*3 + 1] * dt);
            posAttr.setZ(i, posAttr.getZ(i) + p.velocities[i*3 + 2] * dt);
            p.velocities[i*3 + 1] -= 2.0 * dt;
          }
        }
        
        posAttr.needsUpdate = true;
        p.mesh.material.opacity = p.initialOpacity * (1.0 - (p.age / p.lifetime));
        remaining.push(p);
      }
    });
    
    this.particles = remaining;
  }

  clear() {
    this.particles.forEach(p => {
      this.scene?.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    });
    this.particles = [];
  }
}

export const ParticleManager = new ParticleEngine();
