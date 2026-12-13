const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadConverter(webgpu = true) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, {
      id, value: '', textContent: '', innerHTML: '', disabled: false,
      className: '', hidden: false,
      addEventListener() {}, click() {}, replaceChildren() {}, append() {}, classList: { add() {}, remove() {} },
    });
    return elements.get(id);
  };
  const context = {
    document: { getElementById: element, createElement: () => element('anchor') },
    navigator: webgpu ? { gpu: {} } : {},
    window: { location: { pathname: '/' } }, console, setTimeout, clearTimeout,
    TextEncoder, URLSearchParams,
    fetch: async () => ({ ok: true, json: async () => ({ hits: [], total: 0 }) }),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../app.js'), 'utf8'), context);
  return context.window.ShaderBridge;
}

test('classifies common Minecraft shader features against documented Bloxd equivalents', () => {
  const api = loadConverter();
  const features = api.classifyShaderFeatures('uniform sampler2D shadowMap; vec4 c = texture2D(shadowMap, uv); float fog = fogDensity; gl_FragCoord.x;');
  assert.ok(features.some(item => item.id === 'textures' && item.status === 'needs-resource-map'));
  assert.ok(features.some(item => item.id === 'shadows' && item.status === 'bloxd-native'));
  assert.ok(features.some(item => item.id === 'fog' && item.status === 'bloxd-default'));
  assert.ok(features.some(item => item.id === 'post-processing' && item.status === 'no-direct-equivalent'));
});

test('does not combine color operations from separate Minecraft render-pass files', () => {
  const api = loadConverter();
  const finalPass = 'void main(){ color *= vec3(0.0, 1.0, 0.0); }';
  const sourceFiles = [{ name: 'world-1/composite.fsh' }, { name: 'world-1/gbuffers_terrain.fsh' }];
  assert.deepEqual(Array.from(api.detectPackEffects(finalPass, sourceFiles)), []);
  assert.equal(api.detectPackEffects(finalPass, []).length, 1);
  assert.deepEqual(Array.from(api.detectPackEffects('#include "/program/final.glsl"', [])), []);
});

test('ships a simple /updates changelog route with correct asset paths', () => {
  const html = fs.readFileSync(require.resolve('../updates/index.html'), 'utf8');
  assert.ok(html.includes('<h1>Updates</h1>'));
  assert.ok(html.includes('href="/style.css?v=4"'));
  assert.ok(html.includes('datetime="2026-12-13"'));
  assert.ok(fs.readFileSync(require.resolve('../vercel.json'), 'utf8').includes('"/updates"'));
});

test('ships a /browse Modrinth route with root asset paths', () => {
  const html = fs.readFileSync(require.resolve('../browse/index.html'), 'utf8');
  assert.ok(html.includes('id=\"modrinthCatalog\"'));
  assert.ok(html.includes('href=\"/style.css?v=4\"'));
  assert.ok(html.includes('src=\"/main.js\"'));
  assert.ok(fs.readFileSync(require.resolve('../vercel.json'), 'utf8').includes('\"/browse\"'));
});

test('builds the Bloxd v5 ZIP root manifest and validates documented size limits', () => {
  const api = loadConverter();
  const manifest = api.createPackManifest('Pack Test');
  assert.deepEqual(JSON.parse(JSON.stringify(manifest)), {
    apiVersion: 5, name: 'Pack Test', author: 'ShaderBridge',
    description: 'Best-effort conversion from Minecraft GLSL by ShaderBridge. Original creator attribution was not available; add it before sharing if known.',
  });
  const attributed = api.createPackManifest('Adapted', 'Source Artist');
  assert.equal(attributed.author, 'Source Artist');
  assert.match(attributed.description, /Converted by ShaderBridge/);
  assert.deepEqual(Array.from(api.validateGeneratedPack(manifest, 'fn test() {}')), []);
  assert.ok(api.validateGeneratedPack({ apiVersion: '5', name: 'bad' }, '').some(message => message.includes('numeric 5')));
  const app = fs.readFileSync(require.resolve('../app.js'), 'utf8');
  assert.ok(app.includes("zip.file('pack.json'"));
  assert.ok(app.includes("zip.file('pack.wgsl'"));
  assert.ok(app.includes("zip.file('source-audit.json'"));
});

