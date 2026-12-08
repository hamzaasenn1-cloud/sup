// Content of every in-world panel: building dashboards, plaza board, studio plaque, wrist menu.
import * as THREE from 'three';
import { Panel, panelBG, rowButtons } from './panels.js?v=3';
import { SC, rgb, wrapText, roundRect, SANS, MONO, COL, clamp } from './util.js?v=3';
import { SITE } from './world.js?v=3';

/* ---------------------------------------------------------------- building dashboard */
export function buildingPanel(app, b) {
  const r = b.room, S = app.S, id = b.id;
  const listen = { label: () => S.listenOff ? 'Hearing\nNO CANOPY' : 'Hearing\nHUSH ON', on: () => S.listenOff, warn: true, click: () => app.toggleListen() };
  const xray = { label: 'Sound\nparticles', on: () => S.particles, click: () => app.toggleParticles() };
  const voice = { label: () => S.voiceHold ? 'Voice…\n(release)' : 'Hold:\nmy voice', on: () => S.voiceHold, down: () => app.voiceDown(), up: () => app.voiceUp() };
  const rule = { label: () => r.rule === 2 ? 'Rule v2\nmemory' : 'Rule v1\ninstant', on: () => r.rule === 1, warn: true, click: () => { r.rule = r.rule === 2 ? 1 : 2; app.say(r.rule === 1 ? 'Rule v1: instant response. Watch the petals flap.' : 'Rule v2: memory and hysteresis. Calm motors.'); } };
  let list;
  if (id === 'library') list = [listen, xray, rule, { label: () => r.V.occ > 20 ? 'People\n40 → 16' : 'People\n16 → 40', on: () => r.V.occ > 20, click: () => { const up = r.V.occ <= 20; r.V.occ = up ? 40 : 16; r.V.act = up ? .35 : .12; } }, voice];
  else if (id === 'dining') list = [listen, xray, { label: 'Loud\ntable', on: () => r.loudTable(5), warn: true, click: () => { const on = !r.loudTable(5); r.setLoudTable(5, on); app.say(on ? 'One table is now loud. Watch the flowers above it.' : 'Table back to normal.'); } }, rule, voice];
  else if (id === 'event') list = [listen, xray, { label: () => r.P.hubLed ? 'Hub light\nv3 · ON' : 'Hub light\nv3 · off', on: () => !!r.P.hubLed, click: () => { r.P.hubLed = r.P.hubLed ? 0 : 1; app.say(r.P.hubLed ? 'Revision three: each hub now re-lights its desk, so the canopy can open.' : 'Hub light off: back to revision two. The light floor caps the bloom again.'); } }, rule, voice];
  else list = [{ label: () => r.V.occ ? 'People\n8 → 0' : 'People\n0 → 8', on: () => r.V.occ > 0, click: () => { r.V.occ = r.V.occ ? 0 : 8; } },
    { label: 'Break\nsensors', on: () => r.broken(), warn: true, click: () => { r.breakSensors(.25, 99 + (Math.random() * 99 | 0)); app.say('A quarter of the microphones are dead and two are stuck at 96 decibels. Red modules vote with their neighbours.'); } },
    { label: () => r.powerCut ? 'Power\nrestore' : 'Power\ncut', on: () => r.powerCut, warn: true, click: () => { r.powerCut = !r.powerCut; app.say(r.powerCut ? 'Power cut. Return springs bring every petal to a safe thirty degrees.' : 'Power restored.'); } },
    { label: 'Repair\nall', click: () => { r.repair(); r.powerCut = false; } }, voice];
  const tools = [
    { label: () => S.tool === 'talker' ? '✚ Placing\ntalkers…' : '✚ Add\ntalker', on: () => S.tool === 'talker', click: () => app.setTool('talker') },
    { label: () => S.tool === 'loud' ? '✚ Placing\nloud…' : '✚ Add loud\ntalker', on: () => S.tool === 'loud', warn: true, click: () => app.setTool('loud') },
    { label: 'Empty\nroom', click: () => app.emptyRoom(b) },
    { label: 'Reset\npeople', click: () => app.refillRoom(b) },
    { label: () => S.fast ? 'Response\ndemo · fast' : 'Response\ndesign τ 8 s', on: () => S.fast, click: () => app.setFast(!S.fast) }
  ];
  const P = new Panel({ w: 1.5, h: 1.5 * 900 / 1024, px: 1024, py: 900, name: id, buttons: [...rowButtons(list, 30, 700, 964, 80), ...rowButtons(tools, 30, 796, 964, 80)], draw: (c) => drawBuilding(c, b, app) });
  return P;
}

