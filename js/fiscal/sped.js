// apura. — motor da EFD ICMS/IPI (SPED Fiscal): leitura, edição das ENTRADAS e recálculo
// Regras do documento "apura_regras_apuracao_icms_v1": só C100/C170/C190 de entrada mudam; E110, E510, E520 e bloco 9 são recalculados.
// O arquivo é lido e gravado byte a byte (latin-1) com a quebra de linha original.

export const num = (s) => (s === undefined || s === null || s === '' ? 0 : Number(String(s).replace(',', '.')) || 0);
const cents = (s) => Math.round(num(s) * 100);
export const fmt = (c) => { const neg = c < 0; c = Math.abs(Math.round(c)); const s = String(Math.floor(c / 100)) + ',' + String(c % 100).padStart(2, '0'); return (neg ? '-' : '') + s; };
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------- tipos de classificação (tabela do documento)
// cfop: três últimos dígitos (o primeiro dígito segue a nota) · cred: crédito de ICMS · pis: CST PIS/COFINS
export const TIPOS = {
  insumo: { nome: 'Insumo (matéria-prima, embalagem)', cfop: '101', cfopST: '401', cred: true, pis: '50' },
  compl_insumo: { nome: 'Complementar de ICMS de insumo', cfop: '101', cred: true, pis: '98' },
  revenda: { nome: 'Revenda', cfop: '102', cfopST: '403', cred: true, pis: '50' },
  transf_ind: { nome: 'Transferência para industrialização (com ICMS)', cfop: '151', cred: true, pis: '98' },
  transf_rev: { nome: 'Transferência para revenda (com ICMS)', cfop: '152', cred: true, pis: '98' },
  transf_ind_sem: { nome: 'Transferência para industrialização (sem ICMS)', cfop: '151', cred: false, pis: '98' },
  transf_rev_sem: { nome: 'Transferência para revenda (sem ICMS)', cfop: '152', cred: false, pis: '98' },
  remessa_emb: { nome: 'Remessa de embalagens sem ICMS', cfop: '151', cred: false, pis: '98' },
  transf_ativo: { nome: 'Transferência de bem do ativo', cfop: '552', cred: false, pis: '98' },
  saldo_credor: { nome: 'Transferência de saldo credor (art. 56)', cfop: '602', cred: false, pis: '98', cst: '41' },
  bonif_insumo: { nome: 'Bonificação de insumo', cfop: '910', cred: true, pis: '98' },
  bonif_outro: { nome: 'Bonificação (não é insumo)', cfop: '910', cred: false, pis: '98' },
  fat_futura: { nome: 'Simples faturamento de entrega futura', cfop: '922', cred: false, pis: '98' },
  rem_futura: { nome: 'Remessa de entrega futura (insumo)', cfop: '116', cred: true, pis: '50' },
  venda_ordem: { nome: 'Remessa em venda à ordem', cfop: '923', cred: false, pis: '98' },
  imob_prod: { nome: 'Imobilizado ligado à produção/estoque', cfop: '551', cfopST: '406', cred: true, pis: '98', imob: true },
  imob_adm: { nome: 'Imobilizado administrativo/comodato', cfop: '551', cfopST: '406', cred: false, pis: '70' },
  uso_epi: { nome: 'Uso e consumo – EPI', cfop: '556', cfopST: '407', cred: false, pis: '70', grupo: 'uso' },
  uso_maq: { nome: 'Uso e consumo – Máquinas', cfop: '556', cfopST: '407', cred: false, pis: '70', grupo: 'uso' },
  uso_manut: { nome: 'Uso e consumo – Manutenção', cfop: '556', cfopST: '407', cred: false, pis: '70', grupo: 'uso' },
  uso_escrit: { nome: 'Uso e consumo – Escritório', cfop: '556', cfopST: '407', cred: false, pis: '70', grupo: 'uso' },
  uso: { nome: 'Uso e consumo – Diversos', cfop: '556', cfopST: '407', cred: false, pis: '70', grupo: 'uso' },
  combustivel: { nome: 'Combustível e lubrificante', cfop: '653', cred: false, pis: '70', mono: true },
  alheio: { nome: 'Item alheio à atividade', cfop: '556', cfopST: '407', cred: false, pis: '70' },
  ind_terceiros: { nome: 'Industrialização por terceiros', cfop: '125', cred: null, pis: '70' },
  devolucao: { nome: 'Devolução de venda', cfop: '201', cfopST: '410', cred: true, pis: '98' },
  par_devol: { nome: 'Par venda/devolução (mantém CFOP)', cfop: null, cred: true, pis: '98' },
  manter: { nome: 'Manter como está', cfop: null, cred: null, pis: null },
};
export const ORDEM_TIPOS = ['insumo', 'revenda', 'uso_epi', 'uso_maq', 'uso_manut', 'uso_escrit', 'uso', 'imob_prod', 'imob_adm', 'bonif_insumo', 'bonif_outro', 'compl_insumo', 'transf_ind', 'transf_rev', 'transf_ind_sem', 'transf_rev_sem', 'remessa_emb',
  'transf_ativo', 'rem_futura', 'fat_futura', 'venda_ordem', 'combustivel', 'alheio', 'ind_terceiros', 'devolucao', 'par_devol', 'saldo_credor', 'manter'];

