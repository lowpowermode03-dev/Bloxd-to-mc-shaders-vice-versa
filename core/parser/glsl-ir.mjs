import { parse } from '@shaderfrog/glsl-parser';

const stages = { vsh: 'vertex', vert: 'vertex', vs: 'vertex', fsh: 'fragment', frag: 'fragment', fs: 'fragment', csh: 'compute', comp: 'compute' };
const identifier = node => node?.type === 'identifier' ? node.identifier : null;
const locationOf = node => node?.location?.start || null;
const walk = (node, visit) => {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return; }
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'location' || key === 'scopes' || key === 'wsStart') continue;
    if (value && typeof value === 'object') walk(value, visit);
  }
};

function inferStage(source, file) {
  const ext = String(file).toLowerCase().split('.').pop();
  if (stages[ext]) return stages[ext];
  if (/\bgl_Position\b/.test(source)) return 'vertex';
  if (/\bgl_GlobalInvocationID\b/.test(source)) return 'compute';
  return 'fragment';
}
function inferPass(file) {
  const name = String(file).replace(/\\/g, '/').toLowerCase();
  if (/composite|final|post|deferred|gbuffers_shadow|shadow/.test(name)) return 'post-process / shadow';
  if (/water|liquid/.test(name)) return 'liquid';
  if (/entity|entities|hand|item|armor|armour/.test(name)) return 'model';
  if (/terrain|block|gbuffers/.test(name)) return 'terrain';
  if (/sky|cloud/.test(name)) return 'sky';
  return 'unknown';
}
function parseType(declaration) {
  const type = declaration?.specified_type?.specifier?.specifier;
  return type?.identifier || type?.token || 'unknown';
}
function parseQualifiers(declaration) {
  return (declaration?.specified_type?.qualifiers || []).map(item => item.token).filter(Boolean);
}

export function analyzeGlslProgram(source, file = 'pasted.glsl') {
  const stage = inferStage(source, file);
  const ir = {
    file, stage, pass: inferPass(file), entryPoints: [], inputs: [], outputs: [], uniforms: [], textures: [],
    functions: [], operations: [], dependencies: [], diagnostics: [], confidence: 'low',
  };
  let ast;
  try {
    ast = parse(source, { stage: stage === 'compute' ? 'either' : stage, includeLocation: true, quiet: true, failOnWarn: true, grammarSource: file });
  } catch (error) {
    const line = Number(error?.location?.start?.line || error?.line || 1);
    const column = Number(error?.location?.start?.column || error?.column || 1);
    ir.diagnostics.push({ severity: 'error', code: 'GLSL_PARSE', file, line, column, message: error.message || String(error) });
    ir.confidence = 'none';
    return ir;
  }

  const declarations = [];
  const functions = [];
  for (const statement of ast.program || []) {
    if (statement.type === 'declaration_statement') {
      const declaration = statement.declaration;
      const qualifiers = parseQualifiers(declaration);
      const type = parseType(declaration);
      for (const item of declaration.declarations || []) {
        const name = identifier(item.identifier);
        if (!name) continue;
        const record = { name, type, qualifiers, line: locationOf(item)?.line || locationOf(statement)?.line || 1 };
        declarations.push(record);
        if (qualifiers.includes('uniform')) ir.uniforms.push(record);
        if (/sampler|texture/i.test(type)) ir.textures.push(record);
        if (qualifiers.some(value => ['attribute', 'in', 'varying'].includes(value))) ir.inputs.push(record);
        if (qualifiers.some(value => ['out', 'varying'].includes(value))) ir.outputs.push(record);
      }
    } else if (statement.type === 'function') {
      const header = statement.prototype?.header;
      const name = identifier(header?.name);
      if (name) functions.push({ name, line: locationOf(header)?.line || 1 });
    }
  }
  ir.functions = functions;
  ir.entryPoints = functions.filter(item => ['main', 'mainImage', 'mainCompute'].includes(item.name));
  const operations = new Map();
  walk(ast.program, node => {
    if (['assignment', 'function_call', 'selection_statement', 'iteration_statement', 'return_statement'].includes(node.type)) {
      const key = node.type === 'function_call' ? identifier(node.identifier) || node.identifier?.name || 'call' : node.type;
      const label = node.type === 'function_call' ? `call:${key}` : node.type;
      if (!operations.has(label)) operations.set(label, { kind: label, count: 0, line: locationOf(node)?.line || 1 });
      operations.get(label).count++;
    }
  });
  ir.operations = [...operations.values()];
  ir.dependencies = ir.uniforms.concat(ir.textures).map(item => ({ name: item.name, type: item.type, line: item.line }));
  if (!ir.entryPoints.length) ir.diagnostics.push({ severity: 'warning', code: 'NO_ENTRY', file, line: 1, column: 1, message: `No main/mainImage entry point found in ${file}.` });
  ir.confidence = ir.diagnostics.some(item => item.severity === 'error') ? 'none' : ir.entryPoints.length ? 'parsed' : 'partial';
  return ir;
}
