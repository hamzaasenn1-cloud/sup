// HUSH · FIELD — an abstract space that is built by sound.
// No building: a lattice of felt panels waits folded in a ceiling plane. Every voice sends out pulses
// that travel through the field. Where a pulse passes, panels unfold; where the level is high they
// become a ceiling, where the level fades below the threshold they drop into walls, so each voice
// draws its own room. A talker who walks leaves a corridor; voices that meet merge their rooms.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioEngine } from './audio.js?v=3';
import { XRSystem } from './xr.js?v=3';
import { HandCam } from './handcam.js?v=3';
import { Panel, panelBG } from './panels.js?v=3';
import { clamp, lerp, COL, SANS, MONO, roundRect } from './util.js?v=3';

const HALF = 18, SP = .9, N = Math.round(HALF * 2 / SP), CEIL = 3.5, EYE = 1.62, C_VIS = 7.5, TW = 52, MAXP = 90;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ================================================================ renderer + scene */
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const isHMD = /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);
renderer.setPixelRatio(Math.min(isHMD ? 1 : 2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
const scene = new THREE.Scene(); scene.background = new THREE.Color('#121826'); scene.fog = new THREE.Fog('#121826', 10, 40);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, .05, 200);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig); rig.position.set(0, 0, 7);
const listener = new THREE.AudioListener(); camera.add(listener);
const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .45;
scene.add(new THREE.HemisphereLight('#C9D6EA', '#2A2F3A', .9));
const key = new THREE.DirectionalLight('#FFE9CC', 1.6); key.position.set(6, 12, 4); scene.add(key);

// floor: dark plane, fine grid, the field boundary
const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 8, HALF * 2 + 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#161C29', roughness: .95 }));
scene.add(floor);
const grid = new THREE.GridHelper(HALF * 2, N, 0x2E384C, 0x222A3A); grid.position.y = .003; scene.add(grid);
const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector3(x * HALF, .01, z * HALF))), new THREE.LineBasicMaterial({ color: '#F2A541', transparent: true, opacity: .5 }));
scene.add(edge);

/* ================================================================ the panel lattice */
const cells = [];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) cells.push({ i, j, x: -HALF + (i + .5) * SP, z: -HALF + (j + .5) * SP, E: 35, M: 35, o: 0, w: 0, oD: 0, wD: 0, yaw: 0, h: hash(i, j), _o: -1, _w: -1, _c: -1 });
const at = (i, j) => (i < 0 || j < 0 || i >= N || j >= N) ? null : cells[j * N + i];
const feltMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 });
const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, .03, 1), feltMat, cells.length);
const blades = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, .035).translate(0, -.5, 0), feltMat, cells.length);
for (const m of [tiles, blades]) { m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); scene.add(m); }
// hub points (one per panel): dim when folded, amber when the panel is a ceiling
const hubPos = new Float32Array(cells.length * 3), hubCol = new Float32Array(cells.length * 3);
cells.forEach((c, k) => { hubPos[k * 3] = c.x; hubPos[k * 3 + 1] = CEIL + .22; hubPos[k * 3 + 2] = c.z; });
const hubGeo = new THREE.BufferGeometry(); hubGeo.setAttribute('position', new THREE.BufferAttribute(hubPos, 3)); hubGeo.setAttribute('color', new THREE.BufferAttribute(hubCol, 3).setUsage(THREE.DynamicDrawUsage));
const hubs = new THREE.Points(hubGeo, new THREE.PointsMaterial({ size: .07, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })); scene.add(hubs);

const PAL = [new THREE.Color('#4A5266'), new THREE.Color('#A9B79F'), new THREE.Color('#D9C3A2'), new THREE.Color('#C0714F')];
function feltColor(t, out) { // t: 0 folded → 1 loud
  if (t < .33) return out.copy(PAL[0]).lerp(PAL[1], t / .33);
  if (t < .66) return out.copy(PAL[1]).lerp(PAL[2], (t - .33) / .33);
  return out.copy(PAL[2]).lerp(PAL[3], (t - .66) / .34);
}

/* ================================================================ voices: you, walkers, placed talkers */
const S = { started: false, input: 'mouse', walkers: true, pulses: true, tool: null, voiceHold: false, vEnv: 0, trail: 2.5, fade: 0 };
const audio = new AudioEngine(listener);
const pulses = [];
function emit(src) { if (pulses.length >= MAXP) pulses.shift(); pulses.push({ x: src.x, z: src.z, y: src.y, Lw: src.Lw, t0: clock.elapsedTime, r: 0, lastR: 0, user: !!src.user, col: src.col }); }

