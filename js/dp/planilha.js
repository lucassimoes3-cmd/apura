// leitura simples de planilha (.xlsx: primeira aba; ou .csv) — devolve linhas de texto
import { lerZip } from '../fiscal/leitura.js';
import { lerXls, ehXls } from './xls.js';
const txt = (b) => new TextDecoder().decode(b);
const colIdx = (ref) => { const l = ref.replace(/\d+/g, ''); let n = 0; for (const c of l) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };
const xmlDec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
export async function lerPlanilha(file, { vazias = false } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ehXls(bytes)) { const l = lerXls(bytes); return vazias ? l : l.filter((r) => r.some((x) => String(x).trim())); }
  if (/\.csv$/i.test(file.name) || bytes[0] !== 0x50) {
    let t = new TextDecoder('utf-8').decode(bytes); if (t.includes('�')) t = new TextDecoder('latin1').decode(bytes);
    const sep = (t.split('\n')[0].match(/;/g) || []).length >= (t.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    return t.split(/\r?\n/).filter((l, i, a) => (vazias ? i < a.length - 1 || l.trim() : l.trim())).map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '').trim()));
  }
  const arqs = await lerZip(bytes); const get = (n) => arqs.find((a) => a.nome === n);
  const ss = get('xl/sharedStrings.xml'); const strings = ss ? [...txt(ss.bytes).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlDec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''))) : [];
  const sh = get('xl/worksheets/sheet1.xml') || arqs.find((a) => /^xl\/worksheets\/sheet\d+\.xml$/.test(a.nome));
  if (!sh) throw new Error('Planilha sem abas.');
  const linhas = [];
  for (const m of txt(sh.bytes).matchAll(/<row([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rn = Number((m[1].match(/r="(\d+)"/) || [])[1] || 0); if (vazias && rn) while (linhas.length < rn - 1) linhas.push([]);
    const l = [];
    for (const c of m[2].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = c[1]; const ref = (at.match(/r="([A-Z]+\d+)"/) || [])[1]; const tp = (at.match(/t="(\w+)"/) || [])[1];
      const v = ((c[2] || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1]; const is = ((c[2] || '').match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
      const val = tp === 's' ? strings[Number(v)] ?? '' : tp === 'inlineStr' ? xmlDec(is || '') : v !== undefined ? xmlDec(v) : '';
      if (ref) l[colIdx(ref)] = val; else l.push(val);
    }
    linhas.push(Array.from(l, (x) => x ?? ''));
  }
  return vazias ? linhas : linhas.filter((l) => l.some((x) => String(x).trim()));
}
// data da planilha: dd/mm/aaaa, aaaa-mm-dd ou número de série do Excel
export function dataPlanilha(v) {
  const s = String(v || '').trim(); if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{4,5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5); return d.toISOString().slice(0, 10); }
  return '';
}
export const numPlanilha = (v) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '')) : Number(s.replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
