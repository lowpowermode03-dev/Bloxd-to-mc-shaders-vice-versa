import { init, translate } from 'naga-wasm';
import JSZip from 'jszip';

// Vite bundles Naga's WASM into the browser app; shaders are parsed locally.
const ready = init();
window.JSZip = JSZip;
window.ShaderBridgeNaga = {
  ready,
  translate(source, stage) {
    return translate({
      from: 'glsl',
      to: 'wgsl',
      source,
      parseOptions: { stage },
    });
  },
};