const WALKERS = [
  { a: 11, b: 7, wa: .11, wb: .17, ph: 0, Lw: 74, col: new THREE.Color('#F3EEE4') },
  { a: 8, b: 12, wa: .09, wb: .07, ph: 2.1, Lw: 70, col: new THREE.Color('#F3EEE4') },
  { a: 13, b: 10, wa: .06, wb: .13, ph: 4.2, Lw: 80, col: new THREE.Color('#FFC2AE') }
].map(w => ({ ...w, x: 0, z: 0, y: 1.6, talk: false, tt: Math.random() * 2, et: 0, v: null }));
const talkers = []; // placed by the visitor
const figGeoB = new THREE.CapsuleGeometry(.17, .55, 3, 10), figGeoH = new THREE.SphereGeometry(.11, 14, 10);
const figMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .8 });
const figB = new THREE.InstancedMesh(figGeoB, figMat, 20), figH = new THREE.InstancedMesh(figGeoH, figMat, 20);
for (const m of [figB, figH]) { m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); scene.add(m); }

// pulse visuals: a ring on the floor and the same ring in the panel plane (what the panels "feel")
const ringGeo = new THREE.RingGeometry(.993, 1, 96).rotateX(-Math.PI / 2);
const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
const ringsF = new THREE.InstancedMesh(ringGeo, ringMat, MAXP), ringsC = new THREE.InstancedMesh(ringGeo, ringMat, MAXP);
for (const m of [ringsF, ringsC]) { m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); m.renderOrder = 5; scene.add(m); }

function talkFSM(s, dt, pTalk = .75) {
  s.tt -= dt; if (s.tt <= 0) { s.talk = Math.random() < pTalk; s.tt = s.talk ? 1.4 + Math.random() * 3 : .5 + Math.random() * 1.6; }
}
function voiceDb() { return S.voiceHold ? 64 : audio.mic ? audio.micDb : 0; }

/* ================================================================ field update (20 Hz) */
const headV = new THREE.Vector3(); let tickAcc = 0;
function fieldTick(dt, now) {
  // sources
  const srcs = [];
  for (const w of WALKERS) if (S.walkers && w.talk) srcs.push(w);
  for (const t of talkers) if (t.talk) srcs.push(t);
  const db = voiceDb(); S.vEnv = db > S.vEnv ? db : Math.max(db, S.vEnv - 4 * dt);
  const me = { x: headV.x, z: headV.z, y: headV.y, Lw: clamp(S.vEnv + 14, 50, 92), user: true, col: new THREE.Color('#FFB54A') };
  if (S.vEnv > 47) srcs.push(me);
  for (const s of srcs) { s.et = (s.et || 0) - dt; if (s.et <= 0) { s.et = .2; emit(s); } }
  // pulses travel; the wavefront deposits its level on the panels it passes
  for (let k = pulses.length - 1; k >= 0; k--) {
    const p = pulses[k], R = (now - p.t0) * C_VIS, dy = CEIL - p.y;
    const i0 = clamp(Math.floor((p.x - R + HALF) / SP), 0, N - 1), i1 = clamp(Math.floor((p.x + R + HALF) / SP), 0, N - 1);
    const j0 = clamp(Math.floor((p.z - R + HALF) / SP), 0, N - 1), j1 = clamp(Math.floor((p.z + R + HALF) / SP), 0, N - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = cells[j * N + i], d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d >= p.lastR && d < R) { const L = p.Lw - 11 - 20 * Math.log10(Math.max(.5, Math.hypot(d, dy))); if (L > c.E) c.E = L; }
    }
    p.lastR = R; p.r = R;
    if (p.Lw - 11 - 20 * Math.log10(Math.max(.5, R)) < TW - 10 || R > HALF * 2.2) pulses.splice(k, 1);
  }
  // REMEMBER: fast attack, release with the trail time; DECIDE: ceiling inside, walls on the boundary
  for (const c of cells) {
    c.E = Math.max(35, c.E - 6 * dt);
    c.M += (c.E - c.M) * Math.min(1, dt / (c.E > c.M ? .3 : S.trail));
  }
  for (const c of cells) {
    c.o = smooth(TW - 2, TW + 9, c.M);
    const l = at(c.i - 1, c.j), r = at(c.i + 1, c.j), u = at(c.i, c.j - 1), d = at(c.i, c.j + 1);
    const ml = l ? l.M : 35, mr = r ? r.M : 35, mu = u ? u.M : 35, md = d ? d.M : 35, mx = Math.max(ml, mr, mu, md);
    const band = clamp(1 - Math.abs(c.M - (TW - 1.5)) / 4.5, 0, 1), inside = clamp((mx - c.M) / 2.5, 0, 1);
    c.w = band * inside * (c.M > TW - 8 ? 1 : 0);
    if (c.w > .05) { const gx = mr - ml, gz = md - mu; if (Math.abs(gx) + Math.abs(gz) > .01) c.yaw = Math.atan2(gx, gz); }
  }
}