// uso e consumo separado como os acumuladores do Domínio: EPI, Máquinas, Manutenção, Escritório e Diversos
// Máquinas: peças e componentes das máquinas e equipamentos (e lubrificante de máquina); Manutenção: geral e predial
const RX_MAQ = /\b(ROLAMENTOS?|CORREIAS?|MOTOR(ES)? (ELETRICOS?|TRIFASICOS?|MONOFASICOS?|WEG)|MOTORREDUTOR(ES)?|MOTOREDUTOR(ES)?|REDUTOR(ES)?|ENGRENAGE(M|NS)|MANCA(L|IS)|RETENTOR(ES)?|COMPRESSOR(ES)?|BOMBAS?|VALVULAS? SOLENOIDES?|SOLENOIDE|RESISTENCIAS?|PLACAS? ELETRONICAS?|CONTATORA?S?|CONTATOR(ES)?|RELES?|INVERSOR(ES)? DE FREQUENCIA|SENSOR(ES)?|TERMOSTATOS?|PRESSOSTATOS?|ACOPLAMENTOS?|POLIAS?|CORRENTES? (DE )?(TRANSMISSAO|ROLOS?)|ROSCA SEM FIM|O-?RINGS?|ANEL (DE )?VEDACAO|ANEIS? ORING|GAXETAS?|SELOS? MECANICOS?|PALHETAS?|LAMINAS?|NAVALHAS?|ESTEIRAS?|BICOS? INJETOR(ES)?|GAS REFRIGERANTE|FLUIDO REFRIGERANTE|R ?404A?|R ?22\b|GRAXA|OLEO (HIDRAULICO|LUBRIFICANTE|DE CORTE|PARA COMPRESSOR)|LUBRIFICANTES?|PECAS? (DE|PARA) (MAQUINAS?|EQUIPAMENTOS?)|REPARO (DE|PARA) MAQUINA)\b/;
const RX_EPI = /\b(EPI|LUVAS?|BOTAS?|BOTINAS?|CAPACETES?|PROTETOR (AURICULAR|SOLAR|FACIAL)|OCULOS (DE )?(PROTE|SEGURAN)|MASCARAS?|RESPIRADOR|AVENTAL|CINTO (DE )?SEGURAN|TALABARTE|PERNEIRA|MANGOTE|TOUCA|PROTETOR)\b/;
const RX_ESC = /\b(PAPEL A4|PAPEL SULFITE|SULFITE|RESMAS?|CANETAS?|LAPIS|GRAMPOS?|GRAMPEADOR|CLIPS?|PASTAS?|ENVELOPES?|TONER|CARTUCHOS?|ETIQUETAS?|CADERNOS?|MARCA[ -]?TEXTO|CORRETIVO|FITA ADESIVA|DUREX|BORRACHA|REGUA|CALCULADORA|AGENDA|BLOCO (DE )?NOTAS|POST[ -]?IT|PERFURADOR|ARQUIVO MORTO|BOBINA (TERMICA|PAPEL)|PAPEL (TERMICO|BOBINA))\b/;
const RX_MAN = /\b(CIMENTO|AREIA|BRITA|TIJOLOS?|ARGAMASSA|REJUNTE|TINTAS?|MASSA (CORRIDA|ACRILICA)|SELADOR|VERNIZ|PINCEL|ROLO DE PINTURA|LIXA|PARAFUSOS?|PREGOS?|BUCHAS?|TUBOS?|CONEXAO|CONEXOES|JOELHO|REGISTRO|TORNEIRA|VALVULA|FIO|FIOS|CABO ELETRICO|DISJUNTOR|TOMADA|INTERRUPTOR|LAMPADAS?|REATOR|PISO|CERAMICA|PORCELANATO|AZULEJO|VASO SANITARIO|PIA|CUBA|CHUVEIRO|DUCHA|FECHADURA|DOBRADICA|SILICONE|IMPERMEABILIZANTE|TELHAS?|CAIXA D.?AGUA|PNEUS?|OLEO (DE )?MOTOR|FILTRO (DE )?(OLEO|AR|COMBUSTIVEL)|PASTILHA (DE )?FREIO|LONA (DE )?FREIO|DISCO DE FREIO|CORREIA|AMORTECEDOR|ROLAMENTO|BATERIA|VELA (DE )?IGNICAO|EMBREAGEM|MANUTENCAO|REPARO|CONSERTO)\b/;
export function subUso(desc, ncm = '') {
  const d = String(desc || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(); const n = String(ncm || '');
  if (RX_EPI.test(d) || /^(6116|6216|6506|9004)/.test(n)) return 'uso_epi';
  if (RX_ESC.test(d) || /^(4802|4817|4820|9608|9609|9610|9611|3215)/.test(n)) return 'uso_escrit';
  if (RX_MAQ.test(d) || /^(4010|8409|8412|841(3|4)9|8418(9|69)|84199|84219|84229|84389|8431|8466|8482|8483|8484|8487|8501|85049|8505|8533|90(25|26|32))/.test(n)) return 'uso_maq';
  if (RX_MAN.test(d) || /^(2505|2517|2522|2523|3208|3209|3210|3214|3917|3922|6810|690[4-8]|6910|7318|7308|8301|8302|8481|8536|8539|8544|4011|8507|8511|8708)/.test(n)) return 'uso_manut';
  return 'uso';
}

// ---------------------------------------------------------------- leitura
export function bytesParaTexto(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return s; }
export function textoParaBytes(t) { const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 0xFF; return b; }

export function lerSpedEfd(texto) {
  const eol = texto.includes('\r\n') ? '\r\n' : '\n';
  const linhas = texto.split(eol);
  const fimArquivo = linhas.length && linhas[linhas.length - 1] === '' ? (linhas.pop(), true) : false;
  const L = linhas.map((l) => l.split('|'));
  const z = L.find((r) => r[1] === '0000');
  if (!z) throw new Error('Não é um arquivo da EFD ICMS/IPI (falta o registro 0000)');
  const part = {}, prod = {};
  for (const r of L) { if (r[1] === '0150') part[r[2]] = { nome: r[3], cnpj: r[5] || r[6] || '', cod_mun: r[8] }; else if (r[1] === '0200') prod[r[2]] = { desc: r[3], ncm: r[8] }; }
  const docs = []; let cur = null;
  L.forEach((r, i) => {
    const reg = r[1];
    if (reg === 'C100') { cur = { i, r, filhos: [i], c170: [], c190: [] }; docs.push(cur); }
    else if (cur && reg && reg.startsWith('C1') ) { cur.filhos.push(i); if (reg === 'C170') cur.c170.push(i); if (reg === 'C190') cur.c190.push(i); }
    else if (reg && !reg.startsWith('C1')) cur = null;
  });
  const dt = (s) => (s && s.length === 8 ? `${s.slice(4)}-${s.slice(2, 4)}-${s.slice(0, 2)}` : '');
  return { eol, fimArquivo, L, part, prod, docs, cnpj: z[7], nome: z[6], uf: z[9], ie: z[10] || '', ini: dt(z[4]), fim: dt(z[5]),
    entradas: docs.filter((d) => d.r[2] === '0'), dt };
}

// itens de uma nota de entrada (C170; se não houver, o próprio C190 vira "item")
export function itensDaNota(sp, d) {
  if (d.c170.length) return d.c170.map((i) => { const r = sp.L[i]; return { tipoLinha: 'C170', i, n: r[2], cod: r[3], desc: r[4] || sp.prod[r[3]]?.desc || '', ncm: sp.prod[r[3]]?.ncm || '',
    qtd: num(r[5]), un: r[6] || '', vItem: num(r[7]), vDesc: num(r[8]), cst: r[10], cfop: r[11], bc: num(r[13]), aliq: num(r[14]), icms: num(r[15]), cstIpi: r[20], ipi: num(r[24]) }; });
  return d.c190.map((i, k) => { const r = sp.L[i]; return { tipoLinha: 'C190', i, n: String(k + 1), cod: '', desc: 'Resumo da nota (C190)', ncm: '',
    vItem: num(r[5]), vDesc: 0, cst: r[2], cfop: r[3], bc: num(r[6]), aliq: num(r[4]), icms: num(r[7]), cstIpi: '', ipi: num(r[11]) }; });
}
export function infoNota(sp, d) {
  const r = d.r; const p = sp.part[r[4]] || {};
  return { numero: String(Number(r[8])), serie: r[7], cod_sit: r[6], chave: r[9], emissao: sp.dt(r[10]), entrada: sp.dt(r[11]), vDoc: num(r[12]), vIcms: num(r[22]), vIpi: num(r[25]),
    emit: { nome: p.nome || r[4], cnpj: p.cnpj || '', uf: ufMun(p.cod_mun) }, ind_emit: r[3], cod_mod: r[5] };
}
const UF = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };
const ufMun = (m) => UF[String(m || '').slice(0, 2)] || '';

