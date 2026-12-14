import init, { glsl_compile } from './vendor/naga-js/glsl_wgsl_compiler.js';

let initialized;
function loadNaga() {
  if (!initialized) {
    const wasm = new URL('./vendor/naga-js/glsl_wgsl_compiler_bg.wasm', import.meta.url);
    initialized = init(wasm);
  }
  return initialized;
}

self.addEventListener('message', async ({ data }) => {
  const { id, source, stage } = data || {};
  try {
    await loadNaga();
    const code = glsl_compile(source, stage, false);
    self.postMessage({ id, ok: true, code });
  } catch (error) {
    self.postMessage({ id, ok: false, error: error?.message || String(error) });
  }
});
