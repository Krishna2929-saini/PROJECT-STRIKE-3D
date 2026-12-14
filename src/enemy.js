import * as THREE from 'three';
import { getDifficultyConfig } from './difficulty.js';

const ARCHETYPES = {
  scout: {
    name: 'STALKER SCOUT',
    maxHealth: 65,
    speed: 5.8,
    preferredRange: 13,
    fireRate: 1.4,
    damage: 10,
    score: 100,
    bodyColor: 0x202b42,
    accentColor: 0xff2957,
    scale: 1.0,
    hover: false,
    isBoss: false,
  },
  enforcer: {
    name: 'STRIKER ENFORCER',
    maxHealth: 135,
    speed: 4.1,
    preferredRange: 15,
    fireRate: 1.1,
    damage: 14,
    score: 220,
    bodyColor: 0x2b233a,
    accentColor: 0xff9500,
    scale: 1.25,
    hover: false,
    isBoss: false,
  },
  interceptor: {
    name: 'APEX INTERCEPTOR',
    maxHealth: 85,
    speed: 7.0,
    preferredRange: 16,
    fireRate: 1.2,
    damage: 11,
    score: 170,
    bodyColor: 0x19283f,
    accentColor: 0xe100ff,
    scale: 1.04,
    hover: true,
    isBoss: false,
  },
  boss: {
    name: 'OMEGA-9 TITAN',
    maxHealth: 700,
    speed: 3.4,
    preferredRange: 17,
    fireRate: 1.35,
    damage: 18,
    score: 1200,
    bodyColor: 0x1b1728,
    accentColor: 0xff3b00,
    scale: 2.15,
    hover: false,
    isBoss: true,
  },
};

/**
 * Upgraded V2.0 autonomous combat robot & Boss mech with articulated geometry,
 * whisker obstacle steering, predictive aiming, hit stagger, and phase-2 boss rage.
 */
export class RobotEnemy {
  constructor(scene, spawnPos, type = 'scout', waveBonus = 0, difficulty = getDifficultyConfig('normal')) {
    this.scene = scene;
    this.type = type;
    this.difficulty = difficulty;
    const cfg = ARCHETYPES[type] || ARCHETYPES.scout;

    this.displayName = cfg.name;
    this.isBoss = cfg.isBoss;
    const baseHp = cfg.isBoss
      ? cfg.maxHealth + waveBonus * 180
      : cfg.maxHealth + waveBonus * 12;
    this.maxHealth = Math.round(
      baseHp * (cfg.isBoss ? difficulty.bossHealthMult : difficulty.enemyHealthMult)
    );
    this.health = this.maxHealth;
    this.speed = cfg.speed * difficulty.enemySpeedMult;
    this.preferredRange = cfg.preferredRange;
    this.fireRate = Math.max(0.45, (cfg.fireRate - waveBonus * 0.04) * difficulty.enemyFireRateMult);
    this.damage = Math.max(4, Math.round(cfg.damage * difficulty.enemyDamageMult));
    this.projSpeedMult = difficulty.enemyProjSpeedMult;
    this.spreadMult = difficulty.enemySpreadMult;
    this.scoreValue = Math.round(cfg.score * difficulty.scoreMult);
    this.isHover = cfg.hover;
    this.accentColor = cfg.accentColor;

    this.alive = true;
    this.phase = 1;
    this.summonedReinforcements = false;
    this.radius = 0.72 * cfg.scale;
    this.height = 2.2 * cfg.scale;

    this.position = spawnPos.clone();
    this.velocity = new THREE.Vector3();
    this.strafeSign = Math.random() < 0.5 ? 1 : -1;
    this.strafeTimer = 1.4 + Math.random() * 1.8;
    this.fireCooldown = 0.75 + Math.random() * 0.9;
    this.hitFlashTimer = 0;
    this.staggerPitch = 0;
    this.animTime = Math.random() * 10;

    this._hitBox = new THREE.Box3();
    this._hitPoint = new THREE.Vector3();
    this._probeRay = new THREE.Ray();
    this._probePoint = new THREE.Vector3();
    this._probeNormal = new THREE.Vector3();

    this._buildMesh(cfg);
    this.root.position.copy(this.position);
    this.scene.add(this.root);
  }

