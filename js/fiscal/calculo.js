// apura. — regras de cálculo do ICMS Fronteira (1154) e ST por Entradas (1106) — RICMS-PB
// Dois resultados por nota: "método SEFAZ" (como a fatura costuma ser calculada) e "devido" (com as regras e a sua análise).

export const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
export const SSE = ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS'];
export const PARAM_PADRAO = {
  aliquota_interna: { PB: 20 },
  aliquotas_interestaduais: { sul_sudeste: 7, demais: 12, importados: 4, ufs_7: SSE },
  carga_conv_52_91: { interna: 8.8 },
  tolerancia_conferencia: { valor: 0.05 },
};

// Classes que o usuário escolhe na análise
export const CLASSES = {
  revenda: { nome: 'Revenda', curto: 'Revenda' },
  insumo: { nome: 'Insumo / matéria-prima', curto: 'Insumo' },
  embalagem: { nome: 'Embalagem', curto: 'Embalagem' },
  uso: { nome: 'Uso e consumo', curto: 'Uso/consumo' },
  ativo: { nome: 'Ativo imobilizado', curto: 'Imobilizado' },
  fora: { nome: 'Não incide (fora do cálculo)', curto: 'Fora' },
};

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const ehST = (it) => /^(10|30|60|70|201|202|203|500)$/.test(it.cst) || it.vICMSST > 0;
export const ehIndustria = (emp) => (emp?.tipos || []).some((t) => /ind/i.test(t));
export const ehSimples = (emp) => /simples/i.test(emp?.regime || '');
// indústria de alimentos ou bebidas (CNAE divisões 10 e 11)
export const ehAlimentos = (emp) => /^1[01]/.test(String(emp?.cnae || '').replace(/\D/g, ''));
// classes que fazem sentido para o tipo de empresa (comércio não tem insumo nem embalagem)
export function classesDoTipo(emp) {
  if (ehIndustria(emp)) return ['revenda', 'insumo', 'embalagem', 'uso', 'ativo', 'fora'];
  if ((emp?.tipos || []).includes('comercio')) return ['revenda', 'uso', 'ativo', 'fora'];
  return ['uso', 'ativo', 'revenda', 'fora'];
}
// famílias de NCM aprendidas com o que o usuário classificou (4 primeiros dígitos, 3+ itens, 80% iguais)
export function familiasAprendidas(rows) {
  const cont = new Map();
  for (const r of rows || []) {
    if (!r.ncm || !/\|[cd]:/.test(r.chave) || r.chave.startsWith('st|') || r.chave.startsWith('sped|')) continue;
    const k = String(r.ncm).replace(/\D/g, '').slice(0, 4); if (k.length < 4) continue;
    const m = cont.get(k) || {}; m[r.classificacao] = (m[r.classificacao] || 0) + 1; cont.set(k, m);
  }
  const out = {};
  for (const [k, m] of cont) {
    const tot = Object.values(m).reduce((a, b) => a + b, 0);
    const [cl, n] = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
    if (tot >= 3 && n / tot >= 0.8 && cl !== 'fora') out['fam:' + k] = cl;
  }
  return out;
}

export function aliqInter(item, ufOrigem, P = PARAM_PADRAO) {
  const ai = P.aliquotas_interestaduais;
  if (['1', '2', '3', '8'].includes(String(item.orig))) return ai.importados / 100;
  if ([4, 7, 12].includes(Math.round(item.pICMS))) return Math.round(item.pICMS) / 100;
  return ((ai.ufs_7 || SSE).includes(ufOrigem) ? ai.sul_sudeste : ai.demais) / 100;
}

