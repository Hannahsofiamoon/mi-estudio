'use strict';
/* Línea de tiempo: carriles, regla con compases, rayita, onda en vivo, arrastrar, recortar y zoom.
   Cada elemento de song.tracks es un "pedazo" de audio; los que comparten `lane` van en el mismo carril. */
const LI = $('linea'), CO = $('contenido'), TE = $('tela'), RE = $('regla'), CB = $('cabs'), SE = $('sel');
const COLORES = ['#8fd9c6', '#f2a07b', '#8db8f5', '#e9c46a', '#c9a2f2', '#9fd67a', '#f08fae', '#7fd0e6'];
let ppb = +pref('zoom', 64), elegido = null, carrilRec = null, iman = pref('iman', '1') === '1', manual = 0;
const compasS = () => pulso() * song.num, pps = () => ppb / compasS(), anchoCab = () => CB.offsetWidth, altoC = () => innerHeight <= 520 ? 54 : 68;
const vista = () => Math.max(10, LI.clientWidth - anchoCab());

function normaliza(s) { // canciones viejas: cada pista es su propio carril
  const col = new Map();
  for (const t of s.tracks) { t.lane ??= t.id; if (t.color == null) t.color = col.has(t.lane) ? col.get(t.lane) : col.size % COLORES.length; col.set(t.lane, t.color); }
}
function carriles() {
  const m = new Map(); for (const t of song.tracks) { if (!m.has(t.lane)) m.set(t.lane, []); m.get(t.lane).push(t); }
  if (grab && grab.s === song && !m.has(grab.carril)) m.set(grab.carril, []);
  return [...m].map(([id, clips]) => ({ id, clips, nombre: clips.length ? clips[0].pista || clips[0].name : 'Grabando…', color: COLORES[clips.length ? clips[0].color : m.size - 1 & 7] }));
}
const delCarril = id => song.tracks.filter(t => t.lane === id);
const aplica = (id, o) => { for (const t of delCarril(id)) Object.assign(t, o); };
const pedazo = () => elegido && song ? song.tracks.find(t => t.id === elegido) : null;
const seg = (t, fino) => { // acomoda al tiempo si está cerca de una línea
  if (!iman) return Math.max(0, t); const p = pulso() / (ppb / song.num > 60 ? 4 : 1), g = Math.round(t / p) * p; return Math.max(0, Math.abs(g - t) * pps() < (fino || 9) ? g : t);
};

/* ---------- Ondas ---------- */
const finas = new Map(), topes = new WeakMap();
function fina(t) { // 100 puntos por segundo, solo de los audios que ya están cargados
  const k = clave(t); if (finas.has(k)) return finas.get(k); const b = bufs.get(k); if (!b) return null;
  const d = b.getChannelData(0), n = Math.ceil(d.length / 480), o = new Uint8Array(n);
  for (let i = 0; i < n; i++) { let m = 0; for (let j = i * 480, z = Math.min(d.length, j + 480); j < z; j += 5) { const v = Math.abs(d[j]); if (v > m) m = v; } o[i] = Math.min(255, m * 255); }
  finas.set(k, o); return o;
}
function tope(p) { if (!topes.has(p)) { let m = 40; for (const v of p) if (v > m) m = v; topes.set(p, m); } return topes.get(p); }
function lector(t) { // altura de la onda (0 a 1) entre dos momentos del pedazo
  const f = fina(t), p = f || t.peaks; if (!p || !p.length) return () => 0;
  const fz = t.gan != null || t.fi || t.fo, ini = f ? ((t.skip || 0) + (t.cut || 0)) * 100 : 0, r = f ? 100 : p.length / t.dur, T = t.peaks ? tope(t.peaks) : tope(p);
  return (a, z) => { let m = 0; const i1 = Math.min(p.length - 1, Math.floor(ini + z * r)); for (let i = Math.max(0, Math.floor(ini + a * r)); i <= i1; i++) if (p[i] > m) m = p[i]; if (fz) m *= fuerza(t, a); return Math.pow(Math.min(1, m / T), .65); };
}
function vivo(g, b) { // va sumando lo que entra por el micrófono
  let n = 0; for (let i = 0; i < b.d.length; i += 4) { const v = Math.abs(b.d[i]); if (v > n) n = v; const k = Math.floor(((b.f + i) / SR - g.t0 - g.lat) * 100); if (k >= 0 && !(g.picos[k] >= v)) g.picos[k] = v; }
  g.nivel = n;
}

