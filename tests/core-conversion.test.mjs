import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzeGlslProgram } from '../core/parser/glsl-ir.mjs';
import { analyzeBloxdPack, buildMinecraftProject, validateBloxdWGSL } from '../core/conversion/bloxd-to-minecraft.mjs';
import JSZip from 'jszip';

const terrainFixture = fs.readFileSync(new URL('./fixtures/iris-terrain.fsh', import.meta.url), 'utf8');
const sampleBloxd = `
struct BloxdSurfaceIn { colour: vec3f, };
struct BloxdSurface { colour: vec3f, };
fn bloxdTerrainSurface(surface: BloxdSurfaceIn) -> BloxdSurface {
    var out = bloxdDefaultSurface(surface);
    out.colour *= vec3f(0.8, 0.9, 1.0);
    out.colour = clamp(out.colour, vec3f(0.0), vec3f(1.0));
    return out;
}
`;

test('GLSL IR collects stage, uniforms, textures, entry point, operation and source locations', () => {
  const ir = analyzeGlslProgram(terrainFixture, 'shaders/gbuffers_terrain.fsh');
  assert.equal(ir.stage, 'fragment');
  assert.equal(ir.pass, 'terrain');
  assert.deepEqual(ir.uniforms.map(item => item.name), ['texture']);
  assert.deepEqual(ir.textures.map(item => item.name), ['texture']);
  assert.ok(ir.entryPoints.some(item => item.name === 'main'));
  assert.ok(ir.operations.some(item => item.kind === 'assignment'));
  assert.ok(ir.uniforms[0].line > 0);
});

test('GLSL parser returns exact-file diagnostics for invalid shader input', () => {
  const ir = analyzeGlslProgram('#version 120\nvoid main( {', 'shaders/broken.fsh');
  assert.equal(ir.confidence, 'none');
  assert.equal(ir.diagnostics[0].file, 'shaders/broken.fsh');
  assert.equal(ir.diagnostics[0].severity, 'error');
  assert.ok(ir.diagnostics[0].line >= 1);
});

test('static Bloxd validation checks hook signatures and strict vertex guards', () => {
  const valid = validateBloxdWGSL('struct BloxdVertexIn {}\nstruct BloxdVertex {}\n#ifndef BLOXD_STRICT\nfn bloxdTerrainVertex(v: BloxdVertexIn) -> BloxdVertex { return BloxdVertex(); }\n#endif');
  assert.equal(valid.structuralValid, true);
  assert.equal(valid.apiCompatible, true);
  const invalid = validateBloxdWGSL('fn bloxdTerrainVertex(v: i32)->i32{return v;}');
  assert.equal(invalid.structuralValid, true);
  assert.equal(invalid.apiCompatible, false);
  assert.ok(invalid.issues.some(item => item.code === 'HOOK_SIGNATURE'));
});

test('WGSL reflection identifies Bloxd hooks and maps supported literal surface color edits', () => {
  const report = analyzeBloxdPack('{"apiVersion":5,"name":"fixture"}', sampleBloxd);
  assert.equal(report.parsed, true);
  assert.ok(report.hooks.some(item => item.name === 'bloxdTerrainSurface'));
  assert.equal(report.convertible.length, 1);
  assert.match(report.convertible[0].code, /gl_FragColor/);
  assert.equal(report.convertible[0].status, 'approximation');
});

test('WGSL operations outside the reverse subset are preserved and reported, not dropped', () => {
  const report = analyzeBloxdPack('{"apiVersion":5,"name":"fixture"}', sampleBloxd.replace('out.colour *= vec3f(0.8, 0.9, 1.0);', 'out.colour = bloxdSky(reflect(vec3f(0.0, 1.0, 0.0), surface.normal));'));
  assert.equal(report.convertible.length, 0);
  assert.equal(report.unsupported.length, 1);
  assert.match(report.unsupported[0].reason, /outside the safe reverse subset/);
});

test('reverse export includes source backup and report; ZIP round-trips', async () => {
  const { files } = buildMinecraftProject('{"apiVersion":5,"name":"fixture"}', sampleBloxd);
  const zip = new JSZip();
  for (const [path, contents] of Object.entries(files)) zip.file(path, contents);
  const bytes = await zip.generateAsync({ type: 'nodebuffer' });
  const reopened = await JSZip.loadAsync(bytes);
  assert.ok(reopened.file('shaders/gbuffers_terrain.fsh'));
  assert.ok(reopened.file('original/pack.wgsl'));
  assert.ok(reopened.file('shaderbridge-conversion-report.json'));
});
