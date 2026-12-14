import * as THREE from 'three';

/**
 * Renders live remote human players inside the 3D arena for multiplayer rooms.
 * Interpolates transforms smoothly and displays floating callsign nameplates.
 */
export class RemotePlayersManager {
  constructor(scene) {
    this.scene = scene;
    this.avatars = new Map(); // playerId -> { root, targetPos, targetYaw, name, nameplate }
  }

  _createNameplate(name) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(5, 12, 26, 0.78)';
    ctx.fillRect(10, 10, 236, 44);
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 44);

    ctx.fillStyle = '#e8f4ff';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 16), 128, 32);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(2.1, 0.52, 1);
    sprite.position.set(0, 2.35, 0);
    return sprite;
  }

  _createAvatar(player) {
    const root = new THREE.Group();
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x1c3554,
      roughness: 0.32,
      metalness: 0.8,
    });
    const cyanMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00d8ff,
      emissiveIntensity: 1.5,
    });

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.85, 0.4), armorMat);
    legs.position.y = 0.42;
    legs.castShadow = true;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.76, 0.46), armorMat);
    torso.position.y = 1.22;
    torso.castShadow = true;

    const core = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.5), cyanMat);
    core.position.y = 1.24;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.4, 0.44), armorMat);
    head.position.y = 1.82;
    head.castShadow = true;

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.08), cyanMat);
    visor.position.set(0, 1.84, 0.22);

    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.75), armorMat);
    rifle.position.set(0.42, 1.25, 0.35);

    const nameplate = this._createNameplate(player.name || 'STRIKER');
    root.add(legs, torso, core, head, visor, rifle, nameplate);

    const pos = player.position || { x: 0, y: 0, z: 24 };
    root.position.set(pos.x, pos.y, pos.z);
    this.scene.add(root);

    return {
      root,
      targetPos: new THREE.Vector3(pos.x, pos.y, pos.z),
      targetYaw: player.yaw || 0,
      name: player.name || 'STRIKER',
      nameplate,
    };
  }

  syncRoster(players, selfId) {
    const activeIds = new Set();
    for (const p of players) {
      if (!p?.id || p.id === selfId) continue;
      activeIds.add(p.id);
      if (!this.avatars.has(p.id)) {
        this.avatars.set(p.id, this._createAvatar(p));
      }
    }

    for (const id of Array.from(this.avatars.keys())) {
      if (!activeIds.has(id)) {
        this.removePlayer(id);
      }
    }
  }

  updateRemoteState({ id, position, yaw }) {
    const avatar = this.avatars.get(id);
    if (!avatar) return;
    if (position) {
      avatar.targetPos.set(position.x, position.y, position.z);
    }
    if (typeof yaw === 'number') {
      // Camera yaw faces -Z; remote mesh faces +Z so invert + PI
      avatar.targetYaw = yaw + Math.PI;
    }
  }

  removePlayer(id) {
    const avatar = this.avatars.get(id);
    if (!avatar) return;
    this.scene.remove(avatar.root);
    avatar.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (obj.material.map) obj.material.map.dispose();
        obj.material.dispose();
      }
    });
    this.avatars.delete(id);
  }

  update(dt) {
    const alpha = Math.min(1, dt * 14);
    for (const avatar of this.avatars.values()) {
      avatar.root.position.lerp(avatar.targetPos, alpha);
      // Shortest angular interpolation
      let diff = avatar.targetYaw - avatar.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      avatar.root.rotation.y += diff * alpha;
    }
  }

  clear() {
    for (const id of Array.from(this.avatars.keys())) {
      this.removePlayer(id);
    }
  }
}