function drawBuilding(c, b, app) {
  const r = b.room, d = b.def, s = r.s, g = r.gstate(), W = 1024;
  panelBG(c, W, 900);
  c.fillStyle = COL.amb; c.font = `700 25px ${MONO}`; c.fillText(`${d.num} · ${d.name.toUpperCase()}`, 34, 58);
  c.fillStyle = '#F3EEE4'; c.font = `800 54px ${SANS}`; c.fillText(d.sub, 32, 116);
  // state chip
  c.beginPath(); c.arc(952, 78, 34, 0, 7); c.fillStyle = g.col; c.fill(); c.lineWidth = 10; c.strokeStyle = g.col + '44'; c.stroke();
  c.fillStyle = '#F3EEE4'; c.font = `800 28px ${SANS}`; c.textAlign = 'right'; c.fillText(g.k, 900, 74);
  c.fillStyle = '#8D97AA'; c.font = `600 17px ${MONO}`; c.fillText(app.S.listenOff ? 'HEARING: NO CANOPY' : 'CANOPY STATE', 900, 100); c.textAlign = 'left';
  c.fillStyle = '#8D97AA'; c.font = `500 19px ${MONO}`;
  c.fillText(`${r.nActive} people${r.extra.length ? ` (${r.extra.length} placed)` : ''} · talk ${r.V.act.toFixed(2)} · daylight ${Math.round(r.V.day)} lx · ${r.mods.length} modules · rule v${r.rule}${r.P.hubLed ? ' · hub light v3' : ''}`, 34, 156);
  c.fillStyle = '#C8CFDB'; c.font = `400 20px ${SANS}`; wrapText(c, d.caption, 34, 188, 956, 25, 2);
  // readouts
  const eff = s.L - s.L0, cells = [
    ['ROOM · HUSH', s.L.toFixed(1), 'dB', null], ['SAME ROOM · NO CANOPY', s.L0.toFixed(1), 'dB', null], ['CANOPY EFFECT', (eff > 0 ? '+' : '') + eff.toFixed(1), 'dB', eff < -1 ? COL.mint : null],
    ['RT60 · REVERB', s.rt.toFixed(2), `s  vs ${s.rt0.toFixed(2)}`, null], ['AVG BLOOM', s.phi.toFixed(0) + '°', `cap ${r.phiCap.toFixed(0)}°`, null], ['DARKEST DESK', r.luxMin.toFixed(0), `lx ≥ ${r.P.luxMin}`, r.luxMin < r.P.luxMin - 1 ? COL.coral : null],
    ['COMFORT ≤ 65 dB', (s.c * 100).toFixed(0) + '%', `vs ${(s.c0 * 100).toFixed(0)}%`, s.c > s.c0 + .02 ? COL.mint : null], ['MOTOR POWER', r.pw.toFixed(0), `W / ${r.P.budget}${r.P.hubLed ? ` · LED ${r.ledW.toFixed(0)} W` : ''}`, null], ['MOTOR CYCLES', r.cycRate.toFixed(0), '/mod/h', r.cycRate > 300 ? COL.coral : null]
  ];
  cells.forEach(([lab, val, unit, col], i) => {
    const x = 34 + (i % 3) * 325, y = 236 + Math.floor(i / 3) * 90;
    c.fillStyle = COL.amb; c.fillRect(x, y, 4, 72);
    c.fillStyle = '#8D97AA'; c.font = `600 16px ${MONO}`; c.fillText(lab, x + 16, y + 20);
    c.fillStyle = col || '#F3EEE4'; c.font = `700 40px ${SANS}`; c.fillText(val, x + 16, y + 64);
    const vw = c.measureText(val).width; c.fillStyle = '#8D97AA'; c.font = `500 17px ${MONO}`; c.fillText(unit, x + 24 + vw, y + 63);
  });
  // chart
  const cx = 34, cy = 514, cw = 956, ch = 100, lo = 40, hi = 86, Y = v => cy + ch - (clamp(v, lo, hi) - lo) / (hi - lo) * ch;
  roundRect(c, cx, cy, cw, ch, 8); c.fillStyle = '#1A2232'; c.fill();
  c.setLineDash([8, 8]); c.strokeStyle = 'rgba(242,165,65,.6)'; c.lineWidth = 2; [r.P.T1, r.P.T2].forEach(v => { c.beginPath(); c.moveTo(cx, Y(v)); c.lineTo(cx + cw, Y(v)); c.stroke(); }); c.setLineDash([]);
  const h = r.hist, n = 120;
  [['b', COL.coral], ['a', COL.mint]].forEach(([k, col]) => { c.strokeStyle = col; c.lineWidth = 3.5; c.beginPath(); h.forEach((p, i) => { const x = cx + cw - (h.length - 1 - i) * cw / (n - 1); i ? c.lineTo(x, Y(p[k])) : c.moveTo(x, Y(p[k])); }); c.stroke(); });
  c.font = `600 15px ${MONO}`; c.fillStyle = '#8D97AA'; c.fillText('ROOM LEVEL · LAST 60 s', cx + 12, cy + 22);
  c.fillStyle = COL.coral; c.fillText('— no canopy', cx + 260, cy + 22); c.fillStyle = COL.mint; c.fillText('— HUSH', cx + 400, cy + 22); c.fillStyle = COL.amb; c.fillText('- - T1 / T2', cx + 500, cy + 22);
  // module state bar
  const tot = Math.max(1, r.mods.length); let x = cx;
  for (const k in g.c) { const w = g.c[k] / tot * cw; if (w > 0) { c.fillStyle = rgb(SC[k]); c.fillRect(x, 628, w, 12); x += w; } }
  c.fillStyle = '#C8CFDB'; c.font = `500 19px ${SANS}`; wrapText(c, g.d, 34, 672, 956, 22, 1);
}

