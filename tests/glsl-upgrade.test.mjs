import test from 'node:test';
import assert from 'node:assert/strict';
import { upgradeToLatestGlsl, buildInterfaceLocationMaps, LATEST_GLSL_VERSION } from '../core/conversion/glsl-upgrade.mjs';

test('upgrades GLSL ES 1.00 fragment syntax to desktop GLSL 4.60', () => {
  const result = upgradeToLatestGlsl(`#version 100
precision mediump float;
varying mediump vec2 uv;
uniform sampler2D tex;
void main() { gl_FragColor = texture2D(tex, uv); }`, { stage: 'fragment', file: 'shaders/gbuffers_terrain.fsh' });
  assert.equal(result.inputVersion, 100);
  assert.equal(result.targetVersion, LATEST_GLSL_VERSION);
  assert.match(result.code, /^#version 460 core/m);
  assert.match(result.code, /layout\(location=0\) in vec2 uv;/);
  assert.match(result.code, /layout\(location=0\) out vec4 shaderBridgeFragColor;/);
  assert.match(result.code, /texture\(tex, uv\)/);
  assert.doesNotMatch(result.code, /precision mediump|\bvarying\b|\bgl_FragColor\b|\btexture2D\b/);
  assert.equal(result.convertible, true);
  assert.ok(result.diagnostics.some(item => item.code === 'GLSL_VERSION_UPGRADED'));
});

test('uses stable shared locations when upgrading matching varying interfaces across files', () => {
  const sources = [
    { name: 'vertex.vsh', text: 'varying vec2 uv; varying vec3 normal;' },
    { name: 'fragment.fsh', text: 'varying vec3 normal; varying vec2 uv;' },
  ];
  const maps = buildInterfaceLocationMaps(sources);
  const vertex = upgradeToLatestGlsl('#version 100\nvarying vec2 uv; varying vec3 normal; void main(){gl_Position=vec4(0.0);}', { stage: 'vertex', ...maps });
  const fragment = upgradeToLatestGlsl('#version 100\nvarying vec3 normal; varying vec2 uv; void main(){gl_FragColor=vec4(normal,1.0);}', { stage: 'fragment', ...maps });
  assert.match(vertex.code, new RegExp(`layout\\(location=${maps.varyingLocations.get('uv')}\\) out vec2 uv`));
  assert.match(fragment.code, new RegExp(`layout\\(location=${maps.varyingLocations.get('uv')}\\) in vec2 uv`));
  assert.match(vertex.code, new RegExp(`layout\\(location=${maps.varyingLocations.get('normal')}\\) out vec3 normal`));
  assert.match(fragment.code, new RegExp(`layout\\(location=${maps.varyingLocations.get('normal')}\\) in vec3 normal`));
});

test('rewrites gl_FragData locations and keeps legacy-looking comments and strings untouched', () => {
  const result = upgradeToLatestGlsl(`#version 100
// texture2D and gl_FragColor in a comment
void main() { gl_FragData[1] = vec4(1.0); /* gl_FragColor */ }`, { stage: 'fragment' });
  assert.match(result.code, /layout\(location=1\) out vec4 shaderBridgeFragData1;/);
  assert.match(result.code, /shaderBridgeFragData1 = vec4/);
  assert.match(result.code, /texture2D and gl_FragColor in a comment/);
  assert.match(result.code, /\/\* gl_FragColor \*\//);
});

test('refuses to downgrade sources newer than the GLSL 4.60 target', () => {
  const result = upgradeToLatestGlsl('#version 500 core\nvoid main(){}', { stage: 'fragment' });
  assert.equal(result.convertible, false);
  assert.equal(result.code, '#version 500 core\nvoid main(){}');
  assert.ok(result.diagnostics.some(item => item.code === 'GLSL_VERSION_NEWER_THAN_TARGET'));
});

test('converts GLSL 4.60 inputs without claiming a version upgrade', () => {
  const result = upgradeToLatestGlsl('#version 460 core\nvoid main(){}', { stage: 'vertex' });
  assert.match(result.code, /^#version 460 core/m);
  assert.equal(result.inputVersion, 460);
  assert.equal(result.diagnostics.some(item => item.code === 'GLSL_VERSION_UPGRADED'), false);
});
