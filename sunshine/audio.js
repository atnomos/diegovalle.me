// Procedural audio. No files. Effects are synthesised into buffers at start; music is rendered in a
// Web Worker so the intro never stutters. Everything runs through one slow-motion stage: when game
// time slows, effects and music drop in pitch and speed together and the top end rolls off.

import { settings, onSettingsChange } from "./settings.js";
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ======================= music (self-contained: runs inside a Worker) =======================
function musicWorker() {
  const TAU = Math.PI * 2;
  let seed = 1337;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const gains = pan => [Math.cos((pan + 1) * Math.PI / 4), Math.sin((pan + 1) * Math.PI / 4)];

  function Track(sr, bpm, bars, tail) {
    const beat = 60 / bpm, dur = beat * 4 * bars, N = Math.floor((dur + tail) * sr);
    return { sr, beat, bar: beat * 4, dur, N, L: new Float32Array(N), R: new Float32Array(N) };
  }

  // detuned saw pad, dark low-pass, slow swell
  function pad(T, start, dur, notes, amp, cut, atk = 1.1) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor((dur + 1.6) * sr), a = 1 - Math.exp(-TAU * cut / sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = ch ? T.R : T.L, det = ch ? [1.007, 0.9965] : [0.993, 1.0035];
      const ph = notes.flatMap(() => [rand(), rand()]);
      let y1 = 0, y2 = 0;
      for (let i = 0; i < n && s0 + i < T.N; i++) {
        const t = i / sr; let x = 0, k = 0;
        for (const m of notes) { const f = mtof(m); for (let d = 0; d < 2; d++) { ph[k] += f * det[d] / sr; ph[k] -= Math.floor(ph[k]); x += 2 * ph[k] - 1; k++; } }
        y1 += a * (x - y1); y2 += a * (y1 - y2);
        const env = Math.min(1, t / atk) * (t < dur ? 1 : Math.exp(-(t - dur) * 3));
        out[s0 + i] += y2 * env * amp / notes.length;
      }
    }
  }
  // saw + sub sine through a closing filter; dec sets how fast it dies (low = drone)
  function bass(T, start, dur, m, amp, open, dec, pan) {
    const sr = T.sr, f = mtof(m), s0 = Math.floor(start * sr), n = Math.floor((dur + 0.2) * sr), g = gains(pan || 0);
    let ph = 0, y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; ph += f / sr; ph -= Math.floor(ph);
      const x = (2 * ph - 1) * 0.5 + Math.sin(TAU * ph) * 0.95;
      const fc = 110 + open * Math.exp(-t * 9), a = 1 - Math.exp(-TAU * fc / sr);
      y += a * (x - y);
      const env = Math.min(1, t / 0.006) * (t < dur ? Math.exp(-t * dec) : Math.exp(-dec * dur - (t - dur) * 30));
      const v = y * env * amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  function kick(T, start, amp) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(0.4 * sr); let ph = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; ph += (42 + 120 * Math.exp(-t * 26)) / sr;
      const v = (Math.sin(TAU * ph) * Math.exp(-t * 8) + (i < 80 ? (rand() * 2 - 1) * (1 - i / 80) * 0.35 : 0)) * amp;
      T.L[s0 + i] += v; T.R[s0 + i] += v;
    }
  }
  function hat(T, start, amp, open, pan) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor((open ? 0.28 : 0.07) * sr), g = gains(pan || 0); let y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const x = rand() * 2 - 1; y += 0.35 * (x - y);
      const v = (x - y) * Math.exp(-(i / sr) * (open ? 16 : 75)) * amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  function snare(T, start, amp) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(0.32 * sr); let y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr, x = rand() * 2 - 1; y += 0.12 * (x - y);
      const v = ((x - y) * Math.exp(-t * 17) + Math.sin(TAU * 185 * t) * Math.exp(-t * 28) * 0.6) * amp;
      T.L[s0 + i] += v; T.R[s0 + i] += v;
    }
  }
  // Karplus-Strong string: the spy-guitar voice
  function pluck(T, start, m, amp, pan, decay) {
    const sr = T.sr, f = mtof(m), len = Math.max(2, Math.round(sr / f)), buf = new Float32Array(len), s0 = Math.floor(start * sr), n = Math.floor(2.4 * sr), g = gains(pan);
    for (let i = 0; i < len; i++) buf[i] = rand() * 2 - 1;
    for (let k = 0; k < 2; k++) for (let i = 0; i < len; i++) buf[i] = (buf[i] + buf[(i + 1) % len]) * 0.5;
    let p = 0, y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const x = buf[p], nx = buf[(p + 1) % len]; buf[p] = decay * 0.5 * (x + nx); p = (p + 1) % len;
      y += 0.55 * (x - y);
      const v = y * amp * 1.8 * (0.82 + 0.18 * Math.sin(TAU * 6.5 * i / sr)) * Math.min(1, i / 60);
      T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  // detuned-saw lead with a closing filter: the synthwave voice
  function synth(T, start, m, dur, amp, pan, bright) {
    const sr = T.sr, f = mtof(m), s0 = Math.floor(start * sr), n = Math.floor((dur + 0.25) * sr), g = gains(pan || 0), a = 1 - Math.exp(-TAU * (bright || 2600) / sr);
    let p1 = 0, p2 = 0, y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; p1 += f * 0.997 / sr; p2 += f * 1.004 / sr; p1 -= Math.floor(p1); p2 -= Math.floor(p2);
      y += a * ((2 * p1 - 1) + (2 * p2 - 1) - y) * (0.4 + 0.6 * Math.exp(-t * 7));
      const v = y * Math.min(1, t / 0.004) * (t < dur ? 1 : Math.exp(-(t - dur) * 25)) * Math.exp(-t * 2.2) * amp;
      T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  // bit-crushed square blip with a quick pitch drop: the digital voice
  function blip(T, start, m, amp, pan) {
    const sr = T.sr, f = mtof(m), s0 = Math.floor(start * sr), n = Math.floor(0.14 * sr), g = gains(pan || 0); let ph = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; ph += f * (1 + 0.25 * Math.exp(-t * 60)) / sr; ph -= Math.floor(ph);
      const x = Math.round((ph < 0.5 ? 1 : -1) * 0.6 * 4) / 4 + Math.round(Math.sin(TAU * ph) * 3) / 6;
      const v = x * Math.exp(-t * 26) * Math.min(1, t / 0.002) * amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  function tick(T, start, amp, pan) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(0.04 * sr), g = gains(pan || 0);
    for (let i = 0; i < n && s0 + i < T.N; i++) { const t = i / sr, v = Math.sin(TAU * 2400 * t) * Math.exp(-t * 220) * amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1]; }
  }
  function bell(T, start, m, amp, pan) {
    const sr = T.sr, f = mtof(m), s0 = Math.floor(start * sr), n = Math.floor(4 * sr), g = gains(pan || 0), rs = [1, 2.76, 5.4];
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; let v = 0;
      for (const r of rs) v += Math.sin(TAU * f * r * t) * Math.exp(-t * (1.1 + r * 0.4)) / r;
      v *= amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  function wash(T, start, dur, amp) {   // distant rain
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(dur * sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = ch ? T.R : T.L; let y1 = 0, y2 = 0;
      for (let i = 0; i < n && s0 + i < T.N; i++) {
        const x = rand() * 2 - 1; y1 += 0.25 * (x - y1); y2 += 0.02 * (y1 - y2);
        out[s0 + i] += (y1 - y2) * amp * (0.6 + 0.4 * Math.sin(TAU * i / sr / 6.5 + ch));
      }
    }
  }
  function riser(T, start, dur, amp, note) {   // `note` (Hz) holds the tone under the noise on one pitch, so a rise never leaves the key
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(dur * sr); let y = 0, z = 0, ph = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const k = i / n, a = 1 - Math.exp(-TAU * (300 + 6000 * k * k) / sr), x = rand() * 2 - 1;
      y += a * (x - y); z += 0.02 * (y - z); ph += (note || 80 + 320 * k) / sr;
      const v = ((y - z) * k * k + Math.sin(TAU * ph) * 0.25 * k) * amp; T.L[s0 + i] += v; T.R[s0 + i] += v;
    }
  }
  function thump(T, start, amp, f) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(0.3 * sr); let ph = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) { const t = i / sr; ph += f * (1 + 0.9 * Math.exp(-t * 30)) / sr; const v = Math.sin(TAU * ph) * Math.exp(-t * 14) * amp; T.L[s0 + i] += v; T.R[s0 + i] += v; }
  }
  const heart = (T, start, amp) => { thump(T, start, amp, 52); thump(T, start + 0.3, amp * 0.6, 46); };


  // ---- the big film-score voices ----
  // low brass: a stack of detuned saws, the filter opening with the swell (atk) and closing as it dies. Zimmer's horn section.
  function brass(T, start, dur, notes, amp, atk, open, pan) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor((dur + 1.6) * sr), g = gains(pan || 0), ph = notes.flatMap(() => [rand(), rand(), rand()]);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr, rel = t < dur ? 1 : Math.exp(-(t - dur) * 2.2), env = Math.min(1, t / atk) * rel;
      const fc = 140 + open * Math.min(1, t / (atk * 1.5)) * rel, a = 1 - Math.exp(-TAU * fc / sr);
      let x = 0, k = 0;
      for (const m of notes) { const f = mtof(m) * (1 + 0.0035 * Math.sin(TAU * 4.6 * t)); for (const d of [0.9955, 1, 1.0045]) { ph[k] += f * d / sr; ph[k] -= Math.floor(ph[k]); x += 2 * ph[k] - 1; k++; } }
      x = x / (notes.length * 3) * 1.8; y1 += a * (x - y1); y2 += a * (y1 - y2);
      const v = Math.tanh(y2 * 2) * env * amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  // the BRAAM: a huge low brass chord with a sub under it and a slap of noise
  function braam(T, start, m, amp) { brass(T, start, 2.2, [m, m + 7, m + 12], amp, 0.035, 2600); bass(T, start, 2.6, m, amp * 0.9, 50, 0.45, 0); thump(T, start, amp * 0.7, 40); }
  // taiko: a deep drum, the skin's pitch falling, a soft slap on top
  function taiko(T, start, amp, pan) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(0.9 * sr), g = gains(pan || 0); let ph = 0, y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; ph += (44 + 52 * Math.exp(-t * 12)) / sr; y += 0.18 * ((rand() * 2 - 1) - y);
      const v = (Math.sin(TAU * ph) * Math.exp(-t * 4.2) + y * Math.exp(-t * 22) * 0.6) * Math.min(1, t / 0.002) * amp; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  // a bowed low string that slides between two notes (m0 to m1) with a slow vibrato: the cello that never settles
  function glide(T, start, dur, m0, m1, amp, cut, pan) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor((dur + 1.2) * sr), g = gains(pan || 0), a = 1 - Math.exp(-TAU * (cut || 900) / sr); let p1 = 0, p2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr, k = Math.min(1, t / dur), m = m0 + (m1 - m0) * k * k * (3 - 2 * k), f = mtof(m) * (1 + 0.006 * Math.sin(TAU * 5.2 * t) * Math.min(1, t / 1.5));
      p1 += f * 0.997 / sr; p2 += f * 1.003 / sr; p1 -= Math.floor(p1); p2 -= Math.floor(p2);
      y1 += a * ((2 * p1 - 1) + (2 * p2 - 1) - y1); y2 += a * (y1 - y2);
      const env = Math.min(1, t / 1.4) * (t < dur ? 1 : Math.exp(-(t - dur) * 2.5)), v = y2 * env * amp * 0.5; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }

  // an orchestral string section: five detuned saws per note per side, a drifting chorus, vibrato that arrives with the bow, a slow swell
  function strings(T, start, dur, notes, amp, atk, cut, pan) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor((dur + 2) * sr), gp = gains(pan || 0), a = 1 - Math.exp(-TAU * (cut || 3000) / sr), V = 5;
    for (let ch = 0; ch < 2; ch++) {
      const out = ch ? T.R : T.L, ph = notes.flatMap(() => Array.from({ length: V }, () => rand())), vp = notes.flatMap(() => Array.from({ length: V }, () => rand() * TAU));
      let y1 = 0, y2 = 0;
      for (let i = 0; i < n && s0 + i < T.N; i++) {
        const t = i / sr, bow = Math.min(1, t / 1.6); let x = 0, k = 0;
        for (const m of notes) { const f = mtof(m); for (let v = 0; v < V; v++) { const d = 1 + (v - 2 + (ch ? 0.4 : -0.4)) * 0.0042 + 0.0045 * bow * Math.sin(TAU * 5.3 * t + vp[k]) + 0.0012 * Math.sin(TAU * 0.31 * t + vp[k] * 2); ph[k] += f * d / sr; ph[k] -= Math.floor(ph[k]); x += 2 * ph[k] - 1; k++; } }
        x /= notes.length * V * 0.55; y1 += a * (x - y1); y2 += a * (y1 - y2);
        const env = Math.min(1, t / atk) * (0.8 + 0.2 * Math.min(1, t / Math.max(0.5, dur * 0.6))) * (t < dur ? 1 : Math.exp(-(t - dur) * 2.1));
        out[s0 + i] += y2 * env * amp * (ch ? gp[1] : gp[0]) * 1.4;
      }
    }
  }
  // a soft concert piano: a few decaying partials and a hammer tick; low notes ring longer
  function piano(T, start, m, amp, pan) {
    const sr = T.sr, f = mtof(m), s0 = Math.floor(start * sr), n = Math.floor(4 * sr), g = gains(pan || 0), ring = 1 + Math.max(0, 69 - m) / 55;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr, d = 1 / ring;
      let v = Math.sin(TAU * f * t) * Math.exp(-t * 1.25 * d) + 0.42 * Math.sin(TAU * 2 * f * t + 0.4) * Math.exp(-t * 2.3 * d) + 0.2 * Math.sin(TAU * 3.003 * f * t) * Math.exp(-t * 3.4 * d) + 0.08 * Math.sin(TAU * 4.01 * f * t) * Math.exp(-t * 5.4 * d);
      v = (v * Math.min(1, t / 0.004) + (i < 70 ? (rand() * 2 - 1) * 0.1 * (1 - i / 70) : 0)) * amp;
      T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  // a short, hard string stab: the staccato ostinato that drives the big action cues
  function stab(T, start, m, amp, pan, len) {
    const sr = T.sr, f = mtof(m), s0 = Math.floor(start * sr), n = Math.floor(((len || 0.1) + 0.14) * sr), g = gains(pan || 0);
    let p1 = rand(), p2 = rand(), p3 = rand(), y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; p1 += f * 0.996 / sr; p2 += f / sr; p3 += f * 1.004 / sr; p1 -= Math.floor(p1); p2 -= Math.floor(p2); p3 -= Math.floor(p3);
      const fc = 500 + 3800 * Math.exp(-t * 28), a = 1 - Math.exp(-TAU * fc / sr); y += a * ((2 * p1 - 1) + (2 * p2 - 1) + (2 * p3 - 1) - y);
      const v = y * Math.min(1, t / 0.003) * Math.exp(-t * (10 / (len || 0.1))) * amp * 0.5; T.L[s0 + i] += v * g[0]; T.R[s0 + i] += v * g[1];
    }
  }
  // a drum roll that swells: taiko hits in quickening succession
  function roll(T, start, dur, amp) { const n = Math.floor(dur / 0.075); for (let k = 0; k < n; k++) taiko(T, start + k * 0.075, amp * (0.2 + 0.8 * k / n), k % 2 ? 0.2 : -0.2); }
  // shape the energy of a stretch of the track: a straight-line gain between g0 and g1
  function dyn(T, start, dur, g0, g1) { const s0 = Math.floor(start * T.sr), n = Math.floor(dur * T.sr); for (let i = 0; i < n && s0 + i < T.N; i++) { const g = g0 + (g1 - g0) * i / n; T.L[s0 + i] *= g; T.R[s0 + i] *= g; } }
  // one melody line: [bar, beat, midi, beats] rows played by a horn (an octave doubled) or a cello
  function theme(T, rows, who, amp, shift, pan) {
    for (const [bi, bt, m, len] of rows) {
      const s = (bi * 4 + bt) * T.beat, d = len * T.beat * 0.97;
      if (who === "horn") brass(T, s, d, [m + shift, m + shift + 12], amp, 0.12, 1700, pan || 0);
      else strings(T, s, d, [m + shift], amp, 0.25, 2400, pan || 0);
    }
  }

  function reverb(T, wet) {
    const sc = T.sr / 44100, mk = ls => ls.map(l => ({ b: new Float32Array(Math.floor(l * sc)), i: 0, s: 0 }));
    const cl = mk([1557, 1617, 1491, 1422]), cr = mk([1580, 1640, 1514, 1445]), al = mk([556, 441]), ar = mk([579, 464]);
    const proc = (x, combs, aps) => {
      let o = 0;
      for (const c of combs) { const d = c.b[c.i]; c.s += 0.3 * (d - c.s); c.b[c.i] = x + c.s * 0.84; c.i = (c.i + 1) % c.b.length; o += d; }
      o *= 0.25;
      for (const a of aps) { const d = a.b[a.i]; const y = -o + d; a.b[a.i] = o + d * 0.5; a.i = (a.i + 1) % a.b.length; o = y; }
      return o;
    };
    for (let i = 0; i < T.N; i++) {
      const l = T.L[i], r = T.R[i], m = (l + r) * 0.5;
      T.L[i] = l + proc(m, cl, al) * wet; T.R[i] = r + proc(m, cr, ar) * wet;
    }
  }
  function hit(T, start, amp) {   // cinematic boom
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(3.2 * sr); let ph = 0, y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) {
      const t = i / sr; ph += (46 + 70 * Math.exp(-t * 5)) / sr; y += (1 - Math.exp(-TAU * (2200 * Math.exp(-t * 3) + 90) / sr)) * ((rand() * 2 - 1) - y);
      const v = (Math.sin(TAU * ph) * Math.exp(-t * 1.5) * 1.1 + y * Math.exp(-t * 2.2) * 1.6 + (i < 400 ? (rand() * 2 - 1) * (1 - i / 400) * 0.5 : 0)) * amp;
      T.L[s0 + i] += v; T.R[s0 + i] += v;
    }
  }
  function crash(T, start, amp) {
    const sr = T.sr, s0 = Math.floor(start * sr), n = Math.floor(4 * sr); let y = 0;
    for (let i = 0; i < n && s0 + i < T.N; i++) { const t = i / sr, x = rand() * 2 - 1; y += 0.3 * (x - y); const v = (x - y) * Math.exp(-t * 1.1) * amp * Math.min(1, t / 0.01); T.L[s0 + i] += v; T.R[s0 + i] += v * 0.9; }
  }
  function finish(T, once, drive = 1.1) {
    if (once) {   // one-shot score: keep the tail, no loop fold
      let pk = 0; for (let i = 0; i < T.N; i++) pk = Math.max(pk, Math.abs(T.L[i]), Math.abs(T.R[i]));
      const g = pk > 0 ? 0.8 / pk : 1;
      for (let i = 0; i < T.N; i++) { T.L[i] = Math.tanh(T.L[i] * g * drive); T.R[i] = Math.tanh(T.R[i] * g * drive); }
      return { L: T.L, R: T.R };
    }   // fold the tail back onto the start so the loop is seamless, then level
    const D = Math.floor(T.dur * T.sr);
    for (let i = D; i < T.N; i++) { T.L[i - D] += T.L[i]; T.R[i - D] += T.R[i]; }
    const L = T.L.slice(0, D), R = T.R.slice(0, D); let pk = 0;
    for (let i = 0; i < D; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    const g = pk > 0 ? 0.8 / pk : 1;
    for (let i = 0; i < D; i++) { L[i] = Math.tanh(L[i] * g * drive); R[i] = Math.tanh(R[i] * g * drive); }
    return { L, R };
  }

  // A minor, then F, Dm, E: two bars each.
  const roots = [33, 33, 29, 29, 38, 38, 28, 28];
  const chords = [[57, 60, 64], [57, 60, 64], [53, 57, 60], [53, 57, 60], [50, 53, 57], [50, 53, 57], [52, 56, 59], [52, 56, 59]];

  const BUILD = {
    // Story: ticking, a heartbeat, a cluster that doesn't resolve, a riser into the mission card (~12 s).
    cine(sr) {
      const T = Track(sr, 60, 8, 3), b = T.beat, bar = T.bar;
      pad(T, 0, 16, [50, 51, 57], 0.6, 500); pad(T, 16, 16, [47, 50, 55], 0.6, 500);
      bass(T, 0, 16, 38, 0.45, 60, 0.1, 0); bass(T, 16, 16, 35, 0.45, 60, 0.1, 0);
      for (let k = 0; k < 32; k++) tick(T, k * b, 0.14, k % 2 ? 0.4 : -0.4);
      for (let k = 0; k < 8; k++) { heart(T, k * bar, 0.5); heart(T, k * bar + 2 * b, 0.4); }
      bell(T, bar, 83, 0.06, 0.3); bell(T, 5 * bar, 78, 0.06, -0.3);
      riser(T, 8.4, 3.6, 0.22);
      reverb(T, 0.45); return finish(T);
    },
    // The finale, 66 s at 120 bpm in D minor, cut to the picture: the pin (0-10), the arm rises (10-14), the helicopter on the wind (14-27),
    // the guns and the chase (27-35), the fall (35-39), the blast and its silence (39), the aftermath, then the turn in the last seconds.
    epic(sr) {
      const T = Track(sr, 120, 35, 4), b = T.beat, bar = T.bar, D = 3.0;   // D: her leap plays in slow motion, so everything after the chase lands 3 s later in real time
      const CH = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]], RT = [26, 22, 29, 24];   // Dm, Bb, F, C
      wash(T, 0, 69, 0.012);
      // I. the pin: a low drone, a heartbeat, a bell now and then
      pad(T, 0, 10, [38, 45, 50], 0.5, 320, 2.5); glide(T, 0, 9.5, 38, 37, 0.55, 500);
      for (let i = 0; i < 5; i++) heart(T, i * bar, 0.3 + 0.07 * i);
      bell(T, 3, 86, 0.05, 0.3); bell(T, 7, 81, 0.05, -0.3);
      // II. the arm rises
      strings(T, 9, 5, [50, 57, 62, 65], 0.3, 2.5, 1600); riser(T, 10, 4, 0.2); roll(T, 12, 2, 0.5); hit(T, 14, 0.35);
      // III. the sound on the wind: strings in eighths, a drum on the beat, and a horn that has not been heard yet
      for (let i = 7; i < 14; i++) {
        const c = Math.floor((i - 7) / 2) % 4, g = i - 7;
        strings(T, i * bar, bar, CH[c], 0.22 + 0.03 * g, 0.6, 1700 + 250 * g); bass(T, i * bar, bar, RT[c], 0.5, 260, 0.6, 0);
        taiko(T, i * bar, 0.45 + 0.05 * g); taiko(T, i * bar + 2 * b, 0.35 + 0.04 * g);
        if (i >= 8) for (let k = 0; k < 8; k++) stab(T, i * bar + k * 0.25, CH[c][[0, 1, 2, 1, 0, 1, 2, 3][k]] + 12, 0.06 + 0.015 * g, k % 2 ? 0.4 : -0.4, 0.12);
      }
      theme(T, [[9, 0, 74, 2], [9, 2, 77, 1], [9, 3, 76, 1], [10, 0, 74, 2], [10, 2, 69, 2], [11, 0, 70, 2], [11, 2, 74, 1], [11, 3, 72, 1], [12, 0, 72, 2], [12, 2, 73, 2]], "horn", 0.3, 0, 0);
      riser(T, 21, 6, 0.32); roll(T, 24.5, 2.5, 0.8);
      dyn(T, 26.55, 0.45, 1, 0.15);
      // IV. the guns: everything at once on the first shot
      hit(T, 27, 0.9); crash(T, 27, 0.6); braam(T, 27, 38, 0.85);
      for (let n = 0; n < 22; n++) { const t = 27 + n * 0.5; kick(T, t, 0.95); if (n % 2) snare(T, t, 0.8); hat(T, t, 0.1, false, -0.3); hat(T, t + 0.25, 0.08, true, 0.3); if (n % 4 === 0) taiko(T, t, 0.9); }
      for (let j = 0; j < 88; j++) { const t = 27 + j * 0.125, cc = Math.floor((t - 27) / 2) % 4; stab(T, t, CH[cc][[0, 0, 1, 0, 2, 0, 1, 3][j % 8]] + (j % 8 === 7 ? 12 : 0), 0.19, j % 2 ? 0.45 : -0.45, 0.09); if (j % 2 === 0) bass(T, t, 0.22, RT[cc], 0.55, 500, 8, 0); }
      for (let q = 0; q < 6; q++) { const t = 27 + q * 2, cc = q % 4; brass(T, t, 2, CH[cc].slice(0, 3).map(m => m - 12), 0.5, 0.05, 2000); strings(T, t, 2, CH[cc].map(m => m + 12), 0.3, 0.2, 3000); }
      theme(T, [[15, 0, 74, 2], [15, 2, 77, 1], [15, 3, 76, 1], [16, 0, 74, 2], [16, 2, 69, 2], [17, 0, 70, 2], [17, 2, 74, 1], [17, 3, 72, 1]], "horn", 0.5, 0, 0);
      theme(T, [[15, 0, 74, 2], [15, 2, 77, 1], [15, 3, 76, 1], [16, 0, 74, 2], [16, 2, 69, 2], [17, 0, 70, 2], [17, 2, 74, 1], [17, 3, 72, 1]], "str", 0.4, 12, 0);
      // her leap, in slow motion: the chase thins out under it, then comes back
      dyn(T, 32.5, 0.5, 1, 0.5); dyn(T, 33.0, 2.4, 0.5, 0.5); dyn(T, 35.4, 0.9, 0.5, 1);
      // the ram, then the fall: the drums stop, a cello falls with them, the roll climbs, then a held breath
      const R = 35.2 + D;
      hit(T, R, 0.9); crash(T, R, 0.5); braam(T, R, 31, 0.7);
      glide(T, R, 3.9, 69, 38, 0.75, 1200); strings(T, R, 4, [62, 69, 74], 0.35, 0.3, 3500); roll(T, R + 0.4, 3.4, 0.8); riser(T, R + 0.3, 3.6, 0.35);
      dyn(T, R + 3.35, 0.5, 1, 0.1);
      // the blast
      hit(T, R + 3.9, 1.1); crash(T, R + 3.9, 0.7); braam(T, R + 3.9, 26, 0.8); taiko(T, R + 3.9, 1.0);
      dyn(T, R + 4.5, 1.6, 1, 0.3);
      // V. what is left
      const V = 40 + D;
      strings(T, V, 7, [50, 57, 60, 65], 0.28, 2.5, 1400); glide(T, V, 6, 38, 38, 0.35, 500);
      piano(T, V + 1.2, 74, 0.2, 0.2); piano(T, V + 2.7, 69, 0.18, -0.2); piano(T, V + 4.2, 65, 0.18, 0); piano(T, V + 5.4, 62, 0.18, 0.1);
      // VI. she walks over: warm chords, the theme very quietly, a chord that does not resolve
      const C2 = [[46, 53, 58, 62], [53, 57, 60, 65], [55, 58, 62, 67], [45, 52, 57, 61]], R2 = [22, 29, 31, 33];
      for (let q = 0; q < 4; q++) { const t = 46 + D + q * 3; strings(T, t, 3, C2[q], 0.3, 1.0, 1600); bass(T, t, 3, R2[q], 0.4, 160, 0.4, 0); for (let k = 0; k < 6; k++) piano(T, t + k * 0.5, C2[q][k % 4] + 12, 0.12, k % 2 ? 0.3 : -0.3); }
      theme(T, [[23, 6, 74, 4], [24, 6, 77, 2], [24, 8, 76, 2], [25, 6, 74, 4], [26, 6, 69, 4]], "horn", 0.16, 0, 0);
      // VII. the turn: a drone with the wrong note in it, a heartbeat, one low hit
      pad(T, 54 + D, 11, [38, 45, 51], 0.45, 300, 3.5); glide(T, 54 + D, 9, 39, 38, 0.5, 450);
      for (let k = 0; k < 4; k++) heart(T, 56 + D + k * 2, 0.3 + 0.05 * k); hit(T, 62 + D, 0.45);
      reverb(T, 0.5); return finish(T, false, 1.5);
    },
    // The betrayal, 164 s at 60 bpm in C minor, started on her "...No." and cut to the picture (second = beat): the verdict (0-24), her
    // monologue climbing (24-64), "It is MINE" at 64, the shot at 90, the fall and her wave (91-104), black at 104, the title at 111, the credits after.
    evil(sr) {
      const T = Track(sr, 60, 41, 4), bar = T.bar;
      wash(T, 0, 166, 0.012);
      braam(T, 0, 24, 1.0); hit(T, 0, 0.9); bass(T, 0, 90, 24, 0.55, 45, 0.01, 0);
      const CH = [[36, 43, 48, 51], [36, 41, 44, 48], [36, 43, 48, 51], [32, 39, 44, 48], [36, 43, 48, 51], [36, 41, 44, 48], [29, 36, 41, 44], [31, 38, 43, 47]];
      for (let i = 0; i < 22; i++) {
        const c = CH[i % 8], k = i / 21, t = i * bar;
        strings(T, t, bar, c.map(m => m + 12), 0.2 + 0.28 * k, 1.2, 900 + 2400 * k, i % 2 ? 0.25 : -0.25);
        taiko(T, t, 0.35 + 0.55 * k); taiko(T, t + 2, 0.25 + 0.5 * k);
        if (i >= 6) for (let n = 0; n < 8; n++) stab(T, t + n * 0.5, c[[0, 1, 2, 1, 0, 1, 3, 1][n]] + 12, 0.07 + 0.09 * (i - 6) / 15, n % 2 ? 0.4 : -0.4, 0.16);
        if (i % 4 === 0 && i && i !== 16) braam(T, t, c[0] - 12, 0.45 + 0.3 * k);
      }
      theme(T, [[1, 0, 48, 4], [2, 0, 50, 2], [2, 2, 48, 2], [3, 0, 44, 4], [4, 0, 43, 4], [6, 0, 48, 4], [7, 0, 50, 4]], "horn", 0.3, 0, 0);
      theme(T, [[9, 0, 60, 4], [10, 0, 62, 2], [10, 2, 60, 2], [11, 0, 56, 4], [12, 0, 55, 2], [12, 2, 58, 2], [13, 0, 60, 2], [13, 2, 62, 2]], "horn", 0.45, 0, 0);
      theme(T, [[14, 0, 63, 4], [15, 0, 65, 2], [15, 2, 63, 2], [16, 0, 72, 4], [17, 0, 74, 2], [17, 2, 72, 2], [18, 0, 68, 4], [19, 0, 67, 4], [20, 0, 72, 2], [20, 2, 74, 2]], "horn", 0.5, 0, 0);
      // "From ME", then "It is MINE": everything drops for a breath and lands on the word
      for (const [t, v] of [[24, 0.9], [64, 1.2]]) { dyn(T, t - 0.7, 0.7, 1, 0.3); hit(T, t, v); crash(T, t, v * 0.6); braam(T, t, 24, v); taiko(T, t, 1.0); dyn(T, t, 0.1, 0.3, 1); }
      brass(T, 64, 4, [48, 51, 55], 0.6, 0.05, 2400); strings(T, 64, 4, [72, 75, 79], 0.4, 0.1, 3600);
      riser(T, 83, 7, 0.34, 65.41); roll(T, 85, 5, 0.9); dyn(T, 89.2, 0.8, 1, 0.12);
      // the shot
      hit(T, 90, 1.2); crash(T, 90, 0.8); braam(T, 90, 24, 1.0); taiko(T, 90, 1.0);
      for (let q = 0; q < 4; q++) {
        const t = 91 + q * 3.25, c = CH[[0, 3, 6, 7][q]];
        brass(T, t, 3.25, c.slice(0, 3), 0.55, 0.08, 2000); strings(T, t, 3.25, c.map(m => m + 24), 0.34, 0.2, 3200); bass(T, t, 3.25, c[0] - 12, 0.55, 300, 2, 0); taiko(T, t, 0.95); taiko(T, t + 1.6, 0.7);
      }
      theme(T, [[22, 3, 72, 3], [23, 2, 74, 2], [24, 0, 72, 2], [24, 2, 68, 3], [25, 1, 67, 3]], "horn", 0.4, 0, 0);
      // black: the music drops out for a breath so the boom lands alone
      dyn(T, 103.3, 0.7, 1, 0.1);
      hit(T, 104, 1.3); crash(T, 104, 0.5); braam(T, 104, 20, 0.85); dyn(T, 105, 1.5, 1, 0.45); pad(T, 105, 6, [36, 43, 49], 0.4, 300, 1.5); heart(T, 107, 0.45); heart(T, 109, 0.55);
      dyn(T, 110, 1, 0.45, 1);
      // the title and the credits: the villain's march, in full
      hit(T, 111, 1.1); crash(T, 111, 0.6); braam(T, 111, 24, 0.9);
      for (let i = 0; i < 9; i++) {
        const c = CH[i % 8], t = 114 + i * bar;
        strings(T, t, bar, c.map(m => m + 12), 0.3, 0.8, 2400, 0); brass(T, t, bar, c.slice(0, 2), 0.26, 0.2, 1500);
        taiko(T, t, 0.85); taiko(T, t + 1.5, 0.4); taiko(T, t + 2, 0.65); taiko(T, t + 3.5, 0.4);
        for (let n = 0; n < 8; n++) stab(T, t + n * 0.5, c[[0, 0, 2, 0, 1, 0, 3, 2][n]] + 12, 0.09, n % 2 ? 0.35 : -0.35, 0.18);
        bass(T, t, bar, c[0] - 12, 0.45, 120, 0.4, 0);
      }
      theme(T, [[28.5, 0, 60, 4], [29.5, 0, 62, 2], [29.5, 2, 60, 2], [30.5, 0, 56, 4], [31.5, 0, 55, 4], [32.5, 0, 63, 4], [33.5, 0, 65, 2], [33.5, 2, 63, 2], [34.5, 0, 62, 4], [35.5, 0, 59, 4], [36.5, 0, 72, 4]], "horn", 0.42, 0, 0);
      // the last word: one long BUMMM as the credits run out, then nothing. This track does not loop.
      hit(T, 150, 1.3); crash(T, 150, 0.6); braam(T, 150, 12, 1.0); brass(T, 150, 8, [36, 48, 51, 55], 0.6, 0.05, 2400); taiko(T, 150, 1.0);
      reverb(T, 0.52); return finish(T, true, 2.0);
    },
    // Floor 0, stem A: always on. 152 bpm, low E minor with a flat-two. Dark and heavy: sub drone, war drums, double-time kick, growling bass.
    actionA(sr) {
      const T = Track(sr, 152, 8, 2.5), b = T.beat, bar = T.bar;
      const rt = [28, 28, 29, 28, 28, 28, 26, 27];
      for (let c = 0; c < 4; c++) pad(T, c * 2 * bar, 2 * bar, c === 1 ? [41, 48, 53] : [40, 47, 52], 0.4, 380);
      for (let bi = 0; bi < 8; bi++) {
        const dbl = bi >= 4;                                            // second half: kick drops to eighths
        for (const p of dbl ? [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] : [0, 0.75, 1.5, 2, 2.75, 3.5]) kick(T, (bi * 4 + p) * b, 1.05);
        thump(T, bi * bar, 0.9, 52); thump(T, (bi * 4 + 2) * b, 0.7, 46);   // war drum under beats 1 and 3
        for (let k = 0; k < 16; k++) {
          const m = rt[bi] + (k % 8 === 6 ? 12 : k % 8 === 7 ? 1 : 0);
          bass(T, (bi * 4 + k * 0.25) * b, 0.18, m, 0.62, 650, 10, 0);
          if (k % 2 === 0) synth(T, (bi * 4 + k * 0.25) * b, m + 24, 0.16, 0.14, 0, 1200);     // gritty growl on the eighths
        }
      }
      hit(T, 0, 0.8); hit(T, 4 * bar, 0.7); crash(T, 0, 0.18); crash(T, 4 * bar, 0.18);
      reverb(T, 0.15); return finish(T);
    },
    // Floor 0, stem B: fades in with combat. Hard backbeat, sixteenth hats, low stabs, a tritone, a snare roll into the loop.
    actionB(sr) {
      const T = Track(sr, 152, 8, 2.5), b = T.beat, bar = T.bar;
      const riff = [0, 0, 1, 0, 0, 3, 0, 1];
      for (let bi = 0; bi < 8; bi++) {
        for (let k = 0; k < 16; k++) hat(T, (bi * 4 + k * 0.25) * b, k % 4 === 0 ? 0.07 : 0.045, k % 8 === 6, k % 2 ? 0.3 : -0.3);
        snare(T, (bi * 4 + 1) * b, 0.95); snare(T, (bi * 4 + 3) * b, 0.95);
        if (bi % 2 === 1) { snare(T, (bi * 4 + 3.5) * b, 0.6); snare(T, (bi * 4 + 3.75) * b, 0.6); }
        for (let k = 0; k < 8; k++) synth(T, (bi * 4 + k * 0.5) * b, 40 + riff[k] + (bi === 3 || bi === 7 ? 6 * (k % 4 === 3) : 0), 0.2, 0.22, k % 2 ? 0.3 : -0.3, 1700);
        for (const p of [1.5, 2.5]) for (const m of [40, 47, 52]) synth(T, (bi * 4 + p) * b, m + 12, 0.14, 0.12, 0, 2000);
        if (bi % 2 === 0) crash(T, bi * bar, 0.2);
      }
      for (let k = 0; k < 16; k++) snare(T, (7 * 4 + 2 + k * 0.125) * b, 0.25 + 0.55 * k / 16);     // roll in the last two beats
      riser(T, 7 * bar, bar, 0.26);
      reverb(T, 0.2); return finish(T);
    },
    // Floor 1, stem A: stealth. 70 bpm, B minor. Drone, a dark pad, a soft clock, sparse bells and a lone string.
    stealthA(sr) {
      const T = Track(sr, 70, 8, 4), b = T.beat, bar = T.bar;
      const rt = [35, 35, 31, 31, 28, 28, 30, 30], ch = [[59, 62, 66], [59, 62, 66], [55, 59, 62], [55, 59, 62], [52, 55, 59], [52, 55, 59], [54, 58, 61], [54, 58, 61]];
      for (let c = 0; c < 4; c++) { pad(T, c * 2 * bar, 2 * bar, ch[c * 2], 0.5, 520); bass(T, c * 2 * bar, 2 * bar, rt[c * 2], 0.5, 70, 0.1, 0); }
      for (let k = 0; k < 32; k++) tick(T, k * b, 0.07, k % 2 ? 0.5 : -0.5);
      for (const [bi, m, pn] of [[0.5, 83, 0.4], [1.5, 78, -0.4], [2.5, 81, 0.3], [4, 74, -0.3], [5.25, 79, 0.5], [6.5, 83, -0.2]]) bell(T, bi * bar, m, 0.055, pn);
      for (const [bi, bt, m] of [[1, 2, 66], [3, 0, 62], [5, 2, 59], [7, 0, 61]]) pluck(T, (bi * 4 + bt) * b, m, 0.2, 0.1, 0.9975);
      wash(T, 0, T.dur + 4, 0.03);
      reverb(T, 0.45); return finish(T);
    },
    // Floor 1, stem B: tension. Fades in when someone has seen you: pounding pulse, nervous ticks, a held cluster.
    stealthB(sr) {
      const T = Track(sr, 70, 8, 4), b = T.beat, bar = T.bar;
      for (let k = 0; k < 16; k++) { heart(T, k * 2 * b, 0.6); }
      for (let k = 0; k < 64; k++) tick(T, k * b * 0.5, 0.1, k % 2 ? 0.5 : -0.5);
      pad(T, 0, 4 * bar, [59, 60, 66], 0.4, 700); pad(T, 4 * bar, 4 * bar, [52, 53, 59], 0.4, 700);
      for (let bi = 0; bi < 8; bi++) { thump(T, bi * bar, 0.7, 44); hat(T, (bi * 4 + 2) * b, 0.04, true, 0); }
      riser(T, 6 * bar, 2 * bar, 0.16);
      reverb(T, 0.3); return finish(T);
    },
    // Floor 2: digital, and dark. 112 bpm, D minor with a flat-two. You were just ambushed and locked in: a cold drone, a heartbeat,
    // half-time drums, low bit-crushed pulses and cluster chords that never resolve.
    digital(sr) {
      const T = Track(sr, 112, 8, 3), b = T.beat, bar = T.bar;
      const rt = [26, 26, 27, 27, 26, 26, 21, 21];
      const ch = [[38, 45, 50], [38, 45, 51], [39, 46, 51], [39, 46, 50], [38, 45, 50], [38, 44, 51], [33, 40, 45], [33, 40, 46]];
      bass(T, 0, T.dur, 26, 0.5, 60, 0.03, 0);
      for (let c = 0; c < 8; c++) pad(T, c * bar, bar, ch[c], 0.42, 420);
      for (let bi = 0; bi < 8; bi++) {
        for (let k = 0; k < 4; k++) kick(T, (bi * 4 + k) * b, k === 0 ? 0.9 : 0.55);
        thump(T, bi * bar, 0.6, 40);
        snare(T, (bi * 4 + 2) * b, 0.6);                                          // half-time
        for (let k = 0; k < 8; k++) bass(T, (bi * 4 + k * 0.5) * b, 0.3, rt[bi] + (k % 4 === 3 ? 1 : 0), 0.55, 520, 8, 0);
        for (let k = 0; k < 8; k++) hat(T, (bi * 4 + k * 0.5 + 0.25) * b, 0.025, k % 4 === 3, k % 2 ? 0.4 : -0.4);
        const c = ch[bi], seq = [c[0], c[1], c[2], c[1], c[0], c[2], c[1], c[2]];
        for (let k = 0; k < 8; k++) if (rand() < 0.7) blip(T, (bi * 4 + k * 0.5) * b, seq[k] + 12 + (rand() < 0.2 ? 12 : 0), 0.1, k % 2 ? 0.5 : -0.5);
        for (let g = 0; g < 2; g++) tick(T, (bi * 4 + Math.floor(rand() * 16) * 0.25) * b, 0.12, rand() * 2 - 1);
        if (bi % 2 === 0) heart(T, (bi * 4 + 3) * b, 0.35);
      }
      hit(T, 0, 0.45); hit(T, 4 * bar, 0.35);
      riser(T, 7 * bar, bar, 0.14); wash(T, 0, T.dur + 3, 0.03);
      reverb(T, 0.32); return finish(T);
    }    ,
    // THE CUTSCENE: evil and foreboding. 56 bpm, C minor, i - VI - VII. A sub drone, a string section breathing underneath, and one low horn
    // theme (C, E-flat, D, G: a question that is never answered). A staccato ostinato creeps in on bar 4 and crescendos for eight bars;
    // taiko marches under it; BRAAMs open each stage; a drum roll and a riser carry it into the loop.
    obsEvil(sr) {
      const T = Track(sr, 56, 12, 4), b = T.beat, bar = T.bar;
      const roots = [24, 20, 22], big = [[48, 51, 55, 60], [44, 48, 51, 56], [46, 50, 53, 58]];
      for (let c = 0; c < 3; c++) {
        const s = c * 4 * bar; bass(T, s, 4 * bar, roots[c], 0.6, 50, 0.012, 0);
        strings(T, s, 4 * bar, big[c], 0.34 + 0.1 * c, 2.8, 2400 + 600 * c, c % 2 ? 0.25 : -0.25);
        strings(T, s, 4 * bar, [big[c][0] - 12, big[c][2] - 12], 0.3, 3.2, 700, 0);
      }
      const T1 = [[0, 0, 48, 2], [0, 2, 51, 1], [0, 3, 50, 1], [1, 0, 43, 4]], T2 = [[2, 0, 48, 2], [2, 2, 51, 1], [2, 3, 50, 1], [3, 0, 55, 4]];
      theme(T, T1.map(r => [r[0] + 2, r[1], r[2], r[3]]), "horn", 0.32, 0, -0.15); theme(T, T1.map(r => [r[0] + 6, r[1], r[2], r[3]]), "horn", 0.4, 0, 0.1);
      theme(T, T2.map(r => [r[0] + 6, r[1], r[2], r[3]]), "horn", 0.4, 12, 0.2);
      theme(T, T1.map(r => [r[0] + 8, r[1], r[2], r[3]]), "horn", 0.5, 12, 0); theme(T, T2.map(r => [r[0] + 8, r[1], r[2], r[3]]), "strings", 0.5, 12, 0.1);
      const pat = [0, 0, 3, 0, 0, 7, 0, 3];
      for (let bi = 4; bi < 12; bi++) for (let k = 0; k < 8; k++) { const m = 36 + pat[k] + (bi >= 8 ? 8 : bi >= 6 ? 4 : 0), a = 0.05 + 0.017 * (bi - 4) + (k % 4 === 0 ? 0.04 : 0); stab(T, (bi * 4 + k * 0.5) * b, m + 12, a, k % 2 ? 0.4 : -0.4, 0.1); if (k % 2 === 0) stab(T, (bi * 4 + k * 0.5) * b, m, a * 0.8, 0, 0.12); }
      for (let k = 0; k < 6; k++) { taiko(T, k * 2 * bar, 0.8 + 0.04 * k); taiko(T, k * 2 * bar + 3 * b, 0.4); }
      for (let k = 4; k < 12; k++) { taiko(T, k * bar + 2 * b, 0.45); }
      braam(T, 4 * bar, 36, 0.45); braam(T, 8 * bar, 36, 0.62); hit(T, 8 * bar, 0.7);
      roll(T, 7 * bar + 2 * b, 2 * b, 0.9); roll(T, 11 * bar + 1 * b, 3 * b, 1.0); riser(T, 10 * bar, 2 * bar, 0.2);
      glide(T, 0, 4 * bar, 36, 37, 0.25, 600); glide(T, 8 * bar, 3.5 * bar, 60, 61, 0.2, 1200);
      dyn(T, 0, 4 * bar, 0.5, 0.78); dyn(T, 4 * bar, 4 * bar, 0.78, 0.95); dyn(T, 8 * bar, 4 * bar, 0.95, 1.1); wash(T, 0, T.dur + 4, 0.015);
      reverb(T, 0.55); return finish(T, false, 2.2);
    },
    // THE VR PUZZLE: slow and suspenseful. 52 bpm, D minor. A soft piano arpeggio that never hurries (D minor 9, B-flat, G minor, A),
    // a sub under it, strings that arrive and recede, a low horn that rises behind the last third, a heartbeat that wakes up late.
    // It breathes in and out so it never settles into a groove.
    vrPuzzle(sr) {
      const T = Track(sr, 52, 12, 4), b = T.beat, bar = T.bar;
      const arp = [[50, 57, 62, 65, 57, 62, 65, 69], [46, 53, 58, 62, 53, 58, 62, 65], [43, 50, 55, 58, 50, 55, 58, 62], [45, 52, 57, 61, 52, 57, 61, 64]], rt = [26, 22, 19, 21], sp = [3, 3, 3, 3];
      let bi = 0; for (let c = 0; c < 4; c++) for (let q = 0; q < 3; q++, bi++) for (let k = 0; k < 8; k++) piano(T, (bi * 4 + k * 0.5) * b, arp[c][k], (k === 0 ? 0.2 : 0.11) + (c === 0 && bi < 3 ? 0 : 0.02), k % 2 ? 0.3 : -0.3);
      for (let c = 0; c < 4; c++) bass(T, c * 3 * bar, 3 * bar, rt[c], 0.5, 45, 0.01, 0);
      const ch = [[57, 62, 65, 69], [58, 62, 65, 70], [55, 58, 62, 67], [57, 61, 64, 69]];
      for (let c = 1; c < 4; c++) strings(T, c * 3 * bar, 3 * bar, ch[c], 0.12 + 0.07 * c, 3.4, 1800, c % 2 ? 0.3 : -0.3);
      strings(T, 0, 3 * bar, [ch[0][0] - 12, ch[0][1] - 12], 0.12, 3.4, 600, 0);
      brass(T, 7 * bar, 5 * bar, [38, 45, 50], 0.2, 4.5, 650, 0); theme(T, [[9, 0, 62, 4], [10, 0, 65, 4], [11, 0, 64, 4]], "strings", 0.14, 0, 0.2);
      for (let k = 8; k < 24; k++) heart(T, k * 1.5 * bar / 1.5 + 0.3, 0.1 + 0.012 * (k - 8));
      for (const [bb, m, pn] of [[1.5, 86, 0.5], [4.2, 81, -0.4], [6.7, 89, 0.3], [9.4, 86, -0.5]]) bell(T, bb * bar, m, 0.03, pn);
      dyn(T, 0, 12 * bar, 0.72, 1.0); dyn(T, 10.5 * bar, 1.5 * bar, 1.0, 0.7); wash(T, 0, T.dur + 4, 0.025);
      reverb(T, 0.62); return finish(T, false, 2.2);
    },
    // THE AGENT FIGHT: high energy and low energy at once. 128 bpm, E minor with C, D and B under it. The energy is a nonstop sixteenth-note
    // string ostinato; the weight is half-time taiko, whole-note strings and a heroic-and-doomed horn line that moves at a quarter of the
    // speed. The first half opens on a BRAAM, the second climbs to a drum roll.
    agentFight(sr) {
      const T = Track(sr, 128, 16, 3), b = T.beat, bar = T.bar;
      const rt = [40, 36, 38, 35], ch = [[52, 55, 59, 64], [48, 52, 55, 60], [50, 54, 57, 62], [47, 51, 54, 59]], pat = [0, 0, 0, 0, 0, 0, 7, 0, 0, 0, 0, 0, 7, 0, 3, 0];
      for (let c = 0; c < 4; c++) {
        const s = c * 4 * bar; strings(T, s, 4 * bar, ch[c], 0.34, 0.5, 3000, c % 2 ? 0.25 : -0.25); strings(T, s, 4 * bar, [rt[c] - 12 + 12, rt[c] + 7 - 12 + 12], 0.34, 0.6, 600, 0); bass(T, s, 4 * bar, rt[c] - 12, 0.5, 60, 0.02, 0);
        for (let q = 0; q < 4; q++) {
          const B0 = (c * 4 + q) * 4;
          for (let k = 0; k < 16; k++) { const acc = k % 4 === 0, m = rt[c] + 12 + pat[k]; stab(T, (B0 + k * 0.25) * b, m, acc ? 0.19 : 0.1, k % 2 ? 0.3 : -0.3, 0.09); if (k % 2 === 0) stab(T, (B0 + k * 0.25) * b, m - 12, 0.1, 0, 0.1); }
          taiko(T, B0 * b, 1); taiko(T, (B0 + 2) * b, 0.8); if (q % 2) taiko(T, (B0 + 3.5) * b, 0.5);
        }
      }
      const H1 = [[0, 0, 64, 2], [0, 2, 67, 1], [0, 3, 66, 1], [1, 0, 59, 4], [2, 0, 60, 2], [2, 2, 64, 1], [2, 3, 62, 1], [3, 0, 57, 4]];
      theme(T, H1.map(r => [r[0] + 4, r[1], r[2], r[3]]), "horn", 0.4, 0, 0); theme(T, H1.map(r => [r[0] + 12, r[1], r[2], r[3]]), "horn", 0.46, 0, 0);
      theme(T, H1.map(r => [r[0] + 8, r[1], r[2], r[3]]), "strings", 0.3, 12, 0.2); theme(T, H1.map(r => [r[0] + 12, r[1], r[2], r[3]]), "strings", 0.3, 12, -0.2);
      braam(T, 0, 28, 0.6); braam(T, 8 * bar, 28, 0.55); hit(T, 0, 0.6); hit(T, 8 * bar, 0.5);
      roll(T, 7 * bar + 2 * b, 2 * b, 0.9); roll(T, 15 * bar + 1 * b, 3 * b, 1.0); riser(T, 6 * bar, 2 * bar, 0.2); riser(T, 14 * bar, 2 * bar, 0.24); crash(T, 0, 0.13); crash(T, 8 * bar, 0.14);
      dyn(T, 0, 4 * bar, 0.85, 0.95); dyn(T, 12 * bar, 4 * bar, 1.0, 1.12);
      reverb(T, 0.3); return finish(T, false, 2.2);
    },
    // THE OBSERVATION ROOM, REWORKED: dread with a pulse. 92 bpm, C minor throughout. Dramatic hits and a low horn carry the weight;
    // under them the room is afraid: a heartbeat that speeds up, a trembling sixteenth-note string ostinato that climbs the scale each
    // pair of bars, high strings that wail C, D, C, and clock ticks that scatter. No resolution; the last bar is a drum roll into the loop.
    obsFear(sr) {
      const T = Track(sr, 92, 8, 4), b = T.beat, bar = T.bar;
      bass(T, 0, T.dur, 24, 0.6, 45, 0.015, 0);
      const ch = [[36, 43, 48, 51], [36, 41, 44, 48], [32, 39, 44, 48], [31, 38, 43, 47]];
      for (let c = 0; c < 4; c++) { strings(T, c * 2 * bar, 2 * bar, ch[c], 0.34 + 0.05 * c, 1.2, 2000 + 400 * c, c % 2 ? 0.25 : -0.25); strings(T, c * 2 * bar, 2 * bar, [ch[c][0] - 12, ch[c][1] - 12], 0.3, 1.6, 700, 0); }
      // the ostinato climbs, but only along the scale of C minor
      const pats = [[0, 2, 0, 2, 0, 2, 0, 3], [3, 5, 3, 5, 3, 5, 3, 8], [0, 2, 0, 2, 0, 2, 0, 3], [2, 3, 2, 3, 2, 3, 2, 7]];
      for (let bi = 0; bi < 8; bi++) for (let k = 0; k < 16; k++) {
        const m = 72 + pats[Math.floor(bi / 2)][k % 8], a = 0.035 + 0.012 * bi + (k % 4 === 0 ? 0.03 : 0);
        stab(T, (bi * 4 + k * 0.25) * b, m, a, k % 2 ? 0.45 : -0.45, 0.07);
      }
      const W = [[0, 0, 60, 3], [0, 3, 62, 1], [1, 0, 60, 4], [2, 0, 63, 3], [2, 3, 62, 1], [3, 0, 60, 4]];
      theme(T, W.map(r => [r[0] + 0, r[1], r[2], r[3]]), "horn", 0.42, -12, -0.1);
      theme(T, W.map(r => [r[0] + 4, r[1], r[2], r[3]]), "horn", 0.52, -12, 0.1);
      theme(T, W.map(r => [r[0] + 4, r[1], r[2], r[3]]), "strings", 0.26, 12, 0.2);
      for (let bi = 0; bi < 8; bi++) {
        const n = bi < 3 ? 1 : bi < 6 ? 2 : 4;
        for (let q = 0; q < n; q++) { heart(T, (bi * 4 + q * (4 / n)) * b, 0.28 + 0.03 * bi); }
        taiko(T, bi * bar, bi % 2 === 0 ? 1 : 0.75); if (bi >= 4) taiko(T, (bi * 4 + 2) * b, 0.6);
        for (let g = 0; g < 2 + (bi >> 1); g++) tick(T, (bi * 4 + Math.floor(rand() * 16) * 0.25) * b, 0.1, rand() * 2 - 1);
      }
      braam(T, 0, 24, 0.62); braam(T, 4 * bar, 24, 0.66); hit(T, 0, 0.7); hit(T, 4 * bar, 0.6);
      riser(T, 2 * bar, 2 * bar, 0.14, 65.41); riser(T, 6 * bar, 2 * bar, 0.22, 65.41); roll(T, 7 * bar + 1 * b, 3 * b, 0.9);
      glide(T, 0, 4 * bar, 60, 60, 0.2, 1400); glide(T, 4 * bar, 4 * bar, 67, 67, 0.16, 1800);
      dyn(T, 0, 4 * bar, 0.82, 1.0); dyn(T, 4 * bar, 4 * bar, 1.0, 1.12); wash(T, 0, T.dur + 4, 0.02);
      reverb(T, 0.5); return finish(T, false, 2.2);
    },
    // THE OBSERVATION ROOM: you are the villain. 58 bpm, C minor. A sub drone; the strings are a held, grinding cluster; a low horn states
    // a theme that climbs a semitone and falls back (C, D-flat, C, A-flat); a slow march of taiko; a low piano motif. The room's silence
    // is a verdict, and the music is its sentence.
    villain(sr) {
      const T = Track(sr, 58, 8, 4), b = T.beat, bar = T.bar;
      bass(T, 0, T.dur, 24, 0.6, 40, 0.01, 0);
      strings(T, 0, 2 * bar, [36, 43, 48, 51, 53], 0.38, 2.4, 1800, -0.2); strings(T, 2 * bar, 2 * bar, [32, 39, 44, 48, 51], 0.38, 2.2, 1800, 0.2);
      strings(T, 4 * bar, 2 * bar, [29, 36, 41, 44, 48], 0.42, 2, 2200, -0.2); strings(T, 6 * bar, 2 * bar, [31, 38, 43, 47, 50], 0.46, 1.6, 2400, 0.2);
      const V = [[0, 0, 48, 4], [1, 0, 49, 2], [1, 2, 48, 2], [2, 0, 44, 4], [3, 0, 43, 4]];
      theme(T, V, "horn", 0.4, -12, -0.1); theme(T, V.map(r => [r[0] + 4, r[1], r[2], r[3]]), "horn", 0.5, 0, 0.1); theme(T, V.map(r => [r[0] + 4, r[1], r[2], r[3]]), "strings", 0.3, 12, 0.2);
      glide(T, 0, 4 * bar, 36, 37, 0.3, 700); glide(T, 4 * bar, 4 * bar, 48, 49, 0.3, 900);
      for (let bi = 0; bi < 8; bi++) { taiko(T, bi * bar, bi % 4 === 0 ? 1 : 0.75); taiko(T, (bi * 4 + 2) * b, 0.55); thump(T, (bi * 4 + 1) * b, 0.22, 44); thump(T, (bi * 4 + 3) * b, 0.22, 44); }
      const mot = [36, 43, 48, 51, 48, 43, 44, 43]; for (let k = 0; k < 16; k++) piano(T, k * 2 * b, mot[k % 8], 0.15, k % 2 ? 0.2 : -0.2);
      braam(T, 0, 24, 0.62); braam(T, 4 * bar, 20, 0.6); hit(T, 0, 0.7); roll(T, 7 * bar + 2 * b, 2 * b, 0.8);
      dyn(T, 0, 4 * bar, 0.85, 1.0); dyn(T, 4 * bar, 4 * bar, 1.0, 1.1); wash(T, 0, T.dur + 4, 0.015);
      reverb(T, 0.55); return finish(T, false, 2.2);
    }
  };

  self.onmessage = e => {
    const sr = e.data.sr;
    for (const name of e.data.names) {
      seed = 1337;
      const r = BUILD[name](sr);
      self.postMessage({ name, L: r.L, R: r.R }, [r.L.buffer, r.R.buffer]);
    }
  };
}