  _buildMesh(cfg) {
    this.root = new THREE.Group();
    this.modelGroup = new THREE.Group();
    this.modelGroup.scale.setScalar(cfg.scale);
    this.root.add(this.modelGroup);

    this.armorMat = new THREE.MeshStandardMaterial({
      color: cfg.bodyColor,
      roughness: 0.3,
      metalness: 0.84,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x0e1422,
      roughness: 0.45,
      metalness: 0.7,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x455878,
      roughness: 0.28,
      metalness: 0.9,
    });
    this.coreMat = new THREE.MeshStandardMaterial({
      color: cfg.accentColor,
      emissive: cfg.accentColor,
      emissiveIntensity: 2.0,
      roughness: 0.18,
    });

    // Lower locomotion
    if (cfg.hover) {
      this.hoverRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.56, 0.065, 8, 24),
        this.coreMat
      );
      this.hoverRing.rotation.x = Math.PI / 2;
      this.hoverRing.position.y = 0.45;
      this.modelGroup.add(this.hoverRing);

      const wingGeo = new THREE.BoxGeometry(1.56, 0.12, 0.44);
      const wings = new THREE.Mesh(wingGeo, titaniumMat);
      wings.position.set(0, 1.32, -0.1);
      wings.castShadow = true;
      this.modelGroup.add(wings);
    } else {
      const thighGeo = new THREE.BoxGeometry(0.24, 0.44, 0.28);
      const shinGeo = new THREE.BoxGeometry(0.2, 0.42, 0.24);
      const footGeo = new THREE.BoxGeometry(0.26, 0.1, 0.36);

      this.leftLeg = new THREE.Group();
      this.leftLeg.position.set(-0.26, 0.78, 0);
      const lThigh = new THREE.Mesh(thighGeo, darkMat);
      lThigh.position.y = -0.2;
      const lShin = new THREE.Mesh(shinGeo, titaniumMat);
      lShin.position.y = -0.54;
      const lFoot = new THREE.Mesh(footGeo, darkMat);
      lFoot.position.set(0, -0.73, 0.05);
      this.leftLeg.add(lThigh, lShin, lFoot);

      this.rightLeg = new THREE.Group();
      this.rightLeg.position.set(0.26, 0.78, 0);
      const rThigh = new THREE.Mesh(thighGeo, darkMat);
      rThigh.position.y = -0.2;
      const rShin = new THREE.Mesh(shinGeo, titaniumMat);
      rShin.position.y = -0.54;
      const rFoot = new THREE.Mesh(footGeo, darkMat);
      rFoot.position.set(0, -0.73, 0.05);
      this.rightLeg.add(rThigh, rShin, rFoot);

      this.leftLeg.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.rightLeg.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.modelGroup.add(this.leftLeg, this.rightLeg);
    }

    // Upper articulated torso group (tilts on hit stagger!)
    this.upperBody = new THREE.Group();
    this.upperBody.position.y = 0.85;
    this.modelGroup.add(this.upperBody);

    // Waist & Armored Torso
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.22, 10), darkMat);
    waist.position.y = 0.05;
    this.upperBody.add(waist);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.78, 0.58), this.armorMat);
    torso.position.y = 0.42;
    torso.castShadow = true;
    this.upperBody.add(torso);

    // Chest armor plates + Glowing Reactor Core
    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.14), titaniumMat);
    chestPlate.position.set(0, 0.45, 0.28);
    this.upperBody.add(chestPlate);

    this.chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), this.coreMat);
    this.chestCore.position.set(0, 0.45, 0.36);
    this.upperBody.add(this.chestCore);

    // Shoulder Pauldrons & Twin Blaster Arms
    const pauldronGeo = new THREE.BoxGeometry(0.32, 0.28, 0.44);
    const leftPauldron = new THREE.Mesh(pauldronGeo, titaniumMat);
    leftPauldron.position.set(-0.58, 0.68, 0);
    leftPauldron.rotation.z = 0.2;
    const rightPauldron = new THREE.Mesh(pauldronGeo, titaniumMat);
    rightPauldron.position.set(0.58, 0.68, 0);
    rightPauldron.rotation.z = -0.2;
    this.upperBody.add(leftPauldron, rightPauldron);

    const armGeo = new THREE.BoxGeometry(0.22, 0.22, 0.74);
    const leftArm = new THREE.Mesh(armGeo, darkMat);
    leftArm.position.set(-0.58, 0.4, 0.18);
    leftArm.castShadow = true;
    const rightArm = new THREE.Mesh(armGeo, darkMat);
    rightArm.position.set(0.58, 0.4, 0.18);
    rightArm.castShadow = true;
    this.upperBody.add(leftArm, rightArm);

    const tipGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.16, 8);
    tipGeo.rotateX(Math.PI / 2);
    const leftTip = new THREE.Mesh(tipGeo, this.coreMat);
    leftTip.position.set(-0.58, 0.4, 0.56);
    const rightTip = new THREE.Mesh(tipGeo, this.coreMat);
    rightTip.position.set(0.58, 0.4, 0.56);
    this.upperBody.add(leftTip, rightTip);

    // Enforcer & Boss shoulder weapon pods
    if (this.type === 'enforcer' || this.isBoss) {
      const podGeo = new THREE.BoxGeometry(0.24, 0.24, 0.44);
      const lPod = new THREE.Mesh(podGeo, this.armorMat);
      lPod.position.set(-0.48, 0.94, 0.05);
      const rPod = new THREE.Mesh(podGeo, this.armorMat);
      rPod.position.set(0.48, 0.94, 0.05);
      this.upperBody.add(lPod, rPod);
    }

    // Boss rotating energy shield ring & horns
    if (this.isBoss) {
      this.bossShieldRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.055, 8, 32),
        this.coreMat
      );
      this.bossShieldRing.rotation.x = Math.PI / 2;
      this.bossShieldRing.position.y = 0.45;
      this.upperBody.add(this.bossShieldRing);
    }

    // Head + Glowing Visor + Sensor Antenna
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.38, 0.46), this.armorMat);
    head.position.set(0, 1.02, 0.04);
    head.castShadow = true;
    this.upperBody.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.09), this.coreMat);
    visor.position.set(0, 1.04, 0.26);
    this.upperBody.add(visor);

    this.sensorArray = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.06), this.coreMat);
    this.sensorArray.position.set(0.18, 1.3, -0.05);
    this.upperBody.add(this.sensorArray);

    // Floating Diegetic Health Bar (non-bosses; boss has HUD bar)
    if (!this.isBoss) {
      this.hpBarGroup = new THREE.Group();
      this.hpBarGroup.position.set(0, 2.42, 0);
      const bg = new THREE.Mesh(
        new THREE.PlaneGeometry(0.98, 0.12),
        new THREE.MeshBasicMaterial({ color: 0x050a14, side: THREE.DoubleSide })
      );
      this.hpFillMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.92, 0.075),
        new THREE.MeshBasicMaterial({ color: cfg.accentColor, side: THREE.DoubleSide })
      );
      this.hpFillMesh.position.z = 0.005;
      this.hpBarGroup.add(bg, this.hpFillMesh);
      this.hpBarGroup.visible = false;
      this.modelGroup.add(this.hpBarGroup);
    }
  }

  intersectRay(ray, maxDistance) {
    this._hitBox.min.set(
      this.position.x - this.radius,
      this.position.y,
      this.position.z - this.radius
    );
    this._hitBox.max.set(
      this.position.x + this.radius,
      this.position.y + this.height,
      this.position.z + this.radius
    );
    const hit = ray.intersectBox(this._hitBox, this._hitPoint);
    if (!hit) return null;
    const dist = ray.origin.distanceTo(hit);
    return dist <= maxDistance ? dist : null;
  }

  isCritHit(hitPoint) {
    // Upper head/visor/core region deals critical 1.5x damage
    return hitPoint.y >= this.position.y + this.height * 0.68;
  }

  takeDamage(amount, impulseDir) {
    if (!this.alive) return false;
    this.health -= amount;
    this.hitFlashTimer = 0.095;
    this.staggerPitch = this.isBoss ? -0.1 : -0.26;
    this.armorMat.emissive.setHex(0x88f4ff);
    this.armorMat.emissiveIntensity = 0.95;

    if (impulseDir) {
      const knock = this.isBoss ? 1.4 : 4.6;
      this.velocity.addScaledVector(impulseDir, knock);
    }

    if (this.hpBarGroup) {
      this.hpBarGroup.visible = true;
      const ratio = Math.max(0, this.health / this.maxHealth);
      this.hpFillMesh.scale.x = Math.max(0.001, ratio);
      this.hpFillMesh.position.x = -(1 - ratio) * 0.46;
    }

    if (this.health <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  _steerAroundObstacles(arena, desiredDir) {
    const origin = new THREE.Vector3(this.position.x, this.position.y + 1.0, this.position.z);
    const feelerDist = 2.6 + this.radius;

    // Center ray check
    this._probeRay.set(origin, desiredDir);
    const centerHit = arena.raycastSegment(this._probeRay, feelerDist, this._probePoint, this._probeNormal);
    if (!centerHit) return desiredDir;

    // Test left & right angled feelers (45 deg)
    const angle = 0.78;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const leftDir = new THREE.Vector3(
      desiredDir.x * cos - desiredDir.z * sin,
      0,
      desiredDir.x * sin + desiredDir.z * cos
    );
    const rightDir = new THREE.Vector3(
      desiredDir.x * cos + desiredDir.z * sin,
      0,
      -desiredDir.x * sin + desiredDir.z * cos
    );

    this._probeRay.set(origin, leftDir);
    const leftHit = arena.raycastSegment(this._probeRay, feelerDist * 1.2, this._probePoint, this._probeNormal);
    this._probeRay.set(origin, rightDir);
    const rightHit = arena.raycastSegment(this._probeRay, feelerDist * 1.2, this._probePoint, this._probeNormal);

    const lScore = leftHit ? leftHit.distance : feelerDist * 1.5;
    const rScore = rightHit ? rightHit.distance : feelerDist * 1.5;

    return lScore >= rScore ? leftDir : rightDir;
  }

  update(dt, { player, arena, effects, allEnemies, cameraPos, onFire, onBossPhase2 }) {
    if (!this.alive) return;
    this.animTime += dt;

    // Boss Phase 2 Rage transition (< 50% HP)
    if (this.isBoss && this.phase === 1 && this.health <= this.maxHealth * 0.5) {
      this.phase = 2;
      this.speed *= 1.28;
      this.fireRate *= 0.72;
      this.accentColor = 0xffb800;
      this.coreMat.color.setHex(0xffb800);
      this.coreMat.emissive.setHex(0xff6b00);
      this.coreMat.emissiveIntensity = 2.8;
      onBossPhase2?.(this);
    }

    // Hit flash & stagger decay
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.armorMat.emissive.setHex(0x000000);
        this.armorMat.emissiveIntensity = 0;
      }
    }
    this.staggerPitch = THREE.MathUtils.lerp(this.staggerPitch, 0, Math.min(1, dt * 14));
    this.upperBody.rotation.x = this.staggerPitch;
    this.chestCore.rotation.y += dt * (this.phase === 2 ? 6 : 2.5);
    if (this.sensorArray) {
      this.sensorArray.rotation.y += dt * 4;
    }
    if (this.bossShieldRing) {
      this.bossShieldRing.rotation.z += dt * (this.phase === 2 ? 5.5 : 1.8);
    }

    // Direction to player
    const toPlayer = new THREE.Vector3(
      player.position.x - this.position.x,
      0,
      player.position.z - this.position.z
    );
    const dist = toPlayer.length();
    if (dist > 1e-4) toPlayer.divideScalar(dist);

    const muzzleOrigin = new THREE.Vector3(
      this.position.x,
      this.position.y + 1.35 * (this.isBoss ? 1.8 : 1),
      this.position.z
    );
    const playerAimTarget = new THREE.Vector3(
      player.position.x,
      player.position.y + 1.25,
      player.position.z
    );
    const hasLOS = arena.hasLineOfSight(muzzleOrigin, playerAimTarget);

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      // If blocked by cover, actively peek laterally
      this.strafeSign *= -1;
      this.strafeTimer = hasLOS ? 1.5 + Math.random() * 1.8 : 0.9 + Math.random() * 0.8;
    }

    const strafeVec = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).multiplyScalar(this.strafeSign);
    let desiredDir = new THREE.Vector3();

    if (!hasLOS) {
      // Tactical flanking around cover
      desiredDir.addScaledVector(toPlayer, 0.75);
      desiredDir.addScaledVector(strafeVec, 0.95);
    } else if (dist > this.preferredRange + 2.5) {
      desiredDir.addScaledVector(toPlayer, 0.92);
      desiredDir.addScaledVector(strafeVec, 0.45);
    } else if (dist < this.preferredRange - 3.5) {
      desiredDir.addScaledVector(toPlayer, -0.55);
      desiredDir.addScaledVector(strafeVec, 0.88);
    } else {
      desiredDir.addScaledVector(strafeVec, 0.96);
    }

    // Separation from sibling robots
    for (let i = 0; i < allEnemies.length; i++) {
      const other = allEnemies[i];
      if (other === this || !other.alive) continue;
      const dx = this.position.x - other.position.x;
      const dz = this.position.z - other.position.z;
      const dSq = dx * dx + dz * dz;
      const minSep = this.radius + other.radius + 1.1;
      if (dSq > 1e-4 && dSq < minSep * minSep) {
        const d = Math.sqrt(dSq);
        const push = (minSep - d) / minSep;
        desiredDir.x += (dx / d) * push * 1.85;
        desiredDir.z += (dz / d) * push * 1.85;
      }
    }

    if (desiredDir.lengthSq() > 1e-4) {
      desiredDir.normalize();
      desiredDir = this._steerAroundObstacles(arena, desiredDir);
    }

    this.velocity.x = THREE.MathUtils.lerp(
      this.velocity.x,
      desiredDir.x * this.speed,
      Math.min(1, dt * 6.5)
    );
    this.velocity.z = THREE.MathUtils.lerp(
      this.velocity.z,
      desiredDir.z * this.speed,
      Math.min(1, dt * 6.5)
    );

    this._moveAndCollide(dt, arena);

    const targetYaw = Math.atan2(toPlayer.x, toPlayer.z);
    this.root.position.copy(this.position);
    this.root.rotation.y = targetYaw;

    // Hover / Walk animation
    if (this.isHover) {
      this.modelGroup.position.y = 0.25 + Math.sin(this.animTime * 4.4) * 0.16;
      if (this.hoverRing) this.hoverRing.rotation.z += dt * 4.5;
    } else if (this.leftLeg && this.rightLeg) {
      const moveAmt = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / this.speed);
      const swing = Math.sin(this.animTime * (this.isBoss ? 5.5 : 8.5)) * 0.34 * moveAmt;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
    }

    if (this.hpBarGroup && this.hpBarGroup.visible && cameraPos) {
      this.hpBarGroup.lookAt(cameraPos);
    }

    // Firing logic with predictive player lead
    this.fireCooldown -= dt;
    if (this.fireCooldown <= 0 && player.alive && dist < 48) {
      if (hasLOS) {
        this.fireCooldown = this.fireRate + Math.random() * 0.3;
        const projSpeed = (this.isBoss ? 36 : 33) * this.projSpeedMult;
        const leadTime = Math.min(0.45, dist / projSpeed) * 0.45;
        const predictedTarget = playerAimTarget
          .clone()
          .addScaledVector(player.velocity, leadTime);

        const baseDir = predictedTarget.sub(muzzleOrigin).normalize();

        if (this.isBoss) {
          // Boss fires fan salvo (3 bolts in Phase 1, 5 bolts in Phase 2)
          const spreadAngles = this.phase === 2 ? [-0.18, -0.09, 0, 0.09, 0.18] : [-0.1, 0, 0.1];
          for (const ang of spreadAngles) {
            const dir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
            effects.spawnProjectile({
              origin: muzzleOrigin,
              direction: dir,
              speed: projSpeed,
              damage: this.damage,
              isEnemy: true,
              isBoss: true,
              life: 2.6,
            });
          }
        } else if (this.type === 'enforcer') {
          // Twin-bolt spread
          [-0.04, 0.04].forEach((ang) => {
            const dir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
            effects.spawnProjectile({
              origin: muzzleOrigin,
              direction: dir,
              speed: projSpeed,
              damage: this.damage,
              isEnemy: true,
              life: 2.2,
            });
          });
        } else {
          const s = 0.045 * this.spreadMult;
          baseDir.x += (Math.random() - 0.5) * s;
          baseDir.y += (Math.random() - 0.5) * (s * 0.78);
          baseDir.z += (Math.random() - 0.5) * s;
          baseDir.normalize();
          effects.spawnProjectile({
            origin: muzzleOrigin,
            direction: baseDir,
            speed: projSpeed,
            damage: this.damage,
            isEnemy: true,
            life: 2.2,
          });
        }

        onFire?.(this);
      } else {
        this.fireCooldown = 0.32;
      }
    }
  }

  _moveAndCollide(dt, arena) {
    const r = this.radius;
    const bound = arena.halfSize - r - 0.25;

    this.position.x = THREE.MathUtils.clamp(this.position.x + this.velocity.x * dt, -bound, bound);
    for (let i = 0; i < arena.colliders.length; i++) {
      const box = arena.colliders[i].box;
      if (box.max.y <= 0.3) continue;
      if (
        this.position.x + r > box.min.x &&
        this.position.x - r < box.max.x &&
        this.position.z + r > box.min.z &&
        this.position.z - r < box.max.z
      ) {
        if (this.velocity.x > 0) this.position.x = box.min.x - r;
        else if (this.velocity.x < 0) this.position.x = box.max.x + r;
        this.velocity.x *= -0.35;
      }
    }

    this.position.z = THREE.MathUtils.clamp(this.position.z + this.velocity.z * dt, -bound, bound);
    for (let i = 0; i < arena.colliders.length; i++) {
      const box = arena.colliders[i].box;
      if (box.max.y <= 0.3) continue;
      if (
        this.position.x + r > box.min.x &&
        this.position.x - r < box.max.x &&
        this.position.z + r > box.min.z &&
        this.position.z - r < box.max.z
      ) {
        if (this.velocity.z > 0) this.position.z = box.min.z - r;
        else if (this.velocity.z < 0) this.position.z = box.max.z + r;
        this.velocity.z *= -0.35;
      }
    }
  }

  getCenterPosition() {
    return new THREE.Vector3(
      this.position.x,
      this.position.y + (this.isBoss ? 2.4 : 1.25),
      this.position.z
    );
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
  }
}

