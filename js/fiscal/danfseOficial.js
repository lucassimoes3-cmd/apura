// apura. — DANFSe v2.0 (leiaute oficial da NFS-e Nacional, NT 008/2026) montado a partir do XML da NFS-e.
// Cópia fiel do documento que o portal nacional gera: mesmas posições (em pontos de uma folha A4, 595 × 842),
// mesmas fontes (Arial Negrito nos títulos e Microsoft Sans Serif nos valores), mesmos fundos cinza, linhas e QR Code.
// O documento fiscal é o XML; este PDF é a representação gráfica dele.
import { h } from '../ui.js';
import { qrMatriz } from '../vendor/qrcode.mjs';
import { LOGO_NFSE } from './danfseLogo.js';

const UF = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };
// Arial (ou a Liberation Sans, que tem exatamente as mesmas medidas e vai junto com o apura. para aparelhos sem Arial)
const F_TIT = 'Arial, "Liberation Sans", sans-serif';
const F_VAL = '"Microsoft Sans Serif", Arial, "Liberation Sans", sans-serif';
const FONTES = new URL('../../assets/fontes/', import.meta.url).href;
const FACE = `@font-face{font-family:"Liberation Sans";font-weight:400;src:local("Liberation Sans"),url("${FONTES}LiberationSans-Regular.woff") format("woff")}@font-face{font-family:"Liberation Sans";font-weight:700;src:local("Liberation Sans Bold"),local("LiberationSans-Bold"),url("${FONTES}LiberationSans-Bold.woff") format("woff")}`;
let fontesProntas = null;
function carregarFontes() {
  if (fontesProntas) return fontesProntas;
  fontesProntas = (async () => {
    try {
      if (!('FontFace' in window)) return;
      const lista = [['400', 'Regular'], ['700', 'Bold']].map(([w, n]) => new FontFace('Liberation Sans', `url("${FONTES}LiberationSans-${n}.woff") format("woff")`, { weight: w }));
      await Promise.all(lista.map((f) => f.load().then((x) => document.fonts.add(x)).catch(() => {})));
    } catch { /* sem a fonte extra, usa a do aparelho */ }
  })();
  return fontesProntas;
}
const CINZA = 'rgb(242,242,242)';
const COL = [11.9055, 156.4724, 301.0394, 445.6063]; // as quatro colunas do leiaute
const CEL = [8.5, 153.07, 297.64, 442.2, 586.77];
const LARG_TXT = 141; // largura útil de uma coluna para texto