/* ================================================================ draw */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _e = new THREE.Euler(), YA = new THREE.Vector3(0, 1, 0);
function drawField(dt, time) {
  let td = false, bd = false;
  for (let k = 0; k < cells.length; k++) {
    const c = cells[k];
    c.oD += clamp(c.o - c.oD, -1.4 * dt, 1.4 * dt); c.wD += clamp(c.w - c.wD, -1.1 * dt, 1.1 * dt);
    const lev = clamp((c.M - TW) / 14, 0, 1);
    if (Math.abs(c.oD - c._o) > .004 || Math.abs(lev - c._c) > .02) {
      // folded: a small edge-on blade high up · open: a felt tile, bigger and lower where it is louder
      const o = c.oD, size = SP * (.22 + o * (.58 + .2 * lev) * (.85 + .3 * c.h)), y = CEIL + .2 - o * (.35 + .55 * lev);
      _q.setFromEuler(_e.set((1 - o) * 1.35, (c.i + c.j) % 2 ? .0 : .0, 0));
      _m.compose(_p.set(c.x, y, c.z), _q, _s.set(size, 1, size)); tiles.setMatrixAt(k, _m);
      tiles.setColorAt(k, feltColor(o < .05 ? 0 : .2 + .8 * Math.max(lev, o * .4), _c));
      hubCol[k * 3] = lerp(.25, 1, o); hubCol[k * 3 + 1] = lerp(.3, .71, o); hubCol[k * 3 + 2] = lerp(.4, .25, o);
      c._o = c.oD; c._c = lev; td = true;
    }
    if (Math.abs(c.wD - c._w) > .004) {
      const h = c.wD * (CEIL - .35) * (.55 + .45 * c.h);
      _q.setFromAxisAngle(YA, c.yaw); _m.compose(_p.set(c.x, CEIL + .1, c.z), _q, _s.set(h > .01 ? SP * .94 : 1e-4, Math.max(1e-4, h), 1)); blades.setMatrixAt(k, _m);
      blades.setColorAt(k, feltColor(.35 + .45 * c.wD, _c)); c._w = c.wD; bd = true;
    }
  }
  if (td) { tiles.instanceMatrix.needsUpdate = true; tiles.instanceColor.needsUpdate = true; hubGeo.attributes.color.needsUpdate = true; }
  if (bd) { blades.instanceMatrix.needsUpdate = true; blades.instanceColor.needsUpdate = true; }
  // rings
  let n = 0;
  if (S.pulses) for (const p of pulses) {
    const L = p.Lw - 11 - 20 * Math.log10(Math.max(.5, p.r)), b = clamp((L - TW + 8) / 20, 0, 1) * (p.user ? 1 : .35) * clamp(2.5 / Math.max(.4, p.r), .25, 1);
    _m.compose(_p.set(p.x, .02, p.z), _q.identity(), _s.setScalar(Math.max(.05, p.r))); ringsF.setMatrixAt(n, _m);
    _m.compose(_p.set(p.x, CEIL + .05, p.z), _q.identity(), _s.setScalar(Math.max(.05, Math.sqrt(Math.max(0, p.r * p.r - (CEIL - p.y) ** 2))))); ringsC.setMatrixAt(n, _m);
    _c.copy(p.col || PAL[1]).multiplyScalar(b * .9); ringsF.setColorAt(n, _c); _c.multiplyScalar(p.user ? .8 : 0); ringsC.setColorAt(n, _c); n++;
  }
  ringsF.count = ringsC.count = n;
  if (n) { ringsF.instanceMatrix.needsUpdate = ringsC.instanceMatrix.needsUpdate = true; ringsF.instanceColor.needsUpdate = ringsC.instanceColor.needsUpdate = true; }
  // figures
  let f = 0; const put = (s, col) => {
    _m.compose(_p.set(s.x, 1.0, s.z), _q.identity(), _s.set(1, 1.1, 1)); figB.setMatrixAt(f, _m);
    _m.compose(_p.set(s.x, 1.62 + (s.talk ? .02 * Math.sin(time * 9) : 0), s.z), _q.identity(), _s.set(1, 1, 1)); figH.setMatrixAt(f, _m);
    figB.setColorAt(f, col); figH.setColorAt(f, s.talk ? _c.set('#FFD39E') : col); f++;
  };
  if (S.walkers) for (const w of WALKERS) put(w, w.col);
  for (const t of talkers) put(t, t.loud ? _c.set('#FF8A6A').clone() : new THREE.Color('#7FD3F7'));
  figB.count = figH.count = f; figB.instanceMatrix.needsUpdate = figH.instanceMatrix.needsUpdate = true;
  if (f) { figB.instanceColor.needsUpdate = figH.instanceColor.needsUpdate = true; }
}
function stats() {
  let ce = 0, wa = 0; for (const c of cells) { if (c.oD > .5) ce++; if (c.wD > .3) wa++; }
  return { area: ce * SP * SP, wall: wa * SP, open: ce, n: cells.length };
}

