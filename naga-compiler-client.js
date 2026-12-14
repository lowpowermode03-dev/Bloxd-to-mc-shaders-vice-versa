let worker = null;
let nextId = 1;
const pending = new Map();

function rejectPending(reason) {
  for (const { reject, timer } of pending.values()) {
    clearTimeout(timer);
    reject(reason);
  }
  pending.clear();
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./naga-compiler.worker.js', import.meta.url), { type: 'module', name: 'ShaderBridge Naga translator' });
  worker.addEventListener('message', ({ data }) => {
    const request = pending.get(data?.id);
    if (!request) return;
    pending.delete(data.id);
    clearTimeout(request.timer);
    if (data.ok) request.resolve(data.code);
    else request.reject(new Error(data.error || 'Naga.js failed to compile this stage.'));
  });
  worker.addEventListener('error', event => {
    event.preventDefault();
    const failed = worker;
    worker = null;
    failed?.terminate();
    rejectPending(new Error(event.message || 'Naga.js worker stopped unexpectedly.'));
  });
  return worker;
}

export function compileWithNaga(source, stage, { timeoutMs = 20_000 } = {}) {
  if (!['vertex', 'fragment', 'compute'].includes(stage)) return Promise.reject(new Error(`Naga.js does not support stage ${stage}.`));
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      const failed = worker;
      worker = null;
      failed?.terminate();
      rejectPending(new Error(`Naga.js exceeded its ${Math.round(timeoutMs / 1000)} second conversion limit.`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try { getWorker().postMessage({ id, source, stage }); }
    catch (error) { pending.delete(id); clearTimeout(timer); reject(error); }
  });
}
