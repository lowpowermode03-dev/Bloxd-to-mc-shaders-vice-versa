import { basicSetup, EditorView } from 'codemirror';
import { StreamLanguage, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { openSearchPanel } from '@codemirror/search';

const keywords = new Set(['void','uniform','attribute','varying','in','out','layout','const','if','else','for','while','return','discard','struct','precision','highp','mediump','lowp','true','false','fn','var','let','override','loop','break','continue','switch','case','default','select','enable','diagnostic']);
const types = new Set(['float','int','uint','bool','double','vec2','vec3','vec4','ivec2','ivec3','ivec4','uvec2','uvec3','uvec4','mat2','mat3','mat4','sampler2D','samplerCube','texture_2d','sampler','f32','i32','u32','vec2f','vec3f','vec4f','vec2i','vec3i','vec4i','BloxdSurface','BloxdSurfaceIn','BloxdLight','BloxdLightIn','BloxdVertex','BloxdVertexIn','BloxdSky','BloxdSkyIn']);
const shaderMode = {
  startState: () => ({ blockComment: false }),
  token(stream, state) {
    if (state.blockComment) { if (stream.skipTo('*/')) { stream.match('*/'); state.blockComment = false; } else stream.skipToEnd(); return 'comment'; }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) { stream.skipToEnd(); return 'comment'; }
    if (stream.match('/*')) { state.blockComment = true; if (stream.skipTo('*/')) { stream.match('*/'); state.blockComment = false; } else stream.skipToEnd(); return 'comment'; }
    if (stream.match(/^#\s*\w+/)) { stream.skipToEnd(); return 'meta'; }
    if (stream.match(/^"(?:[^"\\]|\\.)*"|^'(?:[^'\\]|\\.)*'/)) return 'string';
    if (stream.match(/^(?:0x[\da-f]+|\d+(?:\.\d*)?(?:e[+-]?\d+)?)[fui]?/i)) return 'number';
    if (stream.match(/^[A-Za-z_]\w*/)) { const word = stream.current(); return keywords.has(word) ? 'keyword' : types.has(word) ? 'typeName' : null; }
    if (stream.match(/^(?:==|!=|<=|>=|\+\+|--|&&|\|\||\+=|-=|\*=|\/=|<<|>>)/)) return 'operator';
    stream.next(); return null;
  },
};
const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: '#101720', color: '#e0e8f0', fontSize: '12px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: '#151e28', color: '#718091', border: 'none' },
  '.cm-activeLineGutter': { backgroundColor: '#202c39', color: '#d6e0e9' },
  '.cm-activeLine': { backgroundColor: '#1a2530' },
  '.cm-selectionBackground': { backgroundColor: '#214642 !important' },
  '.cm-cursor': { borderLeftColor: '#67d5c2' },
  '.cm-searchMatch': { backgroundColor: '#5c4b2c' },
  '.cm-searchMatch-selected': { backgroundColor: '#866a33' },
}, { dark: true });
const colors = syntaxHighlighting(HighlightStyle.define([
  { tag: tags.keyword, color: '#d38eff' }, { tag: tags.typeName, color: '#79c8ff' },
  { tag: tags.comment, color: '#788695', fontStyle: 'italic' }, { tag: tags.string, color: '#c3da8d' },
  { tag: tags.number, color: '#e8b878' }, { tag: tags.operator, color: '#8ed9d1' }, { tag: tags.meta, color: '#e2a7be' },
]));

const textarea = document.getElementById('source');
const mount = document.getElementById('codeEditor');
if (textarea && mount) {
  textarea.hidden = true;
  const view = new EditorView({
    doc: textarea.value,
    extensions: [basicSetup, StreamLanguage.define(shaderMode), colors, theme, EditorView.lineWrapping, EditorView.updateListener.of(update => {
      if (!update.docChanged) return;
      textarea.value = update.state.doc.toString();
      window.ShaderBridgeEditor.syncing = true;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      window.ShaderBridgeEditor.syncing = false;
    })],
    parent: mount,
  });
  const history = [];
  window.ShaderBridgeEditor = {
    syncing: false,
    getValue: () => view.state.doc.toString(),
    setValue(value) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value || '' } }); },
    focus: () => view.focus(),
    openSearch: () => openSearchPanel(view),
    saveSnapshot(label) {
      const value = view.state.doc.toString(); if (!value.trim()) return;
      history.unshift({ label: label || new Date().toLocaleTimeString(), value, time: Date.now() });
      history.splice(15);
      renderHistory();
    },
    restoreSnapshot(index) { if (history[index]) this.setValue(history[index].value); },
  };
  function renderHistory() {
    const select = document.getElementById('historySelect'); if (!select) return;
    select.replaceChildren(new Option('Recent edits', ''));
    history.forEach((entry, index) => select.add(new Option(`${entry.label} · ${new Date(entry.time).toLocaleTimeString()}`, String(index))));
  }
  document.getElementById('findReplace')?.addEventListener('click', () => openSearchPanel(view));
  document.getElementById('saveSnapshot')?.addEventListener('click', () => window.ShaderBridgeEditor.saveSnapshot(document.getElementById('shaderName')?.value));
  document.getElementById('historySelect')?.addEventListener('change', event => { if (event.target.value !== '') window.ShaderBridgeEditor.restoreSnapshot(Number(event.target.value)); event.target.value = ''; });
  document.getElementById('resetSource')?.addEventListener('click', () => { window.ShaderBridgeEditor.setValue(''); view.focus(); });
  document.getElementById('copySource')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(view.state.doc.toString()); } catch { view.focus(); } });
  document.getElementById('downloadSource')?.addEventListener('click', () => { const blob = new Blob([view.state.doc.toString()], { type: 'text/plain' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = /WGSL/i.test(document.getElementById('fileHint')?.textContent || '') ? 'shader-source.wgsl' : 'shader-source.glsl'; link.click(); URL.revokeObjectURL(link.href); });
  textarea.addEventListener('change', () => { if (textarea.value !== view.state.doc.toString()) window.ShaderBridgeEditor.setValue(textarea.value); });
}
