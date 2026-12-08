// HUSH · Campus walkthrough — entry point.
// One scene, two scales: the campus as a 1:70 maquette on a plinth, and the same campus at 1:1
// for a first-person walk. Desktop: mouse/keyboard or webcam hand tracking. Quest 3: WebXR + hands.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildWorld, SITE } from './world.js?v=3';
import { AudioEngine } from './audio.js?v=3';
import { XRSystem } from './xr.js?v=3';
import { HandCam } from './handcam.js?v=3';
import { buildingPanel, plazaBoard, studioTitle, plinthPlaque, wristMenu } from './ui.js?v=3';
import { clamp, COL, SC, rgb, SANS, MONO, roundRect } from './util.js?v=3';
import { SoundParticles } from './particles.js?v=3';

const SCALE = 70, EYE = 1.62, MODEL_POS = new THREE.Vector3(0, .8005, -1.3), MODEL_TARGET = new THREE.Vector3(0, .86, -1.3), ZERO = new THREE.Vector3();
const PLAZA_SPAWN = new THREE.Vector3(0, 0, 12);
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];

/* ================================================================ renderer, scene, lights */
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const isHMD = /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);
renderer.setPixelRatio(Math.min(isHMD ? 1 : 2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
renderer.shadowMap.enabled = !isHMD; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, .02, 1200);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
const listener = new THREE.AudioListener(); camera.add(listener);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .55;
const hemi = new THREE.HemisphereLight('#E6EEF8', '#BBAE95', 1.05); scene.add(hemi);
const sun = new THREE.DirectionalLight('#FFF3E0', 2.1); scene.add(sun, sun.target);
sun.castShadow = renderer.shadowMap.enabled; sun.shadow.mapSize.set(2048, 2048);
const FOG = new THREE.Fog('#DCE6EF', 70, 300), STUDIO_BG = new THREE.Color('#0E131D');

const W = buildWorld(scene);
const audio = new AudioEngine(listener);

/* ================================================================ app state + actions */
const S = { mode: 'model', started: false, input: 'mouse', xray: false, listenOff: false, narration: true, voiceHold: false, roofs: true,
  current: null, near: null, tool: null, vEnv: 0, particles: true, lastWalk: PLAZA_SPAWN.clone(), fast: false, tour: -1, fade: 0, fadeTarget: 0, spoken: {} };
const desk = { yaw: 0, pitch: 0, oy: .45, op: .72, dist: 1.9 };

const app = {
  S, audio, boardPos: new THREE.Vector3(-3.4, 0, 6),
  toggleListen() { S.listenOff = !S.listenOff; toast(S.listenOff ? 'Listening to the SAME room with NO canopy (hard room). Toggle again to hear HUSH.' : 'Listening to the room WITH the HUSH canopy.'); dirtyPanels(); },
  toggleXray() { S.xray = !S.xray; toast(S.xray ? 'Sound X-ray: the floor shows the sound level (blue quiet → red loud).' : 'Sound X-ray off.'); dirtyPanels(); },
  voiceDown() { S.voiceHold = true; dirtyPanels(); }, voiceUp() { S.voiceHold = false; dirtyPanels(); },
  say(t) { toast(t); speak(t); },
  goBuilding, goModel, goPlaza,
  nextBuilding() { S.tour = (S.tour + 1) % W.buildings.length; goBuilding(W.buildings[S.tour]); },
  toggleNarration() { S.narration = !S.narration; if (!S.narration && window.speechSynthesis) speechSynthesis.cancel(); toast(S.narration ? 'Guide voice on.' : 'Guide voice off.'); dirtyPanels(); },
  async toggleMic() {
    if (audio.mic) { audio.disableMic(); toast('Microphone off.'); }
    else {
      try {
        await audio.enableMic(); dirtyPanels(); syncButtons();
        toast('Microphone on. Calibrating — stay quiet for one second…'); await audio.calibrate(1100);
        toast('Ready: the room tone now reads ≈ 40 dB. Speak normally inside a building — the module above you opens.');
      } catch (e) { toast('Microphone not available (' + (e.name || 'error') + '). Use “Hold: my voice” instead.'); }
    }
    dirtyPanels(); syncButtons();
  },
  async calibrate() { if (!audio.mic) { toast('Turn the microphone on first.'); return; } toast('Calibrating… stay quiet for a second.'); await audio.calibrate(); toast('Calibrated: this room tone now reads ≈ 40 dB.'); },
  toggleRoofs() { S.roofs = !S.roofs; applyRoofs(); dirtyPanels(); },
  toggleParticles() { S.particles = !S.particles; toast(S.particles ? 'Sound particles: every voice emits energy; hard surfaces bounce it, open felt catches it.' : 'Sound particles off.'); dirtyPanels(); },
  voiceDb() { return S.voiceHold ? 64 : audio.mic ? audio.micDb : 0; },
  // ---- people tool: place talkers anywhere inside a building, click one to remove it
  setTool(t) {
    S.tool = S.tool === t ? null : t;
    toast(S.tool ? `Placing ${S.tool === 'loud' ? 'LOUD talkers (80 dB)' : 'talkers (72 dB)'}: click / pinch the floor inside a building. Click a person to remove them. Tip: “Empty room” first.` : 'People tool off: clicking the floor teleports again.');
    dirtyPanels();
  },
  placePerson(pt) {
    const b = W.buildings.find(x => x.contains(pt, -.2)); if (!b) return false;
    const l = b.toLocal(pt), ok = b.room.addPerson(l.x + b.W / 2, l.z + b.D / 2, S.tool === 'loud' ? 80 : 72, S.tool === 'loud');
    if (!ok) toast('Limit reached: 40 added people per building.'); else audio.blip(1.25);
    dirtyPanels(); return true;
  },
  removePersonAt(b, pt) { const l = b.toLocal(pt); if (b.room.removeNear(l.x + b.W / 2, l.z + b.D / 2, .7)) audio.blip(.6); dirtyPanels(); },
  emptyRoom(b) { b = b || S.current || S.near; if (!b) return toast('Walk into a building first.'); b.room.empty(); toast(`${b.def.name} is empty. Turn on “Add person” and place talkers where you want to test.`); if (!S.tool) S.tool = 'talker'; dirtyPanels(); },
  refillRoom(b) { b = b || S.current || S.near; if (!b) return; b.room.refill(); toast(`${b.def.name}: back to its scenario (${Math.round(b.room.V.occ)} people).`); dirtyPanels(); },
  setFast(on) { S.fast = on; for (const b of W.buildings) { b.room.P.tau = on ? 4 : 8; b.room.P.attack = on ? .6 : 1.2; } toast(on ? 'Demo response: the canopy reacts within ~1 s (attack 0.6 s, memory 4 s).' : 'Design response: proto-twin values (attack 1.2 s, memory 8 s).'); dirtyPanels(); },
  where() { return S.mode === 'model' ? 'MODEL 1:70' : S.current ? S.current.def.name.toUpperCase() : 'CAMPUS 1:1'; }
};

/* ================================================================ panels */
const allPanels = [];
const stand = (parent, x, y, z, h) => { const m = new THREE.Mesh(new THREE.BoxGeometry(.06, h, .06), W.M.frame); m.position.set(x, h / 2, z); parent.add(m); };
for (const b of W.buildings) {
  const p = buildingPanel(app, b); p.mesh.position.copy(b.panelLocal.pos); p.mesh.rotation.y = b.panelLocal.rotY; b.group.add(p.mesh); b.panel = p; allPanels.push(p);
  stand(b.group, b.panelLocal.pos.x, 0, b.panelLocal.pos.z, b.panelLocal.pos.y - .55);
}
const board = plazaBoard(app, W.buildings); board.mesh.position.set(app.boardPos.x, 1.6, app.boardPos.z); board.mesh.rotation.y = .55; W.world.add(board.mesh); allPanels.push(board);
stand(W.world, app.boardPos.x - .5, 0, app.boardPos.z + .3, 1.05); stand(W.world, app.boardPos.x + .5, 0, app.boardPos.z - .3, 1.05);
const title = studioTitle(); title.mesh.position.set(0, 1.62, -3.05); W.studio.add(title.mesh); title.redraw();
const plaque = plinthPlaque(app, W.buildings); plaque.mesh.position.set(0, .7, -.48); plaque.mesh.rotation.x = -.6; W.studio.add(plaque.mesh); allPanels.push(plaque);
const wrist = wristMenu(app); allPanels.push(wrist);
function dirtyPanels() { allPanels.forEach(p => p.dirty = true); syncButtons(); }

/* ================================================================ picking + pointers */
const raycaster = new THREE.Raycaster();
const shown = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
const walkPanels = () => [board.mesh, ...W.buildings.map(b => b.panel.mesh)];
function pick(rc) {
  rc.far = S.mode === 'model' ? 12 : 220;
  const list = S.mode === 'model' ? [wrist.mesh, plaque.mesh, ...W.hitboxes, ...W.floors] : [wrist.mesh, ...walkPanels(), ...W.floors, ...W.blockers];
  if (S.mode === 'walk' && S.tool) for (const b of W.buildings) list.push(b.people.body, b.people.head);
  const hits = rc.intersectObjects(list, false);
  for (const h of hits) {
    const o = h.object; if (!shown(o)) continue;
    if (o.userData.panel) return { kind: 'panel', panel: o.userData.panel, btn: o.userData.panel.hit(h.uv), point: h.point, dist: h.distance };
    if (o.userData.building) return { kind: 'building', b: o.userData.building, point: h.point, dist: h.distance };
    if (o.userData.people) return { kind: 'person', b: o.userData.people, point: h.point, dist: h.distance };
    if (o.userData.floor) return { kind: 'floor', point: h.point, dist: h.distance };
    return { kind: 'block', point: h.point, dist: h.distance };
  }
  return null;
}
const reticleGeo = new THREE.RingGeometry(.22, .3, 40).rotateX(-Math.PI / 2);
class Pointer {
  constructor(name) {
    this.name = name; this.hit = null; this.downHit = null; this.btn = null; this.panel = null;
    this.reticle = new THREE.Mesh(reticleGeo, new THREE.MeshBasicMaterial({ color: COL.amb, transparent: true, opacity: .9, depthWrite: false, toneMapped: false }));
    this.reticle.visible = false; this.reticle.renderOrder = 8; scene.add(this.reticle);
  }
  update(rc) {
    this.hit = pick(rc); const h = this.hit;
    const pnl = h && h.kind === 'panel' ? h.panel : null;
    if (this.panel && this.panel !== pnl) this.panel.setHover(null);
    if (pnl) pnl.setHover(h.btn); this.panel = pnl;
    const fl = h && (h.kind === 'floor' || h.kind === 'person');
    this.reticle.visible = !!fl;
    if (fl) {
      this.reticle.position.copy(h.point); this.reticle.position.y = h.kind === 'person' ? .1 : h.point.y + .012; this.reticle.scale.setScalar(S.mode === 'model' ? .04 : 1);
      const inB = S.tool && S.mode === 'walk' && W.buildings.some(b => b.contains(h.point, -.2));
      this.reticle.material.color.set(h.kind === 'person' ? COL.sig : inB ? (S.tool === 'loud' ? COL.coral : '#7FD3F7') : COL.amb);
    }
  }
  clear() { this.hit = null; this.reticle.visible = false; if (this.panel) { this.panel.setHover(null); this.panel = null; } }
  down() {
    audio.resume(); const h = this.hit; this.downHit = h;
    if (h && h.kind === 'panel' && h.btn) { this.btn = h.btn; h.panel.pressed = h.btn; h.panel.dirty = true; if (h.btn.down) h.btn.down(); audio.blip(); }
  }
  up() {
    const h = this.hit, d = this.downHit; this.downHit = null;
    if (this.btn) { const b = this.btn; this.btn = null; if (b.up) b.up(); if (h && h.btn === b && b.click) b.click(); allPanels.forEach(p => { if (p.pressed === b) { p.pressed = null; } }); dirtyPanels(); return; }
    if (!d || !h) return;
    if (h.kind === 'building' && d.kind === 'building' && h.b === d.b) goBuilding(h.b);
    else if (h.kind === 'person' && S.tool) app.removePersonAt(h.b, h.point);
    else if (h.kind === 'floor' && d.kind === 'floor') {
      if (S.mode === 'model') walkToModelPoint(h.point);
      else if (S.tool && app.placePerson(h.point)) { /* placed */ }
      else teleport(h.point);
    }
  }
  cancel() { if (this.btn) { const b = this.btn; this.btn = null; if (b.up) b.up(); allPanels.forEach(p => { if (p.pressed === b) p.pressed = null; }); dirtyPanels(); } this.downHit = null; }
}
const mouseP = new Pointer('mouse'), handP = new Pointer('hand'), xrP = [new Pointer('xr0'), new Pointer('xr1')];

/* ================================================================ modes, travel, fades */
const fadeMesh = new THREE.Mesh(new THREE.SphereGeometry(.25, 16, 12), new THREE.MeshBasicMaterial({ color: '#0B0F17', side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
fadeMesh.renderOrder = 10000; fadeMesh.visible = false; camera.add(fadeMesh);
let fadeRes = null;
const fade = t => new Promise(r => { S.fadeTarget = t; if (fadeRes) fadeRes(); fadeRes = r; });
let busy = false;
async function travel(fn, quick) {
  if (busy) return; busy = true; audio.whoosh(); await fade(1); fn(); await fade(0); busy = false;
}
function applyRoofs() { const vis = S.mode === 'walk' && S.roofs; W.roofs.forEach(r => r.visible = vis); }
function applyMode(mode) {
  if (S.mode === 'walk' && mode === 'model') S.lastWalk.copy(camera.getWorldPosition(new THREE.Vector3())).setY(0);
  S.mode = mode; const model = mode === 'model';
  W.world.scale.setScalar(model ? 1 / SCALE : 1); W.world.position.copy(model ? MODEL_POS : ZERO); W.world.updateMatrixWorld(true);
  W.studio.visible = model; W.sky.visible = !model; scene.fog = model ? null : FOG; scene.background = model ? STUDIO_BG : null;
  W.labels.forEach(l => l.visible = model); W.you.visible = model; W.you.position.copy(S.lastWalk);
  applyRoofs();
  camera.near = model ? .01 : .05; camera.updateProjectionMatrix();
  if (model) { sun.position.set(MODEL_POS.x + 1.2, MODEL_POS.y + 2.4, MODEL_POS.z + .9); sun.target.position.copy(MODEL_POS); setShadow(1.4, .0006, -.00002); hemi.intensity = .9; }
  else { sun.position.set(40, 70, 30); sun.target.position.set(0, 0, 0); setShadow(72, .03, -.0004); hemi.intensity = 1.05; }
  if (model) { audio.setActive(null); S.current = S.near = null; }
  document.body.dataset.mode = mode; updateHUD(true); dirtyPanels();
}
function setShadow(e, nb, bias) { const c = sun.shadow.camera; c.left = c.bottom = -e; c.right = c.top = e; c.near = e < 5 ? .05 : .5; c.far = e < 5 ? 8 : 260; sun.shadow.normalBias = nb; sun.shadow.bias = bias; c.updateProjectionMatrix(); }
function placeRig(p, yaw) {
  if (renderer.xr.isPresenting) {
    if (yaw !== undefined) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); rig.rotation.y = yaw - Math.atan2(-f.x, -f.z); }
    rig.position.set(p.x, 0, p.z); rig.updateMatrixWorld(true); const cw = camera.getWorldPosition(new THREE.Vector3());
    rig.position.x += p.x - cw.x; rig.position.z += p.z - cw.z;
  } else { rig.position.set(p.x, 0, p.z); if (yaw !== undefined) { desk.yaw = yaw; desk.pitch = 0; } }
}
function goBuilding(b) { S.tour = W.buildings.indexOf(b); travel(() => { applyMode('walk'); placeRig(b.spawnWorld, b.spawnYaw); }); }
function goPlaza() { travel(() => { applyMode('walk'); placeRig(PLAZA_SPAWN, 0); }); }
function goModel() { travel(() => { applyMode('model'); rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); desk.oy = .45; desk.op = .72; desk.dist = 1.9; }); }
function walkToModelPoint(pt) {
  const l = W.world.worldToLocal(pt.clone()); const p = new THREE.Vector3(clamp(l.x, -SITE.W / 2 + 2, SITE.W / 2 - 2), 0, clamp(l.z, -SITE.D / 2 + 2, SITE.D / 2 - 2));
  travel(() => { applyMode('walk'); placeRig(p, Math.atan2(p.x, p.z)); });
}
function teleport(pt) {
  if (Math.abs(pt.x) > SITE.W / 2 - .5 || Math.abs(pt.z) > SITE.D / 2 - .5) return;
  S.fadeTarget = .85; audio.blip(.75);
  setTimeout(() => { placeRig(pt); S.fadeTarget = 0; }, 110);
}
function collide2D(p, r = .3) {
  for (let it = 0; it < 2; it++) for (const s of W.segments) {
    const [ax, az, bx, bz] = s, dx = bx - ax, dz = bz - az, t = clamp(((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const cx = ax + dx * t, cz = az + dz * t, ex = p.x - cx, ez = p.z - cz, d = Math.hypot(ex, ez);
    if (d < r && d > 1e-6) { p.x = cx + ex / d * r; p.z = cz + ez / d * r; }
  }
  p.x = clamp(p.x, -SITE.W / 2 + 1, SITE.W / 2 - 1); p.z = clamp(p.z, -SITE.D / 2 + 1, SITE.D / 2 - 1);
}
function collideRig(next, head) { const ox = head.x - rig.position.x, oz = head.z - rig.position.z; const t = new THREE.Vector3(next.x + ox, 0, next.z + oz); collide2D(t); next.x = t.x - ox; next.z = t.z - oz; }

/* ================================================================ narration + toast */
let voiceEN = null;
function pickVoice() { if (!window.speechSynthesis) return; const v = speechSynthesis.getVoices(); voiceEN = v.find(x => /en-GB/i.test(x.lang) && /female|Serena|Kate|Google UK English Female/i.test(x.name)) || v.find(x => /^en/i.test(x.lang)) || null; }
if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(t) {
  if (!S.narration || !window.speechSynthesis) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); if (voiceEN) u.voice = voiceEN; u.lang = 'en-GB'; u.rate = 1.02; u.volume = .9; speechSynthesis.speak(u); } catch (e) { }
}
let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 5200); }