/* ---------- Dibujo ---------- */
let pend = false;
const sucio = () => { if (!pend) { pend = true; requestAnimationFrame(() => { pend = false; if (song) { dibuja(); dibujaRegla(); } }); } };
function lienzo(c, w, h) { const r = Math.min(2, devicePixelRatio || 1), W = Math.round(w * r), H = Math.round(h * r); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = w + 'px'; c.style.height = h + 'px'; } const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return g; }
function saltosDe() { let n = 1; while (n * ppb < 34) n *= 2; return n; } // cada cuántos compases se pone número
function dibuja() {
  const W = vista(), H = LI.clientHeight, g = lienzo(TE, W, H), sx = LI.scrollLeft, sy = LI.scrollTop, A = altoC(), P = pps(), cs = carriles();
  const cada = saltosDe(), gp = ppb / song.num;
  for (let i = Math.floor(sx / ppb); i * ppb <= sx + W; i++) {
    const x = Math.round(i * ppb - sx) + .5; if (i % cada === 0) { g.strokeStyle = '#24312e'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    if (gp >= 12) { g.strokeStyle = '#131c1a'; g.beginPath(); for (let k = 1; k < song.num; k++) { const y = Math.round(i * ppb + k * gp - sx) + .5; g.moveTo(y, 0); g.lineTo(y, H); } g.stroke(); }
  }
  cs.forEach((c, i) => {
    const y = i * A - sy; if (y > H || y + A < 0) return;
    g.fillStyle = '#1a2422'; g.fillRect(0, y + A - 1, W, 1);
    if (grab ? grab.carril === c.id : carrilRec === c.id) { g.fillStyle = '#ff4b3e14'; g.fillRect(0, y, W, A - 1); }
    for (const t of c.clips) clip(g, W, y + 3, A - 7, t.offset * P - sx, t.dur * P, c.color, t.name, lector(t), t.dur, !suena(t), t.id === elegido);
    if (grab && grab.s === song && grab.carril === c.id) { const d = Math.max(0, ahora() - grab.desde), q = grab.picos; clip(g, W, y + 3, A - 7, grab.desde * P - sx, d * P, '#ff6b60', 'Grabando', (a, z) => { let m = 0; for (let k = Math.floor(a * 100); k <= z * 100; k++) if (q[k] > m) m = q[k]; return Math.pow(Math.min(1, m * 1.3), .65); }, d, false, false); }
  });
  if (zona) { g.fillStyle = '#8fd9c60d'; g.fillRect(zona.a * P - sx, 0, (zona.b - zona.a) * P, H); }
}
function clip(g, W, y, h, x, w, color, nombre, lee, dur, apagado, sel) {
  if (x > W || x + w < 0 || w <= 0) return; const a = Math.max(-8, x), z = Math.min(W + 8, x + w);
  g.save(); g.globalAlpha = apagado ? .38 : 1; g.beginPath(); g.roundRect(a, y, Math.max(2, z - a), h, 6); g.clip();
  g.fillStyle = color; g.globalAlpha *= sel ? .36 : .2; g.fillRect(a, y, z - a, h); g.globalAlpha = apagado ? .38 : 1; g.fillRect(a, y, z - a, 2);
  const m = y + 15 + (h - 17) / 2, H = (h - 19) / 2, s = w / dur;
  for (let p = Math.max(x, x + Math.floor((a - x) / 3) * 3); p < z; p += 3) { const t0 = (p - x) / s, v = Math.max(.6, lee(t0, Math.min(dur, t0 + 3 / s)) * H); g.fillRect(p, m - v, 2, v * 2); }
  g.font = '600 11px system-ui,sans-serif'; g.fillStyle = '#fff'; g.globalAlpha = apagado ? .5 : .92; g.fillText(nombre, Math.max(a, 0) + 6, y + 13); g.restore();
}
function dibujaRegla() {
  const W = vista(), H = RE.clientHeight, g = lienzo(RE.firstElementChild, W, H), sx = LI.scrollLeft, P = pps(), cada = saltosDe(), gp = ppb / song.num;
  if (zona) { const a = zona.a * P - sx, z = zona.b * P - sx; g.fillStyle = '#8fd9c63a'; g.fillRect(a, 0, z - a, H); g.fillStyle = '#8fd9c6'; g.fillRect(a, 0, z - a, 3); for (const x of [a, z]) { g.beginPath(); g.roundRect(x - 4, 2, 8, 18, 3); g.fill(); } }
  g.font = '600 12px system-ui,sans-serif';
  for (let i = Math.floor(sx / ppb); i * ppb <= sx + W; i++) {
    const x = i * ppb - sx; if (i % cada === 0) { g.fillStyle = '#4c605b'; g.fillRect(Math.round(x), H - 12, 1, 12); g.fillStyle = '#b9c9c4'; g.fillText(i + 1, x + 4, H - 9); }
    if (gp >= 12) { g.fillStyle = '#36453f'; for (let k = 1; k < song.num; k++) g.fillRect(Math.round(x + k * gp), H - 5, 1, 5); }
  }
  g.font = '600 10px system-ui,sans-serif'; for (const p of song.partes || []) { const x = Math.round(p.t * P - sx), w = g.measureText(p.n).width + 9; if (x > W || x + w < 0) continue; g.fillStyle = '#e9c46a'; g.fillRect(x, 0, 2, H); g.beginPath(); g.roundRect(x, 1, w, 13, [0, 4, 4, 0]); g.fill(); g.fillStyle = '#231a04'; g.fillText(p.n, x + 5, 11); }
  const x = ahora() * P - sx; g.fillStyle = grab ? '#ff4b3e' : '#fff'; g.beginPath(); g.moveTo(x - 7, H - 13); g.lineTo(x + 7, H - 13); g.lineTo(x + 7, H - 8); g.lineTo(x, H); g.lineTo(x - 7, H - 8); g.fill();
}

/* ---------- Pintar todo ---------- */
function medidas() {
  const n = carriles().length, A = altoC(), H = LI.clientHeight, w = Math.ceil((Math.max(largo(), ahora()) + 4 * compasS()) * pps() + vista() * .6 + anchoCab());
  CO.style.width = w + 'px'; CO.style.height = Math.max(H, n * A + 60) + 'px'; CB.style.marginTop = -H + 'px'; CO.dataset.w = w; document.documentElement.style.setProperty('--carril', A + 'px');
}
function pintar() {
  if (!song) return; normaliza(song); if (elegido && !pedazo()) elegido = null; if (carrilRec && !delCarril(carrilRec).length) carrilRec = null;
  const cs = carriles(); CB.textContent = '';
  for (const c of cs) {
    const d = document.createElement('div'), t = c.clips[0]; d.className = 'carril'; d.dataset.id = c.id; d.style.setProperty('--c', c.color);
    d.innerHTML = '<button class="o"><span class="nom"></span></button><div><button class="m" aria-label="Silenciar">M</button><button class="s" aria-label="Oír sola">S</button><button class="r" aria-label="Grabar en este carril"><i></i></button></div><input class="v" type="range" min="0" max="2" step="0.01" aria-label="Volumen"><em></em>';
    const q = x => d.querySelector(x); q('.nom').textContent = c.nombre; q('.o').setAttribute('aria-label', 'Opciones de ' + c.nombre);
    if (t) {
      q('.o').onclick = () => { if (!grab) abrePista(c.id); };
      q('.m').onclick = () => { aplica(c.id, { mute: !t.mute }); cambio(); refresca(); faltantes(); };
      q('.s').onclick = () => { aplica(c.id, { solo: !t.solo }); cambio(); refresca(); faltantes(); };
      q('.r').onclick = () => { if (grab) return; carrilRec = carrilRec === c.id ? null : c.id; refresca(); aviso(carrilRec ? `Lo próximo que grabes va en "${c.nombre}".` : 'Lo próximo que grabes va en una pista nueva.'); };
      q('.v').value = t.vol; q('.v').oninput = e => { aplica(c.id, { vol: +e.target.value }); volumenes(); cambio(); };
    } else d.classList.add('viva');
    CB.append(d);
  }
  const mas = document.createElement('button'); mas.id = 'bAgregar'; mas.textContent = '+ Pista'; mas.onclick = () => { if (!grab) $('dAgregar').showModal(); }; if (!grab) CB.append(mas);
  $('sinPistas').hidden = cs.length > 0; medidas(); refresca(); marcoSel(); mueve();
}
function refresca() {
  for (const d of CB.querySelectorAll('.carril')) { const t = delCarril(d.dataset.id)[0]; if (!t) continue; d.classList.toggle('apagada', !suena(t)); d.querySelector('.m').setAttribute('aria-pressed', t.mute); d.querySelector('.s').setAttribute('aria-pressed', t.solo); d.querySelector('.r').setAttribute('aria-pressed', carrilRec === t.lane); d.querySelector('.v').value = t.vol; }
  volumenes(); sucio();
}
function marcoSel() {
  const t = pedazo(); SE.hidden = !t || !!grab; $('barClip').hidden = SE.hidden; if (SE.hidden) return;
  const A = altoC(), i = carriles().findIndex(c => c.id === t.lane), P = pps(); SE.style.left = anchoCab() + t.offset * P + 'px'; SE.style.width = Math.max(4, t.dur * P) + 'px'; SE.style.top = i * A + 3 + 'px'; SE.style.height = A - 7 + 'px';
}
let ultB = -1;
function mueve() {
  if (!song) return; const p = ahora(), x = p * pps(), W = vista(); $('cabezal').style.transform = `translateX(${anchoCab() + x}px)`;
  const b = Math.floor(p / pulso() + 1e-6); if (b !== ultB) { ultB = b; $('compasHoy').textContent = Math.floor(b / song.num) + 1 + '.' + (b % song.num + 1); }
  if (x + W * .6 + anchoCab() > +CO.dataset.w) medidas();
  if (sonando && Date.now() > manual) { const v = x - LI.scrollLeft; if (v > W * .5 && v < W * 1.2) LI.scrollLeft = x - W * .5; else if (v < 0 || v >= W * 1.2) LI.scrollLeft = Math.max(0, x - W * .2); }
  if (grab) {
    const falta = grab.t0 - ctx.currentTime, n = $('cuenta'); n.hidden = !(conteo && falta > 0); if (!n.hidden) n.textContent = Math.min(song.num, Math.ceil(falta / pulso()));
    const d = CB.querySelector(`[data-id="${grab.carril}"] em`); if (d) d.style.height = Math.min(100, grab.nivel * 130) + '%'; $('cabezal').classList.toggle('tope', grab.nivel > .98); sucio();
  } else { $('cuenta').hidden = true; dibujaRegla(); }
}
function aLaVista(p) { const x = p * pps(), v = x - LI.scrollLeft; if (v < 0 || v > vista() * .9) LI.scrollLeft = Math.max(0, x - vista() * .25); }

/* ---------- Tocar la línea ---------- */
LI.addEventListener('scroll', sucio, { passive: true });
for (const e of ['pointerdown', 'wheel']) LI.addEventListener(e, () => { manual = Date.now() + 2500; }, { passive: true });
CO.addEventListener('click', e => {
  if (!song || grab || (e.target !== TE && e.target !== CO)) return; const r = LI.getBoundingClientRect(), t = (e.clientX - r.left - anchoCab() + LI.scrollLeft) / pps(), c = carriles()[Math.floor((e.clientY - r.top + LI.scrollTop) / altoC())];
  const p = c && c.clips.findLast(k => t >= k.offset && t <= k.offset + k.dur); elige(p ? p.id : null); if (!sonando) saltar(seg(t));
});
function elige(id) { elegido = id; marcoSel(); sucio(); const t = pedazo(); if (t) cargar(t).then(sucio, () => 0); }
function pic(t, b) { const a = Math.round(((t.skip || 0) + (t.cut || 0)) * SR); t.peaks = picos(b.getChannelData(0).subarray(a, a + Math.round(t.dur * SR)), 0); }
SE.onpointerdown = e => {
  const t = pedazo(); if (!t || grab || e.button) return; e.preventDefault(); SE.setPointerCapture(e.pointerId);
  const modo = e.target.className, x0 = e.clientX, y0 = e.clientY, o = { ...t }, b = bufs.get(clave(t)), cs = carriles(), i0 = cs.findIndex(c => c.id === t.lane); let mov = false;
  const total = b ? b.duration - (t.skip || 0) : (t.cut || 0) + t.dur;
  SE.onpointermove = m => {
    const dx = (m.clientX - x0) / pps(), dy = m.clientY - y0; if (!mov) { if (Math.abs(m.clientX - x0) < 5 && Math.abs(dy) < 14) return; mov = true; marca(); }
    if (modo === 'izq') { const n = Math.min(o.offset + o.dur - .1, Math.max(o.offset - (o.cut || 0), 0, seg(o.offset + dx))), d = n - o.offset; t.offset = n; t.cut = (o.cut || 0) + d; t.dur = o.dur - d; }
    else if (modo === 'der') t.dur = Math.max(.1, Math.min(total - (o.cut || 0), seg(o.offset + o.dur + dx) - o.offset));
    else { t.offset = seg(o.offset + dx); const j = Math.max(0, Math.min(cs.length - 1, i0 + Math.round(dy / altoC()))), k = cs[j]; const f = k.id === o.lane ? o : k.clips[0]; Object.assign(t, deCarril(f), { pista: k.nombre }); }
    if (modo !== '' && !b) return; marcoSel(); if (modo === '') { SE.style.top = Math.max(0, cs.findIndex(c => c.id === t.lane)) * altoC() + 3 + 'px'; } sucio();
  };
  SE.onpointerup = SE.onpointercancel = m => {
    SE.onpointermove = SE.onpointerup = SE.onpointercancel = null;
    if (mov) { if (modo && b) pic(t, b); cambio(); pintar(); reinicia(); }
    else if (m.type === 'pointerup' && !sonando) saltar(seg((m.clientX - LI.getBoundingClientRect().left - anchoCab() + LI.scrollLeft) / pps()));
  };
};
RE.onpointerdown = e => {
  if (!song || grab) return; e.preventDefault(); RE.setPointerCapture(e.pointerId); const r = RE.getBoundingClientRect(), T = m => (m.clientX - r.left + LI.scrollLeft) / pps();
  const cerca = zona && ['a', 'b'].map(k => [k, Math.abs(zona[k] - T(e)) * pps()]).sort((p, q) => p[1] - q[1])[0], borde = cerca && cerca[1] < 16 ? cerca[0] : null;
  const va = (m, fin) => { const t = seg(T(m)); if (borde) { zona[borde] = borde === 'a' ? Math.min(t, zona.b - .5) : Math.max(t, zona.a + .5); sucio(); } else if (!sonando || fin) saltar(t); };
  va(e); RE.onpointermove = m => va(m); RE.onpointerup = m => { RE.onpointermove = RE.onpointerup = null; va(m, true); };
};

/* ---------- Zoom ---------- */
function zoomA(n, cx = vista() / 2) { const t = (LI.scrollLeft + cx) / pps(); ppb = Math.max(5, Math.min(900, n)); pon('zoom', ppb); medidas(); LI.scrollLeft = t * pps() - cx; marcoSel(); mueve(); sucio(); }
$('bAcerca').onclick = () => { const x = ahora() * pps() - LI.scrollLeft; zoomA(ppb * 1.5, x > 0 && x < vista() ? x : undefined); };
$('bAleja').onclick = () => { const x = ahora() * pps() - LI.scrollLeft; zoomA(ppb / 1.5, x > 0 && x < vista() ? x : undefined); };
LI.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); zoomA(ppb * Math.exp(-e.deltaY / 200), e.clientX - LI.getBoundingClientRect().left - anchoCab()); } }, { passive: false });
let pinza = null; const dedos = e => [Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), (e.touches[0].clientX + e.touches[1].clientX) / 2 - LI.getBoundingClientRect().left - anchoCab()];
LI.addEventListener('touchstart', e => { if (e.touches.length === 2) { e.preventDefault(); pinza = [dedos(e)[0], ppb]; } }, { passive: false });
LI.addEventListener('touchmove', e => { if (pinza && e.touches.length === 2) { e.preventDefault(); const [d, c] = dedos(e); zoomA(pinza[1] * d / pinza[0], c); } }, { passive: false });
LI.addEventListener('touchend', () => { pinza = null; });