/* ================================================================ audio for walkers + talkers */
function soundUpdate() {
  const now = audio.ctx.currentTime; if (audio.ctx.state !== 'running') return;
  const list = [...(S.walkers ? WALKERS : []), ...talkers];
  for (const s of [...WALKERS, ...talkers]) {
    const live = list.includes(s);
    if (live && !s.v) { s.v = audio._voice(new THREE.Vector3(s.x, 1.6, s.z)); s.v.f0 = 95 + Math.random() * 140; }
    if (!s.v) continue;
    if (!live) { audio._kill(s.v); s.v = null; continue; }
    s.v.pan.positionX.value = s.x; s.v.pan.positionZ.value = s.z;
    s.v.lvl.gain.setTargetAtTime(s.talk ? clamp(Math.sqrt(10 ** (s.Lw / 10) / 1e7) * .34, 0, 1.4) : 0, now, .15);
    audio._syllables(s.v, s.talk ? 1 : 0, now);
  }
}

/* ================================================================ UI panels: console in the field + wrist menu */
const app = {
  async toggleMic() {
    if (audio.mic) { audio.disableMic(); toast('Microphone off.'); }
    else try { await audio.enableMic(); toast('Microphone on — calibrating, stay quiet for one second…'); await audio.calibrate(1100); toast('Ready. Speak or walk while talking: the panels build a room around your voice.'); }
    catch (e) { toast('Microphone not available (' + (e.name || 'error') + '). Use “Hold: voice”.'); }
    sync();
  },
  async calibrate() { if (!audio.mic) return toast('Turn the microphone on first.'); toast('Calibrating… quiet please.'); await audio.calibrate(); toast('Calibrated.'); },
  walkers() { S.walkers = !S.walkers; toast(S.walkers ? 'Three walkers talk while they wander: watch their rooms follow them and merge.' : 'Walkers off — the field is yours.'); sync(); },
  tool(t) { S.tool = S.tool === t ? null : t; toast(S.tool ? 'Click / pinch the floor to place a talker · click one to remove it.' : 'Tool off: clicking the floor teleports.'); sync(); },
  clear() { talkers.length = 0; for (const c of cells) { c.E = 35; } toast('Placed talkers removed.'); sync(); },
  trail() { S.trail = S.trail > 3 ? 1.2 : S.trail > 2 ? 6 : 2.5; toast(`Memory ${S.trail}s: ${S.trail > 3 ? 'long corridors stay behind a walking voice' : S.trail < 2 ? 'the room follows the voice tightly' : 'balanced'}.`); sync(); },
  pulses() { S.pulses = !S.pulses; sync(); },
  voiceDown() { S.voiceHold = true; sync(); }, voiceUp() { S.voiceHold = false; sync(); },
  campus() { location.href = 'index.html'; }
};
function sync() {
  const on = (a, v) => { const el = $(`[data-act="${a}"]`); if (el) el.classList.toggle('on', !!v); };
  on('mic', audio.mic); on('walkers', S.walkers); on('talker', S.tool === 'talker'); on('loud', S.tool === 'loud'); on('pulses', S.pulses); on('voice', S.voiceHold);
  const tr = $('[data-act="trail"] small'); if (tr) tr.textContent = `R · ${S.trail}s`;
  const im = $('#b-mic0'); if (im) { im.classList.toggle('on', !!audio.mic); im.textContent = audio.mic ? '🎙 Microphone on' : '🎙 Enable microphone (recommended)'; }
  menu.dirty = true; con.dirty = true;
}
function btnSet() {
  return [
    { label: () => audio.mic ? 'Mic\nON' : 'Mic\noff', on: () => !!audio.mic, click: () => app.toggleMic() },
    { label: 'Calibrate\n(be quiet)', click: () => app.calibrate() },
    { label: () => S.voiceHold ? 'Voice…' : 'Hold:\nvoice', on: () => S.voiceHold, down: () => app.voiceDown(), up: () => app.voiceUp() },
    { label: () => S.walkers ? 'Walkers\nON' : 'Walkers\noff', on: () => S.walkers, click: () => app.walkers() },
    { label: '✚ Add\ntalker', on: () => S.tool === 'talker', click: () => app.tool('talker') },
    { label: '✚ Add\nloud', on: () => S.tool === 'loud', warn: true, click: () => app.tool('loud') },
    { label: 'Clear\ntalkers', click: () => app.clear() },
    { label: () => `Memory\n${S.trail}s`, click: () => app.trail() },
    { label: 'Back to\ncampus', click: () => app.campus() }
  ];
}
function grid3(list, x0, y0, bw, bh, g) { list.forEach((b, i) => Object.assign(b, { x: x0 + (i % 3) * (bw + g), y: y0 + Math.floor(i / 3) * (bh + g), w: bw, h: bh, fs: 30 })); return list; }
function drawHead(c, W, H, big) {
  panelBG(c, W, H, 24);
  c.fillStyle = COL.amb; c.font = `800 ${big ? 46 : 40}px ${SANS}`; c.fillText('HUSH · FIELD', 26, big ? 70 : 62);
  const st = stats(), db = voiceDb();
  c.fillStyle = '#C8CFDB'; c.font = `600 ${big ? 24 : 24}px ${MONO}`;
  c.fillText(`ceiling ${st.area.toFixed(0)} m² · wall ${st.wall.toFixed(0)} m · you ${db ? db.toFixed(0) + ' dB' : '—'}`, 28, big ? 110 : 98);
}
const menu = new Panel({ w: .22, h: .22 * 480 / 1024, px: 1024, py: 480, name: 'wrist', buttons: grid3(btnSet(), 22, 120, 312, 104, 14), draw: (c) => drawHead(c, 1024, 480) });
const con = new Panel({
  w: 1.5, h: 1.5 * 700 / 1024, px: 1024, py: 700, name: 'console', buttons: grid3(btnSet(), 30, 330, 312, 104, 14), draw: (c) => {
    drawHead(c, 1024, 700, true);
    c.fillStyle = '#F3EEE4'; c.font = `400 25px ${SANS}`;
    ['No building here. Every voice sends pulses through the field.', 'Where a pulse passes, panels unfold: loud → ceiling,', 'the edge of the voice → walls. Speak, or walk while talking.', 'Two voices that meet merge their rooms.'].forEach((t, i) => c.fillText(t, 28, 160 + i * 36));
  }
});
con.mesh.position.set(-1.6, 1.45, 4.6); con.mesh.rotation.y = .5; scene.add(con.mesh);
const stand = new THREE.Mesh(new THREE.BoxGeometry(.05, 1, .05), new THREE.MeshStandardMaterial({ color: '#2A2F38' })); stand.position.set(-1.6, .5, 4.6); scene.add(stand);