/**
 * Manages wave spawning, boss waves (every 3 waves), and active robot updates.
 */
export class EnemyManager {
  constructor(scene, arena, difficulty = getDifficultyConfig('normal')) {
    this.scene = scene;
    this.arena = arena;
    this.difficulty = difficulty;
    this.enemies = [];
    this.wave = 1;
    this.wavePending = false;
    this.waveDelayTimer = 0;
  }

  setDifficulty(difficulty) {
    this.difficulty = difficulty;
  }

  _pickFarSpawnPoints(playerPos) {
    return this.arena
      .getSpawnPoints()
      .slice()
      .sort((a, b) => b.distanceToSquared(playerPos) - a.distanceToSquared(playerPos));
  }

  spawnWave(waveNumber, playerPos, onBossSpawn) {
    this.wave = waveNumber;
    this.wavePending = false;

    const diff = this.difficulty;
    const spawnPoints = this._pickFarSpawnPoints(playerPos);
    const isBossWave = waveNumber % 3 === 0;

    if (isBossWave) {
      const bossPos = spawnPoints[0].clone();
      const boss = new RobotEnemy(
        this.scene,
        bossPos,
        'boss',
        Math.floor(waveNumber / 3) - 1,
        diff
      );
      this.enemies.push(boss);

      const escortCount = diff.bossEscortCount;
      for (let i = 1; i <= escortCount; i++) {
        const pt = spawnPoints[i % spawnPoints.length].clone();
        const escortType =
          diff.extraHardMix && i === 1
            ? 'enforcer'
            : diff.extraHardMix && i === 2
              ? 'interceptor'
              : 'scout';
        this.enemies.push(
          new RobotEnemy(this.scene, pt, escortType, Math.floor(waveNumber / 2), diff)
        );
      }
      onBossSpawn?.(boss);
      return;
    }

    const count = Math.max(3, 4 + waveNumber * 2 + diff.waveCountOffset);
    for (let i = 0; i < count; i++) {
      const basePt = spawnPoints[i % Math.min(spawnPoints.length, 6)];
      const jitterX = (Math.random() - 0.5) * 3.5;
      const jitterZ = (Math.random() - 0.5) * 3.5;
      const pos = new THREE.Vector3(
        THREE.MathUtils.clamp(basePt.x + jitterX, -30, 30),
        0,
        THREE.MathUtils.clamp(basePt.z + jitterZ, -30, 30)
      );

      let type = 'scout';
      if (diff.extraHardMix) {
        if (i % 4 === 3 || (waveNumber >= 1 && i === 0)) type = 'enforcer';
        else if (waveNumber >= 2 && i % 3 === 1) type = 'interceptor';
      } else {
        if (waveNumber >= 2 && i % 4 === 3) type = 'enforcer';
        else if (waveNumber >= 3 && i % 3 === 2) type = 'interceptor';
      }

      const robot = new RobotEnemy(
        this.scene,
        pos,
        type,
        Math.floor((waveNumber - 1) / 2),
        diff
      );
      this.enemies.push(robot);
    }
  }

