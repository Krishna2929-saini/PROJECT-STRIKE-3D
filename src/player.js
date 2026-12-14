import * as THREE from 'three';

/**
 * First-person player controller with pointer-lock look, WASD movement,
 * sprint, jump, step-up & AABB sliding collision, and plasma carbine firing.
 */
export class PlayerController {
  constructor(camera, weapon, sound) {
    this.camera = camera;
    this.weapon = weapon;
    this.sound = sound;

    this.camera.rotation.order = 'YXZ';

    this.maxHealth = 100;
    this.maxAmmo = 24;
    this.eyeHeight = 1.65;
    this.radius = 0.55;
    this.height = 1.85;

    this.walkSpeed = 9.5;
    this.sprintSpeed = 14.2;
    this.jumpVelocity = 9.2;
    this.gravity = 24.0;
    this.fireInterval = 0.145;
    this.reloadDuration = 1.05;
    this.sensitivity = 1.0;

    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;

    this.keys = new Set();
    this.isFiring = false;
    this.isGrounded = false;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;

    this.health = this.maxHealth;
    this.ammo = this.maxAmmo;
    this.alive = true;

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._moveDir = new THREE.Vector3();
    this._aimRay = new THREE.Ray();
    this._aimDir = new THREE.Vector3();
    this._hitPoint = new THREE.Vector3();
    this._hitNormal = new THREE.Vector3();
    this._playerBox = new THREE.Box3();

    this.reset();
  }

  reset(maxHealth = 100) {
    this.maxHealth = maxHealth;
    this.position.set(0, 0, 24);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.health = this.maxHealth;
    this.ammo = this.maxAmmo;
    this.alive = true;
    this.isGrounded = true;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.isFiring = false;
    this.keys.clear();
    this._syncCamera();
  }

  setSensitivity(val) {
    this.sensitivity = val;
  }

  onKeyDown(code) {
    this.keys.add(code);
    if (code === 'Space' && this.isGrounded && this.alive) {
      this.velocity.y = this.jumpVelocity;
      this.isGrounded = false;
      this.sound.playJump();
    }
    if (code === 'KeyR' && this.alive) {
      this.startReload();
    }
  }

  onKeyUp(code) {
    this.keys.delete(code);
  }

  clearInputs() {
    this.keys.clear();
    this.isFiring = false;
  }

