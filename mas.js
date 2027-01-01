'use strict';
/* Lo que se agregó después: editar un pedazo, detectar tono y BPM, partes de la canción, batería por cuadritos y más formas de sacar la canción. */
const progreso = txt => p => { $('aviso').hidden = false; $('aviso').querySelector('span').textContent = `${txt} ${Math.round(p * 100)}%`; };
const trabajo = (msg, prog = () => {}) => new Promise((ok, mal) => { const w = new Worker('tono.js'); w.onerror = e => { w.terminate(); mal(e); }; w.onmessage = ({ data }) => { if (data.p != null) return prog(data.p); w.terminate(); data.error ? mal(new Error(data.error)) : ok(data); }; w.postMessage(msg); });

/* ---------- Editar un pedazo ---------- */
let marcado = false; const marcaUna = () => { if (!marcado) { marca(); marcado = true; } };
ACC.editar = t => { marcado = false; $('eVol').value = t.gan ?? 1; for (const k of ['fi', 'fo']) { $(k).max = Math.min(10, t.dur / 2).toFixed(1); $(k).value = t[k] || 0; } letreros(t); $('eOriginal').hidden = !t.orig; $('dEditar').showModal(); };
const letreros = t => { $('eVolT').textContent = Math.round((t.gan ?? 1) * 100) + '%'; $('fiT').textContent = (t.fi || 0).toFixed(1) + ' s'; $('foT').textContent = (t.fo || 0).toFixed(1) + ' s'; };
for (const [id, k] of [['eVol', 'gan'], ['fi', 'fi'], ['fo', 'fo']]) { $(id).oninput = e => { const t = pedazo(); if (!t) return; marcaUna(); t[k] = +e.target.value; letreros(t); cambio(); sucio(); }; $(id).onchange = reinicia; }
// De qué parte del audio original salió lo que hoy tiene el pedazo.
function enOrig(t) { const o = t.orig, f = o.f || 1, dur = t.dur * f, c = (t.cut || 0) * f; return { cut: o.rev ? o.cut + o.len - c - dur : o.cut + c, dur }; }
async function procesa(op, o, texto, listo) {
  const s = song, t = pedazo(); $('dEditar').close(); if (!t || ocupado || grab) return; ocupado = true; detener(); aviso(texto);
  try {
    const b = await cargar(t), a = Math.round(((t.skip || 0) + (t.cut || 0)) * SR), cs = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i).slice(a, a + Math.round(t.dur * SR)));
    const y = (await trabajo({ op, cs, ...o }, progreso(texto))).cs, r = await nuevaPista('', y, 0); await tx('audio', 'readwrite', q => { q.put(r.blob, r.t.id); });
    if (song !== s) return; marca(); const v = t.orig, e = v ? enOrig(t) : { cut: t.cut || 0, dur: t.dur };
    t.orig = { src: v ? v.src : clave(t), skip: v ? v.skip : t.skip || 0, cut: e.cut, len: e.dur, f: e.dur / r.t.dur, rev: !!(v && v.rev) !== (op === 'reves'), ops: true };
    Object.assign(t, { src: r.t.id, skip: r.t.skip, cut: 0, dur: r.t.dur, peaks: r.t.peaks }); cambio(); await cargar(t); pintar(); aviso(listo);
  } catch (e) { falla('No se pudo hacer el cambio.', e); } finally { ocupado = false; }
}
for (let i = 12; i >= -12; i--) if (i) $('eSemi').add(new Option((i > 0 ? '+' + i : i) + (Math.abs(i) === 12 ? ' (una octava)' : Math.abs(i) === 1 ? ' medio tono' : ' medios tonos'), i, i === 2, i === 2));
$('eTono').onclick = () => procesa($('eModo').value, { semi: +$('eSemi').value }, 'Cambiando el tono…', 'Listo, cambió el tono.');
$('eVel').oninput = e => { $('eVelT').textContent = e.target.value + '%'; };
$('eVeloz').onclick = () => { const vel = +$('eVel').value; if (vel === 100) return aviso('Mueve la velocidad primero.'); procesa('velocidad', { vel }, 'Cambiando la velocidad…', 'Listo, cambió la velocidad.'); };
$('eRuido').onclick = () => procesa('ruido', { fuerza: +$('eFuerza').value }, 'Quitando el ruido…', 'Listo, menos ruido de fondo.');
$('eParejo').onclick = () => procesa('parejar', {}, 'Subiendo el volumen…', 'Listo, ya se oye a buen volumen.');
$('eReves').onclick = () => procesa('reves', {}, 'Volteando…', 'Listo, suena al revés.');
$('eOriginal').onclick = () => { $('dEditar').close(); tuneada = elegido; $('bOriginal').onclick(); };

