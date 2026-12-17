// apura. — gerador de planilha Excel (.xlsx) simples, sem bibliotecas externas
import { LOGO_PNG_B64, LOGO_PNG_TAM } from './logo_png.js';
// abas: [{ nome, colunas: [{ titulo, largura, tipo: 'texto'|'moeda'|'numero'|'pct' }], linhas: [[...]] }]

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const enc = new TextEncoder();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function zip(arquivos) {
  const partes = [], central = []; let off = 0;
  for (const [nome, txt] of arquivos) {
    const dados = typeof txt === 'string' ? enc.encode(txt) : txt, nm = enc.encode(nome), crc = crc32(dados);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, dados.length, true); lh.setUint32(22, dados.length, true); lh.setUint16(26, nm.length, true);
    partes.push(new Uint8Array(lh.buffer), nm, dados);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, dados.length, true); ch.setUint32(24, dados.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), nm);
    off += 30 + nm.length + dados.length;
  }
  const tamC = central.reduce((s, p) => s + p.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamC, true); fim.setUint32(16, off, true);
  return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const col = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const ESTILO = { texto: 0, moeda: 2, numero: 3, pct: 4, cab: 1, titulo: 5, pctd: 6, total: 7, hora: 8, totalhora: 9, pct2: 10, negrito: 11, preencher: 12, secao: 13,
  // padrão apura. (modelos de planilha): grafite #22262E, azul #2E7DD7, azul claro #EAF2FC; amarelo = campo para preencher
  h1: 14, sub: 15, rot: 16, campo: 17, sec: 18, th: 19, td: 20, cod: 21, in: 22, calc: 23, pctc: 24, totr: 25, totv: 26, finv: 27, finr: 28, nota: 29, intxt: 30, thv: 31, thc: 32, tha: 33, the: 34, obs: 35, tdc: 36, indata: 37 };