// ------------------------------------------------------------------ leitura do XML
function ler(xml) {
  const doc = new DOMParser().parseFromString(String(xml), 'application/xml');
  const um = (raiz, nome) => (raiz ? raiz.getElementsByTagNameNS('*', nome)[0] || null : null);
  const t = (raiz, ...cam) => { let n = raiz; for (const c of cam) { n = um(n, c); if (!n) return ''; } return (n.textContent || '').trim(); };
  const inf = um(doc, 'infNFSe'); const dps = um(doc, 'infDPS');
  return { doc, inf, dps, um, t };
}
const dmy = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const dmyh = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : ''; };
const doc14 = (d) => { d = String(d || '').replace(/\D/g, ''); if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'); if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'); return d || '-'; };
const cep = (c) => { c = String(c || '').replace(/\D/g, ''); return c.length === 8 ? `${c.slice(0, 2)}.${c.slice(2, 5)}-${c.slice(5)}` : c || '-'; };
const fone = (f) => { f = String(f || '').replace(/\D/g, ''); if (!f) return '-'; if (f.length === 11) return `(${f.slice(0, 2)}) ${f.slice(2, 7)}-${f.slice(7)}`; if (f.length === 10) return `(${f.slice(0, 2)}) ${f.slice(2, 6)}-${f.slice(6)}`; return f; };
const brl = (v) => (v === '' || v == null ? '-' : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v === '' || v == null ? '-' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %');
const tribNac = (c) => { c = String(c || '').replace(/\D/g, ''); return c.length === 6 ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4)}` : c; };
const nbs = (c) => { c = String(c || '').replace(/\D/g, ''); return c.length === 9 ? `${c[0]}.${c.slice(1, 5)}.${c.slice(5, 7)}.${c.slice(7)}` : c || '-'; };
const ou = (v) => (v === '' || v == null ? '-' : v);
const SIMPLES = { 1: 'Não Optante', 2: 'Optante - Microempreendedor Individual (MEI)', 3: 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)' };
const REG_SN = { 1: 'Regime de apuração dos tributos federais e municipal pelo Simples Nacional', 2: 'Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme respectiva legislação municipal do tributo', 3: 'Regime de apuração dos tributos federais e municipal pela NFS-e conforme respectivas legislações federal e municipal de cada tributo' };
const TRIB_ISS = { 1: 'Operação Tributável', 2: 'Imunidade', 3: 'Exportação de Serviço', 4: 'Não Incidência' };
const RET_ISS = { 1: 'Não Retido', 2: 'Retido pelo Tomador', 3: 'Retido pelo Intermediário' };
const EMITENTE = { 1: 'Prestador', 2: 'Tomador', 3: 'Intermediário' };

// nome do município pelo código IBGE (o XML só traz o código do tomador)
const cacheMun = {};
async function nomeMunicipio(ibge) {
  const c = String(ibge || '').replace(/\D/g, ''); if (c.length !== 7) return '';
  if (cacheMun[c] !== undefined) return cacheMun[c];
  try { const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/municipios/${c}`, { signal: AbortSignal.timeout(6000) }); const j = r.ok ? await r.json() : null; cacheMun[c] = j?.nome || ''; }
  catch { cacheMun[c] = ''; }
  if (!cacheMun[c]) { // 1.31: reserva — BrasilAPI (lista da UF)
    try { const UFC = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' }[c.slice(0, 2)];
      const r = await fetch(`https://brasilapi.com.br/api/ibge/municipios/v1/${UFC}?providers=dados-abertos-br,gov,wikipedia`, { signal: AbortSignal.timeout(6000) }); const l = r.ok ? await r.json() : [];
      const m = (l || []).find((x) => String(x.codigo_ibge) === c); if (m?.nome) cacheMun[c] = m.nome.toLowerCase().replace(/(^|\s)(\S)/g, (z, a, b) => a + b.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E) /g, (z) => z.toLowerCase());
    } catch { /* fica o código */ }
  }
  return cacheMun[c];
}

// ------------------------------------------------------------------ medida de texto (reticências e quebra de linha)
let ctx = null;
function largura(texto, fonte) { if (!ctx) { ctx = document.createElement('canvas').getContext('2d'); try { ctx.fontKerning = 'none'; } catch {} } ctx.font = fonte; return ctx.measureText(texto).width * 0.75; } // px → pt
const FV7 = `9.3333px ${F_VAL}`; // 7 pt
// 1.31: o nome sai inteiro (a nota oficial não abrevia): se passar da largura, o texto é apertado até caber;
// só em texto muito longo (mais que o dobro) corta no fim, para continuar legível
function cabe(texto, max) { const w = largura(texto, FV7); if (w <= max) return texto; if (w <= max * 2) return { t: texto, larg: max }; const c = cabeAntigo(texto, max * 2); return { t: c, larg: max }; }
function cabeAntigo(texto, max) { if (largura(texto, FV7) <= max) return texto; const p = texto.split(' '); while (p.length > 1) { p.pop(); const tenta = p.join(' ') + ' ...'; if (largura(tenta, FV7) <= max) return tenta; } let c = texto; while (c.length > 1 && largura(c + ' ...', FV7) > max) c = c.slice(0, -1); return c + ' ...'; } // corta por palavra, como o portal
function quebra(texto, max) {
  const linhas = [];
  for (const par of String(texto || '').split(/\r?\n/)) {
    let l = '';
    for (const p of par.split(/\s+/)) { const tenta = l ? l + ' ' + p : p; if (l && largura(tenta, FV7) > max) { linhas.push(l); l = p; } else l = tenta; }
    linhas.push(l);
  }
  return linhas;
}

