// Procedural spatial sound. Every table in the building you stand in becomes a synthesized
// murmur (voiced formants + breath noise) placed in 3D with HRTF. A reverb whose length and
// level follow the canopy's live RT60 makes the effect of the petals audible:
// bloom → more felt → shorter, quieter tail. "Listen A/B" swaps to the same room without canopy.
// The microphone is analysed for level only — nothing is recorded or played back.
import * as THREE from 'three';
import { clamp } from './util.js?v=3';

function noiseBuffer(ctx, secs, brown = false) {
  const n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; }
    else { b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * .1848) * .18; }
  }
  return b;
}
function impulse(ctx, rt) {
  const len = Math.floor(ctx.sampleRate * Math.min(3.5, rt * 1.3)), b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate, env = Math.exp(-6.91 * t / rt); const w = Math.random() * 2 - 1; lp += (w - lp) * (0.25 + .7 * Math.exp(-t * 3)); d[i] = lp * env * (i < 40 ? i / 40 : 1); }
  }
  return b;
}

export class AudioEngine {
  constructor(listener) {
    this.listener = listener; const c = this.ctx = listener.context;
    this.master = c.createGain(); this.master.gain.value = .9; this.master.connect(listener.getInput());
    this.noise = noiseBuffer(c, 4); this.brown = noiseBuffer(c, 6, true);
    // reverb: a long "hard room" tail and a short "felt" tail, cross-faded by the live RT60
    this.wetBus = c.createGain(); this.wetOut = c.createGain(); this.wetOut.gain.value = 0; this.wetOut.connect(this.master);
    this.cvH = c.createConvolver(); this.cvH.buffer = impulse(c, 2.3); this.cvS = c.createConvolver(); this.cvS.buffer = impulse(c, .55);
    this.xH = c.createGain(); this.xS = c.createGain();
    this.wetBus.connect(this.xH).connect(this.cvH).connect(this.wetOut); this.wetBus.connect(this.xS).connect(this.cvS).connect(this.wetOut);
    // wind outside
    const wind = c.createBufferSource(); wind.buffer = this.brown; wind.loop = true;
    const wlp = c.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 500;
    this.windG = c.createGain(); this.windG.gain.value = 0; wind.connect(wlp).connect(this.windG).connect(this.master); wind.start();
    // motor whir (stepper hum when many petals move)
    const m1 = c.createOscillator(); m1.type = 'sawtooth'; m1.frequency.value = 96; const m2 = c.createOscillator(); m2.type = 'square'; m2.frequency.value = 192.5;
    const mlp = c.createBiquadFilter(); mlp.type = 'lowpass'; mlp.frequency.value = 520; this.motorG = c.createGain(); this.motorG.gain.value = 0;
    m1.connect(mlp); m2.connect(mlp); mlp.connect(this.motorG).connect(this.master); m1.start(); m2.start();
    this.voices = []; this.xv = new Map(); this.active = null; this.nextBird = 0; this.mic = null; this.micDb = 0;
    let mo = 94; try { mo = +(localStorage.getItem('hush.micOffset') || 94); } catch (e) { } this.micOffset = mo;
  }
  resume() { if (this.ctx.state !== 'running') this.ctx.resume(); }

