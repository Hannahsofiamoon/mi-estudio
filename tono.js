// Detecta la nota de una voz y la afina (autotune). Se usa en la página (afinador) y aparte, sin trabar la pantalla.
const TSR = 48000, DEC = 4, TR = TSR / DEC, LMIN = 12, LMAX = 172, VENT = 300;
function bajarMuestreo(x) { const n = Math.floor(x.length / DEC), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = (x[i * 4] + x[i * 4 + 1] + x[i * 4 + 2] + x[i * 4 + 3]) / 4; return o; }
const dif = new Float32Array(LMAX + 2);
function notaEn(y, a) { // frecuencia en Hz desde la muestra a, o 0 si no hay nota clara
  if (a < 0 || a + VENT + LMAX + 1 >= y.length) return 0;
  let e = 0; for (let i = 0; i < VENT; i++) e += y[a + i] * y[a + i]; if (e / VENT < 1e-5) return 0;
  let suma = 0; dif[0] = 1;
  for (let l = 1; l <= LMAX; l++) { let s = 0; for (let i = 0; i < VENT; i++) { const v = y[a + i] - y[a + i + l]; s += v * v; } suma += s; dif[l] = suma ? s * l / suma : 1; }
  for (let l = LMIN; l < LMAX; l++) if (dif[l] < .18) {
    while (l + 1 < LMAX && dif[l + 1] < dif[l]) l++;
    const p = dif[l - 1], q = dif[l], r = dif[l + 1], k = p - 2 * q + r; return TR / (l + (k ? (p - r) / (2 * k) : 0));
  }
  return 0;
}
const midi = f => 69 + 12 * Math.log2(f / 440);
const ESCALAS = { mayor: [0, 2, 4, 5, 7, 9, 11], menor: [0, 2, 3, 5, 7, 8, 10], todas: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
function notaCercana(m, raiz, esc, antes) {
  let mejor = Math.round(m), d = 99; for (let n = Math.floor(m) - 2; n <= m + 3; n++) if (esc.includes(((n - raiz) % 12 + 12) % 12)) { const k = Math.abs(n - m) - (n === antes ? .2 : 0); if (k < d) { d = k; mejor = n; } }
  return mejor;
}
function afinar(x, { raiz, escala, fuerza = 1, semi }, prog = () => {}) { // con `semi` sube o baja la voz esos medios tonos, sin que suene a ardilla
  const y = bajarMuestreo(x), paso = 60, N = Math.floor(y.length / paso), f = new Float32Array(N), esc = ESCALAS[escala];
  for (let i = 0; i < N; i++) { f[i] = notaEn(y, Math.round(i * paso - (VENT + LMAX) / 2)); if (i % 1000 === 0) prog(i / N * .9); }
  const g = f.slice(); for (let i = 2; i < N - 2; i++) { const v = [f[i - 2], f[i - 1], f[i], f[i + 1], f[i + 2]].sort((a, b) => a - b); g[i] = v[2]; }
  // cuánto hay que mover cada pedacito
  const cant = [.6, .88, 1][fuerza], suav = [.95, .8, 0][fuerza], raz = new Float32Array(N).fill(1); let c = 0, antes = null, hueco = 9;
  for (let i = 0; i < N; i++) { if (!g[i]) { if (++hueco > 6) { antes = null; } continue; } if (semi != null) { raz[i] = Math.pow(2, semi / 12); hueco = 0; continue; } const m = midi(g[i]); antes = notaCercana(m, raiz, esc, antes); const q = (antes - m) * cant; c = hueco > 6 ? q : c * suav + q * (1 - suav); hueco = 0; raz[i] = Math.pow(2, c / 12); }
  // marcas: una por cada vibración de la voz
  const L = x.length, mk = [0], hop = paso * DEC, idx = s => Math.min(N - 1, Math.max(0, Math.round(s / hop)));
  for (;;) {
    const u = mk[mk.length - 1], h = g[idx(u)]; let s;
    if (h) { const P = TSR / h, a = Math.floor(u + P * .8), b = Math.ceil(u + P * 1.2); let top = -9; s = Math.round(u + P); for (let i = a; i <= b && i < L; i++) { const v = x[i] - Math.abs(i - u - P) / P * .15 * Math.abs(x[i]); if (v > top) { top = v; s = i; } } }
    else s = u + hop;
    if (s >= L) break; mk.push(s);
  }
  mk.push(L);
  // se vuelve a armar la voz con las vibraciones más juntas o más separadas
  const o = new Float32Array(L), w = new Float32Array(L); let t = 0, j = 0;
  while (t < L) {
    while (j < mk.length - 2 && Math.abs(mk[j + 1] - t) <= Math.abs(mk[j] - t)) j++;
    const m = mk[j], iz = j ? m - mk[j - 1] : hop, de = mk[j + 1] - m, T = Math.round(t);
    for (let k = -iz; k < de; k++) { const p = T + k, q = m + k; if (p < 0 || p >= L || q < 0 || q >= L) continue; const v = .5 + .5 * Math.cos(Math.PI * k / (k < 0 ? iz : de)); o[p] += x[q] * v; w[p] += v; }
    const r = g[idx(m)] ? raz[idx(m)] : 1; t = r === 1 && T === m ? mk[j + 1] : t + Math.max(20, de / r);
  }
  for (let i = 0; i < L; i++) o[i] /= Math.max(w[i], .6);
  prog(1); return o;
}
/* ---------- Velocidad y tono para cualquier audio ---------- */
function estirar(cs, f) { // f = duración nueva entre duración original; no cambia el tono
  const N = 2048, H = 1024, B = 480, L = cs[0].length, M = Math.round(L * f), o = cs.map(() => new Float32Array(M)), w = new Float32Array(M), v = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / N)), Z = 8192;
  cs = cs.map(c => { const q = new Float32Array(L + 2 * Z); q.set(c, Z); return q; });
  const x = cs.length > 1 ? cs[0].map((a, i) => (a + cs[1][i]) / 2) : cs[0]; let ant = 0;
  for (let k = -1; k * H < M; k++) {
    const ideal = Math.round(k * H / f); let p = ideal;
    if (k > -1) {
      const ref = ant + H; let mejor = -2;
      const prueba = (q, paso) => { let s = 0, e = 1e-9; for (let i = 0; i < H; i += paso) { const a = x[Z + ref + i], b = x[Z + q + i]; s += a * b; e += b * b; } const c = s / Math.sqrt(e); if (c > mejor + 1e-9) { mejor = c; p = q; } };
      prueba(ref - ideal > B || ideal - ref > B ? ideal : ref, 5); for (let d = -B; d <= B; d += 6) prueba(ideal + d, 5); const c = p; mejor = -2; for (let d = -5; d <= 5; d++) prueba(c + d, 3);
    }
    for (let i = 0; i < N; i++) { const a = k * H + i; if (a < 0 || a >= M) continue; w[a] += v[i]; for (let c = 0; c < cs.length; c++) o[c][a] += cs[c][Z + p + i] * v[i]; }
    ant = p;
  }
  for (const c of o) for (let i = 0; i < M; i++) c[i] /= Math.max(w[i], .1);
  return o;
}
function transponer(cs, semi) { // cambia el tono y también el color de la voz (ardilla o monstruo)
  const r = Math.pow(2, semi / 12), L = cs[0].length;
  return estirar(cs, r).map(y => { const o = new Float32Array(L); for (let i = 0; i < L; i++) { const p = i * r, k = Math.floor(p), t = p - k, a = y[k - 1] || 0, b = y[k] || 0, c = y[k + 1] || 0, d = y[k + 2] || 0; o[i] = b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); } return o; });
}
/* ---------- Espectro: quitar ruido, detectar tono y BPM ---------- */
function fft(re, im, inv) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let l = 2; l <= n; l <<= 1) { const a = 2 * Math.PI / l * (inv ? 1 : -1), cr = Math.cos(a), ci = Math.sin(a), h = l >> 1; for (let i = 0; i < n; i += l) { let wr = 1, wi = 0; for (let k = i; k < i + h; k++) { const q = k + h, xr = re[q] * wr - im[q] * wi, xi = re[q] * wi + im[q] * wr; re[q] = re[k] - xr; im[q] = im[k] - xi; re[k] += xr; im[k] += xi; const t = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = t; } } }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
function quitaRuido(x, fuerza = 1, prog = () => {}) { // aprende el ruido de los ratos callados y lo baja
  const N = 1024, H = 256, h = N / 2 + 1, L = x.length, F = Math.ceil(L / H) + 3, v = Float32Array.from({ length: N }, (_, i) => Math.sqrt(.5 - .5 * Math.cos(2 * Math.PI * i / N)));
  const re = new Float64Array(N), im = new Float64Array(N), lee = k => { const a = (k - 3) * H; let e = 0; for (let i = 0; i < N; i++) { const s = x[a + i] || 0; e += s * s; re[i] = s * v[i]; im[i] = 0; } return e; };
  const en = []; for (let k = 3; k < F - 4; k += Math.max(1, Math.floor(F / 3000))) { let e = 0; const a = (k - 3) * H; for (let i = 0; i < N; i += 4) e += (x[a + i] || 0) ** 2; if (e > 1e-9) en.push([e, k]); }
  if (en.length < 8) return x.slice(); en.sort((a, b) => a[0] - b[0]);
  const cal = en.slice(0, Math.max(8, Math.floor(en.length * .08))).slice(0, 200), ruido = new Float64Array(h); for (const [, k] of cal) { lee(k); fft(re, im); for (let i = 0; i < h; i++) ruido[i] += Math.hypot(re[i], im[i]) / cal.length; }
  const g = new Float64Array(h).fill(1), o = new Float32Array(L), piso = [.25, .1, .04][fuerza], mult = [1.6, 2.2, 3][fuerza];
  for (let k = 0; k < F; k++) {
    lee(k); fft(re, im); const q = new Float64Array(h); for (let i = 0; i < h; i++) { const m = Math.hypot(re[i], im[i]), z = mult * ruido[i] / (m + 1e-12); q[i] = Math.max(piso, 1 - z * z); }
    for (let i = 0; i < h; i++) { const s = (q[Math.max(0, i - 1)] + 2 * q[i] + q[Math.min(h - 1, i + 1)]) / 4; g[i] = s > g[i] ? s * .8 + g[i] * .2 : s * .25 + g[i] * .75; re[i] *= g[i]; im[i] *= g[i]; if (i && i < N / 2) { re[N - i] = re[i]; im[N - i] = -im[i]; } }
    fft(re, im, true); const a = (k - 3) * H; for (let i = 0; i < N; i++) if (a + i >= 0 && a + i < L) o[a + i] += re[i] * v[i] / 2; if (k % 2000 === 0) prog(k / F);
  }
  return o;
}
function tonoDe(x) { // qué tono y escala tiene la canción
  const y = bajarMuestreo(x), N = 4096, c = new Float64Array(12), n = Math.min(240, Math.floor(y.length / N)), re = new Float64Array(N), im = new Float64Array(N); if (n < 2) return null;
  for (let k = 0; k < n; k++) { const a = Math.floor(k * (y.length - N) / n); let e = 0; for (let i = 0; i < N; i++) { re[i] = y[a + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; e += re[i] * re[i]; } if (e < 1e-3) continue; fft(re, im); const p = new Float64Array(12); let s = 1e-9; for (let i = 28; i < 700; i++) { const m = Math.hypot(re[i], im[i]); if (m < Math.hypot(re[i - 1], im[i - 1]) || m < Math.hypot(re[i + 1], im[i + 1])) continue; const q = ((Math.round(midi(i * TR / N)) % 12) + 12) % 12; p[q] += m; s += m; } for (let i = 0; i < 12; i++) c[i] += p[i] / s; }
  const P = { mayor: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], menor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
  const cor = (a, b) => { const A = a.reduce((p, q) => p + q) / 12, B = b.reduce((p, q) => p + q) / 12; let n = 0, d = 0, e = 0; for (let i = 0; i < 12; i++) { n += (a[i] - A) * (b[i] - B); d += (a[i] - A) ** 2; e += (b[i] - B) ** 2; } return n / Math.sqrt(d * e + 1e-12); };
  let m = null; for (const escala in P) for (let raiz = 0; raiz < 12; raiz++) { const v = cor([...c.keys()].map(i => c[(i + raiz) % 12]), P[escala]); if (!m || v > m.v) m = { raiz, escala, v }; } return m;
}
function bpmDe(x) {
  const y = bajarMuestreo(x), h = 60, n = Math.min(24000, Math.floor(y.length / h)), e = new Float64Array(n), f = new Float64Array(n); if (n < 800) return 0;
  for (let i = 0; i < n; i++) { let s = 1e-6; for (let j = i * h; j < i * h + h; j++) s += y[j] * y[j]; e[i] = Math.log(s); } let md = 0; for (let i = 2; i < n; i++) { f[i] = Math.max(0, e[i] - (e[i - 1] + e[i - 2]) / 2); md += f[i] / n; } for (let i = 0; i < n; i++) f[i] -= md;
  const ac = new Map(), A = l => { if (!ac.has(l)) { let s = 0; for (let i = 0; i + l < n; i++) s += f[i] * f[i + l]; ac.set(l, s / (n - l)); } return ac.get(l); }, I = l => { const k = Math.floor(l); return A(k) * (1 - l + k) + A(k + 1) * (l - k); };
  let m = [0, -1]; const ver = (b, K) => { let s = 0; for (let k = 1; k <= K; k++) s += I(k * 12000 / b); return s / K * Math.exp(-.5 * (Math.log2(b / 110) / .9) ** 2); };
  for (let b = 60; b <= 190; b++) { const s = ver(b, 4); if (s > m[1]) m = [b, s]; } const c = m[0]; m = [c, -1]; for (let b = c - 1.5; b <= c + 1.5; b += .1) { const s = ver(b, 12); if (s > m[1]) m = [b, s]; } return m[1] > 0 ? Math.round(m[0]) : 0;
}
const OPS = { voz: (c, o, p) => c.map(x => afinar(x, { semi: o.semi }, p)), tono: (c, o) => transponer(c, o.semi), velocidad: (c, o) => estirar(c, 100 / o.vel), ruido: (c, o, p) => c.map(x => quitaRuido(x, o.fuerza, p)), reves: c => c.map(x => x.reverse()),
  parejar: c => { let m = 1e-6; for (const x of c) for (const v of x) if (Math.abs(v) > m) m = Math.abs(v); const g = Math.min(30, .89 / m); return c.map(x => x.map(v => v * g)); } };
if (typeof document === 'undefined') onmessage = ({ data }) => {
  try {
    const p = p => postMessage({ p }); if (data.op) { const cs = OPS[data.op](data.cs, data, p); postMessage({ cs }, cs.map(c => c.buffer)); } else if (data.ver) postMessage({ r: data.ver === 'bpm' ? bpmDe(data.x) : tonoDe(data.x) }); else { const o = afinar(data.x, data, p); postMessage({ o }, [o.buffer]); }
  } catch (e) { postMessage({ error: String(e) }); }
};
