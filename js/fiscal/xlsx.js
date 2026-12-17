// apura. — gerador de planilha Excel (.xlsx) simples, sem bibliotecas externas
// abas: [{ nome, colunas: [{ titulo, largura, tipo: 'texto'|'moeda'|'numero'|'pct' }], linhas: [[...]] }]

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const enc = new TextEncoder();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function zip(arquivos) {
  const partes = [], central = []; let off = 0;
  for (const [nome, txt] of arquivos) {
    const dados = enc.encode(txt), nm = enc.encode(nome), crc = crc32(dados);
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
const ESTILO = { texto: 0, moeda: 2, numero: 3, pct: 4, cab: 1, titulo: 5, pctd: 6, total: 7, hora: 8, totalhora: 9, pct2: 10, negrito: 11, preencher: 12, secao: 13 };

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
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(titulo)}</dc:title><dc:creator>apura.</dc:creator></cp:coreProperties>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.####"/><numFmt numFmtId="166" formatCode="0.00&quot;%&quot;"/><numFmt numFmtId="167" formatCode="[h]:mm"/></numFmts><fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF22262E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF4CC"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF2FC"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="14"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/><xf numFmtId="10" applyNumberFormat="1"/><xf numFmtId="164" fontId="3" applyNumberFormat="1" applyFont="1"/><xf numFmtId="167" applyNumberFormat="1"/><xf numFmtId="167" fontId="3" applyNumberFormat="1" applyFont="1"/><xf numFmtId="10" applyNumberFormat="1"/><xf fontId="3" applyFont="1"/><xf numFmtId="164" fillId="3" applyNumberFormat="1" applyFill="1"/><xf fontId="3" fillId="4" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
  ];
  sheets.forEach((s, i) => arquivos.push([`xl/worksheets/sheet${i + 1}.xml`, s]));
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
    const linhas = [...porLinha.keys()].sort((x, y) => x - y).map((r) => `<row r="${r}">` + porLinha.get(r).sort((x, y) => ci(letra(x[0])) - ci(letra(y[0]))).map(([ref, c]) => {
      const st = ESTILO[c.s] ?? 0;
      if (c.f) return `<c r="${ref}" s="${st}"><f>${esc(c.f.replace(/^=/, ''))}</f>${typeof c.v === 'number' && isFinite(c.v) ? `<v>${c.v}</v>` : ''}</c>`;
      if (typeof c.v === 'number') return `<c r="${ref}" s="${st}"><v>${c.v}</v></c>`;
      if (c.v === null || c.v === undefined || c.v === '') return st ? `<c r="${ref}" s="${st}"/>` : '';
      return `<c r="${ref}" t="inlineStr" s="${st}"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
    }).join('') + '</row>');
    const cols = a.larguras ? '<cols>' + Object.entries(a.larguras).map(([l, w]) => `<col min="${ci(l)}" max="${ci(l)}" width="${w}" customWidth="1"/>`).join('') + '</cols>' : '';
    const pane = a.congelar ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${num(a.congelar) - 1}" topLeftCell="${a.congelar}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${pane}${cols}<sheetData>${linhas.join('')}</sheetData></worksheet>`;
  });
  return pacote(abas, sheets, titulo);
}