// ------------------------------------------------------------------ desenho
export async function danfseOficial(xml) {
  const { inf, dps, um, t } = ler(xml);
  if (!inf) throw new Error('XML de NFS-e não reconhecido.');
  await carregarFontes();
  const chave = (inf.getAttribute('Id') || '').replace(/^NFS/, '');
  const emit = um(inf, 'emit'); const prest = um(dps, 'prest'); const toma = um(dps, 'toma');
  const serv = um(dps, 'serv'); const vals = um(dps, 'valores'); const vNf = um(inf, 'valores');
  const tribMun = um(vals, 'tribMun'); const tribFed = um(vals, 'tribFed'); const totTrib = um(vals, 'totTrib');
  const ufEmit = t(emit, 'enderNac', 'UF') || UF[String(t(emit, 'enderNac', 'cMun')).slice(0, 2)] || '';
  const cMunToma = t(toma, 'end', 'endNac', 'cMun');
  // nomes que o próprio XML já traz (emissor, prestação, incidência) evitam consulta ao IBGE
  const conhecidos = { [t(emit, 'enderNac', 'cMun')]: t(inf, 'xLocEmi'), [t(serv, 'locPrest', 'cLocPrestacao')]: t(inf, 'xLocPrestacao'), [t(inf, 'cLocIncid')]: t(inf, 'xLocIncid') };
  const munToma = cMunToma ? (conhecidos[cMunToma] || await nomeMunicipio(cMunToma)) : '';
  const ufToma = cMunToma ? UF[cMunToma.slice(0, 2)] || '' : '';
  const xLocEmi = t(inf, 'xLocEmi'); const xLocPrest = t(inf, 'xLocPrestacao'); const xLocIncid = t(inf, 'xLocIncid');
  const ufPrest = UF[String(t(serv, 'locPrest', 'cLocPrestacao')).slice(0, 2)] || ufEmit;
  const ufIncid = UF[String(t(inf, 'cLocIncid')).slice(0, 2)] || '';
  const endereco = (e) => [t(e, 'xLgr'), t(e, 'nro'), t(e, 'xCpl'), t(e, 'xBairro')].filter(Boolean).join(', ') || '-';
  const enderEmit = um(emit, 'enderNac'); const endToma = um(toma, 'end');
  const regTrib = um(prest, 'regTrib');
  const opSN = t(regTrib, 'opSimpNac'); const regSN = t(regTrib, 'regApTribSN');
  const n = (no, ...cam) => { const v = t(no, ...cam); return v === '' ? '' : Number(v); };

  // tudo é desenhado em SVG, em pontos (viewBox 595 × 842): posições fracionárias exatas e texto pela linha de base
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, at = {}, txt) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v)); if (txt != null) e.textContent = txt; return e; };
  const els = [];
  // distância do topo da letra até a linha de base, medida no documento oficial
  const BASE = { 'B6': 4.728, 'B7': 5.516, 'B9': 7.092, 'R6': 4.74, 'R7': 5.53, 'R8': 6.32 };
  const tx = (x, y, s, est, extra = {}) => {
    const at = { x, y: (y + BASE[(est.b ? 'B' : 'R') + est.s]).toFixed(3), 'font-size': est.s, 'font-family': est.f, 'xml:space': 'preserve' };
    if (est.b) at['font-weight'] = 'bold';
    if (extra.centro) { at.x = (x + extra.centro / 2).toFixed(3); at['text-anchor'] = 'middle'; }
    if (s && typeof s === 'object' && s.larg) { at.textLength = s.larg.toFixed(2); at.lengthAdjust = 'spacingAndGlyphs'; s = s.t; }
    els.push(sv('text', at, String(s)));
  };
  const ROT6 = { s: 6, b: 1, f: F_TIT }; const ROT7 = { s: 7, b: 1, f: F_TIT }; const VAL7 = { s: 7, f: F_VAL };
  const TIT9 = { s: 9, b: 1, f: F_TIT }; const VAL8 = { s: 8, f: F_VAL }; const VAL6 = { s: 6, f: F_VAL };
  const caixa = (x0, y0, x1, y1, fundo) => els.push(sv('rect', { x: x0, y: y0, width: (x1 - x0).toFixed(3), height: (y1 - y0).toFixed(3), fill: fundo }));
  const linha = (x0, x1, y, w = 0.5) => els.push(sv('line', { x1: x0, y1: y, x2: x1, y2: y, stroke: '#000', 'stroke-width': w }));
  const vlin = (x, y0, y1, w = 1) => els.push(sv('line', { x1: x, y1: y0, x2: x, y2: y1, stroke: '#000', 'stroke-width': w }));
  // campo: rótulo (6 pt) e valor (7 pt) logo abaixo
  const campo = (col, y, rot, val, { rotSec = false, larg = LARG_TXT } = {}) => { tx(COL[col], y, rot, rotSec ? ROT7 : ROT6); if (val != null) tx(COL[col], y + 6.9226, cabe(String(val), larg), VAL7); };
  const sep4 = (y) => { for (let i = 0; i < 4; i++) linha(CEL[i], CEL[i + 1], y); };
  const sepCols = (y, cols) => { for (const [a, b] of cols) linha(CEL[a], CEL[b], y); };

  // ---------------- cabeçalho
  caixa(8.5, 5.67, 153.07, 39.68, CINZA); caixa(153.07, 5.67, 442.2, 39.68, CINZA); caixa(442.2, 5.67, 586.77, 39.68, CINZA);
  els.push(sv('image', { href: LOGO_NFSE, x: 11.9055, y: 10.3229, width: 115.6536, height: 22.9165, preserveAspectRatio: 'none' }));
  tx(153.07, 13.6779, 'DANFSe v2.0', TIT9, { centro: 289.13 });
  tx(153.07, 24.027, 'Documento Auxiliar da NFS-e', TIT9, { centro: 289.13 });
  tx(445.6063, 12.4138, `Município: ${xLocEmi || '-'}${ufEmit ? ' - ' + ufEmit : ''}`, VAL8);
  tx(445.6063, 21.2047, `Ambiente Gerador: ${t(inf, 'ambGer') || '-'}`, VAL6);
  tx(445.6063, 27.9957, `Tipo de Ambiente: ${t(dps, 'tpAmb') || '-'}`, VAL6);
  linha(8.5, 442.2, 39.93); linha(442.2, 586.77, 39.93);

  // ---------------- identificação
  tx(11.9055, 45.4869, 'CHAVE DE ACESSO DA NFS-e', ROT7); tx(11.9055, 53.4094, chave, VAL7);
  tx(11.9055, 65.7111, 'NÚMERO DA NFS-e', ROT7); tx(11.9055, 73.6336, t(inf, 'nNFSe'), VAL7);
  tx(156.4724, 65.7111, 'COMPETÊNCIA DA NFS-e', ROT7); tx(156.4724, 73.6336, dmy(t(dps, 'dCompet')), VAL7);
  tx(301.0394, 65.7111, 'DATA E HORA DA EMISSÃO DA NFS-e', ROT7); tx(301.0394, 73.6336, dmyh(t(inf, 'dhProc')), VAL7);
  tx(11.9055, 85.9352, 'NÚMERO DA DPS', ROT7); tx(11.9055, 93.8577, String(Number(t(dps, 'nDPS')) || t(dps, 'nDPS')), VAL7);
  tx(156.4724, 85.9352, 'SÉRIE DA DPS', ROT7); tx(156.4724, 93.8577, String(Number(t(dps, 'serie')) || t(dps, 'serie')), VAL7);
  tx(301.0394, 85.9352, 'DATA E HORA DA EMISSÃO DA DPS', ROT7); tx(301.0394, 93.8577, dmyh(t(dps, 'dhEmi')), VAL7);
  caixa(8.5, 105.11, 153.07, 125.33, CINZA);
  tx(11.9055, 106.1593, 'EMITENTE DA NFS-e', ROT7); tx(11.9055, 114.0818, EMITENTE[t(dps, 'tpEmit')] || '-', VAL7);
  tx(156.4724, 106.1593, 'SITUAÇÃO DA NFS-e', ROT7); tx(156.4724, 114.0818, 'NFS-e Gerada', VAL7);
  tx(301.0394, 106.1593, 'FINALIDADE', ROT7); tx(301.0394, 114.0818, '-', VAL7);
  // QR Code e texto da autenticidade
  const url = `https://www.nfse.gov.br/ConsultaPublica?tpc=1&chave=${chave}`;
  const m = qrMatriz(url, 'M'); const q = m.length;
  let d = ''; for (let r = 0; r < q; r++) for (let c = 0; c < q; c++) if (m[r][c]) d += `M${c} ${r}h1v1h-1z`;
  const k = 45 / (q + 4); // 2 módulos de margem branca, como no oficial
  els.push(sv('path', { d, fill: '#000', transform: `translate(${(491.9882 + 2 * k).toFixed(4)} ${(44.7642 + 2 * k).toFixed(4)}) scale(${k.toFixed(6)})`, 'shape-rendering': 'crispEdges' }));
  tx(445.6063, 92.6745, 'A autenticidade desta NFS-e pode ser verificada', VAL6);
  tx(445.6063, 99.4655, 'pela leitura deste código QR ou pela consulta da', VAL6);
  tx(445.6063, 106.2565, 'chave de acesso no portal nacional da NFS-e', VAL6);

  // ---------------- prestador
  sep4(125.58); caixa(8.5, 125.83, 153.07, 144.91, CINZA);
  tx(11.9055, 126.8835, 'PRESTADOR / FORNECEDOR', ROT7);
  campo(1, 126.7335, 'CNPJ / CPF / NIF', doc14(t(emit, 'CNPJ') || t(emit, 'CPF') || t(prest, 'CNPJ') || t(prest, 'CPF')));
  campo(2, 126.7335, 'Indicador Municipal (Inscrição)', ou(t(emit, 'IM') || t(prest, 'IM')));
  campo(3, 126.7335, 'Telefone', fone(t(emit, 'fone') || t(prest, 'fone')));
  campo(0, 145.8077, 'Nome / Nome Empresarial', ou(t(emit, 'xNome')), { larg: 285 });
  campo(2, 145.8077, 'Município / Sigla UF', `${xLocEmi || '-'} / ${ufEmit || '-'}`);
  campo(3, 145.8077, 'Código IBGE / CEP', `${t(enderEmit, 'cMun') || '-'} / ${cep(t(enderEmit, 'CEP'))}`);
  tx(11.9055, 164.8819, 'Endereço', ROT6); tx(11.9055, 171.8045, cabe(endereco(enderEmit), 285), VAL7);
  campo(2, 164.8819, 'E-mail', ou(t(emit, 'email') || t(prest, 'email')));
  tx(11.9055, 183.9561, 'Simples Nacional na Data de Competência', ROT6); tx(11.9055, 190.8787, cabe(SIMPLES[opSN] || '-', LARG_TXT), VAL7);
  tx(156.4724, 183.9561, 'Regime de Apuração Tributária pelo SN', ROT6); tx(156.4724, 190.8787, cabe(REG_SN[regSN] || '-', 427), VAL7);

  // ---------------- tomador
  sep4(202.38); caixa(8.5, 202.63, 153.07, 221.7, CINZA);
  tx(11.9055, 203.6804, 'TOMADOR / ADQUIRENTE', ROT7);
  campo(1, 203.5304, 'CNPJ / CPF / NIF', doc14(t(toma, 'CNPJ') || t(toma, 'CPF') || t(toma, 'NIF')));
  campo(2, 203.5304, 'Indicador Municipal (Inscrição)', ou(t(toma, 'IM')));
  campo(3, 203.5304, 'Telefone', fone(t(toma, 'fone')));
  campo(0, 222.6047, 'Nome / Nome Empresarial', ou(t(toma, 'xNome')), { larg: 285 });
  campo(2, 222.6047, 'Município / Sigla UF', cMunToma ? `${munToma || cMunToma} / ${ufToma || '-'}` : '-');
  campo(3, 222.6047, 'Código IBGE / CEP', cMunToma ? `${cMunToma} / ${cep(t(endToma, 'endNac', 'CEP'))}` : '-');
  tx(11.9055, 241.6789, 'Endereço', ROT6); tx(11.9055, 248.6015, cabe(endToma ? endereco(endToma) : '-', 285), VAL7);
  campo(2, 241.6789, 'E-mail', ou(t(toma, 'email')));
  linha(8.5, 586.77, 260.1);
  tx(8.5, 261.2763, 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO', VAL7, { centro: 578.27 });
  linha(8.5, 586.77, 268.53);
  tx(8.5, 269.6992, 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e', VAL7, { centro: 578.27 });

  // ---------------- serviço (a descrição pode ocupar várias linhas e empurra o resto para baixo)
  sep4(276.95); caixa(8.5, 277.2, 153.07, 296.27, CINZA);
  tx(11.9055, 278.2488, 'SERVIÇO PRESTADO', ROT7);
  campo(1, 278.0988, 'Código de Tributação Nacional/Municipal', `${tribNac(t(serv, 'cServ', 'cTribNac'))} / ${ou(t(serv, 'cServ', 'cTribMun'))}`);
  campo(2, 278.0988, 'Código da NBS', nbs(t(serv, 'cServ', 'cNBS')));
  campo(3, 278.0988, 'Local da Prestação / Sigla UF / País', `${xLocPrest || '-'} / ${ufPrest || '-'} / -`);
  const LINHA = 8.4;
  const xTrib = quebra(t(inf, 'xTribNac') || '-', 570); xTrib.forEach((l, i) => tx(11.9055, 297.1963 + i * LINHA, l, VAL7));
  let dy = (xTrib.length - 1) * LINHA;
  tx(11.9055, 309.3 + dy, 'Descrição do Serviço', ROT6);
  const desc = quebra(t(serv, 'cServ', 'xDescServ') || '-', 570); desc.forEach((l, i) => tx(11.9055, 316.2705 + dy + i * LINHA, l, VAL7));
  dy += (desc.length - 1) * LINHA;

  // ---------------- tributação municipal
  const Y = (y) => y + dy;
  sepCols(Y(327.77), [[0, 1], [1, 2], [2, 4]]); caixa(8.5, Y(328.02), 153.07, Y(347.1), CINZA);
  tx(11.9055, Y(329.0721), 'TRIBUTAÇÃO MUNICIPAL (ISSQN)', ROT7);
  campo(1, Y(328.9221), 'Tipo de Tributação do ISSQN', TRIB_ISS[t(tribMun, 'tribISSQN')] || '-');
  campo(2, Y(328.9221), 'Município / Sigla UF / País de Incidência do ISSQN', `${xLocIncid || '-'} / ${ufIncid || '-'} / -`);
  const vBC = n(vNf, 'vBC'); const pAliq = n(vNf, 'pAliqAplic'); const vISS = n(vNf, 'vISSQN');
  campo(0, Y(347.9963), 'BC ISSQN', vBC === '' ? '-' : brl(vBC));
  campo(1, Y(347.9963), 'Alíquota Aplicada', pAliq === '' ? '-' : pct(pAliq));
  campo(2, Y(347.9963), 'Retenção do ISSQN', RET_ISS[t(tribMun, 'tpRetISSQN')] || '-');
  campo(3, Y(347.9963), 'ISSQN Apurado', vISS === '' ? '-' : brl(vISS));

  // ---------------- tributação federal
  sep4(Y(366.42)); caixa(8.5, Y(366.67), 153.07, Y(385.74), CINZA);
  tx(11.9055, Y(367.7206), 'TRIBUTAÇÃO FEDERAL (EXCETO CBS)', ROT7);
  const pc = um(tribFed, 'piscofins');
  const vIRRF = n(tribFed, 'vRetIRRF'); const vCP = n(tribFed, 'vRetCP'); const vCSLL = n(tribFed, 'vRetCSLL');
  const tpRetPC = t(pc, 'tpRetPisCofins'); const vPis = n(pc, 'vPis'); const vCof = n(pc, 'vCofins');
  const retidas = tpRetPC && tpRetPC !== '0' ? (Number(vPis || 0) + Number(vCof || 0) + Number(vCSLL || 0)) : vCSLL;
  campo(1, Y(367.5706), 'IRRF', vIRRF === '' ? '-' : brl(vIRRF));
  campo(2, Y(367.5706), 'Contribuição Previdenciária - Retida', vCP === '' ? '-' : brl(vCP));
  campo(3, Y(367.5706), 'Contribuições Sociais - Retidas', retidas === '' || !Number(retidas) ? '-' : brl(retidas));
  campo(0, Y(386.6448), 'PIS - Débito Apuração Própria', pc && (!tpRetPC || tpRetPC === '0') && vPis !== '' ? brl(vPis) : '-');
  campo(1, Y(386.6448), 'COFINS - Débito Apuração Própria', pc && (!tpRetPC || tpRetPC === '0') && vCof !== '' ? brl(vCof) : '-');
  campo(2, Y(386.6448), 'Descrição Contrib. Sociais - Retidas', { 3: 'PIS/COFINS/CSLL', 4: 'PIS/COFINS' }[tpRetPC] || (Number(vCSLL) ? 'CSLL' : '-'));

  // ---------------- IBS / CBS (a NFS-e de 2026 sem o grupo IBSCBS sai com traços, como no portal)
  sepCols(Y(405.07), [[0, 1], [1, 2], [2, 4]]); caixa(8.5, Y(405.32), 153.07, Y(424.39), CINZA);
  tx(11.9055, Y(406.369), 'TRIBUTAÇÃO IBS / CBS', ROT7);
  campo(1, Y(406.2191), 'CST / cClassTrib', '- / -');
  campo(2, Y(406.2191), 'Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF', '- / - / - / -');
  campo(0, Y(425.2933), 'Exclusões e Reduções da Base de Cálculo', 'R$ 0,00');
  campo(1, Y(425.2933), 'Base de Cálculo Após Exclusões e Reduções', '-');
  campo(2, Y(425.2933), 'Red. Alíquota IBS / Red. Alíquota CBS', '- / - / -');
  campo(3, Y(425.2933), 'Alíquota - IBS UF / IBS Mun', '- / -');
  campo(0, Y(444.3675), 'Alíq. Efetiva Municipal - IBS', '-'); campo(1, Y(444.3675), 'Valor Apurado Municipal - IBS', '-');
  campo(2, Y(444.3675), 'Alíq. Efetiva Estadual - IBS', '-'); campo(3, Y(444.3675), 'Valor Apurado Estadual - IBS', '-');
  campo(0, Y(463.4417), 'Valor Total Apurado - IBS', '-'); campo(1, Y(463.4417), 'Alíquota - CBS', '-');
  campo(2, Y(463.4417), 'Alíquota Efetiva - CBS', '-'); campo(3, Y(463.4417), 'Valor Total Apurado - CBS', '-');

  // ---------------- valores
  sep4(Y(481.87)); caixa(8.5, Y(482.12), 153.07, Y(501.19), CINZA); caixa(442.2, Y(501.19), 586.77, Y(520.26), CINZA);
  tx(11.9055, Y(483.166), 'VALOR TOTAL DA NFS-e', ROT7);
  const vServ = n(vals, 'vServPrest', 'vServ'); const vDI = n(vals, 'vDescCondIncond', 'vDescIncond'); const vDC = n(vals, 'vDescCondIncond', 'vDescCond');
  campo(1, Y(483.016), 'VALOR DA OPERAÇÃO / SERVIÇO', brl(vServ));
  campo(2, Y(483.016), 'Desconto Incondicionado', vDI === '' ? '-' : brl(vDI));
  campo(3, Y(483.016), 'Desconto Condicionado', vDC === '' ? '-' : brl(vDC));
  const vRet = n(vNf, 'vTotalRet');
  campo(0, Y(502.0902), 'Total das Retenções (ISSQN / Federais)', vRet === '' || !Number(vRet) ? '-' : brl(vRet));
  campo(1, Y(502.0902), 'VALOR LÍQUIDO DA NFS-e', brl(n(vNf, 'vLiq') === '' ? vServ : n(vNf, 'vLiq')));
  campo(2, Y(502.0902), 'Total do IBS/CBS', 'R$ 0,00');
  campo(3, Y(502.0902), 'VALOR LÍQUIDO DA NFS-e + IBS/CBS', 'R$ 0,00');

  // ---------------- informações complementares
  linha(8.5, 586.77, Y(520.51));
  tx(11.9055, Y(521.8144), 'INFORMAÇÕES COMPLEMENTARES', ROT7);
  const info = [];
  const xInf = t(serv, 'infoCompl', 'xInfComp'); if (xInf) info.push(...quebra(xInf, 570));
  const sn = t(totTrib, 'pTotTribSN');
  const fed = t(totTrib, 'pTotTrib', 'pTotTribFed'); const est = t(totTrib, 'pTotTrib', 'pTotTribEst'); const mun = t(totTrib, 'pTotTrib', 'pTotTribMun');
  if (sn !== '') info.push(`Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Alíquota no Simples Nacional: ${pct(sn)}`);
  else if (fed !== '' || est !== '' || mun !== '') info.push(`Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais ${pct(fed || 0)} Estaduais ${pct(est || 0)} Municipais ${pct(mun || 0)}`);
  info.forEach((l, i) => tx(11.9055, Y(541.9118) + i * LINHA, l, VAL7));

  // ---------------- rodapé (fixo no fim da folha)
  for (const [a, b] of [[8.5, 154.07], [153.07, 298.64], [297.64, 587.77]]) { linha(a, b, 795.8, 1); linha(a, b, 815.88, 1); }
  vlin(9.0, 796.3, 816.38); vlin(153.57, 796.3, 816.38); vlin(298.14, 796.3, 816.38); vlin(587.27, 796.3, 816.38);
  tx(12.9055, 797.2037, 'DATA CIENTIFICAÇÃO:', ROT6); tx(157.4724, 797.2037, 'IDENTIFICAÇÃO E ASSINATURA', ROT6); tx(302.0394, 797.2037, 'N° NFS-e / CHAVE NFS-e', ROT6);
  tx(302.0394, 804.1263, `${t(inf, 'nNFSe')} / ${chave}`, VAL7);

  // moldura da folha
  els.push(sv('rect', { x: 5, y: 5, width: 585, height: 832, fill: 'none', stroke: '#000', 'stroke-width': 1 }));
  if (t(dps, 'tpAmb') === '2') els.push(sv('text', { x: 297.5, y: 470, 'text-anchor': 'middle', 'font-size': 40, 'font-weight': 'bold', 'font-family': F_TIT, fill: 'rgba(200,0,0,.18)', transform: 'rotate(-30 297.5 421)' }, 'SEM VALOR FISCAL'));
  const svg = sv('svg', { xmlns: NS, viewBox: '0 0 595 842', width: '595pt', height: '842pt' });
  svg.style.cssText = 'display:block;font-kerning:none;font-feature-settings:"kern" 0;text-rendering:geometricPrecision';
  for (const e of els) svg.appendChild(e);
  const folha = h('div', { class: 'danfse2', 'data-chave': chave || '', style: { width: '595pt', height: '842pt', background: '#fff', overflow: 'hidden', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } });
  // 1.31: na impressão a nota cabe numa folha só, em qualquer navegador (o do iPhone põe margem e cabeçalho próprios e não deixa tirar)
  folha.append(h('style', {}, FACE + '@page{size:A4 portrait;margin:8mm}@media print{html,body{margin:0!important;padding:0!important;background:#fff!important}.danfse2{width:182mm!important;height:257mm!important;margin:0 auto!important;overflow:hidden!important;break-inside:avoid;page-break-inside:avoid;break-after:avoid;page-break-after:avoid}.danfse2 svg{width:182mm!important;height:257mm!important}}'), svg);
  return folha;
}
