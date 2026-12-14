import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import init, { glsl_compile } from '../vendor/naga-js/glsl_wgsl_compiler.js';
import { chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections } from '../core/conversion/translator-ensemble.mjs';

let nagaReady;
async function loadNaga() {
  if (!nagaReady) nagaReady = init(fs.readFileSync(new URL('../vendor/naga-js/glsl_wgsl_compiler_bg.wasm', import.meta.url)));
  await nagaReady;
}

test('candidate selector prefers compiler-validated complete output and never splices candidates', () => {
  const valid = { backend: 'Naga.js', code: 'complete Naga module', validation: { status: 'syntax-valid' }, retainedFunctionCount: 1 };
  const unvalidated = { backend: 'other', code: 'other complete module', validation: { status: 'not-run' }, retainedFunctionCount: 10 };
  const failed = { backend: 'bad', code: 'invalid module', validation: { status: 'failed' }, retainedFunctionCount: 99 };
  assert.equal(chooseBestCandidate([unvalidated, failed, valid]), valid);
  assert.deepEqual(assemblePerFileSelections([
    { name: 'terrain.fsh', stage: 'fragment', selected: valid },
    { name: 'composite.fsh', stage: 'fragment', selected: unvalidated },
  ]).map(item => [item.source, item.backend]), [['terrain.fsh', 'Naga.js'], ['composite.fsh', 'other']]);
  assert.equal(assemblePerFileSelections([{ name: 'x', selected: null }]).length, 0);
});

test('function-retention heuristic only scores names and does not claim semantic equivalence', () => {
  const coverage = measureFunctionRetention('float shade(float x) { return x; } vec3 miss(vec3 c) { return c; }', 'fn shade_1(x: f32) -> f32 { return x; }');
  assert.deepEqual(coverage.retainedFunctions, ['shade']);
  assert.equal(coverage.sourceFunctionCount, 2);
  assert.equal(coverage.retainedFunctionCount, 1);
});

test('bundled Naga.js converts a GLSL fragment candidate to WGSL', async () => {
  await loadNaga();
  const result = glsl_compile('#version 450\nlayout(location=0) out vec4 color; void main(){ color=vec4(1.0,0.5,0.2,1.0); }', 'fragment', false);
  assert.match(result, /@fragment/);
  assert.match(result, /fn main/);
});

test('bundled Naga.js converts vertex stages that the original emitter does not handle', async () => {
  await loadNaga();
  const result = glsl_compile('#version 450\nvoid main(){ gl_Position=vec4(0.0,0.0,0.0,1.0); }', 'vertex', false);
  assert.match(result, /@vertex/);
  assert.match(result, /@builtin\(position\)/);
});