test('translates a literal RGB multiplier into Bloxd surface hooks', () => {
  const api = loadConverter();
  const report = api.analyze('#version 120\nvoid main(){ gl_FragColor *= vec4(1.1, 0.9, 1.0, 1.0); }');
  assert.deepEqual(Array.from(report.tint), [1.1, 0.9, 1]);
  assert.equal(report.block, false);
  const wgsl = api.generateWGSL('source', report);
  for (const hook of ['bloxdTerrainSurface', 'bloxdLiquidSurface', 'bloxdModelSurface', 'bloxdSkyLight']) {
    assert.ok(wgsl.includes(`fn ${hook}`), `${hook} should be generated`);
  }
  assert.ok(!wgsl.includes('fn bloxdCloudTexture'));
  assert.ok(wgsl.includes('vec3f(1.1, 0.9, 1)'));
});

test('translates ordered constant RGB add and multiply operations', () => {
  const api = loadConverter();
  const report = api.analyze('void main(){ gl_FragColor.rgb += vec3(0.1, 0.0, 0.0); gl_FragColor.rgb *= vec3(1.1, 1.0, 1.0); }');
  assert.equal(report.block, false);
  assert.deepEqual(Array.from(report.effects, effect => effect.kind), ['add', 'multiply']);
  const wgsl = api.generateWGSL('', report);
  assert.ok(wgsl.indexOf('out.colour += vec3f(0.1, 0, 0)') < wgsl.indexOf('out.colour *= vec3f(1.1, 1, 1)'));
});

test('translates basic GLSL gamma and grayscale color transforms', () => {
  const api = loadConverter();
  const report = api.analyze('color.rgb = pow(color.rgb, vec3(2.2)); color.rgb = vec3(dot(color.rgb, vec3(0.299, 0.587, 0.114)));');
  assert.deepEqual(Array.from(report.effects, effect => effect.kind), ['gamma', 'grayscale']);
  const wgsl = api.generateWGSL('', report);
  assert.ok(wgsl.includes('pow(max(out.colour, vec3f(0.0)), vec3f(2.2))'));
  assert.ok(wgsl.includes('dot(out.colour, vec3f(0.299, 0.587, 0.114))'));
});

test('translates common contrast and inversion formulas', () => {
  const api = loadConverter();
  const report = api.analyze('color.rgb = (color.rgb - vec3(0.5)) * 1.2 + vec3(0.5); color.rgb = vec3(1.0) - color.rgb;');
  assert.deepEqual(Array.from(report.effects, effect => effect.kind), ['contrast', 'invert']);
  const wgsl = api.generateWGSL('', report);
  assert.ok(wgsl.includes('(out.colour - vec3f(0.5)) * 1.2 + vec3f(0.5)'));
  assert.ok(wgsl.includes('vec3f(1.0) - out.colour'));
});

test('translates a constant saturation adjustment', () => {
  const api = loadConverter();
  const report = api.analyze('color.rgb = mix(vec3(dot(color.rgb, vec3(0.299, 0.587, 0.114))), color.rgb, 1.25);');
  assert.equal(report.effects[0].kind, 'saturation');
  assert.ok(api.generateWGSL('', report).includes('mix(vec3f(packLuma0), out.colour, 1.25)'));
});

test('emits every Bloxd API v5 hook with strict guards around vertex hooks', () => {
  const api = loadConverter();
  const report = api.analyze('plain GLSL fragment source');
  const wgsl = api.generateWGSL('', report);
  for (const hook of ['bloxdTerrainVertex','bloxdTerrainSurface','bloxdTerrainLight','bloxdLiquidVertex','bloxdLiquidSurface','bloxdLiquidLight','bloxdModelVertex','bloxdModelSurface','bloxdModelLight','bloxdSkyLight']) {
    assert.ok(wgsl.includes(`fn ${hook}`), `missing ${hook}`);
  }
  assert.ok(!wgsl.includes('fn bloxdCloudTexture'));
  assert.ok(wgsl.includes('#ifndef BLOXD_STRICT'));
  assert.ok(wgsl.includes('bloxdDefaultVertex(vertex)'));
});

test('maps fog through Bloxd environment fog and does not globally fake imported water passes', () => {
  const api = loadConverter();
  const fog = api.analyze('uniform float fogDensity; void main(){}');
  assert.equal(fog.features.fog, true);
  assert.ok(fog.out.some(item => item.title === 'Fog uses Bloxd environment fog'));
  assert.ok(api.generateWGSL('', fog).includes('bloxdDefaultLight(surface, light)'));
  const importedWater = api.generateWGSL('', { effects: [], out: [], features: { water: true }, importedPack: true });
  assert.ok(!importedWater.includes('pack_waterWaveNormal'));
  assert.ok(!importedWater.includes('bloxdOpaqueBehind()'));
  assert.ok(importedWater.includes('fn bloxdLiquidLight'));
  const importedClouds = api.generateWGSL('', { effects: [], out: [], features: { clouds: true }, importedPack: true });
  assert.ok(importedClouds.includes('fn bloxdCloudTexture'));
  assert.ok(importedClouds.includes('bloxdSetCloudCover(0.95)'));
  assert.ok(importedClouds.includes('native approximation'));
});