// ---------------------------------------------------------------- diagnóstico
export function diagnostico(sp) {
  const ent = sp.entradas;
  const canceladas = ent.filter((d) => ['02', '03', '04', '05'].includes(d.r[6]));
  const avulsas = ent.filter((d) => d.r[6] === '08' || (Number(d.r[7]) >= 890 && Number(d.r[7]) <= 899));
  const validas = ent.filter((d) => !canceladas.includes(d) && !avulsas.includes(d));
  const csosn = [], cst60 = [], ipiDesc = [], semItens = [], acimaInter = [];
  for (const d of validas) {
    if (!d.c170.length) semItens.push(d);
    const its = itensDaNota(sp, d);
    if (its.some((x) => x.cst.length === 3 && /^\d(01|02|03)$/.test(x.cst) && Number(x.cst) > 100)) csosn.push(d);
    if (its.some((x) => /^\d60$/.test(x.cst) && x.icms > 0)) cst60.push(d);
    const desc = num(d.r[14]), ipi = num(d.r[25]); if (ipi > 0 && Math.abs(ipi - desc) < 0.005) ipiDesc.push(d);
    const info = infoNota(sp, d);
    if (info.emit.uf && info.emit.uf !== sp.uf && its.some((x) => x.aliq > 12.001 && x.icms > 0)) acimaInter.push(d);
  }
  const creditoC = ent.reduce((s, d) => s + d.c190.reduce((t, i) => t + num(sp.L[i][7]), 0), 0);
  const e110 = sp.L.find((r) => r[1] === 'E110');
  return { notas: ent.length, canceladas, avulsas, validas, csosn, cst60, ipiDesc, semItens, acimaInter, creditoC: r2(creditoC), e110: e110 ? { debitos: num(e110[2]), creditos: num(e110[6]), saldoAnt: num(e110[10]), recolher: num(e110[13]), transportar: num(e110[14]) } : null };
}

