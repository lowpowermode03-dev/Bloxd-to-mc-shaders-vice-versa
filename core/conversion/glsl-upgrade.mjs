export const LATEST_GLSL_VERSION = 460;

const codeOnly = source => {
  let output = '', state = 'code';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i], next = source[i + 1];
    if (state === 'line') { output += ch === '\n' ? (state = 'code', '\n') : ' '; continue; }
    if (state === 'block') {
      if (ch === '*' && next === '/') { output += '  '; i++; state = 'code'; }
      else output += ch === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'string' || state === 'char') {
      output += ch === '\n' ? '\n' : ' ';
      if (ch === '\\') { if (i + 1 < source.length) { output += source[++i] === '\n' ? '\n' : ' '; } continue; }
      if ((state === 'string' && ch === '"') || (state === 'char' && ch === "'")) state = 'code';
      continue;
    }
    if (ch === '/' && next === '/') { output += '  '; i++; state = 'line'; continue; }
    if (ch === '/' && next === '*') { output += '  '; i++; state = 'block'; continue; }
    if (ch === '"') { output += ' '; state = 'string'; continue; }
    if (ch === "'") { output += ' '; state = 'char'; continue; }
    output += ch;
  }
  return output;
};

function mapIdentifiers(source, mapping) {
  let output = '', state = 'code';
  for (let i = 0; i < source.length;) {
    const ch = source[i], next = source[i + 1];
    if (state === 'line') { output += ch; i++; if (ch === '\n') state = 'code'; continue; }
    if (state === 'block') { output += ch; i++; if (ch === '*' && source[i] === '/') { output += source[i++]; state = 'code'; } continue; }
    if (state === 'string' || state === 'char') { output += ch; i++; if (ch === '\\' && i < source.length) output += source[i++]; else if ((state === 'string' && ch === '"') || (state === 'char' && ch === "'")) state = 'code'; continue; }
    if (ch === '/' && next === '/') { output += '//'; i += 2; state = 'line'; continue; }
    if (ch === '/' && next === '*') { output += '/*'; i += 2; state = 'block'; continue; }
    if (ch === '"') { output += ch; i++; state = 'string'; continue; }
    if (ch === "'") { output += ch; i++; state = 'char'; continue; }
    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < source.length && /[A-Za-z0-9_]/.test(source[end])) end++;
      const word = source.slice(i, end);
      output += Object.hasOwn(mapping, word) ? mapping[word] : word;
      i = end; continue;
    }
    output += ch; i++;
  }
  return output;
}

function declarations(source, qualifier) {
  const masked = codeOnly(source);
  const pattern = new RegExp(`(?:^|[;\\n])\\s*${qualifier}\\s+(?:(?:lowp|mediump|highp)\\s+)?[A-Za-z_]\\w*\\s+([A-Za-z_]\\w*)`, 'g');
  return [...masked.matchAll(pattern)].map(match => match[1]);
}

export function buildInterfaceLocationMaps(sources = []) {
  const attributes = new Set(), varyings = new Set();
  for (const item of sources) {
    for (const name of declarations(item.text || '', 'attribute')) attributes.add(name);
    for (const name of declarations(item.text || '', 'varying')) varyings.add(name);
  }
  const locations = names => new Map([...names].sort().map((name, location) => [name, location]));
  return { attributeLocations: locations(attributes), varyingLocations: locations(varyings) };
}

function locationFor(name, locations, used) {
  if (locations?.has(name)) return locations.get(name);
  let location = 0;
  while (used.has(location)) location++;
  return location;
}

