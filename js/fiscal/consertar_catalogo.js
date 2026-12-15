// apura. — Catálogo de erros do "Consertar erros" (EFD ICMS/IPI e EFD-Contribuições).
// Cada conferência olha o TXT por conta própria (pega o erro mesmo sem o PDF do PVA) e também
// "reivindica" as linhas do PDF que tratam do mesmo assunto, para o erro não cair na faixa genérica.
// Faixas: 'auto' (🟢 correção padronizada), 'escolha' (🟡 você decide), 'manual' (🔴 depende de dado que não está no TXT).

const L = (...c) => '|' + c.join('|') + '|';
const c2 = (s) => { const t = String(s ?? '').trim(); if (!t) return 0; return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100) || 0; };
const v2 = (n) => (n / 100).toFixed(2).replace('.', ',');
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const MAX_ITENS = 400; // na tela; a correção vale para todos

// ------------------------------------------------------------------ campos dos registros (posição = índice no split por "|")
export const LAYOUT = {
  '0000': 'REG COD_VER COD_FIN DT_INI DT_FIN NOME CNPJ CPF UF IE COD_MUN IM SUFRAMA IND_PERFIL IND_ATIV',
  '0150': 'REG COD_PART NOME COD_PAIS CNPJ CPF IE COD_MUN SUFRAMA END NUM COMPL BAIRRO',
  '0190': 'REG UNID DESCR',
  '0200': 'REG COD_ITEM DESCR_ITEM COD_BARRA COD_ANT_ITEM UNID_INV TIPO_ITEM COD_NCM EX_IPI COD_GEN COD_LST ALIQ_ICMS CEST',
  '0500': 'REG DT_ALT COD_NAT_CC IND_CTA NIVEL COD_CTA NOME_CTA COD_CTA_REF CNPJ_EST',
  C100: 'REG IND_OPER IND_EMIT COD_PART COD_MOD COD_SIT SER NUM_DOC CHV_NFE DT_DOC DT_E_S VL_DOC IND_PGTO VL_DESC VL_ABAT_NT VL_MERC IND_FRT VL_FRT VL_SEG VL_OUT_DA VL_BC_ICMS VL_ICMS VL_BC_ICMS_ST VL_ICMS_ST VL_IPI VL_PIS VL_COFINS VL_PIS_ST VL_COFINS_ST',
  C170: 'REG NUM_ITEM COD_ITEM DESCR_COMPL QTD UNID VL_ITEM VL_DESC IND_MOV CST_ICMS CFOP COD_NAT VL_BC_ICMS ALIQ_ICMS VL_ICMS VL_BC_ICMS_ST ALIQ_ST VL_ICMS_ST IND_APUR CST_IPI COD_ENQ VL_BC_IPI ALIQ_IPI VL_IPI CST_PIS VL_BC_PIS ALIQ_PIS QUANT_BC_PIS ALIQ_PIS_QUANT VL_PIS CST_COFINS VL_BC_COFINS ALIQ_COFINS QUANT_BC_COFINS ALIQ_COFINS_QUANT VL_COFINS COD_CTA VL_ABAT_NT',
  C190: 'REG CST_ICMS CFOP ALIQ_ICMS VL_OPR VL_BC_ICMS VL_ICMS VL_BC_ICMS_ST VL_ICMS_ST VL_RED_BC VL_IPI COD_OBS',
  E110: 'REG VL_TOT_DEBITOS VL_AJ_DEBITOS VL_TOT_AJ_DEBITOS VL_ESTORNOS_CRED VL_TOT_CREDITOS VL_AJ_CREDITOS VL_TOT_AJ_CREDITOS VL_ESTORNOS_DEB VL_SLD_CREDOR_ANT VL_SLD_APURADO VL_TOT_DED VL_ICMS_RECOLHER VL_SLD_CREDOR_TRANSPORTAR DEB_ESP',
  E111: 'REG COD_AJ_APUR DESCR_COMPL_AJ VL_AJ_APUR',
  E116: 'REG COD_OR VL_OR DT_VCTO COD_REC NUM_PROC IND_PROC PROC TXT_COMPL MES_REF',
  H005: 'REG DT_INV VL_INV MOT_INV',
  H010: 'REG COD_ITEM UNID QTD VL_UNIT VL_ITEM IND_PROP COD_PART TXT_COMPL COD_CTA VL_ITEM_IR',
  1010: 'REG IND_EXP IND_CCRF IND_COMB IND_USINA IND_VA IND_EE IND_CART IND_FORM IND_AER IND_GIAF1 IND_GIAF3 IND_GIAF4 IND_REST_RESSARC_COMPL_ICMS',
  A170: 'REG NUM_ITEM COD_ITEM DESCR_COMPL VL_ITEM VL_DESC NAT_BC_CRED IND_ORIG_CRED CST_PIS VL_BC_PIS ALIQ_PIS VL_PIS CST_COFINS VL_BC_COFINS ALIQ_COFINS VL_COFINS COD_CTA COD_CCUS',
  C181: 'REG CST_PIS CFOP VL_ITEM VL_DESC VL_BC_PIS ALIQ_PIS QUANT_BC_PIS ALIQ_PIS_QUANT VL_PIS COD_CTA',
  C185: 'REG CST_COFINS CFOP VL_ITEM VL_DESC VL_BC_COFINS ALIQ_COFINS QUANT_BC_COFINS ALIQ_COFINS_QUANT VL_COFINS COD_CTA',
  C175: 'REG CFOP VL_OPR VL_DESC CST_PIS VL_BC_PIS ALIQ_PIS QUANT_BC_PIS ALIQ_PIS_QUANT VL_PIS CST_COFINS VL_BC_COFINS ALIQ_COFINS QUANT_BC_COFINS ALIQ_COFINS_QUANT VL_COFINS COD_CTA INFO_COMPL',
  F550: 'REG VL_REC_COMP CST_PIS VL_DESC_PIS VL_BC_PIS ALIQ_PIS VL_PIS CST_COFINS VL_DESC_COFINS VL_BC_COFINS ALIQ_COFINS VL_COFINS COD_MOD CFOP COD_CTA INFO_COMPL',
  F100: 'REG IND_OPER COD_PART COD_ITEM DT_OPER VL_OPER CST_PIS VL_BC_PIS ALIQ_PIS VL_PIS CST_COFINS VL_BC_COFINS ALIQ_COFINS VL_COFINS NAT_BC_CRED IND_ORIG_CRED COD_CTA COD_CCUS DESC_DOC_OPER',
  F600: 'REG IND_NAT_RET DT_RET VL_BC_RET VL_RET COD_REC IND_NAT_REC CNPJ VL_RET_PIS VL_RET_COFINS IND_DEC',
  M100: 'REG COD_CRED IND_CRED_ORI VL_BC_PIS ALIQ_PIS QUANT_BC_PIS ALIQ_PIS_QUANT VL_CRED VL_AJUS_ACRES VL_AJUS_REDUC VL_CRED_DIF VL_CRED_DISP IND_DESC_CRED VL_CRED_DESC SLD_CRED',
  M500: 'REG COD_CRED IND_CRED_ORI VL_BC_COFINS ALIQ_COFINS QUANT_BC_COFINS ALIQ_COFINS_QUANT VL_CRED VL_AJUS_ACRES VL_AJUS_REDUC VL_CRED_DIF VL_CRED_DISP IND_DESC_CRED VL_CRED_DESC SLD_CRED',
  M200: 'REG VL_TOT_CONT_NC_PER VL_TOT_CRED_DESC VL_TOT_CRED_DESC_ANT VL_TOT_CONT_NC_DEV VL_RET_NC VL_OUT_DED_NC VL_CONT_NC_REC VL_TOT_CONT_CUM_PER VL_RET_CUM VL_OUT_DED_CUM VL_CONT_CUM_REC VL_TOT_CONT_REC',
  M600: 'REG VL_TOT_CONT_NC_PER VL_TOT_CRED_DESC VL_TOT_CRED_DESC_ANT VL_TOT_CONT_NC_DEV VL_RET_NC VL_OUT_DED_NC VL_CONT_NC_REC VL_TOT_CONT_CUM_PER VL_RET_CUM VL_OUT_DED_CUM VL_CONT_CUM_REC VL_TOT_CONT_REC',
};
const POS = {}; for (const [r, s] of Object.entries(LAYOUT)) { POS[r] = {}; s.split(' ').forEach((n, i) => { POS[r][n] = i + 1; }); }
export const posCampo = (reg, campo) => POS[reg]?.[campo] ?? null;

