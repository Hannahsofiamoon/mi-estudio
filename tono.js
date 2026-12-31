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
function afinar(x, { raiz, escala, fuerza }, prog = () => {}) {
  const y = bajarMuestreo(x), paso = 60, N = Math.floor(y.length / paso), f = new Float32Array(N), esc = ESCALAS[escala];
  for (let i = 0; i < N; i++) { f[i] = notaEn(y, Math.round(i * paso - (VENT + LMAX) / 2)); if (i % 1000 === 0) prog(i / N * .9); }
  const g = f.slice(); for (let i = 2; i < N - 2; i++) { const v = [f[i - 2], f[i - 1], f[i], f[i + 1], f[i + 2]].sort((a, b) => a - b); g[i] = v[2]; }
  // cuánto hay que mover cada pedacito
  const cant = [.6, .88, 1][fuerza], suav = [.95, .8, 0][fuerza], raz = new Float32Array(N).fill(1); let c = 0, antes = null, hueco = 9;
  for (let i = 0; i < N; i++) { if (!g[i]) { if (++hueco > 6) { antes = null; } continue; } const m = midi(g[i]); antes = notaCercana(m, raiz, esc, antes); const q = (antes - m) * cant; c = hueco > 6 ? q : c * suav + q * (1 - suav); hueco = 0; raz[i] = Math.pow(2, c / 12); }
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
if (typeof document === 'undefined') onmessage = ({ data }) => { try { const o = afinar(data.x, data, p => postMessage({ p })); postMessage({ o }, [o.buffer]); } catch (e) { postMessage({ error: String(e) }); } };
