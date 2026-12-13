import { WgslReflect } from 'wgsl_reflect/wgsl_reflect.module.js';

const surfaceHooks = {
  bloxdTerrainSurface: 'gbuffers_terrain.fsh',
  bloxdLiquidSurface: 'gbuffers_water.fsh',
  bloxdModelSurface: 'gbuffers_entities.fsh',
};
const signatures = { bloxdTerrainSurface: [['BloxdSurfaceIn'], 'BloxdSurface'], bloxdLiquidSurface: [['BloxdSurfaceIn'], 'BloxdSurface'], bloxdModelSurface: [['BloxdSurfaceIn'], 'BloxdSurface'], bloxdTerrainLight: [['BloxdSurface', 'BloxdLightIn'], 'BloxdLight'], bloxdLiquidLight: [['BloxdSurface', 'BloxdLightIn'], 'BloxdLight'], bloxdModelLight: [['BloxdSurface', 'BloxdLightIn'], 'BloxdLight'], bloxdTerrainVertex: [['BloxdVertexIn'], 'BloxdVertex'], bloxdLiquidVertex: [['BloxdVertexIn'], 'BloxdVertex'], bloxdModelVertex: [['BloxdVertexIn'], 'BloxdVertex'], bloxdSkyLight: [['BloxdSkyIn'], 'BloxdSky'], bloxdCloudTexture: [['vec2i'], 'f32'] };
const hookNames = Object.keys(signatures);

function extractFunction(source, name) {
  const start = source.indexOf(`fn ${name}(`);
  if (start < 0) return null;
  const open = source.indexOf('{', start);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  return null;
}

function reverseSimpleSurface(source, name) {
  const body = extractFunction(source, name);
  if (body == null) return { status: 'unsupported', reason: 'Hook body could not be extracted.' };
  const cleaned = body.replace(/\/\/[^\n]*/g, '').trim();
  const statements = cleaned.split(';').map(item => item.trim()).filter(Boolean);
  const operations = [];
  let usesDefault = false;
  for (const statement of statements) {
    if (/^var\s+out\s*=\s*bloxdDefaultSurface\(surface\)$/.test(statement)) { usesDefault = true; continue; }
    if (/^return\s+out$/.test(statement)) continue;
    if (/^out\.colour\s*=\s*clamp\(out\.colour,\s*vec3f\(0\.0\),\s*vec3f\(1\.0\)\)$/.test(statement)) continue;
    const match = statement.match(/^out\.colour\s*(\*=|\+=|=)\s*vec3f\(([^()]*)\)$/);
    if (!match) return { status: 'unsupported', reason: `WGSL operation is outside the safe reverse subset: ${statement.slice(0, 100)}.` };
    const values = match[2].split(',').map(value => value.trim());
    if (values.length !== 3 || values.some(value => !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?(?:f)?$/.test(value))) {
      return { status: 'unsupported', reason: 'Only constant vec3f color operands are currently reverse-translated.' };
    }
    operations.push({ operator: match[1], values: values.map(value => value.replace(/f$/, '')) });
  }
  if (!operations.length) return { status: 'unsupported', reason: 'No supported color operations were found in this hook.' };
  const lines = [`// Partial reverse conversion of ${name}.`, '// Bloxd surface input color is approximated by legacy Minecraft gl_Color.', 'void main() {', '    vec4 shaderbridgeColor = gl_Color;'];
  for (const operation of operations) {
    const rhs = `vec3(${operation.values.join(', ')})`;
    if (operation.operator === '=') lines.push(`    shaderbridgeColor.rgb = ${rhs};`);
    else lines.push(`    shaderbridgeColor.rgb ${operation.operator} ${rhs};`);
  }
  lines.push('    gl_FragColor = shaderbridgeColor;', '}');
  return { status: usesDefault ? 'approximation' : 'partial', code: `#version 120\n${lines.join('\n')}\n`, reason: usesDefault ? 'Bloxd default surface color is approximated with Minecraft gl_Color; check texture, tint, and AO behavior.' : 'Translated supported literal RGB operations; compare target material inputs.' };
}