/* ---------- Barra del pedazo elegido ---------- */
const ACC = {
  dividir: t => cortar(t, 'dividir'), antes: t => cortar(t, 'antes'), despues: t => cortar(t, 'despues'),
  duplicar: t => { marca(); const c = { ...t, src: clave(t), id: nid(), name: t.name.replace(/( copia)?$/, ' copia'), pista: t.pista || t.name, offset: seg(t.offset + t.dur) }; t.pista ||= t.name; song.tracks.splice(song.tracks.indexOf(t) + 1, 0, c); elegido = c.id; cambio(); pintar(); reinicia(); aLaVista(c.offset); },
  tono: t => { tuneada = t.id; $('bOriginal').hidden = !t.orig; $('dTono').showModal(); },
  menos: t => corre(t, -.01), mas: t => corre(t, .01), aqui: t => { marca(); t.offset = Math.round(ahora() * 1000) / 1000; cambio(); pintar(); reinicia(); },
  borrar: t => { marca(); song.tracks.splice(song.tracks.indexOf(t), 1); const s = song; elegido = null; cambio(); pintar(); reinicia(); aviso(`Borraste "${t.name}".`, () => { if (song === s) $('bDes').click(); }); } };
function corre(t, d) { marca(); t.offset = Math.max(-5, Math.round((t.offset + d) * 1000) / 1000); cambio(); marcoSel(); sucio(); reinicia(); aviso(`Empieza en ${t.offset.toFixed(2)} s`); }
$('barClip').onclick = e => { const k = e.target.closest('button')?.dataset.a, t = pedazo(); if (k && t && !grab && !ocupado) ACC[k](t); };

