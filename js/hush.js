// HUSH canopy rule — the same model as the 2D proto-twin, generalised to any room.
// SENSE (level-only mics) → REMEMBER (memory: fast attack, slow release τ) → DECIDE (T1/T2 + hysteresis, light cap)
// → RESPOND (motors under a power budget) → EXPLAIN (amber cue lowers voices: loop B2).
// Revision v2.2 adds a *pattern*: the bloom angle is driven mostly by the LOCAL excess above the room's
// reverberant level (big flowers right above a voice, small ones elsewhere), petals lean towards the talker,
// a sliding outer leaf extends with the level, and each building has its own size field (ripple, wave,
// radial, checker) that grows as the petals open.
import { clamp, LOG, rng, D2R } from './util.js?v=3';

export const FELT = { 9: .65, 12: .8, 24: .95 };
export const DEF = { size: 1, T1: 57, T2: 66, hyst: 2, tau: 8, attack: 1.2, antic: 10, speed: 30, phiMax: 70, luxMin: 300, budget: 120, felt: 12, cue: .5, comfort: 65, hubLed: 0 };
export const AMB = 38, PHI_HARD = 75, SAFE_PHI = 30, K4 = 2 / (4 * Math.PI), LED_LUX = 250, LED_W = 3, EXT = .35, MAX_EXTRA = 40;
const P_MOVE = 3.5, P_STBY = .15, E_ELEC = 350, SPRING = 4;