  spawnReinforcements(playerPos, count = 2) {
    const spawnPoints = this._pickFarSpawnPoints(playerPos);
    for (let i = 0; i < count; i++) {
      const pt = spawnPoints[i % spawnPoints.length].clone();
      this.enemies.push(new RobotEnemy(this.scene, pt, 'interceptor', 0, this.difficulty));
    }
  }

  getActiveBoss() {
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].alive && this.enemies[i].isBoss) {
        return this.enemies[i];
      }
    }
    return null;
  }

  update(dt, { player, effects, cameraPos, onEnemyFire, onBossPhase2, onWaveStart, onBossSpawn }) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive) {
        e.dispose();
        this.enemies.splice(i, 1);
        continue;
      }
      e.update(dt, {
        player,
        arena: this.arena,
        effects,
        allEnemies: this.enemies,
        cameraPos,
        onFire: onEnemyFire,
        onBossPhase2: (boss) => {
          if (!boss.summonedReinforcements) {
            boss.summonedReinforcements = true;
            this.spawnReinforcements(player.position, 2);
          }
          onBossPhase2?.(boss);
        },
      });
    }

    if (this.enemies.length === 0 && player.alive) {
      if (!this.wavePending) {
        this.wavePending = true;
        this.waveDelayTimer = 2.4;
      } else {
        this.waveDelayTimer -= dt;
        if (this.waveDelayTimer <= 0) {
          const nextWave = this.wave + 1;
          this.spawnWave(nextWave, player.position, onBossSpawn);
          onWaveStart?.(nextWave);
        }
      }
    }
  }

  clear() {
    for (const e of this.enemies) {
      e.dispose();
    }
    this.enemies.length = 0;
    this.wave = 1;
    this.wavePending = false;
    this.waveDelayTimer = 0;
  }
}