// ======================= effects (main thread, small buffers) =======================
const rnd1 = () => Math.random() * 2 - 1;
const lp = a => { let y = 0; return x => (y += a * (x - y)); };
const hp = a => { let y = 0; return x => { y += a * (x - y); return x - y; }; };
const mk = (sr, secs, fn) => {
  const n = Math.floor(secs * sr), d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = fn(i / sr);
  const f = Math.floor(0.006 * sr); for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
  return d;
};
const SFX = {
  // A real pistol: a razor crack, a short blast of noise, a low body thump, a bright room slap and a tail. No pitched sweeps.
  shot(sr) { const nh = hp(0.45), bl = lp(0.28), tl = lp(0.06), rh = hp(0.18); return mk(sr, 0.9, t => {
    const crack = nh(rnd1()) * Math.exp(-t * 260) * 1.5;
    const blast = bl(rnd1()) * Math.exp(-t * 48) * 1.3;
    const thump = Math.sin(TAU * (82 + 30 * Math.exp(-t * 40)) * t) * Math.exp(-t * 34) * 0.9;
    const slap = rh(rnd1()) * Math.exp(-(t - 0.045) * 70) * (t > 0.045 ? 0.35 : 0);
    const tail = tl(rnd1()) * Math.exp(-t * 6.5) * 0.5 * Math.min(1, t / 0.02);
    return Math.tanh((crack + blast + thump + slap + tail) * 1.5) * 0.9; }); },
  eshot(sr) { const nh = hp(0.3), bl = lp(0.18), tl = lp(0.05); return mk(sr, 0.9, t => {
    const crack = nh(rnd1()) * Math.exp(-t * 200) * 1.1;
    const blast = bl(rnd1()) * Math.exp(-t * 38) * 1.2;
    const thump = Math.sin(TAU * (62 + 20 * Math.exp(-t * 30)) * t) * Math.exp(-t * 26) * 0.9;
    const tail = tl(rnd1()) * Math.exp(-t * 5) * 0.5 * Math.min(1, t / 0.03);
    return Math.tanh((crack + blast + thump + tail) * 1.4) * 0.85; }); },
  // A shoe on a hard floor: the heel's click (a short, tight burst plus a ringing tick), the body thud of the weight coming down, then the sole's scuff as it rolls forward.
  step(sr) { const hc = hp(0.5), bp = lp(0.3), sc = lp(0.18), sc2 = hp(0.08); return mk(sr, 0.26, t => {
    const click = hc(rnd1()) * Math.exp(-t * 420) * 1.2 + Math.sin(TAU * (2100 + 300 * Math.sin(t * 90)) * t) * Math.exp(-t * 260) * 0.22;
    const thud = Math.sin(TAU * (88 - 28 * Math.min(1, t * 12)) * t) * Math.exp(-t * 38) * 0.85 + bp(rnd1()) * Math.exp(-t * 55) * 0.45;
    const scuff = t > 0.045 ? sc2(sc(rnd1())) * Math.exp(-(t - 0.045) * 26) * Math.min(1, (t - 0.045) / 0.02) * 0.32 : 0;
    return Math.tanh((click + thud + scuff) * 1.2) * 0.75; }); },
  stepRun(sr) { const l = lp(0.2), h = hp(0.4); return mk(sr, 0.26, t => Math.tanh(l(rnd1()) * Math.exp(-t * 30) * 2.2 + Math.sin(TAU * (70 - 16 * t) * t) * Math.exp(-t * 20) * 1.1 + Math.sin(TAU * 2300 * t) * Math.exp(-t * 300) * 0.22 + h(rnd1()) * Math.exp(-t * 45) * 0.25) * 0.8); },
  land(sr) { const l = lp(0.08); return mk(sr, 0.4, t => Math.tanh(Math.sin(TAU * 58 * t) * Math.exp(-t * 12) * 1.1 + l(rnd1()) * Math.exp(-t * 18) * 1.6) * 0.85); },
  jump(sr) { const h = hp(0.1); return mk(sr, 0.18, t => h(rnd1()) * (t < 0.12 ? Math.sin(Math.PI * t / 0.12) : 0) * 0.25); },
  // A bullet into a body: a flat wet slap, the body's low knock, and a short breath of cloth.
  hit(sr) { const b = lp(0.35), h = hp(0.2), c = lp(0.08); return mk(sr, 0.28, t => Math.tanh(h(b(rnd1())) * Math.exp(-t * 60) * 1.5 + Math.sin(TAU * (150 - 120 * Math.min(1, t * 9)) * t) * Math.exp(-t * 26) * 0.9 + c(rnd1()) * Math.exp(-t * 18) * 0.45 + Math.sin(TAU * 3400 * t) * Math.exp(-t * 400) * 0.12) * 0.85); },
  kill(sr) { const l = lp(0.15); let ph = 0; return mk(sr, 0.7, t => { ph += TAU * (130 * Math.exp(-t * 5) + 30) / sr; return Math.tanh(Math.sin(ph) * Math.exp(-t * 5) * 0.9 + l(rnd1()) * Math.exp(-t * 9) * 0.9) * 0.85; }); },
  nodeHit(sr) { const h = hp(0.3); const fs = [880, 1330, 2110, 3070]; return mk(sr, 0.5, t => { let v = 0; fs.forEach((f, k) => (v += Math.sin(TAU * f * t) * Math.exp(-t * (7 + k * 3)) / (k + 1))); return Math.tanh(v * 0.7 + h(rnd1()) * Math.exp(-t * 120) * 0.4) * 0.8; }); },
  nodeDie(sr) { let y = 0, ph = 0; return mk(sr, 2.0, t => { const a = 1 - Math.exp(-TAU * (3500 * Math.exp(-t * 2.2) + 120) / sr); y += a * (rnd1() - y); ph += TAU * (48 - 8 * t) / sr; const crack = Math.random() < 0.0015 ? rnd1() * Math.exp(-t * 1.5) : 0; return Math.tanh(y * Math.exp(-t * 1.6) * 3 + Math.sin(ph) * Math.exp(-t * 2.2) * 1.1 + crack * 0.8) * 0.9; }); },
  hurt(sr) { const l = lp(0.3); return mk(sr, 0.6, t => Math.tanh(Math.sin(TAU * 60 * t) * Math.exp(-t * 14) + l(rnd1()) * Math.exp(-t * 20) * 0.8 + Math.sin(TAU * 3100 * t) * Math.exp(-t * 4) * 0.12) * 0.85); },
  slowIn(sr) { let ph = 0, y = 0; return mk(sr, 1.0, t => { ph += TAU * (700 * Math.exp(-t * 3.2) + 50) / sr; const a = 1 - Math.exp(-TAU * (5000 * Math.exp(-t * 4) + 200) / sr); y += a * (rnd1() - y); return Math.tanh(Math.sin(ph) * (1 - Math.exp(-t * 30)) * Math.exp(-t * 2.5) * 0.8 + y * Math.exp(-t * 3) * 2 + Math.sin(TAU * 45 * t) * Math.exp(-t * 9) * 0.9) * 0.85; }); },
  slowOut(sr) { let ph = 0, y = 0; return mk(sr, 0.7, t => { ph += TAU * (60 + 900 * (1 - Math.exp(-t * 6))) / sr; const a = 1 - Math.exp(-TAU * (200 + 6000 * (1 - Math.exp(-t * 5))) / sr); y += a * (rnd1() - y); return Math.tanh(Math.sin(ph) * Math.exp(-t * 3.2) * 0.6 + y * Math.exp(-t * 5) * 1.6) * 0.8; }); },
  heart(sr) { return mk(sr, 0.6, t => { const a = Math.sin(TAU * (52 * (1 + 0.9 * Math.exp(-t * 30))) * t) * Math.exp(-t * 14), t2 = t - 0.26, b = t2 > 0 ? Math.sin(TAU * 46 * t2) * Math.exp(-t2 * 14) * 0.7 : 0; return (a + b) * 0.9; }); },
  radio(sr) { const b = lp(0.6), h = hp(0.15); return mk(sr, 0.17, t => h(b(rnd1())) * Math.min(1, t / 0.02) * (t < 0.12 ? 1 : Math.exp(-(t - 0.12) * 60)) * 0.9); },
  boom(sr) { let ph = 0, y = 0; return mk(sr, 2.6, t => { ph += TAU * (34 + 80 * Math.exp(-t * 3)) / sr; const a = 1 - Math.exp(-TAU * (2500 * Math.exp(-t * 1.8) + 80) / sr); y += a * (rnd1() - y); return Math.tanh(Math.sin(ph) * Math.exp(-t * 1.4) * 1.3 + y * Math.exp(-t * 1.2) * 2.2 + Math.sin(TAU * 220 * t) * Math.exp(-t * 3) * 0.2) * 0.9; }); },
  swell(sr) { let ph = 0, y = 0, z = 0; return mk(sr, 2.4, t => { const k = t / 2.4, a = 1 - Math.exp(-TAU * (200 + 7000 * k * k) / sr); y += a * (rnd1() - y); z += 0.02 * (y - z); ph += TAU * (60 + 440 * k) / sr; return Math.tanh((y - z) * k * k * 2.2 + Math.sin(ph) * Math.pow(k, 1.5) * 0.3) * 0.8; }); },
  lockHit(sr) { let ph = 0, y = 0; return mk(sr, 1.6, t => { ph += TAU * (38 + 40 * Math.exp(-t * 6)) / sr; const a = 1 - Math.exp(-TAU * (3000 * Math.exp(-t * 4) + 100) / sr); y += a * (rnd1() - y); return Math.tanh(Math.sin(ph) * Math.exp(-t * 2.4) * 1.2 + y * Math.exp(-t * 3.2) * 2) * 0.9; }); },
  ui(sr) { return mk(sr, 0.08, t => Math.sin(TAU * 1400 * t) * Math.exp(-t * 60) * 0.4); }
};
SFX.ding = sr => mk(sr, 1.4, t => Math.tanh((Math.sin(TAU * 1318 * t) * Math.exp(-t * 3.2) + Math.sin(TAU * 1760 * t) * Math.exp(-t * 3.8) * 0.8 + Math.sin(TAU * 2637 * t) * Math.exp(-t * 7) * 0.2) * 0.55) * 0.8);
SFX.doors = sr => { let y = 0, ph = 0; return mk(sr, 1.1, t => { const env = Math.sin(Math.PI * Math.min(1, t / 1.1)); y += (1 - Math.exp(-TAU * (300 + 900 * env) / sr)) * (rnd1() - y); ph += TAU * (70 + 30 * t) / sr; return Math.tanh(y * env * 1.6 + Math.sin(ph) * env * 0.5) * 0.7; }); };
SFX.rumble = sr => { let y = 0; return mk(sr, 3.6, t => { const env = Math.min(1, t / 0.6) * Math.min(1, (3.6 - t) / 1.2); y += 0.02 * (rnd1() - y); return Math.tanh(y * env * 18 + Math.sin(TAU * (38 + 3 * Math.sin(t * 2)) * t) * env * 0.7) * 0.8; }); };
SFX.paper = sr => { const h = hp(0.15); return mk(sr, 0.3, t => h(rnd1()) * (Math.sin(Math.PI * Math.min(1, t / 0.3)) ** 2) * (0.5 + 0.5 * Math.sin(t * 120)) * 0.5); };
SFX.key = sr => mk(sr, 0.09, t => Math.tanh(Math.sin(TAU * 1500 * t) * Math.exp(-t * 50) * 0.9 + Math.sin(TAU * 3000 * t) * Math.exp(-t * 80) * 0.3) * 0.6);
SFX.buzz = sr => mk(sr, 0.4, t => { const sq = Math.sin(TAU * 140 * t) > 0 ? 1 : -1; return Math.tanh(sq * Math.exp(-t * 4) * 0.7 + Math.sin(TAU * 70 * t) * 0.4) * 0.6; });
// A heavy body into a wall or floor: a deep knock that falls in pitch, the crack of the surface, and a spray of dust and cloth.
SFX.impact = sr => { const l = lp(0.07), m = lp(0.3), h = hp(0.35); return mk(sr, 0.9, t => Math.tanh(Math.sin(TAU * (72 - 40 * Math.min(1, t * 3)) * t) * Math.exp(-t * 8) * 1.3 + m(rnd1()) * Math.exp(-t * 16) * 1.4 + h(rnd1()) * Math.exp(-t * 90) * 0.9 + l(rnd1()) * Math.exp(-t * 6) * 0.5 + Math.sin(TAU * 190 * t) * Math.exp(-t * 22) * 0.4) * 0.9); };
SFX.headset = sr => { let ph = 0, y = 0; return mk(sr, 2.2, t => { const k = t / 2.2; ph += TAU * (120 + 3200 * k * k) / sr; const a = 1 - Math.exp(-TAU * (400 + 7000 * k) / sr); y += a * (rnd1() - y); const gl = Math.random() < 0.02 * k ? rnd1() * 0.6 : 0; return Math.tanh(Math.sin(ph) * k * 0.5 + y * k * k * 0.9 + gl) * 0.8; }); };
SFX.zap = sr => { const h = hp(0.4); return mk(sr, 0.9, t => { const c = Math.random() < 0.08 ? rnd1() : 0; return Math.tanh(h(rnd1()) * Math.exp(-t * 4) * 1.2 + c * Math.exp(-t * 3) + Math.sin(TAU * (90 - 40 * t) * t) * Math.exp(-t * 5) * 0.9) * 0.85; }); };
SFX.targetBoom = sr => { let y = 0, ph = 0; return mk(sr, 1.0, t => { y += (1 - Math.exp(-TAU * (4200 * Math.exp(-t * 5) + 200) / sr)) * (rnd1() - y); ph += TAU * (110 * Math.exp(-t * 4) + 40) / sr; return Math.tanh(y * Math.exp(-t * 4) * 2.4 + Math.sin(ph) * Math.exp(-t * 4) * 1.0 + Math.sin(TAU * 1760 * t) * Math.exp(-t * 14) * 0.25) * 0.9; }); };
// A scream: a hoarse, strained voice. Pitch jumps cycle to cycle (jitter), each cycle's loudness varies (shimmer), half the cycles are weaker (period doubling, the growl),
// breath noise rides on the glottal pulse, the throat tightens as it climbs, and it breaks into a rasp near the end. No steady vibrato: that is what made it sing.
const screamGen = (sr, bad) => {
  const fmd = [[800, 150, 1], [1350, 190, 0.8], [2600, 320, 0.5], [3700, 450, 0.35]];
  const fm = fmd.map(([fc, bw, w]) => ({ fc, bw, w, y1: 0, y2: 0, r: 0, c: 0 }));
  const D = 2.6; let hc = 0, hv = 0, sph = 0, gate = 0, ph = 0, cyc = 0, jit = 0, shim = 1, dbl = 0, brk = 0, amp = 1, aw = 0, lpn = 0;
  const hpf = hp(0.08);
  return mk(sr, D, t => {
    const k = t / D, rise = Math.min(1, t / 0.32), fall = Math.max(0, (t - 1.5) / 1.0);
    // slow wandering pitch plus a hard register break now and then
    if (Math.random() < 0.0006) brk = 0.05 + Math.random() * 0.08; brk = Math.max(0, brk - 1 / sr);
    aw += (Math.random() * 2 - 1) * 0.0018; aw *= 0.9992;
    const f0 = (230 + 330 * rise * rise + 90 * Math.sin(t * 3.1 + 1) * rise - 150 * fall + 420 * aw) * (1 + jit) * (brk > 0 ? 1.55 : 1);
    ph += f0 / sr;
    if (ph >= 1) { ph -= 1; cyc++; jit = (Math.random() * 2 - 1) * (0.018 + 0.05 * rise); shim = 0.7 + Math.random() * 0.5; dbl = (cyc & 1) ? 0.55 + 0.25 * rise : 1; }
    // glottal pulse: sharp closure, plus breath noise that is loudest right at the closure
    const g = (1 - ph) * (1 - ph) * (ph < 0.02 ? ph / 0.02 : 1) * 2 - 0.5;
    lpn += 0.45 * (rnd1() - lpn);
    const breath = (rnd1() * 0.6 + lpn * 0.4) * (0.35 + 0.9 * Math.exp(-ph * 9)) * (0.6 + 0.8 * rise);
    const src = (g * shim * dbl) * (0.8 + 0.2 * rise) + breath * (0.5 + 0.5 * Math.min(1, fall * 2 + (brk > 0 ? 1 : 0)));
    // vowel opens from "uh" toward "ah" as it climbs; bandwidths widen with effort
    const op = Math.min(1, t / 0.5), strain = 1 + 0.9 * rise;
    fm[0].fc = 650 + 380 * op; fm[1].fc = 1150 + 300 * op; fm[2].fc = 2500 + 200 * Math.sin(t * 5); fm[3].fc = 3600;
    let o = 0;
    for (const f of fm) { f.r = Math.exp(-Math.PI * f.bw * strain / sr); f.c = 2 * f.r * Math.cos(TAU * f.fc / sr); const y = (1 - f.r) * src + f.c * f.y1 - f.r * f.r * f.y2; f.y2 = f.y1; f.y1 = y; o += y * f.w; }
    // loudness: hard attack, ragged sustain, ragged tail; a little throat rasp riding on top
    amp += ((0.75 + Math.random() * 0.5) - amp) * 0.002;
    const env = Math.min(1, t / 0.035) * Math.min(1, (D - t) / 0.9) * amp * (0.9 + 0.1 * Math.sin(t * 57));
    const rasp = hpf(rnd1()) * 0.5 * env * (0.4 + 0.6 * rise) * (1 + fall);
    let out = Math.tanh((o * 0.55 + rasp * 0.5) * env) * 0.9;
    if (bad) {   // Sunshine taking the voice: starts human, then the signal tears (sample-hold stutter, bit-crush, ring-mod, a sub-octave behind it, digital static)
      const c = Math.min(1, Math.max(0, (t - 0.45) / 1.5)), c2 = c * c;
      if (c > 0) {
        if (--hc <= 0) { hc = 1 + Math.floor(c2 * 14 * Math.random()); hv = out; }
        let y = out * (1 - c2 * 0.5) + hv * c2 * 0.5;
        const lv = 2 + Math.floor(120 * (1 - c)); y = Math.round(y * lv) / lv;
        y = y * (1 - 0.6 * c2 + 0.6 * c2 * Math.sign(Math.sin(TAU * (78 + 30 * Math.sin(t * 9)) * t)));
        sph += f0 * 0.5 / sr; y += Math.sin(TAU * sph) * 0.35 * c2 * env;
        if (Math.random() < 0.0012 * c2) gate = 0.004 + Math.random() * 0.02; if (gate > 0) { gate -= 1 / sr; y = rnd1() * 0.8 * c; }
        out = Math.tanh(y * (1 + c2 * 1.4)) * 0.9;
      }
    }
    return out;
  });
};
SFX.scream = sr => screamGen(sr, false);
SFX.screamX = sr => screamGen(sr, true);
// Wet, ugly sounds for Test 09: bone giving way, then flesh.
SFX.crack = sr => { const h = hp(0.3), l = lp(0.15); return mk(sr, 0.9, t => {
  let o = 0; for (const [t0, a] of [[0, 1], [0.035, 0.8], [0.11, 0.6], [0.2, 0.35]]) { const d = t - t0; if (d >= 0) { o += (h(rnd1()) * 0.8 + Math.sin(TAU * (900 + 1700 * Math.exp(-d * 90)) * d) * 0.6) * Math.exp(-d * 80) * a; } }
  return Math.tanh(o * 1.6 + Math.sin(TAU * (80 - 30 * t) * t) * Math.exp(-t * 18) * 0.9 + l(rnd1()) * Math.exp(-t * 12) * 0.8) * 0.9; }); };