/* ================================================================ pointers (mouse, webcam pinch, VR rays) */
const shown = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
function pick(rc) {
  rc.far = 80; const hits = rc.intersectObjects([menu.mesh, con.mesh, floor], false);
  for (const h of hits) {
    if (!shown(h.object)) continue;
    if (h.object.userData.panel) return { kind: 'panel', panel: h.object.userData.panel, btn: h.object.userData.panel.hit(h.uv), point: h.point, dist: h.distance };
    return { kind: 'floor', point: h.point, dist: h.distance };
  }
  return null;
}
const panelsAll = [menu, con];
class Pointer {
  constructor() { this.hit = null; this.btn = null; this.panel = null; this.downHit = null; this.ret = new THREE.Mesh(new THREE.RingGeometry(.22, .3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: COL.amb, toneMapped: false, transparent: true, depthWrite: false })); this.ret.visible = false; scene.add(this.ret); }
  update(rc) {
    this.hit = pick(rc); const h = this.hit, pn = h && h.kind === 'panel' ? h.panel : null;
    if (this.panel && this.panel !== pn) this.panel.setHover(null); if (pn) pn.setHover(h.btn); this.panel = pn;
    this.ret.visible = !!(h && h.kind === 'floor' && Math.abs(h.point.x) < HALF && Math.abs(h.point.z) < HALF);
    if (this.ret.visible) { this.ret.position.copy(h.point).y = .02; this.ret.material.color.set(S.tool ? (S.tool === 'loud' ? COL.coral : '#7FD3F7') : COL.amb); }
  }
  clear() { this.hit = null; this.ret.visible = false; if (this.panel) { this.panel.setHover(null); this.panel = null; } }
  down() { audio.resume(); const h = this.hit; this.downHit = h; if (h && h.kind === 'panel' && h.btn) { this.btn = h.btn; h.panel.pressed = h.btn; h.panel.dirty = true; if (h.btn.down) h.btn.down(); audio.blip(); } }
  up() {
    const h = this.hit, d = this.downHit; this.downHit = null;
    if (this.btn) { const b = this.btn; this.btn = null; if (b.up) b.up(); if (h && h.btn === b && b.click) b.click(); panelsAll.forEach(p => { p.pressed = null; p.dirty = true; }); return; }
    if (h && d && h.kind === 'floor' && d.kind === 'floor') floorClick(h.point);
  }
  cancel() { if (this.btn) { const b = this.btn; this.btn = null; if (b.up) b.up(); panelsAll.forEach(p => { p.pressed = null; p.dirty = true; }); } this.downHit = null; }
}
function floorClick(pt) {
  if (Math.abs(pt.x) > HALF - .3 || Math.abs(pt.z) > HALF - .3) return;
  if (S.tool) {
    const near = talkers.findIndex(t => Math.hypot(t.x - pt.x, t.z - pt.z) < .8);
    if (near >= 0) { const t = talkers.splice(near, 1)[0]; if (t.v) { audio._kill(t.v); t.v = null; } audio.blip(.6); return; }
    if (talkers.length >= 12) return toast('12 placed talkers is the limit.');
    talkers.push({ x: pt.x, z: pt.z, y: 1.6, Lw: S.tool === 'loud' ? 82 : 72, loud: S.tool === 'loud', talk: true, tt: 1 + Math.random() * 2, et: 0, v: null, col: new THREE.Color(S.tool === 'loud' ? '#FF8A6A' : '#7FD3F7') }); audio.blip(1.25);
  } else teleport(pt);
}
function teleport(pt) {
  S.fade = .8; setTimeout(() => {
    if (renderer.xr.isPresenting) { rig.updateMatrixWorld(true); const cw = camera.getWorldPosition(new THREE.Vector3()); rig.position.x += pt.x - cw.x; rig.position.z += pt.z - cw.z; }
    else rig.position.set(pt.x, 0, pt.z);
    S.fade = 0;
  }, 100);
}
const mouseP = new Pointer(), handP = new Pointer(), xrP = [new Pointer(), new Pointer()];