/* ---------- Detectar tono y BPM ---------- */
async function sumada(seg) { // junta lo que suena, para escucharlo
  const ps = oye(); await Promise.all(ps.map(cargar)); if (!ps.length) return null; const t0 = Math.min(...ps.map(t => t.offset)), x = new Float32Array(Math.ceil(Math.min(seg, Math.max(...ps.map(t => t.offset + t.dur)) - t0) * SR));
  for (const t of ps) { const b = bufs.get(clave(t)); if (!b) continue; const d = b.getChannelData(0), a = Math.round(((t.skip || 0) + (t.cut || 0)) * SR), i0 = Math.round((t.offset - t0) * SR), n = Math.min(x.length - i0, Math.round(t.dur * SR), d.length - a); for (let i = 0; i < n; i++) x[i0 + i] += d[a + i] * t.vol; }
  return x;
}
async function detecta(ver, salida, poner) {
  if (ocupado || grab) return; ocupado = true; const s = song; $(salida).textContent = 'Escuchando la canción…';
  try { const x = await sumada(120), r = x && (await trabajo({ ver, x })).r; if (song === s) $(salida).textContent = r ? poner(r) : 'No pude detectarlo. Funciona mejor si hay un beat o guitarra.'; } catch (e) { $(salida).textContent = ''; falla('No se pudo detectar.', e); } finally { ocupado = false; }
}
const ponBpm = v => { $('bpm').value = v; $('bpm').onchange({ target: $('bpm') }); };
$('bDetBpm').onclick = () => detecta('bpm', 'detBpm', r => { ponBpm(r); return `Parece que va a ${r} BPM. Si se siente muy rápido o muy lento, usa mitad o doble.`; });
$('bMitad').onclick = () => ponBpm(song.bpm / 2); $('bDoble').onclick = () => ponBpm(song.bpm * 2);
$('bDetTono').onclick = () => detecta('tono', 'detTono', r => { $('raiz').value = r.raiz; $('escala').value = r.escala; return `Parece ${NOTAS[r.raiz]} ${r.escala}.` + (r.v < .6 ? ' No estoy muy seguro, compruébalo de oído.' : ''); });

/* ---------- Partes de la canción ---------- */
function verPartes() {
  const u = $('partes'), ps = (song.partes || []).sort((a, b) => a.t - b.t); u.textContent = ps.length ? '' : 'Pon la rayita donde empieza una parte y agrégala.';
  for (const p of ps) { const d = document.createElement('div'), b = document.createElement('button'), x = document.createElement('button'); d.className = 'parte'; b.textContent = `${p.n} · ${mmss(p.t)}`; b.onclick = () => { $('dPartes').close(); saltar(p.t); aLaVista(p.t); }; x.textContent = '✕'; x.setAttribute('aria-label', 'Quitar ' + p.n); x.onclick = () => { song.partes = song.partes.filter(q => q !== p); cambio(); verPartes(); sucio(); }; d.append(b, x); u.append(d); }
}
$('bPartes').onclick = () => { $('dMenu').close(); verPartes(); $('dPartes').showModal(); };
$('bPonParte').onclick = () => { const c = compasS(), t = iman ? Math.round(ahora() / c) * c : ahora(); song.partes = (song.partes || []).filter(p => Math.abs(p.t - t) > .05); song.partes.push({ t, n: $('parteN').value }); cambio(); verPartes(); sucio(); };

/* ---------- Batería por cuadritos ---------- */
let patron = [], oyendo = null;
function verPatron() {
  const u = $('patron'); u.textContent = ''; ['Bombo', 'Tarola', 'Platillo'].forEach((n, f) => {
    const s = document.createElement('span'), d = document.createElement('div'); s.textContent = n; d.className = 'pasos'; d.style.gridTemplateColumns = `repeat(${patron[f].length / 2},1fr)`;
    patron[f].forEach((v, i) => { const b = document.createElement('button'); b.className = i % 4 ? '' : 'pulso'; b.setAttribute('aria-label', `${n} ${i + 1}`); b.setAttribute('aria-pressed', v === 'x'); b.onclick = () => { patron[f][i] = patron[f][i] === 'x' ? '.' : 'x'; b.setAttribute('aria-pressed', patron[f][i] === 'x'); if (oyendo) escucha(); }; d.append(b); }); u.append(s, d);
  });
}
const callar = () => { const o = oyendo; oyendo = null; if (o?.stop) { try { o.stop(); } catch {} } $('bOirBat').textContent = 'Escuchar'; };
async function escucha() {
  callar(); const yo = oyendo = {}; $('bOirBat').textContent = 'Parar'; audio(); const vuelta = 60 / song.bpm / 4 * patron[0].length, d = await bateria(patron, vuelta * 2); if (oyendo !== yo) return;
  const n = Math.round(vuelta * 2 * SR), b = ctx.createBuffer(1, n, SR), s = ctx.createBufferSource(); b.copyToChannel(d.subarray(0, n), 0); s.buffer = b; s.loop = true; s.connect(master); s.start(); oyendo = s;
}
$('ritmo').onchange = () => { patron = RITMOS[$('ritmo').value].map(x => [...x]); verPatron(); if (oyendo) escucha(); }; $('ritmo').onchange();
$('bOirBat').onclick = () => { if (oyendo) callar(); else { detener(); escucha(); } }; $('dBateria').addEventListener('close', callar);