// ---------------------------------------------------------------- sugestão de tipo para um item
export function sugerirTipo(x, info, ctx = {}) {
  const c3 = String(x.cfop).slice(1);
  const mem = ctx.memoria?.(x, info); if (mem) return { tipo: mem, por: 'já classificado antes' };
  if (/^(201|202|410|411)$/.test(c3) && info.ind_emit === '0') return { tipo: 'devolucao', por: 'CFOP de devolução' };
  if (c3 === '151' || c3 === '152') return { tipo: c3 === '151' ? 'transf_ind' : 'transf_rev', por: `CFOP ${x.cfop}` };
  if (c3 === '552' || c3 === '557') return { tipo: 'transf_ativo', por: `CFOP ${x.cfop}` };
  if (c3 === '602') return { tipo: 'saldo_credor', por: `CFOP ${x.cfop}` };
  if (c3 === '910' || c3 === '911') return { tipo: 'bonif_insumo', por: `CFOP ${x.cfop}` };
  if (c3 === '922') return { tipo: 'fat_futura', por: `CFOP ${x.cfop}` };
  if (c3 === '116' || c3 === '117') return { tipo: 'rem_futura', por: `CFOP ${x.cfop}` };
  if (c3 === '923') return { tipo: 'venda_ordem', por: `CFOP ${x.cfop}` };
  if (c3 === '551' || c3 === '406') return { tipo: 'imob_prod', por: `CFOP ${x.cfop}` };
  if (c3 === '556' || c3 === '407') return { tipo: 'uso', por: `CFOP ${x.cfop}` };
  if (c3 === '653' || /^2710|^2711/.test(x.ncm)) return { tipo: 'combustivel', por: c3 === '653' ? `CFOP ${x.cfop}` : 'NCM de combustível' };
  if (c3 === '101' || c3 === '401') return { tipo: 'insumo', por: `CFOP ${x.cfop}` };
  const fr = ctx.fronteira?.(x, info);
  if (fr) return { tipo: { insumo: 'insumo', embalagem: 'insumo', revenda: 'revenda', uso: 'uso', ativo: 'imob_prod' }[fr] || null, por: 'classificação do Fronteira' };
  return { tipo: null, por: '' };
}

