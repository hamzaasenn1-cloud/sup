// The HUSH campus: a 124 × 92 m site with four buildings, each running its own HUSH canopy.
// Everything lives in one `world` group, shown at 1:1 (walk) or scaled 1:70 (maquette on a plinth).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HushRoom } from './hush.js?v=3';
import { CanopyView, PeopleView, HeatView, petalGeometry } from './canopy.js?v=3';
import { textSprite } from './panels.js?v=3';
import { rng, clamp, D2R, SANS, MONO, roundRect } from './util.js?v=3';

export const SITE = { W: 124, D: 92 };

function materials() {
  const S = (c, r = .9, m = 0, x = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...x });
  return {
    base: S('#A3AC90', 1), baseEdge: S('#F1EEE7', .8), path: S('#EEEAE1', .95), plaza: S('#F5F2EB', .9), plot: S('#D8D3C8', .95),
    wall: S('#EFEBE2', .92), wallDark: S('#3A3F4A', .9), floor: S('#D9C4A0', .75), floorDark: S('#2B2F37', .5), floorLab: S('#E3DED3', .8),
    roof: S('#E2DDD2', .95),
    glass: new THREE.MeshStandardMaterial({ color: '#BFD8E6', roughness: .05, metalness: .1, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }),
    frame: S('#2A2F38', .6, .3), wood: S('#C9A97A', .7), woodDark: S('#6E5236', .75), metal: S('#9AA0A8', .4, .6),
    felt: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide }),
    hub: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    person: S('#ffffff', .85), tree: S('#F3F0E9', .95, 0, { flatShading: true }), trunk: S('#BFA27A', .9), chair: S('#E6E1D7', .85),
    stage: S('#1D2026', .55), accent: S('#F2A541', .6), lamp: new THREE.MeshBasicMaterial({ color: '#FFE3B0', toneMapped: false }), dark: S('#17202D', .8),
    plant: S('#9DB08F', .9, 0, { flatShading: true }), pot: S('#C8BBA6', .9), amber: new THREE.MeshBasicMaterial({ color: '#F2A541', toneMapped: false })
  };
}

function box(w, h, d, mat, x, y, z, parent, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
}

function canvasTex(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/* ------------------------------------------------------------------ building programmes */
const OFF6 = [[-.55, -.62], [0, -.62], [.55, -.62], [-.55, .62], [0, .62], [.55, .62]];
function progDining() {
  const tables = [], seats = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) tables.push({ x: 2.6 + c * 3.6, y: 1.6 + r * 2.8, kind: 'table' });
  tables.push({ x: 15.3, y: 5, kind: 'counter' });
  tables.forEach((t, g) => {
    if (t.kind === 'counter') for (let k = 0; k < 8; k++) seats.push({ x: 14.7, y: 1.6 + k * .97, g, stand: true, face: Math.PI / 2 });
    else OFF6.forEach(o => seats.push({ x: t.x + o[0], y: t.y + o[1], g, face: o[1] < 0 ? 0 : Math.PI }));
  });
  return { tables, seats, groups: tables.length };
}
function progLibrary() {
  const tables = [], seats = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) tables.push({ x: 3.6 + c * 5.4, y: 3.2 + r * 2.7, kind: 'long' });
  tables.forEach((t, g) => [-1.2, -.4, .4, 1.2].forEach(dx => [-.72, .72].forEach(dy => seats.push({ x: t.x + dx, y: t.y + dy, g, face: dy < 0 ? 0 : Math.PI }))));
  return { tables, seats, groups: tables.length };
}
function progEvent() {
  const tables = [], seats = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) tables.push({ x: 3.8 + c * 4.5, y: 5.4 + r * 2.7, kind: 'cocktail' });
  tables.push({ x: 20.9, y: 7.5, kind: 'bar' });
  tables.forEach((t, g) => {
    if (t.kind === 'bar') for (let k = 0; k < 8; k++) seats.push({ x: 20.1, y: 4 + k * .95, g, stand: true });
    else for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + .3; seats.push({ x: t.x + Math.cos(a) * .72, y: t.y + Math.sin(a) * .72, g, stand: true }); }
  });
  return { tables, seats, groups: tables.length };
}
function progLab() {
  const tables = [{ x: 2.8, y: 2.0, kind: 'table' }, { x: 7.2, y: 2.0, kind: 'table' }], seats = [];
  tables.forEach((t, g) => [[-.5, -.62], [.5, -.62], [-.5, .62], [.5, .62]].forEach(o => seats.push({ x: t.x + o[0], y: t.y + o[1], g, face: o[1] < 0 ? 0 : Math.PI })));
  return { tables, seats, groups: 2 };
}