// ------------------------------------------------------------- Anexo 05 (MVA)
export function acharST(item, tabela) {
  if (!tabela?.length) return null;
  const hoje = new Date().toISOString().slice(0, 10);
  const vig = tabela.filter((t) => (!t.vigencia_inicio || t.vigencia_inicio <= hoje) && (!t.vigencia_fim || t.vigencia_fim >= hoje));
  const cest = String(item.cest || '').replace(/\D/g, '');
  if (cest.length === 7) { const t = vig.find((x) => x.cest.replace(/\D/g, '') === cest); if (t) return { ...t, como: 'CEST' }; }
  const ncm = String(item.ncm || '');
  let melhor = [], tam = 0;
  for (const t of vig) for (const p of t.ncm || []) {
    const pp = String(p).replace(/\D/g, ''); if (!pp || !ncm.startsWith(pp)) continue;
    if (pp.length > tam) { tam = pp.length; melhor = [t]; } else if (pp.length === tam && !melhor.includes(t)) melhor.push(t);
  }
  if (!melhor.length) return null;
  return { ...melhor[0], como: 'NCM', ambiguo: melhor.length > 1, opcoes: melhor.map((m) => m.cest) };
}
export function mvaPara(st, a) {
  const pct = Math.round(a * 100);
  const v = pct === 4 ? st.mva_4 : pct === 7 ? st.mva_7 : pct === 12 ? st.mva_12 : null;
  return (v ?? st.mva_original ?? 0) / 100;
}