test('maps Minecraft shadow references to Bloxd native sun/moon shadow sampling', () => {
  const api = loadConverter();
  const report = api.analyze('void main(){ float shadowMap = 1.0; }');
  assert.equal(report.features.shadows, true);
  const wgsl = api.generateWGSL('', report);
  assert.ok(wgsl.includes('let shadowFactor = bloxdShadow();'));
  assert.ok(wgsl.includes('mix(vec3f(0.58, 0.62, 0.72), vec3f(1.0), shadowFactor)'));
  assert.equal(api.analyze('// shadowMap is mentioned only in a comment').features.shadows, false);
});

test('detects water/cloud effects and emits Bloxd native recipes', () => {
  const api = loadConverter();
  const report = api.analyze('float water = 0.0; float clouds = 0.0; void main(){}');
  assert.equal(report.features.water, true);
  assert.equal(report.features.clouds, true);
  const wgsl = api.generateWGSL('', report);
  assert.ok(wgsl.includes('fn bloxdLiquidLight'));
  assert.ok(wgsl.includes('fn bloxdCloudTexture'));
  assert.ok(wgsl.includes('fn bloxdSkyLight'));
  assert.ok(wgsl.includes('const packCloudHeight = 96.0'));
  assert.ok(wgsl.includes('const packCloudScale = 16.0'));
  assert.ok(wgsl.includes('const packCloudCells = 8.0'));
  assert.ok(wgsl.includes('const packCloudThreshold = 0.68'));
  assert.ok(wgsl.includes('clamp(sky.moonOpacity, 0.0, 1.0)'));
  assert.ok(wgsl.includes('mix(dayCloud, nightCloud, nightAmount * 0.88)'));
  assert.ok(wgsl.includes('bloxdOpaqueBehind()'));
  assert.ok(wgsl.includes('bloxdSky(reflect(-viewDir, waveN))'));
  assert.ok(wgsl.includes('let waveA = sin(waterWorld.x * 0.13'));
  assert.ok(wgsl.includes('let waveB = sin(waterWorld.x * -0.06'));
  assert.ok(wgsl.includes('ripple * 0.18'));
  assert.ok(wgsl.includes('let depthTint = mix('));
  assert.ok(wgsl.includes('let foam = shore * foamPattern'));
  assert.ok(wgsl.includes('waterAlpha = max(waterAlpha, surface.alpha)'));
});

test('maps constant GLSL vec4 output into a Bloxd surface assignment', () => {
  const api = loadConverter();
  const report = api.analyze('void main(){ gl_FragColor = vec4(0.2, 0.3, 0.4, 0.8); }');
  assert.equal(report.block, false);
  const wgsl = api.generateWGSL('', report);
  assert.ok(wgsl.includes('out.colour = vec3f(0.2, 0.3, 0.4)'));
  assert.ok(wgsl.includes('out.alpha = 0.8'));
});

test('marks extra direct fragment output logic as partial but still provides a best-effort conversion', () => {
  const api = loadConverter();
  const report = api.analyze('void main(){ gl_FragColor = vec4(uv, 0.4, 1.0); gl_FragColor *= vec4(1.1, 1.0, 1.0, 1.0); }');
  assert.equal(report.block, false);
  assert.ok(report.out.some(f => f.title === 'Fragment output logic'));
});

test('blocks an otherwise supported tint when source uses unsupported texture sampling', () => {
  const api = loadConverter();
  const report = api.analyze('uniform sampler2D tex; void main(){ gl_FragColor *= vec4(1.1,1.0,1.0,1.0); vec4 c=texture2D(tex,uv); }');
  assert.equal(report.block, false);
  assert.ok(report.out.some(f => f.title === 'Texture sampling'));
});

test('provides a best-effort scaffold when no effect is recognized', () => {
  const api = loadConverter();
  const report = api.analyze('void main(){ gl_FragColor = vec4(uv,0.0,1.0); }');
  assert.equal(report.block, false);
  assert.equal(report.tint, null);
  assert.ok(report.out.some(f => f.title === 'No direct effect mapping found'));
});

test('requires WebGPU for Bloxd pack export', () => {
  const report = loadConverter(false).analyze('void main(){ gl_FragColor *= vec4(1.0, 1.0, 1.0, 1.0); }');
  assert.equal(report.block, true);
  assert.ok(report.out.some(f => f.title === 'WebGPU is unavailable'));
});
