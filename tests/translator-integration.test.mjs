import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from 'glsl-to-wgsl';
import { validateBloxdWGSL } from '../core/conversion/bloxd-to-minecraft.mjs';
import { createRequire } from 'node:module';
import { chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections } from '../core/conversion/translator-ensemble.mjs';
import initNaga, { glsl_compile } from '../vendor/naga-js/glsl_wgsl_compiler.js';
import { upgradeToLatestGlsl, buildInterfaceLocationMaps, LATEST_GLSL_VERSION } from '../core/conversion/glsl-upgrade.mjs';
import vm from 'node:vm';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const elements = new Map();
const element = id => {
  if (!elements.has(id)) elements.set(id, {
    id, value: '', textContent: '', innerHTML: '', disabled: false,
    className: '', hidden: false, addEventListener() {}, click() {},
    replaceChildren() {}, append() {}, classList: { add() {}, remove() {} },
  });
  return elements.get(id);
};
let nagaReady;
const compileNagaForTests = async (source, stage) => {
  if (!nagaReady) nagaReady = initNaga(fs.readFileSync(new URL('../vendor/naga-js/glsl_wgsl_compiler_bg.wasm', import.meta.url)));
  await nagaReady;
  return glsl_compile(source, stage, false);
};
const context = {
  document: { getElementById: element, createElement: () => element('anchor') },
  navigator: { gpu: {} }, window: { location: { pathname: '/' } },
  console, setTimeout, clearTimeout, TextEncoder, URLSearchParams,
  fetch: async () => ({ ok: true, json: async () => ({ hits: [], total: 0 }) }),
};
vm.runInNewContext(fs.readFileSync(require.resolve('../app.js'), 'utf8'), context);
const { normalizeGlslForTranslator, classifyMinecraftPass, convertWithTranslator, addTranslatorCandidatesToZip } = context.window.ShaderBridge;
context.window.ShaderBridgeTranslator = { compile, compileWithNaga: compileNagaForTests, chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections, upgradeToLatestGlsl, buildInterfaceLocationMaps, latestGlslVersion: LATEST_GLSL_VERSION };

test('classifies Iris material passes without claiming framebuffer passes map to hooks', () => {
  assert.equal(classifyMinecraftPass('shaders/gbuffers_terrain.fsh').target, 'terrain');
  assert.equal(classifyMinecraftPass('shaders/gbuffers_water.fsh').target, 'liquid');
  assert.equal(classifyMinecraftPass('shaders/gbuffers_entities.fsh').target, 'model');
  assert.equal(classifyMinecraftPass('shaders/composite.fsh').kind, 'screen-space');
  assert.equal(classifyMinecraftPass('unknown.fsh').target, null);
});

test('converts a normalized legacy GLSL fragment to WGSL with the JavaScript emitter', () => {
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

test('converts standard fragment input and retains both compiler candidates', async () => {
  const result = await convertWithTranslator('#version 120\nvoid main(){ gl_FragColor = vec4(1.0); }');
  assert.equal(result.total, 1);
  assert.match(result.results[0].code, /@fragment/);
  assert.equal(result.results[0].hook, null);
  assert.equal(result.results[0].candidates.filter(candidate => candidate.code).length, 2);
  assert.match(result.results[0].glslUpgrade.code, /^#version 460 core/m);
  assert.match(result.results[0].selected.upgradedGlsl, /^#version 460 core/m);
});

test('upgrades GLSL ES 1.00 to GLSL 4.60 before invoking both WGSL candidates', async () => {
  const result = await convertWithTranslator('#version 100 es\nprecision mediump float;\nvoid main(){ gl_FragColor = vec4(1.0); }');
  const stage = result.results[0];
  assert.equal(stage.glslUpgrade.inputVersion, 100);
  assert.equal(stage.glslUpgrade.targetVersion, 460);
  assert.match(stage.glslUpgrade.code, /^#version 460 core/m);
  assert.equal(stage.candidates.filter(candidate => candidate.code).length, 2);
  assert.ok(stage.candidates.every(candidate => candidate.upgradedGlsl?.includes('#version 460 core')));
  assert.match(stage.code, /@fragment/);
});

test('generated Bloxd hook pack passes structural and documented signature checks', () => {
  const generated = context.window.ShaderBridge.generateWGSL('', { effects: [], out: [], features: {} });
  const validation = validateBloxdWGSL(generated);
  assert.equal(validation.structuralValid, true, validation.issues.map(item => item.message).join('; '));
  assert.equal(validation.apiCompatible, true, validation.issues.map(item => item.message).join('; '));
});

test('selects Naga.js for a legacy vertex stage instead of dropping it', async () => {
  const result = await convertWithTranslator('#version 120\nattribute vec3 position; void main(){ gl_Position = vec4(position, 1.0); }');
  assert.equal(result.results[0].stage, 'vertex');
  assert.match(result.results[0].code, /@vertex/);
  assert.equal(result.results[0].backend, 'Naga.js (Naga GLSL → WGSL)');
  assert.match(result.results[0].candidates.find(candidate => candidate.backend.startsWith('glsl-to-wgsl')).error, /fragment stages/);
});

test('exports selected modules per original file and stores alternatives separately', () => {
  const files = new Map();
  addTranslatorCandidatesToZip({ file: (path, value) => files.set(path, value) }, { results: [
    { name: '../terrain.fsh', stage: 'fragment', selected: { backend: 'Naga.js', code: 'WGSL A' }, backend: 'Naga.js', candidates: [
      { backend: 'Naga.js', code: 'WGSL A', validation: { status: 'syntax-valid' } },
      { backend: 'JS emitter', code: 'WGSL B', validation: { status: 'not-run' } },
    ] },
    { name: 'composite.fsh', stage: 'fragment', selected: { backend: 'JS emitter', code: 'WGSL C' }, backend: 'JS emitter', candidates: [] },
  ] });
  assert.ok(files.has('translated-wgsl/selected/terrain.wgsl'));
  assert.ok(files.has('translated-wgsl/selected/composite.wgsl'));
  assert.equal([...files.keys()].filter(path => path.includes('/candidates/')).length, 2);
  assert.match(files.get('translator-candidates.json'), /One validated complete module per original source file/);
});
