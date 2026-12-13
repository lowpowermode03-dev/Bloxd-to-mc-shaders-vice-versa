import test from 'node:test';
import assert from 'node:assert/strict';
import { init, translate } from 'naga-wasm';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const elements = new Map();
const element = (id) => {
  if (!elements.has(id)) elements.set(id, {
    id, value: '', textContent: '', innerHTML: '', disabled: false,
    className: '', hidden: false, addEventListener() {}, click() {},
    replaceChildren() {}, append() {}, classList: { add() {}, remove() {} },
  });
  return elements.get(id);
};
const context = {
  document: { getElementById: element, createElement: () => element('anchor') },
  navigator: { gpu: {} }, window: { location: { pathname: '/' } },
  console, setTimeout, clearTimeout, TextEncoder, URLSearchParams,
  fetch: async () => ({ ok: true, json: async () => ({ hits: [], total: 0 }) }),
};
vm.runInNewContext(fs.readFileSync(require.resolve('../app.js'), 'utf8'), context);
const { normalizeGlslForNaga } = context.window.ShaderBridge;
await init();

test('normalizes and converts a legacy GLSL fragment stage to WGSL', () => {
  const glsl = '#version 120\nvoid main(){ gl_FragColor = vec4(1.0, 0.5, 0.2, 1.0); }';
  const normalized = normalizeGlslForNaga(glsl, 'fragment');
  const wgsl = translate({ from: 'glsl', to: 'wgsl', source: normalized, parseOptions: { stage: 'fragment' } });
  assert.match(wgsl, /@fragment/);
  assert.match(wgsl, /shaderBridgeFragColor/);
});

test('normalizes legacy vertex attributes and translates to a WGSL vertex stage', () => {
  const glsl = '#version 120\nattribute vec3 position; void main(){ gl_Position = vec4(position, 1.0); }';
  const normalized = normalizeGlslForNaga(glsl, 'vertex');
  const wgsl = translate({ from: 'glsl', to: 'wgsl', source: normalized, parseOptions: { stage: 'vertex' } });
  assert.match(wgsl, /@vertex/);
  assert.match(wgsl, /@location\(0\) position/);
});