const logoBytes = () => Uint8Array.from(atob(LOGO_PNG_B64), (c) => c.charCodeAt(0));
export const LOGO = { tam: LOGO_PNG_TAM };
// fontes: 0 normal · 1 negrito branco · 2 negrito 12 · 3 negrito · 4 título 16 grafite · 5 cinza 9 · 6 negrito branco 11 · 7 negrito grafite · 8 itálico cinza 9 · 9 negrito 11 grafite
// preenchimentos: 0 nenhum · 1 gray125 · 2 grafite · 3 amarelo · 4 azul claro · 5 azul · 6 cinza claro · 7 verde claro · 8 âmbar claro · 9 lilás claro
// bordas: 0 nenhuma · 1 linha fina embaixo · 2 contorno fino · 3 linha grossa em cima · 4 linha grossa embaixo
const XF = (o) => `<xf numFmtId="${o.n || 0}" fontId="${o.f || 0}" fillId="${o.p || 0}" borderId="${o.b || 0}"${o.n ? ' applyNumberFormat="1"' : ''}${o.f ? ' applyFont="1"' : ''}${o.p ? ' applyFill="1"' : ''}${o.b ? ' applyBorder="1"' : ''}${o.al ? ' applyAlignment="1"' : ''}${o.lock === false ? ' applyProtection="1"' : ''}>${o.al ? `<alignment ${o.al}/>` : ''}${o.lock === false ? '<protection locked="0"/>' : ''}</xf>`;
const XFS = [
  {}, { f: 1, p: 2 }, { n: 164 }, { n: 165 }, { n: 166 }, { f: 2 }, { n: 10 }, { n: 164, f: 3 }, { n: 167 }, { n: 167, f: 3 }, { n: 10 }, { f: 3 }, { n: 164, p: 3 }, { f: 3, p: 4 },
  { f: 4, al: 'vertical="center"' }, { f: 5, al: 'vertical="center"' }, { f: 7, al: 'vertical="center"' }, { f: 3, p: 3, b: 2, lock: false, al: 'vertical="center"' },
  { f: 6, p: 5, al: 'vertical="center" indent="1"' }, { f: 7, p: 4, b: 4, al: 'horizontal="center" vertical="center" wrapText="1"' },
  { b: 1, al: 'vertical="center"' }, { b: 1, al: 'horizontal="center" vertical="center"' }, { n: 168, p: 3, b: 2, lock: false, al: 'vertical="center"' }, { n: 168, b: 1, al: 'vertical="center"' },
  { n: 10, b: 1, al: 'horizontal="center" vertical="center"' }, { f: 7, p: 6, b: 3, al: 'vertical="center"' }, { n: 168, f: 7, p: 6, b: 3, al: 'vertical="center"' },
  { n: 168, f: 6, p: 2, al: 'vertical="center"' }, { f: 6, p: 2, al: 'vertical="center" indent="1"' }, { f: 8, al: 'vertical="top" wrapText="1"' },
  { p: 3, b: 2, lock: false, al: 'vertical="center"' }, { f: 7, p: 4, b: 4, al: 'horizontal="center" vertical="center" wrapText="1"' }, { f: 7, p: 7, b: 4, al: 'horizontal="center" vertical="center" wrapText="1"' },
  { f: 7, p: 8, b: 4, al: 'horizontal="center" vertical="center" wrapText="1"' }, { f: 7, p: 9, b: 4, al: 'horizontal="center" vertical="center" wrapText="1"' },
  { f: 5, b: 1, al: 'vertical="center" wrapText="1"' }, { f: 3, b: 1, al: 'vertical="center"' }, { n: 14, p: 3, b: 2, lock: false, al: 'horizontal="center" vertical="center"' },
];
const ESTILOS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="5"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.####"/><numFmt numFmtId="166" formatCode="0.00&quot;%&quot;"/><numFmt numFmtId="167" formatCode="[h]:mm"/><numFmt numFmtId="168" formatCode="#,##0.00;[Red]-#,##0.00;&quot;–&quot;"/></numFmts>`
  + '<fonts count="10"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="16"/><color rgb="FF22262E"/><name val="Calibri"/></font><font><sz val="9"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF22262E"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF22262E"/><name val="Calibri"/></font></fonts>'
  + '<fills count="10"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' + ['22262E', 'FFF4CC', 'EAF2FC', '2E7DD7', 'F3F4F6', 'E6F4EC', 'FDF1D6', 'EFEAFB'].map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`).join('') + '</fills>'
  + '<borders count="5"><border/><border><left/><right/><top/><bottom style="thin"><color rgb="FFE5E7EB"/></bottom></border><border><left style="thin"><color rgb="FFD9DEE5"/></left><right style="thin"><color rgb="FFD9DEE5"/></right><top style="thin"><color rgb="FFD9DEE5"/></top><bottom style="thin"><color rgb="FFD9DEE5"/></bottom></border><border><left/><right/><top style="medium"><color rgb="FF22262E"/></top><bottom/></border><border><left/><right/><top/><bottom style="medium"><color rgb="FF22262E"/></bottom></border></borders>'
  + `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${XFS.length}">${XFS.map(XF).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function gerarXlsx(abas, titulo = '') {
  const sheets = abas.map((a) => {
    const linhas = [];
    let r = 1;
    if (a.titulo) { linhas.push(`<row r="${r}"><c r="A${r}" t="inlineStr" s="5"><is><t>${esc(a.titulo)}</t></is></c></row>`); r += 2; }
    const hr = r; a.linhaCab = hr;
    linhas.push(`<row r="${r}">` + a.colunas.map((c, i) => `<c r="${col(i)}${r}" t="inlineStr" s="1"><is><t>${esc(c.titulo)}</t></is></c>`).join('') + '</row>'); r++;
    for (const l of a.linhas) {
      linhas.push(`<row r="${r}">` + l.map((v, i) => {
        const tipo = a.colunas[i]?.tipo || 'texto'; const ref = `${col(i)}${r}`;
        if (v === null || v === undefined || v === '') return '';
        if (typeof v === 'object' && v.f) { const st = v.s ? ESTILO[v.s] : ESTILO[tipo] || 0; const val = typeof v.v === 'number' && isFinite(v.v) ? `<v>${v.v}</v>` : ''; return `<c r="${ref}" s="${st}"><f>${esc(v.f.replace(/\{L\}/g, r))}</f>${val}</c>`; }
        if (typeof v === 'object' && 'v' in v) { const st = v.s ? ESTILO[v.s] : ESTILO[tipo] || 0; return typeof v.v === 'number' ? `<c r="${ref}" s="${st}"><v>${v.v}</v></c>` : `<c r="${ref}" t="inlineStr" s="${st}"><is><t>${esc(v.v)}</t></is></c>`; }
        if (tipo !== 'texto' && typeof v === 'number' && isFinite(v)) return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('') + '</row>'); r++;
    }
    const cols = '<cols>' + a.colunas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.largura || 14}" customWidth="1"/>`).join('') + '</cols>';
    const ult = `${col(a.colunas.length - 1)}${Math.max(hr, r - 1)}`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${hr}" topLeftCell="A${hr + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
${cols}<sheetData>${linhas.join('')}</sheetData><autoFilter ref="A${hr}:${ult}"/></worksheet>`;
  });
  return pacote(abas, sheets, titulo);
}
function pacote(abas, sheets, titulo) {
  const nomes = abas.map((a, i) => esc(String(a.nome || `Aba${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)));
  const arquivos = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${abas.map((a, i) => (a.imagem ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : '')).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(titulo)}</dc:title><dc:creator>apura.</dc:creator></cp:coreProperties>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', ESTILOS_XML],
  ];
  sheets.forEach((s, i) => arquivos.push([`xl/worksheets/sheet${i + 1}.xml`, s]));
  // logo (imagem) por aba: desenho ancorado numa célula
  let temLogo = false;
  abas.forEach((a, i) => {
    if (!a.imagem) return; temLogo = true;
    const [w, hh] = a.imagem.tam; const emu = 9525; const [c0, r0] = [a.imagem.col || 0, a.imagem.lin || 0];
    arquivos.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${i + 1}.xml"/></Relationships>`]);
    arquivos.push([`xl/drawings/_rels/drawing${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo.png"/></Relationships>`]);
    arquivos.push([`xl/drawings/drawing${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor editAs="oneCell"><xdr:from><xdr:col>${c0}</xdr:col><xdr:colOff>${(a.imagem.dx || 0) * emu}</xdr:colOff><xdr:row>${r0}</xdr:row><xdr:rowOff>${(a.imagem.dy || 0) * emu}</xdr:rowOff></xdr:from><xdr:ext cx="${w * emu}" cy="${hh * emu}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="apura."/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w * emu}" cy="${hh * emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`]);
  });
  if (temLogo) arquivos.push(['xl/media/logo.png', logoBytes()]);
  return zip(arquivos);
}