/* ---------- Oírte mientras cantas ---------- */
const verOir = () => $('bOirme').setAttribute('aria-pressed', pref('oirme', '0') === '1'); verOir();
$('bOirme').onclick = () => { pon('oirme', pref('oirme', '0') === '1' ? 0 : 1); verOir(); };

/* ---------- Sacar en WAV y por pistas ---------- */
function wav(b) {
  const c = b.numberOfChannels, n = b.length, v = new DataView(new ArrayBuffer(44 + n * c * 2)), tx = (p, s) => { for (let i = 0; i < 4; i++) v.setUint8(p + i, s.charCodeAt(i)); }, ch = Array.from({ length: c }, (_, i) => b.getChannelData(i));
  tx(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); tx(8, 'WAVE'); tx(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true); tx(36, 'data'); v.setUint32(40, n * c * 2, true);
  for (let i = 0, p = 44; i < n; i++) for (let k = 0; k < c; k++, p += 2) v.setInt16(p, Math.max(-1, Math.min(1, ch[k][i])) * 32767, true); return new Blob([v.buffer], { type: 'audio/wav' });
}
const TCRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
async function zip(fs) { // un .zip sencillo, sin comprimir (el MP3 ya viene comprimido)
  const o = [], cen = []; let pos = 0;
  for (const { n, blob } of fs) { const d = new Uint8Array(await blob.arrayBuffer()), nom = new TextEncoder().encode(n); let c = -1; for (const x of d) c = TCRC[(c ^ x) & 255] ^ c >>> 8; c = ~c >>> 0;
    const cab = (firma, ex) => { const v = new DataView(new ArrayBuffer(ex ? 46 : 30)); let p = 0; const s = x => { v.setUint16(p, x, true); p += 2; }, l = x => { v.setUint32(p, x, true); p += 4; }; l(firma); if (ex) s(20); s(20); s(0x800); s(0); s(0); s(0x21); l(c); l(d.length); l(d.length); s(nom.length); s(0); if (ex) { s(0); s(0); s(0); l(0); l(pos); } return v.buffer; };
    cen.push(cab(0x02014b50, true), nom); o.push(cab(0x04034b50), nom, d); pos += 30 + nom.length + d.length; }
  const t = cen.reduce((a, x) => a + x.byteLength, 0), f = new DataView(new ArrayBuffer(22)); f.setUint32(0, 0x06054b50, true); f.setUint16(8, fs.length, true); f.setUint16(10, fs.length, true); f.setUint32(12, t, true); f.setUint32(16, pos, true); return new Blob([...o, ...cen, f.buffer], { type: 'application/zip' });
}
async function saca(texto, fn) { $('dMenu').close(); if (!oye().length) return aviso('No hay ninguna pista que suene.'); if (ocupado || grab) return; ocupado = true; detener(); aviso(texto); try { await fn(); } catch (e) { falla('No se pudo sacar el archivo.', e); } finally { ocupado = false; } }
$('bWav').onclick = () => saca('Haciendo el WAV…', async () => { bajar(wav(await rinde()), limpio(song.title) + '.wav'); aviso('Listo, el WAV está en tus descargas.'); });
async function porPistas() { const cs = carriles().filter(c => c.clips.some(suena)), fs = []; for (const [i, c] of cs.entries()) { progreso('Sacando las pistas…')(i / cs.length); const b = await rinde(c.clips, 'plano'); fs.push({ n: `${String(i + 1).padStart(2, '0')} ${limpio(c.nombre)}.mp3`, blob: await mp3([b.getChannelData(0), b.getChannelData(1)], 192) }); } return zip(fs); }
$('bPistas').onclick = () => saca('Sacando las pistas…', async () => { bajar(await porPistas(), limpio(song.title) + ' (pistas).zip'); aviso('Listo, el .zip con las pistas está en tus descargas.'); });
$('bCopiaC').onclick = async () => { $('dMenu').close(); if (ocupado || grab) return; await guarda(); const f = Date.now(), s = structuredClone(song); for (const t of s.tracks) { t.src = clave(t); t.id = nid(); } Object.assign(s, { id: nid(), title: s.title + ' (copia)', createdAt: f, updatedAt: f }); await tx('songs', 'readwrite', a => { a.put(s); }); detener(); await abrir(s.id); aviso('Ya estás en la copia. La original quedó igual.'); };

panel(); arranque();