SFX.squelch = sr => { let y1 = 0, y2 = 0, gate = 0, gc = 0; return mk(sr, 1.6, t => {
  if (--gc <= 0) { gc = 200 + Math.floor(Math.random() * 1200); gate = Math.random() < 0.7 ? 1 : 0.25; }
  const fc = 260 + 700 * Math.exp(-t * 2.2) * (0.6 + 0.4 * Math.sin(t * 31)), c = Math.exp(-Math.PI * 140 / sr), cc = 2 * c * Math.cos(TAU * fc / sr);
  const y = (1 - c) * rnd1() * 6 * gate + cc * y1 - c * c * y2; y2 = y1; y1 = y;
  const env = Math.min(1, t / 0.01) * Math.exp(-t * 2.4) * (0.55 + 0.45 * Math.sin(t * 47 + Math.sin(t * 13) * 3));
  const pop = (Math.random() < 0.004 ? 1 : 0) * Math.sin(TAU * (140 + 220 * Math.random()) * t) * Math.exp(-t * 3) * 0.5;
  return Math.tanh(y * 2.2 * env + pop) * 0.85 * Math.min(1, (1.6 - t) / 0.3); }); };
SFX.creak = sr => { let ph = 0, y = 0; return mk(sr, 0.9, t => { ph += TAU * (180 + 120 * Math.sin(t * 9) + 60 * t) / sr; y += 0.3 * (rnd1() - y); return Math.tanh(((ph % TAU) / TAU * 2 - 1) * 0.5 * Math.sin(Math.PI * t / 0.9) + y * 0.25 * Math.sin(Math.PI * t / 0.9)) * 0.5; }); };
// A helicopter: blade slap at 14 Hz over a turbine whine and a low rotor body. Seamless loop.
// A helicopter: the main rotor's blade pass (20 Hz) as a hard slap on a low thump, a tail rotor buzz, a turbine whine and the engine's rumble. Whole cycles in 4 s, so it loops without a click.
// The cut to black: a slam, then a sub note that drops and keeps rolling for seconds. A slight overdrive gives it body on small speakers.
SFX.blackBoom = sr => { const slam = lp(0.22), rum = lp(0.025), air = lp(0.006); let ph = 0; return mk(sr, 4.5, t => {
  ph += (30 + 75 * Math.exp(-t * 5)) / sr;
  const sub = Math.sin(TAU * ph) * Math.exp(-t * 0.85) * 1.5;
  const hit = slam(rnd1()) * Math.exp(-t * 14) * 2.4;
  const roll = (rum(rnd1()) * 3 + air(rnd1()) * 7) * Math.exp(-t * 1.1);
  return Math.tanh((sub + hit + roll) * 1.8) * 0.98; }); };
