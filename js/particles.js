// Sound you can see. Every voice in the room emits "sound particles" (energy packets).
// Hard surfaces reflect them and they keep bouncing (that is reverberation). Open felt petals catch them.
// With the canopy switched off (Listen A/B) nothing is caught, and the room fills up with bouncing sound.
import * as THREE from 'three';
import { D2R } from './util.js?v=3';

const N = 1600, SPEED = 5.5;
const C_USER = new THREE.Color('#FFB54A'), C_TALK = new THREE.Color('#F3EEE4'), C_LOUD = new THREE.Color('#FF8A6A'), C_ADD = new THREE.Color('#7FD3F7');

let dotTex = null;
function tex() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); dotTex = new THREE.CanvasTexture(c); return dotTex;
}

export class SoundParticles {
  constructor() {
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3);
    this.p = Array.from({ length: N }, () => ({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, e: 0, age: 0, c: C_TALK }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: .09, map: tex(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true }));
    this.points.frustumCulled = false; this.points.renderOrder = 6; this.points.visible = false;
    this.b = null; this.next = 0; this.caught = 0; this.bounced = 0; this.acc = new Map();
  }
  attach(b) {
    if (b === this.b) return; this.b = b; this.p.forEach(q => q.alive = false); this.acc.clear();
    if (this.points.parent) this.points.parent.remove(this.points);
    if (b) { b.group.add(this.points); this.points.position.set(-b.W / 2, 0, -b.D / 2); }
  }
  spawn(x, y, z, c, n) {
    for (let k = 0; k < n; k++) {
      let q = null; for (let t = 0; t < N; t++) { const i = (this.next + t) % N; if (!this.p[i].alive) { q = this.p[i]; this.next = (i + 1) % N; break; } }
      if (!q) { q = this.p[this.next]; this.next = (this.next + 1) % N; }
      // a voice radiates mostly forward/up: bias the random direction upwards
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), up = .35 + .65 * Math.abs(u);
      Object.assign(q, { alive: true, x, y, z, vx: r * Math.cos(a) * SPEED, vy: r * Math.sin(a) * SPEED, vz: up * SPEED * (Math.random() < .85 ? 1 : -1), e: 1, age: 0, c });
    }
  }
  /** off = listen to the hard room: the felt catches nothing */
  update(dt, off, visible) {
    const b = this.b; this.points.visible = !!b && visible; if (!b || !visible) return;
    const r = b.room, W = r.W, D = r.D, H = r.H, catchZ = r.hubZ - .25;
    // emission proportional to each source's sound power
    for (const t of r.T) {
      const key = t.p || 'user', lw = 10 * Math.log10(t.q), rate = Math.max(1.5, (lw - 58) * 1.4) * (t.user ? 2.2 : 1);
      const a = (this.acc.get(key) || 0) + rate * dt, n = Math.floor(a); this.acc.set(key, a - n);
      if (n) this.spawn(t.x, t.y, t.z + .1, t.user ? C_USER : t.p && t.p.extra ? C_ADD : t.p && t.p.loud ? C_LOUD : C_TALK, Math.min(n, 8));
    }
    const pos = this.pos, col = this.col;
    for (let i = 0; i < N; i++) {
      const q = this.p[i];
      if (q.alive) {
        q.age += dt; const pz = q.z;
        q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        if (q.x < .05) { q.x = .05; q.vx = Math.abs(q.vx); q.e *= .9; } else if (q.x > W - .05) { q.x = W - .05; q.vx = -Math.abs(q.vx); q.e *= .9; }
        if (q.y < .05) { q.y = .05; q.vy = Math.abs(q.vy); q.e *= .9; } else if (q.y > D - .05) { q.y = D - .05; q.vy = -Math.abs(q.vy); q.e *= .9; }
        if (q.z < .08) { q.z = .08; q.vz = Math.abs(q.vz); q.e *= .82; }
        // crossing the canopy layer upwards: the felt may catch it
        if (pz < catchZ && q.z >= catchZ && !off && r.mods.length) {
          const m = r.modAt(q.x, q.y), sp = Math.sin(m.phi * D2R), pc = Math.min(.95, .12 + .9 * sp * m.fo * (1 + .35 * m.ex));
          if (Math.random() < pc) { q.alive = false; this.caught++; m.flash = 1; }
        }
        if (q.alive && q.z > H - .05) { q.z = H - .05; q.vz = -Math.abs(q.vz); q.e *= .9; this.bounced++; }
        if (q.e < .12 || q.age > 9) q.alive = false;
      }
      const k = i * 3;
      if (q.alive) { pos[k] = q.x; pos[k + 1] = q.z; pos[k + 2] = q.y; const f = q.e * Math.min(1, q.age * 6); col[k] = q.c.r * f; col[k + 1] = q.c.g * f; col[k + 2] = q.c.b * f; }
      else { pos[k] = 0; pos[k + 1] = -50; pos[k + 2] = 0; col[k] = col[k + 1] = col[k + 2] = 0; }
    }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;
  }
}
