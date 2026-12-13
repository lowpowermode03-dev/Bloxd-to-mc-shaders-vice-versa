import { compile } from 'glsl-to-wgsl';
import JSZip from 'jszip';

// Pure-JavaScript GLSL parser/emitter. Source stays in the browser.
window.JSZip = JSZip;
window.ShaderBridgeTranslator = { compile };
