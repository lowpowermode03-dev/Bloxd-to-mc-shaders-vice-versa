const canvas = document.getElementById('shaderPreview');
const panel = document.getElementById('previewPanel');
const status = document.getElementById('previewStatus');
const timeControl = document.getElementById('previewTime');
let currentStage = null;
let gpuState = null;
const setStatus = text => { if (status) status.textContent = text; };

function writeUniformDefaults(buffer, width, height, time) {
  const bytes = new ArrayBuffer(Math.max(buffer._shaderBridgeSize || 256, 256));
  const view = new DataView(bytes);
  view.setFloat32(0, width, true); view.setFloat32(4, height, true); view.setFloat32(8, 1, true);
  view.setFloat32(12, time, true);
  view.setFloat32(48, 60, true);
  view.setInt32(56, Math.floor(time * 60), true);
  gpuState.device.queue.writeBuffer(buffer, 0, bytes);
}

async function getDevice() {
  if (gpuState) return gpuState;
  if (!navigator.gpu) throw new Error('WebGPU is unavailable in this browser.');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter is available.');
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('Could not create a WebGPU canvas context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  gpuState = { device, context, format };
  return gpuState;
}

function resourceUsed(code, name) {
  return (code.match(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b`, 'g')) || []).length > 1;
}

async function createResource(device, resource, code) {
  if (!resourceUsed(code, resource.name)) return null;
  if (resource.resourceType === 0) {
    const size = Math.max(16, resource.type?.size || 256);
    const buffer = device.createBuffer({ size: Math.ceil(size / 16) * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    buffer._shaderBridgeSize = Math.ceil(size / 16) * 16;
    writeUniformDefaults(buffer, canvas.width, canvas.height, Number(timeControl?.value || 0));
    return { binding: resource.binding, resource: { buffer } };
  }
  if (resource.resourceType === 3) {
    const texture = device.createTexture({ size: [1, 1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture }, new Uint8Array([128,128,128,255]), { bytesPerRow: 4 }, [1,1,1]);
    return { binding: resource.binding, resource: texture.createView() };
  }
  if (resource.resourceType === 4) {
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    return { binding: resource.binding, resource: sampler };
  }
  throw new Error(`Preview does not yet bind ${resource.name} (resource kind ${resource.resourceType}).`);
}

async function render(time = Number(timeControl?.value || 0)) {
  if (!currentStage) { setStatus('Convert a supported fragment shader to enable preview.'); return; }
  try {
    const { device, context, format } = await getDevice();
    const { WgslReflect } = await import('wgsl_reflect/wgsl_reflect.module.js');
    const reflection = new WgslReflect(currentStage.code);
    const module = device.createShaderModule({ code: currentStage.code });
    const info = await module.getCompilationInfo();
    const compileErrors = info.messages.filter(item => item.type === 'error');
    if (compileErrors.length) throw new Error(compileErrors.map(item => item.message).join('; '));
    const vertex = device.createShaderModule({ code: `@vertex fn main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0)); return vec4f(p[i], 0.0, 1.0); }` });
    const pipeline = device.createRenderPipeline({ layout: 'auto', vertex: { module: vertex, entryPoint: 'main' }, fragment: { module, entryPoint: 'main', targets: [{ format }] }, primitive: { topology: 'triangle-list' } });
    const groups = reflection.getBindGroups();
    const bindGroups = [];
    for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
      const entries = [];
      for (const resource of groups[groupIndex]) {
        const entry = await createResource(device, resource, currentStage.code);
        if (entry) entries.push(entry);
      }
      if (entries.length) bindGroups[groupIndex] = device.createBindGroup({ layout: pipeline.getBindGroupLayout(groupIndex), entries });
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: 0.06, g: 0.08, b: 0.1, a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipeline);
    bindGroups.forEach((group, index) => { if (group) pass.setBindGroup(index, group); });
    pass.draw(3); pass.end(); device.queue.submit([encoder.finish()]);
    setStatus(`Rendered ${currentStage.name} as a standalone fragment preview at t=${time.toFixed(1)}s. Empty channels use neutral placeholder texels; this is not Bloxd or Minecraft gameplay.`);
  } catch (error) { setStatus(`Preview unavailable: ${error.message || error}`); }
}

window.ShaderBridgePreview = {
  setModule(stage) {
    currentStage = stage || null;
    if (panel) panel.hidden = !currentStage;
    if (currentStage) render();
  },
  render,
};
if (timeControl) timeControl.addEventListener('input', () => {
  const output = document.getElementById('previewTimeValue');
  if (output) output.value = Number(timeControl.value).toFixed(1);
  render();
});
document.getElementById('renderPreview')?.addEventListener('click', () => render());
