importScripts('inference.js');
async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error(path);
  return response.json();
}
Promise.all([load('gate.json'), load('onset.json')])
  .then(([gate, onset]) => {
    self.onmessage = ({ data }) => {
      const { samples, rate } = data;
      self.postMessage(estimate(samples, rate, gate, onset));
    };
    self.postMessage({ ready: true });
  })
  .catch(() => self.postMessage({ failed: true }));
