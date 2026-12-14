import { compile } from 'glsl-to-wgsl';
import { analyzeGlslProgram } from './core/parser/glsl-ir.mjs';
import JSZip from 'jszip';
import { compileWithNaga } from './naga-compiler-client.js';
import { chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections } from './core/conversion/translator-ensemble.mjs';

// Local candidate compilers run in the browser; Naga.js is isolated in a worker.
window.JSZip = JSZip;
window.ShaderBridgeTranslator = { compile, compileWithNaga, chooseBestCandidate, measureFunctionRetention, assemblePerFileSelections };
window.ShaderBridgeParser = { analyzeGlslProgram, loadBloxdReverse: () => import('./core/conversion/bloxd-to-minecraft.mjs') };
