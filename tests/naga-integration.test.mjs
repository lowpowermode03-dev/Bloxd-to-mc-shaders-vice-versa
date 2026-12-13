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
const { normalizeGlslForNaga, adaptNagaFragmentToSurface, generateWGSL, classifyMinecraftPass } = context.window.ShaderBridge;
await init();

test('maps common Minecraft material passes to Bloxd hooks and rejects framebuffer passes', () => {
  assert.equal(classifyMinecraftPass('shaders/gbuffers_terrain.fsh').target, 'terrain');
  assert.equal(classifyMinecraftPass('shaders/gbuffers_water.fsh').target, 'liquid');
  assert.equal(classifyMinecraftPass('shaders/gbuffers_entities.fsh').target, 'model');
  assert.equal(classifyMinecraftPass('shaders/composite.fsh').kind, 'screen-space');
  assert.equal(classifyMinecraftPass('unknown.fsh').target, null);
});

test('normalizes and converts a legacy GLSL fragment stage to WGSL', () => {
  const glsl = '#version 120\nvoid main(){ gl_FragColor = vec4(1.0, 0.5, 0.2, 1.0); }';
  const normalized = normalizeGlslForNaga(glsl, 'fragment');
  const wgsl = translate({ from: 'glsl', to: 'wgsl', source: normalized, parseOptions: { stage: 'fragment' } });
  assert.match(wgsl, /@fragment/);
  assert.match(wgsl, /shaderBridgeFragColor/);
});

test('adapts a simple Naga fragment entry point into a Bloxd surface hook body', () => {
  const glsl = '#version 120\nvarying vec2 texCoord; void main(){ gl_FragColor = vec4(texCoord, 0.0, 1.0); }';
  const normalized = normalizeGlslForNaga(glsl, 'fragment');
  const wgsl = translate({ from: 'glsl', to: 'wgsl', source: normalized, parseOptions: { stage: 'fragment' } });
  const adapted = adaptNagaFragmentToSurface(wgsl);
  assert.ok(adapted);
  assert.match(adapted.helpers, /fn pack_main_1/);
  assert.match(adapted.hook, /surface\.uv/);
  assert.match(adapted.hook, /out\.colour/);
  const terrain = adaptNagaFragmentToSurface(wgsl, 'pack_terrain');
  const model = adaptNagaFragmentToSurface(wgsl, 'pack_model');
  const pack = generateWGSL(glsl, { effects: [], out: [], features: {}, naga: { hooks: { terrain: { ...terrain, target: 'terrain', note: 'terrain test hook' }, model: { ...model, target: 'model', note: 'model test hook' } } } });
  assert.ok(pack.includes('fn pack_terrain_main_1()'));
  assert.ok(pack.includes('fn pack_model_main_1()'));
  assert.ok(pack.includes('fn bloxdTerrainSurface'));
  assert.ok(pack.includes('fn bloxdModelSurface'));
  assert.ok(pack.includes('texCoord_1 = surface.uv'));
});

test('normalizes legacy vertex attributes and translates to a WGSL vertex stage', () => {
  const glsl = '#version 120\nattribute vec3 position; void main(){ gl_Position = vec4(position, 1.0); }';
  const normalized = normalizeGlslForNaga(glsl, 'vertex');
  const wgsl = translate({ from: 'glsl', to: 'wgsl', source: normalized, parseOptions: { stage: 'vertex' } });
  assert.match(wgsl, /@vertex/);
  assert.match(wgsl, /@location\(0\) position/);
});
