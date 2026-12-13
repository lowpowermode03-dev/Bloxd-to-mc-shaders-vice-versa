import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from 'glsl-to-wgsl';
import { validateBloxdWGSL } from '../core/conversion/bloxd-to-minecraft.mjs';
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
const { normalizeGlslForTranslator, classifyMinecraftPass, convertWithTranslator } = context.window.ShaderBridge;
context.window.ShaderBridgeTranslator = { compile };

test('classifies Iris material passes without claiming framebuffer passes map to hooks', () => {
  assert.equal(classifyMinecraftPass('shaders/gbuffers_terrain.fsh').target, 'terrain');
  assert.equal(classifyMinecraftPass('shaders/gbuffers_water.fsh').target, 'liquid');
  assert.equal(classifyMinecraftPass('shaders/gbuffers_entities.fsh').target, 'model');
  assert.equal(classifyMinecraftPass('shaders/composite.fsh').kind, 'screen-space');
  assert.equal(classifyMinecraftPass('unknown.fsh').target, null);
});

test('converts a normalized legacy GLSL fragment to WGSL using the JS emitter', () => {
  const glsl = '#version 120\nvoid main(){ gl_FragColor = vec4(1.0, 0.5, 0.2, 1.0); }';
  const normalized = normalizeGlslForTranslator(glsl, 'fragment');
  const wgsl = compile(normalized, { dialect: 'patchies' }).wgsl;
  assert.match(wgsl, /@fragment/);
  assert.match(wgsl, /shaderBridgeFragColor/);
});

test('translates Shadertoy mainImage fragment passes', () => {
  const result = compile('void mainImage(out vec4 colour, in vec2 fragCoord) { colour = vec4(fragCoord.xy, 0.0, 1.0); }');
  assert.match(result.wgsl, /@fragment/);
  assert.ok(result.wgsl.length > 300);
});

test('converts standard fragment input through the application pipeline', async () => {
  const result = await convertWithTranslator('#version 120\nvoid main(){ gl_FragColor = vec4(1.0); }');
  assert.equal(result.total, 1);
  assert.match(result.results[0].code, /@fragment/);
  assert.equal(result.results[0].hook, null);
});

test('generated Bloxd hook pack passes structural and documented signature checks', () => {
  const generated = context.window.ShaderBridge.generateWGSL('', { effects: [], out: [], features: {} });
  const validation = validateBloxdWGSL(generated);
  assert.equal(validation.structuralValid, true, validation.issues.map(item => item.message).join('; '));
  assert.equal(validation.apiCompatible, true, validation.issues.map(item => item.message).join('; '));
});

test('records vertex stages as unsupported instead of pretending they were converted', async () => {
  const result = await convertWithTranslator('#version 120\nattribute vec3 position; void main(){ gl_Position = vec4(position, 1.0); }');
  assert.equal(result.results[0].stage, 'vertex');
  assert.equal(result.results[0].code, undefined);
  assert.match(result.results[0].error, /fragment passes only/);
});

test('does not ship or import Naga', () => {
  const pkg = JSON.parse(fs.readFileSync(require.resolve('../package.json'), 'utf8'));
  assert.equal(pkg.dependencies['naga-wasm'], undefined);
  assert.equal(fs.existsSync(new URL('../naga-bridge.js', import.meta.url)), false);
});