// ------------------------------------------------------------- sugestão de classe
const PALAVRAS = {
  uso: /\b(papel toalha|copo descart|detergente|limpeza|escritorio|caneta|uniforme|epi|luva|bota|cafe|material de expediente|lampada|tinta|diluente|parafuso|ferramenta|oleo lubrificante|graxa|peca|filtro)\b/,
  ativo: /\b(maquina|equipamento|motor|compressor|freezer|refrigerador|camara fria|empilhadeira|veiculo|computador|notebook|impressora|ar condicionado|balanca|gerador|transformador)\b/,
  embalagem: /^(embalagem|caixa|pote|tampa|rotulo|etiqueta|filme|saco|sacola|bobina|bandeja|frasco|garrafa|lacre)/,
};
// descrição sem lote, validade, fabricação e datas — é ela que identifica o produto de um mês para o outro
export function limparDescricao(d) {
  let t = String(d || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*(C[ÁA]LCULO DO ISSQN|INSCRI[ÇC][ÃA]O MUNICIPAL|DADOS ADICIONAIS|VALOR TOTAL DOS SERVI).*$/i, '');
  const corte = t.search(/(^|[\s\-|;,(])(lote|lt\.?|lot\.?|validade|val\.?|vcto|venc\.?|vencimento|fab\.?|fabrica[çc][ãa]o|data f(ab)?\.?|dt\.? ?fab|dt\.? ?val|n\.? ?lote)(\s|:|\.|\d|$)/i);
  if (corte > 3) t = t.slice(0, corte);
  t = t.replace(/\b\d{2}\/\d{2}\/\d{2,4}\b/g, '').replace(/[\s\-–|/:;,.]+$/g, '').trim();
  return t || String(d || '').slice(0, 60);
}
const chaveDesc = (d) => norm(limparDescricao(d)).slice(0, 60);
// chaves com que um produto é lembrado (código do fornecedor e descrição limpa)
export function chavesProduto(item, nota) {
  const k = [];
  if (item.cProd) k.push(`${nota.emit.cnpj}|c:${item.cProd}`);
  k.push(`${nota.emit.cnpj}|d:${chaveDesc(item.xProd)}`);
  return k;
}
export const chaveAprendida = (item, nota) => chavesProduto(item, nota)[0];
export const regraNCM = (ncm) => `regra:ncm:${ncm}`;
export const regraForn = (cnpj) => `regra:forn:${cnpj}`;
export { chaveDesc };

const ALIM = /^(04|07|08|09|10|11|12|13|15|17|18|19|20|21|2501|2915|2918|2936|3203|3302|3501|3502|3503|3504|3505|3507|3913)/;
const EMB = /^(3920|3921|3923|3924|4415|4808|4811|4819|4821|4823|7310|7612|7010)/;
const PECA = /\b(peca|parafuso|porca|arruela|rolamento|retentor|correia|filtro|valvula|mangueira|conexao|anel|junta|vedacao|fusivel|rele|contator|sensor|resistencia|lampada|cabo|fio|terminal|abracadeira|engrenagem|mola|bucha)\b/;

export function sugerirClasse(item, nota, emp, aprendidos = {}) {
  const s = sugerirClasse0(item, nota, emp, aprendidos);
  if (s.classe && !classesDoTipo(emp).includes(s.classe)) {
    // ex.: comércio com memória de "insumo" vinda de outra empresa do grupo
    if ((s.classe === 'insumo' || s.classe === 'embalagem') && (emp?.tipos || []).includes('comercio')) return { classe: 'revenda', por: s.por + ' (comércio)' };
    return { classe: null, por: '' };
  }
  return s;
}
function sugerirClasse0(item, nota, emp, aprendidos) {
  for (const k of chavesProduto(item, nota)) if (aprendidos[k]) return { classe: aprendidos[k], por: 'já classificado antes' };
  const old = `${nota.emit.cnpj}|${item.cProd || norm(item.xProd).slice(0, 40)}`;
  if (aprendidos[old]) return { classe: aprendidos[old], por: 'já classificado antes' };
  // regras fixas da empresa
  if (aprendidos[regraForn(nota.emit.cnpj)]) return { classe: aprendidos[regraForn(nota.emit.cnpj)], por: 'regra do fornecedor' };
  if (item.ncm && aprendidos[regraNCM(item.ncm)]) return { classe: aprendidos[regraNCM(item.ncm)], por: `regra do NCM ${item.ncm}` };
  const d = norm(limparDescricao(item.xProd));
  const cf = String(item.cfop || '');
  if (/^[67]55[1-5]$|^[67]406$/.test(cf)) return { classe: 'ativo', por: `CFOP ${cf}` };
  if (/^[67]55[6-7]$|^[67]407$/.test(cf)) return { classe: 'uso', por: `CFOP ${cf}` };
  if (/^[67]9(01|02|03|05|06|07|08|09|13|14|15|16|20|21|24|25)$/.test(cf)) return { classe: 'fora', por: `CFOP ${cf} (remessa/retorno)` };
  const sing = (t) => t.split(' ').map((w) => (w.length > 3 ? w.replace(/(oes|aes)$/, 'ao').replace(/s$/, '') : w)).join(' ');
  const ds = ' ' + sing(d) + ' ';
  const listas = [['insumo', emp?.insumos], ['embalagem', emp?.embalagens], ['revenda', emp?.revenda]];
  for (const [cl, txt] of listas) {
    const termos = String(txt || '').split(/[,;\n]|\se\s/).map((t) => sing(norm(t))).filter((t) => t.length >= 3);
    if (termos.some((t) => ds.includes(' ' + t + ' ') || ds.includes(' ' + t))) return { classe: cl, por: 'perfil da empresa' };
  }
  if (PALAVRAS.ativo.test(d)) return { classe: 'ativo', por: 'descrição' };
  if (PALAVRAS.embalagem.test(d) && ehIndustria(emp)) return { classe: 'embalagem', por: 'descrição' };
  if (PALAVRAS.uso.test(d)) return { classe: 'uso', por: 'descrição' };
  // família do NCM (indústria)
  const ncm = String(item.ncm || '');
  if (ncm.length >= 4 && aprendidos['fam:' + ncm.slice(0, 4)]) return { classe: aprendidos['fam:' + ncm.slice(0, 4)], por: `família do NCM ${ncm.slice(0, 4)} (aprendida)` };
  if (ehIndustria(emp)) {
    if (ehAlimentos(emp) && ALIM.test(ncm)) return { classe: 'insumo', por: 'família do NCM' };
    if (EMB.test(ncm)) return { classe: 'embalagem', por: 'família do NCM' };
  }
  if (/^(84|85)/.test(ncm)) return PECA.test(d) ? { classe: 'uso', por: 'família do NCM (peça)' } : { classe: 'ativo', por: 'família do NCM' };
  if (/^(3402|3405|3808|4818|9603|9608|9609|4820|6116|6401|6402|6403|6505|6506)/.test(ncm)) return { classe: 'uso', por: 'família do NCM' };
  if (!ehIndustria(emp) && (emp?.tipos || []).includes('comercio') && /^[67](10[2-8]|40[1-5])$/.test(cf)) return { classe: 'revenda', por: 'empresa comercial' };
  return { classe: null, por: '' };
}

// ------------------------------------------------------------- regras especiais da nota
export function regrasDaNota(nota) {
  const inf = norm(nota.infCpl);
  const r = [];
  const sn = nota.emit.crt === '1' || nota.emit.crt === '4' || nota.itens.some((i) => /^(101|102|103|201|202|203|300|400|500|900)$/.test(i.cst) && i.cst.length === 3) || /simples nacional/.test(inf);
  if (sn) {
    let p = nota.itens.find((i) => i.pCredSN)?.pCredSN || 0;
    const m = String(nota.infCpl || '').match(/aproveitamento.{0,80}?(\d{1,2}[,.]\d{1,4})\s*%/i) || String(nota.infCpl || '').match(/al[ií]quota de\s*(\d{1,2}[,.]\d{1,4})\s*%/i);
    if (!p && m) p = Number(m[1].replace(',', '.'));
    const mv = String(nota.infCpl || '').match(/cr[ée]dito de ICMS no valor de R\$\s*([\d.]+,\d{2})/i);
    const vCred = nota.itens.reduce((s, i) => s + (i.vCredICMSSN || 0), 0) || (mv ? Number(mv[1].replace(/\./g, '').replace(',', '.')) : 0);
    r.push({ id: 'simples', nome: 'Simples Nacional', pCred: p, vCred });
  }
  if (/52 ?\/ ?91|convenio icms 52/.test(inf) || nota.itens.some((i) => i.pRedBC > 0)) r.push({ id: 'c5291', nome: 'Conv. 52/91' });
  if (nota.modFrete === '0' && nota.totais.vFrete > 0) r.push({ id: 'cif', nome: 'Frete CIF' });
  if (nota.itens.some(ehST)) r.push({ id: 'st', nome: 'Item com ST' });
  if (nota.totais.vIPI > 0) r.push({ id: 'ipi', nome: 'IPI na base' });
  return r;
}

// ------------------------------------------------------------- cálculo por nota
// classes: { [nItem]: classe }   freteCte: frete do CT-e (FOB) cobrado junto (do extrato)
// regimes: [{ tipo, numero, inicio, fim, fundamento, efeitos: [{ tipo, pct, receitas, classes, ncm, descricao }] }]
export function regimesVigentes(regimes, data) {
  const d = String(data || '').slice(0, 10);
  return (regimes || []).filter((r) => (!r.inicio || !d || r.inicio <= d) && (!r.fim || !d || r.fim >= d));
}
const EFEITO_NOME = { dispensa: 'Dispensa', diferimento: 'Diferimento', reducao_base: 'Redução de base', carga_efetiva: 'Carga efetiva', credito_presumido: 'Crédito presumido', outro: 'Observação' };
export { EFEITO_NOME };
export function calcularNota(nota, { emp, classes = {}, freteCte = 0, receitaFrete = '1154', receitaCobrada = null, stConfirm = {}, tabela = [], P = PARAM_PADRAO, regimes = [] } = {}) {
  const ufO = nota.emit.uf; const interna = (P.aliquota_interna?.PB ?? 20) / 100;
  const simples = ehSimples(emp);
  const ind = ehIndustria(emp) && !simples; const regras = regrasDaNota(nota);
  const vig = regimesVigentes(regimes, nota.emissao);
  const usados = new Map();
  // efeitos do regime especial sobre o ICMS de um item ('1154' ou '1106')
  const ajustar = (g, x, cl, rec) => {
    if (!g || !vig.length) return g;
    let out = { ...g };
    for (const r of vig) for (const ef of r.efeitos || []) {
      if (ef.tipo === 'outro') continue;
      if (ef.receitas?.length && !ef.receitas.includes(rec)) continue;
      if (ef.classes?.length && !ef.classes.includes(cl)) continue;
      const pref = String(ef.ncm || '').split(/[,;\s]+/).map((p) => p.replace(/\D/g, '')).filter(Boolean);
      if (pref.length && !pref.some((p) => String(x.it.ncm || '').startsWith(p))) continue;
      const pct = Number(ef.pct || 0) / 100; const op = x.valor + x.it.vIPI + x.freteCte; const antes = out.icms;
      if (ef.tipo === 'dispensa' || ef.tipo === 'diferimento') out.icms = 0;
      else if (ef.tipo === 'reducao_base') { out.bc = r2(out.bc * (1 - pct)); out.icms = r2(out.icms * (1 - pct)); }
      else if (ef.tipo === 'carga_efetiva') out.icms = r2(op * pct);
      else if (ef.tipo === 'credito_presumido') out.icms = r2(Math.max(0, out.icms - (ef.sobre === 'imposto' ? out.icms : op) * pct));
      if (out.icms !== antes) { out.regime = `${r.tipo}${r.numero ? ' nº ' + r.numero : ''}`; usados.set(r.tipo + r.numero + ef.tipo, { r, ef }); }
    }
    return out;
  };
  const sn = regras.find((x) => x.id === 'simples');
  const valNF = nota.itens.reduce((s, i) => s + i.vProd + i.vFrete + i.vSeg + i.vOutro - i.vDesc + i.vIPI, 0) || 1;
  const cargaNF = (nota.totais.vICMS || 0) / valNF;
  if (!sn && !regras.some((x) => x.id === 'c5291') && nota.itens.length && nota.itens.every((i) => /^(84|85|90)/.test(i.ncm)) && cargaNF > 0.02 && nota.itens.every((i) => cargaNF < aliqInter(i, ufO, P) - 0.005 || ['1', '2', '3', '8'].includes(String(i.orig))))
    regras.push({ id: 'c5291', nome: 'Conv. 52/91', suspeita: true });
  const c5291 = regras.some((x) => x.id === 'c5291');
  const somaProd = nota.itens.reduce((s, i) => s + i.vProd, 0) || 1;
  freteCte = Math.max(0, r2((freteCte || 0) - (nota.totais.vFrete || 0)));   // frete do extrato que não está na NF (CT-e/FOB)
  const itens = nota.itens.map((it) => {
    const a = aliqInter(it, ufO, P);
    
    const valor = it.vProd + it.vFrete + it.vSeg + it.vOutro - it.vDesc;      // sem IPI
    const classe = classes[it.n] || null;
    let st = acharST(it, tabela);
    // achado só pelo NCM (sem CEST): na Conferência, nota cobrada na 1154 fica na 1154; no manual, vale a confirmação do usuário
    if (st && st.como === 'NCM') {
      const conf = stConfirm[it.n];
      if (conf === false || (conf === undefined && receitaCobrada === '1154')) st = null;
      else if (st) st = { ...st, porNCM: true };
    }
    return { it, a, freteCte: 0, valor, classe, st, temST: ehST(it) };
  });
  // frete cobrado no extrato (CT-e) vai só para os itens daquela receita, pelo valor dos produtos
  const daReceita = itens.filter((x) => receitaFrete === '1106' ? (x.st || x.temST) : !x.temST);
  const somaRec = daReceita.reduce((s, x) => s + x.it.vProd, 0) || 1;
  daReceita.forEach((x) => { x.freteCte = freteCte * x.it.vProd / somaRec; });

  // ---------- 1154 — base "por dentro" (art. 14, X/XII e §3º; art. 106 §2º)
  const base1154 = (x, { comIPI, limitarCredito }) => {
    const { it, a } = x;
    const total = x.valor + (comIPI ? it.vIPI : 0) + x.freteCte;
    // Simples Nacional: o crédito é o informado na nota (art. 23 da LC 123/2006), não há destaque
    const vICMS = sn ? (sn.vCred ? sn.vCred * it.vProd / somaProd : (sn.pCred || 0) / 100 * x.valor) : it.vICMS;
    const credNF = limitarCredito ? Math.min(vICMS, a * (x.valor + it.vIPI)) : vICMS;
    const cred = credNF + x.freteCte * a;
    const bc = (total - cred) / (1 - interna);
    const icms = c5291 ? bc * ((P.carga_conv_52_91?.interna ?? 8.8) / 100 - cargaNF) : bc * (interna - a);
    return { bc: r2(bc), icms: r2(Math.max(0, icms)), cred: r2(cred) };
  };
  // Simples Nacional (destinatário): diferença entre a alíquota interna e a interestadual sobre o valor da operação,
  // sem agregar valor (LC 123/2006, art. 13, §1º, XIII, g, 2, e §5º) — alíquota interestadual das empresas não optantes
  const baseSN = (x, { comIPI }) => {
    const bc = x.valor + (comIPI ? x.it.vIPI : 0) + x.freteCte;
    return { bc: r2(bc), icms: r2(Math.max(0, bc * (interna - x.a))), cred: r2(bc * x.a), sn: true };
  };
  const st1106 = (x, comIPI = true) => {
    const { it } = x; const mva = mvaPara(x.st || { mva_original: 0 }, x.a);
    const bcst = (x.valor + (comIPI ? it.vIPI : 0) + x.freteCte) * (1 + mva);
    return { bc: r2(bcst), mva: r2(mva * 100), icms: r2(Math.max(0, bcst * interna - x.a * (x.valor + x.freteCte) - it.vICMSST)) };
  };
  const res = { n1154: { sefaz: 0, devido: 0, bcSefaz: 0 }, n1106: { sefaz: 0, devido: 0 }, itens: [], motivos: [], regras };
  for (const x of itens) {
    const { it } = x; const linha = { n: it.n, cod: it.cProd || '', desc: it.xProd, ncm: it.ncm, cfop: it.cfop, classe: x.classe, a: x.a, valor: r2(x.valor), ipi: it.vIPI, fr: r2(x.freteCte), stRet: it.vICMSST || 0, st: null, g1154: null, g1106: null };
    // método SEFAZ: tudo que não tem ST vai para a 1154 (com IPI); itens do Anexo 05 sem ST retido vão para a 1106
    if (!x.temST) { const s = simples ? baseSN(x, { comIPI: true }) : base1154(x, { comIPI: true, limitarCredito: true }); res.n1154.sefaz += s.icms; res.n1154.bcSefaz += s.bc; linha.sefaz1154 = s.icms; }
    if (x.st || x.temST) { const s = st1106(x); res.n1106.sefaz += s.icms; linha.sefaz1106 = s.icms; }
    // devido
    const cl = x.classe;
    const b1154 = (comIPI) => (simples ? baseSN(x, { comIPI }) : base1154(x, { comIPI, limitarCredito: true }));
    const poe1154 = (d) => { d = ajustar(d, x, cl, '1154'); linha.g1154 = d; res.n1154.devido += d.icms; };
    if (cl && cl !== 'fora') {
      if (x.st && !(ind && (cl === 'insumo' || cl === 'embalagem'))) {
        // 1106 — ST por entradas (MVA do Anexo 05)
        if (cl === 'revenda') {
          const v = ajustar(st1106(x), x, cl, '1106');
          linha.g1106 = { ...v, cest: x.st.cest, como: x.st.como, ambiguo: x.st.ambiguo };
          res.n1106.devido += v.icms;
        } else if (!x.temST) {
          // uso/consumo/ativo de item do Anexo 05: diferencial (1154)
          poe1154(b1154(true));
        }
      } else if (!x.temST) {
        if (cl === 'revenda') poe1154(b1154(false));
        else if (cl === 'uso' || cl === 'ativo') poe1154(b1154(true));
        else if (!ind) poe1154(b1154(false));
        // indústria (regime normal) + insumo/embalagem: fora (sem antecipação na entrada de insumo)
      }
    }
    res.itens.push(linha);
  }
  for (const k of ['n1154', 'n1106']) for (const f in res[k]) res[k][f] = r2(res[k][f]);
  // motivos legíveis
  const doIPI = itens.some((x) => x.classe === 'revenda' && x.it.vIPI > 0 && !x.st);
  if (doIPI) res.motivos.push({ id: 'ipi', texto: 'IPI fora da base na compra para revenda', base: 'RICMS-PB, art. 14, §2º' });
  if (ind && itens.some((x) => x.st && (x.classe === 'insumo' || x.classe === 'embalagem'))) res.motivos.push({ id: 'st_insumo', texto: 'Insumo de indústria não sujeito à ST', base: 'RICMS-PB, art. 390, §4º, VI' });
  if (ind && itens.some((x) => !x.st && (x.classe === 'insumo' || x.classe === 'embalagem'))) res.motivos.push({ id: 'insumo_1154', texto: 'Insumo/embalagem de indústria sem antecipação', base: 'RICMS-PB, art. 106 (confira a base legal)', conferir: true });
  if (itens.some((x) => x.classe === 'fora')) res.motivos.push({ id: 'fora', texto: 'Item marcado como não incidente', base: 'Conforme a sua análise' });
  if (simples) res.motivos.push({ id: 'simples_dest', texto: 'Empresa do Simples Nacional: diferença entre a alíquota interna e a interestadual sobre o valor da operação, sem agregar valor', base: 'LC 123/2006, art. 13, §1º, XIII, g, 2, e §5º (confira com o extrato)', conferir: true });
  for (const { r, ef } of usados.values()) res.motivos.push({ id: 'regime', texto: `Regime especial ${r.tipo}${r.numero ? ' nº ' + r.numero : ''}: ${EFEITO_NOME[ef.tipo] || ef.tipo}${ef.pct ? ' ' + String(ef.pct).replace('.', ',') + '%' : ''}${ef.descricao ? ' — ' + ef.descricao : ''}`, base: r.fundamento || 'Termo do regime especial' });
  if (!sn && !simples && itens.some((x) => x.it.vICMS > x.a * x.valor + 0.05)) res.motivos.push({ id: 'credito', texto: 'Crédito limitado à alíquota interestadual sobre o valor da operação', base: 'RICMS-PB, art. 106, §2º' });
  return res;
}

// ------------------------------------------------------------- conferência com o extrato da SEFAZ
export function conferir(guia, notas, calcular, P = PARAM_PADRAO) {
  const tol = P.tolerancia_conferencia?.valor ?? 0.05;
  const rec = guia.receita === '1106' ? 'n1106' : 'n1154';
  const linhas = [];
  const usadas = new Set();
  for (const g of guia.notas) {
    const n = notas.find((x) => x.numero === g.numero && (!g.cnpj || x.emit.cnpj === g.cnpj));
    if (!n) { linhas.push({ numero: g.numero, cnpj: g.cnpj, uf: g.uf, cobrado: g.icms, devido: null, status: 'sem_arquivo' }); continue; }
    usadas.add(n);
    const c = calcular(n, g.frete || 0, guia.receita);
    const devido = c[rec].devido, sefaz = c[rec].sefaz;
    const dif = r2(g.icms - devido);
    linhas.push({ numero: g.numero, cnpj: g.cnpj, uf: g.uf, emit: n.emit.nome, cobrado: g.icms, metodoSefaz: sefaz, devido, dif,
      status: Math.abs(dif) <= Math.max(tol, 0.01) ? 'ok' : dif > 0 ? 'cobrado_a_mais' : 'cobrado_a_menos', calc: c, nota: n,
      replica: Math.abs(sefaz - g.icms) <= Math.max(1, g.icms * 0.005) });
  }
  const naoCobradas = notas.filter((n) => !usadas.has(n));
  const tot = (f) => r2(linhas.reduce((s, l) => s + (l[f] || 0), 0));
  return { linhas, naoCobradas, cobrado: tot('cobrado'), devido: tot('devido'), contestavel: r2(linhas.filter((l) => l.dif > 0).reduce((s, l) => s + l.dif, 0)) };
}