/* ================================================================ desktop input */
const desk = { yaw: 0, pitch: .12 }, keys = new Set(), ndc = new THREE.Vector2(); let drag = null, mouseIn = false;
const raycaster = new THREE.Raycaster();
addEventListener('keydown', e => {
  if (!S.started) return; const k = e.key.toLowerCase(); keys.add(k); if (e.repeat) return;
  ({ v: () => app.voiceDown(), n: () => app.walkers(), t: () => app.tool('talker'), y: () => app.tool('loud'), c: () => app.clear(), r: () => app.trail(), p: () => app.pulses(), h: () => $('#help').classList.toggle('on'), escape: () => $('#help').classList.remove('on'), f: () => { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (x) { } } })[k]?.();
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'v') app.voiceUp(); });
addEventListener('blur', () => { keys.clear(); if (S.voiceHold) app.voiceUp(); });
canvas.addEventListener('pointerleave', () => { mouseIn = false; mouseP.clear(); });
canvas.addEventListener('pointermove', e => {
  mouseIn = true; ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (drag) { const dx = e.clientX - drag.lx, dy = e.clientY - drag.ly; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) { drag.moved = true; mouseP.cancel(); } if (drag.moved) look(dx, dy); drag.lx = e.clientX; drag.ly = e.clientY; }
});
canvas.addEventListener('pointerdown', e => { if (!S.started) return; canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera); mouseP.update(raycaster); mouseP.down(); });
canvas.addEventListener('pointerup', () => { if (drag && !drag.moved) mouseP.up(); drag = null; });
function look(dx, dy) { desk.yaw += dx * .0042; desk.pitch = clamp(desk.pitch + dy * .0038, -1.2, 1.3); }
function desktopUpdate(dt) {
  const sp = (keys.has('shift') ? 4.5 : 2.2) * dt, f = new THREE.Vector3(-Math.sin(desk.yaw), 0, -Math.cos(desk.yaw)), r = new THREE.Vector3(-f.z, 0, f.x), mv = new THREE.Vector3();
  if (keys.has('w') || keys.has('arrowup')) mv.add(f); if (keys.has('s') || keys.has('arrowdown')) mv.sub(f); if (keys.has('d')) mv.add(r); if (keys.has('a')) mv.sub(r);
  if (keys.has('arrowleft') || keys.has('q')) desk.yaw += 1.6 * dt; if (keys.has('arrowright') || keys.has('e')) desk.yaw -= 1.6 * dt;
  if (hc && hc.present && hc.gesture === 'palm') { mv.add(f); desk.yaw -= (hc.palmX - .5) * 2.4 * dt; }
  if (mv.lengthSq()) { rig.position.addScaledVector(mv.normalize(), sp); bound(rig.position); }
  rig.rotation.set(0, desk.yaw, 0); camera.position.set(0, EYE, 0); camera.rotation.set(desk.pitch, 0, 0);
}
const bound = p => { p.x = clamp(p.x, -HALF - 3, HALF + 3); p.z = clamp(p.z, -HALF - 3, HALF + 3); };