/* ---------------------------------------------------------------- plaza board */
export function plazaBoard(app, buildings) {
  const btns = buildings.map((b, i) => ({ label: `${b.def.num}\n${b.def.name}`, click: () => app.goBuilding(b) }));
  btns.push({ label: 'Model\n1:70', on: () => false, click: () => app.goModel() });
  return new Panel({
    w: 1.9, h: 1.9 * 660 / 1024, px: 1024, py: 660, name: 'plaza', buttons: rowButtons(btns, 30, 566, 964, 70), draw: (c) => {
      panelBG(c, 1024, 660);
      c.fillStyle = COL.amb; c.font = `700 24px ${MONO}`; c.fillText('HUSH CAMPUS · WALKTHROUGH 1:1 (MODEL 1:70)', 34, 56);
      c.fillStyle = '#F3EEE4'; c.font = `800 56px ${SANS}`; c.fillText('Four buildings, one rule.', 32, 116);
      c.fillStyle = '#C8CFDB'; c.font = `400 21px ${SANS}`;
      wrapText(c, 'The same HUSH canopy runs in every building, under a different state of use. Walk in, look up, and speak: level-only microphones in each hub decide how far the felt petals bloom.', 34, 152, 470, 27, 6);
      c.fillStyle = '#8D97AA'; c.font = `500 17px ${MONO}`;
      ['VR · point + pinch to teleport / press', 'VR · palm up (left) for the menu', 'Desktop · click / webcam pinch', 'Speak to the sculpture behind me'].forEach((t, i) => c.fillText(t, 34, 352 + i * 28));
      // map
      const mx = 530, my = 140, mw = 460, mh = mw * SITE.D / SITE.W, X = x => mx + (x / SITE.W + .5) * mw, Z = z => my + (z / SITE.D + .5) * mh;
      roundRect(c, mx, my, mw, mh, 10); c.fillStyle = '#B8BEA6'; c.fill();
      c.strokeStyle = '#EEEAE1'; c.lineWidth = 6; buildings.forEach(b => { c.beginPath(); c.moveTo(X(0), Z(0)); c.lineTo(X(b.doorWorld.x), Z(b.doorWorld.z)); c.stroke(); });
      c.beginPath(); c.arc(X(0), Z(0), 10 / SITE.W * mw, 0, 7); c.fillStyle = '#F5F2EB'; c.fill();
      buildings.forEach(b => {
        const g = b.room.gstate(), [px, pz] = b.def.pos, w = (b.def.rot % Math.PI ? b.D : b.W) / SITE.W * mw, h = (b.def.rot % Math.PI ? b.W : b.D) / SITE.D * mh;
        c.fillStyle = '#17202D'; c.fillRect(X(px) - w / 2, Z(pz) - h / 2, w, h); c.fillStyle = g.col; c.fillRect(X(px) - w / 2, Z(pz) - h / 2, w, 6);
        c.fillStyle = '#F3EEE4'; c.font = `800 22px ${SANS}`; c.fillText(b.def.num, X(px) - w / 2 + 8, Z(pz) + 4); c.font = `600 13px ${MONO}`; c.fillStyle = '#C8CFDB'; c.fillText(g.k, X(px) - w / 2 + 8, Z(pz) + 22);
      });
      c.fillStyle = COL.sig; c.beginPath(); c.arc(X(app.boardPos.x), Z(app.boardPos.z), 7, 0, 7); c.fill(); c.font = `700 14px ${MONO}`; c.fillText('YOU', X(app.boardPos.x) + 10, Z(app.boardPos.z) + 5);
    }
  });
}

