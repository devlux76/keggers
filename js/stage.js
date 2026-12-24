// The photo studio: camera, lights, backdrop and picture taking.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

export const LIGHTS = {
  studio: { label: 'Studio', key: [0xfff1e2, 2.5, 1.6, 2.6, 2.4], fill: [0xb9c6ff, 0.5], rim: [0xc9d2ff, 2.4], env: 0.42, bg: ['#3b3d47', '#0c0c10'] },
  warm: { label: 'Warm', key: [0xffcf9a, 2.7, -1.8, 2.2, 2.2], fill: [0xff9d6a, 0.35], rim: [0xffb070, 2.6], env: 0.3, bg: ['#4a3628', '#0e0a08'] },
  noir: { label: 'Noir', key: [0xffffff, 3.6, 2.8, 2.4, 0.5], fill: [0x8090b0, 0.08], rim: [0xffffff, 2.2], env: 0.1, bg: ['#23252a', '#050506'] },
  party: { label: 'Party', key: [0xff7ad0, 2.6, 2.2, 2, 2], fill: [0x4a7bff, 1.9], rim: [0x8a5cf6, 5], env: 0.25, bg: ['#3a1d5c', '#08060f'] },
  xmas: { label: 'Christmas', key: [0xffe0b8, 2.3, 1.4, 2.5, 2.4], fill: [0x3fae62, 1.1], rim: [0xff3b30, 5], env: 0.3, bg: ['#1f4a33', '#0a0d0a'] },
  daylight: { label: 'Daylight', key: [0xffffff, 2.6, 1.2, 3.2, 2.4], fill: [0xcfe0ff, 0.9], rim: [0xffffff, 1.4], env: 0.7, bg: ['#8d99a8', '#3a4049'] },
}
export class Stage {
  constructor(el) {
    this.el = el
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }))
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.08; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap
    el.append(r.domElement)
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40)
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose()
    this.orbit = new OrbitControls(this.camera, r.domElement); Object.assign(this.orbit, { enableDamping: true, dampingFactor: 0.12, minDistance: 0.35, maxDistance: 9, maxPolarAngle: Math.PI * 0.56, zoomSpeed: 0.8 })
    this.orbit.addEventListener('change', () => this.touch())
    this.key = new THREE.SpotLight(0xffffff, 1, 0, 0.6, 0.7, 0); this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.012; this.key.shadow.radius = 5; this.key.shadow.camera.near = 1; this.key.shadow.camera.far = 9
    this.fill = new THREE.DirectionalLight(); this.fill.position.set(-3, 1.4, 2.4); this.rim = new THREE.DirectionalLight(); this.rim.position.set(-1.8, 2.6, -2.8); this.rim2 = new THREE.DirectionalLight(); this.rim2.position.set(2.4, 2, -2.6)
    this.key.target.position.set(0, 0.9, 0); this.scene.add(this.key, this.key.target, this.fill, this.rim, this.rim2)
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(7, 64), new THREE.ShadowMaterial({ opacity: 0.5 })); this.floor.rotation.x = -Math.PI / 2; this.floor.receiveShadow = true; this.scene.add(this.floor)
    this.bg = document.createElement('canvas'); this.bg.width = 256; this.bg.height = 512; this.scene.background = this.bgTex = new THREE.CanvasTexture(this.bg); this.bgTex.colorSpace = THREE.SRGBColorSpace
    this.light('studio'); this.dirty = 2; this.before = []
    new ResizeObserver(() => this.resize()).observe(el); this.resize()
    const loop = () => { requestAnimationFrame(loop); this.glide(); this.orbit.update(); if (this.dirty > 0) { this.dirty--; this.draw() } }; loop()
  }
  touch() { this.dirty = 2 }
  draw() { for (const f of this.before) f(); this.renderer.render(this.scene, this.camera) }
  resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); if (this.shot) this.look(this.shot, true); this.touch() }
  light(id) {
    const l = LIGHTS[id] || LIGHTS.studio; this.lightId = id
    this.key.color.set(l.key[0]); this.key.intensity = l.key[1]; this.key.position.set(l.key[2], l.key[3], l.key[4]).multiplyScalar(1.25)
    this.fill.color.set(l.fill[0]); this.fill.intensity = l.fill[1]; this.rim.color.set(l.rim[0]); this.rim.intensity = l.rim[1]; this.rim2.color.set(l.rim[0]); this.rim2.intensity = l.rim[1] * 0.5; this.scene.environmentIntensity = l.env
    this.paintBg(l.bg); this.touch()
  }
  paintBg([a, b]) { const x = this.bg.getContext('2d'), g = x.createRadialGradient(128, 215, 10, 128, 235, 330); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, 256, 512); const f = x.createLinearGradient(0, 380, 0, 512); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,.35)'); x.fillStyle = f; x.fillRect(0, 380, 256, 132); this.bgTex.needsUpdate = true }
  /** Frame a box: shot = {center:[x,y,z], h, w, yaw, pitch}. */
  look(shot, now) {
    this.shot = shot
    const fov = this.camera.fov * Math.PI / 180, d = Math.max(shot.h / 2 / Math.tan(fov / 2), shot.w / 2 / Math.tan(fov / 2) / this.camera.aspect) * 1.1 + (shot.d || 0.15)
    const t = new THREE.Vector3(...shot.center), y = shot.yaw || 0, p = shot.pitch ?? 0.06
    const e = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(d).add(t)
    if (now) { this.camera.position.copy(e); this.orbit.target.copy(t); this.move = null; this.orbit.update() } else this.move = { e, t, k: 0, e0: this.camera.position.clone(), t0: this.orbit.target.clone() }
    this.touch()
  }
  glide() { const m = this.move; if (!m) return; m.k = Math.min(1, m.k + 0.045); const s = 1 - (1 - m.k) ** 3; this.camera.position.lerpVectors(m.e0, m.e, s); this.orbit.target.lerpVectors(m.t0, m.t, s); if (m.k === 1) this.move = null; this.touch() }
  /** A picture at any size, straight from the GPU. */
  still(w, h) {
    const r = this.renderer, pr = r.getPixelRatio(), asp = this.camera.aspect
    r.setPixelRatio(1); r.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.draw()
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0)
    r.setPixelRatio(pr); this.camera.aspect = asp; this.resize(); this.draw(); return c
  }
}
