// apura. — Excel 97-2003 (.xls, BIFF8): leitura da primeira aba e geração de uma planilha simples
// (valores, textos, números com 2 casas, datas, larguras e negrito) — o formato que o Domínio importa.

// ------------------------------------------------------------------ leitura
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const f64 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true);
export const ehXls = (b) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

function streamCfb(b, nomes) {
  const ss = 1 << u16(b, 0x1e); const mss = 1 << u16(b, 0x20);
  const sec = (i) => 512 + i * ss;
  // FAT (via DIFAT)
  const difat = []; for (let i = 0; i < 109; i++) { const v = u32(b, 0x4c + i * 4); if (v < 0xfffffffa) difat.push(v); }
  let dsec = u32(b, 0x44); let nd = u32(b, 0x48);
  while (nd-- > 0 && dsec < 0xfffffffa) { for (let i = 0; i < ss / 4 - 1; i++) { const v = u32(b, sec(dsec) + i * 4); if (v < 0xfffffffa) difat.push(v); } dsec = u32(b, sec(dsec) + ss - 4); }
  const fat = []; for (const s of difat) for (let i = 0; i < ss / 4; i++) fat.push(u32(b, sec(s) + i * 4));
  const cadeia = (ini) => { const l = []; let s = ini; let g = 0; while (s < 0xfffffffa && g++ < 1e6) { l.push(s); s = fat[s]; } return l; };
  const ler = (ini, tam) => { const out = new Uint8Array(tam); let p = 0; for (const s of cadeia(ini)) { const n = Math.min(ss, tam - p); if (n <= 0) break; out.set(b.subarray(sec(s), sec(s) + n), p); p += n; } return out; };
  const dir = []; for (const s of cadeia(u32(b, 0x30))) for (let i = 0; i < ss / 128; i++) {
    const o = sec(s) + i * 128; const nl = u16(b, o + 0x40);
    const nome = nl > 2 ? new TextDecoder('utf-16le').decode(b.subarray(o, o + nl - 2)) : '';
    dir.push({ nome, tipo: b[o + 0x42], ini: u32(b, o + 0x74), tam: u32(b, o + 0x78) });
  }
  const ent = dir.find((d) => d.tipo === 2 && nomes.includes(d.nome)); if (!ent) throw new Error('Arquivo .xls sem a planilha (stream Workbook).');
  if (ent.tam >= u32(b, 0x38)) return ler(ent.ini, ent.tam);
  // mini stream
  const root = dir.find((d) => d.tipo === 5); const mini = ler(root.ini, root.tam);
  const mfat = []; { const ms = u32(b, 0x3c); if (ms < 0xfffffffa) for (const s of cadeia(ms)) for (let i = 0; i < ss / 4; i++) mfat.push(u32(b, sec(s) + i * 4)); }
  const out = new Uint8Array(ent.tam); let p = 0; let s = ent.ini;
  while (s < 0xfffffffa && p < ent.tam) { const n = Math.min(mss, ent.tam - p); out.set(mini.subarray(s * mss, s * mss + n), p); p += n; s = mfat[s]; }
  return out;
}

function lerRegistros(w) {
  const regs = []; let o = 0;
  while (o + 4 <= w.length) { const id = u16(w, o); const len = u16(w, o + 2); regs.push({ id, o: o + 4, len, pos: o }); o += 4 + len; if (id === 0 && len === 0 && o > 16) break; }
  return regs;
}
// lê XLUnicodeString que pode atravessar registros CONTINUE (SST)
function leitorContinuo(w, partes) {
  let pi = 0; let o = partes[0].o;
  const fimParte = () => partes[pi].o + partes[pi].len;
  const avanca = () => { if (o >= fimParte() && pi < partes.length - 1) { pi++; o = partes[pi].o; return true; } return false; };
  const byte = () => { avanca(); return w[o++]; };
  const uint16 = () => byte() | (byte() << 8);
  const uint32 = () => (uint16() | (uint16() << 16)) >>> 0;
  const pular = (n) => { while (n > 0) { avanca(); const k = Math.min(n, fimParte() - o); o += k; n -= k; } };
  const string = () => {
    const cch = uint16(); let fl = byte(); let runs = 0; let ext = 0;
    if (fl & 8) runs = uint16(); if (fl & 4) ext = uint32();
    let s = ''; let lidos = 0;
    while (lidos < cch) {
      if (o >= fimParte()) { avanca(); fl = w[o++]; } // novo grbit no início do CONTINUE
      const alto = fl & 1; const cabe = Math.floor((fimParte() - o) / (alto ? 2 : 1)); const n = Math.min(cch - lidos, cabe);
      if (alto) s += new TextDecoder('utf-16le').decode(w.subarray(o, o + n * 2)); else s += String.fromCharCode(...w.subarray(o, o + n));
      o += n * (alto ? 2 : 1); lidos += n;
      if (n === 0 && cabe === 0 && !avanca()) break;
    }
    pular(runs * 4 + ext);
    return s;
  };
  return { uint32, string };
}
const strSimples = (w, o) => { const cch = u16(w, o); const fl = w[o + 2]; return fl & 1 ? new TextDecoder('utf-16le').decode(w.subarray(o + 3, o + 3 + cch * 2)) : String.fromCharCode(...w.subarray(o + 3, o + 3 + cch)); };
const rk = (v) => { let n; if (v & 2) n = v >> 2; else { const buf = new DataView(new ArrayBuffer(8)); buf.setUint32(4, v & 0xfffffffc, true); n = buf.getFloat64(0, true); } return v & 1 ? n / 100 : n; };
const DATAS_FIXAS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const ehFormatoData = (f) => { const s = String(f || '').replace(/"[^"]*"|\[[^\]]*\]/g, ''); return /[dy]/i.test(s) && !/[#0]/.test(s.replace(/[dmyhs]/gi, '')); };
const serialParaData = (n) => { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n * 864e5)); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
const numTexto = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1e6) / 1e6));