  _voice(pos) {
    const c = this.ctx, v = { pos };
    v.src = c.createBufferSource(); v.src.buffer = this.noise; v.src.loop = true;
    v.osc = c.createOscillator(); v.osc.type = 'sawtooth'; v.f0 = 105 + Math.random() * 110; v.osc.frequency.value = v.f0;
    const ng = c.createGain(); ng.gain.value = .55; const og = c.createGain(); og.gain.value = .22;
    v.f1 = c.createBiquadFilter(); v.f1.type = 'bandpass'; v.f1.Q.value = 4; v.f1.frequency.value = 500;
    v.f2 = c.createBiquadFilter(); v.f2.type = 'bandpass'; v.f2.Q.value = 6; v.f2.frequency.value = 1500;
    const f2g = c.createGain(); f2g.gain.value = .6;
    v.syl = c.createGain(); v.syl.gain.value = 0; v.lvl = c.createGain(); v.lvl.gain.value = 0;
    v.lp = c.createBiquadFilter(); v.lp.type = 'lowpass'; v.lp.frequency.value = 3200;
    v.src.connect(ng); v.osc.connect(og); ng.connect(v.f1); og.connect(v.f1); ng.connect(v.f2); og.connect(v.f2);
    v.f1.connect(v.syl); v.f2.connect(f2g).connect(v.syl); v.syl.connect(v.lp).connect(v.lvl);
    v.pan = c.createPanner(); Object.assign(v.pan, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1.6, rolloffFactor: 1.1, maxDistance: 60 });
    v.pan.positionX.value = pos.x; v.pan.positionY.value = pos.y; v.pan.positionZ.value = pos.z;
    v.lvl.connect(v.pan).connect(this.master); v.lvl.connect(this.wetBus);
    v.src.start(0, Math.random() * 3.5); v.osc.start(); v.next = 0;
    return v;
  }
  _kill(v) { v.lvl.gain.setTargetAtTime(0, this.ctx.currentTime, .1); setTimeout(() => { try { v.src.stop(); v.osc.stop(); v.lvl.disconnect(); v.pan.disconnect(); } catch (e) { } }, 700); }
  _syllables(v, n, now) {
    if (!n) { v.syl.gain.setTargetAtTime(0, now, .12); v.next = now; return; }
    const floor = n > 1 ? Math.min(.6, .2 * (n - 1)) : .02;
    while (v.next < now + .18) {
      const t = Math.max(v.next, now + .01), R = Math.random, dur = .08 + .17 * R();
      v.syl.gain.setTargetAtTime(.45 + .55 * R(), t, .014); v.syl.gain.setTargetAtTime(floor, t + dur, .04);
      v.f1.frequency.setTargetAtTime(280 + 560 * R(), t, .03); v.f2.frequency.setTargetAtTime(900 + 1500 * R(), t, .03);
      v.osc.frequency.setTargetAtTime(v.f0 * (.85 + .35 * R()), t, .05);
      v.next = t + dur + .03 + .12 * R() + (R() < .07 ? .4 : 0);
    }
  }
  setActive(b) {
    if (b === this.active) return; const c = this.ctx, now = c.currentTime;
    for (const v of [...this.voices, ...this.xv.values()]) this._kill(v);
    this.voices = []; this.xv.clear(); this.active = b;
    if (b) { b.group.updateMatrixWorld(true); this.voices = b.tableLocal.map(p => this._voice(p.clone().applyMatrix4(b.group.matrixWorld))); }
  }
  /**
   * st: {building|null, listenOff, inside, mode, walk}
   */
  update(dt, st) {
    const c = this.ctx; if (c.state !== 'running') return; const now = c.currentTime, b = this.active;
    if (b) {
      const r = b.room, off = st.listenOff, Q = off ? r.tableQ0 : r.tableQ, A = off ? r.A0 : r.A, RT = off ? r.RT0 : r.RT;
      const near = st.inside ? 1 : .35;
      this.voices.forEach((v, g) => {
        const n = r.tableN[g], amp = n ? clamp(Math.sqrt(Q[g] / 1e7) * .34, 0, 1.25) * near : 0;
        v.lvl.gain.setTargetAtTime(amp, now, .25);
        this._syllables(v, n, now);
      });
      // people placed by the visitor: one spatial voice each, at their position
      const seen = new Set();
      for (const p of r.extra) {
        seen.add(p); let v = this.xv.get(p);
        if (!v && this.xv.size >= 12) continue; // keep HRTF voices affordable on Quest
        if (!v) { const w = new THREE.Vector3(p.x - b.W / 2, 1.6, p.y - b.D / 2).applyMatrix4(b.group.matrixWorld); v = this._voice(w); v.f0 = 95 + Math.random() * 140; this.xv.set(p, v); }
        const q = 10 ** ((off ? p.Lw0 : p.Lw) / 10), amp = p.talk ? clamp(Math.sqrt(q / 1e7) * .34, 0, 1.4) * near : 0;
        v.lvl.gain.setTargetAtTime(amp, now, .15); this._syllables(v, p.talk ? 1 : 0, now);
      }
      for (const [p, v] of this.xv) if (!seen.has(p)) { this._kill(v); this.xv.delete(p); }
      const x = clamp((RT - .6) / 1.5, 0, 1);
      this.xH.gain.setTargetAtTime(x, now, .3); this.xS.gain.setTargetAtTime(1 - x, now, .3);
      this.wetOut.gain.setTargetAtTime(.62 * Math.sqrt(r.A0 / A) * near, now, .3);
      this.motorG.gain.setTargetAtTime(off || !st.inside ? 0 : Math.min(.045, r.moved * .0025), now, .2);
    } else { this.wetOut.gain.setTargetAtTime(0, now, .3); this.motorG.gain.setTargetAtTime(0, now, .2); }
    this.windG.gain.setTargetAtTime(st.mode === 'walk' ? (st.inside ? .006 : .05) : 0, now, .6);
    // birds outside
    if (st.mode === 'walk' && !st.inside && now > this.nextBird) { this.nextBird = now + 3 + Math.random() * 6; this.bird(); }
    if (this.mic) this._micLevel();
  }
  bird() {
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(); p.pan.value = Math.random() * 1.6 - .8;
    o.type = 'sine'; const f = 2600 + Math.random() * 1800; g.gain.value = 0;
    const notes = 2 + (Math.random() * 3 | 0);
    for (let i = 0; i < notes; i++) { const tt = t + i * .14; o.frequency.setValueAtTime(f, tt); o.frequency.exponentialRampToValueAtTime(f * 1.35, tt + .08); g.gain.setTargetAtTime(.022, tt, .005); g.gain.setTargetAtTime(0, tt + .07, .02); }
    o.connect(g).connect(p).connect(this.master); o.start(t); o.stop(t + notes * .14 + .3);
  }
  blip(hi = 1) {
    const c = this.ctx; if (c.state !== 'running') return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(660 * hi, t); o.frequency.exponentialRampToValueAtTime(990 * hi, t + .06);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.08, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + .14);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + .16);
  }
  whoosh() {
    const c = this.ctx; if (c.state !== 'running') return; const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2400, t + .45);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.18, t + .15); g.gain.exponentialRampToValueAtTime(.0001, t + .6);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + .7);
  }

  // ---- microphone: level only
  async enableMic() {
    if (this.mic) return true;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const src = this.ctx.createMediaStreamSource(stream), an = this.ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
    this.mic = { stream, src, an, buf: new Float32Array(an.fftSize) }; this.micDb = 40; return true;
  }
  disableMic() { if (!this.mic) return; this.mic.stream.getTracks().forEach(t => t.stop()); try { this.mic.src.disconnect(); } catch (e) { } this.mic = null; this.micDb = 0; }
  _micLevel() {
    const m = this.mic; m.an.getFloatTimeDomainData(m.buf); let q = 0; for (let i = 0; i < m.buf.length; i++) q += m.buf[i] * m.buf[i];
    const raw = 20 * Math.log10(Math.sqrt(q / m.buf.length) + 1e-9); m.rawDb = raw;
    // envelope: instant attack, 0.6 s hold, then ~14 dB/s release — so pauses between words don't drop the voice
    const now = performance.now(), dt = Math.min(.2, (now - (this._lt || now)) / 1000); this._lt = now;
    const spl = clamp(raw + this.micOffset, 30, 100);
    if (spl >= this.micDb) { this.micDb = spl; this._hold = .6; } else if ((this._hold -= dt) <= 0) this.micDb = Math.max(spl, this.micDb - 14 * dt);
    this.micNow = spl;
  }
  // treat the current room tone as ~40 dB
  calibrate(ms = 1400) {
    return new Promise(res => {
      if (!this.mic) return res(false); const vals = [], t0 = performance.now();
      const tick = () => { this._micLevel(); vals.push(this.mic.rawDb); if (performance.now() - t0 < ms) setTimeout(tick, 30); else { vals.sort((a, b) => a - b); this.micOffset = clamp(40 - vals[vals.length >> 1], 70, 125); this.micDb = 40; try { localStorage.setItem('hush.micOffset', this.micOffset); } catch (e) { } res(true); } };
      tick();
    });
  }
}