SFX.heliLoop = sr => { const n = Math.floor(4 * sr), d = new Float32Array(n), nb = lp(0.06), nh = hp(0.15), lo = lp(0.012);
  for (let i = 0; i < n; i++) { const t = i / sr, ph = (t * 20) % 1, slap = Math.exp(-ph * 14) * (0.75 + 0.25 * Math.sin(TAU * 0.5 * t)), body = nb(rnd1());
    let thump = 0; for (let k = 1; k <= 9; k++) thump += Math.sin(TAU * k * 20 * t + k * 0.6) / (k * 0.9);
    const tail = Math.sin(TAU * 96 * t) * (0.5 + 0.5 * Math.sin(TAU * 96 * t + 1.3)) * 0.1, whine = Math.sin(TAU * 2400 * t + Math.sin(TAU * 0.75 * t) * 2) * 0.03 + Math.sin(TAU * 4800 * t) * 0.012;
    d[i] = Math.tanh(nh(rnd1()) * slap * 1.4 + body * slap * 2.2 + thump * 0.34 * (0.5 + slap) + tail + whine + lo(rnd1()) * 5 * 0.6) * 0.72; }
  const x = Math.floor(0.06 * sr), out = new Float32Array(n - x); for (let i = 0; i < n - x; i++) out[i] = i < x ? d[i] * (i / x) + d[n - x + i] * (1 - i / x) : d[i];
  return out; };