export function validateBloxdWGSL(wgsl) {
  const issues = [];
  let reflection;
  try { reflection = new WgslReflect(wgsl.replace(/^\s*#(?:ifn?def|if|else|endif|define|include)\b[^\n]*$/gm, '// preprocessor directive')); }
  catch (error) { return { structuralValid: false, apiCompatible: false, issues: [{ severity: 'error', code: 'WGSL_PARSE', message: error.message || String(error) }] }; }
  const functions = new Map(reflection.functions.map(item => [item.name, item]));
  for (const name of Object.keys(signatures)) {
    const fn = functions.get(name); if (!fn) continue;
    const [args, result] = signatures[name], actual = fn.arguments.map(arg => arg.type?.name || 'unknown');
    if (actual.length !== args.length || actual.some((type, index) => type !== args[index]) || (fn.returnType?.name || 'void') !== result) issues.push({ severity: 'error', code: 'HOOK_SIGNATURE', message: `${name} signature does not match the Bloxd API v5 hook signature.` });
    if (name.endsWith('Vertex')) {
      const start = wgsl.lastIndexOf(`#ifndef BLOXD_STRICT`, wgsl.indexOf(`fn ${name}(`));
      const end = wgsl.indexOf('#endif', wgsl.indexOf(`fn ${name}(`));
      if (start < 0 || end < 0) issues.push({ severity: 'error', code: 'STRICT_VERTEX_GUARD', message: `${name} must be enclosed by #ifndef BLOXD_STRICT.` });
    }
  }
  return { structuralValid: true, apiCompatible: !issues.length, hooksFound: [...functions.keys()].filter(name => hookNames.includes(name)), resourcesFound: reflection.uniforms.length + reflection.textures.length + reflection.samplers.length + reflection.storage.length, issues };
}

export function analyzeBloxdPack(manifestText, wgsl) {
  const report = { parsed: false, manifest: null, hooks: [], resources: [], diagnostics: [], convertible: [], unsupported: [] };
  try { report.manifest = JSON.parse(manifestText); }
  catch (error) { report.diagnostics.push({ severity: 'error', code: 'PACK_JSON', message: `Invalid pack.json: ${error.message}` }); }
  try {
    const reflection = new WgslReflect(wgsl.replace(/^\s*#(?:ifn?def|if|else|endif|define|include)\b[^\n]*$/gm, '// ShaderBridge ignored a Bloxd preprocessor directive while reflecting hook declarations.'));
    report.parsed = true;
    report.resources = [...reflection.uniforms, ...reflection.textures, ...reflection.samplers, ...reflection.storage].map(item => ({ name: item.name, group: item.group, binding: item.binding }));
    const functions = new Map(reflection.functions.map(item => [item.name, item]));
    for (const name of hookNames) {
      if (!functions.has(name)) continue;
      const fn = functions.get(name);
      const signature = { name, arguments: fn.arguments.map(arg => `${arg.name}: ${arg.type?.name || 'unknown'}`), returns: fn.returnType?.name || 'void' };
      report.hooks.push(signature);
      const [expectedArgs, expectedReturn] = signatures[name];
      const actualArgs = fn.arguments.map(arg => arg.type?.name || 'unknown');
      if (actualArgs.length !== expectedArgs.length || actualArgs.some((type, index) => type !== expectedArgs[index]) || signature.returns !== expectedReturn) {
        report.diagnostics.push({ severity: 'warning', code: 'BLOXD_HOOK_SIGNATURE', message: `${name} signature mismatch: expected (${expectedArgs.join(', ')}) -> ${expectedReturn}; found (${actualArgs.join(', ')}) -> ${signature.returns}.` });
      }
      if (surfaceHooks[name]) {
        const reverse = reverseSimpleSurface(wgsl, name);
        const entry = { hook: name, file: `shaders/${surfaceHooks[name]}`, ...reverse };
        (reverse.code ? report.convertible : report.unsupported).push(entry);
      } else report.unsupported.push({ hook: name, status: 'unsupported', reason: 'This hook requires game-pipeline semantics that do not have a direct one-to-one Minecraft GLSL entry point.' });
    }
    for (const name of functions.keys()) {
      if (name.startsWith('bloxd') && !hookNames.includes(name)) report.diagnostics.push({ severity: 'info', code: 'CUSTOM_BLOXD_HELPER', message: `Custom Bloxd helper ${name} is not a public render hook and will not be assigned a Minecraft pass.` });
    }
  } catch (error) {
    report.diagnostics.push({ severity: 'error', code: 'WGSL_PARSE', message: `WGSL parse failed: ${error.message || error}` });
  }
  return report;
}

export function buildMinecraftProject(manifestText, wgsl) {
  const report = analyzeBloxdPack(manifestText, wgsl);
  const files = {};
  for (const item of report.convertible) files[item.file] = item.code;
  files['shaderbridge-conversion-report.json'] = JSON.stringify({ ...report, convertible: report.convertible.map(({ code, ...rest }) => rest) }, null, 2);
  files['original/pack.json'] = manifestText;
  files['original/pack.wgsl'] = wgsl;
  files['README.txt'] = [
    'ShaderBridge Bloxd-to-Minecraft best-effort export',
    'This is not a tested Minecraft shader pack. Only literal surface RGB transformations were emitted.',
    'The generated GLSL uses gl_Color as an approximation of Bloxd surface colour and may need a matching vertex shader/pass setup.',
    'Unsupported hooks and all original source are retained in shaderbridge-conversion-report.json and original/.',
  ].join('\n');
  return { report, files };
}