/* ================================================================ desktop input */
const keys = new Set(); const ndc = new THREE.Vector2(); let mouseIn = false, drag = null;
addEventListener('keydown', e => {
  if (!S.started || e.target.tagName === 'INPUT') return; const k = e.key.toLowerCase(); keys.add(k);
  if (e.repeat) return;
  if (k === 'm') S.mode === 'model' ? goPlaza() : goModel();
  else if (k === 'x') app.toggleXray(); else if (k === 'l') app.toggleListen(); else if (k === 'g') app.toggleNarration();
  else if (k === 'v') app.voiceDown(); else if (k === 'h' || k === '?') $('#help').classList.toggle('on');
  else if (k === 'escape') $('#help').classList.remove('on'); else if (k === 'r') app.toggleRoofs();
  else if (k === 'p' || k === '0') goPlaza(); else if (k === 'n') app.nextBuilding();
  else if (k === 't') app.setTool('talker'); else if (k === 'y') app.setTool('loud'); else if (k === 'c') app.emptyRoom(); else if (k === 'b') app.refillRoom(); else if (k === 'j') app.setFast(!S.fast); else if (k === 'k') app.toggleParticles();
  else if ('1234'.includes(k)) goBuilding(W.buildings[+k - 1]);
  else if (k === 'f') { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (x) { } }
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'v') app.voiceUp(); });
addEventListener('blur', () => { keys.clear(); if (S.voiceHold) app.voiceUp(); });
canvas.addEventListener('pointerenter', () => mouseIn = true); canvas.addEventListener('pointerleave', () => { mouseIn = false; mouseP.clear(); });
canvas.addEventListener('pointermove', e => {
  mouseIn = true; ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) > 6) { drag.moved = true; mouseP.cancel(); } if (drag.moved) { look(e.clientX - drag.lx, e.clientY - drag.ly); drag.lx = e.clientX; drag.ly = e.clientY; } }
});
canvas.addEventListener('pointerdown', e => { if (!S.started) return; canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false }; ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera); mouseP.update(raycaster); mouseP.down(); });
canvas.addEventListener('pointerup', () => { if (drag && !drag.moved) mouseP.up(); drag = null; });
canvas.addEventListener('wheel', e => { if (S.mode === 'model') desk.dist = clamp(desk.dist * (1 + e.deltaY * .001), .45, 5); else { const f = new THREE.Vector3(-Math.sin(desk.yaw), 0, -Math.cos(desk.yaw)); const n = rig.position.clone().addScaledVector(f, -e.deltaY * .004); collide2D(n); rig.position.copy(n); } }, { passive: true });
function look(dx, dy) {
  if (S.mode === 'model') { desk.oy -= dx * .006; desk.op = clamp(desk.op + dy * .005, .08, 1.45); }
  else { desk.yaw += dx * .0042; desk.pitch = clamp(desk.pitch + dy * .0038, -1.2, 1.2); }
}
function desktopUpdate(dt) {
  if (S.mode === 'walk') {
    const sp = (keys.has('shift') ? 4.5 : 2.2) * dt, f = new THREE.Vector3(-Math.sin(desk.yaw), 0, -Math.cos(desk.yaw)), r = new THREE.Vector3(-f.z, 0, f.x), mv = new THREE.Vector3();
    if (keys.has('w') || keys.has('arrowup')) mv.add(f); if (keys.has('s') || keys.has('arrowdown')) mv.sub(f);
    if (keys.has('d')) mv.add(r); if (keys.has('a')) mv.sub(r);
    if (keys.has('arrowleft') || keys.has('q')) desk.yaw += 1.6 * dt; if (keys.has('arrowright') || keys.has('e')) desk.yaw -= 1.6 * dt;
    if (hc && hc.present && hc.gesture === 'palm') { mv.add(f); desk.yaw -= (hc.palmX - .5) * 2.4 * dt; }
    if (mv.lengthSq()) { const n = rig.position.clone().addScaledVector(mv.normalize(), sp); collide2D(n); rig.position.copy(n); }
    rig.rotation.set(0, desk.yaw, 0); camera.position.set(0, EYE, 0); camera.rotation.set(desk.pitch, 0, 0);
  } else {
    if (keys.has('arrowleft') || keys.has('a')) desk.oy -= 1.2 * dt; if (keys.has('arrowright') || keys.has('d')) desk.oy += 1.2 * dt;
    if (keys.has('arrowup') || keys.has('w')) desk.dist = Math.max(.45, desk.dist - 1.2 * dt); if (keys.has('arrowdown') || keys.has('s')) desk.dist = Math.min(5, desk.dist + 1.2 * dt);
    if (hc && hc.present && hc.gesture === 'palm') desk.oy -= (hc.palmX - .5) * 2 * dt;
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
    const t = MODEL_TARGET; camera.position.set(t.x + desk.dist * Math.cos(desk.op) * Math.sin(desk.oy), t.y + desk.dist * Math.sin(desk.op), t.z + desk.dist * Math.cos(desk.op) * Math.cos(desk.oy));
    camera.lookAt(t);
  }
}