SFX.powerdown = sr => mk(sr, 1.1, t => { const f = 40 + 900 * Math.exp(-t * 6); return Math.tanh(Math.sin(TAU * f * t) * Math.exp(-t * 3) * 1.1 + (t < 0.01 ? 0.8 : 0)) * 0.7; });
SFX.glassCrack = sr => { const h = hp(0.5); return mk(sr, 0.35, t => Math.tanh(h(rnd1()) * Math.exp(-t * 30) * 1.4 + Math.sin(TAU * 2300 * t) * Math.exp(-t * 40) * 0.4) * 0.8); };
// A real blast: a pressure crack, a sub boom that falls in pitch, crackle from burning fuel, debris rattling down, and a rumble that darkens as it dies.
SFX.explosion = sr => { const lo = lp(0.02), mid = lp(0.12), hi = hp(0.4); let ph = 0, fl = 0.5; return mk(sr, 4.5, t => {
  const crack = hi(rnd1()) * Math.exp(-t * 55) * 1.4, wave = mid(rnd1()) * Math.exp(-t * 7) * 1.6; ph += TAU * (38 + 70 * Math.exp(-t * 5)) / sr;
  const sub = Math.sin(ph) * Math.exp(-t * 1.6) * 1.2, crackle = (Math.random() < 0.05 * Math.exp(-t * 0.5) ? rnd1() : 0) * Math.exp(-t * 0.9) * 1.1;
  const debris = (Math.random() < 0.012 * Math.exp(-t * 0.6) && t > 0.3 ? rnd1() : 0) * 0.8; fl += (Math.exp(-t * 0.8) - fl) * 0.001;
  return Math.tanh(crack + wave + sub + crackle + debris + lo(rnd1()) * Math.min(1, t / 0.15) * Math.exp(-t * 0.9) * 8) * 0.9; }); };