// ---------------------------------------------------------------- edição
// decisoes: { [indiceLinhaC170ouC190]: { tipo, credito?(true/false/undefined) } }
// opcoes: { remover: Set(indice C100), imobCIAP: bool, limitarInter: bool }
export function editar(sp, decisoes, opcoes = {}) {
  const L = sp.L.map((r) => r.slice());
  const remover = opcoes.remover || new Set();
  const mudancas = [];
  const novosC190 = new Map();   // índice do 1º C190 antigo -> linhas novas
  const apagar = new Set();
  const somaPisCof = new Map();
  const e510 = new Map();        // cfop|cstIpi -> {cont, bc, ipi} (só entradas)

  for (const d of sp.entradas) {
    if (remover.has(d.i)) { d.filhos.forEach((k) => apagar.add(k)); mudancas.push({ tipo: 'removida', nota: infoNota(sp, d) }); continue; }
    const its = itensDaNota(sp, d);
    const temItens = d.c170.length > 0;
    // ----- aplica a decisão em cada item
    const novo = its.map((x) => {
      const dec = decisoes[x.i]; const t = dec && (TIPOS[dec.tipo] || (dec.forcar ? TIPOS.manter : null));
      const r = L[x.i]; const antes = { cst: x.cst, cfop: x.cfop, bc: x.bc, aliq: x.aliq, icms: x.icms };
      const origem = x.cst.length === 3 && Number(x.cst) > 100 && /^\d(01|02|03)$/.test(x.cst) && !/^[0-8]00$/.test(x.cst) ? '0' : (x.cst[0] || '0');
      let cst = x.cst, cfop = x.cfop, bc = cents(temItens ? r[13] : r[6]), aliq = temItens ? r[14] : r[4], icms = cents(temItens ? r[15] : r[7]);
      // correções do Domínio, mesmo sem decisão: CSOSN no campo CST
      if (/^\d(101|102|103|201|202|203|300|400|500|900)$/.test('0' + x.cst) && x.cst.length === 3 && Number(x.cst) > 100) cst = '090'.replace(/^0/, origem);
      if (dec?.forcar) { const f = dec.forcar; cst = f.cst; cfop = f.cfop; bc = cents(f.bc); aliq = f.aliq; icms = cents(f.icms); }
      else if (t && dec.tipo !== 'manter') {
        if (t.cfop) {
          // item com ST: pelo CFOP de origem ou pelo CST (10, 30, 60, 70 = ICMS cobrado por substituição)
          const comST = /^\d(401|403|405|406|407|410|411)$/.test(x.cfop) || /^\d(10|30|60|70)$/.test(x.cst);
          const st = comST && t.cfopST ? t.cfopST.slice(-3) : t.cfop;
          cfop = x.cfop[0] + st;
        }
        let cred = dec.credito ?? t.cred;
        if (t.imob && opcoes.imobCIAP) cred = false;   // CIAP: crédito pelo bloco G (1/48), não na nota
        if (cred === null) cred = icms > 0;
        if (t.cst) cst = origem + t.cst.padStart(2, '0');
        else if (cred && icms > 0) { if (/^\d60$/.test(cst)) cst = origem + '00'; if (/^\d90$/.test(cst) && x.cst !== cst) cst = origem + '00'; }
        else if (cred && icms === 0) { if (/^\d50$/.test(cst)) cst = origem + '90'; /* suspensão sem destaque vira 90; isenta (40/41) mantém */ }
        if (!cred) { bc = 0; icms = 0; aliq = '0,00'; cst = t.mono && /61$/.test(x.cst) ? x.cst : origem + '90'; }
        if (cred && dec.limite !== undefined && icms > dec.limite) icms = dec.limite;
      }
      if (!dec?.forcar && /90$/.test(cst) && icms === 0) { bc = 0; aliq = '0,00'; }
      return { x, dec, t, cst, cfop, bc, aliq, icms, antes };
    });
    // ----- C190 novo: rateio do VL_OPR, ST, RED_BC e IPI do grupo original entre os itens (valor líquido)
    const share = new Map(); novo.forEach((_, k) => share.set(k, { opr: 0, bcst: 0, st: 0, red: 0, ipi: 0 }));
    if (temItens) {
      const grp = new Map();
      novo.forEach((n, k) => { const kk = `${n.x.cst}|${n.x.cfop}|${num(L[n.x.i][14])}`; if (!grp.has(kk)) grp.set(kk, []); grp.get(kk).push(k); });
      for (const ci of d.c190) {
        const c = sp.L[ci]; const idxs = grp.get(`${c[2]}|${c[3]}|${num(c[4])}`) || [];
        if (!idxs.length) continue;
        const w = idxs.map((k) => cents(L[novo[k].x.i][7]) - cents(L[novo[k].x.i][8])); const tw = w.reduce((a, b) => a + b, 0);
        for (const [f, pos] of [['opr', 5], ['bcst', 8], ['st', 9], ['red', 10], ['ipi', 11]]) {
          const tot = cents(c[pos]); let acc = 0;
          idxs.forEach((k, j) => { const v = j < idxs.length - 1 ? (tw ? Math.round(tot * w[j] / tw) : 0) : tot - acc; if (j < idxs.length - 1) acc += v; share.get(k)[f] += v; });
        }
      }
    } else novo.forEach((n, k) => { const c = sp.L[n.x.i]; Object.assign(share.get(k), { opr: cents(c[5]), bcst: cents(c[8]), st: cents(c[9]), red: cents(c[10]), ipi: cents(c[11]) }); });
    const grupos = new Map();
    novo.forEach((n, k) => {
      const kk = `${n.cst}|${n.cfop}|${fmtAliq(n.aliq)}`;
      if (!grupos.has(kk)) grupos.set(kk, { cst: n.cst, cfop: n.cfop, aliq: fmtAliq(n.aliq), opr: 0, bc: 0, icms: 0, bcst: 0, st: 0, red: 0, ipi: 0, obs: temItens ? '' : (sp.L[n.x.i][12] || '') });
      const g = grupos.get(kk); const s = share.get(k);
      g.opr += s.opr; g.bc += n.bc; g.icms += n.icms; g.bcst += s.bcst; g.st += s.st; g.red += s.red; g.ipi += s.ipi;
      // E510 (entradas)
      const cstIpi = temItens ? (L[n.x.i][20] || '') : '03';
      const ke = `${n.cfop}|${cstIpi}`; if (!e510.has(ke)) e510.set(ke, { cont: 0, bc: 0, ipi: 0 });
      const e = e510.get(ke); e.cont += s.opr; e.ipi += s.ipi; if (s.ipi > 0) e.bc += s.opr;
    });
    for (const g of grupos.values()) if (g.icms === 0) g.red = 0;
    const linhas190 = [...grupos.values()].sort((a, b) => a.cfop.localeCompare(b.cfop) || a.cst.localeCompare(b.cst) || num(a.aliq) - num(b.aliq)).map((g) => ['', 'C190', g.cst, g.cfop, g.aliq, fmt(g.opr), fmt(g.bc), fmt(g.icms), fmt(g.bcst), fmt(g.st), fmt(g.red), fmt(g.ipi), g.obs, '']);
    d.c190.forEach((k, j) => { if (j === 0) novosC190.set(k, linhas190); else apagar.add(k); });
    // ----- C170 e PIS/COFINS
    let pis = 0, cof = 0;
    novo.forEach((n) => {
      if (!temItens) return;
      const r = L[n.x.i];
      if (n.dec?.forcar) { r[10] = n.cst; r[11] = n.cfop; r[13] = fmt(n.bc); r[14] = n.aliq; r[15] = fmt(n.icms); for (const [k, v] of Object.entries(n.dec.forcar.pis || {})) r[k] = v; }
      else if (n.t && n.dec.tipo !== 'manter') {
        r[10] = n.cst; r[11] = n.cfop; r[13] = fmt(n.bc); r[14] = fmtAliq(n.aliq); r[15] = fmt(n.icms);
        const cp = n.t.pis;
        if (cp === '50') {
          const base = cents(r[7]) - cents(r[8]) - n.icms;
          r[25] = '50'; r[26] = fmt(base); r[27] = '1,6500'; r[28] = r[28] ? '0,000' : r[28]; r[29] = r[29] ? '0,0000' : r[29]; r[30] = fmt(Math.round(base * 0.0165));
          r[31] = '50'; r[32] = fmt(base); r[33] = '7,6000'; r[34] = r[34] ? '0,000' : r[34]; r[35] = r[35] ? '0,0000' : r[35]; r[36] = fmt(Math.round(base * 0.076));
        } else if (cp) {
          r[25] = cp; r[26] = '0,00'; r[27] = '0,0000'; r[30] = '0,00'; r[31] = cp; r[32] = '0,00'; r[33] = '0,0000'; r[36] = '0,00';
        }
      } else { r[10] = n.cst; if (n.cst !== n.x.cst && /90$/.test(n.cst)) { r[13] = '0,00'; r[14] = '0,00'; r[15] = '0,00'; } }
      pis += cents(r[30]); cof += cents(r[36]);
      const depois = { cst: r[10], cfop: r[11], bc: num(r[13]), aliq: num(r[14]), icms: num(r[15]) };
      if (JSON.stringify(depois) !== JSON.stringify({ ...n.antes, bc: n.antes.bc, aliq: n.antes.aliq, icms: n.antes.icms }))
        mudancas.push({ tipo: 'item', nota: infoNota(sp, d), item: n.x, classe: n.dec?.tipo || 'correção', antes: n.antes, depois });
    });
    if (!temItens) novo.forEach((n) => { const g = { cst: n.cst, cfop: n.cfop, bc: n.bc / 100, aliq: num(n.aliq), icms: n.icms / 100 };
      if (g.cst !== n.antes.cst || g.cfop !== n.antes.cfop || Math.abs(g.icms - n.antes.icms) > 0.001) mudancas.push({ tipo: 'item', nota: infoNota(sp, d), item: n.x, classe: n.dec?.tipo || 'correção', antes: n.antes, depois: g }); });
    // ----- C100 = soma do C190 / C170
    const c = L[d.i];
    const sb = linhas190.reduce((s, x) => s + cents(x[6]), 0), si = linhas190.reduce((s, x) => s + cents(x[7]), 0), sipi = linhas190.reduce((s, x) => s + cents(x[11]), 0);
    c[21] = fmt(sb); c[22] = fmt(si); c[25] = fmt(sipi);
    if (temItens) { c[26] = fmt(pis); c[27] = fmt(cof); }
    somaPisCof.set(d.i, { pis, cof });
  }

  // ----- monta o arquivo novo
  const out = [];
  L.forEach((r, i) => {
    if (apagar.has(i)) return;
    if (novosC190.has(i)) { out.push(...novosC190.get(i)); return; }
    out.push(r);
  });
  // ----- E110: créditos = créditos originais + diferença do ICMS das entradas (C190)
  const credAntes = sp.entradas.reduce((s, d) => s + d.c190.reduce((t, k) => t + cents(sp.L[k][7]), 0), 0);
  const credDepois = out.filter((r) => r[1] === 'C190').reduce((s, r) => s, 0);
  let cDep = 0; { let entrada = false; for (const r of out) { if (r[1] === 'C100') entrada = r[2] === '0'; else if (r[1] === 'C190' && entrada) cDep += cents(r[7]); else if (r[1] && !r[1].startsWith('C1')) entrada = false; } }
  void credDepois;
  const e = out.find((r) => r[1] === 'E110');
  let e110 = null;
  if (e) {
    const antes = { creditos: cents(e[6]), apurado: cents(e[11]), recolher: cents(e[13]), transportar: cents(e[14]) };
    e[6] = fmt(cents(e[6]) - credAntes + cDep);
    // crédito do garantido pago (só revenda): um E111 PB020012 com um E112 por DAR; entra no campo 08 (ajustes a crédito)
    const gar = opcoes.garantido;
    if (gar && gar.valor > 0) {
      const iE = out.indexOf(e);
      const jaTem = out.some((r) => r[1] === 'E111' && r[2] === 'PB020012');
      if (jaTem) gar.jaExistia = true;
      else {
        let pos = iE + 1; while (pos < out.length && ['E111', 'E112', 'E113'].includes(out[pos][1])) pos++;
        const novos = [['', 'E111', 'PB020012', `Garantido referente ao mês ${gar.ref}`, fmt(gar.valor), '']];
        for (const nDar of gar.dars || []) if (nDar) novos.push(['', 'E112', String(nDar).replace(/\D/g, ''), '', '0', '', '', '']);
        out.splice(pos, 0, ...novos);
        e[8] = fmt(cents(e[8]) + gar.valor); gar.lancado = true;
      }
    }
    const deb = cents(e[2]) + cents(e[3]) + cents(e[4]) + cents(e[5]);
    const cred = cents(e[6]) + cents(e[7]) + cents(e[8]) + cents(e[9]) + cents(e[10]);
    const sld = deb - cred;
    e[11] = fmt(Math.max(0, sld)); e[13] = fmt(Math.max(0, sld - cents(e[12]))); e[14] = fmt(Math.max(0, -sld));
    e110 = { antes, depois: { creditos: cents(e[6]), apurado: cents(e[11]), recolher: cents(e[13]), transportar: cents(e[14]) } };
    // E116: se houver uma única obrigação de ICMS próprio (código 000) igual ao valor a recolher original, acompanha o novo valor
    const e116 = out.filter((r) => r[1] === 'E116');
    if (e116.length === 1 && e116[0][2] === '000' && cents(e116[0][3]) === antes.recolher && antes.recolher !== e110.depois.recolher) {
      if (e110.depois.recolher > 0) { e116[0][3] = fmt(e110.depois.recolher); e110.e116 = { antes: antes.recolher, depois: e110.depois.recolher }; }
      else { out.splice(out.indexOf(e116[0]), 1); e110.e116 = { antes: antes.recolher, depois: 0, removido: true }; }
    } else if (e116.length && antes.recolher !== e110.depois.recolher) e110.e116 = { manual: true };
  }
  // ----- E510 (entradas recalculadas; saídas como estão) e E520
  const e510Antigos = out.map((r, i) => [r, i]).filter(([r]) => r[1] === 'E510');
  if (e510Antigos.length) {
    const primeiro = e510Antigos[0][1];
    const saidas = e510Antigos.filter(([r]) => /^[567]/.test(r[2])).map(([r]) => r);
    const ent = [...e510.entries()].filter(([, v]) => v.cont || v.ipi || v.bc).map(([k, v]) => { const [cfop, cst] = k.split('|'); return ['', 'E510', cfop, cst, fmt(v.cont), fmt(v.bc), fmt(v.ipi), '']; });
    ent.sort((a, b) => a[2].localeCompare(b[2]) || a[3].localeCompare(b[3]));
    const novos = [...ent, ...saidas];
    const sem = out.filter((r) => r[1] !== 'E510'); const pos = out.slice(0, primeiro).filter((r) => r[1] !== 'E510').length;
    sem.splice(pos, 0, ...novos); out.length = 0; out.push(...sem);
    const e520 = out.find((r) => r[1] === 'E520');
    if (e520) {
      const credIpi = ent.reduce((s, r) => s + cents(r[6]), 0);
      e520[4] = fmt(credIpi);
      const saldo = cents(e520[3]) + cents(e520[5]) - cents(e520[2]) - credIpi - cents(e520[6]);
      e520[7] = fmt(Math.max(0, -saldo)); e520[8] = fmt(Math.max(0, saldo));
    }
  }
  recontarBlocos(out);

  const texto = out.map((r) => r.join('|')).join(sp.eol) + (sp.fimArquivo ? sp.eol : '');
  return { texto, linhas: out, mudancas, e110, creditoAntes: credAntes / 100, creditoDepois: cDep / 100, garantido: opcoes.garantido || null };
}
// encerramentos de bloco (x990), bloco 9 (9900) e 9999 recontados
export function recontarBlocos(out) {
  const cont = (pref) => out.filter((r) => r[1] && r[1][0] === pref).length;
  for (const r of out) if (r[1] && /^.990$/.test(r[1]) && r[1] !== '9990') r[2] = String(cont(r[1][0]));
  const porReg = new Map(); for (const r of out) if (r[1]) porReg.set(r[1], (porReg.get(r[1]) || 0) + 1);
  const n9900 = out.filter((r) => r[1] === '9900');
  const vivos = n9900.filter((r) => porReg.has(r[2]) || r[2] === '9900');
  for (const r of n9900) if (!vivos.includes(r)) out.splice(out.indexOf(r), 1);
  const registrados = new Set(vivos.map((r) => r[2]));
  const faltando = [...porReg.keys()].filter((k) => !registrados.has(k));
  if (faltando.length) { const ult = out.indexOf(vivos[vivos.length - 1]); out.splice(ult + 1, 0, ...faltando.map((k) => ['', '9900', k, '0', ''])); }
  const total9900 = out.filter((r) => r[1] === '9900').length;
  for (const r of out) if (r[1] === '9900') r[3] = String(r[2] === '9900' ? total9900 : (porReg.get(r[2]) || 0));
  const c9990 = out.find((r) => r[1] === '9990'); if (c9990) c9990[2] = String(cont('9'));
  const c9999 = out.find((r) => r[1] === '9999'); if (c9999) c9999[2] = String(out.length);
  // recalcula 9990/9999 depois da contagem final
  if (c9990) c9990[2] = String(out.filter((r) => r[1] && r[1][0] === '9').length);
  if (c9999) c9999[2] = String(out.length);
  return out;
}
const fmtAliq = (a) => (typeof a === 'number' ? fmt(Math.round(a * 100)) : fmt(cents(a)));

