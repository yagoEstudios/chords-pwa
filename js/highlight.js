// Colores del editor: el .txt -> HTML, línea a línea, con las mismas reglas que parseTxt (core.js).
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const tag = (cls, s) => s ? `<span class="${cls}">${esc(s)}</span>` : '';

function chord(s) {
  if (/^([%n]|nan)$/.test(s)) return tag('sep', s);              // repetir compás o hueco
  const [, marks, root = '', type, bass = ''] = /^([QfU]*)([A-G][b#]*)?([^/]*)(\/.*)?$/.exec(s);
  return tag('mark', marks) + tag('root', root) + (root ? tag('type', type) : esc(type)) + tag('bass', bass);
}

function line(s) {
  let m = /^(\s*=\s*(?:\d+\.(?=\s|$))?)(.*?)(\s*[xX]\s*\d+\s*)?$/.exec(s);
  if (m) return tag('mark', m[1]) + tag('root', m[2]) + tag('mark', m[3]);
  m = /^(\s*[\p{L}\p{N}_]+)(\s*=)(.*)$/u.exec(s);
  if (m) return tag('key', m[1]) + tag('sep', m[2]) + esc(m[3]);
  return s.split(/(\s+|_)/).map((p, i) => i % 2 ? tag('sep', p) : chord(p)).join('');
}

// el salto final hace que la última línea vacía también ocupe sitio
export const highlight = text => text.split('\n').map(line).join('\n') + '\n';