/** Linhas (texto) da primeira aba de um .xls. Datas saem dd/mm/aaaa; números sem ".0". */
export function lerXls(bytes) {
  const w = streamCfb(bytes, ['Workbook', 'Book']);
  const regs = lerRegistros(w);
  const sst = []; const xfs = []; const fmts = {}; const abas = [];
  let i = 0;
  for (; i < regs.length; i++) {
    const r = regs[i];
    if (r.id === 0x00fc) { const partes = [r]; for (let j = i + 1; j < regs.length && regs[j].id === 0x003c; j++) partes.push(regs[j]); const L = leitorContinuo(w, partes); L.uint32(); const n = L.uint32(); for (let k = 0; k < n; k++) sst.push(L.string()); }
    else if (r.id === 0x041e) fmts[u16(w, r.o)] = strSimples(w, r.o + 2);
    else if (r.id === 0x00e0) xfs.push(u16(w, r.o + 2));
    else if (r.id === 0x0085) { if (w[r.o + 5] === 0) abas.push(u32(w, r.o)); }
    else if (r.id === 0x000a) break;
  }
  const ehData = (ixf) => { const f = xfs[ixf]; return DATAS_FIXAS.has(f) || (f >= 164 && ehFormatoData(fmts[f])); };
  const ini = abas.length ? regs.findIndex((r) => r.pos === abas[0]) : i + 1;
  const linhas = [];
  const pos = (r, c, v) => { while (linhas.length <= r) linhas.push([]); const l = linhas[r]; while (l.length < c) l.push(''); l[c] = v; };
  const num = (r, c, xf, n) => pos(r, c, ehData(xf) ? serialParaData(n) : numTexto(n));
  let ultimaFormula = null;
  for (let k = ini + 1; k < regs.length; k++) {
    const r = regs[k]; const o = r.o;
    if (r.id === 0x000a) break;
    if (r.id === 0x00fd) pos(u16(w, o), u16(w, o + 2), sst[u32(w, o + 6)] ?? '');
    else if (r.id === 0x0204) pos(u16(w, o), u16(w, o + 2), strSimples(w, o + 6));
    else if (r.id === 0x0203) num(u16(w, o), u16(w, o + 2), u16(w, o + 4), f64(w, o + 6));
    else if (r.id === 0x027e) num(u16(w, o), u16(w, o + 2), u16(w, o + 4), rk(u32(w, o + 6)));
    else if (r.id === 0x00bd) { const row = u16(w, o); let c = u16(w, o + 2); for (let p = o + 4; p + 6 <= o + r.len - 2; p += 6) num(row, c++, u16(w, p), rk(u32(w, p + 2))); }
    else if (r.id === 0x0006) { const row = u16(w, o); const c = u16(w, o + 2); if (u16(w, o + 12) === 0xffff) { if (w[o + 6] === 0) ultimaFormula = [row, c]; else if (w[o + 6] === 1) pos(row, c, w[o + 8] ? 'VERDADEIRO' : 'FALSO'); } else num(row, c, u16(w, o + 4), f64(w, o + 6)); }
    else if (r.id === 0x0207 && ultimaFormula) { pos(ultimaFormula[0], ultimaFormula[1], strSimples(w, o)); ultimaFormula = null; }
    else if (r.id === 0x0205) pos(u16(w, o), u16(w, o + 2), w[o + 7] ? '#ERRO' : w[o + 6] ? 'VERDADEIRO' : 'FALSO');
  }
  const larg = Math.max(0, ...linhas.map((l) => l.length));
  return linhas.map((l) => Array.from({ length: larg }, (_, c) => (l[c] === undefined ? '' : l[c])));
}

