/* Pause Menu 3D Player Preview:
   Lightweight studio turntable of the player's actual character (game/human.js),
   with drag-to-rotate, idle animation, and zero cost when hidden (RAF stops immediately
   when leaving the Stats tab or closing the Pause Menu). */
import * as THREE from "three";
import { loadHumanData, Human, EXAMPLE_BLONDE_MALE } from "./human.js?v=dev";

export class PausePlayerView {
  constructor(mount) {
    this.mount = mount;
    this.active = false;
    this.ready = false;
    this.loading = false;
    this.raf = 0;
    this.yaw = 0.28;
    this.dragging = false;
    this.lastX = 0;
    this.lastT = 0;
    this.charSig = "";
    this._onDown = (e) => { this.dragging = true; this.lastX = e.clientX; };
    this._onMove = (e) => { if (!this.dragging) return; const dx = e.clientX - this.lastX; this.lastX = e.clientX; this.yaw += dx * 0.012; };
    this._onUp = () => { this.dragging = false; };
  }

  async init(params) {
    if (this.loading) return;
    this.loading = true;
    try {
      this.D = await loadHumanData();
      const w = Math.max(240, this.mount.clientWidth || 300);
      const h = Math.max(300, this.mount.clientHeight || 380);
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.domElement.style.cssText = "width:100%;height:100%;display:block;cursor:grab";
      this.mount.innerHTML = "";
      this.mount.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(0xd4e2f4, 0x261e28, 0.9);
      const key = new THREE.DirectionalLight(0xfff1dc, 1.9); key.position.set(-2.0, 3.2, 3.5);
      const rim = new THREE.DirectionalLight(0x66c8d8, 1.05); rim.position.set(2.4, 2.4, -2.6);
      const fill = new THREE.DirectionalLight(0xf2a88c, 0.5); fill.position.set(2.5, 1.2, 2.2);
      scene.add(hemi, key, rim, fill);

      // Subtle coastal studio pedestal disc
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.68, 0.04, 32),
        new THREE.MeshLambertMaterial({ color: 0x161b24 })
      );
      ped.position.y = -0.02;
      scene.add(ped);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.60, 0.635, 36).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x19c3b1, transparent: true, opacity: 0.45 })
      );
      ring.position.y = 0.004;
      scene.add(ring);

      const camera = new THREE.PerspectiveCamera(27, w / h, 0.1, 40);
      camera.position.set(0, 1.08, 3.65);
      camera.lookAt(0, 0.94, 0);

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.ready = true;

      renderer.domElement.addEventListener("mousedown", this._onDown);
      window.addEventListener("mousemove", this._onMove);
      window.addEventListener("mouseup", this._onUp);

      this.setCharacter(params);
      if (this.active) this._startLoop();
    } catch (e) {
      console.warn("PausePlayerView init failed", e);
    } finally {
      this.loading = false;
    }
  }

  setCharacter(params) {
    if (!this.ready || !this.D) return;
    const p = params || EXAMPLE_BLONDE_MALE;
    const sig = JSON.stringify(p);
    if (sig === this.charSig && this.human) return;
    this.charSig = sig;
    if (this.human) {
      this.scene.remove(this.human.group);
      if (this.mixer) { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.human.group); }
      if (this.human.dispose) this.human.dispose();   // each outfit change used to leak a whole character
    }
    const h = new Human(this.D, p);
    h.group.rotation.y = this.yaw;
    this.scene.add(h.group);
    const mixer = new THREE.AnimationMixer(h.group);
    const clip = h.clips.find((c) => c.name === "idle") || h.clips[0];
    if (clip) mixer.clipAction(clip).play();
    this.human = h;
    this.mixer = mixer;
  }

  resize() {
    if (!this.ready || !this.renderer || !this.mount) return;
    const w = this.mount.clientWidth, h = this.mount.clientHeight;
    if (w < 20 || h < 20) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  show(params) {
    this.active = true;
    if (!this.ready) { this.init(params); return; }
    this.setCharacter(params);
    this.resize();
    this._startLoop();
  }

  hide() {
    this.active = false;
    this.dragging = false;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
  }

  _startLoop() {
    if (this.raf) return;
    this.lastT = performance.now();
    const tick = (now) => {
      if (!this.active) { this.raf = 0; return; }
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastT) / 1000));
      this.lastT = now;
      if (!this.dragging) this.yaw += dt * 0.28;
      if (this.human) this.human.group.rotation.y = this.yaw;
      if (this.mixer) this.mixer.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  }
}

let _singleton = null;
export function showPausePlayer(mount, params) {
  if (!mount) return;
  if (!_singleton || _singleton.mount !== mount) _singleton = new PausePlayerView(mount);
  _singleton.show(params);
}
export function hidePausePlayer() {
  if (_singleton) _singleton.hide();
}
