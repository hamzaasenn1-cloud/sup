// 3D views of a HushRoom: felt petals, hubs, amber cue halos, hub downlights (v3),
// simulated people and the "sound X-ray" heat map on the floor.
import * as THREE from 'three';
import { K4, LED_LUX, EXT, MAX_EXTRA } from './hush.js?v=3';
import { D2R, SC, LOG, heatRGB } from './util.js?v=3';

const FELT_COL = new THREE.Color('#8F8A80');
const TINT = {
  REST: [new THREE.Color('#8F8A80'), 0], ABSORB: [new THREE.Color('#4EBE96'), .14], HUSH: [new THREE.Color('#F2A541'), .3],
  LIGHT: [new THREE.Color('#5B8DEF'), .28], QUEUED: [new THREE.Color('#C878DC'), .22], FALLBACK: [new THREE.Color('#FF5046'), .55], SAFE: [new THREE.Color('#FFFFFF'), .35]
};
const HUB = {}; for (const k in SC) HUB[k] = new THREE.Color().setRGB(SC[k][0] / 255, SC[k][1] / 255, SC[k][2] / 255, THREE.SRGBColorSpace);
HUB.REST = new THREE.Color('#3A3F48');

let haloTex = null;
function getHaloTex() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); haloTex = new THREE.CanvasTexture(c); return haloTex;
}