// ------------------------------------------------------------------ validações de documento
export function cnpjOk(s) {
  if (!/^\d{14}$/.test(s) || /^(\d)\1+$/.test(s)) return false;
  const dv = (b) => { let p = b.length - 7, t = 0; for (const c of b) { t += +c * p--; if (p < 2) p = 9; } const r = t % 11; return r < 2 ? 0 : 11 - r; };
  return dv(s.slice(0, 12)) === +s[12] && dv(s.slice(0, 13)) === +s[13];
}
export function cpfOk(s) {
  if (!/^\d{11}$/.test(s) || /^(\d)\1+$/.test(s)) return false;
  const dv = (n) => { let t = 0; for (let i = 0; i < n; i++) t += +s[i] * (n + 1 - i); const r = (t * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === +s[9] && dv(10) === +s[10];
}
export function chaveOk(s) {
  if (!/^\d{44}$/.test(s)) return false;
  let p = 2, t = 0; for (let i = 42; i >= 0; i--) { t += +s[i] * p; p = p === 9 ? 2 : p + 1; }
  const r = t % 11; const dv = r < 2 ? 0 : 11 - r; return dv === +s[43];
}
const dataOk = (d) => { if (!/^\d{8}$/.test(d)) return false; const dd = +d.slice(0, 2), mm = +d.slice(2, 4), aa = +d.slice(4); const x = new Date(aa, mm - 1, dd); return x.getFullYear() === aa && x.getMonth() === mm - 1 && x.getDate() === dd; };
const ymd = (d) => d.slice(4) + d.slice(2, 4) + d.slice(0, 2);
const UF_IBGE = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };

// ------------------------------------------------------------------ Paraíba: códigos de receita do ICMS (RICMS/PB, Anexo 04)
export const RECEITAS_PB = {
  1101: 'ICMS normal', 1102: 'ICMS importação', 1103: 'ICMS exportação', 1104: 'ICMS antecipado', 1106: 'ICMS substituição por entradas', 1107: 'ICMS substituição por saídas',
  1108: 'ICMS diferencial de alíquota (ativo/consumo)', 1109: 'ICMS regime especial', 1110: 'ICMS veículos usados', 1111: 'ICMS fonte', 1112: 'ICMS compensação exportação', 1113: 'ICMS Simples Nacional',
  1114: 'ICMS Protocolo 11/2003', 1120: 'ICMS garantido', 1121: 'ICMS Protocolo 17/2004 (álcool)', 1124: 'ICMS Simples Nacional fronteira', 1125: 'ICMS operação cartão de crédito', 1126: 'ICMS estorno de crédito',
  1127: 'ICMS antecipado Simples Nacional', 1128: 'ICMS diferencial de alíquota Simples Nacional', 1131: 'ICMS ST por entrada bebida quente', 1132: 'ICMS ST complemento TARE', 1133: 'ICMS ST Dec. 31.505/2010',
  1135: 'ICMS antecipado complementar', 1136: 'ICMS ST por entrada complementar', 1137: 'ICMS dif. de alíquota complementar', 1139: 'ICMS garantido complementar', 1153: 'ICMS NFAE', 1154: 'ICMS normal fronteira',
  1156: 'ICMS normal extemporâneo', 1158: 'ICMS DIFAL não contribuinte (entrada)', 1159: 'ICMS DIFAL não contribuinte (saída)', 1198: 'ICMS complementar', 1199: 'ICMS outros (comércio e indústria)',
  1201: 'ICMS FIC', 1202: 'ICMS outros 100%', 1205: 'ICMS FAIN', 1220: 'ICMS importação/FAIN', 9030: 'FEEF (depósito)',
};
// código de receita sugerido pelo código da obrigação (tabela 5.4)
const REC_POR_OR_PB = { '000': 1101, '001': 1106, '002': 1107, '003': 1108, '004': 1102, '005': 1104 };
const OBRIGACAO = { '000': 'ICMS a recolher', '001': 'ICMS ST pelas entradas', '002': 'ICMS ST pelas saídas para o Estado', '003': 'antecipação do diferencial de alíquotas', '004': 'antecipação do ICMS da importação', '005': 'antecipação tributária', '006': 'FCP (alíquota adicional)', '090': 'outras obrigações do ICMS', '999': 'ICMS ST pelas saídas para outro Estado' };

// ------------------------------------------------------------------ utilidades de estrutura
// pai de cada C1xx/A1xx/D1xx (o documento) e filhos de cadastros
function paiDoc(regs, abre, prefixo) { const pai = new Array(regs.length).fill(-1); let cur = -1; regs.forEach((r, i) => { const t = r[1] || ''; if (t === abre) cur = i; else if (t.startsWith(prefixo) && cur >= 0) pai[i] = cur; else cur = -1; }); return pai; }
function filhosDe(regs, i, padrao) { const out = []; for (let j = i + 1; j < regs.length && padrao.test(regs[j][1] || ''); j++) out.push(j); return out; }
// valores usados fora dos cadastros (para saber se um código é referenciado; conservador: qualquer campo igual conta)
function valoresUsados(regs, ignorar) { const s = new Set(); for (const r of regs) { if (ignorar.test(r[1] || '')) continue; for (let k = 2; k < r.length - 1; k++) if (r[k]) s.add(r[k]); } return s; }

/**
 * Roda o catálogo. ctx: { regs, linhas, tipo, emp, lembrar, doPva, add, cab }
 */
export function catalogo({ regs, tipo, emp, lembrar, doPva, add: addBase }) {
  // se o PVA apontou mas o apura. não achou a diferença no arquivo, o grupo vira "correção manual" com as linhas do PVA
  const add = (g) => {
    const p = g._p || []; delete g._p;
    if (g.faixa !== 'manual' && !g.itens.length && p.length) {
      g = { ...g, faixa: 'manual', opcoes: undefined, fix: undefined, padrao: undefined, como: 'Correção manual necessária.',
        itens: p.map((e) => ({ idx: e.linha ? e.linha - 1 : -1, texto: [e.linha ? `linha ${e.linha}` : '', e.reg, e.campo ? `${e.campo} "${e.conteudoCampo}"` : '', e.conteudo ? e.conteudo.slice(0, 90) : ''].filter(Boolean).join(' · ') })),
        porque: (g.porque || '') + ' O PVA apontou este erro, mas o apura. não encontrou a diferença no arquivo: confira o registro indicado.' };
    }
    addBase(g);
  };
  const r0 = regs[0] || [];
  const fiscal = tipo === 'fiscal';
  const ufEmp = fiscal ? r0[9] : '';
  const ini = fiscal ? r0[4] : r0[6]; const fim = fiscal ? r0[5] : r0[7];
  const mesRef = fim && fim.length === 8 ? fim.slice(2) : '';
  const simples = /simples/i.test(emp?.regime || '');
  const cortar = (a) => a.slice(0, MAX_ITENS);
  const pvaCampo = (reg, ...campos) => (e) => e.reg === reg && (campos.includes(e.campo) || campos.some((c) => new RegExp(c).test(e.msg || '')));

  // ================================================================ EFD ICMS/IPI
  if (fiscal) {
    // ---- E116: código de receita fora da tabela da UF
    {
      const e116 = []; regs.forEach((r, i) => { if (r[1] === 'E116') e116.push(i); });
      const p = doPva((e) => (e.reg === 'E116' && (e.campo === 'COD_REC' || e.pos === 5)) || /C[óo]digo de Receitas? da UF/i.test(e.msg || ''));
      const pvaLinhas = new Set(p.map((e) => e.linha - 1));
      const ruins = e116.filter((i) => { const cod = (regs[i][5] || '').trim(); if (pvaLinhas.has(i)) return true; if (ufEmp !== 'PB') return false; return !RECEITAS_PB[cod]; });
      if (ruins.length || p.length) {
        if (ufEmp === 'PB') {
          const porOr = {}; for (const i of ruins) { const or = regs[i][2]; (porOr[or] ||= []).push(i); }
          for (const [or, idxs] of Object.entries(porOr)) {
            const sug = or === '000' && simples ? 1113 : REC_POR_OR_PB[or];
            const cand = [...new Set([sug, ...(or === '000' ? [1101, 1113, 1154, 1156] : []), ...(or === '001' ? [1106, 1131] : []), ...(or === '003' ? [1108, 1128] : []), ...(or === '005' ? [1104, 1127] : [])].filter(Boolean))];
            const id = 'e116rec' + or;
            add({ id, faixa: 'escolha', titulo: `Código de receita do E116 inválido para a Paraíba (${OBRIGACAO[or] || 'obrigação ' + or})`, pva: p.length, _p: p,
              itens: idxs.map((i) => ({ idx: i, texto: `linha ${i + 1} · E116 · obrigação ${regs[i][2]} · R$ ${regs[i][3]} · vencimento ${regs[i][4]} · código "${regs[i][5]}"` })),
              oque: `${plural(idxs.length, 'recolhimento informado', 'recolhimentos informados')} com código de receita que não existe na tabela da SEFAZ-PB.`,
              como: 'Escolha o código de receita correto. O apura. sugere pelo tipo de obrigação' + (or === '000' ? ' e pelo regime da empresa.' : '.'),
              porque: 'O campo COD_REC do E116 aceita apenas os códigos de receita da UF do informante (no caso, a tabela de receitas do RICMS/PB, Anexo 04). Códigos de outro estado ou de outro sistema são recusados.',
              base: 'Guia Prático da EFD ICMS/IPI, registro E116, campo 05; RICMS/PB, Anexo 04',
              opcoes: cand.map((c) => ({ id: String(c), rotulo: `${c} · ${RECEITAS_PB[c]}`, desc: c === sug ? 'Sugerido para este tipo de obrigação' + (or === '000' ? (simples ? ' (empresa do Simples Nacional).' : ' (regime normal).') : '.') : '' })),
              padrao: lembrar[id] && cand.includes(+lembrar[id]) ? String(lembrar[id]) : String(sug || cand[0]),
              fix: (op, esc) => { for (const i of idxs) op.set(i, 5, esc); } });
          }
        } else {
          add({ id: 'e116rec', faixa: 'manual', titulo: 'Código de receita do E116 inválido para a UF', pva: p.length, _p: p, itens: ruins.map((i) => ({ idx: i, texto: `linha ${i + 1} · obrigação ${regs[i][2]} · código "${regs[i][5]}"` })),
            oque: 'O PVA não reconheceu o código de receita do recolhimento.', como: 'Correção manual necessária.',
            porque: `Informe o código da tabela de receitas da SEFAZ-${ufEmp}. O apura. tem a tabela da Paraíba; para outras UFs, consulte a tabela do estado.`, base: 'Guia Prático, registro E116, campo 05' });
        }
      }
    }
    // ---- E116: mês de referência vazio ou inválido; vencimento inválido
    {
      const mr = []; const vc = [];
      regs.forEach((r, i) => { if (r[1] !== 'E116') return; const m = (r[10] || '').trim(); if (!/^(0[1-9]|1[0-2])\d{4}$/.test(m)) mr.push(i); if (!dataOk((r[4] || '').trim())) vc.push(i); });
      const p = doPva(pvaCampo('E116', 'MES_REF'));
      if ((mr.length || p.length) && mesRef) add({ id: 'e116mes', faixa: 'auto', titulo: 'Mês de referência do E116 vazio ou inválido', pva: p.length, _p: p, itens: mr.map((i) => ({ idx: i, texto: `linha ${i + 1} · MES_REF "${regs[i][10] || ''}" → "${mesRef}"` })),
        oque: `${plural(mr.length, 'recolhimento', 'recolhimentos')} sem o mês de referência no formato MMAAAA.`, como: `O campo MES_REF recebe o mês do período do arquivo (${mesRef}).`,
        porque: 'O mês de referência é obrigatório e deve estar no formato MMAAAA.', base: 'Guia Prático, registro E116, campo 10', fix: (op) => { for (const i of mr) op.set(i, 10, mesRef); } });
      const pv = doPva(pvaCampo('E116', 'DT_VCTO'));
      if (vc.length || pv.length) add({ id: 'e116vcto', faixa: 'manual', titulo: 'Data de vencimento do E116 inválida', pva: pv.length, _p: pv, itens: vc.map((i) => ({ idx: i, texto: `linha ${i + 1} · DT_VCTO "${regs[i][4] || ''}"` })),
        oque: 'A data de vencimento não é uma data válida no formato DDMMAAAA.', como: 'Correção manual necessária.', porque: 'O vencimento depende do prazo da obrigação, que não consta no arquivo.', base: 'Guia Prático, registro E116, campo 04' });
    }
    // ---- E111: código de ajuste com UF diferente ou formato errado
    {
      const ruins = []; regs.forEach((r, i) => { if (r[1] !== 'E111') return; const c = (r[2] || '').trim(); if (!/^[A-Z]{2}\d{6}$/.test(c) || c.slice(0, 2) !== ufEmp) ruins.push(i); });
      const p = doPva(pvaCampo('E111', 'COD_AJ_APUR'));
      if (ruins.length || p.length) add({ id: 'e111cod', faixa: 'manual', titulo: 'Código de ajuste da apuração (E111) inválido', pva: p.length, _p: p,
        itens: [...new Set([...ruins, ...p.map((e) => e.linha - 1)])].map((i) => ({ idx: i, texto: `linha ${i + 1} · E111 · código "${regs[i]?.[2] || ''}" · R$ ${regs[i]?.[4] || ''}` })),
        oque: 'Há ajuste da apuração com código fora da tabela 5.1.1 da UF ou vencido.', como: 'Correção manual necessária.',
        porque: `O código deve existir na tabela 5.1.1 da SEFAZ-${ufEmp || 'UF'} e estar vigente no período. Escolher o código depende da natureza do ajuste (crédito presumido, estorno, TARE etc.).`, base: 'Guia Prático, registro E111; Tabela 5.1.1 da UF' });
    }
    // ---- E110: totais dos ajustes (E111) e contas da apuração
    {
      const ie = regs.findIndex((r) => r[1] === 'E110');
      if (ie >= 0) {
        const r = regs[ie]; const v = (n) => c2(r[n]);
        const soma = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        for (const x of regs) if (x[1] === 'E111') { const c = (x[2] || '').trim(); if (c.length === 8 && c[2] === '0' && c[3] in soma) soma[c[3]] += c2(x[4]); }
        const novo = { 4: soma[0], 5: soma[1], 8: soma[2], 9: soma[3] }; // 12 e 15 também recebem valores de documentos (C197/D197): ficam como estão
        const temE111 = regs.some((x) => x[1] === 'E111');
        const val = { ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => [n, v(n)])), ...(temE111 ? novo : {}) };
        const saldo = val[2] + val[3] + val[4] + val[5] - (val[6] + val[7] + val[8] + val[9] + val[10]);
        val[11] = Math.max(saldo, 0); val[14] = Math.max(-saldo, 0); val[13] = Math.max(val[11] - val[12], 0);
        const NOMES = POS.E110; const nome = (n) => Object.keys(NOMES).find((k) => NOMES[k] === n);
        const dif = Object.keys(val).map(Number).filter((n) => val[n] !== v(n));
        const p = doPva((e) => e.reg === 'E110');
        if (dif.length || p.length) add({ id: 'e110', faixa: 'auto', titulo: 'Totais da apuração do ICMS (E110) não conferem', pva: p.length, _p: p,
          itens: dif.map((n) => ({ idx: ie, texto: `${nome(n)}: está ${r[n] || '0,00'}, o certo é ${v2(val[n])}` })),
          oque: `${plural(dif.length, 'campo', 'campos')} do E110 diferente${dif.length === 1 ? '' : 's'} da soma dos ajustes (E111) e das contas da apuração.`,
          como: 'Os totais de outros débitos, estornos de crédito, outros créditos e estornos de débito são somados pelo código do E111 (4º caractere); o saldo apurado, o ICMS a recolher e o saldo credor a transportar são recalculados.',
          porque: 'O PVA confere cada total do E110 com os registros filhos e com a fórmula da apuração.', base: 'Guia Prático, registro E110 (regras de validação dos campos 04, 05, 08, 09, 11, 13 e 14)',
          fix: (op) => { for (const n of dif) op.set(ie, n, v2(val[n])); } });
        // ---- E116 soma × E110 (ICMS a recolher + débitos especiais)
        const e116 = []; regs.forEach((x, i) => { if (x[1] === 'E116') e116.push(i); });
        const alvo = val[13] + val[15]; const tot = e116.reduce((t, i) => t + c2(regs[i][3]), 0);
        const pe = doPva((e) => e.reg === 'E116' && (e.campo === 'VL_OR' || /soma.*E116|VL_OR/i.test(e.msg || '')));
        if ((e116.length && tot !== alvo) || pe.length) {
          const so000 = e116.filter((i) => regs[i][2] === '000');
          const pode = so000.length === 1 && tot - c2(regs[so000[0]][3]) <= alvo;
          add({ id: 'e116soma', faixa: pode ? 'escolha' : 'manual', titulo: 'Soma dos recolhimentos (E116) diferente do ICMS a recolher (E110)', pva: pe.length, _p: pe,
            itens: [{ idx: e116[0] ?? ie, texto: `E116 somam R$ ${v2(tot)} · E110 (ICMS a recolher + débitos especiais) R$ ${v2(alvo)}` }],
            oque: 'O total das obrigações informadas no E116 não fecha com o resultado da apuração.',
            como: pode ? 'Escolha ajustar o E116 da obrigação 000 para fechar com o E110, ou manter e corrigir na origem.' : 'Correção manual necessária.',
            porque: 'A soma do VL_OR dos E116 deve ser igual a VL_ICMS_RECOLHER + DEB_ESP do E110.', base: 'Guia Prático, registro E116, campo 03',
            ...(pode ? (() => { const novoV = alvo - (tot - c2(regs[so000[0]][3])); return novoV > 0
              ? { opcoes: [{ id: 'ajustar', rotulo: `Ajustar o E116 (obrigação 000) para R$ ${v2(novoV)}`, desc: 'Mantém as demais obrigações e acerta a diferença na obrigação 000.' }, { id: 'manter', rotulo: 'Manter como está', desc: 'Corrija o valor na origem.' }], padrao: lembrar.e116soma === 'manter' ? 'manter' : 'ajustar',
                fix: (op, esc) => { if (esc === 'ajustar') op.set(so000[0], 3, v2(novoV)); } }
              : { opcoes: [{ id: 'retirar', rotulo: 'Retirar o E116 da obrigação 000', desc: 'A apuração não tem ICMS a recolher neste período (saldo credor ou zerado).' }, { id: 'manter', rotulo: 'Manter como está', desc: 'Confira a apuração (E110) na origem.' }], padrao: lembrar.e116soma === 'manter' ? 'manter' : 'retirar',
                fix: (op, esc) => { if (esc === 'retirar') op.del(so000[0]); } }; })() : {}) });
        }
      }
    }
    // ---- C100: chave, duplicidade, totais × C190, CFOP × operação, CFOP × UF do participante, data fora do período
    {
      const pai = paiDoc(regs, 'C100', 'C1');
      const filhosC190 = new Map(); regs.forEach((r, i) => { if (r[1] === 'C190' && pai[i] >= 0) { if (!filhosC190.has(pai[i])) filhosC190.set(pai[i], []); filhosC190.get(pai[i]).push(i); } });
      const munPart = new Map(); for (const r of regs) if (r[1] === '0150') munPart.set(r[2], { mun: r[8] || '', pais: r[4] || '' });
      const chaveRuim = [], dup = [], vistos = new Map(), tot = [], cfopOp = [], cfopUf = [], fora = [];
      regs.forEach((r, i) => {
        if (r[1] !== 'C100') return;
        const mod = r[5], sit = r[6], ch = (r[9] || '').trim(), regular = ['00', '01', '06', '07', '08'].includes(sit);
        if ((mod === '55' || mod === '65') && ch && !chaveOk(ch)) chaveRuim.push(i);
        if (ch) { const k = ch + '|' + r[2]; if (vistos.has(k)) dup.push({ i, primeiro: vistos.get(k) }); else vistos.set(k, i); }
        const filhos = filhosC190.get(i) || [];
        if (regular && filhos.length) {
          const s = (n) => filhos.reduce((t, j) => t + c2(regs[j][n]), 0);
          const pares = [[22, s(7)], [21, s(6)], [24, s(9)], [23, s(8)], [25, s(11)]].filter(([n, x]) => c2(r[n]) !== x);
          if (pares.length) tot.push({ i, pares });
          for (const j of filhos) {
            const cf = regs[j][3] || ''; const d = cf[0];
            if ((r[2] === '0' && !'123'.includes(d)) || (r[2] === '1' && !'567'.includes(d))) cfopOp.push({ i, j, cf });
            const p = munPart.get(r[4]);
            if (p && p.mun.length === 7 && (!p.pais || p.pais === '1058' || p.pais === '01058') && ufEmp) {
              const ufP = UF_IBGE[p.mun.slice(0, 2)];
              if (ufP && (((d === '1' || d === '5') && ufP !== ufEmp) || ((d === '2' || d === '6') && ufP === ufEmp))) cfopUf.push({ i, j, cf, ufP });
            }
          }
        }
        const des = (r[11] || '').trim();
        if (regular && des && ini && fim && dataOk(des) && (ymd(des) < ymd(ini) || ymd(des) > ymd(fim))) fora.push(i);
      });
      const pch = doPva(pvaCampo('C100', 'CHV_NFE'));
      if (chaveRuim.length || pch.length) add({ id: 'c100chave', faixa: 'manual', titulo: 'Chave de acesso inválida (C100)', pva: pch.length, _p: pch, itens: cortar(chaveRuim.map((i) => ({ idx: i, texto: `linha ${i + 1} · nota ${regs[i][8]} · chave "${regs[i][9]}"` }))),
        oque: `${plural(chaveRuim.length, 'nota', 'notas')} com chave que não tem 44 dígitos ou com dígito verificador errado.`, como: 'Correção manual necessária.',
        porque: 'A chave correta está no XML ou no DANFE da nota; ela não pode ser deduzida do TXT. Corrija na origem e gere o arquivo novamente.', base: 'Guia Prático, registro C100, campo 09' });
      const pdup = doPva((e) => e.reg === 'C100' && /duplic|j[áa] (foi )?informad/i.test(e.msg || ''));
      if (dup.length || pdup.length) {
        const apagar = []; for (const d of dup) apagar.push(d.i, ...filhosDe(regs, d.i, /^C1(0[1-9]|[1-9]\d)$/));
        add({ id: 'c100dup', faixa: 'escolha', titulo: 'Nota escriturada em duplicidade (C100)', pva: pdup.length, _p: pdup, itens: cortar(dup.map((d) => ({ idx: d.i, texto: `nota ${regs[d.i][8]} · chave ${regs[d.i][9]} · linhas ${d.primeiro + 1} e ${d.i + 1}` }))),
          oque: `${plural(dup.length, 'nota aparece', 'notas aparecem')} duas vezes com a mesma chave e o mesmo tipo de operação.`,
          como: 'Escolha retirar a repetição (fica a primeira ocorrência) ou manter para conferir na origem.', porque: 'Cada documento só pode ser escriturado uma vez no período.', base: 'Guia Prático, registro C100 (chave única por operação)',
          opcoes: [{ id: 'remover', rotulo: 'Retirar a segunda ocorrência', desc: `Remove ${apagar.length} linha(s): o C100 repetido e os registros filhos dele.` }, { id: 'manter', rotulo: 'Manter como está', desc: 'Confira na origem qual escrituração está correta.' }],
          padrao: lembrar.c100dup || 'remover', fix: (op, esc) => { if (esc === 'remover') apagar.forEach((i) => op.del(i)); } });
      }
      const ptot = doPva((e) => e.reg === 'C100' && ['VL_ICMS', 'VL_BC_ICMS', 'VL_ICMS_ST', 'VL_BC_ICMS_ST', 'VL_IPI'].includes(e.campo));
      if (tot.length || ptot.length) {
        const NOMES = { 21: 'VL_BC_ICMS', 22: 'VL_ICMS', 23: 'VL_BC_ICMS_ST', 24: 'VL_ICMS_ST', 25: 'VL_IPI' };
        add({ id: 'c100tot', faixa: 'escolha', titulo: 'Totais da nota (C100) diferentes da soma do C190', pva: ptot.length, _p: ptot,
          itens: cortar(tot.map((t) => ({ idx: t.i, texto: `nota ${regs[t.i][8]} · ` + t.pares.map(([n, x]) => `${NOMES[n]} ${regs[t.i][n] || '0,00'} → ${v2(x)}`).join(' · ') }))),
          oque: `${plural(tot.length, 'nota', 'notas')} com base, ICMS, ST ou IPI diferente da soma do resumo por CST/CFOP.`,
          como: 'Escolha acertar o C100 pela soma do C190 ou manter para conferir na origem.', porque: 'O PVA exige que os totais do C100 sejam iguais à soma dos registros C190 da nota. O C190 é o que entra na apuração.',
          base: 'Guia Prático, registro C100, campos 21 a 25', opcoes: [{ id: 'c190', rotulo: 'Acertar o C100 pela soma do C190', desc: 'Mantém a apuração como está.' }, { id: 'manter', rotulo: 'Manter como está', desc: 'Confira o XML da nota.' }],
          padrao: lembrar.c100tot || 'c190', fix: (op, esc) => { if (esc === 'c190') for (const t of tot) for (const [n, x] of t.pares) op.set(t.i, n, v2(x)); } });
      }
      const pcf = doPva((e) => (e.reg === 'C190' && e.campo === 'CFOP') || /CFOP.*(entrada|sa[íi]da|opera[çc][ãa]o)/i.test(e.msg || ''));
      if (cfopOp.length || pcf.length) add({ id: 'cfopop', faixa: 'manual', titulo: 'CFOP incompatível com entrada ou saída', pva: pcf.length, _p: pcf,
        itens: cortar(cfopOp.map((x) => ({ idx: x.j, texto: `nota ${regs[x.i][8]} · ${regs[x.i][2] === '0' ? 'entrada' : 'saída'} · CFOP ${x.cf} (linha ${x.j + 1})` }))),
        oque: `${plural(cfopOp.length, 'resumo', 'resumos')} com CFOP de entrada em nota de saída, ou o contrário.`, como: 'Correção manual necessária.',
        porque: 'Entradas usam CFOP iniciado por 1, 2 ou 3; saídas por 5, 6 ou 7. A troca costuma vir do cadastro da natureza de operação no sistema de origem.', base: 'Guia Prático, registros C100 (IND_OPER) e C190 (CFOP); Tabela CFOP' });
      if (cfopUf.length) add({ id: 'cfopuf', faixa: 'manual', adv: true, titulo: 'CFOP interno/interestadual diferente da UF do participante', pva: 0, _p: [],
        itens: cortar(cfopUf.map((x) => ({ idx: x.j, texto: `nota ${regs[x.i][8]} · participante em ${x.ufP} · CFOP ${x.cf}` }))),
        oque: `${plural(cfopUf.length, 'resumo', 'resumos')} com CFOP 1/5 (dentro do estado) para participante de outra UF, ou 2/6 para participante da mesma UF.`, como: 'Confira e corrija na origem.',
        porque: 'O primeiro dígito do CFOP indica se a operação é interna ou interestadual. Exceção: venda presencial a consumidor de outro estado usa CFOP interno.', base: 'Tabela CFOP (Convênio s/nº de 1970)' });
      const pdt = doPva(pvaCampo('C100', 'DT_E_S'));
      if (fora.length || pdt.length) add({ id: 'c100data', faixa: 'manual', titulo: 'Data de entrada/saída fora do período (C100)', pva: pdt.length, _p: pdt, itens: cortar(fora.map((i) => ({ idx: i, texto: `nota ${regs[i][8]} · DT_E_S ${regs[i][11]}` }))),
        oque: `${plural(fora.length, 'nota', 'notas')} com data de entrada ou saída fora do período do arquivo.`, como: 'Correção manual necessária.',
        porque: 'A nota deve ser escriturada no período da entrada/saída. Se a data estiver certa, a nota pertence a outro período; se errada, corrija na origem.', base: 'Guia Prático, registro C100, campo 11' });
    }
    // ---- H005 × H010
    {
      const ih = []; regs.forEach((r, i) => { if (r[1] === 'H005') ih.push(i); });
      const dif = [];
      for (const i of ih) { const fil = filhosDe(regs, i, /^H0(1\d|20)$/).filter((j) => regs[j][1] === 'H010'); const s = fil.reduce((t, j) => t + c2(regs[j][6]), 0); if (fil.length && s !== c2(regs[i][3])) dif.push({ i, s }); }
      const p = doPva(pvaCampo('H005', 'VL_INV'));
      if (dif.length || p.length) add({ id: 'h005', faixa: 'auto', titulo: 'Valor do inventário (H005) diferente da soma dos itens (H010)', pva: p.length, _p: p,
        itens: dif.map((d) => ({ idx: d.i, texto: `H005 linha ${d.i + 1}: está ${regs[d.i][3]}, a soma dos itens é ${v2(d.s)}` })),
        oque: 'O total do inventário não fecha com a soma dos itens.', como: 'O VL_INV do H005 recebe a soma do VL_ITEM dos H010.', porque: 'O PVA exige que o H005 seja igual à soma dos itens do inventário.',
        base: 'Guia Prático, registro H005, campo 03', fix: (op) => { for (const d of dif) op.set(d.i, 3, v2(d.s)); } });
    }
    // ---- 1010: respostas coerentes com os registros do bloco 1
    {
      const i1010 = regs.findIndex((r) => r[1] === '1010');
      if (i1010 >= 0) {
        const tem = (re) => regs.some((r) => re.test(r[1] || ''));
        const mapa = { 2: /^11\d\d$/, 3: /^12\d\d$/, 4: /^13[0-8]\d$/, 5: /^139\d$/, 6: /^14\d\d$/, 7: /^15\d\d$/, 8: /^16\d\d$/, 9: /^17\d\d$/, 10: /^18\d\d$/, 11: /^196\d$/, 12: /^197\d$/, 13: /^198\d$/, 14: /^125\d$/ };
        const dif = []; for (const [n, re] of Object.entries(mapa)) { const atual = regs[i1010][n]; if (atual === undefined || atual === '') continue; const certo = tem(re) ? 'S' : 'N'; if (atual !== certo) dif.push([+n, certo]); }
        const p = doPva((e) => e.reg === '1010');
        if (dif.length || p.length) add({ id: 'r1010', faixa: 'auto', titulo: 'Respostas do registro 1010 incoerentes com o bloco 1', pva: p.length, _p: p,
          itens: dif.map(([n, c]) => ({ idx: i1010, texto: `${Object.keys(POS['1010']).find((k) => POS['1010'][k] === n)}: está "${regs[i1010][n]}", o certo é "${c}"` })),
          oque: 'O 1010 diz que existe (ou não existe) um registro do bloco 1 diferente do que está no arquivo.', como: 'Cada indicador recebe S quando o registro correspondente existe e N quando não existe.',
          porque: 'O PVA confere cada resposta do 1010 com os registros 1100, 1200, 1300, 1400, 1500, 1600 etc.', base: 'Guia Prático, registro 1010', fix: (op) => { for (const [n, c] of dif) op.set(i1010, n, c); } });
      }
    }
  }

  // ================================================================ EFD-Contribuições
  if (!fiscal) {
    // ---- valor de PIS/COFINS diferente de base × alíquota
    {
      const def = { C170: [[26, 27, 30, 25, 'PIS'], [32, 33, 36, 31, 'COFINS']], A170: [[10, 11, 12, 9, 'PIS'], [14, 15, 16, 13, 'COFINS']], F100: [[8, 9, 10, 7, 'PIS'], [12, 13, 14, 11, 'COFINS']], C181: [[6, 7, 10, 2, 'PIS']], C185: [[6, 7, 10, 2, 'COFINS']], C175: [[6, 7, 10, 5, 'PIS'], [12, 13, 16, 11, 'COFINS']], F550: [[5, 6, 7, 3, 'PIS'], [10, 11, 12, 8, 'COFINS']] };
      const dif = [];
      regs.forEach((r, i) => { const d = def[r[1]]; if (!d) return; for (const [bc, al, vl, cst, trib] of d) { if (!r[bc] || !r[al]) continue; const certo = Math.round(c2(r[bc]) * Number(String(r[al]).replace(',', '.')) / 100); if (Math.abs(certo - c2(r[vl])) > 1) dif.push({ i, vl, certo, cst: r[cst], trib }); } });
      const p = doPva((e) => /^(VL_PIS|VL_COFINS)$/.test(e.campo));
      if (dif.length || p.length) add({ id: 'pisval', faixa: 'escolha', titulo: 'Valor de PIS/COFINS diferente de base × alíquota', pva: p.length, _p: p,
        itens: cortar(dif.map((d) => ({ idx: d.i, texto: `linha ${d.i + 1} · ${regs[d.i][1]} · ${d.trib} CST ${d.cst}: está ${regs[d.i][d.vl]}, base × alíquota = ${v2(d.certo)}` }))),
        oque: `${plural(dif.length, 'valor', 'valores')} de PIS ou COFINS que não batem com a base de cálculo vezes a alíquota.`,
        como: 'Escolha recalcular o valor pela base × alíquota ou manter para conferir na origem.', porque: 'O PVA confere o valor da contribuição pela base e pela alíquota informadas (tolerância de 1 centavo).',
        base: 'Guia Prático da EFD-Contribuições, registros C170, C175, C181, C185, A170, F100 e F550', opcoes: [{ id: 'recalc', rotulo: 'Recalcular o valor', desc: 'Base × alíquota, arredondado em centavos.' }, { id: 'manter', rotulo: 'Manter como está', desc: '' }],
        padrao: lembrar.pisval || 'recalc', fix: (op, esc) => { if (esc === 'recalc') for (const d of dif) op.set(d.i, d.vl, v2(d.certo)); } });
    }
    // ---- CST sem incidência (04, 06, 07, 08, 09) com contribuição
    {
      const def = { C170: [[25, 26, 27, 30], [31, 32, 33, 36]], A170: [[9, 10, 11, 12], [13, 14, 15, 16]], F100: [[7, 8, 9, 10], [11, 12, 13, 14]], C181: [[2, 6, 7, 10]], C185: [[2, 6, 7, 10]], C175: [[5, 6, 7, 10], [11, 12, 13, 16]], F550: [[3, 5, 6, 7], [8, 10, 11, 12]] };
      const ruins = [];
      regs.forEach((r, i) => { const d = def[r[1]]; if (!d) return; for (const [cst, bc, al, vl] of d) if (['04', '06', '07', '08', '09'].includes(r[cst]) && c2(r[vl]) > 0) ruins.push({ i, cst: r[cst], bc, al, vl }); });
      const p = doPva((e) => /^CST_(PIS|COFINS)$/.test(e.campo));
      if (ruins.length || p.length) add({ id: 'cstzero', faixa: 'escolha', titulo: 'CST sem incidência com PIS/COFINS calculado', pva: p.length, _p: p,
        itens: cortar(ruins.map((x) => ({ idx: x.i, texto: `linha ${x.i + 1} · ${regs[x.i][1]} · CST ${x.cst} · valor ${regs[x.i][x.vl]}` }))),
        oque: `${plural(ruins.length, 'item', 'itens')} com CST 04, 06, 07, 08 ou 09 (monofásico, alíquota zero, isento, sem incidência ou suspensão) e valor de contribuição.`,
        como: 'Escolha zerar base, alíquota e valor (mantendo o CST) ou manter para revisar o CST na origem.', porque: 'Esses CSTs não geram contribuição. Se o produto é tributado, o erro está no CST, e isso só se resolve no cadastro do produto.',
        base: 'Tabela 4.3.3 (CST PIS/COFINS)', opcoes: [{ id: 'zerar', rotulo: 'Zerar base, alíquota e valor', desc: 'Indicado quando o CST está certo (ex.: produto monofásico).' }, { id: 'manter', rotulo: 'Manter como está', desc: 'Revise o CST no cadastro do produto.' }],
        padrao: lembrar.cstzero || 'zerar', fix: (op, esc) => { if (esc === 'zerar') for (const x of ruins) { op.set(x.i, x.bc, '0,00'); op.set(x.i, x.al, '0,0000'); op.set(x.i, x.vl, '0,00'); } } });
    }
    // ---- M100/M500: crédito disponível e saldo
    for (const reg of ['M100', 'M500']) {
      const dif = [];
      regs.forEach((r, i) => { if (r[1] !== reg) return; const disp = c2(r[8]) + c2(r[9]) - c2(r[10]) - c2(r[11]); const sld = disp - c2(r[14]); if (disp !== c2(r[12])) dif.push([i, 12, disp]); if (sld !== c2(r[15])) dif.push([i, 15, sld]); });
      const p = doPva((e) => e.reg === reg && ['VL_CRED_DISP', 'SLD_CRED'].includes(e.campo));
      if (dif.length || p.length) add({ id: 'cred' + reg, faixa: 'auto', titulo: `Crédito disponível e saldo do ${reg} (${reg === 'M100' ? 'PIS' : 'COFINS'}) não conferem`, pva: p.length, _p: p,
        itens: dif.map(([i, n, x]) => ({ idx: i, texto: `linha ${i + 1} · ${n === 12 ? 'VL_CRED_DISP' : 'SLD_CRED'}: está ${regs[i][n]}, o certo é ${v2(x)}` })),
        oque: 'O crédito disponível ou o saldo de crédito não fecha com os valores do próprio registro.', como: 'Crédito disponível = crédito + ajustes de acréscimo − ajustes de redução − crédito diferido; saldo = disponível − descontado.',
        porque: 'Regra de validação do PVA para os campos 12 e 15.', base: `Guia Prático da EFD-Contribuições, registro ${reg}`, fix: (op) => { for (const [i, n, x] of dif) op.set(i, n, v2(x)); } });
    }
    // ---- M210/M610: contribuição do período
    for (const reg of ['M210', 'M610']) {
      const dif = [];
      regs.forEach((r, i) => { if (r[1] !== reg || r.length < 18) return; const per = c2(r[11]) + c2(r[12]) - c2(r[13]) - c2(r[14]) + c2(r[15]); if (per !== c2(r[16])) dif.push([i, per]); });
      const p = doPva((e) => e.reg === reg && e.campo === 'VL_CONT_PER');
      if (dif.length || p.length) add({ id: 'cont' + reg, faixa: 'auto', titulo: `Contribuição do período (${reg}) não confere`, pva: p.length, _p: p,
        itens: dif.map(([i, x]) => ({ idx: i, texto: `linha ${i + 1} · COD_CONT ${regs[i][2]} · VL_CONT_PER: está ${regs[i][16]}, o certo é ${v2(x)}` })),
        oque: 'A contribuição a recolher do código não fecha com a apurada, os ajustes e o diferimento.', como: 'VL_CONT_PER = apurada + ajustes de acréscimo − ajustes de redução − diferida no período + diferida de períodos anteriores.',
        porque: 'Regra de validação do PVA para o campo 16.', base: `Guia Prático da EFD-Contribuições, registro ${reg}`, fix: (op) => { for (const [i, x] of dif) op.set(i, 16, v2(x)); } });
    }
    // ---- M200/M600: consolidação
    for (const [reg, filho, cred] of [['M200', 'M210', 'M100'], ['M600', 'M610', 'M500']]) {
      const im = regs.findIndex((r) => r[1] === reg); if (im < 0) continue;
      const r = regs[im]; const NC = ['01', '02', '03', '04', '32', '71']; const CU = ['31', '51', '52', '53', '54', '72'];
      const contPer = (cods) => regs.filter((x) => x[1] === filho && cods.includes(x[2])).reduce((t, x) => t + c2(x[x.length - 2]), 0);
      const temFilho = regs.some((x) => x[1] === filho); const temCred = regs.some((x) => x[1] === cred);
      const v = Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => [n, c2(r[n])]));
      if (temFilho) { v[2] = contPer(NC); v[9] = contPer(CU); }
      if (temCred) v[3] = regs.filter((x) => x[1] === cred).reduce((t, x) => t + c2(x[14]), 0);
      v[5] = Math.max(v[2] - v[3] - v[4], 0); v[8] = Math.max(v[5] - v[6] - v[7], 0); v[12] = Math.max(v[9] - v[10] - v[11], 0); v[13] = v[8] + v[12];
      const nome = (n) => Object.keys(POS[reg]).find((k) => POS[reg][k] === n);
      const dif = Object.keys(v).map(Number).filter((n) => v[n] !== c2(r[n]));
      const p = doPva((e) => e.reg === reg);
      if (dif.length || p.length) add({ id: 'cons' + reg, faixa: 'auto', titulo: `Consolidação da contribuição (${reg} · ${reg === 'M200' ? 'PIS' : 'COFINS'}) não confere`, pva: p.length, _p: p,
        itens: dif.map((n) => ({ idx: im, texto: `${nome(n)}: está ${r[n] || '0,00'}, o certo é ${v2(v[n])}` })),
        oque: `${plural(dif.length, 'campo', 'campos')} do ${reg} diferente${dif.length === 1 ? '' : 's'} da soma do ${filho}, dos créditos descontados e das contas do registro.`,
        como: `Os totais são somados pelos ${filho} (não cumulativo e cumulativo) e pelos créditos descontados (${cred}); os valores a recolher são recalculados.`,
        porque: `Regras de validação do PVA para o ${reg}.`, base: `Guia Prático da EFD-Contribuições, registro ${reg}`, fix: (op) => { for (const n of dif) op.set(im, n, v2(v[n])); } });
    }
    // ---- F600: retenção = PIS + COFINS retidos; CNPJ da fonte
    {
      const dif = [], cn = [];
      regs.forEach((r, i) => { if (r[1] !== 'F600') return; const s = c2(r[9]) + c2(r[10]); if (r[9] !== undefined && s && s !== c2(r[5])) dif.push([i, s]); if (r[8] && !cnpjOk(r[8])) cn.push(i); });
      const p = doPva((e) => e.reg === 'F600' && e.campo === 'VL_RET');
      if (dif.length || p.length) add({ id: 'f600', faixa: 'auto', titulo: 'Valor retido (F600) diferente de PIS + COFINS retidos', pva: p.length, _p: p,
        itens: dif.map(([i, s]) => ({ idx: i, texto: `linha ${i + 1} · VL_RET: está ${regs[i][5]}, PIS + COFINS = ${v2(s)}` })),
        oque: 'O total da retenção não é a soma do PIS e da COFINS retidos.', como: 'O VL_RET recebe a soma dos campos 09 e 10.', porque: 'Regra de validação do PVA para o F600.',
        base: 'Guia Prático da EFD-Contribuições, registro F600', fix: (op) => { for (const [i, s] of dif) op.set(i, 5, v2(s)); } });
      const pc = doPva((e) => e.reg === 'F600' && e.campo === 'CNPJ');
      if (cn.length || pc.length) add({ id: 'f600cnpj', faixa: 'manual', titulo: 'CNPJ da fonte pagadora inválido (F600)', pva: pc.length, _p: pc, itens: cn.map((i) => ({ idx: i, texto: `linha ${i + 1} · CNPJ "${regs[i][8]}"` })),
        oque: 'Retenção com CNPJ da fonte pagadora inválido.', como: 'Correção manual necessária.', porque: 'O CNPJ correto consta no comprovante de retenção ou na nota de serviço.', base: 'Guia Prático, registro F600, campo 08' });
    }
    // ---- 0500 citado e não cadastrado
    {
      const cad = new Set(regs.filter((r) => r[1] === '0500').map((r) => r[6]));
      const posCta = { C170: 37, A170: 17, F100: 17, C181: 11, C185: 11, C175: 17, F550: 15 };
      const falt = new Map(); regs.forEach((r, i) => { const n = posCta[r[1]]; if (!n) return; const c = r[n]; if (c && !cad.has(c) && !falt.has(c)) falt.set(c, i); });
      const p = doPva((e) => e.campo === 'COD_CTA' || e.reg === '0500');
      if ((falt.size && regs.some((r) => r[1] === '0500')) || p.length) add({ id: 'cta', faixa: 'manual', titulo: 'Conta contábil citada e não cadastrada (0500)', pva: p.length, _p: p, itens: [...falt].map(([c, i]) => ({ idx: i, texto: `conta "${c}" (linha ${i + 1})` })),
        oque: `${plural(falt.size, 'conta contábil usada', 'contas contábeis usadas')} sem cadastro no 0500.`, como: 'Correção manual necessária.',
        porque: 'O 0500 exige natureza, nível, nome e conta referencial, dados que vêm do plano de contas da contabilidade.', base: 'Guia Prático da EFD-Contribuições, registro 0500' });
    }
  }

  // ================================================================ comuns aos dois
  // ---- 0150: CNPJ/CPF inválido, município inválido
  {
    const ruins = [];
    regs.forEach((r, i) => {
      if (r[1] !== '0150') return; const pr = [];
      if (r[5] && !cnpjOk(r[5])) pr.push(`CNPJ "${r[5]}"`); if (r[6] && !cpfOk(r[6])) pr.push(`CPF "${r[6]}"`);
      const br = !r[4] || r[4] === '1058' || r[4] === '01058';
      if (br && r[8] && (!/^\d{7}$/.test(r[8]) || !UF_IBGE[r[8].slice(0, 2)])) pr.push(`município "${r[8]}"`);
      if (pr.length) ruins.push({ i, pr });
    });
    const p = doPva((e) => e.reg === '0150' && ['CNPJ', 'CPF', 'COD_MUN'].includes(e.campo));
    if (ruins.length || p.length) add({ id: 'partdoc', faixa: 'manual', titulo: 'Participante com CNPJ, CPF ou município inválido (0150)', pva: p.length, _p: p,
      itens: cortar(ruins.map((x) => ({ idx: x.i, texto: `${regs[x.i][2]} · ${regs[x.i][3]} · ${x.pr.join(', ')}` }))),
      oque: `${plural(ruins.length, 'participante', 'participantes')} com documento ou município inválido.`, como: 'Correção manual necessária.',
      porque: 'O dado correto está no cadastro do cliente/fornecedor (ou no XML da nota). Corrija o cadastro na origem e gere o arquivo novamente.', base: 'Guia Prático, registro 0150, campos 05, 06 e 08' });
  }
  // ---- cadastros sem uso (0150, 0190, 0200) e duplicados
  {
    const usadosPart = valoresUsados(regs, /^(0150|0175|0000|0001|0990|9\d{3})$/);
    const usadosUn = valoresUsados(regs, /^(0190|0000|0001|0990|9\d{3})$/);
    const usadosItem = valoresUsados(regs, /^(0200|0205|0206|0220|0000|0001|0990|9\d{3})$/);
    const sobra = { '0150': [], '0190': [], '0200': [] }; const dup = []; const vis = {};
    let est = 0;
    regs.forEach((r, i) => {
      const t = r[1]; if (t === '0140') est++; if (!(t in sobra)) return; const cod = r[2];
      const k = est + '|' + t + '|' + cod; if (vis[k] !== undefined) { if (regs[vis[k]].join('|') === r.join('|')) dup.push(i); return; } vis[k] = i;
      const set = t === '0150' ? usadosPart : t === '0190' ? usadosUn : usadosItem;
      if (cod && !set.has(cod)) sobra[t].push(i);
    });
    const p = doPva((e) => /^(0150|0190|0200)$/.test(e.reg) && /(n[ãa]o (foi )?(referenciad|utilizad|informad)|sem (uso|refer)|duplic)/i.test(e.msg || ''));
    const todos = [...sobra['0150'], ...sobra['0190'], ...sobra['0200']];
    if (todos.length || dup.length || p.length) {
      const apagar = new Set(dup);
      for (const i of sobra['0150']) { apagar.add(i); filhosDe(regs, i, /^0175$/).forEach((j) => apagar.add(j)); }
      for (const i of sobra['0190']) apagar.add(i);
      for (const i of sobra['0200']) { apagar.add(i); filhosDe(regs, i, /^02(0[5-9]|1\d|2\d)$/).forEach((j) => apagar.add(j)); }
      add({ id: 'cadsobra', faixa: 'auto', titulo: 'Cadastros sem uso ou repetidos (0150, 0190, 0200)', pva: p.length, _p: p,
        itens: cortar([...todos.map((i) => ({ idx: i, texto: `${regs[i][1]} · ${regs[i][2]} · ${regs[i][3] || ''} · sem uso no arquivo` })), ...dup.map((i) => ({ idx: i, texto: `${regs[i][1]} · ${regs[i][2]} · repetido (linha ${i + 1})` }))]),
        oque: `${plural(todos.length, 'cadastro', 'cadastros')} sem uso` + (dup.length ? ` e ${plural(dup.length, 'repetido', 'repetidos')}` : '') + '.',
        como: 'Os cadastros que não são citados em nenhum registro do arquivo (e os repetidos idênticos) são retirados, com os registros filhos (0175, 0205, 0220 etc.).',
        porque: 'Participantes, unidades e itens informados devem ser referenciados no arquivo; cada código só pode aparecer uma vez.', base: 'Guia Prático, registros 0150, 0190 e 0200',
        fix: (op) => { apagar.forEach((i) => op.del(i)); } });
    }
  }
  // ---- 0200: NCM inválido
  {
    const ruins = []; regs.forEach((r, i) => { if (r[1] !== '0200') return; const n = (r[8] || '').trim(); const tp = r[7]; if (n && !/^\d{8}$/.test(n) && !(n.length === 2 && /^\d{2}$/.test(n))) ruins.push(i); else if (!n && fiscal && ['00', '01', '02', '03', '04', '05', '06'].includes(tp) && regs[0]?.[14] === 'A') ruins.push(i); });
    const p = doPva(pvaCampo('0200', 'COD_NCM'));
    if (ruins.length || p.length) add({ id: 'ncm', faixa: 'manual', titulo: 'NCM inválido ou faltando no cadastro do produto (0200)', pva: p.length, _p: p,
      itens: cortar(ruins.map((i) => ({ idx: i, texto: `${regs[i][2]} · ${regs[i][3]} · NCM "${regs[i][8] || ''}"` }))),
      oque: `${plural(ruins.length, 'produto', 'produtos')} com NCM fora do formato de 8 dígitos ou sem NCM.`, como: 'Correção manual necessária.',
      porque: 'O NCM correto está no XML da nota de compra ou na classificação fiscal do produto; não pode ser deduzido do TXT.', base: 'Guia Prático, registro 0200, campo 08' });
  }
  // ---- 0200: CEST zerado/fora do formato; CEST que o PVA não encontra na tabela; código do gênero × NCM
  {
    const zer = [], gen = [];
    regs.forEach((r, i) => {
      if (r[1] !== '0200') return; const ce = (r[13] || '').trim();
      if (ce && (!/^\d{7}$/.test(ce) || /^0+$/.test(ce))) zer.push(i);
      const ncm = (r[8] || '').trim(); const g = (r[10] || '').trim();
      if (/^\d{8}$/.test(ncm) && g && g !== ncm.slice(0, 2)) gen.push([i, ncm.slice(0, 2)]);
    });
    const pz = doPva((e) => e.reg === '0200' && (e.campo === 'CEST' || e.pos === 13 || /CEST/.test(e.msg || '')) && (/^0+$/.test((e.conteudoCampo || '').trim()) || !/^\d{7}$/.test((e.conteudoCampo || '').trim()) || zer.includes(e.linha - 1)));
    if (zer.length || pz.length) add({ id: 'cest', faixa: 'auto', titulo: 'CEST zerado ou inválido no cadastro de produtos (0200)', pva: pz.length, _p: pz,
      itens: cortar(zer.map((i) => ({ idx: i, texto: `${regs[i][2]} · ${regs[i][3]} · CEST "${regs[i][13]}"` }))),
      oque: `${plural(zer.length, 'produto', 'produtos')} com o CEST preenchido com zeros ou fora do formato de 7 dígitos.`,
      como: 'O campo CEST fica em branco, que é o correto quando o produto não tem CEST.',
      porque: 'O campo só aceita um código que exista na tabela do CEST (Convênio ICMS 142/2018). Zeros não são código: sem CEST, o campo fica vazio.' + (pz.length && pz.length < zer.length ? ` O PVA apontou ${pz.length}; todos os ${zer.length} são corrigidos para o erro não se repetir.` : ''),
      base: 'Guia Prático, registro 0200, campo 13; Convênio ICMS 142/2018', fix: (op) => { for (const i of zer) op.set(i, 13, ''); } });
    const pn = doPva((e) => e.reg === '0200' && (e.campo === 'CEST' || e.pos === 13 || /CEST/.test(e.msg || '')));
    if (pn.length) {
      const idxs = [...new Set(pn.map((e) => e.linha - 1).filter((i) => regs[i]?.[1] === '0200'))];
      add({ id: 'cestpva', faixa: 'escolha', titulo: 'CEST que não existe na tabela (0200)', pva: pn.length, _p: pn,
        itens: cortar(idxs.map((i) => ({ idx: i, texto: `${regs[i][2]} · ${regs[i][3]} · NCM ${regs[i][8]} · CEST "${regs[i][13]}"` }))),
        oque: `${plural(idxs.length, 'produto', 'produtos')} com CEST de 7 dígitos que o PVA não encontrou na tabela.`,
        como: 'Escolha deixar o CEST em branco ou manter para corrigir o código no cadastro do produto.',
        porque: 'Se o produto está na substituição tributária, o CEST certo depende da classificação dele no Convênio ICMS 142/2018; se não está, o campo fica em branco.',
        base: 'Guia Prático, registro 0200, campo 13; Convênio ICMS 142/2018',
        opcoes: [{ id: 'branco', rotulo: 'Deixar o CEST em branco', desc: 'Indicado quando o produto não é da substituição tributária.' }, { id: 'manter', rotulo: 'Manter e corrigir no cadastro', desc: 'Indicado quando o produto é da substituição tributária.' }],
        padrao: lembrar.cestpva || 'branco', fix: (op, esc) => { if (esc === 'branco') for (const i of idxs) op.set(i, 13, ''); } });
    }
    const pg = doPva(pvaCampo('0200', 'COD_GEN'));
    // só quando o PVA aponta: em vários estados o gênero diferente do NCM não gera erro
    if (pg.length) add({ id: 'codgen', faixa: 'auto', titulo: 'Código do gênero diferente do NCM (0200)', pva: pg.length, _p: pg,
      itens: cortar(gen.map(([i, g]) => ({ idx: i, texto: `${regs[i][2]} · NCM ${regs[i][8]} · gênero "${regs[i][10]}" → "${g}"` }))),
      oque: `${plural(gen.length, 'produto', 'produtos')} com o código do gênero que não corresponde ao NCM.`, como: 'O COD_GEN recebe os 2 primeiros dígitos do NCM (o capítulo).',
      porque: 'O gênero do item é o capítulo do NCM; o PVA confere os dois.', base: 'Guia Prático, registro 0200, campo 10; Tabela 4.2.1', fix: (op) => { for (const [i, g] of gen) op.set(i, 10, g); } });
  }
  // ---- formato: valores com ponto de milhar
  {
    const its = []; regs.forEach((r, i) => { for (let k = 2; k < r.length - 1; k++) if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(r[k])) its.push([i, k]); });
    const p = doPva((e) => /formato|caracter(e|es) inv[áa]lid|n[úu]mero inv[áa]lido/i.test(e.msg || '') && /\d\.\d{3},/.test(e.conteudoCampo || ''));
    if (its.length || p.length) add({ id: 'milhar', faixa: 'auto', titulo: 'Valores com ponto de milhar', pva: p.length, _p: p,
      itens: cortar(its.map(([i, k]) => ({ idx: i, texto: `linha ${i + 1} · ${regs[i][1]} · "${regs[i][k]}" → "${regs[i][k].replace(/\./g, '')}"` }))),
      oque: `${plural(its.length, 'valor', 'valores')} escrito${its.length === 1 ? '' : 's'} com ponto separando milhar.`, como: 'O ponto de milhar é retirado (ex.: 1.234,56 → 1234,56).',
      porque: 'O SPED aceita números só com a vírgula decimal, sem separador de milhar.', base: 'Guia Prático, Seção 3 (formato dos campos numéricos)', fix: (op) => { for (const [i, k] of its) op.set(i, k, regs[i][k].replace(/\./g, '')); } });
  }
  // ---- formato: quantidade de campos diferente do layout
  {
    const ruins = []; regs.forEach((r, i) => { const lay = LAYOUT[r[1]]; if (!lay || r[1] === 'M210' || r[1] === 'M610' || r[1] === '1010' || r[1] === 'C170' || r[1] === '0000') return; const n = lay.split(' ').length; if (r.length - 2 !== n && !(r.length - 2 > n && r.slice(n + 1, -1).every((x) => x === ''))) ruins.push(i); });
    const p = doPva((e) => /quantidade de campos|n[úu]mero de campos/i.test(e.msg || ''));
    if (ruins.length || p.length) add({ id: 'ncampos', faixa: 'manual', titulo: 'Linha com quantidade de campos diferente do layout', pva: p.length, _p: p, itens: cortar(ruins.map((i) => ({ idx: i, texto: `linha ${i + 1} · ${regs[i][1]} · ${regs[i].length - 2} campos (o layout tem ${LAYOUT[regs[i][1]].split(' ').length})` }))),
      oque: `${plural(ruins.length, 'linha', 'linhas')} com campos a mais ou a menos.`, como: 'Correção manual necessária.',
      porque: 'Costuma ser um "|" dentro de uma descrição ou um arquivo gerado em versão de layout diferente. Corrija a descrição na origem ou gere o arquivo na versão do período.', base: 'Guia Prático, leiaute dos registros' });
  }
}

export { L, c2, v2 };