/* ---------------------------------------------------------------- studio: title wall + plinth plaque */
export function studioTitle() {
  const P = new Panel({
    w: 2.6, h: 2.6 * 400 / 1024, px: 1024, py: 400, name: 'title', draw: (c) => {
      c.fillStyle = 'rgba(17,23,35,0)'; c.clearRect(0, 0, 1024, 400);
      c.fillStyle = COL.amb; c.font = `700 24px ${MONO}`; c.fillText('EXPERIMENTAL WORKSHOP · ASSIGNMENT 02 · REVISION · HAMZA ŞEN', 10, 40);
      c.fillStyle = '#F3EEE4'; c.font = `800 150px ${SANS}`; c.fillText('HUSH', 4, 190); c.fillStyle = COL.amb; c.fillText('.', 4 + c.measureText('HUSH').width, 190);
      c.fillStyle = '#D9DEE8'; c.font = `400 34px ${SANS}`; c.fillText('a ceiling that listens — campus model 1:70', 10, 250);
      c.fillStyle = '#8D97AA'; c.font = `500 22px ${MONO}`;
      c.fillText('point at a building and pinch (click) to step inside at 1:1', 10, 310);
      c.fillText('the petals on the model are live: every building runs its canopy now', 10, 344);
    }
  });
  return P;
}
export function plinthPlaque(app, buildings) {
  const btns = [{ label: 'Plaza\n1:1', click: () => app.goPlaza() }, ...buildings.map(b => ({ label: `${b.def.num}\n${b.def.name}`, click: () => app.goBuilding(b) }))];
  // 10 m at 1:70 = 142.9 mm on the plaque; plaque is 0.80 m wide → 1024 px
  return new Panel({
    w: .8, h: .8 * 300 / 1024, px: 1024, py: 300, name: 'plaque', buttons: rowButtons(btns, 24, 190, 976, 90, 10), draw: (c) => {
      panelBG(c, 1024, 300, 16);
      c.fillStyle = '#F3EEE4'; c.font = `800 40px ${SANS}`; c.fillText('HUSH CAMPUS', 26, 62); c.fillStyle = COL.amb; c.font = `700 24px ${MONO}`; c.fillText('SCALE 1:70', 30, 98);
      const px10 = .1429 / .8 * 1024, x0 = 560, y0 = 70;
      for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? '#F3EEE4' : '#17202D'; c.fillRect(x0 + i * px10 / 2, y0, px10 / 2, 14); }
      c.strokeStyle = '#F3EEE4'; c.lineWidth = 2; c.strokeRect(x0, y0, px10 * 2, 14);
      c.fillStyle = '#C8CFDB'; c.font = `600 20px ${MONO}`; ['0', '5', '10', '15', '20 m'].forEach((t, i) => c.fillText(t, x0 + i * px10 / 2 - 6, y0 + 42));
      c.fillStyle = '#8D97AA'; c.font = `500 18px ${MONO}`; c.fillText('a 1.75 m person = 25 mm · the amber figure is you', 30, 150);
    }
  });
}

