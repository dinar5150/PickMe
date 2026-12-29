// Fixed buffers and precomputed FFT coefficients keep allocations off the audio thread.
class Spectrum {
  constructor(rate) {
    const n = (this.n = 2 ** Math.round(Math.log2(rate * 0.011)));
    this.bins = Math.min(n / 2 - 1, Math.round((8500 * n) / rate));
    this.samples = new Float32Array(n);
    this.real = new Float32Array(n);
    this.imag = new Float32Array(n);
    this.window = new Float32Array(n);
    this.reverse = new Uint16Array(n);
    this.cos = new Float32Array(n);
    this.sin = new Float32Array(n);
    this.pos = 0;
    for (let i = 0; i < n; i++) {
      const angle = (-2 * Math.PI * i) / n;
      this.cos[i] = Math.cos(angle);
      this.sin[i] = Math.sin(angle);
      this.window[i] = 0.5 - 0.5 * this.cos[i];
      this.reverse[i] = (this.reverse[i >> 1] >> 1) | ((i & 1) * (n >> 1));
    }
  }

  append(value) {
    this.samples[this.pos] = value;
    this.pos = (this.pos + 1) & (this.n - 1);
  }

  transform() {
    const { real, imag, n } = this;
    for (let i = 0; i < n; i++) {
      real[this.reverse[i]] = this.samples[(this.pos + i) & (n - 1)] * this.window[i];
    }
    imag.fill(0);
    for (let half = 1; half < n; half *= 2) {
      const stride = n / (2 * half);
      for (let start = 0; start < n; start += 2 * half) {
        for (let j = 0; j < half; j++) {
          const a = start + j,
            b = a + half;
          const c = this.cos[j * stride],
            s = this.sin[j * stride];
          const re = real[b] * c - imag[b] * s,
            im = real[b] * s + imag[b] * c;
          real[b] = real[a] - re;
          imag[b] = imag[a] - im;
          real[a] += re;
          imag[a] += im;
        }
      }
    }
  }
}

class AttackDetector {
  constructor(rate) {
    this.size = Math.round(rate * 0.002);
    this.lockout = Math.round(rate * 0.055);
    this.last = -Infinity;
    this.maxRms = this.count = this.power = this.level = 0;
    this.spectrum = new Spectrum(rate);
    this.history = Array.from({ length: 8 }, () => new Float32Array(this.spectrum.bins + 1));
    this.index = this.baseline = this.peak = 0;
    this.levels = new Float32Array(10);
    this.cursor = 0;
    this.wait = Math.round(rate * 0.048);
  }
  // Positive log spectral flux against a short history of the ringing string.
  flux(floor) {
    const fft = this.spectrum;
    fft.transform();
    const h = this.history,
      k = this.index;
    const gain = 4 / (fft.n * Math.max(floor * 0.1, this.level * 0.02, 0.00045));
    let sum = 0;
    for (let i = 1; i <= fft.bins; i++) {
      const magnitude = Math.sqrt(fft.real[i] ** 2 + fft.imag[i] ** 2);
      const old = Math.max(h[k][i], h[(k + 1) % 8][i], h[(k + 2) % 8][i], h[(k + 3) % 8][i]);
      h[k][i] = magnitude;
      if (magnitude > old) sum += Math.log((1 + gain * magnitude) / (1 + gain * old));
    }
    this.index = (k + 1) % 8;
    return sum;
  }
  push(sample, frame, floor) {
    this.spectrum.append(sample);
    this.power += sample * sample;
    if (++this.count < this.size) return;
    const rms = Math.sqrt(this.power / this.size);
    this.maxRms = Math.max(this.maxRms, rms);
    this.power = this.count = 0;
    this.level = Math.max(rms, this.level * 0.92);
    const previousLevel = this.levels[this.cursor];
    this.levels[this.cursor] = this.level;
    this.cursor = (this.cursor + 1) % this.levels.length;
    const score = this.flux(floor);
    const threshold = Math.max(6, this.baseline * 3);
    this.baseline += 0.045 * (Math.min(score, threshold) - this.baseline);
    // A pick may first damp the ringing string. Prefer the strongest sustained attack
    // in the next 48 ms, retaining its original timestamp for scoring.
    const center = frame + 1 - this.spectrum.n / 2;
    // A quieter pick can have less than half the previous level. Keep it
    // if the new sound persists. Let a fresh attack replace a quiet candidate.
    if (this.peak) {
      const age = center - this.at;
      if (age <= 4 * this.size) this.tail = Math.max(this.tail, rms);
      else if (age >= 7 * this.size && age <= 12 * this.size)
        this.sustain = Math.max(this.sustain, rms);
      if (age === 7 * this.size && this.level < this.before * 0.46) this.quiet = true;
      if (
        age === 12 * this.size &&
        (this.tail < this.before * 0.12 ||
          (this.quiet &&
            this.sustain < Math.max(this.before * 0.15, this.tail * 0.7, floor * 0.55)))
      )
        this.peak = 0;
    }
    if (this.peak && center >= this.deadline) {
      this.peak = 0;
      this.last = this.at;
      return this.at;
    }
    if (
      center < 0 ||
      center - this.last <= this.lockout ||
      score < threshold ||
      score <= (this.quiet ? 0 : this.peak)
    )
      return;
    if (this.level < floor || rms < previousLevel * 0.12) return;
    if (!this.peak) this.deadline = center + this.wait;
    this.before = previousLevel;
    this.tail = this.sustain = 0;
    this.quiet = false;
    this.at = center;
    this.peak = score;
  }
}

if (typeof module !== 'undefined') module.exports = AttackDetector;
if (typeof AudioWorkletProcessor !== 'undefined') {
  registerProcessor(
    'pick-detector',
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.detector = new AttackDetector(sampleRate);
        this.floor = 0.01;
        this.channel = 0;
        this.peak = 0;
        this.report = 0;
        this.port.onmessage = ({ data }) => {
          this.floor = 10 ** (data.threshold / 20);
          if (this.channel !== data.channel) this.detector = new AttackDetector(sampleRate);
          this.channel = data.channel;
        };
      }
      process([input]) {
        const samples = input[this.channel];
        if (samples) {
          for (let i = 0; i < samples.length; i++) {
            this.peak = Math.max(this.peak, Math.abs(samples[i]));
            const frame = this.detector.push(samples[i], currentFrame + i, this.floor);
            if (frame !== undefined) this.port.postMessage({ attack: frame / sampleRate });
          }
        }
        if (currentFrame >= this.report) {
          this.port.postMessage({
            peak: this.peak,
            rms: this.detector.maxRms,
            channels: input.length,
            time: currentFrame / sampleRate,
          });
          this.detector.maxRms = 0;
          this.report = currentFrame + sampleRate / 20;
          this.peak = 0;
        }
        // Output is intentionally silent. Never monitor the guitar through the browser.
        return true;
      }
    },
  );
}
