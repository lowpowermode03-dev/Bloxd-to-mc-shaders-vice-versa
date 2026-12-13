import { compile } from 'glsl-to-wgsl';
import { analyzeGlslProgram } from './core/parser/glsl-ir.mjs';
import JSZip from 'jszip';

// Pure-JavaScript GLSL parser/emitter. Source stays in the browser.
window.JSZip = JSZip;
window.ShaderBridgeTranslator = { compile };
window.ShaderBridgeParser = { analyzeGlslProgram, loadBloxdReverse: () => import('./core/conversion/bloxd-to-minecraft.mjs') };