/* ================================================================ webcam hands */
let hc = null; let hdrag = null, fistT = 0;
async function startHands() {
  if (hc && hc.running) return;
  $('#camwrap').classList.add('on'); hc = hc || new HandCam({ video: $('#vid'), preview: $('#prev'), onStatus: t => $('#gest').textContent = t });
  try { await hc.start(); S.input = 'hands'; toast('Hand tracking on. Pinch = click · pinch & move = look · open palm = walk · fist (hold) = model ↔ walk.'); syncButtons(); }
  catch (e) { $('#gest').textContent = 'Camera unavailable: ' + (e.name || e.message || 'error'); toast('Webcam hand tracking could not start (' + (e.name || 'error') + '). Allow the camera, or use mouse & keyboard.'); }
}
function stopHands() { if (hc) hc.stop(); $('#camwrap').classList.remove('on'); $('#cursor').classList.remove('on'); handP.clear(); syncButtons(); }
function handsUpdate(now, dt) {
  if (!hc || !hc.running) return;
  hc.tick(now);
  const cur = $('#cursor');
  if (!hc.present) { cur.classList.remove('on'); handP.clear(); if (hdrag) { handP.cancel(); hdrag = null; } fistT = 0; return; }
  cur.classList.add('on'); cur.style.transform = `translate(${hc.x}px,${hc.y}px)`;
  cur.dataset.g = hc.gesture; $('#gest').textContent = { pinch: 'PINCH · click / drag to look', palm: S.mode === 'walk' ? 'OPEN PALM · walking' : 'OPEN PALM · orbiting', fist: 'FIST · hold to switch scale', point: 'POINT · aim', none: '' }[hc.gesture] || '';
  const v = new THREE.Vector2(hc.x / innerWidth * 2 - 1, -(hc.y / innerHeight) * 2 + 1); raycaster.setFromCamera(v, camera); handP.update(raycaster);
  while (hc.events.length) {
    const ev = hc.events.shift();
    if (ev === 'down') { hdrag = { x: hc.x, y: hc.y, lx: hc.x, ly: hc.y, moved: false }; handP.down(); }
    else if (ev === 'up') { if (hdrag && !hdrag.moved) handP.up(); else handP.cancel(); hdrag = null; }
  }
  if (hdrag && hc.pinch) { if (!hdrag.moved && Math.hypot(hc.x - hdrag.x, hc.y - hdrag.y) > 45) { hdrag.moved = true; handP.cancel(); } if (hdrag.moved) { look((hc.x - hdrag.lx) * 1.6, (hc.y - hdrag.ly) * 1.6); } hdrag.lx = hc.x; hdrag.ly = hc.y; }
  if (hc.gesture === 'fist') { fistT += dt; if (fistT > 1.1) { fistT = -1.5; S.mode === 'model' ? goPlaza() : goModel(); } } else if (fistT > 0) fistT = 0; else fistT = Math.min(0, fistT + dt);
  cur.style.setProperty('--p', Math.max(0, fistT / 1.1));
}

