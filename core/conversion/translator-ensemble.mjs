const validationRank = status => ({ 'syntax-valid': 2, 'not-run': 1, failed: 0 })[status] ?? 0;
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function sourceFunctionNames(source) {
  const names = new Set();
  const pattern = /\b(?:void|bool|int|uint|float|double|[biu]?vec[234]|mat[234](?:x[234])?)\s+([A-Za-z_]\w*)\s*\([^;{}]*\)\s*\{/g;
  for (const match of source.matchAll(pattern)) names.add(match[1]);
  return names;
}

export function measureFunctionRetention(source, wgsl) {
  const names = sourceFunctionNames(source);
  const retained = [...names].filter(name => new RegExp(`\\bfn\\s+${escapeRegex(name)}(?:_\\d+)?\\s*\\(`).test(wgsl));
  return { sourceFunctionCount: names.size, retainedFunctionCount: retained.length, retainedFunctions: retained };
}

/**
 * Selects one complete module for one original source file. This deliberately does not
 * concatenate or splice compiler outputs: similarly named functions in different WGSL
 * emitters are not evidence that their ABIs or semantics are interchangeable.
 */
export function chooseBestCandidate(candidates) {
  const viable = candidates.filter(candidate => candidate?.code && candidate.validation?.status !== 'failed');
  if (!viable.length) return null;
  return [...viable].sort((a, b) => {
    const valid = validationRank(b.validation?.status) - validationRank(a.validation?.status);
    if (valid) return valid;
    const retained = (b.retainedFunctionCount || 0) - (a.retainedFunctionCount || 0);
    if (retained) return retained;
    // Stable preference: Naga provides broader stage support; the JS emitter remains a
    // distinct alternative, especially for Shadertoy-style mainImage inputs.
    return (a.backend === 'Naga.js' ? -1 : 1) - (b.backend === 'Naga.js' ? -1 : 1);
  })[0];
}

export function assemblePerFileSelections(results) {
  return results.filter(item => item.selected?.code).map(item => ({
    source: item.name,
    stage: item.stage,
    backend: item.selected.backend,
    code: item.selected.code,
  }));
}
