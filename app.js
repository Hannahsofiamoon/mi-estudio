'use strict';
const $ = id => document.getElementById(id);
const SR = 48000;
const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const mmss = (s, d) => { s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (d ? (Math.floor(r * 10) / 10).toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')); };

/* ---------- Guardado en el aparato (IndexedDB) ---------- */
const abierta = new Promise((ok, mal) => {
  const r = indexedDB.open('mi-estudio', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('audio'); r.result.createObjectStore('draft'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
async function tx(tiendas, modo, fn) {
  const db = await abierta;
  return new Promise((ok, mal) => {
    const t = db.transaction(tiendas, modo); let v;
    const s = [].concat(tiendas).map(n => t.objectStore(n));
    const r = fn(...s); if (r) r.onsuccess = () => { v = r.result; };
    t.oncomplete = () => ok(v); t.onerror = t.onabort = () => mal(t.error);
  });
}
const leer = (t, k) => tx(t, 'readonly', s => s.get(k));
const todas = () => tx('songs', 'readonly', s => s.getAll());

/* ---------- Avisos ---------- */
let avisoT, avisoFin;
function aviso(txt, deshacer, alFinal) {
  clearTimeout(avisoT); if (avisoFin) { const f = avisoFin; avisoFin = null; f(); }
  const a = $('aviso'), b = a.querySelector('button');
  a.querySelector('span').textContent = txt; b.hidden = !deshacer; a.hidden = false; avisoFin = alFinal || null;
  b.onclick = () => { clearTimeout(avisoT); avisoFin = null; a.hidden = true; deshacer(); };
  avisoT = setTimeout(() => { a.hidden = true; const f = avisoFin; avisoFin = null; if (f) f(); }, deshacer ? 7000 : 4500);
}
const falla = (que, e) => { console.error(que, e); aviso(e && e.name === 'QuotaExceededError' ? 'No hay espacio en el teléfono. Libera espacio y vuelve a intentar.' : que); };

/* ---------- Audio ---------- */
let ctx, master;
function audio() {
  if (!ctx) { ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); master = salida(ctx, song?.master); }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
const MASTER = { natural: [], fuerte: [['lowshelf', 90, 1.5], ['highshelf', 7000, 2]], calido: [['lowshelf', 180, 3], ['highshelf', 8000, -2]], brillante: [['peaking', 350, -2], ['highshelf', 5000, 4.5]] };
const clave = t => t.src || t.id;
function salida(c, tipo = 'natural') { // devuelve la entrada del masterizado
  const ent = c.createGain(); let x = ent;
  for (const [t, f, g] of MASTER[tipo] || []) { const n = c.createBiquadFilter(); n.type = t; n.frequency.value = f; n.gain.value = g; x.connect(n); x = n; }
  if (tipo === 'fuerte') { const k = c.createDynamicsCompressor(), g = c.createGain(); k.threshold.value = -22; k.ratio.value = 3; g.gain.value = 1.35; x.connect(k); k.connect(g); x = g; }
  x.connect(limite(c)); return ent;
}
function limite(c) { const l = c.createDynamicsCompressor(); l.threshold.value = -3; l.knee.value = 3; l.ratio.value = 12; l.attack.value = .003; l.release.value = .15; l.connect(c.destination); return l; }
const ecos = new Map();
function cuarto(c, seg) {
  const k = c.sampleRate + '-' + seg; if (ecos.has(k)) return ecos.get(k);
  const n = Math.floor(c.sampleRate * seg), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
  ecos.set(k, b); return b;
}
const EFECTOS = { nada: 'Sin efecto', limpia: 'Voz limpia', reverb: 'Reverb', eco: 'Eco', radio: 'Radio' };
function cadena(c, fx, bpm, fin) { // devuelve el nodo donde entra el sonido
  const ent = c.createGain(); let x = ent;
  const filtro = (t, f, g, q) => { const n = c.createBiquadFilter(); n.type = t; n.frequency.value = f; if (g) n.gain.value = g; if (q) n.Q.value = q; x.connect(n); x = n; };
  if (fx !== 'nada') filtro('highpass', fx === 'radio' ? 500 : 90);
  if (fx === 'radio') { filtro('lowpass', 2800); filtro('peaking', 1500, 6, 1); }
  else if (fx !== 'nada') {
    filtro('highshelf', 6000, 3);
    const k = c.createDynamicsCompressor(); k.threshold.value = -24; k.ratio.value = 3.5; k.attack.value = .006; k.release.value = .18; x.connect(k); x = k;
  }
  x.connect(fin);
  if (fx === 'reverb') { const v = c.createConvolver(), g = c.createGain(); v.buffer = cuarto(c, 2.2); g.gain.value = .45; x.connect(v); v.connect(g); g.connect(fin); }
  if (fx === 'eco') { const d = c.createDelay(2), r = c.createGain(), g = c.createGain(); d.delayTime.value = Math.min(1.9, 60 / bpm / 2); r.gain.value = .35; g.gain.value = .35; x.connect(d); d.connect(r); r.connect(d); d.connect(g); g.connect(fin); }
  return ent;
}
function mp3(canales, kbps, progreso) {
  return new Promise((ok, mal) => {
    const w = new Worker('enc.js');
    w.onerror = e => { w.terminate(); mal(e); };
    w.onmessage = ({ data }) => { if (data.p != null) { if (progreso) progreso(data.p); return; } w.terminate(); data.blob ? ok(data.blob) : mal(data.error); };
    w.postMessage({ canales, sr: SR, kbps });
  });
}
// El MP3 mete un silencito al inicio. Se mide una vez en este aparato para quitarlo exacto.
let saltoP;
const salto = () => saltoP || (saltoP = (async () => {
  const p = new Float32Array(SR); p[SR / 2] = 1;
  const b = await audio().decodeAudioData(await (await mp3([p], 160)).arrayBuffer());
  const d = b.getChannelData(0); let m = 0; for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > Math.abs(d[m])) m = i;
  return (m - SR / 2) / SR;
})().catch(e => { saltoP = null; throw e; }));
function picos(d, desde) {
  const N = 600, o = [], paso = (d.length - desde) / N;
  for (let i = 0; i < N; i++) { let m = 0; const a = Math.floor(desde + i * paso), z = Math.floor(desde + (i + 1) * paso), s = Math.max(1, Math.floor((z - a) / 200)); for (let j = a; j < z; j += s) { const v = Math.abs(d[j]); if (v > m) m = v; } o.push(Math.round(m * 255)); }
  return o;
}
async function nuevaPista(nombre, canales, offset, extra) {
  const sk = await salto(), blob = await mp3(canales, canales.length > 1 ? 192 : 160);
  return { blob, t: { id: nid(), name: nombre, offset, skip: sk, dur: canales[0].length / SR, vol: 1, mute: false, solo: false, fx: 'nada', peaks: picos(canales[0], 0), ...extra } };
}

/* ---------- Estado ---------- */
let song = null, pos = 0, sonando = null, grab = null, ocupado = false;
const bufs = new Map();
let atras = [], adelante = [], zona = null, tuneada = null;
const oye = () => { const s = song.tracks.some(t => t.solo); return song.tracks.filter(t => s ? t.solo : !t.mute); };
const suena = t => oye().includes(t);
const largo = () => Math.max(1, ...song.tracks.map(t => t.offset + t.dur));
let guardaT;
function cambio() { song.updatedAt = Date.now(); clearTimeout(guardaT); guardaT = setTimeout(guarda, 400); }
async function guarda() {
  clearTimeout(guardaT); guardaT = null; if (!song) return;
  try { const s = song; await tx('songs', 'readwrite', st => { st.put(s); }); } catch (e) { falla('No se pudo guardar el cambio.', e); }
}
addEventListener('pagehide', () => { if (guardaT) guarda(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && guardaT) guarda(); });

/* ---------- Lista ---------- */
async function lista() {
  const q = $('buscar').value.trim().toLowerCase(), ss = (await todas()).sort((a, b) => b.updatedAt - a.updatedAt);
  const ul = $('lista'); ul.textContent = '';
  for (const s of ss) {
    if (borradas.has(s.id) || (q && !(s.title + ' ' + s.lyrics).toLowerCase().includes(q))) continue;
    const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('b'), m = document.createElement('small');
    t.textContent = s.title || 'Sin título';
    m.textContent = `${s.bpm} BPM · ${s.num}/${s.den} · ${s.tracks.length === 1 ? '1 pista' : s.tracks.length + ' pistas'} · ${new Date(s.updatedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    b.append(t, m); b.onclick = () => abrir(s.id); li.append(b); ul.append(li);
  }
  $('vacio').hidden = ul.children.length > 0 || !!q;
}
$('buscar').oninput = lista;
$('bNueva').onclick = async () => {
  const f = Date.now(), s = { id: nid(), title: 'Canción nueva', bpm: 90, num: 4, den: 4, lyrics: '', createdAt: f, updatedAt: f, tracks: [] };
  await tx('songs', 'readwrite', st => { st.put(s); }); await abrir(s.id); $('titulo').select();
};

/* ---------- Canción ---------- */
async function abrir(id) {
  const s = await leer('songs', id); if (!s) return;
  song = s; pos = 0; bufs.clear(); atras = []; adelante = []; zona = null; flechas(); if (ctx) { master.disconnect(); master = salida(ctx, s.master); }
  $('titulo').value = s.title; $('bpm').value = s.bpm; $('letra').value = s.lyrics; $('compas').value = s.num + '/' + s.den;
  $('vLista').hidden = true; $('vCancion').hidden = false; $('letra').scrollTop = 0;
  try { localStorage.ultima = id; } catch {}
  pintar(); reloj();
  for (const t of [...s.tracks]) { if (song !== s) return; if (!suena(t) && t.dur && t.peaks) continue; // las muteadas se cargan hasta que se usan, para no llenar la memoria
    await cargar(t).catch(e => falla(`No se pudo abrir "${t.name}".`, e)); }
}
const cargas = new Map();
function cargar(t) {
  const k = clave(t); if (bufs.has(k)) return Promise.resolve(bufs.get(k));
  if (cargas.has(k)) return cargas.get(k);
  const s = song;
  const p = (async () => {
    const bl = await leer('audio', k); if (!bl) throw new Error('sin audio');
    audio(); const b = await ctx.decodeAudioData(await bl.arrayBuffer());
    if (song === s) bufs.set(k, b);
    if (!t.peaks || !t.dur) { t.dur = b.duration - (t.skip || 0); t.peaks = picos(b.getChannelData(0), Math.floor((t.skip || 0) * SR)); if (song === s) { cambio(); pintar(); } }
    return b;
  })().finally(() => cargas.delete(k));
  cargas.set(k, p); return p;
}
$('bVolver').onclick = async () => {
  if (grab) await parar(); else if (sonando) detener();
  if (guardaT) await guarda();
  song = null; bufs.clear(); $('vCancion').hidden = true; $('vLista').hidden = false; try { delete localStorage.ultima; } catch {} lista();
};
$('titulo').oninput = e => { song.title = e.target.value; cambio(); };
$('letra').oninput = e => { song.lyrics = e.target.value; cambio(); };
$('bpm').onchange = e => { song.bpm = Math.max(30, Math.min(300, Math.round(+e.target.value) || 90)); e.target.value = song.bpm; cambio(); reinicia(); };
$('compas').onchange = e => { [song.num, song.den] = e.target.value.split('/').map(Number); cambio(); reinicia(); };
let toques = [];
$('bTap').onclick = () => {
  const n = performance.now(); if (toques.length && n - toques.at(-1) > 2000) toques = [];
  toques.push(n); if (toques.length > 8) toques.shift();
  if (toques.length > 2) { $('bpm').value = Math.round(60000 * (toques.length - 1) / (n - toques[0])); $('bpm').onchange({ target: $('bpm') }); }
};
const pref = (k, d) => { try { return localStorage[k] ?? d; } catch { return d; } }, pon = (k, v) => { try { localStorage[k] = v; } catch {} };
let metro = pref('metro', '0') === '1', conteo = pref('conteo', '1') === '1', tam = +pref('tam', 18);
const botones = () => { $('bMetro').setAttribute('aria-pressed', metro); $('bConteo').setAttribute('aria-pressed', conteo); document.documentElement.style.setProperty('--tam', tam + 'px'); };
$('bMetro').onclick = () => { metro = !metro; pon('metro', +metro); botones(); };
$('bConteo').onclick = () => { conteo = !conteo; pon('conteo', +conteo); botones(); };
$('bMas').onclick = () => { tam = Math.min(34, tam + 2); pon('tam', tam); botones(); };
$('bMenos').onclick = () => { tam = Math.max(13, tam - 2); pon('tam', tam); botones(); };

/* ---------- Pistas ---------- */
const abiertas = new Set();
function pintar() {
  const cont = $('pistas'); cont.textContent = '';
  for (const t of song.tracks) {
    const d = document.createElement('div'); d.className = 'pista'; d.dataset.id = t.id;
    d.innerHTML = '<div class="cab"><span class="nom"></span><button class="m" aria-label="Silenciar">M</button><button class="s" aria-label="Oír sola">S</button><button class="o" aria-label="Más opciones">⋯</button></div><div class="onda"><canvas></canvas><i></i></div>';
    const q = c => d.querySelector(c);
    q('.nom').textContent = t.name;
    q('.m').setAttribute('aria-pressed', t.mute); q('.s').setAttribute('aria-pressed', t.solo);
    d.classList.toggle('apagada', !suena(t));
    q('.m').onclick = () => { t.mute = !t.mute; cambio(); refresca(); faltantes(); };
    q('.s').onclick = () => { t.solo = !t.solo; cambio(); refresca(); faltantes(); };
    q('.o').onclick = () => { abiertas.has(t.id) ? abiertas.delete(t.id) : abiertas.add(t.id); pintar(); };
    const ir = e => { if (grab) return; const r = q('.onda').getBoundingClientRect(); saltar((e.clientX - r.left) / r.width * largo()); };
    q('.onda').onpointerdown = ir;
    if (abiertas.has(t.id)) d.append(opciones(t));
    cont.append(d); onda(q('canvas'), t);
  }
  $('total').textContent = mmss(largo()); mueve();
}
async function faltantes() { const s = song, f = oye().filter(t => !bufs.has(clave(t))); if (!f.length) return; await Promise.all(f.map(t => cargar(t).catch(e => falla(`No se pudo abrir "${t.name}".`, e)))); if (song === s) reinicia(); }
function refresca() {
  for (const d of $('pistas').children) { const t = song.tracks.find(x => x.id === d.dataset.id); if (!t) continue; d.classList.toggle('apagada', !suena(t)); d.querySelector('.m').setAttribute('aria-pressed', t.mute); d.querySelector('.s').setAttribute('aria-pressed', t.solo); }
  volumenes();
}
function opciones(t) {
  const m = document.createElement('div'); m.className = 'mas';
  m.innerHTML = '<span>Nombre</span><input class="n" aria-label="Nombre de la pista"><span>Volumen</span><input class="v" type="range" min="0" max="2" step="0.01" aria-label="Volumen"><span>Lado</span><input class="p" type="range" min="-1" max="1" step="0.05" aria-label="Izquierda o derecha"><span>Efecto</span><select class="f" aria-label="Efecto"></select><span>Mover</span><div><button class="a">◀ 10 ms</button><button class="z">10 ms ▶</button><button class="h">Traer a la rayita</button><b></b></div><span>Cortar</span><div><button class="c1">Quitar antes</button><button class="c2">Quitar después</button><button class="c3">Dividir</button></div><span></span><div><button class="t">Autotune</button><button class="d">Duplicar</button><button class="b peligro">Borrar pista</button></div>';
  const q = c => m.querySelector(c), txt = () => { q('b').textContent = t.offset.toFixed(2) + ' s'; };
  q('.n').value = t.name; q('.n').oninput = e => { t.name = e.target.value; m.parentNode.querySelector('.nom').textContent = t.name; cambio(); };
  q('.v').value = t.vol; q('.v').oninput = e => { t.vol = +e.target.value; volumenes(); cambio(); };
  q('.p').value = t.pan || 0; q('.p').onchange = e => { marca(); t.pan = Math.abs(e.target.value) < .1 ? 0 : +e.target.value; e.target.value = t.pan; cambio(); reinicia(); };
  q('.c1').onclick = () => cortar(t, 'antes'); q('.c2').onclick = () => cortar(t, 'despues'); q('.c3').onclick = () => cortar(t, 'dividir');
  q('.d').onclick = () => { if (grab) return; marca(); const c = structuredClone(t); c.src = clave(t); c.id = nid(); c.name += ' copia'; song.tracks.splice(song.tracks.indexOf(t) + 1, 0, c); cambio(); pintar(); reinicia(); };
  q('.t').onclick = () => { if (grab) return; tuneada = t.id; $('bOriginal').hidden = !t.orig; $('dTono').showModal(); };
  q('.h').onclick = () => { if (grab) return; marca(); t.offset = Math.round(ahora() * 1000) / 1000; cambio(); pintar(); reinicia(); };
  for (const k in EFECTOS) q('.f').add(new Option(EFECTOS[k], k)); q('.f').value = t.fx; q('.f').onchange = e => { marca(); t.fx = e.target.value; cambio(); reinicia(); };
  const mover = d => { marca(); t.offset = Math.max(-5, Math.round((t.offset + d) * 1000) / 1000); txt(); cambio(); onda(m.parentNode.querySelector('canvas'), t); reinicia(); };
  q('.a').onclick = () => mover(-.01); q('.z').onclick = () => mover(.01); txt();
  q('.b').onclick = () => {
    if (grab) return; marca(); song.tracks.splice(song.tracks.indexOf(t), 1); const s = song; cambio(); pintar(); reinicia(); aviso(`Borraste "${t.name}".`, () => { if (song === s) $('bDes').click(); });
  };
  return m;
}
function onda(c, t) {
  const w = c.clientWidth * devicePixelRatio, h = c.clientHeight * devicePixelRatio; if (!w) return; c.width = w; c.height = h;
  const g = c.getContext('2d'), L = largo(); g.fillStyle = '#0c1a18'; g.fillRect(0, 0, w, h); if (!t.peaks) return;
  g.fillStyle = '#8fd9c6'; const top = Math.max(40, ...t.peaks), x0 = t.offset / L * w, W = t.dur / L * w, bw = Math.max(1, W / t.peaks.length);
  t.peaks.forEach((p, i) => { const a = Math.max(1, p / top * h * .92); g.fillRect(x0 + i / t.peaks.length * W, (h - a) / 2, bw, a); });
}
addEventListener('resize', () => { if (song) for (const d of $('pistas').children) { const t = song.tracks.find(x => x.id === d.dataset.id); if (t) onda(d.querySelector('canvas'), t); } });

/* ---------- Reproducir ---------- */
function programar(c, fin, desde, t0, pistas) { // coloca las pistas en su lugar exacto
  const v = new Map(), f = [];
  for (const t of pistas) {
    const b = bufs.get(clave(t)); if (!b) continue;
    const ini = Math.max(0, desde - t.offset); if (ini >= t.dur) continue;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.connect(cadena(c, t.fx, song.bpm, g)); const p = c.createStereoPanner(); p.pan.value = t.pan || 0; g.connect(p); p.connect(fin);
    s.start(t0 + Math.max(0, t.offset - desde), ini + (t.skip || 0) + (t.cut || 0), t.dur - ini); f.push(s); v.set(t.id, g);
  }
  return { f, v };
}
const pulso = () => 60 / song.bpm * 4 / song.den;
function clic(t, fuerte, fin) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = fuerte ? 1600 : 1000; g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(fuerte ? .7 : .4, t + .002); g.gain.exponentialRampToValueAtTime(.0001, t + .06); o.connect(g); g.connect(fin || master); o.start(t); o.stop(t + .07); return o; }
async function arrancar(t0) {
  const { f, v } = programar(ctx, master, pos, t0, song.tracks);
  const s = sonando = { f, v, t0, desde: pos, clics: [], k: Math.ceil(pos / pulso() - 1e-6) };
  volumenes(true);
  const tic = () => { if (sonando !== s) return; const p = pulso(); for (;;) { const t = s.t0 + s.k * p - s.desde; if (t > ctx.currentTime + .25) break; if (metro && t >= ctx.currentTime) s.clics.push(clic(t, s.k % song.num === 0)); s.k++; } if (s.clics.length > 40) s.clics.splice(0, 20); };
  s.reloj = setInterval(tic, 60); tic(); requestAnimationFrame(cuadro);
}
function volumenes(ya) { if (!sonando) return; const o = oye(); for (const t of song.tracks) { const g = sonando.v.get(t.id); if (g) { const x = o.includes(t) ? t.vol : 0; ya ? g.gain.value = x : g.gain.setTargetAtTime(x, ctx.currentTime, .015); } } }
const ahora = () => sonando ? Math.max(sonando.desde, sonando.desde + ctx.currentTime - sonando.t0) : pos;
function detener() { if (!sonando) return; const s = sonando; pos = ahora(); sonando = null; clearInterval(s.reloj); for (const x of [...s.f, ...s.clics]) { try { x.stop(); } catch {} } $('bPlay').textContent = '▶'; $('bPlay').setAttribute('aria-label', 'Reproducir'); reloj(); }
async function tocar() {
  audio(); await ctx.resume(); const s = song; await Promise.all(oye().map(t => cargar(t).catch(() => 0))); if (song !== s || sonando || grab) return;
  if (pos >= largo() - .05) pos = 0; $('bPlay').textContent = '⏸'; $('bPlay').setAttribute('aria-label', 'Pausa'); arrancar(ctx.currentTime + .08);
}
function saltar(p) { pos = Math.max(0, Math.min(largo(), p)); if (sonando && !grab) { const q = pos; detener(); pos = q; $('bPlay').textContent = '⏸'; arrancar(ctx.currentTime + .05); } reloj(); }
function reinicia() { if (sonando && !grab) saltar(ahora()); }
function cuadro() { if (!sonando) return; if (!grab && zona && zona.b && ahora() >= zona.b) saltar(zona.a); if (!grab && ahora() >= largo() && !metro) { detener(); pos = 0; reloj(); return; } reloj(); requestAnimationFrame(cuadro); }
function mueve() { const x = Math.min(100, ahora() / largo() * 100) + '%'; for (const i of document.querySelectorAll('.onda i')) i.style.left = x; }
function reloj() { if (!song) return; const p = ahora(); $('tiempo').textContent = mmss(p, 1); $('barra').value = p / largo() * 1000; mueve(); }
$('bPlay').onclick = () => { if (grab || ocupado) return; sonando ? detener() : tocar(); };
$('bInicio').onclick = () => { if (!grab) saltar(0); };
$('barra').oninput = e => { if (!grab) saltar(e.target.value / 1000 * largo()); };
addEventListener('keydown', e => { if (song && e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) { e.preventDefault(); $('bPlay').click(); } });

/* ---------- Grabar ---------- */
let modulo;
async function microfono(alLlegar) {
  audio(); await ctx.resume();
  const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  try {
    await (modulo || (modulo = ctx.audioWorklet.addModule('rec.js')));
    const src = ctx.createMediaStreamSource(st), n = new AudioWorkletNode(ctx, 'captura', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' }), z = ctx.createGain();
    z.gain.value = 0; src.connect(n); n.connect(z); z.connect(ctx.destination); n.port.onmessage = e => alLlegar(e.data);
    return { st, cerrar() { n.port.onmessage = null; src.disconnect(); n.disconnect(); z.disconnect(); st.getTracks().forEach(t => t.stop()); } };
  } catch (e) { st.getTracks().forEach(t => t.stop()); modulo = null; throw e; }
}
const errorMic = e => falla(e.name === 'NotAllowedError' ? 'No hay permiso para el micrófono. Toca el candado junto a la dirección y permítelo.' : e.name === 'NotFoundError' ? 'No encontré ningún micrófono.' : 'No se pudo abrir el micrófono.', e);
function retraso(st) { const r = pref('retraso', ''); if (r !== '') return +r / 1000; const s = st.getAudioTracks()[0].getSettings(); return (ctx.outputLatency || ctx.baseLatency || 0) + (s.latency || 0); }
function unir(blq) { const f0 = blq[0].f, z = blq.at(-1), o = new Float32Array(z.f + z.d.length - f0); for (const b of blq) o.set(b.d, b.f - f0); return { f0, o }; }
function recorte(blq, t0, lat, hasta) { const { f0, o } = unir(blq), a = Math.max(0, Math.round((t0 + lat) * SR) - f0), z = hasta ? Math.round((hasta + lat) * SR) - f0 : o.length; return o.slice(a, Math.max(a, z)); }
async function grabar() {
  if (ocupado) return; ocupado = true; detener(); const s = song;
  try {
    audio(); await ctx.resume(); await Promise.all([...oye().map(t => cargar(t).catch(() => 0)), salto()]);
    if (pos >= largo() - .05 && s.tracks.length) pos = 0;
    const g = { blq: [], pend: [], s, desde: pos, n: 0 };
    g.mic = await microfono(b => { g.blq.push(b); g.pend.push(b); if (g.pend.length >= 40) borrador(g); });
    if (song !== s) { g.mic.cerrar(); return; }
    g.mic.st.getAudioTracks()[0].onended = () => { if (grab === g) parar(); };
    g.lat = retraso(g.mic.st);
    const cuenta = conteo ? s.num * pulso() : 0; g.t0 = ctx.currentTime + .25 + cuenta;
    await tx('draft', 'readwrite', d => { d.clear(); d.put({ songId: s.id, t0: g.t0, lat: g.lat, desde: pos }, 'meta'); });
    if (g.t0 - cuenta < ctx.currentTime + .05) { g.t0 = ctx.currentTime + .1 + cuenta; await tx('draft', 'readwrite', d => { d.put({ songId: s.id, t0: g.t0, lat: g.lat, desde: pos }, 'meta'); }); }
    grab = g; document.body.classList.add('grabando'); $('bRec').setAttribute('aria-label', 'Detener grabación');
    g.cuenta = conteo ? Array.from({ length: s.num }, (_, i) => clic(g.t0 - cuenta + i * pulso(), i === 0)) : [];
    navigator.wakeLock?.request('screen').then(w => { grab === g ? g.luz = w : w.release(); }).catch(() => {});
    arrancar(g.t0);
  } catch (e) { errorMic(e); } finally { ocupado = false; }
}
function borrador(g) { const p = g.pend; g.pend = []; const { f0, o } = unir(p), d = new Int16Array(o.length); for (let i = 0; i < o.length; i++) d[i] = Math.max(-1, Math.min(1, o[i])) * 32767; const k = g.n++; tx('draft', 'readwrite', s => { s.put({ f: f0, d }, k); }).catch(() => {}); }
async function parar() {
  const g = grab; if (!g) return; ocupado = true; const fin = ctx.currentTime;
  for (const c of g.cuenta) { try { c.stop(); } catch {} }
  detener(); aviso('Guardando la toma…');
  await new Promise(r => setTimeout(r, Math.min(900, g.lat * 1000 + 120)));
  g.mic.cerrar(); grab = null; g.luz?.release(); document.body.classList.remove('grabando'); $('bRec').setAttribute('aria-label', 'Grabar');
  try {
    const d = g.blq.length && fin > g.t0 ? recorte(g.blq, g.t0, g.lat, fin) : [];
    if (d.length > SR * .3) await guardaToma(g.s, d, g.desde, 'Toma ' + (1 + g.s.tracks.reduce((m, t) => Math.max(m, +(/^Toma (\d+)/.exec(t.name) || [])[1] || 0), 0)));
    else aviso('La toma quedó muy corta y no se guardó.');
    await tx('draft', 'readwrite', s => { s.clear(); });
  } catch (e) { falla('No se pudo guardar la toma. Cierra y abre la app para recuperarla.', e); }
  pos = g.desde; ocupado = false; reloj();
}
async function guardaToma(s, d, desde, nombre) {
  let m = 0; for (let i = 0; i < d.length; i += 7) { const v = Math.abs(d[i]); if (v > m) m = v; }
  const { blob, t } = await nuevaPista(nombre, [d], desde);
  if (song === s) marca(); s.tracks.push(t); s.updatedAt = Date.now();
  try { await tx(['songs', 'audio'], 'readwrite', (a, b) => { a.put(s); b.put(blob, t.id); }); } catch (e) { s.tracks.pop(); throw e; }
  if (song === s) { await cargar(t); pintar(); $('pistas').lastChild.scrollIntoView({ block: 'nearest' }); }
  aviso(m < .003 ? `Guardé "${nombre}", pero casi no se oye. Revisa el micrófono.` : `Listo, guardé "${nombre}".`);
}
$('bRec').onclick = () => { if (ocupado) return; grab ? parar() : grabar(); };
async function recuperar() { // si la app se cerró a media grabación
  const m = await leer('draft', 'meta'); if (!m) return;
  const p = (await tx('draft', 'readonly', s => s.getAll())).filter(x => x.d).sort((a, b) => a.f - b.f), s = await leer('songs', m.songId);
  if (s && p.length) { const blq = p.map(x => ({ f: x.f, d: Float32Array.from(x.d, v => v / 32767) })), d = recorte(blq, m.t0, m.lat); if (d.length > SR * .3) await guardaToma(song && song.id === s.id ? song : s, d, m.desde, 'Toma recuperada'); }
  await tx('draft', 'readwrite', x => { x.clear(); });
}

/* ---------- Deshacer ---------- */
const flechas = () => { $('bDes').disabled = !atras.length; $('bReh').disabled = !adelante.length; $('rep').setAttribute('aria-pressed', !!(zona && zona.b)); $('rep').textContent = !zona ? '⟲' : zona.b ? '⟲' : 'B'; };
function marca() { atras.push(structuredClone(song.tracks)); if (atras.length > 60) atras.shift(); adelante = []; flechas(); }
async function vuelve(de, a) { if (!de.length || grab || ocupado) return; a.push(structuredClone(song.tracks)); song.tracks = de.pop(); flechas(); cambio(); pintar(); await Promise.all(oye().map(t => cargar(t).catch(() => 0))); reinicia(); }
$('bDes').onclick = () => vuelve(atras, adelante); $('bReh').onclick = () => vuelve(adelante, atras);

/* ---------- Repetir una parte: 1 toque marca el inicio, 2 el final, 3 lo quita ---------- */
$('rep').onclick = () => {
  if (grab) return; const p = ahora();
  if (!zona) { zona = { a: p }; aviso('Inicio marcado. Toca otra vez donde quieras que termine.'); }
  else if (!zona.b) { if (p < zona.a + .5) { zona = null; aviso('El final tiene que ir después del inicio.'); } else { zona.b = p; aviso(`Repitiendo de ${mmss(zona.a)} a ${mmss(p)}.`); saltar(zona.a); } }
  else { zona = null; aviso('Ya no se repite.'); }
  flechas();
};

/* ---------- Cortar ---------- */
async function cortar(t, como) {
  if (grab) return; const c = ahora() - t.offset, s = song, b = await cargar(t).catch(() => 0); if (song !== s) return;
  if (c < .05 || c > t.dur - .05 || !b) return aviso('Pon la rayita blanca encima de esta pista, donde quieras cortar.');
  marca(); const pic = x => { const a = Math.round(((x.skip || 0) + (x.cut || 0)) * SR); x.peaks = picos(b.getChannelData(0).subarray(a, a + Math.round(x.dur * SR)), 0); };
  const der = structuredClone(t); der.src = clave(t); der.id = nid(); der.cut = (t.cut || 0) + c; der.offset = t.offset + c; der.dur = t.dur - c;
  if (como === 'antes') { t.src = der.src; t.cut = der.cut; t.offset = der.offset; t.dur = der.dur; } else t.dur = c;
  if (como === 'dividir') { der.name += ' B'; pic(der); song.tracks.splice(song.tracks.indexOf(t) + 1, 0, der); }
  pic(t); cambio(); pintar(); reinicia();
}

/* ---------- Autotune ---------- */
const NOTAS = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
NOTAS.forEach((n, i) => $('raiz').add(new Option(n, i)));
const enTono = (x, o, prog) => new Promise((ok, mal) => { const w = new Worker('tono.js'); w.onerror = e => { w.terminate(); mal(e); }; w.onmessage = ({ data }) => { if (data.p != null) return prog(data.p); w.terminate(); data.o ? ok(data.o) : mal(data.error); }; w.postMessage({ x, ...o }); });
$('bAfinar').onclick = async () => {
  $('dTono').close(); const s = song, t = s.tracks.find(x => x.id === tuneada); if (!t || ocupado || grab) return; ocupado = true; detener(); aviso('Afinando tu voz…');
  try {
    const o = t.orig || { src: clave(t), skip: t.skip || 0, cut: t.cut || 0 }, b = await cargar({ ...t, src: o.src });
    const corr = t.orig ? (t.cut || 0) + t.orig.cut : o.cut, a = Math.round((o.skip + corr) * SR), n = b.numberOfChannels, x = b.getChannelData(0).slice(a, a + Math.round(t.dur * SR));
    if (n > 1) { const z = b.getChannelData(1); for (let i = 0; i < x.length; i++) x[i] = (x[i] + z[a + i]) / 2; }
    const y = await enTono(x, { raiz: +$('raiz').value, escala: $('escala').value, fuerza: +$('fuerza').value }, p => { $('aviso').hidden = false; $('aviso').querySelector('span').textContent = `Afinando tu voz… ${Math.round(p * 100)}%`; });
    const r = await nuevaPista('', [y], 0); await tx('audio', 'readwrite', q => { q.put(r.blob, r.t.id); });
    if (song !== s) return; marca(); Object.assign(t, { orig: { src: o.src, skip: o.skip, cut: corr }, src: r.t.id, skip: r.t.skip, cut: 0, peaks: r.t.peaks }); cambio(); await cargar(t); pintar(); aviso('Listo, ya tiene autotune.');
  } catch (e) { falla('No se pudo poner el autotune.', e); } finally { ocupado = false; }
};
$('bOriginal').onclick = async () => {
  $('dTono').close(); const t = song.tracks.find(x => x.id === tuneada); if (!t?.orig || ocupado) return; marca();
  Object.assign(t, { src: t.orig.src, skip: t.orig.skip, cut: t.orig.cut + (t.cut || 0) }); delete t.orig; const b = await cargar(t), a = Math.round((t.skip + t.cut) * SR); t.peaks = picos(b.getChannelData(0).subarray(a, a + Math.round(t.dur * SR)), 0); cambio(); pintar(); reinicia(); aviso('Volviste a tu voz original.');
};

/* ---------- Batería ---------- */
const RITMOS = { // bombo, tarola, platillo; cada signo es un dieciseisavo
  'Trap': ['x.....x...x.....', '........x.......', 'x.x.x.x.x.xxx.x.'], 'Reggaetón': ['x...x...x...x...', '...x..x....x..x.', 'x.x.x.x.x.x.x.x.'],
  'Boom bap': ['x......x..x.....', '....x.......x...', 'x.x.x.x.x.x.x.x.'], 'Pop': ['x.......x.x.....', '....x.......x...', 'x.x.x.x.x.x.x.x.'],
  'Cumbia': ['x.......x.......', '....x.......x...', 'x.xxx.xxx.xxx.xx'], 'Corrido 3/4': ['x...........', '....x...x...', 'x...x...x...'], 'Balada 6/8': ['x.....x...x.', '......x.....', 'x.x.x.x.x.x.'] };
for (const k in RITMOS) $('ritmo').add(new Option(k, k));
async function bateria(nombre, seg) {
  const p = RITMOS[nombre], st = 60 / song.bpm / 4, n = Math.ceil(seg / (st * p[0].length)) * p[0].length, o = new OfflineAudioContext(1, Math.ceil((n * st + .5) * SR), SR), m = o.createGain(); m.gain.value = .75; m.connect(o.destination);
  const rb = o.createBuffer(1, SR / 2, SR), d = rb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const env = (t, v, dur) => { const g = o.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); g.connect(m); return g; };
  const osc = (t, a, b, v, dur) => { const x = o.createOscillator(); x.frequency.setValueAtTime(a, t); x.frequency.exponentialRampToValueAtTime(b, t + dur * .4); x.connect(env(t, v, dur)); x.start(t); x.stop(t + dur); };
  const ruido = (t, f, v, dur) => { const x = o.createBufferSource(), h = o.createBiquadFilter(); x.buffer = rb; h.type = 'highpass'; h.frequency.value = f; x.connect(h); h.connect(env(t, v, dur)); x.start(t, 0, dur); };
  for (let i = 0; i < n; i++) { const k = i % p[0].length, t = i * st; if (p[0][k] === 'x') osc(t, 150, 46, .95, .32); if (p[1][k] === 'x') { osc(t, 230, 170, .35, .12); ruido(t, 1500, .5, .18); } if (p[2][k] === 'x') ruido(t, 7500, k % 4 ? .14 : .22, .05); }
  return (await o.startRendering()).getChannelData(0);
}
$('bBateria').onclick = () => { if (!grab) $('dBateria').showModal(); };
$('bPonBat').onclick = async () => {
  $('dBateria').close(); if (ocupado) return; ocupado = true; const s = song, k = $('ritmo').value, c = +$('compases').value, vuelta = 60 / s.bpm / 4 * RITMOS[k][0].length; aviso('Haciendo la batería…');
  try { audio(); const r = await nuevaPista('Batería ' + k, [await bateria(k, c ? c * vuelta : Math.max(largo(), 8 * vuelta))], 0, { vol: .8 }); if (song !== s) return; marca(); s.tracks.push(r.t); s.updatedAt = Date.now(); await tx(['songs', 'audio'], 'readwrite', (a, b) => { a.put(s); b.put(r.blob, r.t.id); }); await cargar(r.t); pintar(); reinicia(); aviso('Listo, ya tiene batería.'); } catch (e) { falla('No se pudo hacer la batería.', e); } finally { ocupado = false; }
};

/* ---------- Masterizado y afinador ---------- */
$('master').onchange = e => { song.master = e.target.value; cambio(); if (ctx) { const v = master; const p = !!sonando; if (p) detener(); v.disconnect(); master = salida(ctx, song.master); if (p) tocar(); } };
let afinador;
$('bAfinador').onclick = async () => {
  $('dMenu').close(); if (ocupado || grab) return; detener(); $('nota').textContent = '–'; $('cents').textContent = 'Canta o toca una nota.'; $('dAfinador').showModal(); let ant = new Float32Array(2048);
  try { afinador = await microfono(({ d }) => { const u = new Float32Array(4096); u.set(ant); u.set(d, 2048); ant = d; const f = notaEn(bajarMuestreo(u), 200); if (!f) return; const m = midi(f), r = Math.round(m), c = Math.round((m - r) * 100); $('nota').textContent = NOTAS[(r % 12 + 12) % 12]; $('aguja').firstElementChild.style.left = 50 + c + '%'; $('cents').textContent = Math.abs(c) < 8 ? 'Afinado' : c < 0 ? 'Está bajo, súbele' : 'Está alto, bájale'; }); if (!$('dAfinador').open) { afinador.cerrar(); afinador = null; } }
  catch (e) { $('dAfinador').close(); errorMic(e); }
};
$('dAfinador').onclose = () => { afinador?.cerrar(); afinador = null; };

/* ---------- Medir retraso ---------- */
$('bMedir').onclick = async () => {
  if (ocupado || grab) return; ocupado = true; detener(); const b = $('bMedir'); b.disabled = true; $('medido').textContent = 'Escuchando…'; let mic;
  try {
    const blq = []; mic = await microfono(x => blq.push(x)); await new Promise(r => setTimeout(r, 400));
    const t = Array.from({ length: 6 }, (_, i) => ctx.currentTime + .3 + i * .7); t.forEach(x => clic(x, true)); await new Promise(r => setTimeout(r, 5000));
    const { f0, o } = unir(blq), hallados = [];
    for (const x of t) {
      const a = Math.round(x * SR) - f0, piso = (() => { let m = 0; for (let i = a - 4800; i < a; i++) m = Math.max(m, Math.abs(o[i] || 0)); return m; })();
      let top = 0; for (let i = a; i < a + SR * .6; i++) top = Math.max(top, Math.abs(o[i] || 0));
      if (top < .004 || top < piso * 3) continue; let i = a; while (Math.abs(o[i] || 0) < Math.max(top * .3, piso * 1.5)) i++; hallados.push((i - a) / SR * 1000);
    }
    hallados.sort((p, q) => p - q); const med = hallados[hallados.length >> 1];
    if (hallados.length >= 4 && hallados.filter(h => Math.abs(h - med) < 15).length >= 4) { const r = Math.round(med); pon('retraso', r); $('retraso').value = r; $('medido').textContent = `Listo: ${r} ms. Ya quedó guardado.`; }
    else $('medido').textContent = 'No alcancé a oír los clics. Sube el volumen, quita los audífonos e intenta otra vez.';
  } catch (e) { $('medido').textContent = ''; errorMic(e); } finally { mic?.cerrar(); b.disabled = false; ocupado = false; }
};
$('retraso').onchange = e => { const v = e.target.value; pon('retraso', v === '' ? '' : Math.max(0, Math.min(800, +v || 0))); };

/* ---------- Meter audio y sacar MP3 ---------- */
$('bImportar').onclick = () => $('fAudio').click();
$('fAudio').onchange = async e => {
  const fs = [...e.target.files]; e.target.value = ''; const s = song; if (!s) return;
  for (const f of fs) {
    aviso(`Metiendo "${f.name}"…`);
    try {
      audio(); const b = await ctx.decodeAudioData(await f.arrayBuffer()), a = b.getChannelData(0), z = b.numberOfChannels > 1 ? b.getChannelData(1) : null;
      let est = false; if (z) for (let i = 0; i < a.length; i += 37) if (Math.abs(a[i] - z[i]) > .002) { est = true; break; }
      const { blob, t } = await nuevaPista(f.name.replace(/\.[^.]+$/, ''), est ? [a.slice(), z.slice()] : [a.slice()], 0);
      if (song === s) marca();
      s.tracks.push(t); s.updatedAt = Date.now(); await tx(['songs', 'audio'], 'readwrite', (x, y) => { x.put(s); y.put(blob, t.id); });
      if (song === s) { await cargar(t); pintar(); } aviso(`Listo, metí "${t.name}".`);
    } catch (x) { falla(`No pude abrir "${f.name}". Prueba con MP3, WAV o M4A.`, x); }
  }
};
const limpio = n => (n || 'cancion').replace(/[\\/:*?"<>|]/g, '').trim() || 'cancion';
function bajar(blob, nombre) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function mezcla(prog) {
  await Promise.all(oye().map(cargar)); const ps = oye(), L = Math.max(...ps.map(t => t.offset + t.dur)) + (ps.some(t => /eco|reverb/.test(t.fx)) ? 2 : 0);
  const o = new OfflineAudioContext(2, Math.ceil(L * SR), SR), { v } = programar(o, salida(o, song.master), 0, 0, ps); for (const t of ps) if (v.has(t.id)) v.get(t.id).gain.value = t.vol;
  const b = await o.startRendering(); return mp3([b.getChannelData(0), b.getChannelData(1)], 192, prog);
}
$('bMp3').onclick = async () => {
  $('dMenu').close(); if (!oye().length) return aviso('No hay ninguna pista que suene.'); if (ocupado) return; ocupado = true; detener();
  try { aviso('Haciendo el MP3…'); bajar(await mezcla(p => { $('aviso').querySelector('span').textContent = `Haciendo el MP3… ${Math.round(p * 100)}%`; }), limpio(song.title) + '.mp3'); aviso('Listo, el MP3 está en tus descargas.'); } catch (e) { falla('No se pudo hacer el MP3.', e); } ocupado = false;
};
$('bCopiar').onclick = async () => { $('dMenu').close(); try { await navigator.clipboard.writeText(song.lyrics); aviso('Letra copiada.'); } catch { aviso('No se pudo copiar.'); } };
const borradas = new Set();
$('bBorrar').onclick = async () => {
  $('dMenu').close(); if (grab || ocupado) return; const s = song; borradas.add(s.id); $('bVolver').onclick();
  aviso(`Borraste "${s.title}".`, () => { borradas.delete(s.id); lista(); }, () => { borradas.delete(s.id); return tx('songs', 'readwrite', a => { a.delete(s.id); }); });
};

/* ---------- Respaldo: un solo archivo con todo ---------- */
const MAGIA = 'MIESTUDIO1';
const audiosDe = s => new Set(s.tracks.flatMap(t => [clave(t), ...(t.orig ? [t.orig.src] : [])]));
async function empacar(ss) {
  const partes = [], indice = [], puestos = new Set(); let p = 0;
  for (const s of ss) for (const k of audiosDe(s)) { if (puestos.has(k)) continue; puestos.add(k); const b = await leer('audio', k); if (!b) continue; indice.push({ k, pos: p, bytes: b.size }); p += b.size; partes.push(b); }
  const cab = new TextEncoder().encode(JSON.stringify({ songs: ss, audio: indice })), n = new DataView(new ArrayBuffer(4)); n.setUint32(0, cab.length);
  return new Blob([MAGIA, n.buffer, cab, ...partes], { type: 'application/octet-stream' });
}
async function desempacar(f) {
  const m = await f.slice(0, 14).arrayBuffer(); if (new TextDecoder().decode(m.slice(0, 10)) !== MAGIA) throw new Error('no es respaldo');
  const n = new DataView(m).getUint32(10), h = JSON.parse(await f.slice(14, 14 + n).text()), base = 14 + n; let nuevas = 0, iguales = 0;
  const ind = new Map((h.audio || h.songs.flatMap(s => s.tracks).filter(t => t.bytes).map(t => ({ k: t.id, pos: t.pos, bytes: t.bytes }))).map(a => [a.k, a]));
  for (const a of ind.values()) if (base + a.pos + a.bytes > f.size) throw new Error('respaldo incompleto');
  for (const s of h.songs) {
    const ya = await leer('songs', s.id); if (ya && ya.updatedAt === s.updatedAt) { iguales++; continue; }
    if (ya) { s.id = nid(); s.title += ' (respaldo)'; }
    for (const t of s.tracks) { delete t.pos; delete t.bytes; }
    const au = []; for (const k of audiosDe(s)) { const a = ind.get(k); if (a) au.push([k, new Blob([await f.slice(base + a.pos, base + a.pos + a.bytes).arrayBuffer()], { type: 'audio/mpeg' })]); }
    await tx(['songs', 'audio'], 'readwrite', (a, b) => { a.put(s); for (const [k, v] of au) b.put(v, k); }); nuevas++;
  }
  return { nuevas, iguales };
}
async function limpiar() { // al abrir la app, quita los audios que ya ninguna canción usa
  const usados = new Set((await todas()).flatMap(s => [...audiosDe(s)])), k = await tx('audio', 'readonly', a => a.getAllKeys()), sobra = k.filter(x => !usados.has(x));
  if (sobra.length) await tx('audio', 'readwrite', a => { for (const x of sobra) a.delete(x); });
}
const fecha = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
$('bRespaldo').onclick = async () => { try { const ss = (await todas()).filter(s => !borradas.has(s.id)); if (!ss.length) return aviso('Todavía no hay canciones.'); aviso('Preparando el respaldo…'); bajar(await empacar(ss), `mi-estudio ${fecha()}.respaldo`); pon('respaldo', Date.now()); $('dAjustes').close(); aviso('Listo, el respaldo está en tus descargas. Súbelo a tu Drive.'); } catch (e) { falla('No se pudo hacer el respaldo.', e); } };
$('bRespaldo1').onclick = async () => { $('dMenu').close(); try { await guarda(); bajar(await empacar([song]), limpio(song.title) + '.respaldo'); aviso('Listo, está en tus descargas.'); } catch (e) { falla('No se pudo hacer el respaldo.', e); } };
$('bAbrir').onclick = () => $('fRespaldo').click();
$('fRespaldo').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('dAjustes').close(); aviso('Abriendo el respaldo…'); try { const r = await desempacar(f); aviso(r.nuevas ? r.nuevas === 1 ? 'Listo, entró 1 canción.' : `Listo, entraron ${r.nuevas} canciones.` : 'Esas canciones ya estaban aquí.'); lista(); } catch (x) { falla(/respaldo/.test(x.message) ? 'Ese archivo no es un respaldo de Mi estudio, o está incompleto.' : 'No se pudo abrir el respaldo.', x); } };

/* ---------- Ventanas y arranque ---------- */
$('bAjustes').onclick = async () => {
  $('retraso').value = pref('retraso', ''); $('medido').textContent = ''; $('dAjustes').showModal();
  const u = await navigator.storage?.estimate?.(), r = +pref('respaldo', 0);
  $('espacio').textContent = (u ? `Usas ${(u.usage / 1e6).toFixed(0)} MB en este aparato. ` : '') + (r ? 'Último respaldo: ' + new Date(r).toLocaleDateString('es-MX') + '.' : 'Todavía no has hecho ningún respaldo.');
};
$('bMenu').onclick = () => { if (!grab) { $('master').value = song.master || 'natural'; $('dMenu').showModal(); } };
for (const b of document.querySelectorAll('.cerrar')) b.onclick = () => b.closest('dialog').close();
botones();
(async () => {
  try {
    await lista(); const u = pref('ultima', ''); if (u && !song) await abrir(u);
    await recuperar(); if (!song) lista(); limpiar().catch(console.warn);
  } catch (e) { falla('No se pudo abrir el guardado de este aparato.', e); }
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
})();
