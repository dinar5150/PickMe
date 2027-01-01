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
    this.rate = rate;
    // Store enough history for peak confirmation, search and envelope warmup.
    this.raw = new Float32Array(2 ** Math.ceil(Math.log2(rate * 0.115)));
    this.setStep();
    this.last = -Infinity;
    this.maxRms = this.count = this.power = this.level = 0;
    this.spectrum = new Spectrum(rate);
    this.history = Array.from({ length: 8 }, () => new Float32Array(this.spectrum.bins + 1));
    this.index = this.baseline = this.peak = 0;
    this.levels = new Float32Array(10);
    this.cursor = 0;
    this.fastWait = Math.round(rate * 0.024);
    this.firstWait = Math.round(rate * 0.048);
  }
  // At fast subdivisions, leave room for a slightly early next pick.
  setStep(seconds = Infinity) {
    this.lockout = Math.round(this.rate * Math.max(0.038, Math.min(0.055, seconds * 0.55)));
  }
  // Backtrack inside the FFT ring, using half-millisecond blocks.
  // Require a marked rise over both the local background and the input floor.
  refine(center, floor) {
    const { samples, pos, n } = this.spectrum;
    const width = Math.round(this.rate * 0.0005);
    let previous = samples[pos],
      sum = 0,
      best = 0,
      onset = center;
    let background = 0;
    for (let j = 1; j < n; j++) {
      const current = samples[(pos + j) & (n - 1)];
      const delta = current - previous;
      previous = current;
      sum += delta * delta;
      if (j % width !== 0) continue;
      const offset = j - width - n / 2;
      if (
        Math.abs(offset) <= 0.004 * this.rate &&
        sum > best &&
        sum > background * 5 &&
        sum > width * floor * floor * 0.0025
      ) {
        best = sum;
        onset = center + offset;
      }
      background = Math.max(sum, background * 0.85);
      sum = 0;
    }
    return Math.max(0, onset);
  }

  // With a quiet lead-in, use the waveform rise as a stable reference. The
  // strongest FFT hop may move between pick contact and the ringing note.
  quietAttack(frame, floor) {
    const raw = this.raw;
    const mask = raw.length - 1;
    const start = Math.max(0, this.at - Math.round(this.rate * 0.026));
    const end = Math.min(frame, this.at + Math.round(this.rate * 0.018));
    let peak = 0,
      background = 0;
    for (let i = start; i <= end; i++) {
      const v = Math.abs(raw[i & mask]);
      peak = Math.max(peak, v);
      if (i < start + this.size * 2) background = Math.max(background, v);
    }
    if (peak < background * 8) return;
    const threshold = Math.max(peak * 0.18, background * 2, floor * 0.25);
    for (let i = start; i <= end; i++) {
      if (Math.abs(raw[i & mask]) >= threshold) return i;
    }
  }

  // Locate the attack between FFT hops. A pick produces a sharp change in slope
  // even when a previous note is still ringing. No tempo or click time is used.
  localize(frame, floor) {
    const early = this.quietAttack(frame, floor);
    // With overlapping notes, search near the spectral peak. Do not shift
    // the whole search window again based on the coarse slope estimate.
    const anchor = early ?? this.at;
    const samples = this.raw;
    const mask = samples.length - 1;
    const width = Math.round(this.rate * 0.0004);
    const radius = Math.round(this.rate * (early === undefined ? 0.009 : 0.004));
    const start = Math.max(2, anchor - radius);
    const end = Math.min(frame - width, anchor + radius);
    const noise = floor * floor * 0.00015;
    let fast = 0,
      slow = 0,
      best = early === undefined ? 3.5 : 6,
      result = early ?? this.onset;
    // Warm up both envelopes before comparing the 0.4 ms and 6.4 ms energies.
    for (let i = Math.max(2, start - 24 * width); i <= end; i++) {
      const current = samples[i & mask];
      const previous = samples[(i - 1) & mask];
      const slope = current - previous;
      const curvature = slope - (previous - samples[(i - 2) & mask]);
      const energy = slope * slope + 100 * curvature * curvature;
      fast += (energy - fast) / width;
      slow += (energy - slow) / (16 * width);
      if (i < start) continue;
      const contrast = fast / (slow + noise);
      if (contrast > best) {
        best = contrast;
        result = i - Math.round(width * 0.4);
      }
    }
    // A soft attack without a clear edge keeps its original estimate.
    return Math.max(0, result);
  }

  // A transient in the overtones can fire the spectral detector even though
  // the waveform keeps repeating across the entire candidate attack.
  isSustained(frame) {
    const raw = this.raw,
      mask = raw.length - 1;
    const stride = Math.max(1, Math.round(this.rate / 8000));
    const begin = this.at - Math.round(0.02 * this.rate);
    const middle = this.at - Math.round(0.004 * this.rate);
    const end = Math.min(frame, this.at + Math.round(0.014 * this.rate));
    if (begin < 0.018 * this.rate || end - this.at < 0.005 * this.rate) return false;
    let power = 0;
    for (let i = begin; i < middle; i += stride) power += raw[i & mask] ** 2;
    if (power === 0) return false;
    // Only trust a period when the previous cycles agree closely.
    const lagStep = Math.max(1, Math.round(this.rate / 24000));
    let best = power * 0.04,
      period = 0;
    for (let lag = Math.round(this.rate * 0.001); lag <= this.rate * 0.018; lag += lagStep) {
      let error = 0;
      for (let i = begin; i < middle; i += stride) {
        error += (raw[i & mask] - raw[(i - lag) & mask]) ** 2;
        if (error >= best) break;
      }
      if (error < best) {
        best = error;
        period = lag;
      }
    }
    if (!period) return false;
    // Check at full resolution across the onset. A real re-pick usually
    // changes amplitude or phase even when the pitch stays the same.
    let error = 0,
      total = 0;
    for (let i = middle; i <= end; i++) {
      const now = raw[i & mask],
        prior = raw[(i - period) & mask];
      error += (now - prior) ** 2;
      total += now * now + prior * prior;
    }
    return error < total * 0.013;
  }

  // A short broadband pop can have high flux even over a ringing string.
  // Keep the candidate if it adds a sustained body after the initial burst.
  isImpulse(frame, floor) {
    const raw = this.raw;
    const mask = raw.length - 1;
    const span = 3 * this.size;
    const split = this.at + 4 * this.size;
    if (frame < split + span) return false;
    let burst = 0,
      high = 0;
    for (let i = this.at - span; i < split; i++) {
      const current = raw[i & mask];
      const previous = raw[(i - 1) & mask];
      burst += (current - previous) ** 2;
      high += (current - 2 * previous + raw[(i - 2) & mask]) ** 2;
    }
    if (!burst || high < 2 * burst) return false;
    let tail = 0,
      before = 0,
      after = 0;
    for (let i = 0; i < span; i++) {
      const v = raw[(split + i) & mask];
      tail += (v - raw[(split + i - 1) & mask]) ** 2;
      before += raw[(this.at - 2 * span + i) & mask] ** 2;
      after += v * v;
    }
    return tail < burst * 0.02 && after < Math.max(before * 2, span * floor * floor);
  }

  // Positive log spectral flux against a short history of the ringing string.
  flux(floor, quiet) {
    const fft = this.spectrum;
    fft.transform();
    const h = this.history,
      k = this.index;
    // Increase sensitivity during decay without lowering the user’s RMS floor.
    const scale = quiet ? 0.5 : 1;
    const gain = 4 / (fft.n * Math.max(floor * 0.1, scale * this.level * 0.006, scale * 0.00045));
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
    this.raw[frame & (this.raw.length - 1)] = sample;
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
    const score = this.flux(floor, this.level < previousLevel * 0.75);
    // A previous note can mask a weaker pick. Require a rise above the
    // recent flux baseline even when the absolute cutoff is lower.
    const ringing = previousLevel > floor * 3;
    const threshold = ringing ? Math.max(5, this.baseline * 2.8) : Math.max(6, this.baseline * 3);
    this.baseline += 0.045 * (Math.min(score, threshold) - this.baseline);
    // The middle of the FFT window is the time of this analysis frame.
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
      if (this.isImpulse(frame, floor) || this.isSustained(frame)) return;
      this.last = this.at;
      return this.localize(frame, floor);
    }
    if (
      center < 0 ||
      center - this.last <= this.lockout ||
      score < threshold ||
      score <= (this.quiet ? 0 : this.peak)
    )
      return;
    if (this.level < floor || rms < previousLevel * 0.12) return;
    if (!this.peak) {
      // After a rest the pick can touch the string well before it rings.
      // Within a run, confirm sooner to avoid merging successive strokes.
      const afterRest = center - this.last > this.rate * 0.32;
      this.deadline = center + (afterRest ? this.firstWait : this.fastWait);
    }
    this.before = previousLevel;
    this.tail = this.sustain = 0;
    this.quiet = false;
    // Keep peak age and lockout on the analysis clock. Only refine the reported time.
    this.at = center;
    this.onset = this.refine(center, floor);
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
        this.halfWindow = Math.ceil(sampleRate * 0.02) + 3;
        this.window = new Float32Array(this.halfWindow * 2);
        this.port.onmessage = ({ data }) => {
          if (this.hybrid !== data.hybrid || this.channel !== data.channel) this.pending = undefined;
          this.hybrid = data.hybrid;
          this.floor = 10 ** (data.threshold / 20);
          if (this.channel !== data.channel) this.detector = new AttackDetector(sampleRate);
          this.channel = data.channel;
          this.detector.setStep(data.step);
        };
      }
      process([input]) {
        const samples = input[this.channel];
        if (samples) {
          for (let i = 0; i < samples.length; i++) {
            this.peak = Math.max(this.peak, Math.abs(samples[i]));
            const frame = this.detector.push(samples[i], currentFrame + i, this.floor);
            if (frame !== undefined) {
              if (this.hybrid) this.pending = frame;
              else this.port.postMessage({ attack: frame / sampleRate });
            }
            // Copy only confirmed candidates. postMessage clones the reusable window.
            if (this.pending !== undefined && currentFrame + i >= this.pending + this.halfWindow) {
              const raw = this.detector.raw;
              const start = this.pending - this.halfWindow;
              for (let j = 0; j < this.window.length; j++)
                this.window[j] = raw[(start + j) & (raw.length - 1)];
              this.port.postMessage({ attack: this.pending / sampleRate, samples: this.window });
              this.pending = undefined;
            }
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