// ------------------------------------------------------------------ geração
class Buf { constructor() { this.a = []; } b(...x) { this.a.push(...x); return this; } w(n) { return this.b(n & 255, (n >> 8) & 255); } d(n) { return this.b(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); } f(x) { const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, x, true); for (let i = 0; i < 8; i++) this.a.push(v.getUint8(i)); return this; } u(s) { for (const ch of s) { const c = ch.charCodeAt(0); this.w(c); } return this; } get length() { return this.a.length; } }
const rec = (out, id, corpo) => { out.w(id).w(corpo.length); out.a.push(...corpo.a); };
const corpo = () => new Buf();

/**
 * linhas: matriz de valores (string | number | {v, s}) · opts: { larguras: [chars], negrito: Set(linhas), estilos: [por coluna: 'num'|'texto'] }
 * Célula {v: número, s: 'data'} sai como data dd/mm/aaaa; {v, s: 'num'} com 2 casas; texto em negrito pelas linhas em opts.negrito.
 */
export function gerarXls(linhas, opts = {}) {
  const strs = []; const idx = new Map(); const sstId = (s) => { if (!idx.has(s)) { idx.set(s, strs.length); strs.push(s); } return idx.get(s); };
  // ---- planilha (sheet) primeiro, para saber o tamanho
  const nl = linhas.length; const nc = Math.max(1, ...linhas.map((l) => l.length));
  const XF = { geral: 15, negrito: 16, num: 17, data: 18, numNeg: 19 };
  const sh = new Buf();
  rec(sh, 0x0809, corpo().w(0x0600).w(0x0010).w(0x0dbb).w(0x07cc).d(0).d(6));
  rec(sh, 0x0200, corpo().d(0).d(nl).w(0).w(nc).w(0));
  (opts.larguras || []).forEach((l, c) => { if (l) rec(sh, 0x007d, corpo().w(c).w(c).w(Math.round(Math.min(80, Math.max(4, l)) * 256)).w(15).w(0).w(0)); });
  linhas.forEach((l, r) => l.forEach((v0, c) => {
    if (v0 === '' || v0 === null || v0 === undefined) return;
    const obj = typeof v0 === 'object' ? v0 : { v: v0 };
    const neg = opts.negrito?.has(r);
    if (typeof obj.v === 'number' && isFinite(obj.v)) {
      const xf = obj.s === 'data' ? XF.data : obj.s === 'num' || opts.estilos?.[c] === 'num' ? (neg ? XF.numNeg : XF.num) : neg ? XF.negrito : XF.geral;
      rec(sh, 0x0203, corpo().w(r).w(c).w(xf).f(obj.v));
    } else rec(sh, 0x00fd, corpo().w(r).w(c).w(neg ? XF.negrito : XF.geral).d(sstId(String(obj.v))));
  }));
  rec(sh, 0x023e, corpo().w(0x06b6).w(0).w(0).w(0x40).w(0).w(0).w(0).d(0));
  rec(sh, 0x000a, corpo());

  // ---- globais
  const gl = new Buf();
  rec(gl, 0x0809, corpo().w(0x0600).w(0x0005).w(0x0dbb).w(0x07cc).d(0).d(6));
  rec(gl, 0x00e1, corpo().w(0x04b0)); rec(gl, 0x00c1, corpo().w(0)); rec(gl, 0x00e2, corpo());
  rec(gl, 0x0042, corpo().w(0x04b0)); rec(gl, 0x0161, corpo().w(0));
  rec(gl, 0x003d, corpo().w(0).w(0).w(0x4000).w(0x2000).w(0x0038).w(0).w(0).w(1).w(0x0258));
  const fonte = (negrito) => { const n = 'Arial'; return corpo().w(200).w(0).w(0x7fff).w(negrito ? 700 : 400).w(0).b(0, 0, 0, 0).b(n.length, 1).u(n); };
  [false, true, false, false, false].forEach((ng) => rec(gl, 0x0031, fonte(ng)));
  const fmtData = 'dd/mm/yyyy'; rec(gl, 0x041e, corpo().w(164).w(fmtData.length).b(1).u(fmtData));
  const xf = (fnt, fmt, estilo) => corpo().w(fnt).w(fmt).w(estilo ? 0xfff5 : 0x0001).b(0x20, 0, 0, estilo ? 0xf4 : 0xf8).d(0).d(0).w(0x20c0);
  for (let k = 0; k < 15; k++) rec(gl, 0x00e0, xf(0, 0, true));
  rec(gl, 0x00e0, xf(0, 0, false)); rec(gl, 0x00e0, xf(1, 0, false)); rec(gl, 0x00e0, xf(0, 4, false)); rec(gl, 0x00e0, xf(0, 164, false)); rec(gl, 0x00e0, xf(1, 4, false));
  rec(gl, 0x0293, corpo().w(0x8000).b(0, 0xff));
  const nomeAba = (opts.aba || 'PLANILHA').slice(0, 31);
  const posBoundsheet = gl.length; rec(gl, 0x0085, corpo().d(0).b(0, 0).b(nomeAba.length, 1).u(nomeAba));
  // SST (+ CONTINUE quando passa de 8224 bytes; quebra só entre strings)
  const blocos = []; let atual = corpo().d(strs.length).d(strs.length);
  for (const s of strs) { const st = corpo().w(s.length).b(1).u(s); if (atual.length + st.length > 8224) { blocos.push(atual); atual = corpo(); } atual.a.push(...st.a); }
  blocos.push(atual);
  blocos.forEach((bl, k) => rec(gl, k ? 0x003c : 0x00fc, bl));
  rec(gl, 0x000a, corpo());
  // posição da planilha no stream
  const off = gl.length; const ob = posBoundsheet + 4; gl.a[ob] = off & 255; gl.a[ob + 1] = (off >> 8) & 255; gl.a[ob + 2] = (off >> 16) & 255; gl.a[ob + 3] = (off >>> 24) & 255;
  let wb = new Uint8Array(gl.length + sh.length); wb.set(gl.a, 0); wb.set(sh.a, gl.length);
  if (wb.length < 4096) { const p = new Uint8Array(4096); p.set(wb); wb = p; }
  return new Blob([cfb(wb)], { type: 'application/vnd.ms-excel' });
}

