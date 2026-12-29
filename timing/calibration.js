// Device reports are hints in seconds. A missing capture latency is common.
function latencyHint(context, settings) {
  const milliseconds = (seconds) =>
    Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  const parts = [settings.latency, context.baseLatency, context.outputLatency].map(milliseconds);
  const total = parts.includes(null) ? null : Math.round(parts.reduce((a, b) => a + b, 0));
  return { parts, ms: total > 0 && total <= 400 ? total : null };
}

function noiseThreshold(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.9)];
  if (!Number.isFinite(floor) || floor <= 0) return null;
  const db = Math.ceil(20 * Math.log10(floor) + 12);
  return db > -15 ? null : Math.max(-65, db);
}
if (typeof module !== 'undefined') module.exports = { latencyHint, noiseThreshold };