export function petalGeometry(L, w, depth = .014) {
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(w, -.55 * L); sh.lineTo(0, -L); sh.lineTo(-w, -.55 * L); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const _W = new THREE.Color('#FFFFFF'), X_AX = new THREE.Vector3(1, 0, 0), Y_AX = new THREE.Vector3(0, 1, 0);
const QYAW = [0, 1, 2, 3].map(k => { const a = k * Math.PI / 2 + Math.PI / 4; return new THREE.Quaternion().setFromAxisAngle(Y_AX, Math.atan2(Math.cos(a), Math.sin(a))); });
const RAD = [0, 1, 2, 3].map(k => { const a = k * Math.PI / 2 + Math.PI / 4; return [Math.cos(a), Math.sin(a)]; });

export class CanopyView {
  constructor(room, mats) {
    this.room = room; this.mats = mats; this.group = new THREE.Group(); this.group.position.set(-room.W / 2, 0, -room.D / 2);
    this.haloMat = new THREE.MeshBasicMaterial({ map: getHaloTex(), color: '#F2A541', transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.coneMat = new THREE.MeshBasicMaterial({ color: '#FFE7B8', transparent: true, opacity: .035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.rebuild();
  }
  rebuild() {
    for (const o of [...this.group.children]) { this.group.remove(o); if (o.geometry) o.geometry.dispose(); }
    const r = this.room, s = r.P.size, n = r.mods.length, L = .62 * s * .92, w = L * .34 + .02, hz = r.hubZ;
    this.petals = new THREE.InstancedMesh(petalGeometry(L, w), this.mats.felt, n * 4);
    this.hubs = new THREE.InstancedMesh(new THREE.CylinderGeometry(.05 * s, .06 * s, .1, 12), this.mats.hub, n);
    this.halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.haloMat, n);
    this.cones = new THREE.InstancedMesh(new THREE.ConeGeometry(.5, 1, 16, 1, true).translate(0, -.5, 0), this.coneMat, n);
    const rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(.006, .006, 1, 5), this.mats.metal, n);
    for (const o of [this.petals, this.hubs, this.halos, this.cones, rods]) { o.frustumCulled = false; this.group.add(o); }
    this.halos.renderOrder = 3; this.cones.renderOrder = 4;
    r.mods.forEach((m, i) => {
      _m.compose(_p.set(m.x, (r.H + hz) / 2, m.y), _q.identity(), _s.set(1, r.H - hz, 1)); rods.setMatrixAt(i, _m);
      _m.compose(_p.set(m.x, hz, m.y), _q.identity(), _s.set(1, 1, 1)); this.hubs.setMatrixAt(i, _m);
      _m.makeScale(0, 0, 0); this.halos.setMatrixAt(i, _m); this.cones.setMatrixAt(i, _m);
      m.dirty = true; m._dp = -1; m._hs = 0; m._cs = 0; m._hst = ''; m._fl = 0;
    });
    // ceiling rails along x, one per row
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, .04, .05), this.mats.metal, r.ny);
    for (let j = 0; j < r.ny; j++) { _m.compose(_p.set(r.W / 2, r.H - .03, r.oy + (j + .5) * s), _q.identity(), _s.set(r.nx * s, 1, 1)); rails.setMatrixAt(j, _m); }
    this.group.add(rails);
    this.petals.setColorAt(0, FELT_COL); this.hubs.setColorAt(0, HUB.REST);
    this.version = r.version; this.update(0, true);
  }
  update(time, force) {
    const r = this.room; if (this.version !== r.version) { this.rebuild(); return; }
    const s = r.P.size, hz = r.hubZ, off = .035 * s; let pd = false, hd = false, hl = false, cd = false;
    if (!this.palA) { this.palA = new THREE.Color(r.palette[0]); this.palB = new THREE.Color(r.palette[1]); }
    for (let i = 0; i < r.mods.length; i++) {
      const m = r.mods[i], st = r.dstate(m);
      const lean = m.bias * Math.min(1, m.phi / 20);
      if (force || m.dirty || Math.abs(m.phi - m._dp) > .05 || st !== m._st || Math.abs(m.ex - m._de) > .004 || Math.abs(m.fo - m._df) > .004 || Math.abs(lean - m._dl) > .01) {
        // pattern: petals facing the voice open further (directional bloom), the outer leaf extends with the level
        const sc = (1 + EXT * m.ex) * m.fo, fw = m.fo, tint = TINT[st]; _c.copy(this.palA).lerp(this.palB, m.u).lerp(tint[0], tint[1] * .8);
        for (let k = 0; k < 4; k++) {
          const dot = RAD[k][0] * m.dx + RAD[k][1] * m.dy, pk = Math.min(80, Math.max(0, m.phi * (1 + .55 * lean * dot)));
          _qt.setFromAxisAngle(X_AX, -pk * D2R); _q.copy(QYAW[k]).multiply(_qt);
          _m.compose(_p.set(m.x + RAD[k][0] * off, hz, m.y + RAD[k][1] * off), _q, _s.set(fw * (.92 + .08 * (1 + EXT * m.ex)), sc, 1));
          this.petals.setMatrixAt(i * 4 + k, _m); this.petals.setColorAt(i * 4 + k, _c);
        }
        m._dp = m.phi; m._st = st; m._de = m.ex; m._df = m.fo; m._dl = lean; m.dirty = false; pd = true; hd = true;
      }
      // hub: state colour, flashes white when its felt catches a sound particle
      if (m.flash > .01 || m._fl > .01 || st !== m._hst) { _c.copy(HUB[st]).lerp(_W, Math.min(1, m.flash)); this.hubs.setColorAt(i, _c); m._fl = m.flash; m.flash *= .86; m._hst = st; hd = true; }
      const hs = m.cue && !r.powerCut ? 1.15 * s * (1 + .08 * Math.sin(time * 5 + i)) : 0;
      if (hs !== m._hs) { _m.compose(_p.set(m.x, hz - .07, m.y), _q.identity(), _s.set(hs || 1e-5, 1, hs || 1e-5)); this.halos.setMatrixAt(i, _m); m._hs = hs; hl = true; }
      const cov = r.P.hubLed && !r.powerCut ? (.95 * Math.sin(m.phi * D2R)) ** 2 : 0, cs = cov > .02 ? Math.sqrt(cov) * .55 * s : 0;
      if (Math.abs(cs - m._cs) > .004) { _m.compose(_p.set(m.x, hz - .06, m.y), _q.identity(), _s.set(cs || 1e-5, (hz - .8), cs || 1e-5)); this.cones.setMatrixAt(i, _m); m._cs = cs; cd = true; }
    }
    if (pd) { this.petals.instanceMatrix.needsUpdate = true; this.petals.instanceColor.needsUpdate = true; }
    if (hd) this.hubs.instanceColor.needsUpdate = true;
    if (hl) this.halos.instanceMatrix.needsUpdate = true;
    if (cd) this.cones.instanceMatrix.needsUpdate = true;
  }
}

const P_ADD = new THREE.Color('#7FD3F7'), P_IDLE = new THREE.Color('#F4F1EA'), P_TALK = new THREE.Color('#FFD39E'), P_LOUD = new THREE.Color('#FF8A6A'), P_HOT = new THREE.Color('#FF9B80');
// Draws the room's seated/standing people plus the people the visitor placed (blue bodies, coral if loud).
export class PeopleView {
  constructor(room, mats, owner) {
    this.room = room; this.group = new THREE.Group(); this.group.position.set(-room.W / 2, 0, -room.D / 2);
    const n = room.people.length + MAX_EXTRA; this.n = n;
    this.body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(.17, .5, 3, 10), mats.person, n);
    this.head = new THREE.InstancedMesh(new THREE.SphereGeometry(.11, 14, 10), mats.person, n);
    this.ring = new THREE.InstancedMesh(new THREE.RingGeometry(.3, .38, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7FD3F7', transparent: true, opacity: .85, depthWrite: false, toneMapped: false }), MAX_EXTRA);
    for (const o of [this.body, this.head, this.ring]) { o.frustumCulled = false; this.group.add(o); o.setColorAt(0, P_IDLE); }
    this.body.castShadow = this.head.castShadow = true; this.body.userData.people = owner; this.head.userData.people = owner;
    this.ring.renderOrder = 2;
  }
  update(time) {
    const r = this.room, occ = Math.round(r.V.occ); let i = 0;
    const put = (p) => {
      const st = p.stand, bob = p.talk ? .018 * Math.sin(time * 9 + p.ph * 3) : 0;
      _m.compose(_p.set(p.x, st ? 1.0 : .78, p.y), _q.identity(), _s.set(1, st ? 1.15 : .72, 1)); this.body.setMatrixAt(i, _m);
      _m.compose(_p.set(p.x, (st ? 1.62 : 1.24) + bob, p.y), _q.identity(), _s.set(1, 1, 1)); this.head.setMatrixAt(i, _m);
      const col = p.lvl > r.P.comfort ? P_HOT : p.loud && p.talk ? P_LOUD : p.talk ? P_TALK : P_IDLE;
      this.head.setColorAt(i, col); this.body.setColorAt(i, p.extra ? (p.loud ? P_LOUD : P_ADD) : p.talk ? P_TALK : P_IDLE); i++;
    };
    r.people.forEach((p, k) => { if (k < occ && !p.off) put(p); });
    let e = 0;
    for (const p of r.extra) { put(p); const pulse = p.talk ? 1 + .25 * ((time * 1.6 + p.ph) % 1) : 1; _m.compose(_p.set(p.x, .1, p.y), _q.identity(), _s.set(pulse, 1, pulse)); this.ring.setMatrixAt(e++, _m); }
    _m.makeScale(0, 0, 0);
    for (let k = i; k < this.n; k++) { this.body.setMatrixAt(k, _m); this.head.setMatrixAt(k, _m); }
    for (let k = e; k < MAX_EXTRA; k++) this.ring.setMatrixAt(k, _m);
    this.body.instanceMatrix.needsUpdate = this.head.instanceMatrix.needsUpdate = this.ring.instanceMatrix.needsUpdate = true;
    this.body.instanceColor.needsUpdate = this.head.instanceColor.needsUpdate = true;
  }
}

export class HeatView {
  constructor(room) {
    this.room = room; this.nx = Math.ceil(room.W / .5); this.ny = Math.ceil(room.D / .5);
    this.data = new Uint8Array(this.nx * this.ny * 4);
    this.tex = new THREE.DataTexture(this.data, this.nx, this.ny); this.tex.magFilter = THREE.LinearFilter; this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(room.W, room.D).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, opacity: .82, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.mesh.position.y = .09; this.mesh.renderOrder = 2; this.mesh.visible = false;
  }
  update() {
    const r = this.room, T = r.T, rev = r.rev, d = this.data;
    for (let j = 0; j < this.ny; j++) for (let i = 0; i < this.nx; i++) {
      const x = (i + .5) * .5, y = (j + .5) * .5; let e = rev;
      for (const t of T) { const dx = t.x - x, dy = t.y - y; e += t.q * K4 / (dx * dx + dy * dy + .3); }
      const c = heatRGB(LOG(e)), k = ((this.ny - 1 - j) * this.nx + i) * 4; // texture v=0 lies at +z after rotateX
      d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 235;
    }
    this.tex.flipY = false; this.tex.needsUpdate = true;
  }
}