/* ================================================================ webcam hands */
let hc = null, hdrag = null;
async function startHands() {
  $('#camwrap').classList.add('on'); hc = hc || new HandCam({ video: $('#vid'), preview: $('#prev'), onStatus: t => $('#gest').textContent = t });
  try { await hc.start(); S.input = 'hands'; toast('Hands on: pinch = click · pinch & move = look · open palm = walk.'); } catch (e) { toast('Webcam could not start (' + (e.name || 'error') + ').'); }
  sync();
}
function handsUpdate(now, dt) {
  if (!hc || !hc.running) return; hc.tick(now); const cur = $('#cursor');
  if (!hc.present) { cur.classList.remove('on'); handP.clear(); if (hdrag) { handP.cancel(); hdrag = null; } return; }
  cur.classList.add('on'); cur.style.transform = `translate(${hc.x}px,${hc.y}px)`; cur.dataset.g = hc.gesture;
  $('#gest').textContent = { pinch: 'PINCH · click / drag to look', palm: 'OPEN PALM · walking', fist: 'FIST', point: 'POINT · aim', none: '' }[hc.gesture] || '';
  raycaster.setFromCamera(new THREE.Vector2(hc.x / innerWidth * 2 - 1, -(hc.y / innerHeight) * 2 + 1), camera); handP.update(raycaster);
  while (hc.events.length) { const ev = hc.events.shift(); if (ev === 'down') { hdrag = { x: hc.x, y: hc.y, lx: hc.x, ly: hc.y, moved: false }; handP.down(); } else if (ev === 'up') { if (hdrag && !hdrag.moved) handP.up(); else handP.cancel(); hdrag = null; } }
  if (hdrag && hc.pinch) { if (!hdrag.moved && Math.hypot(hc.x - hdrag.x, hc.y - hdrag.y) > 45) { hdrag.moved = true; handP.cancel(); } if (hdrag.moved) look((hc.x - hdrag.lx) * 1.6, (hc.y - hdrag.ly) * 1.6); hdrag.lx = hc.x; hdrag.ly = hc.y; }
}

/* ================================================================ VR */
const xr = new XRSystem({
  renderer, scene, rig, camera, pointers: xrP, menu, raycaster: new THREE.Raycaster(), collide: (n) => bound(n),
  onAction(name, down) { if (name === 'voice') down ? app.voiceDown() : app.voiceUp(); else if (down && name === 'map') app.walkers(); else if (down && name === 'xray') app.pulses(); }
});
renderer.xr.addEventListener('sessionstart', () => { document.body.classList.add('in-vr'); mouseP.clear(); handP.clear(); });
renderer.xr.addEventListener('sessionend', () => { document.body.classList.remove('in-vr'); xrP.forEach(p => p.clear()); rig.rotation.set(0, 0, 0); desk.yaw = 0; });
let xrOK = false;
(async () => {
  if (navigator.xr) { try { xrOK = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { } }
  $$('.vr-only').forEach(el => el.hidden = !xrOK);
  $('#vr-status').textContent = xrOK ? 'VR headset detected — enable the microphone, then Enter VR.' : 'No VR headset detected — desktop mode.';
})();
async function enterVR() {
  if (!xrOK) return; if (!S.started) start('vr');
  try { const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] }); await renderer.xr.setSession(s); }
  catch (e) { toast('Could not start VR: ' + (e.message || e.name)); }
}