/* ---------------------------------------------------------------- wrist menu (VR) */
export function wristMenu(app) {
  const S = app.S;
  const b = [
    { label: () => S.mode === 'model' ? 'Walk\n1:1' : 'Model\n1:70', click: () => S.mode === 'model' ? app.goPlaza() : app.goModel() },
    { label: 'Next\nbuilding', click: () => app.nextBuilding() },
    { label: () => S.narration ? 'Guide\nvoice ON' : 'Guide\nvoice off', on: () => S.narration, click: () => app.toggleNarration() },
    { label: () => app.audio.mic ? 'Mic\nON' : 'Mic\noff', on: () => !!app.audio.mic, click: () => app.toggleMic() },
    { label: 'Calibrate\n(be quiet)', click: () => app.calibrate() },
    { label: () => S.voiceHold ? 'Voice…' : 'Hold:\nvoice', on: () => S.voiceHold, down: () => app.voiceDown(), up: () => app.voiceUp() },
    { label: 'Sound\nX-ray', on: () => S.xray, click: () => app.toggleXray() },
    { label: () => S.listenOff ? 'Hear:\nno canopy' : 'Hear:\nHUSH on', on: () => S.listenOff, warn: true, click: () => app.toggleListen() },
    { label: 'Sound\nparticles', on: () => S.particles, click: () => app.toggleParticles() },
    { label: () => S.tool === 'talker' ? '✚ Placing\ntalkers' : '✚ Add\ntalker', on: () => S.tool === 'talker', click: () => app.setTool('talker') },
    { label: () => S.tool === 'loud' ? '✚ Placing\nloud' : '✚ Add\nloud', on: () => S.tool === 'loud', warn: true, click: () => app.setTool('loud') },
    { label: 'Empty\nroom', click: () => app.emptyRoom() }
  ];
  const bw = 312, bh = 104, gap = 14; b.forEach((x, i) => Object.assign(x, { x: 22 + (i % 3) * (bw + gap), y: 112 + Math.floor(i / 3) * (bh + gap), w: bw, h: bh, fs: 30 }));
  return new Panel({
    w: .22, h: .22 * 598 / 1024, px: 1024, py: 598, name: 'wrist', buttons: b, draw: (c) => {
      panelBG(c, 1024, 598, 26);
      c.fillStyle = COL.amb; c.font = `800 40px ${SANS}`; c.fillText('HUSH', 26, 66);
      const db = app.voiceDb(); c.fillStyle = '#8D97AA'; c.font = `600 26px ${MONO}`; c.fillText(app.where(), 160, 64);
      roundRect(c, 680, 34, 320, 40, 8); c.fillStyle = '#1A2232'; c.fill();
      const f = clamp((db - 35) / 55, 0, 1); c.fillStyle = db > 66 ? COL.amb : db > 57 ? COL.mint : '#5D6472'; c.fillRect(684, 38, 312 * f, 32);
      c.fillStyle = '#F3EEE4'; c.font = `700 24px ${MONO}`; c.fillText(db > 0 ? db.toFixed(0) + ' dB' : 'no mic', 696, 64);
    }
  });
}