export const BUILDINGS = [
  {
    id: 'library', num: '01', name: 'Library', sub: 'Quiet study', pos: [-35, -26], rot: 0, W: 18, D: 12, H: 4.2, alpha: .06, glass: ['+z', '+x'],
    prog: progLibrary, V: { occ: 16, act: .12, day: 450 }, seed: 31, pattern: 'ripple', palette: ['#B7C1A8', '#6F826F'],
    intro: 'Library. Quiet study. Sixteen people reading. The petals stay closed, so daylight reaches every desk. Speak up, and only the module above you opens.',
    caption: 'State A · quiet study. Few voices, lots of daylight: the canopy mostly rests. It blooms only where someone talks.'
  },
  {
    id: 'dining', num: '02', name: 'Dining Hall', sub: 'Lunch rush', pos: [34, -25], rot: 0, W: 16, D: 10, H: 3.6, alpha: .05, glass: ['+z'],
    prog: progDining, V: { occ: 56, act: .6, day: 500 }, seed: 32, pattern: 'wave', palette: ['#D9C3A2', '#B0674B'],
    intro: 'Dining hall, lunch rush. The petals bloom only above the tables that talk. Make one table loud, or listen to the room with the canopy switched off.',
    caption: 'State B · busy dining. The original 16 × 10 m hall. Local flowers over the loud tables; quiet corners keep their light.'
  },
  {
    id: 'event', num: '03', name: 'Event Hall', sub: 'Evening event', pos: [-35, 26], rot: Math.PI, W: 22, D: 14, H: 5.5, alpha: .045, glass: [], dark: true,
    prog: progEvent, V: { occ: 78, act: .9, day: 0 }, P: { budget: 220 }, seed: 33, pattern: 'radial', palette: ['#8A7FA0', '#3F3550'],
    intro: 'Event hall, evening. Seventy-eight people and no daylight. The three hundred lux floor caps the bloom. Turn on the hub light, revision three, and watch the canopy open.',
    caption: 'State C · loud event, no daylight. The 300-lux floor caps the bloom (blue = light-limited). Revision v3 adds a 3 W downlight in each hub.'
  },
  {
    id: 'lab', num: '04', name: 'Voice Lab', sub: 'Your voice is the input', pos: [32, 25], rot: Math.PI, W: 10, D: 8, H: 3.2, alpha: .045, glass: ['+z', '-z', '+x', '-x'],
    prog: progLab, V: { occ: 0, act: .5, day: 300 }, seed: 34, speak: [5, 4.6], pattern: 'checker', palette: ['#C9C4BA', '#5E6470'],
    intro: 'Voice lab. The room is empty, so your voice is the only input. Stand on the amber ring and speak: the petals above you bloom. Then break the sensors, or cut the power.',
    caption: 'An empty pavilion: your microphone is the only sensor input. Test failure: dead mics vote with neighbours, a power cut springs every petal to 30°.'
  }
];

