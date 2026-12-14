import * as THREE from 'three';

const MAX_PARTICLES = 150;
const MAX_RINGS = 28;
const MAX_TRACERS = 16;

/**
 * Pooled VFX & swept-collision projectile manager for PROJECT STRIKE 3D V2.0.
 * Zero per-frame geometry/material allocations for desktop performance.
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    this.activeParticles = [];
    this.freeParticles = [];
    this.activeRings = [];
    this.freeRings = [];
    this.activeTracers = [];
    this.freeTracers = [];

    this._initSharedResources();
    this._initPools();

    // Pooled dynamic impact lights
    this.impactLights = [
      { light: new THREE.PointLight(0x00f0ff, 0, 9, 2), timer: 0 },
      { light: new THREE.PointLight(0xff3b6b, 0, 9, 2), timer: 0 },
    ];
    for (const item of this.impactLights) {
      this.scene.add(item.light);
    }
    this._nextLightIdx = 0;

    // Reusable scratch objects (zero GC churn)
    this._tmpVec = new THREE.Vector3();
    this._nextPos = new THREE.Vector3();
    this._dirVec = new THREE.Vector3();
    this._lookVec = new THREE.Vector3();
    this._ray = new THREE.Ray();
    this._hitPoint = new THREE.Vector3();
    this._hitNormal = new THREE.Vector3();
  }

  _initSharedResources() {
    this.boltGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.05, 8);
    this.boltGeo.rotateX(Math.PI / 2);

    this.haloGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.18, 8);
    this.haloGeo.rotateX(Math.PI / 2);

    this.heavyBoltGeo = new THREE.SphereGeometry(0.22, 10, 10);
    this.heavyHaloGeo = new THREE.SphereGeometry(0.38, 10, 10);

    this.sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    this.ringGeo = new THREE.RingGeometry(0.15, 0.32, 20);
    this.tracerGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6);
    this.tracerGeo.rotateX(Math.PI / 2);

    this.playerCoreMat = new THREE.MeshBasicMaterial({ color: 0xe6ffff });
    this.playerHaloMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.enemyCoreMat = new THREE.MeshBasicMaterial({ color: 0xffd6e0 });
    this.enemyHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff2957,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.bossCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff0cc });
    this.bossHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff6b00,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }

  _initPools() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.freeParticles.push({
        mesh,
        velocity: new THREE.Vector3(),
        gravity: 16,
        age: 0,
        maxAge: 0.3,
        baseScale: 1,
      });
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.freeRings.push({
        mesh,
        age: 0,
        maxAge: 0.25,
        maxScale: 3,
      });
    }

    for (let i = 0; i < MAX_TRACERS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.freeTracers.push({
        mesh,
        age: 0,
        maxAge: 0.08,
      });
    }
  }

  _triggerImpactLight(position, color) {
    const slot = this.impactLights[this._nextLightIdx];
    this._nextLightIdx = (this._nextLightIdx + 1) % this.impactLights.length;
    slot.light.position.copy(position);
    slot.light.color.setHex(color);
    slot.light.intensity = 10;
    slot.timer = 0.08;
  }

  spawnTracer(from, to, color = 0x00f0ff) {
    const tracer = this.freeTracers.pop();
    if (!tracer) return;
    const dist = from.distanceTo(to);
    if (dist < 0.2) {
      this.freeTracers.push(tracer);
      return;
    }
    tracer.mesh.position.copy(from).lerp(to, 0.5);
    tracer.mesh.lookAt(to);
    tracer.mesh.scale.set(1, 1, dist);
    tracer.mesh.material.color.setHex(color);
    tracer.mesh.material.opacity = 0.5;
    tracer.mesh.visible = true;
    tracer.age = 0;
    tracer.maxAge = 0.09;
    this.activeTracers.push(tracer);
  }

  spawnProjectile({ origin, direction, speed, damage, isEnemy = false, isBoss = false, life = 2.0 }) {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      isBoss ? this.heavyBoltGeo : this.boltGeo,
      isBoss ? this.bossCoreMat : isEnemy ? this.enemyCoreMat : this.playerCoreMat
    );
    const halo = new THREE.Mesh(
      isBoss ? this.heavyHaloGeo : this.haloGeo,
      isBoss ? this.bossHaloMat : isEnemy ? this.enemyHaloMat : this.playerHaloMat
    );
    group.add(core);
    group.add(halo);

    group.position.copy(origin);
    this._dirVec.copy(direction).normalize();
    this._lookVec.copy(origin).add(this._dirVec);
    group.lookAt(this._lookVec);

    this.scene.add(group);
    this.projectiles.push({
      mesh: group,
      position: origin.clone(),
      velocity: this._dirVec.clone().multiplyScalar(speed),
      damage,
      isEnemy,
      isBoss,
      life,
    });
  }

  spawnImpact(position, normal, color = 0x00f0ff, count = 10) {
    this._triggerImpactLight(position, color);

    const ring = this.freeRings.pop();
    if (ring) {
      ring.mesh.position.copy(position).addScaledVector(normal, 0.04);
      this._lookVec.copy(position).add(normal);
      ring.mesh.lookAt(this._lookVec);
      ring.mesh.scale.setScalar(1);
      ring.mesh.material.color.setHex(color);
      ring.mesh.material.opacity = 0.92;
      ring.mesh.visible = true;
      ring.age = 0;
      ring.maxAge = 0.24;
      ring.maxScale = 3.0;
      this.activeRings.push(ring);
    }

    for (let i = 0; i < count; i++) {
      const p = this.freeParticles.pop();
      if (!p) break;
      p.mesh.material.color.setHex(i % 2 === 0 ? color : 0xffffff);
      p.mesh.material.opacity = 1;
      p.mesh.position.copy(position);
      p.baseScale = 0.6 + Math.random() * 0.9;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;

      p.velocity
        .set(
          (Math.random() - 0.5) * 11,
          Math.random() * 6.5 + 1,
          (Math.random() - 0.5) * 11
        )
        .addScaledVector(normal, 4.8);
      p.gravity = 16;
      p.age = 0;
      p.maxAge = 0.24 + Math.random() * 0.2;
      this.activeParticles.push(p);
    }
  }

  spawnExplosion(position, color = 0xff3b6b, isBoss = false) {
    this._triggerImpactLight(position, color);

    const ring = this.freeRings.pop();
    if (ring) {
      ring.mesh.position.copy(position);
      ring.mesh.rotation.set(-Math.PI / 2, 0, 0);
      ring.mesh.scale.setScalar(1);
      ring.mesh.material.color.setHex(color);
      ring.mesh.material.opacity = 0.95;
      ring.mesh.visible = true;
      ring.age = 0;
      ring.maxAge = isBoss ? 0.72 : 0.42;
      ring.maxScale = isBoss ? 18 : 9.5;
      this.activeRings.push(ring);
    }

    const particleCount = isBoss ? 44 : 22;
    for (let i = 0; i < particleCount; i++) {
      const p = this.freeParticles.pop();
      if (!p) break;
      p.mesh.material.color.setHex(i % 3 === 0 ? 0xffb800 : i % 2 === 0 ? color : 0xffffff);
      p.mesh.material.opacity = 1;
      p.mesh.position.copy(position);
      p.baseScale = (isBoss ? 1.6 : 1.0) * (0.8 + Math.random() * 1.1);
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const speed = (isBoss ? 8 : 5) + Math.random() * (isBoss ? 16 : 11);
      p.velocity.set(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.abs(Math.cos(phi)) * speed + 3.0,
        Math.sin(phi) * Math.sin(theta) * speed
      );
      p.gravity = 18;
      p.age = 0;
      p.maxAge = (isBoss ? 0.65 : 0.42) + Math.random() * 0.35;
      this.activeParticles.push(p);
    }
  }

  update(dt, { arena, enemies, player, onEnemyHit, onPlayerHit, onWorldHit }) {
    // Update pooled impact lights
    for (let i = 0; i < this.impactLights.length; i++) {
      const slot = this.impactLights[i];
      if (slot.timer > 0) {
        slot.timer -= dt;
        slot.light.intensity = Math.max(0, (slot.timer / 0.08) * 10);
      }
    }

    // Update projectiles with swept segment raycasts
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.life -= dt;
      if (proj.life <= 0) {
        this._removeProjectile(i);
        continue;
      }

      this._nextPos.copy(proj.position).addScaledVector(proj.velocity, dt);
      const segVec = this._tmpVec.subVectors(this._nextPos, proj.position);
      const segLen = segVec.length();
      if (segLen < 1e-5) continue;

      this._dirVec.copy(segVec).divideScalar(segLen);
      this._ray.set(proj.position, this._dirVec);

      let closestDist = segLen;
      let hitType = null;
      let hitEnemy = null;

      const worldHit = arena.raycastSegment(this._ray, closestDist, this._hitPoint, this._hitNormal);
      if (worldHit && worldHit.distance < closestDist) {
        closestDist = worldHit.distance;
        hitType = 'world';
      }

      if (!proj.isEnemy) {
        for (let j = 0; j < enemies.length; j++) {
          const enemy = enemies[j];
          if (!enemy.alive) continue;
          const dist = enemy.intersectRay(this._ray, closestDist);
          if (dist !== null && dist < closestDist) {
            closestDist = dist;
            hitType = 'enemy';
            hitEnemy = enemy;
            this._hitPoint.copy(proj.position).addScaledVector(this._dirVec, dist);
            this._hitNormal.copy(this._dirVec).negate();
          }
        }
      } else if (player && player.alive) {
        const dist = player.intersectRay(this._ray, closestDist);
        if (dist !== null && dist < closestDist) {
          closestDist = dist;
          hitType = 'player';
          this._hitPoint.copy(proj.position).addScaledVector(this._dirVec, dist);
          this._hitNormal.copy(this._dirVec).negate();
        }
      }

      if (hitType === 'enemy' && hitEnemy) {
        const isCrit = hitEnemy.isCritHit ? hitEnemy.isCritHit(this._hitPoint) : false;
        const dmg = isCrit ? Math.round(proj.damage * 1.5) : proj.damage;
        this.spawnImpact(
          this._hitPoint,
          this._hitNormal,
          isCrit ? 0xffd000 : 0x00f0ff,
          isCrit ? 16 : 11
        );
        onEnemyHit?.(hitEnemy, dmg, this._hitPoint, this._dirVec, isCrit);
        this._removeProjectile(i);
      } else if (hitType === 'player') {
        onPlayerHit?.(proj.damage, proj.position);
        this._removeProjectile(i);
      } else if (hitType === 'world') {
        this.spawnImpact(
          this._hitPoint,
          this._hitNormal,
          proj.isBoss ? 0xff9500 : proj.isEnemy ? 0xff2957 : 0x00f0ff,
          7
        );
        onWorldHit?.(proj.isEnemy, this._hitPoint);
        this._removeProjectile(i);
      } else {
        proj.position.copy(this._nextPos);
        proj.mesh.position.copy(this._nextPos);
      }
    }

    // Update pooled particles
    for (let i = this.activeParticles.length - 1; i >= 0; i--) {
      const p = this.activeParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.mesh.visible = false;
        this.freeParticles.push(p);
        this.activeParticles.splice(i, 1);
        continue;
      }
      p.velocity.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      if (p.mesh.position.y < 0.06) {
        p.mesh.position.y = 0.06;
        p.velocity.y *= -0.4;
      }
      p.mesh.rotation.x += dt * 8;
      p.mesh.rotation.y += dt * 6;
      const t = 1 - p.age / p.maxAge;
      p.mesh.material.opacity = t;
      p.mesh.scale.setScalar(p.baseScale * (0.4 + 0.6 * t));
    }

    // Update pooled rings
    for (let i = this.activeRings.length - 1; i >= 0; i--) {
      const r = this.activeRings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        r.mesh.visible = false;
        this.freeRings.push(r);
        this.activeRings.splice(i, 1);
        continue;
      }
      const progress = r.age / r.maxAge;
      r.mesh.scale.setScalar(1 + progress * r.maxScale);
      r.mesh.material.opacity = (1 - progress) * 0.9;
    }

    // Update pooled tracers
    for (let i = this.activeTracers.length - 1; i >= 0; i--) {
      const tr = this.activeTracers[i];
      tr.age += dt;
      if (tr.age >= tr.maxAge) {
        tr.mesh.visible = false;
        this.freeTracers.push(tr);
        this.activeTracers.splice(i, 1);
        continue;
      }
      tr.mesh.material.opacity = (1 - tr.age / tr.maxAge) * 0.5;
    }
  }

  _removeProjectile(index) {
    const proj = this.projectiles[index];
    this.scene.remove(proj.mesh);
    this.projectiles.splice(index, 1);
  }

  clear() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles.length = 0;

    while (this.activeParticles.length) {
      const p = this.activeParticles.pop();
      p.mesh.visible = false;
      this.freeParticles.push(p);
    }
    while (this.activeRings.length) {
      const r = this.activeRings.pop();
      r.mesh.visible = false;
      this.freeRings.push(r);
    }
    while (this.activeTracers.length) {
      const tr = this.activeTracers.pop();
      tr.mesh.visible = false;
      this.freeTracers.push(tr);
    }
    for (const slot of this.impactLights) {
      slot.timer = 0;
      slot.light.intensity = 0;
    }
  }
}