/* ================================================================ VR */
const xr = new XRSystem({
  renderer, scene, rig, camera, pointers: xrP, menu: wrist, raycaster: new THREE.Raycaster(), collide: (n, head) => collideRig(n, head),
  onAction(name, down) { if (name === 'voice') down ? app.voiceDown() : app.voiceUp(); else if (down && name === 'map') S.mode === 'model' ? goPlaza() : goModel(); else if (down && name === 'xray') app.toggleXray(); }
});
renderer.xr.addEventListener('sessionstart', () => {
  S.input = 'vr'; document.body.classList.add('in-vr'); mouseP.clear(); handP.clear();
  if (S.mode === 'model') { rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); }
  setTimeout(() => speak(S.mode === 'model' ? 'Welcome to the HUSH campus, at one to seventy. Point at a building and pinch to step inside. Turn your left palm up for the menu.' : 'Turn your left palm up for the menu.'), 900);
});
renderer.xr.addEventListener('sessionend', () => { document.body.classList.remove('in-vr'); S.input = hc && hc.running ? 'hands' : 'mouse'; xrP.forEach(p => p.clear()); rig.rotation.set(0, 0, 0); if (S.mode === 'walk') desk.yaw = 0; });
let xrOK = false;
async function checkXR() {
  if (!navigator.xr) { $('#vr-status').textContent = window.isSecureContext ? 'WebXR not available in this browser — desktop mode.' : 'WebXR needs HTTPS (GitHub Pages) — desktop mode.'; return; }
  try { xrOK = await navigator.xr.isSessionSupported('immersive-vr'); } catch (e) { xrOK = false; }
  $$('.vr-only').forEach(el => el.hidden = !xrOK);
  $('#vr-status').textContent = xrOK ? 'VR headset detected — press Enter VR. Enable the microphone first so the canopy can hear you.' : 'No VR headset detected — desktop mode (webcam hands or mouse).';
  if (xrOK) document.body.classList.add('xr-ok');
}
async function enterVR() {
  if (!xrOK) return; if (!S.started) start('vr');
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
    await renderer.xr.setSession(session);
  } catch (e) { toast('Could not start VR: ' + (e.message || e.name)); }
}

