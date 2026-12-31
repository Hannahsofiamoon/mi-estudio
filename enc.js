// Convierte audio a MP3 sin trabar la pantalla.
importScripts('lame.min.js');
onmessage = ({ data: { canales, sr, kbps } }) => {
  try {
    const n = canales.length, enc = new lamejs.Mp3Encoder(n, sr, kbps), out = [], P = 1152;
    const i16 = f => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v * 32767; } return o; };
    const largo = canales[0].length;
    for (let i = 0; i < largo; i += P) {
      const a = i16(canales[0].subarray(i, i + P));
      const r = n > 1 ? enc.encodeBuffer(a, i16(canales[1].subarray(i, i + P))) : enc.encodeBuffer(a);
      if (r.length) out.push(new Uint8Array(r));
      if ((i / P) % 300 === 0) postMessage({ p: i / largo });
    }
    const fin = enc.flush();
    if (fin.length) out.push(new Uint8Array(fin));
    postMessage({ blob: new Blob(out, { type: 'audio/mpeg' }) });
  } catch (e) { postMessage({ error: String(e) }); }
};