  onMouseMove(dx, dy) {
    if (!this.alive) return;
    const scale = 0.0021 * this.sensitivity;
    this.yaw -= dx * scale;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * scale, -1.48, 1.48);
    this.weapon.addLookSway(dx, dy);
  }

  startReload() {
    if (this.reloading || this.ammo >= this.maxAmmo) return false;
    this.reloading = true;
    this.reloadTimer = this.reloadDuration;
    this.weapon.triggerReload(this.reloadDuration);
    this.sound.playReload();
    return true;
  }

  heal(amountHealth, amountAmmo) {
    this.health = Math.min(this.maxHealth, this.health + amountHealth);
    this.ammo = Math.min(this.maxAmmo, this.ammo + amountAmmo);
  }

  takeDamage(amount) {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - amount);
    this.sound.playPlayerHit();
    if (this.health <= 0) {
      this.alive = false;
      this.clearInputs();
    }
    return true;
  }

  getEyePosition(out = new THREE.Vector3()) {
    return out.set(this.position.x, this.position.y + this.eyeHeight, this.position.z);
  }

  intersectRay(ray, maxDistance) {
    this._playerBox.min.set(
      this.position.x - this.radius * 0.85,
      this.position.y + 0.1,
      this.position.z - this.radius * 0.85
    );
    this._playerBox.max.set(
      this.position.x + this.radius * 0.85,
      this.position.y + this.height,
      this.position.z + this.radius * 0.85
    );
    const hit = ray.intersectBox(this._playerBox, this._hitPoint);
    if (!hit) return null;
    const dist = ray.origin.distanceTo(hit);
    return dist <= maxDistance ? dist : null;
  }

  update(dt, { arena, effects, enemies, onShotFired }) {
    if (!this.alive) return;

    // Reload timer
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammo = this.maxAmmo;
      }
    }

    // Fire cooldown
    if (this.fireCooldown > 0) {
      this.fireCooldown -= dt;
    }

    // Handle firing
    if (this.isFiring && this.fireCooldown <= 0 && !this.reloading) {
      if (this.ammo > 0) {
        this._fireShot(arena, effects, enemies);
        onShotFired?.();
      } else {
        this.sound.playEmptyClick();
        this.fireCooldown = 0.25;
        this.startReload();
      }
    }

    // Movement input vector
    let inputForward = 0;
    let inputRight = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputForward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inputRight += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inputRight -= 1;

    const isSprinting =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && inputForward > 0;
    const targetSpeed = isSprinting ? this.sprintSpeed : this.walkSpeed;

    // Forward & Right on XZ plane
    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._moveDir.set(0, 0, 0);
    this._moveDir.addScaledVector(this._forward, inputForward);
    this._moveDir.addScaledVector(this._right, inputRight);
    if (this._moveDir.lengthSq() > 0) {
      this._moveDir.normalize();
    }

    const accel = this.isGrounded ? 15 : 6.5;
    const desiredVx = this._moveDir.x * targetSpeed;
    const desiredVz = this._moveDir.z * targetSpeed;
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, desiredVx, Math.min(1, dt * accel));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, desiredVz, Math.min(1, dt * accel));

    // Gravity
    this.velocity.y -= this.gravity * dt;

    // Resolve X, Z, and Y with sliding AABB collision + step-up support
    this._moveAndCollide(dt, arena);

    // Sprint FOV subtle zoom
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const speedRatio = Math.min(1, horizSpeed / this.sprintSpeed);
    const targetFov = isSprinting && speedRatio > 0.35 ? 81 : 75;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 10));
      this.camera.updateProjectionMatrix();
    }

    this._syncCamera();

    this.weapon.update(dt, {
      speedRatio,
      isGrounded: this.isGrounded,
      isSprinting,
      reloading: this.reloading,
      ammoRatio: this.ammo / this.maxAmmo,
    });
  }

  _fireShot(arena, effects, enemies) {
    this.ammo -= 1;
    this.fireCooldown = this.fireInterval;
    this.weapon.triggerFire();
    this.sound.playShoot();

    // Determine exact crosshair target point in world space
    const camPos = this.camera.getWorldPosition(new THREE.Vector3());
    this.camera.getWorldDirection(this._aimDir);
    this._aimRay.set(camPos, this._aimDir);

    let closestDist = 90;
    const worldHit = arena.raycastSegment(this._aimRay, closestDist, this._hitPoint, this._hitNormal);
    if (worldHit) {
      closestDist = worldHit.distance;
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      const d = e.intersectRay(this._aimRay, closestDist);
      if (d !== null && d < closestDist) {
        closestDist = d;
      }
    }

    const targetPoint = camPos.clone().addScaledVector(this._aimDir, closestDist);
    const muzzlePos = this.weapon.getMuzzleWorldPosition();
    effects.spawnTracer(muzzlePos, targetPoint, 0x00f0ff);
    const shotDir = targetPoint.sub(muzzlePos).normalize();

    effects.spawnProjectile({
      origin: muzzlePos,
      direction: shotDir,
      speed: 98,
      damage: 25,
      isEnemy: false,
      life: 1.5,
    });
  }

  _moveAndCollide(dt, arena) {
    const r = this.radius;
    const stepUpMax = 0.45;
    const bound = arena.halfSize - r;

    // Move X
    this.position.x += this.velocity.x * dt;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -bound, bound);
    for (let i = 0; i < arena.colliders.length; i++) {
      const box = arena.colliders[i].box;
      if (this.position.y + this.height <= box.min.y || this.position.y + stepUpMax >= box.max.y) {
        continue;
      }
      if (
        this.position.x + r > box.min.x &&
        this.position.x - r < box.max.x &&
        this.position.z + r > box.min.z &&
        this.position.z - r < box.max.z
      ) {
        if (this.velocity.x > 0) this.position.x = box.min.x - r;
        else if (this.velocity.x < 0) this.position.x = box.max.x + r;
        this.velocity.x = 0;
      }
    }

    // Move Z
    this.position.z += this.velocity.z * dt;
    this.position.z = THREE.MathUtils.clamp(this.position.z, -bound, bound);
    for (let i = 0; i < arena.colliders.length; i++) {
      const box = arena.colliders[i].box;
      if (this.position.y + this.height <= box.min.y || this.position.y + stepUpMax >= box.max.y) {
        continue;
      }
      if (
        this.position.x + r > box.min.x &&
        this.position.x - r < box.max.x &&
        this.position.z + r > box.min.z &&
        this.position.z - r < box.max.z
      ) {
        if (this.velocity.z > 0) this.position.z = box.min.z - r;
        else if (this.velocity.z < 0) this.position.z = box.max.z + r;
        this.velocity.z = 0;
      }
    }

    // Move Y & Step-up / Platform Landing
    const prevY = this.position.y;
    this.position.y += this.velocity.y * dt;
    let highestSupport = 0;

    for (let i = 0; i < arena.colliders.length; i++) {
      const box = arena.colliders[i].box;
      if (
        this.position.x + r > box.min.x &&
        this.position.x - r < box.max.x &&
        this.position.z + r > box.min.z &&
        this.position.z - r < box.max.z
      ) {
        // Support surface below feet or within step-up range
        if (prevY + stepUpMax >= box.max.y && this.position.y <= box.max.y + 0.02) {
          if (box.max.y > highestSupport) {
            highestSupport = box.max.y;
          }
        } else if (
          this.velocity.y > 0 &&
          this.position.y + this.height > box.min.y &&
          prevY + this.height <= box.min.y
        ) {
          this.position.y = box.min.y - this.height;
          this.velocity.y = 0;
        }
      }
    }

    if (this.position.y <= highestSupport) {
      this.position.y = highestSupport;
      this.velocity.y = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }
  }

  _syncCamera() {
    this.camera.position.set(
      this.position.x,
      this.position.y + this.eyeHeight,
      this.position.z
    );
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }
}