/* ================================================================ HUD (desktop) */
function syncButtons() {
  const on = (a, v) => { const el = $(`[data-act="${a}"]`); if (el) el.classList.toggle('on', !!v); };
  on('parts', S.particles); on('people', S.tool === 'talker'); on('loud', S.tool === 'loud'); on('fast', S.fast);
  on('mic', audio.mic); on('xray', S.xray); on('listen', S.listenOff); on('guide', S.narration); on('hands', hc && hc.running); on('roofs', !S.roofs);
  const m = $('[data-act="map"]'); if (m) m.innerHTML = S.mode === 'model' ? '<b>Walk 1:1</b><small>M</small>' : '<b>Model 1:70</b><small>M</small>';
  const im = $('#b-mic0'); if (im) { im.classList.toggle('on', !!audio.mic); im.textContent = audio.mic ? '🎙 Microphone on' : '🎙 Enable microphone (recommended)'; }
}
$$('[data-act]').forEach(el => {
  const a = el.dataset.act;
  if (a === 'voice') { el.addEventListener('pointerdown', () => app.voiceDown()); el.addEventListener('pointerup', () => app.voiceUp()); el.addEventListener('pointerleave', () => S.voiceHold && app.voiceUp()); return; }
  el.addEventListener('click', () => {
    audio.resume();
    ({
      map: () => S.mode === 'model' ? goPlaza() : goModel(), next: () => app.nextBuilding(), plaza: goPlaza, mic: () => app.toggleMic(), cal: () => app.calibrate(),
      xray: () => app.toggleXray(), listen: () => app.toggleListen(), guide: () => app.toggleNarration(), roofs: () => app.toggleRoofs(),
      hands: () => hc && hc.running ? stopHands() : startHands(), people: () => app.setTool('talker'), loud: () => app.setTool('loud'), empty: () => app.emptyRoom(), refill: () => app.refillRoom(), fast: () => app.setFast(!S.fast), parts: () => app.toggleParticles(), help: () => $('#help').classList.toggle('on'), vr: enterVR
    })[a]?.();
    syncButtons();
  });
});
$('#help').addEventListener('click', e => { if (e.target.id === 'help' || e.target.dataset.close !== undefined) $('#help').classList.remove('on'); });
let hudT = 0;
function updateHUD(force) {
  $('#mode').textContent = S.mode === 'model' ? 'MODEL · 1:70' : 'WALK · 1:1';
  $('#where').textContent = S.mode === 'model' ? 'Point at a building · click / pinch to step in' : S.current ? `${S.current.def.num} · ${S.current.def.name} — ${S.current.def.sub}` : 'Campus · outdoors';
  const db = app.voiceDb(); $('#micdb').textContent = db ? db.toFixed(0) + ' dB' : '—'; $('#micbar').style.width = clamp((db - 35) / 55, 0, 1) * 100 + '%';
  $('#micbar').style.background = db > 66 ? COL.amb : db > 57 ? COL.mint : '#5D6472';
  const L = $('#live');
  const b = S.mode === 'walk' ? (S.current || S.near) : null;
  if (b) {
    const r = b.room, s = r.s, g = r.gstate();
    L.innerHTML = `<div class="lh"><span style="background:${g.col}"></span><b>${g.k}</b><i>${b.def.num} ${b.def.name}</i></div>
      <div class="lg"><div>Room<b>${s.L.toFixed(1)}<small> dB</small></b></div><div>No canopy<b>${s.L0.toFixed(1)}<small> dB</small></b></div><div>Effect<b class="${s.L - s.L0 < -1 ? 'good' : ''}">${(s.L - s.L0).toFixed(1)}<small> dB</small></b></div>
      <div>RT₆₀<b>${s.rt.toFixed(2)}<small> s</small></b></div><div>Bloom<b>${s.phi.toFixed(0)}°<small> /${r.phiCap.toFixed(0)}</small></b></div><div>Comfort<b>${(s.c * 100).toFixed(0)}<small>% vs ${(s.c0 * 100).toFixed(0)}</small></b></div></div>
      <p>${S.listenOff ? '<em>Hearing the hard room (no canopy).</em> ' : ''}${g.d}</p>`;
  } else {
    L.innerHTML = `<div class="lh"><b>Campus · live</b><i>4 canopies running</i></div>` + W.buildings.map(b => { const g = b.room.gstate(); return `<div class="lr"><span style="background:${g.col}"></span>${b.def.num} ${b.def.name}<em>${g.k}</em><b>${b.room.s.L.toFixed(0)} dB</b></div>`; }).join('');
  }
}
const mini = $('#mini'), mctx = mini.getContext('2d');
function drawMini() {
  const w = mini.width, h = mini.height, X = x => (x / SITE.W + .5) * w, Z = z => (z / SITE.D + .5) * h; mctx.fillStyle = '#B8BEA6'; mctx.fillRect(0, 0, w, h);
  mctx.strokeStyle = '#EEEAE1'; mctx.lineWidth = 4; W.buildings.forEach(b => { mctx.beginPath(); mctx.moveTo(X(0), Z(0)); mctx.lineTo(X(b.doorWorld.x), Z(b.doorWorld.z)); mctx.stroke(); });
  mctx.fillStyle = '#F5F2EB'; mctx.beginPath(); mctx.arc(X(0), Z(0), 10 / SITE.W * w, 0, 7); mctx.fill();
  W.buildings.forEach(b => { const g = b.room.gstate(), bw = b.W / SITE.W * w, bh = b.D / SITE.D * h, x = X(b.def.pos[0]) - bw / 2, y = Z(b.def.pos[1]) - bh / 2; mctx.fillStyle = '#17202D'; mctx.fillRect(x, y, bw, bh); mctx.fillStyle = g.col; mctx.fillRect(x, y, bw, 4); mctx.fillStyle = '#F3EEE4'; mctx.font = '700 11px ui-monospace,Menlo,monospace'; mctx.fillText(b.def.num, x + 4, y + 16); });
  if (S.mode === 'walk') { const p = camera.getWorldPosition(new THREE.Vector3()), f = camera.getWorldDirection(new THREE.Vector3()), a = Math.atan2(f.x, -f.z); mctx.save(); mctx.translate(X(p.x), Z(p.z)); mctx.rotate(a); mctx.fillStyle = COL.sig; mctx.beginPath(); mctx.moveTo(0, -8); mctx.lineTo(5.5, 6); mctx.lineTo(-5.5, 6); mctx.closePath(); mctx.fill(); mctx.restore(); }
}
mini.addEventListener('click', e => { const r = mini.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width - .5) * SITE.W, z = ((e.clientY - r.top) / r.height - .5) * SITE.D; const p = new THREE.Vector3(x, 0, z); collide2D(p); if (S.mode === 'walk') teleport(p); else travel(() => { applyMode('walk'); placeRig(p, Math.atan2(p.x, p.z)); }); });