// ---------------------------------------------------------------- validações do arquivo editado
export function validar(spOrig, res) {
  const out = res.linhas; const erros = [], ok = [];
  // saídas idênticas
  const saidas = (L) => { const o = []; let s = false; for (const r of L) { if (r[1] === 'C100') s = r[2] === '1'; else if (!r[1] || !r[1].startsWith('C1')) s = false; if (s) o.push(r.join('|')); } return o; };
  const sa = saidas(spOrig.L), sd = saidas(out);
  (sa.length === sd.length && sa.every((x, i) => x === sd[i]) ? ok : erros).push('Saídas idênticas ao arquivo original');
  // por nota: VL_OPR, C190 x C170, C100 x C190
  let cur = null, sOpr = 0, sBc = 0, sIc = 0, iBc = 0, iIc = 0, temC170 = false, falhas = 0, semCredComBase = 0;
  const notasFalha = [], notasSemCred = [];
  const fecha = () => {
    if (!cur || cur[2] !== '0') return;
    const antes = falhas;
    if (Math.abs(sOpr - cents(cur[12])) > 1 && cur[6] === '00') falhas++;
    if (cents(cur[21]) !== sBc || cents(cur[22]) !== sIc) falhas++;
    if (temC170 && (iBc !== sBc || iIc !== sIc)) falhas++;
    if (falhas > antes) notasFalha.push(String(Number(cur[8]) || cur[8]));
  };
  for (const r of out) {
    if (r[1] === 'C100') { fecha(); cur = r; sOpr = sBc = sIc = iBc = iIc = 0; temC170 = false; }
    else if (r[1] === 'C190' && cur) { sOpr += cents(r[5]); sBc += cents(r[6]); sIc += cents(r[7]); if (cur[2] === '0' && /90$/.test(r[2]) && cents(r[6]) && !cents(r[7])) { semCredComBase++; notasSemCred.push(String(Number(cur[8]) || cur[8])); } }
    else if (r[1] === 'C170' && cur) { temC170 = true; iBc += cents(r[13]); iIc += cents(r[15]); }
    else if (r[1] && !r[1].startsWith('C1')) { fecha(); cur = null; }
  }
  fecha();
  const lst = (l) => { const u = [...new Set(l)]; return u.slice(0, 12).map((n) => 'NF ' + n).join(', ') + (u.length > 12 ? ` e mais ${u.length - 12}` : ''); };
  (falhas ? erros : ok).push(falhas ? `${falhas} conferência(s) de nota não bateram (VL_OPR, C190 × C170 ou C100 × C190): ${lst(notasFalha)}` : 'Por nota: VL_OPR, C190 × C170 e C100 × C190 conferem');
  (semCredComBase ? erros : ok).push(semCredComBase ? `${semCredComBase} grupo(s) com base de cálculo e ICMS zerado: ${lst(notasSemCred)}` : 'Nenhum item sem crédito com base de cálculo');
  const c9999 = out.find((r) => r[1] === '9999'); (c9999 && Number(c9999[2]) === out.length ? ok : erros).push('Bloco 9 e 9999 recontados');
  const outrosA = spOrig.L.filter((r) => r[1] && /^[0BDGHK]/.test(r[1]) && !/990$/.test(r[1])).map((r) => r.join('|'));
  const outrosD = out.filter((r) => r[1] && /^[0BDGHK]/.test(r[1]) && !/990$/.test(r[1])).map((r) => r.join('|'));
  (outrosA.length === outrosD.length && outrosA.every((x, i) => x === outrosD[i]) ? ok : erros).push('Registros 0, B, D, G, H e K sem alteração');
  return { ok, erros, notasFalha: [...new Set(notasFalha)], notasSemCred: [...new Set(notasSemCred)] };
}