/* ------------------------------------------------------------------ build */
export function buildWorld(scene, opts = {}) {
  const M = materials();
  const world = new THREE.Group(); world.name = 'world'; scene.add(world);
  const floors = [], blockers = [], segments = [], roofs = [], labels = [], hitboxes = [], buildings = [];

  // site base (a 0.6 m plinth = 8.6 mm on the 1:70 model)
  const base = box(SITE.W, .6, SITE.D, [M.baseEdge, M.baseEdge, M.base, M.baseEdge, M.baseEdge, M.baseEdge], 0, -.3, 0, world, false);
  base.material = [M.baseEdge, M.baseEdge, M.base, M.baseEdge, M.baseEdge, M.baseEdge]; base.userData.floor = true; floors.push(base);

  // plaza + paths
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, .05, 64), M.plaza); plaza.position.y = .025; plaza.receiveShadow = true; world.add(plaza); plaza.userData.floor = true; floors.push(plaza);
  const ring = new THREE.Mesh(new THREE.RingGeometry(9.6, 10, 64).rotateX(-Math.PI / 2), M.dark); ring.position.y = .052; world.add(ring);
  const strip = (ax, az, bx, bz, w) => {
    const L = Math.hypot(bx - ax, bz - az), m = box(L, .04, w, M.path, (ax + bx) / 2, .02, (az + bz) / 2, world, false);
    m.rotation.y = -Math.atan2(bz - az, bx - ax); m.userData.floor = true; floors.push(m);
  };

  // buildings
  for (const def of BUILDINGS) buildings.push(makeBuilding(def));
  for (const b of buildings) { const d = b.doorWorld; strip(0, 0, d.x, d.z, 3.2); }
  strip(-60, 0, 60, 0, 2.4); strip(0, -44, 0, 44, 2.4);
  // building plots (slightly darker board)
  for (const b of buildings) { const p = box(b.W + 4, .03, b.D + 4, M.plot, 0, .015, 0, b.group, false); p.userData.floor = true; floors.push(p); }

  // trees, lamps, benches
  const R = rng(7), treeTr = [];
  const blocked = (x, z) => {
    if (Math.hypot(x, z) < 13) return true;
    if (Math.abs(x) < 3 || Math.abs(z) < 3) return true;
    for (const b of buildings) {
      const dx = x - b.def.pos[0], dz = z - b.def.pos[1]; if (Math.abs(dx) < b.W / 2 + 4.5 && Math.abs(dz) < b.D / 2 + 4.5) return true;
      const d = b.doorWorld, t = clamp((x * d.x + z * d.z) / (d.x * d.x + d.z * d.z), 0, 1); if (Math.hypot(x - d.x * t, z - d.z * t) < 4) return true;
    }
    return false;
  };
  for (let i = 0; i < 400 && treeTr.length < 95; i++) {
    const x = (R() - .5) * (SITE.W - 6), z = (R() - .5) * (SITE.D - 6); if (blocked(x, z)) continue;
    if (treeTr.some(t => Math.hypot(t[0] - x, t[1] - z) < 3.4)) continue; treeTr.push([x, z, 3.5 + R() * 2.5]);
  }
  for (let k = -5; k <= 5; k++) if (Math.abs(k) > 1) { treeTr.push([k * 10.5, -43, 4.5]); treeTr.push([k * 10.5, 43, 4.5]); }
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), M.tree, treeTr.length);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.09, .13, 1, 6), M.trunk, treeTr.length);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  treeTr.forEach(([x, z, h], i) => {
    const r = h * .34; _q.setFromEuler(_e.set(0, R() * 6, 0));
    _m.compose(new THREE.Vector3(x, h * .62, z), _q, new THREE.Vector3(r, r * 1.25, r)); crowns.setMatrixAt(i, _m);
    _m.compose(new THREE.Vector3(x, h * .3, z), _q, new THREE.Vector3(1, h * .6, 1)); trunks.setMatrixAt(i, _m);
  });
  crowns.castShadow = trunks.castShadow = true; world.add(crowns, trunks);
  const lampPts = [];
  for (const b of buildings) { const d = b.doorWorld, L = Math.hypot(d.x, d.z); for (let s = 14; s < L - 3; s += 8) { const t = s / L, nx = -d.z / L, nz = d.x / L; lampPts.push([d.x * t + nx * 2.2, d.z * t + nz * 2.2]); } }
  for (let a = 0; a < 8; a++) lampPts.push([Math.cos(a * Math.PI / 4 + .39) * 11.2, Math.sin(a * Math.PI / 4 + .39) * 11.2]);
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(.05, .06, 4, 6), M.frame, lampPts.length);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(.5, .08, .22), M.lamp, lampPts.length);
  lampPts.forEach(([x, z], i) => { _m.makeTranslation(x, 2, z); poles.setMatrixAt(i, _m); _m.makeTranslation(x, 4, z); heads.setMatrixAt(i, _m); });
  world.add(poles, heads);
  for (let a = 0; a < 6; a++) { const ang = a * Math.PI / 3 + Math.PI / 6, bx = Math.cos(ang) * 6.2, bz = Math.sin(ang) * 6.2; const bn = box(2.2, .45, .55, M.wood, bx, .225, bz, world); bn.rotation.y = -ang + Math.PI / 2; blockers.push(bn); }

  // campus sculpture: one HUSH module at 3.5× scale that listens to the visitor
  const sculpture = makeSculpture(M); world.add(sculpture.group);

  // "you are here" scale figure (only shown on the 1:70 model)
  const you = new THREE.Group();
  const yb = new THREE.Mesh(new THREE.CapsuleGeometry(.28, .9, 4, 10), M.amber); yb.position.y = .75; you.add(yb);
  const yh = new THREE.Mesh(new THREE.SphereGeometry(.2, 12, 8), M.amber); yh.position.y = 1.55; you.add(yh);
  const yr = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#F2A541', transparent: true, opacity: .7, toneMapped: false })); yr.position.y = .08; you.add(yr);
  you.visible = false; world.add(you);

  // studio (gallery around the 1:70 model) — outside the world group, never scaled
  const studio = makeStudio(M); scene.add(studio);

  // sky
  const sky = makeSky(); scene.add(sky);

  world.updateMatrixWorld(true);
  return { world, M, floors, blockers, segments, roofs, labels, hitboxes, buildings, sculpture, you, studio, sky, base };

  /* ---------------------------------------------------------------- one building */
  function makeBuilding(def) {
    const { W, D, H } = def, g = new THREE.Group(); g.position.set(def.pos[0], 0, def.pos[1]); g.rotation.y = def.rot; world.add(g); g.updateMatrixWorld(true);
    const prog = def.prog();
    const room = new HushRoom({ W, D, H, alpha: def.alpha, seats: prog.seats, groups: prog.groups, V: def.V, P: def.P, seed: def.seed, pattern: def.pattern, palette: def.palette });
    const b = { def, id: def.id, W, D, H, group: g, room, prog, roofs: [] };
    const L = (x, y) => [x - W / 2, y - D / 2]; // sim (x,y) → group local (x,z)
    const wallMat = def.dark ? M.wallDark : M.wall, t = .25, DOOR = 1.3, DH = 2.6;
    const toWorld = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(g.matrixWorld);
    const addSeg = (x1, z1, x2, z2) => { const a = toWorld(x1, z1), c = toWorld(x2, z2); segments.push([a.x, a.z, c.x, c.z]); };

    // floor
    const fl = box(W, .05, D, def.dark ? M.floorDark : def.id === 'lab' ? M.floorLab : M.floor, 0, .045, 0, g, false); fl.userData.floor = true; floors.push(fl);
    // walls (local: door in the middle of the +z wall)
    const wallPiece = (x1, z1, x2, z2, glass) => {
      const len = Math.hypot(x2 - x1, z2 - z1), cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, ang = -Math.atan2(z2 - z1, x2 - x1);
      const grp = new THREE.Group(); grp.position.set(cx, 0, cz); grp.rotation.y = ang; g.add(grp);
      if (glass) {
        const p = box(len, H - .22, .03, M.glass, 0, H / 2, 0, grp, false); p.renderOrder = 5; blockers.push(p);
        box(len, .14, .14, M.frame, 0, .07, 0, grp); box(len, .12, .12, M.frame, 0, H - .06, 0, grp);
        const n = Math.max(1, Math.round(len / 1.8)); for (let k = 0; k <= n; k++) box(.07, H, .12, M.frame, -len / 2 + k * len / n, H / 2, 0, grp);
      } else blockers.push(box(len, H, t, wallMat, 0, H / 2, 0, grp));
      addSeg(x1, z1, x2, z2);
    };
    const sides = { '-z': [[-W / 2, -D / 2, W / 2, -D / 2]], '+x': [[W / 2, -D / 2, W / 2, D / 2]], '-x': [[-W / 2, D / 2, -W / 2, -D / 2]], '+z': [[W / 2, D / 2, DOOR, D / 2], [-DOOR, D / 2, -W / 2, D / 2]] };
    for (const id in sides) for (const s of sides[id]) wallPiece(...s, def.glass.includes(id));
    const glassFront = def.glass.includes('+z');
    const lint = box(DOOR * 2, H - DH, glassFront ? .12 : t, glassFront ? M.frame : wallMat, 0, DH + (H - DH) / 2, D / 2, g); blockers.push(lint);
    for (const [cx, cz] of [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2]]) box(.32, H + .02, .32, def.glass.length > 2 ? M.frame : wallMat, cx, H / 2, cz, g);
    box(.14, DH, .3, M.frame, -DOOR, DH / 2, D / 2, g); box(.14, DH, .3, M.frame, DOOR, DH / 2, D / 2, g);
    // roof (hidden on the 1:70 model so you can look inside)
    const roof = box(W + .6, .32, D + .6, M.roof, 0, H + .16, 0, g); b.roofs.push(roof); roofs.push(roof); blockers.push(roof);
    const parapet = box(W + .7, .2, D + .7, M.frame, 0, H + .38, 0, g); b.roofs.push(parapet); roofs.push(parapet);
    // entrance canopy + sign
    box(3.8, .12, 1.9, M.frame, 0, Math.min(2.78, H - .3), D / 2 + .95, g);
    const sh = Math.min(.8, H - DH - .2), sign = new THREE.Mesh(new THREE.PlaneGeometry(sh * 4.2, sh), new THREE.MeshBasicMaterial({
      toneMapped: false, map: canvasTex(840, 200, (c, w, h) => {
        c.fillStyle = '#17202D'; c.fillRect(0, 0, w, h); c.fillStyle = '#F2A541'; c.font = `700 70px ${MONO}`; c.fillText(def.num, 34, 128);
        c.fillStyle = '#F3EEE4'; c.font = `800 92px ${SANS}`; c.fillText(def.name.toUpperCase(), 150, 132);
      })
    }));
    sign.position.set(0, DH + (H - DH) / 2 + .04, D / 2 + (glassFront ? .08 : .14)); g.add(sign);

    // furniture
    furnish(def, b, prog, g, L, M);

    // the canopy, people, X-ray
    b.canopy = new CanopyView(room, M); g.add(b.canopy.group);
    b.people = new PeopleView(room, M, b); g.add(b.people.group);
    b.heat = new HeatView(room); g.add(b.heat.mesh);

    // table anchors for spatial audio (local)
    b.tableLocal = prog.tables.map(tb => { const [x, z] = L(tb.x, tb.y); return new THREE.Vector3(x, 1.3, z); });
    // door, spawn, panel anchor
    b.doorWorld = toWorld(0, D / 2 + 2.5);
    b.spawnWorld = toWorld(-1.2, D / 2 - .75);
    b.spawnYaw = def.rot - .8; // looking diagonally: the room on the left, the live panel on the right
    b.panelLocal = { pos: new THREE.Vector3(Math.min(2.9, W / 2 - 1.4), 1.5, D / 2 - 1.15), rotY: -1.3 };

    // 1:70 model label + pick box
    const lab = textSprite([`${def.num} ${def.name.toUpperCase()}`, def.sub.toLowerCase()], { w: 640, h: 170 });
    lab.scale.set(15, 4, 1); lab.position.set(0, H + 8, 0); lab.visible = false; lab.renderOrder = 10; g.add(lab); labels.push(lab); b.label = lab;
    const hb = new THREE.Mesh(new THREE.BoxGeometry(W + 1, H + 1, D + 1), new THREE.MeshBasicMaterial({ color: '#F2A541', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    hb.position.y = (H + 1) / 2; hb.userData.building = b; g.add(hb); hitboxes.push(hb); b.hitbox = hb;

    const inv = new THREE.Matrix4();
    b.toLocal = (wp) => { inv.copy(g.matrixWorld).invert(); return wp.clone().applyMatrix4(inv); };
    b.contains = (wp, pad = 0) => { const p = b.toLocal(wp); return Math.abs(p.x) < W / 2 + pad && Math.abs(p.z) < D / 2 + pad; };
    return b;
  }
}

/* ------------------------------------------------------------------ furniture */
let chairGeo = null;
function getChairGeo() {
  if (chairGeo) return chairGeo;
  const seat = new THREE.BoxGeometry(.44, .05, .42).translate(0, .45, 0), back = new THREE.BoxGeometry(.44, .42, .04).translate(0, .69, -.2), leg = new THREE.BoxGeometry(.04, .45, .04);
  const legs = [[-.19, -.18], [.19, -.18], [-.19, .18], [.19, .18]].map(([x, z]) => leg.clone().translate(x, .225, z));
  chairGeo = mergeGeometries([seat, back, ...legs]); return chairGeo;
}
function bookTex() {
  return canvasTex(512, 256, (c, w, h) => {
    const R = rng(5); c.fillStyle = '#6E5236'; c.fillRect(0, 0, w, h); const rows = 5, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = 4; while (x < w - 6) {
        const bw = 6 + R() * 12, bh = rh * (.62 + R() * .3);
        c.fillStyle = ['#E9E2D2', '#C9C2B4', '#8E9AA8', '#B9876A', '#5C6B77', '#D8B884', '#A9B39A', '#F2A541'][(R() * 8) | 0];
        c.fillRect(x, r * rh + rh - bh - 6, bw, bh); x += bw + 1 + (R() < .1 ? 8 : 0);
      }
      c.fillStyle = '#4C3826'; c.fillRect(0, r * rh + rh - 6, w, 6);
    }
  });
}
function furnish(def, b, prog, g, L, M) {
  const chairs = [];
  const tableTop = (x, z, w, d, h, mat = M.wood) => { box(w, .05, d, mat, x, h, z, g); box(.12, h - .03, Math.min(.5, d * .6), M.frame, x, (h - .03) / 2, z, g); };
  for (const tb of prog.tables) {
    const [x, z] = L(tb.x, tb.y);
    if (tb.kind === 'table') tableTop(x, z, 1.6, .8, .74);
    else if (tb.kind === 'long') { tableTop(x, z, 3.3, 1.1, .74); for (const dx of [-1.1, 0, 1.1]) { box(.05, .3, .05, M.frame, x + dx, .9, z, g); box(.32, .04, .16, M.amber, x + dx, 1.06, z, g); } }
    else if (tb.kind === 'counter') { box(.6, 1.05, 8.2, M.woodDark, x, .525, z, g); box(.7, .05, 8.3, M.wood, x, 1.07, z, g); }
    else if (tb.kind === 'bar') { box(.8, 1.1, 8.6, M.dark, x, .55, z, g); box(.9, .05, 8.7, M.wood, x, 1.12, z, g); }
    else if (tb.kind === 'cocktail') { const top = new THREE.Mesh(new THREE.CylinderGeometry(.36, .36, .04, 20), M.wood); top.position.set(x, 1.06, z); g.add(top); box(.06, 1.04, .06, M.frame, x, .52, z, g); }
  }
  prog.seats.forEach(s => { if (!s.stand) { const [x, z] = L(s.x, s.y); chairs.push([x, z, s.face || 0]); } });
  if (chairs.length) {
    const im = new THREE.InstancedMesh(getChairGeo(), M.chair, chairs.length), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    chairs.forEach(([x, z, f], i) => {
      // seat y-offset in sim is away from the table; chair back must face away from table
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), f); m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m);
    });
    im.castShadow = true; g.add(im);
  }
  const { W, D, H } = def;
  if (def.id === 'library') {
    const bt = bookTex(), front = new THREE.MeshStandardMaterial({ map: bt, roughness: .9 });
    const shelf = (x, z, len, rot) => { const s = box(len, 2.3, .38, [M.woodDark, M.woodDark, M.woodDark, M.woodDark, front, M.woodDark], x, 1.15, z, g); s.rotation.y = rot; s.material = [M.woodDark, M.woodDark, M.woodDark, M.woodDark, front, M.woodDark]; };
    shelf(-W / 4 - .2, -D / 2 + .35, W / 2 - 1, 0); shelf(W / 4 + .2, -D / 2 + .35, W / 2 - 1, 0);
    shelf(-W / 2 + .35, -1, D - 4.5, Math.PI / 2);
    for (const [px, pz] of [[W / 2 - .8, -D / 2 + .9], [-W / 2 + .9, D / 2 - .9]]) plant(px, pz);
  }
  if (def.id === 'dining') { for (const [px, pz] of [[-W / 2 + .7, -D / 2 + .7], [-W / 2 + .7, D / 2 - .8], [W / 2 - 2, -D / 2 + .7]]) plant(px, pz); }
  if (def.id === 'event') {
    box(W - 3, .6, 3.2, M.stage, 0, .3, -D / 2 + 1.6, g);
    for (const sx of [-W / 2 + 2.6, W / 2 - 2.6]) box(.7, 1.6, .6, M.dark, sx, 1.4, -D / 2 + .9, g);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(8, 2.6), new THREE.MeshBasicMaterial({
      toneMapped: false, map: canvasTex(1024, 333, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#2B1B3A'); gr.addColorStop(1, '#3A2312'); c.fillStyle = gr; c.fillRect(0, 0, w, h);
        c.fillStyle = '#F2A541'; c.font = `700 40px ${MONO}`; c.fillText('TONIGHT · 20:30', 60, 90);
        c.fillStyle = '#F3EEE4'; c.font = `800 130px ${SANS}`; c.fillText('HUSH NIGHT', 54, 230);
        c.fillStyle = '#C9B8A8'; c.font = `500 34px ${MONO}`; c.fillText('evening event · 78 guests · no daylight', 60, 292);
      })
    }));
    scr.position.set(0, 3.2, -D / 2 + .16); g.add(scr);
    // string lights
    const n = 70, bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(.05, 8, 6), M.lamp, n), m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { const t = i / (n - 1), x = -W / 2 + .6 + t * (W - 1.2), zz = (i % 2 ? 1 : -1) * 2 + 1.5, sag = .25 * Math.sin((t * 7 % 1) * Math.PI); m.makeTranslation(x, 4.25 - sag, zz + Math.sin(t * 22) * 2.5); bulbs.setMatrixAt(i, m); }
    g.add(bulbs);
  }
  if (def.id === 'lab') {
    const [sx, sz] = L(def.speak[0], def.speak[1]);
    const decal = new THREE.Mesh(new THREE.CircleGeometry(.9, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      transparent: true, toneMapped: false, depthWrite: false, map: canvasTex(512, 512, (c, w, h) => {
        c.strokeStyle = '#F2A541'; c.lineWidth = 26; c.beginPath(); c.arc(256, 256, 226, 0, 7); c.stroke();
        c.lineWidth = 6; c.beginPath(); c.arc(256, 256, 170, 0, 7); c.stroke();
        c.fillStyle = '#F2A541'; c.font = `800 72px ${SANS}`; c.textAlign = 'center'; c.fillText('SPEAK', 256, 250); c.font = `600 36px ${MONO}`; c.fillText('HERE', 256, 304);
      })
    }));
    decal.position.set(sx, .08, sz); decal.renderOrder = 1; g.add(decal);
    b.speakLocal = new THREE.Vector3(sx, 0, sz);
    plant(-W / 2 + .7, D / 2 - .8); plant(W / 2 - .7, -D / 2 + .7);
  }
  function plant(x, z) { box(.45, .5, .45, M.pot, x, .25, z, g); const cr = new THREE.Mesh(new THREE.IcosahedronGeometry(.5, 0), M.plant); cr.position.set(x, 1.0, z); cr.scale.y = 1.3; g.add(cr); }
}

