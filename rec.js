// Captura el micrófono muestra por muestra, con su número de cuadro exacto.
class Captura extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; this.f = 0; }
  process(entradas) {
    const x = entradas[0][0];
    if (this.n === 0) this.f = currentFrame;
    if (x) this.b.set(x, this.n); else this.b.fill(0, this.n, this.n + 128);
    this.n += 128;
    if (this.n === 2048) {
      this.port.postMessage({ f: this.f, d: this.b }, [this.b.buffer]);
      this.b = new Float32Array(2048);
      this.n = 0;
    }
    return true;
  }
}
registerProcessor('captura', Captura);