/* ================================================================ fade, toast, HUD */
const fadeMesh = new THREE.Mesh(new THREE.SphereGeometry(.25, 16, 12), new THREE.MeshBasicMaterial({ color: '#0B0F17', side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
fadeMesh.renderOrder = 9999; camera.add(fadeMesh);
let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 5000); }
function hud() {
  const st = stats(), db = voiceDb();
  $('#micdb').textContent = db ? db.toFixed(0) + ' dB' : '—'; $('#micbar').style.width = clamp((db - 35) / 55, 0, 1) * 100 + '%';
  $('#micbar').style.background = S.vEnv > 47 ? COL.amb : '#5D6472';
  $('#live').innerHTML = `<div class="lh"><b>Space built by sound</b><i>live</i></div><div class="lg">
    <div>Ceiling<b>${st.area.toFixed(0)}<small> m²</small></b></div><div>Walls<b>${st.wall.toFixed(0)}<small> m</small></b></div><div>Voices<b>${(S.walkers ? WALKERS.filter(w => w.talk).length : 0) + talkers.filter(t => t.talk).length + (S.vEnv > 47 ? 1 : 0)}</b></div></div>
    <p>${S.vEnv > 47 ? '<em style="color:#F2A541">You are speaking: the amber rings are your voice.</em> ' : ''}Panels open where a pulse passes; the boundary of each voice drops into walls. Memory ${S.trail}s.</p>`;
}
$$('[data-act]').forEach(el => {
  const a = el.dataset.act;
  if (a === 'voice') { el.addEventListener('pointerdown', () => app.voiceDown()); el.addEventListener('pointerup', () => app.voiceUp()); el.addEventListener('pointerleave', () => S.voiceHold && app.voiceUp()); return; }
  el.addEventListener('click', () => { audio.resume(); ({ mic: () => app.toggleMic(), cal: () => app.calibrate(), walkers: () => app.walkers(), talker: () => app.tool('talker'), loud: () => app.tool('loud'), clear: () => app.clear(), trail: () => app.trail(), pulses: () => app.pulses(), hands: () => hc && hc.running ? (hc.stop(), $('#camwrap').classList.remove('on'), $('#cursor').classList.remove('on')) : startHands(), help: () => $('#help').classList.toggle('on'), vr: enterVR, campus: () => app.campus() })[a]?.(); sync(); });
});
$('#help').addEventListener('click', e => { if (e.target.id === 'help' || e.target.dataset.close !== undefined) $('#help').classList.remove('on'); });

function start(input) {
  if (S.started) return; S.started = true; S.input = input; audio.resume();
  $('#intro').classList.add('off'); document.body.classList.add('started'); sync();
  if (input !== 'vr') toast('Walk with WASD · drag to look · hold V (or switch on the mic) and speak: the panels build a room around you.');
  if (input === 'hands') startHands();
}
$('#b-start-mouse').onclick = () => start('mouse'); $('#b-start-hands').onclick = () => start('hands'); $('#b-vr').onclick = () => enterVR();
$('#b-mic0').onclick = async () => { audio.resume(); await app.toggleMic(); };
addEventListener('resize', () => { if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

/* ================================================================ loop */
const clock = new THREE.Clock(); let hudT = 0, conT = 0;
window.FIELD = { S, cells, WALKERS, talkers, pulses, app, rig, camera, xr, xrP };
renderer.setAnimationLoop(() => {
  const dt = Math.min(.05, clock.getDelta()), time = clock.elapsedTime, vr = renderer.xr.isPresenting;
  if (vr) xr.update(dt, 'walk');
  else { desktopUpdate(dt); if (S.started && mouseIn && !drag) { raycaster.setFromCamera(ndc, camera); mouseP.update(raycaster); } handsUpdate(performance.now(), dt); }
  camera.getWorldPosition(headV);
  // walkers wander on smooth Lissajous paths and talk in phrases
  for (const w of WALKERS) { w.x = w.a * Math.sin(time * w.wa + w.ph); w.z = w.b * Math.sin(time * w.wb + w.ph * 1.7); talkFSM(w, dt, .8); }
  for (const t of talkers) talkFSM(t, dt, .85);
  tickAcc += dt; if (tickAcc >= .05) { fieldTick(tickAcc, time); tickAcc = 0; }
  drawField(dt, time);
  audio.update(dt, { mode: 'field', inside: false, listenOff: false }); soundUpdate();
  conT -= dt; if (con.dirty || conT <= 0) { conT = .4; con.redraw(); }
  if (!vr) { hudT -= dt; if (hudT <= 0) { hudT = .25; hud(); } }
  fadeMesh.material.opacity += (S.fade - fadeMesh.material.opacity) * Math.min(1, dt * 12); fadeMesh.visible = fadeMesh.material.opacity > .01;
  renderer.render(scene, camera);
});