/* ------------------------------------------------------------------ sculpture */
function makeSculpture(M) {
  const group = new THREE.Group(), S = 3.4, hz = 5.2;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.08, .12, hz, 10), M.frame); pole.position.y = hz / 2; group.add(pole);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, .45, 24), M.baseEdge); base.position.y = .22; group.add(base);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(.18, .22, .3, 16), M.hub.clone()); hub.position.y = hz; group.add(hub);
  const L = .62 * S * .92, geo = petalGeometry(L, L * .34 + .05, .05), petals = [];
  for (let k = 0; k < 4; k++) {
    const piv = new THREE.Group(), a = k * Math.PI / 2 + Math.PI / 4; piv.position.set(Math.cos(a) * .12, hz, Math.sin(a) * .12); piv.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
    const pm = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#8F8A80', roughness: 1, side: THREE.DoubleSide })); pm.castShadow = true;
    const tilt = new THREE.Group(); tilt.add(pm); piv.add(tilt); group.add(piv); petals.push(tilt);
  }
  const haloMat = new THREE.MeshBasicMaterial({ color: '#F2A541', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40).rotateX(Math.PI / 2), haloMat); halo.position.y = hz - .2; group.add(halo);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.6, .5), new THREE.MeshBasicMaterial({
    toneMapped: false, map: canvasTex(640, 200, (c, w, h) => {
      c.fillStyle = '#17202D'; c.fillRect(0, 0, w, h); c.fillStyle = '#F2A541'; c.font = `700 30px ${MONO}`; c.fillText('HUSH · ONE MODULE, 3.4 : 1', 28, 56);
      c.fillStyle = '#F3EEE4'; c.font = `800 62px ${SANS}`; c.fillText('Speak to it.', 26, 136); c.fillStyle = '#9AA3B5'; c.font = `500 26px ${MONO}`; c.fillText('it listens to your voice level only', 28, 180);
    })
  }));
  plaque.position.set(0, .8, 1.52); plaque.rotation.x = -.35; group.add(plaque);
  const st = { phi: 0, M: 40 };
  return {
    group, st,
    update(dt, time, db) {
      st.M += (db - st.M) * Math.min(1, dt / 1.2);
      const tg = clamp((st.M - 50) / 20, 0, 1) * 75 + 3 + 3 * Math.sin(time * .6);
      st.phi += Math.sign(tg - st.phi) * Math.min(Math.abs(tg - st.phi), 40 * dt);
      for (const p of petals) p.rotation.x = -st.phi * D2R;
      const on = st.phi > 58; haloMat.opacity += ((on ? .5 + .15 * Math.sin(time * 5) : 0) - haloMat.opacity) * Math.min(1, dt * 4);
      hub.material.color.set(on ? '#FFB54A' : st.phi > 20 ? '#4EBE96' : '#3A3F48');
    }
  };
}