// Metal on concrete: a hard strike and inharmonic ringing that dies away unevenly.
SFX.clang = sr => { const h = hp(0.3), fs = [410, 690, 1190, 1870, 2650]; return mk(sr, 1.4, t => { let v = 0; fs.forEach((f, k) => (v += Math.sin(TAU * f * (1 + 0.004 * k) * t) * Math.exp(-t * (5 + k * 4)) / (k + 1)));
  return Math.tanh(v * 1.1 + h(rnd1()) * Math.exp(-t * 90) * 0.9 + Math.sin(TAU * 90 * t) * Math.exp(-t * 14) * 0.6) * 0.85; }); };
// A pane going: one hard crack, a low whump as the sheet lets go, then sixty shards, thick at first and thinning out, each its own bright ring, and a skitter of glass settling.
SFX.glassBreak = sr => { const ev = [], cr = hp(0.55), lo = lp(0.05), sk = hp(0.6), sk2 = lp(0.5); for (let i = 0; i < 90; i++) { const u = Math.random(); ev.push({ t: 0.012 + Math.pow(u, 1.8) * 1.9, f: 2200 + Math.random() * 6200, a: (0.25 + Math.random() * 0.75) * (1 - u * 0.6), d: 18 + Math.random() * 30 }); }
  return mk(sr, 2.8, t => { let v = cr(rnd1()) * Math.exp(-t * 230) * 1.6 + Math.sin(TAU * (96 - 36 * Math.min(1, t * 4)) * t) * Math.exp(-t * 14) * 0.8 + lo(rnd1()) * Math.exp(-t * 20) * 1.1;
    for (const e of ev) { const q = t - e.t; if (q > 0 && q < 0.25) v += Math.sin(TAU * e.f * q) * Math.exp(-q * e.d) * e.a * 0.35; }
    v += sk(sk2(rnd1())) * (Math.random() < 0.35 ? 1 : 0.2) * Math.exp(-t * 1.5) * Math.min(1, t / 0.08) * 0.25;
    return Math.tanh(v) * 0.9; }); };
