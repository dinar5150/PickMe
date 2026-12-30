// One worker per practice round. Results follow audio order, including on failure.
function startHybrid(round, rate) {
  const queue = [];
  let worker,
    timer,
    ready = false,
    processed = 0,
    changed = 0,
    uncertain = 0;
  const status = $('hybridStatus');
  function close() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function fallback() {
    close();
    if (session !== round) return;
    status.textContent = 'Модель недоступна. До конца подхода работает Classic DSP.';
    for (const at of queue.splice(0)) if (session === round) onAttack(at);
  }
  function accept({ attack, samples }) {
    if (!worker || !ready || !samples) return onAttack(attack);
    queue.push(attack);
    if (queue.length === 1) timer = setTimeout(fallback, 200);
    worker.postMessage({ samples, rate }, [samples.buffer]);
  }
  const api = { accept, close, waiting: () => queue.length > 0 };
  if (rate !== 48000 && rate !== 44100) {
    status.textContent = 'Hybrid ML поддерживает 44,1 и 48 кГц. Работает Classic DSP.';
    return api;
  }
  status.textContent = 'Загрузка моделей… Пока работает Classic DSP.';
  try {
    worker = new Worker('timing/ml/worker.js');
    timer = setTimeout(fallback, 5000);
    worker.onerror = worker.onmessageerror = fallback;
    worker.onmessage = ({ data }) => {
      if (session !== round || !worker) return;
      clearTimeout(timer);
      if (data.ready) {
        ready = true;
        status.textContent = 'Hybrid ML готов';
        return;
      }
      if (!Number.isFinite(data.offset) || Math.abs(data.offset) > 0.01) return fallback();
      const at = queue.shift();
      if (queue.length) timer = setTimeout(fallback, 200);
      processed++;
      if (data.method === 'uncertain') uncertain++;
      if (data.offset) changed++;
      status.textContent =
        'Обработано ' + processed + ' · Уточнено ' + changed + ' · Сомнительных ' + uncertain;
      onAttack(at + data.offset);
    };
  } catch {
    fallback();
  }
  return api;
}
