import * as THREE from 'three';

/**
 * Upgraded V2.0 futuristic cyber-grid 3D combat arena with PBR roughness maps,
 * emissive energy conduits, crisp directional shadows, and regenerating pickups.
 */
export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.halfSize = 34;
    this.colliders = [];
    this.pickups = [];
    this.coreGroup = null;
    this.coreLight = null;
    this.dirLight = null;
    this.ceilingRing = null;

    this._rayHitPoint = new THREE.Vector3();
    this._buildEnvironment();
    this._buildLighting();
    this._buildArenaGeometry();
    this._buildPickups();
  }

  _buildEnvironment() {
    this.scene.background = new THREE.Color(0x030712);
    this.scene.fog = new THREE.FogExp2(0x040917, 0.0135);

    const skyGeo = new THREE.SphereGeometry(145, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      color: 0x050c1e,
      side: THREE.BackSide,
      fog: false,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(sky);

    // Distant orbital cyber rings
    const horizonGeo = new THREE.TorusGeometry(96, 0.38, 8, 72);
    const horizonMat = new THREE.MeshBasicMaterial({
      color: 0x00b8ff,
      transparent: true,
      opacity: 0.35,
      fog: false,
    });
    const horizonRing = new THREE.Mesh(horizonGeo, horizonMat);
    horizonRing.rotation.x = Math.PI / 2;
    horizonRing.position.y = 9;
    this.scene.add(horizonRing);

    const upperRing = new THREE.Mesh(
      new THREE.TorusGeometry(62, 0.22, 8, 64),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.22,
        fog: false,
      })
    );
    upperRing.rotation.x = Math.PI / 2;
    upperRing.position.y = 22;
    this.scene.add(upperRing);
    this.ceilingRing = upperRing;
  }

  _buildLighting() {
    const hemi = new THREE.HemisphereLight(0x64c8ff, 0x0a1328, 0.85);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xbce2ff, 1.85);
    dir.position.set(24, 42, 20);
    dir.castShadow = true;
    dir.shadow.mapSize.width = 2048;
    dir.shadow.mapSize.height = 2048;
    dir.shadow.camera.near = 4;
    dir.shadow.camera.far = 115;
    const d = 42;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    dir.shadow.bias = -0.0004;
    dir.shadow.normalBias = 0.025;
    this.scene.add(dir);
    this.dirLight = dir;

    // Rim fill directional light from opposite side for sharp robot silhouettes
    const rim = new THREE.DirectionalLight(0x2d6bff, 0.65);
    rim.position.set(-28, 22, -24);
    this.scene.add(rim);

    // Accent corner lights
    const accentColors = [
      { pos: [-25, 7.5, -25], color: 0x00f0ff },
      { pos: [25, 7.5, 25], color: 0x00f0ff },
      { pos: [-25, 7.5, 25], color: 0x0077ff },
      { pos: [25, 7.5, -25], color: 0x0077ff },
    ];
    for (const a of accentColors) {
      const light = new THREE.PointLight(a.color, 20, 38, 1.65);
      light.position.set(...a.pos);
      this.scene.add(light);
    }

    this.coreLight = new THREE.PointLight(0x00f0ff, 34, 38, 1.5);
    this.coreLight.position.set(0, 6.4, 0);
    this.scene.add(this.coreLight);
  }

  setShadowQuality(quality) {
    if (!this.dirLight) return;
    const size = quality === 'high' ? 2048 : 1024;
    if (this.dirLight.shadow.mapSize.width !== size) {
      this.dirLight.shadow.mapSize.width = size;
      this.dirLight.shadow.mapSize.height = size;
      if (this.dirLight.shadow.map) {
        this.dirLight.shadow.map.dispose();
        this.dirLight.shadow.map = null;
      }
    }
  }

  _createFloorTextures() {
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = 512;
    colorCanvas.height = 512;
    const ctx = colorCanvas.getContext('2d');

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = 512;
    roughCanvas.height = 512;
    const rctx = roughCanvas.getContext('2d');

    ctx.fillStyle = '#081020';
    ctx.fillRect(0, 0, 512, 512);
    rctx.fillStyle = '#666666';
    rctx.fillRect(0, 0, 512, 512);

    // Metallic deck plates
    const plateCoords = [
      [10, 10, 236, 236],
      [266, 10, 236, 236],
      [10, 266, 236, 236],
      [266, 266, 236, 236],
    ];
    for (const [x, y, w, h] of plateCoords) {
      ctx.fillStyle = '#0d1930';
      ctx.fillRect(x, y, w, h);
      rctx.fillStyle = '#484848';
      rctx.fillRect(x, y, w, h);

      ctx.strokeStyle = 'rgba(0, 195, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
    }

    // Sub-grid seams
    ctx.strokeStyle = 'rgba(0, 160, 255, 0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    // Major glowing grid lines & corner nodes
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, 512, 512);
    rctx.strokeStyle = '#181818';
    rctx.lineWidth = 8;
    rctx.strokeRect(0, 0, 512, 512);

    ctx.fillStyle = '#00f0ff';
    ctx.fillRect(0, 0, 12, 12);
    ctx.fillRect(500, 0, 12, 12);
    ctx.fillRect(0, 500, 12, 12);
    ctx.fillRect(500, 500, 12, 12);

    const map = new THREE.CanvasTexture(colorCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(17, 17);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;

    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(17, 17);

    return { map, roughnessMap };
  }

  _createPanelTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#101a30';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#203763';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 244, 244);

    ctx.fillStyle = '#162544';
    ctx.fillRect(22, 22, 212, 94);
    ctx.fillRect(22, 138, 212, 96);

    // Brushed rivet details
    ctx.fillStyle = '#2c487c';
    [32, 220].forEach((x) => {
      [32, 106, 148, 224].forEach((y) => {
        ctx.fillRect(x, y, 5, 5);
      });
    });

    // Accent cyan seam
    ctx.fillStyle = 'rgba(0, 240, 255, 0.58)';
    ctx.fillRect(22, 124, 212, 4);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  _addColliderBox(mesh) {
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    this.colliders.push({ box, mesh });
  }

  _buildArenaGeometry() {
    const size = this.halfSize * 2;
    const { map: floorTex, roughnessMap: floorRough } = this._createFloorTextures();
    const panelTex = this._createPanelTexture();

    const floorGeo = new THREE.PlaneGeometry(size, size);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughnessMap: floorRough,
      roughness: 0.72,
      metalness: 0.65,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({
      map: panelTex,
      roughness: 0.38,
      metalness: 0.72,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x16223b,
      roughness: 0.3,
      metalness: 0.82,
    });
    const neonCyanMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const neonOrangeMat = new THREE.MeshBasicMaterial({ color: 0xff9d00 });

    // Perimeter Walls
    const wallHeight = 9.5;
    const wallThick = 2;
    const h = this.halfSize + wallThick * 0.5;
    const walls = [
      { pos: [0, wallHeight / 2, -h], dim: [size + wallThick * 2, wallHeight, wallThick] },
      { pos: [0, wallHeight / 2, h], dim: [size + wallThick * 2, wallHeight, wallThick] },
      { pos: [-h, wallHeight / 2, 0], dim: [wallThick, wallHeight, size] },
      { pos: [h, wallHeight / 2, 0], dim: [wallThick, wallHeight, size] },
    ];

    for (const w of walls) {
      const geo = new THREE.BoxGeometry(...w.dim);
      const mesh = new THREE.Mesh(geo, wallMat);
      mesh.position.set(...w.pos);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      this.scene.add(mesh);
      this._addColliderBox(mesh);

      const isX = w.dim[0] > w.dim[2];
      const stripGeo = new THREE.BoxGeometry(isX ? size : 0.16, 0.2, isX ? 0.16 : size);
      const inwardOffset = wallThick / 2 + 0.08;
      const xPos = w.pos[0] === 0 ? 0 : w.pos[0] > 0 ? w.pos[0] - inwardOffset : w.pos[0] + inwardOffset;
      const zPos = w.pos[2] === 0 ? 0 : w.pos[2] > 0 ? w.pos[2] - inwardOffset : w.pos[2] + inwardOffset;

      const midStrip = new THREE.Mesh(stripGeo, neonCyanMat);
      midStrip.position.set(xPos, 3.8, zPos);
      this.scene.add(midStrip);

      const topStrip = new THREE.Mesh(stripGeo, neonCyanMat);
      topStrip.position.set(xPos, 8.6, zPos);
      this.scene.add(topStrip);
    }

    // Corner glowing energy pylons
    const cornerPos = [
      [-32.5, -32.5],
      [32.5, -32.5],
      [-32.5, 32.5],
      [32.5, 32.5],
    ];
    for (const [cx, cz] of cornerPos) {
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 11, 8), darkMetalMat);
      pylon.position.set(cx, 5.5, cz);
      this.scene.add(pylon);

      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 12, 8),
        neonCyanMat
      );
      beam.position.set(cx, 6.0, cz);
      this.scene.add(beam);
    }

    // Overhead structural energy arches
    for (let z = -20; z <= 20; z += 20) {
      const archGeo = new THREE.BoxGeometry(size, 0.75, 1.1);
      const arch = new THREE.Mesh(archGeo, darkMetalMat);
      arch.position.set(0, 12.8, z);
      this.scene.add(arch);

      const archGlow = new THREE.Mesh(
        new THREE.BoxGeometry(size - 6, 0.16, 0.22),
        neonCyanMat
      );
      archGlow.position.set(0, 12.38, z);
      this.scene.add(archGlow);
    }

    // Central Multi-Tiered Reactor Platform (walkable!)
    const basePlatform = new THREE.Mesh(new THREE.BoxGeometry(12, 0.8, 12), darkMetalMat);
    basePlatform.position.set(0, 0.4, 0);
    basePlatform.receiveShadow = true;
    basePlatform.castShadow = true;
    this.scene.add(basePlatform);
    this._addColliderBox(basePlatform);

    const platformTrim = new THREE.Mesh(new THREE.BoxGeometry(12.1, 0.1, 12.1), neonCyanMat);
    platformTrim.position.set(0, 0.78, 0);
    this.scene.add(platformTrim);

    const stepOffsets = [
      [0, 0.2, 6.8, 4.4, 0.4, 1.6],
      [0, 0.2, -6.8, 4.4, 0.4, 1.6],
      [6.8, 0.2, 0, 1.6, 0.4, 4.4],
      [-6.8, 0.2, 0, 1.6, 0.4, 4.4],
    ];
    for (const [x, y, z, sx, sy, sz] of stepOffsets) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), darkMetalMat);
      step.position.set(x, y, z);
      step.receiveShadow = true;
      step.castShadow = true;
      this.scene.add(step);
      this._addColliderBox(step);
    }

    // Central Reactor Pedestal + Spinning Holographic Energy Core
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 3.2), wallMat);
    pedestal.position.set(0, 1.9, 0);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    this.scene.add(pedestal);
    this._addColliderBox(pedestal);

    this.coreGroup = new THREE.Group();
    this.coreGroup.position.set(0, 5.2, 0);

    const coreCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.18, 0),
      new THREE.MeshStandardMaterial({
        color: 0x00f0ff,
        emissive: 0x00d8ff,
        emissiveIntensity: 1.8,
        roughness: 0.12,
        metalness: 0.35,
      })
    );
    this.coreGroup.add(coreCrystal);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.8,
    });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.06, 8, 40), ringMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.38, 0.05, 8, 40), ringMat);
    ring2.rotation.x = Math.PI / 3;
    this.coreGroup.add(ring1, ring2);
    this.coreRings = [ring1, ring2];
    this.scene.add(this.coreGroup);

    // Symmetric Cover Pillars
    const pillarCoords = [
      [-14, -14],
      [14, -14],
      [-14, 14],
      [14, 14],
    ];
    for (const [px, pz] of pillarCoords) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 7.6, 3.2), wallMat);
      pillar.position.set(px, 3.8, pz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.scene.add(pillar);
      this._addColliderBox(pillar);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(3.32, 0.22, 3.32), neonCyanMat);
      trim.position.set(px, 5.5, pz);
      this.scene.add(trim);

      const baseTrim = new THREE.Mesh(new THREE.BoxGeometry(3.32, 0.16, 3.32), neonCyanMat);
      baseTrim.position.set(px, 0.35, pz);
      this.scene.add(baseTrim);
    }

    // Tactical Low Cover Blocks & Jumpable Crates
    const coverDefs = [
      { pos: [0, 0.9, -18], dim: [7.5, 1.8, 1.6], accent: neonCyanMat },
      { pos: [0, 0.9, 18], dim: [7.5, 1.8, 1.6], accent: neonCyanMat },
      { pos: [-18, 0.9, 0], dim: [1.6, 1.8, 7.5], accent: neonCyanMat },
      { pos: [18, 0.9, 0], dim: [1.6, 1.8, 7.5], accent: neonCyanMat },
      { pos: [-25, 0.75, -10], dim: [3.2, 1.5, 3.2], accent: neonOrangeMat },
      { pos: [25, 0.75, 10], dim: [3.2, 1.5, 3.2], accent: neonOrangeMat },
      { pos: [-25, 0.75, 10], dim: [3.2, 1.5, 3.2], accent: neonOrangeMat },
      { pos: [25, 0.75, -10], dim: [3.2, 1.5, 3.2], accent: neonOrangeMat },
      { pos: [-28, 1.25, -28], dim: [5.5, 2.5, 5.5], accent: neonCyanMat },
      { pos: [28, 1.25, 28], dim: [5.5, 2.5, 5.5], accent: neonCyanMat },
      { pos: [-28, 1.25, 28], dim: [5.5, 2.5, 5.5], accent: neonCyanMat },
      { pos: [28, 1.25, -28], dim: [5.5, 2.5, 5.5], accent: neonCyanMat },
    ];

    for (const c of coverDefs) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...c.dim), darkMetalMat);
      mesh.position.set(...c.pos);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this._addColliderBox(mesh);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(c.dim[0] + 0.08, 0.12, c.dim[2] + 0.08),
        c.accent
      );
      trim.position.set(c.pos[0], c.pos[1] + c.dim[1] / 2 - 0.14, c.pos[2]);
      this.scene.add(trim);
    }
  }

  _buildPickups() {
    const locations = [
      new THREE.Vector3(-22, 1.0, -22),
      new THREE.Vector3(22, 1.0, 22),
      new THREE.Vector3(-22, 1.0, 22),
      new THREE.Vector3(22, 1.0, -22),
    ];

    const crystalGeo = new THREE.OctahedronGeometry(0.45, 0);
    const ringGeo = new THREE.TorusGeometry(0.65, 0.04, 8, 24);
    const padGeo = new THREE.CylinderGeometry(0.75, 0.9, 0.12, 16);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x0e253d,
      emissive: 0x004d40,
      metalness: 0.75,
      roughness: 0.28,
    });

    for (const pos of locations) {
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(pos.x, 0.06, pos.z);
      this.scene.add(pad);

      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0x00ff9d,
        emissive: 0x00e676,
        emissiveIntensity: 1.6,
        roughness: 0.15,
        metalness: 0.3,
      });
      const crystal = new THREE.Mesh(crystalGeo, crystalMat);
      crystal.position.copy(pos);

      const halo = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0x00ff9d, transparent: true, opacity: 0.65 })
      );
      halo.rotation.x = Math.PI / 2;
      crystal.add(halo);
      this.scene.add(crystal);

      this.pickups.push({
        position: pos.clone(),
        mesh: crystal,
        active: true,
        cooldown: 0,
      });
    }
  }

  getSpawnPoints() {
    return [
      new THREE.Vector3(0, 0, -28),
      new THREE.Vector3(0, 0, 28),
      new THREE.Vector3(-28, 0, 0),
      new THREE.Vector3(28, 0, 0),
      new THREE.Vector3(-21, 0, -21),
      new THREE.Vector3(21, 0, 21),
      new THREE.Vector3(-21, 0, 21),
      new THREE.Vector3(21, 0, -21),
    ];
  }

  raycastSegment(ray, maxDistance, outPoint, outNormal) {
    let closest = maxDistance;
    let hitBox = null;

    if (ray.direction.y < -1e-5 && ray.origin.y > 0) {
      const tFloor = -ray.origin.y / ray.direction.y;
      if (tFloor >= 0 && tFloor < closest) {
        closest = tFloor;
        outPoint.copy(ray.origin).addScaledVector(ray.direction, tFloor);
        outNormal.set(0, 1, 0);
        hitBox = 'floor';
      }
    }

    for (let i = 0; i < this.colliders.length; i++) {
      const box = this.colliders[i].box;
      const hit = ray.intersectBox(box, this._rayHitPoint);
      if (hit) {
        const dist = ray.origin.distanceTo(hit);
        if (dist < closest) {
          closest = dist;
          outPoint.copy(hit);
          hitBox = box;
        }
      }
    }

    if (!hitBox) return null;

    if (hitBox !== 'floor') {
      const eps = 1e-3;
      if (Math.abs(outPoint.x - hitBox.min.x) < eps) outNormal.set(-1, 0, 0);
      else if (Math.abs(outPoint.x - hitBox.max.x) < eps) outNormal.set(1, 0, 0);
      else if (Math.abs(outPoint.y - hitBox.min.y) < eps) outNormal.set(0, -1, 0);
      else if (Math.abs(outPoint.y - hitBox.max.y) < eps) outNormal.set(0, 1, 0);
      else if (Math.abs(outPoint.z - hitBox.min.z) < eps) outNormal.set(0, 0, -1);
      else outNormal.set(0, 0, 1);
    }

    return { distance: closest };
  }

  hasLineOfSight(from, to) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len < 1e-4) return true;
    dir.divideScalar(len);
    const ray = new THREE.Ray(from, dir);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < this.colliders.length; i++) {
      const hit = ray.intersectBox(this.colliders[i].box, tmp);
      if (hit && from.distanceTo(hit) < len - 0.3) {
        return false;
      }
    }
    return true;
  }

  update(dt, elapsed, player, onPickup, pickupCooldown = 14) {
    if (this.coreGroup) {
      this.coreGroup.rotation.y = elapsed * 0.9;
      this.coreGroup.position.y = 5.25 + Math.sin(elapsed * 2.2) * 0.25;
      this.coreRings[0].rotation.x = elapsed * 1.5;
      this.coreRings[1].rotation.z = -elapsed * 1.15;
      this.coreLight.intensity = 28 + Math.sin(elapsed * 3.5) * 7;
    }
    if (this.ceilingRing) {
      this.ceilingRing.rotation.z = elapsed * 0.12;
    }

    for (const p of this.pickups) {
      if (!p.active) {
        p.cooldown -= dt;
        if (p.cooldown <= 0) {
          p.active = true;
          p.mesh.visible = true;
        }
        continue;
      }

      p.mesh.rotation.y += dt * 2.2;
      p.mesh.position.y = p.position.y + Math.sin(elapsed * 3.0 + p.position.x) * 0.16;

      if (player && player.alive) {
        const dx = player.position.x - p.position.x;
        const dz = player.position.z - p.position.z;
        const dy = Math.abs(player.position.y - p.position.y);
        if (dx * dx + dz * dz < 2.5 && dy < 2.2) {
          if (player.health < player.maxHealth || player.ammo < player.maxAmmo) {
            p.active = false;
            p.cooldown = pickupCooldown;
            p.mesh.visible = false;
            onPickup?.();
          }
        }
      }
    }
  }

  resetPickups() {
    for (const p of this.pickups) {
      p.active = true;
      p.cooldown = 0;
      p.mesh.visible = true;
    }
  }
}