SFX.construct = sr => { let ph = 0; return mk(sr, 1.6, t => { const k = t / 1.6; ph += TAU * (200 + 1800 * k) / sr; return Math.tanh(Math.sin(ph) * Math.sin(Math.PI * k) * 0.4 * (0.6 + 0.4 * Math.sin(t * 60))) * 0.7; }); };
SFX.powerDown = sr => { let ph = 0, ph2 = 0, y = 0; return mk(sr, 4.6, t => {
  const k = Math.min(1, t / 4.2), f = 900 * Math.pow(0.04, k) + 28;           // whirring pitch falling away
  ph += TAU * f / sr; ph2 += TAU * (f * 2.01 + 6 * Math.sin(t * 24)) / sr;
  y += (1 - Math.exp(-TAU * (200 + 3000 * (1 - k)) / sr)) * (rnd1() - y);
  const env = Math.min(1, t / 0.05) * (0.85 + 0.15 * Math.sin(t * 31)) * Math.exp(-Math.max(0, t - 2.4) * 0.9) * (t < 4.2 ? 1 : Math.max(0, (4.6 - t) / 0.4));
  const thump = Math.sin(TAU * 46 * t) * Math.exp(-t * 4) * 0.9;
  return Math.tanh((Math.sin(ph) * 0.6 + Math.sin(ph2) * 0.25 + y * 0.35 * (1 - k)) * env * 1.3 + thump) * 0.85;
}); };
SFX.lavaSink = sr => { let y = 0, ph = 0; return mk(sr, 2.6, t => {
  const k = Math.min(1, t / 2.4);
  y += (1 - Math.exp(-TAU * (900 * Math.exp(-t * 1.6) + 120) / sr)) * (rnd1() - y);                  // hiss, then muffled
  ph += TAU * (60 - 22 * k) / sr;
  const pop = (Math.sin(TAU * 3.1 * t) > 0.93 ? 1 : 0) * Math.sin(TAU * (180 + 260 * Math.sin(t * 40)) * t) * 0.5; // bubbles
  const splash = rnd1() * Math.exp(-t * 9) * 0.9;
  return Math.tanh(y * 1.1 * Math.exp(-t * 0.9) + Math.sin(ph) * 0.8 * Math.exp(-t * 0.7) + pop * Math.exp(-t * 0.8) + splash) * 0.85 * Math.min(1, (2.6 - t) / 0.5);
}); };
const click = (sr, secs, f1, f2, d1, amp = 1) => { const h = hp(0.35); return mk(sr, secs, t => Math.tanh((Math.sin(TAU * f1 * t) * Math.exp(-t * d1) + Math.sin(TAU * f2 * t) * Math.exp(-t * d1 * 1.4) * 0.6 + h(rnd1()) * Math.exp(-t * d1 * 2.2) * 0.8) * amp) * 0.8); };
// Neon sign stutter: a crackle of arcing noise over a short mains hum. Nothing like the door buzzer.
SFX.signZap = sr => { const h = hp(0.25), l = lp(0.2); return mk(sr, 0.5, t => {
  const arc = (Math.random() < 0.18 ? rnd1() : 0) * Math.exp(-t * 14);
  const hum = Math.sin(TAU * 100 * t) * 0.25 + Math.sin(TAU * 200 * t) * 0.12 + Math.sin(TAU * 300 * t) * 0.06;
  const tick = h(rnd1()) * Math.exp(-t * 160) * 0.7;
  return Math.tanh(arc * 0.9 + l(rnd1()) * 0.08 * Math.exp(-t * 7) + hum * Math.exp(-t * 9) * (t < 0.04 ? t / 0.04 : 1) + tick) * 0.75; }); };
SFX.thunder = sr => { const l = lp(0.02), h = hp(0.3); return mk(sr, 4.2, t => Math.tanh(h(rnd1()) * Math.exp(-t * 25) * 1.4 + l(rnd1()) * Math.min(1, t / 0.08) * Math.exp(-t * 0.9) * 9 + Math.sin(TAU * (42 + 8 * Math.sin(t * 3)) * t) * Math.exp(-t * 1.1) * 0.7) * 0.9); };
SFX.rainLoop = sr => {   // seamless: the last 0.4 s is cross-faded into the first
  const n = Math.floor(4 * sr), x = Math.floor(0.4 * sr), d = new Float32Array(n), h = hp(0.2), l = lp(0.5);
  for (let i = 0; i < n; i++) d[i] = h(l(rnd1())) * 0.35 * (0.8 + 0.2 * Math.sin(i / sr * 3));
  const out = new Float32Array(n - x);
  for (let i = 0; i < n - x; i++) out[i] = i < x ? d[i] * (i / x) + d[n - x + i] * (1 - i / x) : d[i];
  return out;
};
// Corrupted static for the halls: tape hiss with a mains hum and random digital pops. Seamless loop.
SFX.staticBed = sr => {
  const n = Math.floor(5 * sr), x = Math.floor(0.5 * sr), d = new Float32Array(n), h = hp(0.12), l = lp(0.35); let hold = 0, cnt = 0, pop = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if (--cnt <= 0) { cnt = 4 + Math.floor(Math.random() * 40); hold = rnd1(); }
    if (Math.random() < 0.0004) pop = rnd1();
    pop *= 0.995;
    d[i] = h(l(rnd1())) * 0.32 + Math.sin(TAU * 50 * t) * 0.05 + Math.sin(TAU * 150 * t) * 0.02 + hold * 0.07 * (Math.sin(t * 7) > 0.3 ? 1 : 0.2) + pop * 0.5;
  }
  const out = new Float32Array(n - x);
  for (let i = 0; i < n - x; i++) out[i] = i < x ? d[i] * (i / x) + d[n - x + i] * (1 - i / x) : d[i];
  return out;
};
// A digital stutter: gated, bit-crushed noise and a stuck tone.
SFX.glitch = sr => { let hold = 0, cnt = 0, gate = 1, gc = 0, ph = 0, f = 300 + Math.random() * 900; return mk(sr, 0.38, t => {
  if (--cnt <= 0) { cnt = 6 + Math.floor(Math.random() * 60); hold = rnd1(); }
  if (--gc <= 0) { gc = Math.floor(sr * (0.012 + Math.random() * 0.05)); gate = Math.random() < 0.65 ? 1 : 0; f = 200 + Math.random() * 1400; }
  ph += TAU * f / sr;
  const tone = Math.sin(ph) > 0 ? 0.35 : -0.35;
  return Math.tanh((hold * 0.8 + tone) * gate * Math.exp(-t * 5)) * 0.8; }); };
// A system error chime: a harsh two-note square beep with a click.
SFX.errBeep = sr => { const h = hp(0.3); return mk(sr, 0.3, t => { const f = t < 0.11 ? 740 : 560, sq = Math.sin(TAU * f * t) > 0 ? 1 : -1; return Math.tanh(sq * 0.4 * Math.exp(-(t % 0.11) * 14) + h(rnd1()) * Math.exp(-t * 90) * 0.5) * 0.7; }); };
// The hole in the floor: a very low drone that swells and breathes.
SFX.voidDrone = sr => { const n = Math.floor(6 * sr), d = new Float32Array(n), l = lp(0.01); for (let i = 0; i < n; i++) { const t = i / sr; d[i] = Math.tanh((Math.sin(TAU * 34 * t + Math.sin(TAU * 0.5 * t) * 2) * 0.7 + Math.sin(TAU * 51 * t) * 0.3 + l(rnd1()) * 12) * (0.7 + 0.3 * Math.sin(TAU * t / 6 * 1))) * 0.7; } const x = Math.floor(0.6 * sr), out = new Float32Array(n - x); for (let i = 0; i < n - x; i++) out[i] = i < x ? d[i] * (i / x) + d[n - x + i] * (1 - i / x) : d[i]; return out; };
// Fluorescent tubes: a 120 Hz mains buzz with harmonics and a slow beat. Seamless (all periods fit the loop).
SFX.lightHum = sr => { const n = Math.floor(4 * sr), d = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr; d[i] = (Math.sin(TAU * 120 * t) * 0.5 + Math.sin(TAU * 240 * t) * 0.28 + Math.sin(TAU * 360 * t) * 0.14 + Math.sin(TAU * 480 * t) * 0.08) * (0.8 + 0.2 * Math.sin(TAU * 0.5 * t)); } return d; };
SFX.stepE = SFX.step;
// Jump-scare sting: a noise slap, a tritone of descending saws and a low boom, all at once.
SFX.jumpscare = sr => {
  let p1 = 0, p2 = 0; const saw = p => 2 * (p - Math.floor(p)) - 1;
  return mk(sr, 1.7, t => {
    const f = 880 * Math.exp(-t * 1.7) + 150; p1 += f / sr; p2 += f * 1.414 / sr;
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 2.4);
    return Math.tanh((saw(p1) + saw(p2)) * 0.55 * env + rnd1() * Math.exp(-t * 10) * 1.5 + Math.sin(TAU * 46 * t) * Math.exp(-t * 3) * 1.0) * 0.95;
  });
};
// The Corruption's roar: low, wrong and torn. A detuned sub-octave growl with violent FM, hard clipped and bit-crushed, a 30 Hz tremble
// that chops it like a throat, a high tearing scream buried underneath, and a sub that drops through the floor. Nothing in it is a note.
SFX.shriek = sr => {
  let a = 0, b = 0, c = 0, m1 = 0, m2 = 0, sc = 0, sub = 0, hold = 0, hc = 0, scr = 0; const h = hp(0.5), l = lp(0.06), l2 = lp(0.02);
  return mk(sr, 3.0, t => {
    const rise = Math.min(1, t / 0.35), fall = t > 2.0 ? Math.exp(-(t - 2.0) * 3.2) : 1;
    const jit = 1 + 0.06 * Math.sin(TAU * 53 * t) + 0.04 * Math.sin(TAU * 17.3 * t);
    const f = (62 + 150 * Math.pow(rise, 0.7) - (t > 2.0 ? (t - 2.0) * 70 : 0)) * jit;
    m1 += TAU * f * 1.41 / sr; m2 += TAU * f * 0.73 / sr;
    a += TAU * (f + Math.sin(m1) * f * 2.6) / sr; b += TAU * (f * 0.5 + Math.sin(m2) * f * 1.8) / sr; c += TAU * (f * 2.03 + Math.sin(m1 * 0.5) * f) / sr;
    const grl = 0.45 + 0.55 * Math.abs(Math.sin(TAU * (26 + 8 * Math.sin(t * 5)) * t));
    const saw = p => 2 * (p / TAU - Math.floor(p / TAU + 0.5));
    let v = (saw(a) * 0.7 + Math.sin(b) * 0.6 + saw(c) * 0.3) * grl;
    v = Math.tanh(v * 7) * 0.9;                                      // slam it into the wall
    if (--hc <= 0) { hc = 3 + Math.floor(Math.random() * 3); hold = Math.round(v * 5) / 5; }  // bit and sample crush
    v = v * 0.4 + hold * 0.6;
    scr += TAU * (1500 + 1900 * rise + Math.sin(TAU * 9 * t) * 300 + Math.sin(m1 * 2) * 500) / sr;
    const scream = Math.sin(scr) * 0.22 * rise * (t < 2.0 ? 1 : fall);                    // the scream, far under the roar
    sub += TAU * (48 - 22 * Math.min(1, t / 2.6)) / sr;
    const rumble = Math.sin(sub) * 0.9 * (0.6 + 0.4 * Math.sin(TAU * 6 * t)) + l(rnd1()) * 2.4;
    const breath = h(rnd1()) * 0.5 * rise + l2(rnd1()) * 1.5;
    const env = Math.min(1, t / 0.003) * fall;
    return Math.tanh((v * 1.5 + scream + breath * 0.5) * env * 1.5 + rumble * Math.exp(-t * 0.7) * 0.8) * 0.97;
  });
};

// The control room: a heart-rate monitor beep, the boss's heavy half-machine footstep, and a shout heard through thick glass.
SFX.ekg = sr => mk(sr, 0.14, t => Math.sin(TAU * 1050 * t) * Math.min(1, t / 0.002) * Math.exp(-t * 22) * 0.5);
SFX.bossStep = sr => { let ph = 0; const l = lp(0.05); return mk(sr, 0.7, t => {
  const th = Math.sin(TAU * (52 - 30 * t) * t) * Math.exp(-t * 9) * 1.2 + l(rnd1()) * Math.exp(-t * 14) * 2.2;
  ph += TAU * (900 + 300 * Math.sin(t * 30)) / sr;
  const clank = Math.sin(ph) * Math.exp(-t * 25) * 0.25 + Math.sin(TAU * 340 * t) * Math.exp(-t * 12) * 0.15;
  const servo = Math.sin(TAU * (220 + 500 * t) * t) * 0.08 * Math.exp(-t * 4) * Math.min(1, t / 0.05);
  return Math.tanh(th + clank + servo) * 0.9; }); };