// contêiner OLE (Compound File) com um stream "Workbook"
function cfb(stream) {
  const SS = 512; const nS = Math.ceil(stream.length / SS);
  let nFat = 1; while (nFat * 128 < nFat + 1 + nS) nFat++;
  if (nFat > 109) throw new Error('Planilha grande demais para .xls.');
  const total = nFat + 1 + nS; const out = new Uint8Array(512 + total * SS);
  const dv = new DataView(out.buffer);
  out.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  dv.setUint16(0x18, 0x003e, true); dv.setUint16(0x1a, 3, true); dv.setUint16(0x1c, 0xfffe, true); dv.setUint16(0x1e, 9, true); dv.setUint16(0x20, 6, true);
  dv.setUint32(0x2c, nFat, true); dv.setUint32(0x30, nFat, true); dv.setUint32(0x38, 4096, true);
  dv.setUint32(0x3c, 0xfffffffe, true); dv.setUint32(0x40, 0, true); dv.setUint32(0x44, 0xfffffffe, true); dv.setUint32(0x48, 0, true);
  for (let i = 0; i < 109; i++) dv.setUint32(0x4c + i * 4, i < nFat ? i : 0xffffffff, true);
  const fat = new Uint32Array(nFat * 128).fill(0xffffffff);
  for (let i = 0; i < nFat; i++) fat[i] = 0xfffffffd;
  fat[nFat] = 0xfffffffe;
  for (let i = 0; i < nS; i++) fat[nFat + 1 + i] = i === nS - 1 ? 0xfffffffe : nFat + 2 + i;
  for (let i = 0; i < fat.length; i++) dv.setUint32(512 + i * 4, fat[i], true);
  const dirOff = 512 + nFat * SS;
  const ent = (k, nome, tipo, filho, ini, tam) => {
    const o = dirOff + k * 128;
    for (let i = 0; i < nome.length; i++) dv.setUint16(o + i * 2, nome.charCodeAt(i), true);
    dv.setUint16(o + 0x40, nome ? (nome.length + 1) * 2 : 0, true); out[o + 0x42] = tipo; out[o + 0x43] = 1;
    dv.setUint32(o + 0x44, 0xffffffff, true); dv.setUint32(o + 0x48, 0xffffffff, true); dv.setUint32(o + 0x4c, filho, true);
    dv.setUint32(o + 0x74, ini, true); dv.setUint32(o + 0x78, tam, true);
  };
  ent(0, 'Root Entry', 5, 1, 0xfffffffe, 0); ent(1, 'Workbook', 2, 0xffffffff, nFat + 1, stream.length);
  ent(2, '', 0, 0xffffffff, 0, 0); ent(3, '', 0, 0xffffffff, 0, 0);
  out.set(stream, 512 + (nFat + 1) * SS);
  return out;
}