/* ================================================================ voice rings (what the sensors hear from you) */
const ringGeo = new THREE.TorusGeometry(1, .012, 6, 48).rotateX(Math.PI / 2), rings = [];
for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: COL.amb, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); m.visible = false; m.userData.t = 1; scene.add(m); rings.push(m); }
let ringT = 0;
function updateRings(dt, head, db) {
  const ceil = S.current ? S.current.H - .45 : head.y + 2.6;
  ringT -= dt; if (S.mode === 'walk' && db > 54 && ringT <= 0) { const r = rings.find(x => x.userData.t >= 1); if (r) { r.userData.t = 0; r.userData.o = head.clone(); r.userData.c = ceil; r.userData.k = clamp((db - 54) / 26, .2, 1); } ringT = .32; }
  for (const r of rings) { const u = r.userData; if (u.t >= 1) { r.visible = false; continue; } u.t = Math.min(1, u.t + dt / 1.3); r.visible = true; r.position.set(u.o.x, u.o.y + .15 + u.t * (u.c - u.o.y - .15), u.o.z); r.scale.setScalar(.25 + u.t * 1.2); r.material.opacity = (1 - u.t) * .75 * u.k; }
}

/* ================================================================ sound particles + voice beam */
const particles = new SoundParticles();
// a line from your head to the hub above you, with what that hub hears: makes "voice → bloom" explicit
const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineDashedMaterial({ color: COL.amb, dashSize: .08, gapSize: .06, transparent: true, opacity: .9, toneMapped: false, depthTest: false }));
beam.renderOrder = 12; beam.visible = false; scene.add(beam);
const tagCv = document.createElement('canvas'); tagCv.width = 512; tagCv.height = 150; const tagTex = new THREE.CanvasTexture(tagCv); tagTex.colorSpace = THREE.SRGBColorSpace;
const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, depthTest: false, transparent: true, toneMapped: false })); tag.scale.set(.62, .18, 1); tag.renderOrder = 13; tag.visible = false; scene.add(tag);
let tagT = 0;
function updateBeam(dt, db) {
  const b = S.current, show = S.mode === 'walk' && b && (audio.mic || S.voiceHold);
  beam.visible = tag.visible = !!show; if (!show) return;
  const l = b.toLocal(headV), m = b.room.modAt(l.x + b.W / 2, l.z + b.D / 2); if (!m) return;
  const hub = new THREE.Vector3(m.x - b.W / 2, b.room.hubZ, m.y - b.D / 2).applyMatrix4(b.group.matrixWorld);
  const from = headV.clone(); from.y += .18; const p = beam.geometry.attributes.position; p.setXYZ(0, from.x, from.y, from.z); p.setXYZ(1, hub.x, hub.y, hub.z); p.needsUpdate = true; beam.computeLineDistances();
  const st = b.room.dstate(m), col = rgb(SC[st]); beam.material.color.set(col);
  tag.position.copy(from).lerp(hub, .55); const fw = camera.getWorldDirection(new THREE.Vector3()); tag.position.addScaledVector(fw, .25);
  tagT -= dt; if (tagT > 0) return; tagT = .15;
  const c = tagCv.getContext('2d'); c.clearRect(0, 0, 512, 150); roundRect(c, 4, 4, 504, 142, 18); c.fillStyle = 'rgba(17,23,35,.9)'; c.fill(); c.lineWidth = 4; c.strokeStyle = col; c.stroke();
  c.fillStyle = '#8D97AA'; c.font = `600 22px ${MONO}`; c.fillText('YOUR VOICE  →  HUB ABOVE YOU', 22, 38);
  c.fillStyle = '#F3EEE4'; c.font = `800 46px ${SANS}`; c.fillText(`${db ? db.toFixed(0) : '—'} dB → ${m.read === m.read ? m.read.toFixed(0) : '—'} dB`, 22, 92);
  c.fillStyle = col; c.font = `700 26px ${MONO}`; c.fillText(`${st} · ${m.phi.toFixed(0)}°  (T1 ${b.room.P.T1} · T2 ${b.room.P.T2})`, 22, 130);
  tagTex.needsUpdate = true;
}