export function baixar(blob, nome) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
// .zip simples (sem compressão) para baixar vários XMLs de uma vez
export function zipArquivos(arquivos) { return new Blob([zip(arquivos)], { type: 'application/zip' }); }

// planilha livre, célula por célula (para modelos com layout próprio e fórmulas): abas = [{ nome, cels: Map(ref → { v, f, s }), larguras: { A: 40 }, congelar: 'A2' }]
export function gerarXlsxCelulas(abas, titulo = '') {
  const num = (ref) => Number(ref.replace(/[A-Z]+/, '')); const letra = (ref) => ref.replace(/\d+/, '');
  const ci = (l) => [...l].reduce((t, c) => t * 26 + c.charCodeAt(0) - 64, 0);
  const sheets = abas.map((a) => {
    const porLinha = new Map();
    for (const [ref, c] of a.cels) { const r = num(ref); if (!porLinha.has(r)) porLinha.set(r, []); porLinha.get(r).push([ref, c]); }
    for (const r of Object.keys(a.alturas || {})) if (!porLinha.has(Number(r))) porLinha.set(Number(r), []);
    const linhas = [...porLinha.keys()].sort((x, y) => x - y).map((r) => `<row r="${r}"${a.alturas?.[r] ? ` ht="${a.alturas[r]}" customHeight="1"` : ''}>` + porLinha.get(r).sort((x, y) => ci(letra(x[0])) - ci(letra(y[0]))).map(([ref, c]) => {
      const st = ESTILO[c.s] ?? 0;
      if (c.f) return `<c r="${ref}" s="${st}"><f>${esc(c.f.replace(/^=/, ''))}</f>${typeof c.v === 'number' && isFinite(c.v) ? `<v>${c.v}</v>` : ''}</c>`;
      if (typeof c.v === 'number') return `<c r="${ref}" s="${st}"><v>${c.v}</v></c>`;
      if (c.v === null || c.v === undefined || c.v === '') return st ? `<c r="${ref}" s="${st}"/>` : '';
      return `<c r="${ref}" t="inlineStr" s="${st}"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
    }).join('') + '</row>');
    const cols = a.larguras ? '<cols>' + Object.entries(a.larguras).map(([l, w]) => `<col min="${ci(l)}" max="${ci(l)}" width="${w}" customWidth="1"/>`).join('') + '</cols>' : '';
    const sv = `${a.grade === false ? ' showGridLines="0"' : ''}${a.zoom ? ` zoomScale="${a.zoom}" zoomScaleNormal="${a.zoom}"` : ''}`;
    const fz = a.congelar ? (() => { const cc = ci(letra(a.congelar)) - 1; const rr = num(a.congelar) - 1; return `<pane${cc ? ` xSplit="${cc}"` : ''}${rr ? ` ySplit="${rr}"` : ''} topLeftCell="${a.congelar}" activePane="${cc && rr ? 'bottomRight' : rr ? 'bottomLeft' : 'topRight'}" state="frozen"/>`; })() : '';
    const pane = fz || sv ? `<sheetViews><sheetView workbookViewId="0"${sv}>${fz}</sheetView></sheetViews>` : '';
    const prot = a.proteger ? '<sheetProtection sheet="1" objects="1" scenarios="1" formatColumns="0" formatRows="0" autoFilter="0"/>' : '';
    const mg = a.mesclar?.length ? `<mergeCells count="${a.mesclar.length}">${a.mesclar.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const pg = a.paisagem ? '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>' : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${a.paisagem ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ''}${pane}<sheetFormatPr defaultRowHeight="${a.alturaPadrao || 15}"${a.alturaPadrao ? ' customHeight="1"' : ''}/>${cols}<sheetData>${linhas.join('')}</sheetData>${prot}${mg}${pg}${a.imagem ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
  });
  return pacote(abas, sheets, titulo);
}