SFX.muffled = sr => { let p = 0; const l1 = lp(0.05), l2 = lp(0.05); return mk(sr, 1.1, t => {
  p += TAU * (170 + 40 * Math.sin(TAU * 5 * t) + 60 * Math.min(1, t / 0.4)) / sr;
  const saw = 2 * ((p / TAU) % 1) - 1;
  return l2(l1(saw * 0.8 + rnd1() * 0.25)) * Math.min(1, t / 0.05) * Math.exp(-Math.max(0, t - 0.6) * 5) * 1.9; }); };

// The General's arm: a rising whine as it charges, then the beam.
SFX.laserCharge = sr => { let ph = 0; const l = lp(0.1); return mk(sr, 1.3, t => { const k = t / 1.3; ph += TAU * (140 + 1500 * k * k) / sr; return Math.tanh((Math.sin(ph) * 0.5 + Math.sin(ph * 2.01) * 0.2 + l(rnd1()) * 0.3 * k) * k * 1.6) * 0.8 * Math.min(1, t / 0.05); }); };
SFX.laserFire = sr => { let ph = 0, p2 = 0; const l = lp(0.15); return mk(sr, 1.5, t => { ph += TAU * (1900 - 1200 * Math.min(1, t * 1.2)) / sr; p2 += TAU * 70 / sr; const e = Math.min(1, t / 0.01) * Math.exp(-Math.max(0, t - 0.9) * 5);
  return Math.tanh((Math.sin(ph) * 0.35 + (2 * ((p2 / TAU) % 1) - 1) * 0.5 + l(rnd1()) * 0.8) * e * 1.5) * 0.9; }); };

// ======================= engine =======================
let ctx = null, master, sfxIn, dryIn, musicIn, sfxLP, musicLP, worker;
let slowRate = 1, muted = false, combat = 0, cur = null, pending = null;
const bufs = {}, musicBufs = {}, live = new Set(), waiters = [];
const MUSIC = ["stealthA", "stealthB", "agentFight", "cine", "epic", "actionA", "actionB", "digital", "obsEvil", "vrPuzzle", "villain", "obsFear", "evil"];
// Rendering the score takes seconds, so each finished track is kept in the browser (IndexedDB) and the next visit skips the render.
// The key follows the code that makes the music, so any edit to a track throws the old copy away.
const cacheKey = sr => { const src = musicWorker.toString(); let h = 5381; for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0; return "m" + h.toString(36) + "-" + sr; };
const idb = () => new Promise((res, rej) => { try { const q = indexedDB.open("sunshine-protocol", 1); q.onupgradeneeded = () => q.result.createObjectStore("music"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); } catch (e) { rej(e); } });
async function cacheGet(key) { try { const db = await idb(); return await new Promise(res => { const r = db.transaction("music").objectStore("music").get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch (e) { return null; } }
async function cachePut(key, val) { try { const db = await idb(); db.transaction("music", "readwrite").objectStore("music").put(val, key); } catch (e) {} }

function makeIR() {
  const sr = ctx.sampleRate, n = Math.floor(1.8 * sr), b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let y = 0; for (let i = 0; i < n; i++) { const t = i / sr; y += (0.5 - 0.4 * t / 1.8) * (rnd1() - y); d[i] = y * Math.exp(-t * 3.4) * 0.8; } }
  return b;
}
const VOICES = { default: { f0: 140 }, OPERATOR: { f0: 118, spd: 1, formS: 1 }, TECH: { f0: 176, spd: 1.08, formS: 1.14 }, YOU: { f0: 92, spd: 0.95, formS: 0.9 }, "???": { f0: 58, spd: 0.8, formS: 0.78, gain: 1.1 }, "GENERAL NULL": { f0: 58, spd: 0.8, formS: 0.78, gain: 1.1 }, CONTROL: { f0: 126, radio: true, gain: 1.2 }, "GENERAL THORNE": { f0: 205, spd: 0.97, formS: 1.14, radio: true, gain: 1.2 } };
const VOWELS = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [570, 840], [660, 1720]];
let talkBus = null, voiceIn = null;
// the sliders in the settings panel: music, sound effects (and ambience), voices
function applyVol() {
  if (!ctx || !voiceIn) return; const t = ctx.currentTime;
  master.gain.setTargetAtTime(muted ? 0 : 0.9 * settings.master, t, 0.05); musicIn.gain.setTargetAtTime(1.1 * settings.music, t, 0.05); sfxIn.gain.setTargetAtTime(settings.sfx, t, 0.05); dryIn.gain.setTargetAtTime(settings.sfx, t, 0.05); voiceIn.gain.setTargetAtTime(settings.voice, t, 0.05);
}
function stopCur(fade) {
  if (!cur) return;
  const c = cur, t = ctx.currentTime; cur = null;
  c.nodes.forEach(n => { n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(n.g.gain.value, t); n.g.gain.linearRampToValueAtTime(0, t + fade); try { n.src.stop(t + fade + 0.1); } catch (e) {} });
}
// Tracks with a second stem: it fades in with combat (or, on the stealth floor, when you are spotted).
const STEMS = { action: ["actionA", "actionB"], stealth: ["stealthA", "stealthB"] };
function startTrack(name, fade) {
  if (!ctx) { pending = { name, fade }; return; }
  if (cur && cur.name === name) return;
  const stems = STEMS[name] || [name];
  if (stems.some(s => !musicBufs[s])) { pending = { name, fade }; return; }
  pending = null; stopCur(fade);
  const t0 = ctx.currentTime, nodes = []; let cg = null;
  stems.forEach((s, i) => {
    const src = ctx.createBufferSource(); src.buffer = musicBufs[s]; src.loop = s !== "evil"; src.playbackRate.value = slowRate;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + fade);
    src.connect(g); let out = g;
    if (i === 1) { cg = ctx.createGain(); cg.gain.value = combat * 0.9; g.connect(cg); out = cg; }
    out.connect(musicIn); src.start(t0); nodes.push({ src, g });
  });
  cur = { name, nodes, cg };
}

export const audio = {
  init() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC({ latencyHint: "interactive" });
    const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const lowpass = () => { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 18000; f.Q.value = 0.5; return f; };
    master = gain(0.9);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master.connect(comp); comp.connect(ctx.destination);
    sfxIn = gain(1); sfxLP = lowpass(); sfxIn.connect(sfxLP); sfxLP.connect(master);
    const conv = ctx.createConvolver(); conv.buffer = makeIR(); const rg = gain(0.2); sfxLP.connect(conv); conv.connect(rg); rg.connect(master);
    dryIn = gain(1); dryIn.connect(master); voiceIn = gain(1); voiceIn.connect(master);
    musicIn = gain(1.1); musicLP = lowpass(); musicIn.connect(musicLP); musicLP.connect(master);
    applyVol(); onSettingsChange(applyVol);
    const sr = ctx.sampleRate;
    for (const k of Object.keys(SFX)) { const d = SFX[k](sr), b = ctx.createBuffer(1, d.length, sr); b.copyToChannel(d, 0); bufs[k] = b; }
    try {
      const key = cacheKey(sr);
      const got = (name, L, R) => {
        const b = ctx.createBuffer(2, L.length, sr); b.copyToChannel(L, 0); b.copyToChannel(R, 1); musicBufs[name] = b;
        for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].name === name) { waiters[i].res(); waiters.splice(i, 1); }
        if (pending) startTrack(pending.name, pending.fade);
      };
      Promise.all(MUSIC.map(n => cacheGet(key + n))).then(saved => {
        const todo = [];
        MUSIC.forEach((n, i) => { const c = saved[i]; if (c && c.L && c.R) got(n, c.L, c.R); else todo.push(n); });
        if (!todo.length) return;
        worker = new Worker(URL.createObjectURL(new Blob(["(" + musicWorker.toString() + ")()"], { type: "text/javascript" })));
        worker.onmessage = e => { const { name, L, R } = e.data; got(name, L, R); cachePut(key + name, { L, R }); };
        worker.postMessage({ sr, names: todo });
      });
    } catch (err) { console.warn("music worker failed", err); }
    if (pending) startTrack(pending.name, pending.fade);
  },
  // o: vol, rate, jitter (random pitch spread), pos {x,y,z}, bypass (skip the slow-motion stage)
  play(name, o = {}) {
    if (!ctx || !bufs[name]) return;
    const src = ctx.createBufferSource(); src.buffer = bufs[name];
    const base = (o.rate || 1) * (1 + (o.jitter ? rnd1() * o.jitter : 0));
    src.playbackRate.value = o.bypass ? base : base * slowRate;
    const g = ctx.createGain(); g.gain.value = o.vol == null ? 1 : o.vol; src.connect(g);
    let out = g, pn = null;
    if (o.pos) {
      pn = ctx.createPanner(); pn.panningModel = "equalpower"; pn.distanceModel = "inverse"; pn.refDistance = 3; pn.rolloffFactor = 1.2; pn.maxDistance = 80;
      if (pn.positionX) { pn.positionX.value = o.pos.x; pn.positionY.value = o.pos.y; pn.positionZ.value = o.pos.z; } else pn.setPosition(o.pos.x, o.pos.y, o.pos.z);
      g.connect(pn); out = pn;
    }
    out.connect(o.bypass ? dryIn : sfxIn);
    const rec = { src, base };
    if (!o.bypass) live.add(rec);
    src.onended = () => { live.delete(rec); g.disconnect(); if (pn) pn.disconnect(); };
    src.start();
  },
  // Resolves when a music track has finished rendering (used by the loading screen).
  ready(name) { return musicBufs[name] ? Promise.resolve() : new Promise(res => waiters.push({ name, res })); },
  // Looping ambience (rain). Returns a handle with stop(fade).
  loop(name, o = {}) {
    if (!ctx || !bufs[name]) return { rate() {}, set() {}, stop() {} };
    const src = ctx.createBufferSource(); src.buffer = bufs[name]; src.loop = true;
    const g = ctx.createGain(), t = ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.vol == null ? 0.5 : o.vol, t + (o.fade || 1));
    src.connect(g); g.connect(dryIn); src.start();
    return { rate(v) { src.playbackRate.setTargetAtTime(v, ctx.currentTime, 0.2); }, set(v, tc = 0.3) { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(v, ctx.currentTime, tc); }, stop(fade = 1) { const n = ctx.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(g.gain.value, n); g.gain.linearRampToValueAtTime(0, n + fade); try { src.stop(n + fade + 0.1); } catch (e) {} } };
  },
  // A voice for anyone who speaks: a short run of vowel blips shaped by two formants, one per syllable, pitched per speaker.
  // It follows the line: a question climbs, a sentence falls. It is not words. It is the sound of someone talking.
  talk(text, o = {}) {
    if (!ctx) return 0;
    const V = VOICES[o.voice] || VOICES.default, vol = (o.vol == null ? 0.55 : o.vol) * (V.gain || 1), start = ctx.currentTime + 0.03;
    if (talkBus) { const old = talkBus; old.gain.cancelScheduledValues(start); old.gain.setTargetAtTime(0, start, 0.03); setTimeout(() => { try { old.disconnect(); } catch (e) {} }, 500); }
    const bus = ctx.createGain(); talkBus = bus; let out = bus;
    if (V.radio) { const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1500; bp.Q.value = 0.9; bus.connect(bp); out = bp; }
    out.connect(voiceIn);
    const words = String(text).split(/\s+/).filter(Boolean), q = /\?\s*$/.test(text), ex = /!\s*$/.test(text), fs = V.formS || 1;
    const sylls = words.map(w => Math.max(1, Math.min(4, Math.round(w.replace(/[^a-z]/gi, "").length / 3)))), total = sylls.reduce((a, b) => a + b, 0) || 1;
    let t = start, idx = 0;
    words.forEach((w, wi) => {
      for (let s = 0; s < sylls[wi]; s++) {
        const c = (w.toLowerCase().charCodeAt(s % w.length) || 97), vw = VOWELS[c % VOWELS.length], dur = (0.07 + 0.03 * (c % 3)) / (V.spd || 1), pos = idx / total;
        const f0 = V.f0 * (1 + 0.15 * Math.sin(idx * 1.7 + w.length) + 0.05 * rnd1()) * (q ? 1 + 0.35 * pos : 1 - 0.18 * pos) * (ex ? 1.1 : 1);
        const osc = ctx.createOscillator(); osc.type = "sawtooth"; osc.frequency.setValueAtTime(f0 * 1.04, t); osc.frequency.linearRampToValueAtTime(f0 * 0.97, t + dur);
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.setTargetAtTime(0, t + dur * 0.55, dur * 0.18);
        const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g2 = ctx.createGain(); f1.type = f2.type = "bandpass"; f1.Q.value = f2.Q.value = 5; f1.frequency.value = vw[0] * fs; f2.frequency.value = vw[1] * fs; g2.gain.value = 0.55;
        osc.connect(f1); osc.connect(f2); f1.connect(g); f2.connect(g2); g2.connect(g); g.connect(bus);
        osc.start(t); osc.stop(t + dur + 0.12); t += dur + 0.035; idx++;
      }
      t += 0.07;
    });
    return t - start;
  },
  music(name, o = {}) { startTrack(name, o.fade == null ? 1.5 : o.fade); },
  stopMusic(fade = 1.5) { pending = null; if (ctx) stopCur(fade); },
  setCombat(v) { combat = clamp(v, 0, 1); if (ctx && cur && cur.cg) cur.cg.gain.setTargetAtTime(combat * 0.9, ctx.currentTime, 0.4); },
  // Game time scale in, slow-motion out: pitch and speed fall together, highs roll off.
  setTimeScale(ts) {
    if (!ctx) return;
    const r = Math.pow(clamp(ts, 0.08, 1), 0.5);
    if (Math.abs(r - slowRate) < 0.004) return;
    slowRate = r; const t = ctx.currentTime;
    live.forEach(s => s.src.playbackRate.setTargetAtTime(s.base * r, t, 0.05));
    if (cur) cur.nodes.forEach(n => n.src.playbackRate.setTargetAtTime(r, t, 0.08));
    const fc = 500 + 17500 * Math.pow(clamp(ts, 0, 1), 1.5);
    sfxLP.frequency.setTargetAtTime(fc, t, 0.05); musicLP.frequency.setTargetAtTime(fc, t, 0.08);
  },
  setListener(p, f) {
    if (!ctx) return; const L = ctx.listener;
    if (L.positionX) { L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
  },
  toggleMute() { muted = !muted; if (ctx) master.gain.value = muted ? 0 : 0.9 * settings.master; return muted; }
};

export const __test = { SFX, musicWorker };
