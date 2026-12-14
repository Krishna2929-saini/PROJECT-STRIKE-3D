import * as THREE from 'three';

/**
 * Upgraded V2.0 VX-9 Plasma Carbine with detachable energy cell reload animation,
 * live rear ammo-charge bar, heat vents, holo-optic, recoil, and multi-plane muzzle flare.
 */
export class PlasmaCarbine {
  constructor(camera) {
    this.camera = camera;
    this.root = new THREE.Group();
    this.weaponMesh = new THREE.Group();
    this.root.add(this.weaponMesh);

    this.basePos = new THREE.Vector3(0.28, -0.24, -0.48);
    this.root.position.copy(this.basePos);
    this.camera.add(this.root);

    this.recoilZ = 0;
    this.recoilRotX = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.bobTimer = 0;
    this.muzzleFlashTimer = 0;
    this.reloadProgress = 0;
    this.reloadDuration = 1.05;
    this.isReloading = false;
    this.barrelHeat = 0;

    this._buildModel();
  }

  _buildModel() {
    const gunMetal = new THREE.MeshStandardMaterial({
      color: 0x1a2335,
      roughness: 0.3,
      metalness: 0.88,
    });
    const darkTrim = new THREE.MeshStandardMaterial({
      color: 0x0c111d,
      roughness: 0.48,
      metalness: 0.65,
    });
    const titanium = new THREE.MeshStandardMaterial({
      color: 0x425778,
      roughness: 0.25,
      metalness: 0.92,
    });
    this.plasmaMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00e1ff,
      emissiveIntensity: 1.9,
      roughness: 0.14,
    });
    this.chargeBarMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });

    // Main Receiver Body & Sculpted Rear Stock
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.14, 0.56), gunMetal);
    this.weaponMesh.add(receiver);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.125, 0.22), darkTrim);
    stock.position.set(0, -0.02, 0.34);
    this.weaponMesh.add(stock);

    // Upper Titanium Shroud
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.056, 0.46), titanium);
    shroud.position.set(0, 0.065, -0.05);
    this.weaponMesh.add(shroud);

    // Live Ammo Charge Strip on top-rear of receiver
    const chargeBack = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.012, 0.14), darkTrim);
    chargeBack.position.set(0, 0.096, 0.19);
    this.weaponMesh.add(chargeBack);

    this.chargeBar = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.125), this.chargeBarMat);
    this.chargeBar.position.set(0, 0.098, 0.19);
    this.weaponMesh.add(this.chargeBar);

    // Reciprocating Top Bolt Slide
    this.bolt = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.036, 0.22), darkTrim);
    this.bolt.position.set(0, 0.092, 0.02);
    this.weaponMesh.add(this.bolt);

    // Glowing Barrel Core + Ventilated Shroud Rails
    const barrelCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.46, 12),
      this.plasmaMat
    );
    barrelCore.rotation.x = Math.PI / 2;
    barrelCore.position.set(0, 0.015, -0.45);
    this.weaponMesh.add(barrelCore);

    const muzzleTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.032, 0.08, 12),
      titanium
    );
    muzzleTip.rotation.x = Math.PI / 2;
    muzzleTip.position.set(0, 0.015, -0.66);
    this.weaponMesh.add(muzzleTip);

    const upperRail = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.025, 0.38), gunMetal);
    upperRail.position.set(0, 0.054, -0.42);
    this.weaponMesh.add(upperRail);

    const lowerRail = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.036, 0.34), darkTrim);
    lowerRail.position.set(0, -0.032, -0.4);
    this.weaponMesh.add(lowerRail);

    // Angled Foregrip
    const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.09, 0.058), darkTrim);
    foregrip.position.set(0, -0.088, -0.34);
    foregrip.rotation.x = -0.25;
    this.weaponMesh.add(foregrip);

    // Glowing Side Plasma Coils + Conduits
    for (let i = 0; i < 5; i++) {
      const zOff = -0.17 - i * 0.07;
      const coil = new THREE.Mesh(new THREE.BoxGeometry(0.136, 0.04, 0.03), this.plasmaMat);
      coil.position.set(0, 0.015, zOff);
      this.weaponMesh.add(coil);
    }

    // Pistol Grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.16, 0.095), darkTrim);
    grip.position.set(0, -0.12, 0.16);
    grip.rotation.x = 0.28;
    this.weaponMesh.add(grip);

    // Detachable Translucent Plasma Magazine Cell (animated on reload!)
    this.magGroup = new THREE.Group();
    this.magBasePos = new THREE.Vector3(0, -0.115, -0.05);
    this.magGroup.position.copy(this.magBasePos);
    this.magGroup.rotation.x = -0.14;

    const magBody = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.145, 0.088), titanium);
    const magCore = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.09, 0.04), this.plasmaMat);
    this.magGroup.add(magBody, magCore);
    this.weaponMesh.add(this.magGroup);

    // Holographic Reflex Sight + Frame
    const sightFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.058, 0.1), darkTrim);
    sightFrame.position.set(0, 0.116, -0.05);
    this.weaponMesh.add(sightFrame);

    const opticGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.058, 0.04),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
      })
    );
    opticGlass.position.set(0, 0.122, -0.05);
    this.weaponMesh.add(opticGlass);

    const holoDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.004, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x80ffff })
    );
    holoDot.position.set(0, 0.122, -0.05);
    this.weaponMesh.add(holoDot);

    // Muzzle Origin + Multi-plane Flash
    this.muzzleAnchor = new THREE.Object3D();
    this.muzzleAnchor.position.set(0, 0.015, -0.71);
    this.weaponMesh.add(this.muzzleAnchor);

    this.muzzleGroup = new THREE.Group();
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0x99ffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const flashCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), flashMat);
    flashCore.scale.set(1, 1, 2.3);
    const flareA = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.07), flashMat);
    const flareB = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.32), flashMat);
    this.muzzleGroup.add(flashCore, flareA, flareB);
    this.muzzleGroup.visible = false;
    this.muzzleAnchor.add(this.muzzleGroup);

    this.muzzleLight = new THREE.PointLight(0x00f0ff, 0, 8, 2);
    this.muzzleAnchor.add(this.muzzleLight);
  }

  addLookSway(dx, dy) {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00018, -0.042, 0.042);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00018, -0.036, 0.036);
  }

  triggerFire() {
    this.recoilZ = 0.09;
    this.recoilRotX = 0.115;
    this.barrelHeat = Math.min(1, this.barrelHeat + 0.25);
    this.muzzleFlashTimer = 0.06;
    this.muzzleGroup.visible = true;
    this.muzzleGroup.rotation.z = Math.random() * Math.PI;
    const s = 0.88 + Math.random() * 0.35;
    this.muzzleGroup.scale.setScalar(s);
    this.muzzleLight.intensity = 7;
  }

  triggerReload(duration = 1.05) {
    this.isReloading = true;
    this.reloadDuration = duration;
    this.reloadProgress = 0;
  }

  getMuzzleWorldPosition(target = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.muzzleAnchor.getWorldPosition(target);
  }

  update(dt, { speedRatio, isGrounded, isSprinting, reloading, ammoRatio = 1 }) {
    this.recoilZ = THREE.MathUtils.lerp(this.recoilZ, 0, Math.min(1, dt * 18));
    this.recoilRotX = THREE.MathUtils.lerp(this.recoilRotX, 0, Math.min(1, dt * 16));
    this.barrelHeat = Math.max(0, this.barrelHeat - dt * 1.4);

    this.swayX = THREE.MathUtils.lerp(this.swayX, 0, Math.min(1, dt * 10));
    this.swayY = THREE.MathUtils.lerp(this.swayY, 0, Math.min(1, dt * 10));

    // Update live ammo indicator strip on gun
    const clampedAmmo = Math.max(0.03, Math.min(1, ammoRatio));
    this.chargeBar.scale.z = clampedAmmo;
    this.chargeBar.position.z = 0.19 + (1 - clampedAmmo) * 0.06;
    if (ammoRatio <= 0.25) {
      this.chargeBarMat.color.setHex(0xff2e5b);
    } else if (ammoRatio <= 0.5) {
      this.chargeBarMat.color.setHex(0xffb800);
    } else {
      this.chargeBarMat.color.setHex(0x00f0ff);
    }

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    this.bolt.position.z = 0.02 + this.recoilZ * 0.95;

    if (isGrounded && speedRatio > 0.08) {
      this.bobTimer += dt * (isSprinting ? 13 : 9.5);
    } else {
      this.bobTimer += dt * 1.5;
    }

    const bobAmp = isGrounded && speedRatio > 0.08 ? 0.012 * speedRatio : 0.0022;
    const bobX = Math.cos(this.bobTimer * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobTimer)) * -bobAmp * 1.2;

    let reloadTiltX = 0;
    let reloadTiltZ = 0;
    let reloadDropY = 0;
    if (reloading) {
      this.reloadProgress += dt;
      const norm = Math.min(1, this.reloadProgress / (this.reloadDuration || 1));
      const t = Math.sin(norm * Math.PI);
      reloadTiltX = -0.42 * t;
      reloadTiltZ = 0.42 * t;
      reloadDropY = -0.065 * t;

      // Eject plasma magazine downward, then snap back in
      const magDrop = Math.sin(norm * Math.PI) * 0.16;
      this.magGroup.position.y = this.magBasePos.y - magDrop;
      this.plasmaMat.emissiveIntensity = 0.6 + Math.abs(Math.sin(this.reloadProgress * 16)) * 2.3;
    } else {
      this.isReloading = false;
      this.magGroup.position.y = THREE.MathUtils.lerp(
        this.magGroup.position.y,
        this.magBasePos.y,
        Math.min(1, dt * 16)
      );
      this.plasmaMat.emissiveIntensity = 1.9 + this.barrelHeat * 1.2;
    }

    const sprintRoll = isSprinting && speedRatio > 0.2 && !reloading ? 0.15 : 0;

    this.root.position.set(
      this.basePos.x + bobX + this.swayX,
      this.basePos.y + bobY + this.swayY + reloadDropY,
      this.basePos.z + this.recoilZ
    );

    this.weaponMesh.rotation.x = THREE.MathUtils.lerp(
      this.weaponMesh.rotation.x,
      this.recoilRotX + reloadTiltX,
      Math.min(1, dt * 18)
    );
    this.weaponMesh.rotation.z = THREE.MathUtils.lerp(
      this.weaponMesh.rotation.z,
      sprintRoll + reloadTiltZ,
      Math.min(1, dt * 12)
    );
  }
}
