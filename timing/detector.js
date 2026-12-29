// Short-window energy and pick noise, timestamped in audio frames.
// Track the decaying string envelope separately from the fixed input floor.
class AttackDetector {
  constructor(rate) {
    this.size = Math.round(rate * 0.002);
    this.lockout = Math.round(rate * 0.055);
    this.last = -Infinity;
    this.previous = this.count = this.power = this.high = this.envelope = 0;
  }
  push(sample, frame, floor, processed = false) {
    const diff = sample - this.previous;
    this.previous = sample;
    this.power += sample * sample;
    this.high += diff * diff;
    if (++this.count < this.size) return;
    const rms = Math.sqrt(this.power / this.size);
    const energy = rms + (processed ? 8 : 3) * Math.sqrt(this.high / this.size);
    this.power = this.high = this.count = 0;
    const attack =
      rms > floor &&
      energy > (processed ? 1.48 : 1.85) * this.envelope &&
      frame - this.last > this.lockout;
    this.envelope = Math.max(energy, this.envelope * 0.94);
    if (attack) {
      this.last = frame;
      return frame + 1 - this.size;
    }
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
          this.channel = data.channel;
          this.processed = data.processed;
        };
      }
      process([input]) {
        const samples = input[this.channel];
        if (samples) {
          for (let i = 0; i < samples.length; i++) {
            this.peak = Math.max(this.peak, Math.abs(samples[i]));
            const frame = this.detector.push(
              samples[i],
              currentFrame + i,
              this.floor,
              this.processed,
            );
            if (frame !== undefined) this.port.postMessage({ attack: frame / sampleRate });
          }
        }
        if (currentFrame >= this.report) {
          this.port.postMessage({
            peak: this.peak,
            channels: input.length,
            time: currentFrame / sampleRate,
          });
          this.report = currentFrame + sampleRate / 20;
          this.peak = 0;
        }
        // Output is intentionally silent. Never monitor the guitar through the browser.
        return true;
      }
    },
  );
}