/* ---------- Opciones de la pista y mezclador ---------- */
let pistaVista = null;
for (const k in EFECTOS) $('pFx').add(new Option(EFECTOS[k], k));
function abrePista(id) { const t = delCarril(id)[0]; if (!t) return; pistaVista = id; $('pNom').value = t.pista || t.name; $('pVol').value = t.vol; $('pPan').value = t.pan || 0; $('pFx').value = t.fx; $('pFxn').value = t.fxn ?? .5; $('pGra').value = t.gra || 0; $('pAgu').value = t.agu || 0; $('pFuerza').hidden = t.fx === 'nada'; $('dPista').showModal(); }
$('pNom').oninput = e => { aplica(pistaVista, { pista: e.target.value }); cambio(); const n = CB.querySelector(`[data-id="${pistaVista}"] .nom`); if (n) n.textContent = e.target.value; };
$('pVol').oninput = e => { aplica(pistaVista, { vol: +e.target.value }); cambio(); refresca(); };
const lado = v => Math.abs(v) < .1 ? 0 : +v;
$('pPan').onchange = e => { marca(); aplica(pistaVista, { pan: e.target.value = lado(e.target.value) }); aplica(pistaVista, { pan: +e.target.value }); cambio(); reinicia(); };
$('pFx').onchange = e => { marca(); aplica(pistaVista, { fx: e.target.value }); $('pFuerza').hidden = e.target.value === 'nada'; cambio(); reinicia(); };
for (const [id, k] of [['pFxn', 'fxn'], ['pGra', 'gra'], ['pAgu', 'agu']]) $(id).onchange = e => { marca(); aplica(pistaVista, { [k]: +e.target.value }); cambio(); reinicia(); };
$('pDup').onclick = () => { $('dPista').close(); marca(); const l = nid(), de = delCarril(pistaVista), col = (Math.max(...song.tracks.map(t => t.color)) + 1) % COLORES.length, cs = de.map(t => ({ ...t, src: clave(t), id: nid(), lane: l, color: col, pista: (t.pista || t.name) + ' copia' })); song.tracks.splice(song.tracks.lastIndexOf(de.at(-1)) + 1, 0, ...cs); cambio(); pintar(); reinicia(); };
$('pBor').onclick = () => { $('dPista').close(); const n = delCarril(pistaVista)[0], s = song; marca(); song.tracks = song.tracks.filter(t => t.lane !== pistaVista); cambio(); pintar(); reinicia(); aviso(`Borraste "${n.pista || n.name}".`, () => { if (song === s) $('bDes').click(); }); };
$('bMezcla').onclick = () => {
  if (!song.tracks.length) return aviso('Todavía no hay pistas para mezclar.'); const u = $('mezcla'); u.textContent = '';
  for (const c of carriles()) {
    const t = c.clips[0]; if (!t) continue; const d = document.createElement('div'); d.className = 'canal'; d.style.setProperty('--c', c.color);
    d.innerHTML = '<b></b><button class="m" aria-label="Silenciar">M</button><button class="s" aria-label="Oír sola">S</button><label>Volumen<input class="v" type="range" min="0" max="2" step="0.01"></label><label>Lado<input class="p" type="range" min="-1" max="1" step="0.05"></label>';
    const q = x => d.querySelector(x), ve = () => { q('.m').setAttribute('aria-pressed', t.mute); q('.s').setAttribute('aria-pressed', t.solo); }; q('b').textContent = c.nombre; ve();
    q('.m').onclick = () => { aplica(c.id, { mute: !t.mute }); ve(); cambio(); refresca(); faltantes(); }; q('.s').onclick = () => { aplica(c.id, { solo: !t.solo }); ve(); cambio(); refresca(); faltantes(); };
    q('.v').value = t.vol; q('.v').oninput = e => { aplica(c.id, { vol: +e.target.value }); cambio(); refresca(); }; q('.p').value = t.pan || 0; q('.p').onchange = e => { aplica(c.id, { pan: lado(e.target.value) }); e.target.value = t.pan; cambio(); reinicia(); }; u.append(d);
  }
  $('dMezcla').showModal();
};