/* ================================================================ start */
function start(input) {
  if (S.started) return; S.started = true; S.input = input; audio.resume();
  $('#intro').classList.add('off'); document.body.classList.add('started');
  applyMode('model'); updateHUD(true); syncButtons();
  if (input !== 'vr') setTimeout(() => app.say('Welcome to the HUSH campus, at one to seventy. Click a building to step inside, or press M to walk from the plaza.'), 500);
  if (input === 'hands') startHands();
}
$('#b-start-mouse').onclick = () => start('mouse');
$('#b-start-hands').onclick = () => start('hands');
$('#b-vr').onclick = () => enterVR();
$('#b-mic0').onclick = async () => { audio.resume(); await app.toggleMic(); };
checkXR(); syncButtons();
addEventListener('resize', () => { if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

/* ================================================================ loop */
const clock = new THREE.Clock(); let simAcc = 0, heatT = 0, miniT = 0, last = performance.now();
const headV = new THREE.Vector3();
applyMode('model');
window.HUSH = { W, S, app, renderer, scene, camera, rig, xr, xrP };
// pre-warm: 25 s of simulated life so every canopy already shows its state
for (let i = 0; i < 250; i++) for (const b of W.buildings) b.room.step(.1);
renderer.setAnimationLoop((now) => {
  const rawDt = clock.getDelta(), dt = Math.min(.05, rawDt), time = clock.elapsedTime; const vr = renderer.xr.isPresenting;
  // input
  if (vr) xr.update(dt, S.mode);
  else {
    desktopUpdate(dt);
    if (S.started && mouseIn && !drag && S.input !== 'hands-only') { raycaster.setFromCamera(ndc, camera); mouseP.update(raycaster); }
    handsUpdate(performance.now(), dt);
  }
  // building hover highlight (1:70 model)
  const hov = new Set([mouseP, handP, ...xrP].map(p => p.hit && p.hit.kind === 'building' ? p.hit.b : null).filter(Boolean));
  for (const b of W.buildings) { const on = S.mode === 'model' && hov.has(b), m = b.hitbox.material; m.opacity += ((on ? .16 : 0) - m.opacity) * Math.min(1, dt * 10); if (on !== !!b._hov) { b._hov = on; b.label.userData.redraw(on); b.label.scale.set(on ? 18 : 15, on ? 4.8 : 4, 1); } }
  canvas.style.cursor = S.mode === 'model' && hov.size ? 'pointer' : mouseP.hit && mouseP.hit.kind === 'panel' && mouseP.hit.btn ? 'pointer' : 'grab';

  // where am I
  camera.getWorldPosition(headV);
  if (S.mode === 'walk') {
    const inside = W.buildings.find(b => b.contains(headV, -.05)) || null, near = inside || W.buildings.find(b => b.contains(headV, 5)) || null;
    if (inside !== S.current) { S.current = inside; updateHUD(true); if (inside && (!S.spoken[inside.id] || time - S.spoken[inside.id] > 60)) { S.spoken[inside.id] = time; app.say(inside.def.intro); } }
    if (near !== S.near) { S.near = near; audio.setActive(near); }
  }
  // the visitor's voice becomes a sound source in the room they stand in
  const db = app.voiceDb();
  for (const b of W.buildings) b.room.ext = [];
  // speech is bursty: hold its peaks (fast attack, ~4 dB/s release) so a sentence counts as a voice, not as gaps
  S.vEnv = db > S.vEnv ? db : Math.max(db, S.vEnv - 4 * dt);
  if (S.mode === 'walk' && S.current && S.vEnv > 47) {
    const l = S.current.toLocal(headV);
    // a mic level near the mouth → sound power of the voice (≈ +12 dB); the visitor counts as a real talker
    S.current.room.ext = [{ x: l.x + S.current.W / 2, y: l.z + S.current.D / 2, z: clamp(l.y, 1, 2), Lw: clamp(S.vEnv + 14, 50, 92) }];
  }
  // simulation at 10 Hz
  simAcc += Math.min(.35, rawDt); let n = 0; while (simAcc >= .1 && n < 4) { for (const b of W.buildings) b.room.step(.1); simAcc -= .1; n++; } if (n === 4) simAcc = 0;
  // views
  for (const b of W.buildings) { b.canopy.update(time); b.people.update(time); b.heat.mesh.visible = S.xray && (S.mode === 'model' || b === S.near); }
  heatT -= dt; if (S.xray && heatT <= 0) { heatT = S.mode === 'model' ? .5 : .25; for (const b of W.buildings) if (b.heat.mesh.visible) b.heat.update(); }
  const sdb = S.mode === 'walk' && Math.hypot(headV.x, headV.z) < 18 ? Math.max(40, db) : 40;
  W.sculpture.update(dt, time, sdb);
  W.you.children[2].material.opacity = .45 + .3 * Math.sin(time * 4);
  updateRings(dt, headV, db); updateBeam(dt, db);
  particles.attach(S.mode === 'walk' ? S.near : null); particles.update(dt, S.listenOff, S.particles);
  // audio
  audio.update(dt, { mode: S.mode, inside: !!S.current, listenOff: S.listenOff });
  // panels
  const tnow = performance.now();
  for (const b of W.buildings) { const p = b.panel, act = S.mode === 'walk' && b === S.near; if (p.dirty || (act && tnow - p.lastDraw > 350) || (!act && S.mode === 'walk' && tnow - p.lastDraw > 5000)) { p.redraw(); p.lastDraw = tnow; } }
  if (board.dirty || (S.mode === 'walk' && !S.current && tnow - board.lastDraw > 1000)) { board.redraw(); board.lastDraw = tnow; }
  if (plaque.dirty) plaque.redraw();
  // fade
  if (S.fade !== S.fadeTarget) { const d = S.fadeTarget - S.fade, st = dt * 4.5; S.fade = Math.abs(d) < st ? S.fadeTarget : S.fade + Math.sign(d) * st; if (S.fade === S.fadeTarget && fadeRes) { const r = fadeRes; fadeRes = null; r(); } }
  else if (fadeRes) { const r = fadeRes; fadeRes = null; r(); }
  fadeMesh.material.opacity = S.fade; fadeMesh.visible = S.fade > .002;
  // HUD
  if (!vr) { hudT -= dt; if (hudT <= 0) { hudT = .25; updateHUD(); } miniT -= dt; if (miniT <= 0 && S.started) { miniT = .1; drawMini(); } }
  renderer.render(scene, camera);
});