/* ------------------------------------------------------------------ studio + sky */
function makeStudio(M) {
  const g = new THREE.Group(); g.name = 'studio';
  const floor = new THREE.Mesh(new THREE.CircleGeometry(7, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1A2130', roughness: .8 })); floor.receiveShadow = true; g.add(floor);
  const grid = new THREE.GridHelper(14, 28, 0x2c3648, 0x222a3a); grid.position.y = .002; g.add(grid);
  const pw = 1.98, pd = 1.5, ph = .8;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), new THREE.MeshStandardMaterial({ color: '#E9E4DA', roughness: .7 })); plinth.position.set(0, ph / 2, -1.3); plinth.castShadow = plinth.receiveShadow = true; g.add(plinth);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(pw + .02, .03, pd + .02), new THREE.MeshStandardMaterial({ color: '#F2A541', roughness: .5 })); trim.position.set(0, .015, -1.3); g.add(trim);
  // floor ring guiding the visitor
  const ring = new THREE.Mesh(new THREE.RingGeometry(.25, .3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#F2A541', toneMapped: false })); ring.position.y = .004; g.add(ring);
  return g;
}
function makeSky() {
  const geo = new THREE.SphereGeometry(450, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#7FA6D6') }, mid: { value: new THREE.Color('#DCE6EF') }, bot: { value: new THREE.Color('#EFE7D8') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h=vP.y; vec3 c = h>0.0 ? mix(mid, top, pow(clamp(h*1.6,0.,1.),.7)) : mix(mid, bot, clamp(-h*4.,0.,1.)); gl_FragColor=vec4(c,1.0);\n#include <colorspace_fragment>\n}'
  });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = -10; m.frustumCulled = false; return m;
}