export class HushRoom {
  /**
   * o: {W,D,H, alpha, seats:[{x,y,g,stand}], groups, V:{occ,act,day}, P:{...}, seed}
   * Sim coordinates: x ∈ [0,W], y ∈ [0,D] (plan), z = height.
   */
  constructor(o) {
    this.W = o.W; this.D = o.D; this.H = o.H; this.Vol = o.W * o.D * o.H;
    this.Aroom = o.alpha * 2 * (o.W * o.D + o.W * o.H + o.D * o.H);
    this.P = { ...DEF, ...(o.P || {}) }; this.V = { ...o.V }; this.V0 = { ...o.V };
    this.G = o.groups; this.rule = 2; this.powerCut = false; this.ext = []; this.extra = [];
    this.hubZ = o.H - .42; this.pattern = o.pattern || 'ripple'; this.palette = o.palette || ['#A39C90', '#7E776C'];
    const seed = o.seed || 11; this.R = rng(seed); this.R2 = rng(seed * 7 + 3);
    // table centroids (for audio grouping of added people)
    this.gcen = Array.from({ length: this.G }, () => [0, 0, 0]);
    o.seats.forEach(s => { const c = this.gcen[s.g]; c[0] += s.x; c[1] += s.y; c[2]++; }); this.gcen.forEach(c => { c[0] /= Math.max(1, c[2]); c[1] /= Math.max(1, c[2]); });
    const order = o.seats.map((s, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = (this.R() * (i + 1)) | 0; const t = order[i]; order[i] = order[j]; order[j] = t; }
    this.people = order.map(i => { const s = o.seats[i]; return { x: s.x, y: s.y, g: s.g, z: s.stand ? 1.6 : 1.2, stand: !!s.stand, talk: false, tt: this.R() * 3, Lw: 66, Lw0: 66, lvl: 40, loud: false, off: false, ph: this.R() * 6 }; });
    this.active = [];
    this.t = 0; this.Lbg = 45; this.Lbg0 = 45; this.RT = 1; this.RT0 = 1.5; this.A = 50; this.A0 = 30; this.rev = 1e4; this.rev0 = 1e4; this.T = [];
    this.tableQ = new Float64Array(this.G); this.tableQ0 = new Float64Array(this.G); this.tableN = new Uint8Array(this.G);
    this.hist = []; this.hT = 0; this.cycWin = []; this.cycAcc = 0; this.cycT = 0; this.cycRate = 0;
    this.comfort = 1; this.comfort0 = 1; this.phiCap = 75; this.E0 = 650; this.luxMin = 650; this.pw = 0; this.moved = 0; this.nMove = 0; this.ledW = 0;
    this.s = { L: 45, L0: 45, c: 1, c0: 1, rt: 1, rt0: 1.5, phi: 0 };
    this.build();
  }

  build() {
    const s = this.P.size, nx = Math.max(1, Math.floor(this.W / s + 1e-6)), ny = Math.max(1, Math.floor(this.D / s + 1e-6));
    this.nx = nx; this.ny = ny; this.ox = (this.W - nx * s) / 2; this.oy = (this.D - ny * s) / 2; this.mods = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) this.mods.push({
      i, j, k: j * nx + i, x: this.ox + (i + .5) * s, y: this.oy + (j + .5) * s, phi: 0, tgt: 0, tgtRaw: 0, pend: 0, pt: 0, lv: -1, M: NaN, heat: 0,
      raw: 45, read: 45, tru: 45, st: 'REST', flag: 'ok', lim: false, q: false, mv: false, cue: false, alive: true, stuck: false, cyc: 0, ls: 0, idle: 9, lux: 0, A: 0, dirty: true, f: 1, fo: 1, cap: 75, u: .5, flash: 0,
      dx: 0, dy: 0, bias: 0, ex: 0, exT: 0
    });
    // spatial pattern: every building draws its own field of big and small flowers (petal scale f)
    const cx = this.W / 2, cy = this.D / 2, pat = this.pattern;
    for (const m of this.mods) {
      const d = Math.hypot(m.x - cx, m.y - cy), dS = m.y; // dS: distance from the back wall (stage side)
      let u = pat === 'ripple' ? .5 + .5 * Math.cos(d * 1.35)
        : pat === 'wave' ? .5 + .5 * Math.sin(m.x * .78 + m.y * .55)
        : pat === 'radial' ? clamp(1 - dS / this.D, 0, 1) * .7 + .3 * (.5 + .5 * Math.cos(Math.atan2(m.y - 0, m.x - cx) * 6))
        : ((m.i + m.j) % 2 ? 1 : 0) * .75 + .25 * (.5 + .5 * Math.cos(d * 1.6));
      m.f = .78 + .44 * u; m.u = u;
    }
    for (const m of this.mods) m.nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => { const ii = m.i + a, jj = m.j + b; return ii >= 0 && jj >= 0 && ii < nx && jj < ny ? jj * nx + ii : -1; }).filter(k => k >= 0);
    this.version = (this.version || 0) + 1;
  }

  modAt(x, y) {
    if (!this.mods.length) return null; const s = this.P.size;
    const i = clamp(Math.floor((x - this.ox) / s), 0, this.nx - 1), j = clamp(Math.floor((y - this.oy) / s), 0, this.ny - 1);
    return this.mods[j * this.nx + i];
  }
  get nActive() { return this.active.length; }

  step(dt) {
    const P = this.P, V = this.V, R = this.R, ms = this.mods, ps = this.people, v2 = this.rule === 2;
    const occ = clamp(Math.round(V.occ), 0, ps.length); this.t += dt;
    const act = []; for (let k = 0; k < ps.length; k++) { const p = ps[k]; if (k < occ && !p.off) act.push(p); else p.talk = false; }
    for (const p of this.extra) act.push(p);
    this.active = act; const nP = act.length;
    const gc = new Uint8Array(this.G); for (const p of act) gc[p.g]++;
    // ABSORPTION (Sabine) — canopy room vs. identical hard room
    const fe = FELT[P.felt] || .8, s2 = P.size * P.size, sH = Math.sin(PHI_HARD * D2R);
    const A0 = this.Aroom + .45 * nP; let A = A0;
    for (const m of ms) { const sp = Math.sin(m.phi * D2R); m.fo = 1 + (m.f - 1) * clamp(sp / .94, 0, 1); const e = 1 + EXT * m.ex; m.A = s2 * fe * (.3 + 1.2 * sp / sH) * e * e * m.fo * m.fo; A += m.A; }
    this.A = A; this.A0 = A0; this.RT = .161 * this.Vol / A; this.RT0 = .161 * this.Vol / A0;
    // VOICES — Lombard: people react to the level of their own room
    const T = []; let Ws = 0, Ws0 = 0; const tq = this.tableQ, tq0 = this.tableQ0, tn = this.tableN; tq.fill(0); tq0.fill(0); tn.fill(0);
    const lomb = Math.min(12, .3 * Math.max(0, this.Lbg - 55)), lomb0 = Math.min(12, .3 * Math.max(0, this.Lbg0 - 55));
    for (const p of act) {
      p.tt -= dt;
      if (p.tt <= 0) { const pr = p.extra ? .85 : p.loud ? .95 : gc[p.g] > 1 ? V.act * .6 : V.act * .12; p.talk = R() < pr; p.tt = p.talk ? 1.5 + R() * 3.5 : (p.extra ? .4 + R() * .8 : .8 + R() * 2.5); }
      if (p.talk) {
        const m = this.modAt(p.x, p.y), cue = m && m.cue && !this.powerCut ? P.cue * 3 : 0;
        if (p.extra) { p.Lw = p.lev - cue; p.Lw0 = p.lev; }
        else { const base = 62 + 4 * V.act + (p.loud ? 8 : 0); p.Lw = clamp(base + lomb - cue, 55, 92); p.Lw0 = clamp(base + lomb0, 55, 92); }
        const q = 10 ** (p.Lw / 10), q0 = 10 ** (p.Lw0 / 10);
        T.push({ x: p.x, y: p.y, z: p.z, q, q0, p }); Ws += q; Ws0 += q0; if (!p.extra) { tq[p.g] += q; tq0[p.g] += q0; tn[p.g]++; }
      }
    }
    for (const e of this.ext) { const q = 10 ** (e.Lw / 10); T.push({ x: e.x, y: e.y, z: e.z, q, q0: q, p: null, user: true }); Ws += q; Ws0 += q; }
    const amb = 10 ** (AMB / 10), rev = Ws * 4 / A + amb, rev0 = Ws0 * 4 / A0 + amb;
    this.rev = rev; this.rev0 = rev0; this.T = T; this.Lbg = LOG(rev); this.Lbg0 = LOG(rev0);
    const hz = this.hubZ, sm = Math.min(1, dt * 2.5);
    // SENSE — level-only microphone in every hub (+ where the direct sound comes from)
    for (const m of ms) {
      let e = rev, vx = 0, vy = 0, dsum = 0;
      for (const t of T) {
        const dx = t.x - m.x, dy = t.y - m.y, dz = hz - t.z, w = t.q * K4 / (dx * dx + dy * dy + dz * dz); e += w;
        const h = Math.hypot(dx, dy); if (h > .15) { vx += dx / h * w; vy += dy / h * w; } dsum += w;
      }
      m.tru = LOG(e); m.raw = !m.alive ? NaN : m.stuck ? 96 : m.tru + (this.R2() - .5) * 1.2;
      const len = Math.hypot(vx, vy), bias = dsum > 0 ? (len / dsum) * (dsum / e) : 0;
      m.dx += ((len > 0 ? vx / len : 0) - m.dx) * sm; m.dy += ((len > 0 ? vy / len : 0) - m.dy) * sm; m.bias += (clamp(bias * 1.6, 0, 1) - m.bias) * sm;
    }
    // neighbour vote: dead or lying microphones are replaced by the neighbours' median
    for (const m of ms) {
      const nv = []; for (const k of m.nb) { const r = ms[k].raw; if (r === r) nv.push(r); }
      nv.sort((a, b) => a - b); const med = nv.length ? nv[nv.length >> 1] : NaN;
      if (m.raw !== m.raw) { m.flag = 'dead'; m.read = med; }
      else if (nv.length >= 2 && Math.abs(m.raw - med) > 15) { m.flag = 'conflict'; m.read = med; }
      else { m.flag = 'ok'; m.read = m.raw; }
    }
    // DECIDE — thresholds, hysteresis, memory, light cap
    const E0 = E_ELEC + V.day; this.E0 = E0;
    const Lx = P.hubLed ? LED_LUX : 0, den = .75 * E0 - Lx, covMax = den <= 0 ? 1 : (E0 - P.luxMin) / den; this.covMax = covMax;
    const sMax = Math.min(1, Math.sqrt(Math.max(0, covMax)) / .95);
    const pmax = Math.min(P.phiMax, PHI_HARD), phiCap = Math.min(pmax, Math.asin(sMax) / D2R); this.phiCap = phiCap;
    const h = v2 ? P.hyst / 2 : 0, tau = v2 ? P.tau : 0, att = v2 ? Math.min(P.attack, P.tau || P.attack) : 0;
    // reverberant background: what every module hears anyway. The excess above it says "a voice is right here".
    if (this.LrS === undefined) this.LrS = this.Lbg; else { const tc = this.Lbg > this.LrS ? Math.max(att, .3) : Math.max(tau, .3); this.LrS += (this.Lbg - this.LrS) * Math.min(1, dt / tc); }
    for (const m of ms) {
      if (m.read !== m.read) { m.st = 'REST'; m.tgtRaw = SAFE_PHI; m.tgt = Math.min(SAFE_PHI, phiCap * (m.f > 1 ? .9 : 1)); m.lim = false; m.cue = false; m.exT = 0; continue; }
      if (m.M !== m.M) m.M = m.read;
      // fast attack (a voice is noticed in ~1 s), slow release (the room is remembered for τ)
      if (tau > 0) { const tc = m.read > m.M ? att : tau; m.M += (m.read - m.M) * Math.min(1, dt / Math.max(.05, tc)); } else m.M = m.read;
      const L = m.M;
      if (v2) { if (L > P.T2) m.heat = Math.min(1, m.heat + dt / 25); else m.heat = Math.max(0, m.heat - dt / (40 + P.tau * 4)); } else m.heat = 0;
      let s = m.st;
      if (s === 'REST' && L > P.T1 + h) s = 'ABSORB';
      if (s === 'ABSORB') { if (L > P.T2 + h) s = 'HUSH'; else if (L < P.T1 - h) s = 'REST'; }
      else if (s === 'HUSH' && L < P.T2 - h) s = L < P.T1 - h ? 'REST' : 'ABSORB';
      const f = clamp((L - P.T1) / Math.max(1, P.T2 - P.T1), 0, 1);
      const x = clamp((L - this.LrS) / 3.5, 0, 1), xq = Math.round(x * 4) / 4; m.xs = xq;
      let t;
      if (v2) {
        if (s === 'ABSORB') { const NL = 4; if (m.lv < 0 || f < (m.lv - .2) / NL || f > (m.lv + 1.2) / NL) m.lv = clamp(Math.floor(f * NL), 0, NL - 1); } else m.lv = -1;
        t = s === 'REST' ? 0 : s === 'HUSH' ? pmax * (.72 + .28 * xq) : pmax * (.08 + .22 * (m.lv + .5) / 4 + .7 * xq);
        t = Math.min(pmax, t + P.antic * Math.round(m.heat * 2) / 2);
      } else t = s === 'REST' ? 0 : s === 'HUSH' ? pmax * (.72 + .28 * x) : pmax * (.08 + .22 * f + .7 * x);
      const ch = s !== m.st; if (ch) m.dirty = true; m.st = s;
      if (!v2 || ch) m.tgtRaw = t;
      else if (Math.abs(t - m.tgtRaw) > 4) { if (Math.abs(t - m.pend) <= 4) m.pt += dt; else { m.pend = t; m.pt = 0; } if (m.pt >= 2.5) { m.tgtRaw = t; m.pt = 0; } }
      else m.pt = 0;
      const capM = Math.min(pmax, Math.asin(Math.min(1, Math.sqrt(Math.max(0, covMax)) / .95 / m.f)) / D2R); m.cap = capM;
      m.lim = m.tgtRaw > capM + .01; m.tgt = Math.min(m.tgtRaw, capM); m.cue = s === 'HUSH';
      // outer leaf: extends with the local level (big flowers where it is loud, small where it is calm)
      m.exT = s === 'REST' ? 0 : s === 'HUSH' ? 1 : clamp(.08 + .62 * xq + .3 * f, 0, 1);
    }
    // RESPOND — motors queue under the power budget, biggest error first
    const nMove = this.powerCut ? 0 : Math.max(0, Math.floor((P.budget - P_STBY * ms.length) / P_MOVE)); let moved = 0, cyc = 0;
    if (this.powerCut) {
      for (const m of ms) { const e = SAFE_PHI - m.phi; m.phi += Math.sign(e) * Math.min(Math.abs(e), SPRING * dt); m.ex = Math.max(0, m.ex - dt * .4); m.cue = false; m.mv = false; m.q = false; }
    } else {
      const cand = []; for (const m of ms) { m.mv = false; const wasQ = m.q; m.q = false; if (wasQ) m.dirty = true; if (Math.abs(m.tgt - m.phi) > .5) cand.push(m); else m.idle += dt; }
      // local first: modules right above a voice jump the queue, then the biggest error
      cand.sort((a, b) => Math.abs(b.tgt - b.phi) * (1 + 3 * (b.xs || 0)) - Math.abs(a.tgt - a.phi) * (1 + 3 * (a.xs || 0)));
      for (let k = 0; k < cand.length; k++) {
        const m = cand[k];
        if (k < nMove) { const e = m.tgt - m.phi, sg = Math.sign(e); m.phi += sg * Math.min(Math.abs(e), P.speed * dt); m.mv = true; moved++; if (m.idle > .6 || sg !== m.ls) { m.cyc++; cyc++; } m.ls = sg; m.idle = 0; }
        else { m.q = Math.abs(m.tgt - m.phi) > 2; if (m.q) m.dirty = true; m.idle += dt; }
      }
      // leaf extension, limited so the desk below keeps its light floor
      for (const m of ms) {
        const sp = .95 * Math.sin(m.phi * D2R) * m.fo, exMax = sp > .01 ? clamp((Math.sqrt(Math.max(0, covMax)) / sp - 1) / EXT, 0, 1) : 1;
        const tg = Math.min(m.exT, exMax), d = tg - m.ex; m.ex += Math.sign(d) * Math.min(Math.abs(d), .45 * dt);
      }
    }
    this.moved = moved; this.nMove = nMove; this.pw = this.powerCut ? 0 : P_STBY * ms.length + moved * P_MOVE;
    let lm = 1e9, lw = 0;
    for (const m of ms) { const e = 1 + EXT * m.ex, c = Math.min(1, (.95 * Math.sin(m.phi * D2R) * e * m.fo) ** 2); m.lux = E0 * (1 - .75 * c) + Lx * c; lw += Lx ? LED_W * c : 0; if (m.lux < lm) lm = m.lux; }
    this.luxMin = ms.length ? lm : E0; this.ledW = lw;
    // COMFORT at every person — canopy room and hard room, same talkers
    let ok = 0, ok0 = 0;
    for (const p of act) {
      let e = rev, e0 = rev0;
      for (const t of T) { if (t.p === p) continue; const dx = t.x - p.x, dy = t.y - p.y, d = K4 / Math.max(.36, dx * dx + dy * dy); e += t.q * d; e0 += t.q0 * d; }
      p.lvl = LOG(e); if (p.lvl <= P.comfort) ok++; if (LOG(e0) <= P.comfort) ok0++;
    }
    this.comfort = nP ? ok / nP : 1; this.comfort0 = nP ? ok0 / nP : 1;
    // smoothed display values + history
    const a = Math.min(1, dt / 1.5), S = this.s;
    let ph = 0; for (const m of ms) ph += m.phi; ph /= Math.max(1, ms.length);
    S.L += (this.Lbg - S.L) * a; S.L0 += (this.Lbg0 - S.L0) * a; S.c += (this.comfort - S.c) * a; S.c0 += (this.comfort0 - S.c0) * a;
    S.rt += (this.RT - S.rt) * a; S.rt0 += (this.RT0 - S.rt0) * a; S.phi = ph;
    this.hT += dt; if (this.hT >= .5) { this.hT = 0; this.hist.push({ a: this.Lbg, b: this.Lbg0 }); if (this.hist.length > 120) this.hist.shift(); }
    this.cycAcc += cyc; this.cycT += dt;
    if (this.cycT >= 1) { this.cycWin.push(this.cycAcc); if (this.cycWin.length > 60) this.cycWin.shift(); this.cycAcc = 0; this.cycT = 0; const sum = this.cycWin.reduce((x, y) => x + y, 0); this.cycRate = ms.length ? sum / ms.length / this.cycWin.length * 3600 : 0; }
  }

  dstate(m) { return this.powerCut ? 'SAFE' : m.flag !== 'ok' ? 'FALLBACK' : m.q ? 'QUEUED' : m.lim ? 'LIGHT' : m.st; }

  gstate() {
    const ms = this.mods, n = Math.max(1, ms.length), c = { REST: 0, ABSORB: 0, HUSH: 0, LIGHT: 0, QUEUED: 0, FALLBACK: 0, SAFE: 0 };
    for (const m of ms) c[this.dstate(m)]++;
    const ph = this.s.phi, user = this.ext.length > 0; let k, d, col;
    if (this.powerCut) { k = 'SAFE MODE'; d = 'Power lost. Return springs bring every petal to a 30° half-bloom, no motor needed.'; col = '#F0F0F0'; }
    else if (c.FALLBACK / n > .02) { k = 'RECOVERY'; d = `${c.FALLBACK} modules distrust their own microphone and use their neighbours' median.`; col = '#FF5046'; }
    else if (this.nActive === 0 && !user && c.ABSORB + c.HUSH === 0) { k = 'IDLE'; d = 'Nobody is talking. Petals rest closed; full light reaches the desks. Add a person, or speak.'; col = '#8C98AA'; }
    else if (this.Lbg > this.P.T2 + 3 && ph > .85 * this.phiCap) { k = 'AT CAPACITY'; d = 'Fully bloomed and still loud. The amber glow asks the room to soften.'; col = '#FF5A36'; }
    else if (c.LIGHT / n > .25) { k = 'LIGHT-LIMITED'; d = `Desks would drop below ${this.P.luxMin} lux, so bloom is capped at ${this.phiCap.toFixed(0)}°.`; col = '#5B8DEF'; }
    else if (c.HUSH / n > .2) { k = 'HUSH'; d = 'Loud zones are fully bloomed and glow amber as a cue.'; col = '#F2A541'; }
    else if (c.ABSORB + c.HUSH + c.LIGHT > 0) { k = 'ABSORB'; d = 'Flowers open only above the voices: petals lean towards the talker, leaves extend where it is loudest.'; col = '#4EBE96'; }
    else { k = 'LISTENING'; d = 'Voices are below the quiet threshold. The canopy waits.'; col = '#8C98AA'; }
    return { k, d, c, ph, col };
  }

  // ---- people tools (test the canopy anywhere)
  nearestGroup(x, y) { let bi = 0, bd = 1e9; this.gcen.forEach((c, i) => { const d = Math.hypot(c[0] - x, c[1] - y); if (d < bd) { bd = d; bi = i; } }); return bi; }
  addPerson(x, y, lev = 72, loud = false) {
    if (this.extra.length >= MAX_EXTRA) return false;
    x = clamp(x, .3, this.W - .3); y = clamp(y, .3, this.D - .3);
    this.extra.push({ x, y, g: this.nearestGroup(x, y), z: 1.6, stand: true, talk: true, tt: 1 + this.R() * 2, Lw: lev, Lw0: lev, lev, lvl: 40, loud, extra: true, ph: this.R() * 6 });
    return true;
  }
  removeNear(x, y, r = .9) {
    let best = null, bd = r;
    for (const p of this.active) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (!best) return false;
    if (best.extra) this.extra.splice(this.extra.indexOf(best), 1); else { best.off = true; best.talk = false; }
    return true;
  }
  removePerson(p) { if (!p) return false; if (p.extra) { const i = this.extra.indexOf(p); if (i >= 0) this.extra.splice(i, 1); } else { p.off = true; p.talk = false; } return true; }
  empty() { this.V.occ = 0; this.extra = []; this.people.forEach(p => { p.off = false; p.loud = false; }); }
  refill() { this.V.occ = this.V0.occ; this.V.act = this.V0.act; this.extra = []; this.people.forEach(p => p.off = false); }

  // failure / scenario tools
  breakSensors(frac = .25, seed = 99) { const R = rng(seed); this.mods.forEach(m => { if (R() < frac) { m.alive = false; m.dirty = true; } }); const al = this.mods.filter(m => m.alive); for (let i = 0; i < 2 && al.length; i++) al[(al.length * (.3 + .4 * i)) | 0].stuck = true; }
  repair() { this.mods.forEach(m => { m.alive = true; m.stuck = false; m.dirty = true; }); }
  broken() { return this.mods.some(m => !m.alive || m.stuck); }
  setLoudTable(g, on) { this.people.forEach(p => { if (p.g === g) p.loud = on; }); }
  loudTable(g) { return this.people.some(p => p.g === g && p.loud); }
}
