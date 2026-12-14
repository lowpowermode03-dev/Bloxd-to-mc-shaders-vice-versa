import { compile } from 'glsl-to-wgsl';
import { analyzeGlslProgram } from './core/parser/glsl-ir.mjs';
import JSZip from 'jszip';
import { compileWithNaga } from './naga-compiler-client.js';
import { chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections } from './core/conversion/translator-ensemble.mjs';
import { upgradeToLatestGlsl, buildInterfaceLocationMaps, LATEST_GLSL_VERSION } from './core/conversion/glsl-upgrade.mjs';

// Local candidate compilers run in the browser; Naga.js is isolated in a worker.
window.JSZip = JSZip;
window.ShaderBridgeTranslator = { compile, compileWithNaga, chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections, upgradeToLatestGlsl, buildInterfaceLocationMaps, latestGlslVersion: LATEST_GLSL_VERSION };
window.ShaderBridgeParser = { analyzeGlslProgram, loadBloxdReverse: () => import('./core/conversion/bloxd-to-minecraft.mjs') };
