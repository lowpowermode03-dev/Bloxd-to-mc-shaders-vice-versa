const $=id=>document.getElementById(id);const source=$('source'),drop=$('dropzone');const isBrowsePage=window.location.pathname.split('/').filter(Boolean).join('/')==='browse';if(isBrowsePage){document.body.classList.add('browse-page');document.querySelector('h1').textContent='Browse shader packs';document.querySelector('.intro-copy').textContent='Search Modrinth and import a shader ZIP to try a best-effort Bloxd conversion.';document.querySelector('.browse-nav').textContent='Converter';document.querySelector('.browse-nav').href='/'}let currentReport=null,importedPackInfo=null,lastAnalyzedSource='';
function invalidateReport(){currentReport=null;$('download').disabled=true;$('report').hidden=true;$('emptyState').hidden=false;$('statusPill').className='status-pill idle';$('statusPill').innerHTML='<i></i> SOURCE CHANGED';$('downloadNote').textContent='Analyze this source to build a fresh Bloxd pack.'}
source.addEventListener('input',()=>{$('charCount').textContent=`${source.value.length.toLocaleString()} chars`;if(source.value!==lastAnalyzedSource){importedPackInfo=null;invalidateReport()}});
$('browse').onclick=()=> $('fileInput').click();$('fileInput').addEventListener('change',e=>{const f=e.target.files[0];if(f)loadFile(f)});
async function loadFile(file){
 const maxBytes=file.name.toLowerCase().endsWith('.zip')?32*1024*1024:2*1024*1024;
 if(file.size>maxBytes){showStandaloneError('File is too large',`Choose a ${file.name.toLowerCase().endsWith('.zip')?'ZIP under 32 MB':'shader file under 2 MB'}.`);return}
 try{
  let text;
  if(file.name.toLowerCase().endsWith('.zip')){
   if(!window.JSZip)throw new Error('ZIP support is unavailable. Check the connection and reload.');
   const zip=await JSZip.loadAsync(file,{checkCRC32:true});
   const candidates=Object.values(zip.files).filter(entry=>!entry.dir&&/\.(glsl|vsh|fsh|vert|frag)$/i.test(entry.name)&&!entry.name.split('/').some(part=>part.startsWith('.')||part==='__MACOSX')).sort((a,b)=>a.name.localeCompare(b.name));
   if(!candidates.length)throw new Error('No .glsl, .vsh, .fsh, .vert, or .frag files were found in this ZIP.');
   if(candidates.length>512)throw new Error('This archive has more than 512 shader files; split the pack or select a smaller ZIP.');
   const declaredSize=candidates.reduce((n,entry)=>n+(entry._data?.uncompressedSize||0),0);
   if(declaredSize>8*1024*1024)throw new Error('Combined GLSL source exceeds this converter’s 8 MB analysis limit.');
   const sources=await Promise.all(candidates.map(async entry=>({name:entry.name,text:await entry.async('string')})));
   const total=sources.reduce((n,item)=>n+new TextEncoder().encode(item.text).length,0);
   if(total>8*1024*1024)throw new Error('Combined GLSL source exceeds this converter’s 8 MB analysis limit.');
   text=sources.map(item=>`// ===== Imported source: ${item.name} =====\n${item.text}`).join('\n\n');
   const archivePaths=Object.values(zip.files).filter(entry=>!entry.dir).map(entry=>entry.name);
   importedPackInfo={name:file.name,shaderFiles:sources.map(item=>item.name),sources,archive:true,complementary:/complementary/i.test(file.name+' '+archivePaths.join(' '))};
   $('fileHint').textContent=`${sources.length} GLSL FILE${sources.length===1?'':'S'} LOADED`;
   $('shaderName').value=file.name.replace(/\.zip$/i,'').replace(/[_-]+/g,' ');
  }else{
   if(!/\.(glsl|vsh|fsh|vert|frag|txt)$/i.test(file.name))throw new Error('Choose a GLSL shader file or a Minecraft shader-pack ZIP.');
   text=await file.text();importedPackInfo={name:file.name,shaderFiles:[file.name],sources:[{name:file.name,text}],complementary:/complementary/i.test(file.name)};$('fileHint').textContent=file.name.toUpperCase();
   if(!$('shaderName').value||$('shaderName').value==='Converted Shader')$('shaderName').value=file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ');
  }
  source.value=text;$('charCount').textContent=`${text.length.toLocaleString()} chars`;invalidateReport();return true;
 }catch(error){showStandaloneError('Could not load shader',error.message||'Try a UTF-8 encoded GLSL file or a valid ZIP archive.');return false}
}
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('drag')}));['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('drag')}));drop.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f)loadFile(f)});
function addFinding(type,title,detail){return {type,title,detail}}
function detectEffects(src){
 const clean=src.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/\/\/[^\n]*/g,' ');
 const re=/\b(?:gl_FragColor|\w*(?:frag|color)\w*)\b(?:\s*\.\s*rgb)?\s*(\*=|\+=|=(?!=))\s*vec[34]\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/gi;
 const effects=[];let match;
 while((match=re.exec(clean))!==null){const rgb=match.slice(2,5).map(Number);if(!rgb.every(Number.isFinite)||!rgb.every(value=>value>=0&&value<=4))continue;const kind=match[1]==='*='?'multiply':match[1]==='+='?'add':'set';const alpha=match[5]===undefined?null:Number(match[5]);effects.push({kind,rgb,alpha,index:match.index});}
 const gammaRe=/\b([A-Za-z_]\w*)\s*\.\s*rgb\s*=\s*pow\s*\(\s*\1\s*\.\s*rgb\s*,\s*vec3\s*\(\s*([\d.]+)\s*\)\s*\)/gi;while((match=gammaRe.exec(clean))!==null){const value=Number(match[2]);if(value>0&&value<=4)effects.push({kind:'gamma',value,index:match.index})}
 const grayRe=/\b([A-Za-z_]\w*)\s*\.\s*rgb\s*=\s*vec3\s*\(\s*dot\s*\(\s*\1\s*\.\s*rgb\s*,\s*vec3\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)\s*\)\s*\)/gi;while((match=grayRe.exec(clean))!==null){const weights=match.slice(2,5).map(Number);if(weights.every(Number.isFinite))effects.push({kind:'grayscale',weights,index:match.index})}
 const satRe=/\b([A-Za-z_]\w*)\s*\.\s*rgb\s*=\s*mix\s*\(\s*vec3\s*\(\s*dot\s*\(\s*\1\s*\.\s*rgb\s*,\s*vec3\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)\s*\)\s*\)\s*,\s*\1\s*\.\s*rgb\s*,\s*([\d.]+)\s*\)/gi;while((match=satRe.exec(clean))!==null){const weights=match.slice(2,5).map(Number),amount=Number(match[5]);if(weights.every(Number.isFinite)&&amount>=0&&amount<=4)effects.push({kind:'saturation',weights,amount,index:match.index})}
 const invRe=/\b([A-Za-z_]\w*)\s*\.\s*rgb\s*=\s*(?:vec3\s*\(\s*1(?:\.0)?\s*\)|1(?:\.0)?)\s*-\s*\1\s*\.\s*rgb/gi;while((match=invRe.exec(clean))!==null)effects.push({kind:'invert',index:match.index})
 const contrastRe=/\b([A-Za-z_]\w*)\s*\.\s*rgb\s*=\s*\(\s*\1\s*\.\s*rgb\s*-\s*vec3\s*\(\s*([\d.]+)\s*\)\s*\)\s*\*\s*([\d.]+)\s*\+\s*vec3\s*\(\s*([\d.]+)\s*\)/gi;while((match=contrastRe.exec(clean))!==null){const values=match.slice(2,5).map(Number);if(values.every(Number.isFinite))effects.push({kind:'contrast',center:values[0],amount:values[1],offset:values[2],index:match.index})}
 return effects.sort((a,b)=>a.index-b.index);
}
function detectTint(src){return detectEffects(src).find(effect=>effect.kind==='multiply')?.rgb||null}
function classifyShaderFeatures(text,name=''){
 const code=text.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/\/\/[^\n]*/g,' '),lower=String(name).toLowerCase(),features=[];
 const add=(id,label,status,evidence)=>features.push({id,label,status,evidence});
 if(/\b(fog|fogColor|fogDensity|fogStart|fogEnd)\b/i.test(code))add('fog','Fog','bloxd-default','Bloxd lighting applies its engine fog through bloxdDefaultLight / bloxdApplyFog. Custom Minecraft fog curves or colors need a per-expression mapping.');
 if(/\b(shadow|shadowMap|shadow2D|shadowcolor)\b/i.test(code))add('shadows','Shadows','bloxd-native','Bloxd provides bloxdShadow and bloxdAirShadow APIs; Minecraft shadow-map sampling is not interchangeable.');
 if(/\b(lightmap|lighting|diffuse|ambient|specular)\b/i.test(code))add('lighting','Lighting','bloxd-default','Bloxd light hooks and bloxdDefaultLight are the closest native lighting pipeline.');
 if(/\b(emission|emissive|glow)\b/i.test(code))add('emission','Emission','needs-expression-map','Bloxd surface.emission is available, but the source expression must be translated explicitly.');
 if(/\b(texture2D|texture|texelFetch|sampler\w*)\b/i.test(code))add('textures','Texture sampling','needs-resource-map','bloxdTexel can read the current Bloxd material texture; arbitrary Minecraft samplers/atlases are not automatically equivalent.');
 if(/\b(normalMap|normalTexture|bump|dFdx|dFdy)\b/i.test(code))add('normal-mapping','Normal maps / derivatives','needs-resource-map','The Bloxd surface normal is exposed; Minecraft tangent-space maps and derivatives require explicit resource and coordinate conversion.');
 if(/\b(reflection|refraction|colortex|depthtex|gbuffer)\b/i.test(code))add('screen-effects','Reflections / refraction / depth passes','no-direct-equivalent','Bloxd hook shaders do not inherit Minecraft framebuffer attachments or arbitrary inter-pass buffers.');
 if(/\b(discard|alphaTest|alphaTestRef|translucent|blend)\b/i.test(code))add('transparency','Alpha / discard','needs-expression-map','Bloxd surface alpha is available in supported variants; Minecraft discard and blend-state behavior differ.');
 if(/\b(wave|waving|wind|sway|vertex)\b/i.test(code)||/\.vsh$/i.test(name))add('vertex-animation','Vertex animation','limited-equivalent','Bloxd vertex hooks can modify supported vertex inputs, but strict-game and attribute differences apply.');
 if(/\b(cloud|sky|atmosphere)\b/i.test(code)||/cloud/i.test(name))add('sky-clouds','Sky / clouds','native-recipe','Bloxd sky/cloud APIs support a native approximation; this is not a source-algorithm port.');
 if(/\b(water|liquid|foam|wave|refraction)\b/i.test(code)||/water|liquid/i.test(name))add('liquid','Water / liquid','native-recipe','Bloxd has liquid surface/light hooks; Minecraft scene-color and depth effects need separate adaptation.');
 if(/\b(gl_FragCoord|gl_FragDepth|colortex\w*|depthtex\w*)\b/i.test(code)||/composite|final|deferred/i.test(name))add('post-processing','Screen-space / post-process','no-direct-equivalent','No general Bloxd post-process hook corresponds to Minecraft composite/final passes.');
 return features;
}
function detectPackEffects(src,sources=[]){
 // Never merge regex matches across files in a multi-pass pack: a composite/final output
 // expression can otherwise be applied to terrain, entities, and liquid alike.
 if(sources.length>1||/^\s*#\s*include\b/m.test(src))return [];
 return detectEffects(src);
}
function analyze(src){const out=[];const has=re=>re.test(src);if(!src.trim()){out.push(addFinding('error','No shader source','Paste GLSL source or choose a shader file to begin.'));return {out,block:true,webgpu:false,tint:null}}
const analysisSource=src.replace(/\/\*[\s\S]*?\*\//g,' ').replace(/\/\/[^\n]*/g,' ');const webgpu=!!navigator.gpu,effects=detectPackEffects(src,importedPackInfo?.sources||[]),tint=effects.find(effect=>effect.kind==='multiply')?.rgb||null;const features={clouds:/\bclouds?\b|\bvolumetric\b/i.test(analysisSource),water:/\bwater\b|\bliquid\b|\bwaterfall\b|\bfoam\b|\brefraction\b|\breflection\b|\bwave(s)?\b/i.test(analysisSource)||importedPackInfo?.sources?.some(item=>/water|liquid/i.test(item.name)),shadows:/\bshadow(?:s|map|color|colour|strength|bias|filter)?\b|\bshadow2D\s*\(/i.test(analysisSource),fog:/\b(?:fog|fogColor|fogColour|fogDensity|fogStart|fogEnd)\b/i.test(analysisSource)};if(importedPackInfo?.complementary)out.push(addFinding('warning','Complementary pack detected','Complementary is a multi-pass Iris/OptiFine shader pack (deferred, composite, shadow, and post-process stages). This importer reads GLSL files from its ZIP, but those render passes and engine bindings do not map one-to-one to Bloxd hooks. The Naga pass will convert each standalone GLSL entry point to WGSL, while Bloxd hook mapping remains best-effort.'));if(!webgpu)out.push(addFinding('error','WebGPU is unavailable','Bloxd shader packs only run on Bloxd’s WebGPU renderer. navigator.gpu is unavailable in this browser/device, so export is disabled. Try a current Chromium browser on a WebGPU-capable device.'));
if(importedPackInfo?.sources?.length>1)out.push(addFinding('warning','Multi-pass effects kept isolated','Color operations are not merged across shader files. Minecraft composite/final operations can zero or distort Bloxd material hooks when applied globally; unverified pass behavior is left unmapped instead of guessed.'));const version=src.match(/#version\s+([^\n]+)/);if(version)out.push(addFinding('warning','GLSL version directive',`#version ${version[1].trim()} is replaced by WGSL/API v5.`));
if(features.clouds)out.push(addFinding('warning','Cloud effect detected','Added a Bloxd-native cloud bake and sky hook. This recreates a basic cloud layer, not Minecraft’s source cloud algorithm.'));if(features.water)out.push(addFinding('warning','Water effect detected','Added Minecraft-inspired liquid ripples, depth-based shallow/deep tinting, shoreline foam and depth-driven alpha where Bloxd scene depth is available, plus Fresnel-weighted sky reflections and sun glints. The Bloxd API exposes no scene-color buffer, so Minecraft’s exact refraction/distorted scene reflections cannot be reproduced.'));if(features.fog)out.push(addFinding('success','Fog uses Bloxd environment fog','Bloxd’s default light hook applies the game fog using its own fog colour and density. This is the closest engine-native mapping; custom Minecraft fog equations are retained in generic WGSL unless safely adapted.'));if(features.shadows)out.push(addFinding('success','Shadow feature mapped','Generated light hooks use Bloxd’s documented bloxdShadow() sun/moon occlusion API as the closest native equivalent. Minecraft shadow-map filtering, bias, and resolution settings are not copied.'));if(effects.length){out.push(addFinding('success','Constant RGB operations translated',`Mapped ${effects.length} constant RGB operation${effects.length===1?'':'s'} (color, gamma, saturation, contrast, and inversion) into Bloxd surface hooks.`));out.push(addFinding('warning','Render-target mapping is approximate','The imported Minecraft source may belong to a particular pass or material; this first-pass translator applies recognized color operations to terrain, liquid, and model hooks because it cannot reliably infer pass equivalence. Review and split the output manually if needed.'))}
const patterns=[[/\bgl_FragDepth\b|\bgl_FragCoord\b/,'Screen-space/depth effect','Minecraft screen coordinates and fragment depth have no direct equivalent in Bloxd surface hooks; redesign this effect.'],[/\bgl_Position\b|\bgl_VertexID\b|\bgl_Vertex\b/,'Vertex pipeline logic','Vertex deformation is not translated. Bloxd vertex hooks require different inputs and are unavailable in strict games; rewrite carefully if needed.'],[/\btexture2D\s*\(|\btexture\s*\(/,'Texture sampling','Minecraft sampler units are not preserved. Rewrite sampling with Bloxd’s documented texture catalog/API.'],[/\buniform\s+(?!.*(?:sampler|texture))\w+/,'Minecraft uniforms','Minecraft uniforms are not mapped to Bloxd inputs. Replace matrices, time, camera, or lighting values with documented Bloxd data/functions.'],[/\bdiscard\b/,'Fragment discard','GLSL discard behavior is not translated to Bloxd surface hooks.'],[/\b(mat\w+|sampler\w+)\b|\bimage(Store|Load)\b|\bbarrier\s*\(/,'Advanced GLSL resources','GLSL resource bindings, image operations, and synchronization cannot be directly carried into a Bloxd pack.'],[/\b(dFdx|dFdy|fwidth)\s*\(/,'Derivative operations','Derivative behavior is pipeline-dependent and is not translated.'],[/\b#define\b|\b#ifdef\b|\b#ifndef\b/,'GLSL preprocessor directives','GLSL macros are not expanded. Translate conditionals to Bloxd’s supported preprocessor flags manually.'],[/\bwhile\s*\(|\bdo\s*\{/,'Dynamic loop','Dynamic loop behavior may fail WGSL validation or Bloxd shader constraints; inspect manually.']];
patterns.forEach(([re,title,detail])=>{if(has(re))out.push(addFinding('warning',title,detail))});
const hasDirectOutput=/\b(?:gl_FragColor|\w*(?:frag|color)\w*)\s*=(?!=)/i.test(src);if((hasDirectOutput&&!effects.some(effect=>effect.kind==='set'))||(/\bout\s+vec4\b/.test(src)&&!effects.length))out.push(addFinding('warning','Fragment output logic','Dynamic or non-constant GLSL fragment output expressions are not translated. A constant vec3/vec4 assignment and in-place constant RGB additions/multipliers are supported; other color logic is retained as a TODO in the output.'));
if(!effects.length)out.push(addFinding('warning','No direct effect mapping found','No supported constant color operation was detected. The generated pack preserves Bloxd defaults and includes the Bloxd cloud/sky starter; source-specific Minecraft effects remain TODOs.'));
if(tint&&out.every(x=>x.type==='success'||(x.type==='warning'&&x.title==='GLSL version directive')))out.push(addFinding('success','Supported features accounted for','The detected constant RGB multiplier is mapped to Bloxd terrain, liquid, and model surface hooks. This only covers the detected operation; it does not establish parity with Minecraft’s renderer.'));
const block=!webgpu;return {out,block,webgpu,tint,effects,features,importedPack:!!importedPackInfo?.archive}}
function showStandaloneError(title,detail){render({out:[addFinding('error',title,detail)],block:true,webgpu:!!navigator.gpu},'')}
function render(report,src){currentReport=report;lastAnalyzedSource=src;$('emptyState').hidden=true;$('report').hidden=false;const errors=report.out.filter(x=>x.type==='error').length,warns=report.out.filter(x=>x.type==='warning').length;const pill=$('statusPill');pill.className=`status-pill ${report.block?'bad':warns?'review':'good'}`;pill.innerHTML=`<i></i> ${report.block?'WEBGPU REQUIRED':warns?'BEST-EFFORT READY':'READY TO EXPORT'}`;
$('summary').className=`summary ${report.block||warns?'warn':''}`;let summaryText;if(report.block)summaryText='WebGPU is unavailable in this browser, so Bloxd pack export is disabled. You can still inspect the best-effort WGSL below.';else if(warns)summaryText=`Best-effort output is ready with ${report.effects?.length||0} recognized color operation(s) mapped. ${warns} compatibility note(s) may represent omitted behavior; review every TODO before use.`;else if(report.effects?.length)summaryText=`Translated ${report.effects.length} constant RGB operation(s) into Bloxd hooks. Test and refine in-game.`;else summaryText='No source-specific operation was recognized. A Bloxd starter pack is ready for manual editing.';$('summary').textContent=summaryText;
const nagaResults=report.naga?.results||[];$('nagaOutputWrap').hidden=nagaResults.length===0;$('nagaOutput').textContent=nagaResults.map(item=>item.code?`// ===== ${item.name} (${item.stage}) — generic WGSL, not a Bloxd hook =====\n${item.missing?.length?`// unresolved includes: ${item.missing.join(', ')}\n`:''}${item.code}`:`// ===== ${item.name} (${item.stage}) failed =====\n${item.error}\n${item.missing?.length?`// unresolved includes: ${item.missing.join(', ')}`:''}`).join('\n\n');$('nagaOutputLabel').textContent=`${nagaResults.filter(item=>item.code).length} translated / ${nagaResults.length} attempted`;$('downloadNaga').disabled=!nagaResults.some(item=>item.code);$('reportList').innerHTML=report.out.map(f=>`<div class="finding ${f.type}"><span class="finding-icon">${f.type==='error'?'!':f.type==='warning'?'△':'✓'}</span><div><strong>${escapeHtml(f.title)}</strong><p>${escapeHtml(f.detail)}</p></div></div>`).join('');$('output').textContent=generateWGSL(src);const enabled=!report.block;$('download').disabled=!enabled;$('downloadNote').textContent=enabled?'Best-effort ZIP. Review the compatibility report and TODO comments; unsupported Minecraft effects may be omitted.':report.webgpu?'WebGPU is required; this browser cannot export Bloxd packs.':'No source loaded.'}
function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function createPackManifest(name,sourceAuthor=''){const author=String(sourceAuthor||'').trim();return {apiVersion:5,name:name.trim(),author:author||'ShaderBridge',description:author?`Converted by ShaderBridge from a shader by ${author}. Original work remains credited to its creator; this is a best-effort conversion, not an official port.`:'Best-effort conversion from Minecraft GLSL by ShaderBridge. Original creator attribution was not available; add it before sharing if known.'}}
function validateGeneratedPack(manifest,wgsl){const errors=[];if(manifest.apiVersion!==5)errors.push('pack.json apiVersion must be numeric 5.');if(typeof manifest.name!=='string'||!manifest.name.trim())errors.push('pack.json name is required.');if(new TextEncoder().encode(JSON.stringify(manifest,null,2)).length>64*1024)errors.push('pack.json exceeds the 64 KB Bloxd limit.');if(new TextEncoder().encode(wgsl).length>256*1024)errors.push('pack.wgsl exceeds the 256 KB Bloxd source limit.');return errors}
function generateWGSL(src, report=currentReport){
 const effects=report?.effects||[];
 const todos=(report?.out||[]).filter(item=>item.type==='warning').map(item=>`// TODO [${item.title}]: ${item.detail.replace(/[\r\n]+/g,' ').slice(0,220)}`).join('\n');
 const operations=effects.map((effect,index)=>{
  if(effect.kind==='gamma')return `    out.colour = pow(max(out.colour, vec3f(0.0)), vec3f(${Number(effect.value.toFixed(4))}));`;
  if(effect.kind==='invert')return '    out.colour = vec3f(1.0) - out.colour;';
  if(effect.kind==='contrast')return `    out.colour = (out.colour - vec3f(${Number(effect.center.toFixed(4))})) * ${Number(effect.amount.toFixed(4))} + vec3f(${Number(effect.offset.toFixed(4))});`;
  if(effect.kind==='grayscale'||effect.kind==='saturation'){
   const weights=`vec3f(${effect.weights.map(x=>Number(x.toFixed(4))).join(', ')})`,luma=`packLuma${index}`;
   const finish=effect.kind==='grayscale'?`out.colour = vec3f(${luma});`:`out.colour = mix(vec3f(${luma}), out.colour, ${Number(effect.amount.toFixed(4))});`;
   return `    let ${luma} = dot(out.colour, ${weights});\n    ${finish}`;
  }
  const rgb=`vec3f(${effect.rgb.map(x=>Number(x.toFixed(4)).toString()).join(', ')})`;
  if(effect.kind==='set'&&effect.alpha!==null)return `    out.colour = ${rgb};\n#ifdef BLOXD_ALPHA\n    out.alpha = ${Number(effect.alpha.toFixed(4))};\n#endif`;
  return `    out.colour ${effect.kind==='multiply'?'*=':effect.kind==='add'?'+=':'='} ${rgb};`;
 }).join('\n');
 const adapted=report?.naga?.hooks||(report?.naga?.hook?{[report.naga.hook.target]:report.naga.hook}:{});const adaptedEntries=Object.values(adapted);const adaptedHelpers=adaptedEntries.map(item=>`// ${item.note}\n${item.helpers}`).join('\n\n');const surface=(name,arg='surface',useNaga=false,customOps=null)=>{const target=name.includes('Liquid')?'liquid':name.includes('Model')?'model':'terrain';const translated=adapted[target];const body=useNaga&&translated?translated.hook+(customOps?`\n${customOps}`:''):((customOps??operations)||'    // No recognized color operation; preserve Bloxd defaults.')+'\n    out.colour = clamp(out.colour, vec3f(0.0), vec3f(1.0));';return `fn ${name}(${arg}: BloxdSurfaceIn) -> BloxdSurface {\n    var out = bloxdDefaultSurface(${arg});\n${body}\n    return out;\n}`};
 const liquidTextureOps=report?.features?.water&&!report?.importedPack?'    // Read the current liquid atlas texel, including animated frames.\n    let liquidTexel = bloxdTexel(surface.textureId, fract(surface.uv), surface.mipLevel);\n    let textureDetail = clamp(length(liquidTexel.rgb - vec3f(0.5)) * 0.10, 0.0, 0.08);\n    out.colour = mix(out.colour, out.colour * vec3f(0.82, 0.94, 1.08), textureDetail);\n    let waterWorld = bloxdWorldPosition(surface.position);\n    let waveA = sin(waterWorld.x * 0.13 + waterWorld.z * 0.08 + bloxdSeconds() * 1.25);\n    let waveB = sin(waterWorld.x * -0.06 + waterWorld.z * 0.16 - bloxdSeconds() * 0.82);\n    let ripple = (waveA + waveB) * 0.5;\n    if (normalize(surface.normal).y >= 0.5) { out.colour *= 1.0 + ripple * 0.18; }\n#ifdef BLOXD_ALPHA\n    out.alpha = surface.alpha;\n#endif\n#ifdef BLOXD_SCENE_DEPTH\n    if (!surface.flags.emissive) {\n        let behind = bloxdOpaqueBehind();\n        let eye = bloxdEyePosition();\n        let topFace = normalize(surface.normal).y >= 0.5;\n        let through = behind.distance - distance(eye, surface.position);\n        let depth = select(through, surface.position.y - behind.position.y, topFace);\n        let thickness = select(3.0, max(depth, 0.0), behind.hit);\n        let absorption = 1.0 - exp(-thickness * 0.2);\n        let corner = surface.colour / vec3f(0.5, 0.5, 0.8);\n        let depthTint = mix(vec3f(0.2, 0.7, 0.72), vec3f(0.07, 0.2, 0.58), absorption) * corner;\n        let shore = select(0.0, 1.0 - smoothstep(0.15, 1.2, thickness), behind.hit);\n        let foamPattern = smoothstep(-0.15, 0.35, sin((waterWorld.x + waterWorld.z) * 0.16 + bloxdSeconds() * 1.2));\n        let foam = shore * foamPattern * 0.55;\n        out.colour = mix(out.colour, mix(depthTint, vec3f(0.78, 0.86, 0.82), foam), 0.85);\n#ifdef BLOXD_ALPHA\n        var waterAlpha = mix(0.45, 0.88, absorption);\n#ifdef BLOXD_STRICT\n        waterAlpha = max(waterAlpha, surface.alpha);\n#endif\n        out.alpha = clamp(mix(waterAlpha, 1.0, foam * 0.6), 0.0, 1.0);\n#endif\n    }\n#endif':null;
 const light=(name,useShadows=false)=>`fn ${name}(surface: BloxdSurface, light: BloxdLightIn) -> BloxdLight {\n    var out = bloxdDefaultLight(surface, light);\n${useShadows?'    // Closest native shadow equivalent: Bloxd computes real sun/moon occlusion.\n    let shadowFactor = bloxdShadow();\n    out.colour *= mix(vec3f(0.58, 0.62, 0.72), vec3f(1.0), shadowFactor);\n':''}    return out;\n}`;
 const vertex=(name)=>`fn ${name}(vertex: BloxdVertexIn) -> BloxdVertex {\n    return bloxdDefaultVertex(vertex);\n}`;
 const water=report?.features?.water&&!report?.importedPack?`fn pack_waterWaveNormal(p: vec3f, t: f32) -> vec3f {\n    let c1 = cos(p.x + t * 1.6);\n    let c2 = cos(p.z * 1.35 + t * 1.28);\n    let c3 = cos((p.x + p.z) * 0.70 - t * 1.76);\n    let dx = 0.50 * c1 + 0.105 * c3;\n    let dz = 0.4725 * c2 + 0.105 * c3;\n    return normalize(vec3f(-dx * 0.55, 1.0, -dz * 0.55));\n}\nfn bloxdLiquidLight(surface: BloxdSurface, light: BloxdLightIn) -> BloxdLight {\n    var out = bloxdDefaultLight(surface, light);\n    ${report?.features?.shadows?'let shadowFactor = bloxdShadow();\n    out.colour *= mix(vec3f(0.58, 0.62, 0.72), vec3f(1.0), shadowFactor);\n    ':''}let world = bloxdWorldPosition(light.position);\n    let viewDir = normalize(bloxdEyePosition() - light.position);\n    let baseN = normalize(light.normal);\n    let waveN = normalize(mix(baseN, pack_waterWaveNormal(world, bloxdSeconds()), clamp(baseN.y * 2.0, 0.0, 1.0)));\n    let facing = clamp(dot(baseN, viewDir), 0.0, 1.0);\n    let fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);\n    let reflectedSky = bloxdSky(reflect(-viewDir, waveN));\n    out.colour *= vec3f(0.88, 0.97, 1.04);\n    out.colour = mix(out.colour, reflectedSky, fresnel * 0.38);\n    let sunLength = length(bloxdSunDirection());\n    if (bloxdLit() && sunLength > 0.5) {\n        let sunDir = bloxdSunDirection() / sunLength;\n        let halfDir = normalize(viewDir + sunDir);\n        let glint = pow(max(dot(waveN, halfDir), 0.0), 96.0) * 0.45 * clamp(light.skyLight, 0.0, 1.0);\n        out.colour += vec3f(1.0, 0.97, 0.90) * glint;\n    }\n    return out;\n}`:light('bloxdLiquidLight');
 return `// Best-effort GLSL → Bloxd API v5 hook pack. Review all TODOs before use.\n// This pack emits every documented Bloxd render hook. Unsupported GLSL logic is not copied.\n// Mapped operations: ${effects.length}; cloud and water recipes are Bloxd-native approximations.\n${adaptedHelpers?`${adaptedHelpers}\n\n`:''}${todos}\n\n#ifndef BLOXD_STRICT\n${vertex('bloxdTerrainVertex')}\n\n${vertex('bloxdLiquidVertex')}\n\n${vertex('bloxdModelVertex')}\n#endif\n\n${surface('bloxdTerrainSurface','surface',Boolean(adapted.terrain))}\n\n${light('bloxdTerrainLight',report?.features?.shadows)}\n\n${surface('bloxdLiquidSurface','surface',Boolean(adapted.liquid),liquidTextureOps)}\n\n${water}\n\n${surface('bloxdModelSurface','surface',Boolean(adapted.model))}\n\n${light('bloxdModelLight',report?.features?.shadows)}\n\nconst packCloudCells = 8.0;\nconst packCloudThreshold = 0.68;\nfn bloxdCloudTexture(texel: vec2i) -> f32 {\n    let p = vec2f(texel) * (packCloudCells / 512.0);\n    let n = bloxdGradientNoise2dPeriodic(p, vec2f(packCloudCells), vec2i(0, 0));\n    return select(-1.0, 1.0, n.x > packCloudThreshold);\n}\n\nconst packCloudHeight = 96.0;\nconst packCloudScale = 16.0;\nfn bloxdSkyLight(sky: BloxdSkyIn) -> BloxdSky {\n    var out = bloxdDefaultSkyLight(sky);\n    if (sky.direction.y > 0.02) {\n        let cam = bloxdWorldPosition(bloxdEyePosition());\n        let t = (packCloudHeight - cam.y) / sky.direction.y;\n        let hit = cam.xz + sky.direction.xz * t;\n        let texel = vec2i(hit / packCloudScale);\n        if (bloxdCloudTexel(texel) > 0.0) {\n            bloxdSetCloudCover(0.95);\n            let nightAmount = clamp(sky.moonOpacity, 0.0, 1.0);\n            let dayCloud = vec3f(0.97, 0.97, 0.99);\n            let nightCloud = vec3f(0.20, 0.24, 0.34);\n            out.colour = mix(dayCloud, nightCloud, nightAmount * 0.88);\n        }\n    }\n    return out;\n}\n`;
}
function expandGlslIncludes(source,fileName,sources,stack=[],depth=0){
 if(depth>16)return {source:'',missing:['Include nesting exceeds 16 files.']};
 const missing=[];const directory=fileName.includes('/')?fileName.slice(0,fileName.lastIndexOf('/')+1):'';
 const expanded=source.replace(/^\s*#(?:include|moj_import)\s*[<"]([^>"]+)[>"]\s*;?\s*$/gm,(directive,requested)=>{
  const clean=requested.replace(/^\/+/, '').replace(/^lib:/,'');
  const candidates=[directory+clean,'shaders/'+clean,'shaders/lib/'+clean,clean];
  const found=sources.find(item=>candidates.includes(item.name)||item.name.endsWith('/'+clean));
  if(!found){missing.push(requested);return `// unresolved GLSL include: ${requested}`}
  if(stack.includes(found.name)){missing.push(`cyclic include ${found.name}`);return `// cyclic GLSL include: ${found.name}`}
  const nested=expandGlslIncludes(found.text,found.name,sources,[...stack,found.name],depth+1);missing.push(...nested.missing);return `\n// begin include ${found.name}\n${nested.source}\n// end include ${found.name}\n`;
 });
 return {source:expanded,missing};
}
function normalizeGlslForNaga(source,stage){
 let code=source.replace(/\/\*![\s\S]*?\*\//g,' ').replace(/#version\s+[^\n]+/i,'#version 450 core');
 if(!/^\s*#version/m.test(code))code='#version 450 core\n'+code;
 code=code.replace(/^\s*#extension\s+[^\n]+/gm,'');
 code=code.replace(/\btexture2D\s*\(/g,'texture(').replace(/\btextureCube\s*\(/g,'texture(');
 let location=0;
 const declaration=(qualifier)=>new RegExp(`(^|\\n)(\\s*)${qualifier}\\s+(\\w+)\\s+(\\w+)\\s*;`,'g');
 if(stage==='vertex'){
  code=code.replace(declaration('attribute'),(_m,prefix,indent,type,name)=>`${prefix}${indent}layout(location=${location++}) in ${type} ${name};`);
  code=code.replace(declaration('varying'),(_m,prefix,indent,type,name)=>`${prefix}${indent}layout(location=${location++}) out ${type} ${name};`);
 }else if(stage==='fragment'){
  code=code.replace(declaration('varying'),(_m,prefix,indent,type,name)=>`${prefix}${indent}layout(location=${location++}) in ${type} ${name};`);
  if(/\bgl_FragColor\b/.test(code)){
   code=code.replace(/\bgl_FragColor\b/g,'shaderBridgeFragColor');
   code=code.replace(/(#version[^\n]*\n)/,`$1layout(location=0) out vec4 shaderBridgeFragColor;\n`);
  }
  code=code.replace(/\bgl_FragData\s*\[\s*(\d+)\s*\]/g,(_match,index)=>`shaderBridgeFragData${index}`);
  const indices=[...source.matchAll(/\bgl_FragData\s*\[\s*(\d+)\s*\]/g)].map(match=>Number(match[1]));
  if(indices.length){const decl=[...new Set(indices)].sort((a,b)=>a-b).map(index=>`layout(location=${index}) out vec4 shaderBridgeFragData${index};`).join('\n');code=code.replace(/(#version[^\n]*\n)/,`$1${decl}\n`)}
  let outputLocation=0;code=code.replace(/(^|\n)(\s*)out\s+(?!vec4\s+shaderBridgeFragColor)(\w+)\s+(\w+)\s*;/g,(_m,prefix,indent,type,name)=>`${prefix}${indent}layout(location=${outputLocation++}) out ${type} ${name};`);
 }
 let binding=0;code=code.replace(/(^|\n)(\s*)uniform\s+(sampler\w+)\s+(\w+)\s*;/g,(_m,prefix,indent,type,name)=>`${prefix}${indent}layout(set=0,binding=${binding++}) uniform ${type} ${name};`);
 return code;
}
function classifyMinecraftPass(name){
 const path=String(name).replace(/\\/g,'/').toLowerCase();
 if(/(?:^|[/_.-])(composite|final|post|postprocess|deferred|shadow|gbuffers_shadow)(?:[/_.-]|$)/.test(path))return {target:null,kind:'screen-space',reason:'This is a composite, final, deferred, or shadow pass; Bloxd surface hooks do not expose the Minecraft framebuffer/depth pipeline.'};
 if(/(?:water|liquid)/.test(path))return {target:'liquid',kind:'surface',reason:'Mapped Minecraft water/liquid pass to bloxdLiquidSurface.'};
 if(/(?:entity|entities|hand|item|armor|armour)/.test(path))return {target:'model',kind:'surface',reason:'Mapped Minecraft entity/item pass to bloxdModelSurface.'};
 if(/(?:terrain|block|gbuffers)/.test(path))return {target:'terrain',kind:'surface',reason:'Mapped Minecraft terrain/block pass to bloxdTerrainSurface.'};
 return {target:null,kind:'unknown',reason:'Pass type could not be inferred safely from this file name; no automatic Bloxd hook mapping was made.'};
}
function adaptNagaFragmentToSurface(code,namespace='pack'){
 if(/@group\s*\(|@binding\s*\(|textureSample|textureLoad|sampler/.test(code))return null;
 const outputStruct=code.match(/struct\s+FragmentOutput\s*\{([\s\S]*?)\}/);
 const outputField=outputStruct?.[1].match(/@location\(0\)\s+(\w+)\s*:\s*vec4<f32>/)?.[1];
 if(!outputField||!new RegExp(`var<private>\\s+${outputField}\\s*:\\s*vec4<f32>`).test(code))return null;
 const entryStartMatch=code.match(/@fragment\s*fn\s+main\s*\(/);if(!entryStartMatch)return null;const paramsStart=entryStartMatch.index+entryStartMatch[0].length;let parenDepth=1,paramsEnd=-1;for(let i=paramsStart;i<code.length;i++){if(code[i]==='(')parenDepth++;else if(code[i]===')'&&--parenDepth===0){paramsEnd=i;break}}if(paramsEnd<0)return null;const params=code.slice(paramsStart,paramsEnd);const bodyStart=code.indexOf('{',paramsEnd);if(bodyStart<0)return null;let depth=0,entryEnd=-1;
 for(let i=bodyStart;i<code.length;i++){if(code[i]==='{')depth++;else if(code[i]==='}'&&--depth===0){entryEnd=i+1;break}}
 if(entryEnd<0)return null;
 const entryBody=code.slice(bodyStart+1,entryEnd-1);
 const helper=entryBody.match(/\b([A-Za-z_]\w*)\s*\(\s*\)\s*;/)?.[1];if(!helper)return null;
 const inputBindings=[...params.matchAll(/@location\((\d+)\)\s+(\w+)\s*:\s*(vec[234]<f32>)/g)];
 const assignments=[...entryBody.matchAll(/\b([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\s*;/g)];
 const init=[];
 for(const assignment of assignments){const [,privateName,inputName]=assignment;const input=inputBindings.find(item=>item[2]===inputName);if(!input)continue;
  if(input[3]==='vec2<f32>')init.push(`    ${privateName} = ${input[1]==='0'?'surface.uv':'surface.uv'};`);
  else if(input[3]==='vec3<f32>'&&/normal/i.test(inputName))init.push(`    ${privateName} = surface.normal;`);
  else if(input[3]==='vec3<f32>'&&/position/i.test(inputName))init.push(`    ${privateName} = surface.position;`);
  else return null;
 }
 let helpers=code.replace(outputStruct[0],'').replace(code.slice(entryStartMatch.index,entryEnd),'').trim();
 if(!helpers.includes(`fn ${helper}(`))return null;
 const hook=`    ${init.join('\n    ')}${init.length?'\n':''}    ${helper}();\n    out.colour = clamp(${outputField}.rgb, vec3f(0.0), vec3f(1.0));\n#ifdef BLOXD_ALPHA\n    out.alpha = ${outputField}.a;\n#endif`;
 const symbols=new Map();for(const match of helpers.matchAll(/\b(?:fn|struct|alias|const|var<private>)\s+([A-Za-z_]\w*)/g))symbols.set(match[1],`${namespace}_${match[1]}`);
 const rename=text=>{for(const [from,to] of symbols)text=text.replace(new RegExp(`\\b${from}\\b`,'g'),to);return text};
 helpers=rename(helpers);const renamedHook=rename(hook);
 return {helpers,helper:symbols.get(helper)||helper,outputField:symbols.get(outputField)||outputField,initializers:init.join('\n'),hook:renamedHook};
}

async function convertWithNaga(src){
 const bridge=window.ShaderBridgeNaga;if(!bridge)throw new Error('The Naga WASM converter did not load.');
 await bridge.ready;
 const candidates=importedPackInfo?.sources?.length?importedPackInfo.sources:[{name:'pasted.glsl',text:src}];
 const audit=candidates.map(item=>({name:item.name,bytes:new TextEncoder().encode(item.text).length,hasMain:/\bvoid\s+main\s*\(/.test(item.text),includes:[...item.text.matchAll(/^\s*#\s*include\s+["<]([^">]+)[">]/gm)].map(match=>match[1]),pass:classifyMinecraftPass(item.name),features:{texture:/\b(?:texture2D|texture|texelFetch)\s*\(/.test(item.text),uniform:/\buniform\b/.test(item.text),screen:/\b(?:gl_FragCoord|gl_FragDepth)\b/.test(item.text),vertex:/\b(?:gl_Position|gl_VertexID)\b/.test(item.text)},featureMap:classifyShaderFeatures(item.text,item.name)}));
 const entries=candidates.filter(item=>/\bvoid\s+main\s*\(/.test(item.text));
 const output=[];const limit=512;
 for(const item of entries.slice(0,limit)){
  const ext=item.name.toLowerCase().split('.').pop();
  const stage=['vsh','vert','vs'].includes(ext)?'vertex':['csh','comp','compute'].includes(ext)?'compute':['fsh','frag','fs'].includes(ext)?'fragment':(/\bgl_Position\b/.test(item.text)?'vertex':'fragment');
  const expanded=expandGlslIncludes(item.text,item.name,candidates,[item.name]);
  const normalized=normalizeGlslForNaga(expanded.source,stage);
  try{const code=bridge.translate(normalized,stage);const pass=classifyMinecraftPass(item.name);const hook=stage==='fragment'&&pass.target?adaptNagaFragmentToSurface(code,`pack_${pass.target}`):null;output.push({name:item.name,stage,code,hook,pass,missing:expanded.missing})}
  catch(error){output.push({name:item.name,stage,error:error.message||String(error),missing:expanded.missing})}
 }
 const skipped=Math.max(0,entries.length-limit);const fragmentStages=output.filter(item=>item.code&&item.stage==='fragment'&&item.hook&&item.pass?.target);const hooks={};for(const target of ['terrain','liquid','model']){const selected=fragmentStages.find(item=>item.pass.target===target);if(selected)hooks[target]={...selected.hook,target,note:`Adapted ${selected.name} into the Bloxd ${target} surface hook. Shader resources and Minecraft render-target semantics are not automatically interchangeable.`}}
 const hook=hooks.terrain||hooks.liquid||hooks.model||null;
 return {results:output,audit,filesScanned:audit.length,skipped,total:entries.length,limit,hooks,hook};
}
$('convert').addEventListener('click',async()=>{const src=source.value,button=$('convert');button.disabled=true;button.querySelector('span').textContent='Translating…';try{const report=analyze(src);report.naga=await convertWithNaga(src);if(report.importedPack&&report.features.water&&!report.naga.hooks?.liquid)report.out.push(addFinding('warning','Water pass not hook-adapted','This pack’s water pass uses resources or logic that could not be safely translated into a Bloxd liquid hook. No generic replacement water effect was injected; inspect the stage audit and WGSL output.'));const passNotes=report.naga.results.filter(item=>item.pass).map(item=>`${item.name}: ${item.pass.reason}`);if(passNotes.length)report.out.push(addFinding('warning','Minecraft pass mapping',passNotes.join(' ')));const audited=report.naga.audit||[],entryCount=audited.filter(item=>item.hasMain).length,includeCount=audited.reduce((sum,item)=>sum+item.includes.length,0),resourceCount=audited.filter(item=>item.features.texture||item.features.uniform||item.features.screen).length,featureItems=audited.flatMap(item=>item.featureMap||[]),noEquivalent=featureItems.filter(item=>item.status==='no-direct-equivalent').length;report.out.push(addFinding(resourceCount||noEquivalent?'warning':'success','Shader files scanned',`Inspected ${audited.length} shader files (${entryCount} entry points, ${includeCount} include references). Feature inventory: ${featureItems.length} file-level findings; ${resourceCount} files use textures, uniforms, or screen/depth inputs and ${noEquivalent} findings have no direct Bloxd hook equivalent. Per-file mappings and evidence are in source-audit.json.`));const successes=report.naga.results.filter(item=>item.code).length,failures=report.naga.results.length-successes;if(successes)report.out.push(addFinding('success','GLSL translated to WGSL',`Naga converted ${successes} shader stage${successes===1?'':'s'} to generic WGSL. A simple fragment entry point may also be adapted into a surface hook when safe.`));for(const adaptedHook of Object.values(report.naga.hooks||{}))report.out.push(addFinding('success',`Fragment adapted to ${adaptedHook.target} hook`,adaptedHook.note));if(failures)report.out.push(addFinding('warning','Some GLSL stages could not be parsed',`${failures} stage${failures===1?'':'s'} failed Naga parsing. See the WGSL conversion panel for compiler diagnostics.`));if(!report.naga.total)report.out.push(addFinding('warning','No GLSL main entry point found','The shader source has no standalone void main() entry point for Naga to translate.'));if(report.naga.skipped)report.out.push(addFinding('warning','Stage limit reached',`${report.naga.skipped} additional entry points were not processed; limit is ${report.naga.limit}.`));render(report,src)}catch(error){const report=analyze(src);report.out.push(addFinding('warning','Naga conversion unavailable',error.message||String(error)));report.naga={results:[],total:0};render(report,src)}finally{button.disabled=false;button.querySelector('span').textContent='Analyze & convert'}});
$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('output').textContent);$('copy').textContent='Copied!';setTimeout(()=>$('copy').textContent='Copy',1200)}catch{$('copy').textContent='Select text';setTimeout(()=>$('copy').textContent='Copy',1500)}});
$('download').addEventListener('click',async()=>{if(!currentReport||currentReport.block)return;if(!window.JSZip){$('downloadNote').textContent='ZIP library did not load. Check your connection and reload.';return}const zip=new JSZip(),name=($('shaderName').value.trim()||'Converted Shader').slice(0,48),manifest=createPackManifest(name,importedPackInfo?.author),wgsl=$('output').textContent;const validation=validateGeneratedPack(manifest,wgsl);if(validation.length){$('downloadNote').textContent=validation.join(' ');return}zip.file('pack.json',JSON.stringify(manifest,null,2));zip.file('pack.wgsl',wgsl);const blob=await zip.generateAsync({type:'blob'});if(blob.size>32*1024*1024){$('downloadNote').textContent='Generated ZIP exceeds Bloxd’s 32 MB limit.';return}const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'bloxd-pack'}.zip`;a.click();URL.revokeObjectURL(a.href)});

// Modrinth catalog: uses the public v2 API and imports the selected version ZIP locally.
const modrinthState={offset:0,limit:12,query:'',index:'downloads',busy:false};
const modrinthStatus=$('modrinthStatus'),modrinthResults=$('modrinthResults'),modrinthMore=$('modrinthMore');
function formatDownloads(value){if(!Number.isFinite(value))return '';return Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(value)+' downloads'}
async function searchModrinth(append=false){
 if(modrinthState.busy)return;modrinthState.busy=true;const button=$('modrinthSearch');button.disabled=true;
 if(!append){modrinthState.offset=0;modrinthResults.replaceChildren();modrinthStatus.textContent='Searching Modrinth shader packs…'}else modrinthStatus.textContent='Loading more shader packs…';
 const facets=JSON.stringify([['project_type:shader']]);const params=new URLSearchParams({query:modrinthState.query,facets,index:modrinthState.index,offset:String(modrinthState.offset),limit:String(modrinthState.limit)});
 try{
  const response=await fetch(`https://api.modrinth.com/v2/search?${params}`,{headers:{'Accept':'application/json'}});
  if(!response.ok)throw new Error(`Modrinth returned HTTP ${response.status}.`);
  const data=await response.json();if(!Array.isArray(data.hits))throw new Error('Unexpected response from Modrinth.');
  if(!append)modrinthResults.replaceChildren();
  for(const hit of data.hits){
   const projectUrl=`https://modrinth.com/shader/${encodeURIComponent(hit.slug)}`;
   const icon=hit.icon_url?`<img class="mod-icon" src="${escapeHtml(hit.icon_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:'<span class="mod-icon" aria-hidden="true"></span>';
   const card=document.createElement('article');card.className='mod-card';
   card.innerHTML=`${icon}<div class="mod-card-content"><div class="mod-card-title"><strong title="${escapeHtml(hit.title||'Untitled shader')}">${escapeHtml(hit.title||'Untitled shader')}</strong><span class="mod-downloads">${escapeHtml(formatDownloads(hit.downloads))}</span></div><p>${escapeHtml(hit.description||'No description provided.')}</p><div class="mod-card-foot"><a href="${projectUrl}" target="_blank" rel="noreferrer">View project ↗</a><button class="mod-import" type="button" data-project="${escapeHtml(hit.project_id)}" data-slug="${escapeHtml(hit.slug)}" data-author="${escapeHtml(hit.author||'')}">Import latest ZIP</button></div></div>`;
   modrinthResults.append(card);
  }
  modrinthState.offset+=data.hits.length;modrinthMore.hidden=modrinthState.offset>=data.total||data.hits.length===0;
  modrinthStatus.textContent=data.total?`Showing ${Math.min(modrinthState.offset,data.total).toLocaleString()} of ${data.total.toLocaleString()} shader packs on Modrinth.`:'No shader packs matched. Try a broader search.';
 }catch(error){modrinthStatus.textContent=`Could not load Modrinth: ${error.message} You can still upload a ZIP below.`;modrinthMore.hidden=true}
 finally{modrinthState.busy=false;button.disabled=false}
}
$('modrinthForm').addEventListener('submit',event=>{event.preventDefault();modrinthState.query=$('modrinthQuery').value.trim();modrinthState.index=$('modrinthSort').value;searchModrinth(false)});
$('modrinthMore').addEventListener('click',()=>searchModrinth(true));
modrinthResults.addEventListener('click',async event=>{
 const button=event.target.closest('.mod-import');if(!button||button.disabled)return;
 const projectId=button.dataset.project,slug=button.dataset.slug,sourceAuthor=button.dataset.author||'';button.disabled=true;button.textContent='Fetching version…';modrinthStatus.textContent=`Getting the latest ${slug} release from Modrinth…`;
 try{
  const response=await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version`,{headers:{'Accept':'application/json'}});if(!response.ok)throw new Error(`Could not read project versions (HTTP ${response.status}).`);
  const versions=await response.json();if(!Array.isArray(versions)||!versions.length)throw new Error('This project has no downloadable versions.');
  const version=versions.find(item=>item.files?.some(file=>file.primary))||versions[0];const file=version.files?.find(item=>item.primary)||version.files?.[0];if(!file?.url)throw new Error('No downloadable file was listed for the latest version.');
  const downloadUrl=new URL(file.url);if(downloadUrl.protocol!=='https:'||downloadUrl.hostname!=='cdn.modrinth.com')throw new Error('Modrinth returned an unexpected download host; download the file from the project page instead.');
  button.textContent='Downloading ZIP…';const download=await fetch(downloadUrl.href);if(!download.ok)throw new Error(`Download failed (HTTP ${download.status}).`);
  const blob=await download.blob();if(blob.size>32*1024*1024)throw new Error('This version ZIP exceeds the converter’s 32 MB import limit.');
  const filename=(file.filename||`${slug}-${version.version_number}.zip`).replace(/[\\/]/g,'_');const zipFile=new File([blob],filename,{type:'application/zip'});
  if(await loadFile(zipFile)){if(importedPackInfo&&sourceAuthor)importedPackInfo.author=sourceAuthor;$('convert').click();if(isBrowsePage)document.body.classList.add('browse-imported');modrinthStatus.textContent=`Imported ${slug} ${version.version_number}. Review the report before exporting.`;window.scrollTo({top:$('workspaceAnchor')?.offsetTop||$('source').offsetTop,behavior:'smooth'})}
 }catch(error){modrinthStatus.textContent=`Could not import ${slug}: ${error.message}`}
 finally{button.disabled=false;button.textContent='Import latest ZIP'}
});
searchModrinth(false);

$('copyNaga').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('nagaOutput').textContent);$('copyNaga').textContent='Copied!';setTimeout(()=>$('copyNaga').textContent='Copy WGSL',1200)}catch{$('copyNaga').textContent='Clipboard unavailable'}});
$('downloadNaga').addEventListener('click',async()=>{const items=currentReport?.naga?.results?.filter(item=>item.code)||[];if(!items.length||!window.JSZip)return;const zip=new JSZip(),used=new Set();for(const item of items){let path=item.name.replace(/\\/g,'/').replace(/^\/+|\.\./g,'').replace(/\.(glsl|fsh|vsh|frag|vert|comp|csh)$/i,'')+'.wgsl';if(!path||path.startsWith('.'))path=`stage-${used.size+1}.wgsl`;let target=`converted/${path}`;if(used.has(target))target=`converted/${used.size+1}-${path.split('/').pop()}`;used.add(target);zip.file(target,item.code)}zip.file('source-audit.json',JSON.stringify({files:currentReport?.naga?.audit||[],stages:(currentReport?.naga?.results||[]).map(item=>({name:item.name,stage:item.stage,pass:item.pass||null,translated:!!item.code,error:item.error||null,missingIncludes:item.missing||[]}))},null,2));zip.file('README.txt','Generic GLSL-to-WGSL stage output generated by Naga. source-audit.json lists every imported shader source file and every attempted entry point, including failures and unresolved includes. These files are not Bloxd hooks or a ready-to-load Bloxd shader pack. Adapt each stage’s bindings, uniforms, and render behavior to Bloxd before loading.');const blob=await zip.generateAsync({type:'blob'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='translated-wgsl-stages.zip';link.click();URL.revokeObjectURL(link.href)});

// Expose the deterministic conversion core for lightweight tests and future integrations.
window.ShaderBridge = Object.freeze({ analyze, detectTint, detectEffects, generateWGSL, createPackManifest, validateGeneratedPack, normalizeGlslForNaga, expandGlslIncludes, adaptNagaFragmentToSurface, classifyMinecraftPass, detectPackEffects, classifyShaderFeatures });