export function upgradeToLatestGlsl(source, { stage = 'fragment', file = 'shader.glsl', attributeLocations, varyingLocations } = {}) {
  const diagnostics = [];
  let code = String(source || '').replace(/^\uFEFF/, '');
  const inputVersion = code.match(/^\s*#\s*version\s+(\d+)(?:\s+(es|core|compatibility))?/m);
  const detectedLegacy = /\b(?:attribute|varying|gl_FragColor|texture2D|textureCube)\b/.test(codeOnly(code));
  const version = inputVersion ? Number(inputVersion[1]) : (detectedLegacy ? 100 : 450);
  const profile = inputVersion?.[2]?.toLowerCase() || (version === 100 || version === 300 || version === 310 || version === 320 ? 'es' : 'core');
  const report = (severity, codeName, line, message) => diagnostics.push({ severity, code: codeName, file, line, column: 1, message });

  if (!Number.isInteger(version) || version <= 0) report('error', 'GLSL_VERSION_INVALID', inputVersion?.index ? code.slice(0, inputVersion.index).split('\n').length : 1, 'Could not determine a valid GLSL source version.');
  if (version > LATEST_GLSL_VERSION) {
    report('error', 'GLSL_VERSION_NEWER_THAN_TARGET', code.slice(0, inputVersion.index).split('\n').length, `GLSL ${version} is newer than this upgrader target (${LATEST_GLSL_VERSION}); refusing to downgrade it.`);
    return { code, inputVersion: version, targetVersion: LATEST_GLSL_VERSION, stage, diagnostics, convertible: false };
  }
  if (version < LATEST_GLSL_VERSION) report('warning', 'GLSL_VERSION_UPGRADED', 1, `Upgraded GLSL ${version}${profile === 'es' ? ' ES' : ''} source to desktop GLSL ${LATEST_GLSL_VERSION} core syntax where mechanical rewrites are known.`);
  if (!['vertex', 'fragment', 'compute'].includes(stage)) report('error', 'GLSL_STAGE_UNKNOWN', 1, `Unknown shader stage "${stage}"; select vertex, fragment, or compute.`);

  let legacyExtension = false;
  code = code.replace(/^\s*#\s*extension\s+([^\n]+)$/gm, (directive, body, offset) => {
    legacyExtension = true;
    const line = code.slice(0, offset).split('\n').length;
    report('warning', 'GLSL_EXTENSION_REVIEW', line, `Removed extension directive "${body.trim()}" from the GLSL 4.60 intermediate. Review the associated feature and target backend support.`);
    return '// ShaderBridge: review removed extension directive.';
  });
  code = code.replace(/^\s*precision\s+(?:lowp|mediump|highp)\s+(?:float|int)\s*;[^\n]*$/gm, '// ShaderBridge: removed GLSL ES precision declaration.');
  code = mapIdentifiers(code, { lowp: '', mediump: '', highp: '' });
  code = code.replace(/^\s*#\s*version\s+\d+(?:\s+(?:es|core|compatibility))?[^\n]*$/m, `#version ${LATEST_GLSL_VERSION} core`);
  if (!/^\s*#\s*version\s+/m.test(code)) code = `#version ${LATEST_GLSL_VERSION} core\n${code}`;

  const usedAttributes = new Set(), usedVaryings = new Set();
  const globalAttributes = attributeLocations || new Map(declarations(code, 'attribute').sort().map((name, index) => [name, index]));
  const globalVaryings = varyingLocations || new Map(declarations(code, 'varying').sort().map((name, index) => [name, index]));
  const rewriteQualifier = (qualifier, direction, locations, used) => {
    const pattern = new RegExp(`${qualifier}\\s+(?:(?:lowp|mediump|highp)\\s+)?([A-Za-z_]\\w*)\\s+([A-Za-z_]\\w*)(\\s*(?:\\[[^\\]]+\\])?)\\s*;`, 'g');
    const masked = codeOnly(code);
    const matches = [...masked.matchAll(pattern)].filter(match => {
      const before = masked.slice(0, match.index), prior = before.trimEnd().slice(-1);
      const linePrefix = before.slice(before.lastIndexOf('\n') + 1);
      return prior === ';' || !linePrefix.trim();
    });
    for (const match of matches.reverse()) {
      const [, type, name, array] = match;
      const offset = match.index;
      const location = locationFor(name, locations, used);
      used.add(location);
      const replacement = `layout(location=${location}) ${direction} ${type} ${name}${array};`;
      code = code.slice(0, offset) + replacement + code.slice(offset + match[0].length);
    }
    return code;
  };
  if (stage === 'vertex') {
    code = rewriteQualifier('attribute', 'in', globalAttributes, usedAttributes);
    code = rewriteQualifier('varying', 'out', globalVaryings, usedVaryings);
  } else if (stage === 'fragment') {
    code = rewriteQualifier('varying', 'in', globalVaryings, usedVaryings);
    if (/\battribute\b/.test(codeOnly(code))) report('error', 'ATTRIBUTE_IN_FRAGMENT', 1, 'GLSL attribute inputs are only valid in a vertex shader.');
  } else if (/\b(?:attribute|varying)\b/.test(codeOnly(code))) {
    report('error', 'LEGACY_INTERFACE_WRONG_STAGE', 1, 'GLSL attribute/varying declarations need a vertex or fragment stage selection.');
  }

  const textureNames = { texture2D: 'texture', textureCube: 'texture', texture2DProj: 'textureProj', texture2DLod: 'textureLod', textureCubeLod: 'textureLod', texture2DProjLod: 'textureProjLod', texture2DGradEXT: 'textureGrad', textureCubeGradEXT: 'textureGrad', shadow2D: 'texture', shadow2DProj: 'textureProj', gl_FragDepthEXT: 'gl_FragDepth' };
  code = mapIdentifiers(code, textureNames);

  const outputDeclarations = [];
  let fragColorUsed = false;
  const masked = codeOnly(code);
  if (stage === 'fragment') {
    fragColorUsed = /\bgl_FragColor\b/.test(masked);
    const dataMatches = [...masked.matchAll(/\bgl_FragData\s*\[\s*(\d+)\s*\]/g)];
    const dataIndices = dataMatches.map(match => Number(match[1]));
    const occupiedOutputLocations = new Set([...masked.matchAll(/layout\s*\([^)]*\blocation\s*=\s*(\d+)[^)]*\)\s*out\s+/g)].map(match => Number(match[1])));
    for (const index of [...new Set(dataIndices)].sort((a, b) => a - b)) {
      if (occupiedOutputLocations.has(index)) report('error', 'GLSL_OUTPUT_LOCATION_COLLISION', 1, `gl_FragData[${index}] conflicts with an existing fragment output at location ${index}.`);
      occupiedOutputLocations.add(index);
      outputDeclarations.push(`layout(location=${index}) out vec4 shaderBridgeFragData${index};`);
    }
    for (const match of dataMatches.reverse()) {
      const replacement = `shaderBridgeFragData${match[1]}`;
      code = code.slice(0, match.index) + replacement + code.slice(match.index + match[0].length);
    }
    if (fragColorUsed) {
      let location = 0;
      while (occupiedOutputLocations.has(location)) location++;
      outputDeclarations.push(`layout(location=${location}) out vec4 shaderBridgeFragColor;`);
      code = mapIdentifiers(code, { gl_FragColor: 'shaderBridgeFragColor' });
    }
    if (dataIndices.length) report('warning', 'GLSL_MULTIPLE_FRAGMENT_OUTPUTS', 1, 'gl_FragData was expanded to explicit GLSL 4.60 output variables. Output locations remain separate and may not match Bloxd material hooks.');
  } else if (/\b(?:gl_FragColor|gl_FragData)\b/.test(masked)) {
    report('error', 'FRAGMENT_OUTPUT_IN_NON_FRAGMENT_STAGE', 1, 'gl_FragColor/gl_FragData can only be upgraded in a fragment shader.');
  }

  if (outputDeclarations.length) {
    const versionLine = code.match(/^\s*#\s*version\s+[^\n]*\n?/m);
    const insertAt = versionLine ? versionLine.index + versionLine[0].length : 0;
    code = `${code.slice(0, insertAt)}${outputDeclarations.join('\n')}\n${code.slice(insertAt)}`;
  }
  const stillLegacy = codeOnly(code);
  if (/\b(?:texture2D|textureCube|texture2DProj|gl_FragColor|gl_FragData|lowp|mediump|highp)\b/.test(stillLegacy)) report('warning', 'GLSL_LEGACY_TOKENS_REMAIN', 1, 'Some legacy GLSL tokens remain after modernization; the WGSL backend may reject them.');
  if (/\b(?:gl_ModelViewProjectionMatrix|gl_ModelViewMatrix|gl_ProjectionMatrix|gl_NormalMatrix|gl_Vertex|gl_MultiTexCoord\d+)\b/.test(stillLegacy)) report('warning', 'GLSL_REMOVED_BUILTIN', 1, 'Legacy fixed-function GLSL built-ins have no direct GLSL 4.60 core equivalent; replace them with explicit inputs and uniforms.');
  if (legacyExtension && !diagnostics.some(item => item.code === 'GLSL_EXTENSION_REVIEW')) report('warning', 'GLSL_EXTENSION_REVIEW', 1, 'Review removed extension directives.');
  return { code, inputVersion: version, targetVersion: LATEST_GLSL_VERSION, sourceProfile: profile, stage, diagnostics, convertible: !diagnostics.some(item => item.severity === 'error') };
}