/* ---------- Botones, letra y teclado ---------- */
$('bIman').onclick = () => { iman = !iman; pon('iman', +iman); botones(); aviso(iman ? 'Imán prendido: los pedazos se pegan al tiempo.' : 'Imán apagado: los mueves libre.'); };
$('bRitmo').onclick = () => { if (!grab) $('dRitmo').showModal(); };
$('aGrabar').onclick = () => { $('dAgregar').close(); carrilRec = null; grabar(); };
$('aAudio').onclick = () => { $('dAgregar').close(); $('fAudio').click(); };
$('aBateria').onclick = () => { $('dAgregar').close(); $('dBateria').showModal(); };
let verLetra = pref('verLetra', '1') === '1', altoL = +pref('altoLetra', .4);
function panel() { $('vCancion').classList.toggle('sinLetra', !verLetra); $('bLetra').setAttribute('aria-pressed', verLetra); document.documentElement.style.setProperty('--letra', altoL * 100 + '%'); }
$('bLetra').onclick = () => { verLetra = !verLetra; pon('verLetra', +verLetra); panel(); };
$('asa').onpointerdown = e => {
  const a = $('asa'), r = a.parentNode.getBoundingClientRect(), fila = getComputedStyle(a.parentNode).flexDirection === 'row'; a.setPointerCapture(e.pointerId);
  a.onpointermove = m => { altoL = Math.max(.15, Math.min(.8, fila ? (r.right - m.clientX) / r.width : (r.bottom - m.clientY) / r.height)); panel(); }; a.onpointerup = a.onpointercancel = () => { a.onpointermove = null; pon('altoLetra', altoL); };
};
addEventListener('keydown', e => {
  if (!song || document.querySelector('dialog[open]') || /TEXTAREA|SELECT/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && e.target.type !== 'range')) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
  if (c && k === 'z') { e.preventDefault(); (e.shiftKey ? $('bReh') : $('bDes')).click(); } else if (c && k === 'y') { e.preventDefault(); $('bReh').click(); }
  else if (!c && k === 'r') $('bRec').click(); else if (!c && k === 's' && pedazo()) ACC.dividir(pedazo()); else if ((k === 'delete' || k === 'backspace') && pedazo() && !grab) ACC.borrar(pedazo());
});
new ResizeObserver(() => { if (song) { medidas(); marcoSel(); mueve(); sucio(); } }).observe(LI);
