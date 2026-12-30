// apura. — leitura das certidões em PDF (Monitoramento)
// Reconhece o tipo (Federal, Estadual, Municipal, FGTS e Trabalhista), a situação, o CNPJ,
// a data de emissão e a validade. O que não achar, o usuário completa na tela.

export const TIPOS_CERTIDAO = {
  federal: { nome: 'Federal', orgao: 'Receita Federal / PGFN', curto: 'Federal', raiz: true },
  estadual: { nome: 'Estadual', orgao: 'SEFAZ', curto: 'Estadual' },
  municipal: { nome: 'Municipal', orgao: 'Prefeitura', curto: 'Municipal' },
  fgts: { nome: 'FGTS (CRF)', orgao: 'Caixa', curto: 'FGTS' },
  trabalhista: { nome: 'Trabalhista (CNDT)', orgao: 'TST', curto: 'Trabalhista', raiz: true },
  outra: { nome: 'Outra', orgao: '', curto: 'Outra' },
};
export const ORDEM_CERTIDOES = ['federal', 'estadual', 'municipal', 'fgts', 'trabalhista'];

const sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const iso = (d) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(d || ''); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const somaDias = (isoD, n) => { const d = new Date(isoD + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** texto corrido do PDF (as páginas do textoDoPdf) */
export function textoCorrido(paginas) {
  return paginas.map((itens) => {
    const rows = [];
    for (const it of [...itens].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const r = rows.find((x) => Math.abs(x.y - it.y) <= 2.5); if (r) r.i.push(it); else rows.push({ y: it.y, i: [it] });
    }
    return rows.map((r) => r.i.sort((a, b) => a.x - b.x).map((x) => x.s).join(' ')).join('\n');
  }).join('\n');
}

export function lerCertidao(texto) {
  const t = String(texto || '').replace(/[ \t]+/g, ' ');
  const s = sem(t).toLowerCase();
  // tipo
  let tipo = 'outra';
  if (/\bfgts\b|regularidade do fgts|\bcrf\b/.test(s)) tipo = 'fgts';
  else if (/debitos trabalhistas|\bcndt\b|justica do trabalho|tribunal superior do trabalho/.test(s)) tipo = 'trabalhista';
  else if (/tributos federais|divida ativa da uniao|receita federal|procuradoria-geral da fazenda nacional/.test(s)) tipo = 'federal';
  else if (/prefeitura|municipio de|fazenda municipal|tributos municipais|debitos municipais|secretaria (municipal|de financas|da receita municipal)/.test(s)) tipo = 'municipal';
  else if (/secretaria (de estado )?da fazenda|secretaria de estado da receita|\bsefaz\b|fazenda estadual|governo do estado|receita estadual/.test(s)) tipo = 'estadual';
  // situação
  let situacao = '';
  if (tipo === 'fgts') situacao = /irregular/.test(s) ? 'Irregular' : 'Regular';
  else if (/positiva com efeitos? de negativa/.test(s)) situacao = 'Positiva com efeitos de negativa';
  else if (/certidao positiva|constam debitos/.test(s) && !/nao constam/.test(s)) situacao = 'Positiva';
  else if (/negativa/.test(s)) situacao = 'Negativa';
  // CNPJ
  const mc = /(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/.exec(t) || /cnpj[^\d]{0,20}(\d{14})/i.exec(t);
  const cnpj = mc ? mc[1].replace(/\D/g, '') : '';
  // emissão
  const me = /(?:emitid[ao]|expedi[çc][ãa]o|expedid[ao]|data d[ae] emiss[ãa]o|emiss[ãa]o)[^\n]{0,60}?(\d{2}\/\d{2}\/\d{4})/i.exec(t)
    || /certifica[çc][ãa]o n[úu]mero[^\n]*\n?[^\d]{0,40}(\d{2}\/\d{2}\/\d{4})/i.exec(t);
  const emissao = me ? iso(me[1]) : null;
  // validade: "Validade: 24/11/2025 a 23/12/2025" (FGTS), "Válida até 04/05/2026", "Validade: 22/05/2026 - 180 dias", "válida por 90 dias"
  let validade = null;
  const mfaixa = /validade[^\d]{0,15}(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[ée])\s*(\d{2}\/\d{2}\/\d{4})/i.exec(t);
  const mate = /v[áa]lid[ao]\w*[^\d\n]{0,30}?at[ée][^\d]{0,12}(\d{2}\/\d{2}\/\d{4})/i.exec(t);
  const mval = /validade[^\d]{0,15}(\d{2}\/\d{2}\/\d{4})/i.exec(t);
  const mpor = /v[áa]lid[ao] (?:por|pelo prazo de) (\d{1,3})\s*(?:\([^)]*\)\s*)?dias/i.exec(t) || /validade[^\d]{0,15}(\d{1,3})\s*(?:\([^)]*\)\s*)?dias/i.exec(t);
  if (mfaixa) validade = iso(mfaixa[2]);
  else if (mate) validade = iso(mate[1]);
  else if (mval) validade = iso(mval[1]);
  else if (mpor && emissao) validade = somaDias(emissao, Number(mpor[1]));
  if (validade && emissao && validade < emissao) validade = null;
  // número / código de controle
  const mn = /(?:c[óo]digo de controle(?: da certid[ãa]o)?|certid[ãa]o\s*n(?:[º°]|o\.|[úu]mero)|certifica[çc][ãa]o n[úu]mero|n[úu]mero da certid[ãa]o)\s*:?\s*([A-Z0-9][A-Z0-9./-]{3,40})/i.exec(t);
  const numero = mn ? mn[1].replace(/[.,]$/, '') : '';
  return { tipo, orgao: TIPOS_CERTIDAO[tipo].orgao, situacao, cnpj, emissao, validade, numero };
}

/** situação de uma certidão pela validade: vencida, vence (até 15 dias), ok */
export function statusCertidao(c, hoje = new Date().toISOString().slice(0, 10)) {
  if (!c?.validade) return { k: 'sem', cor: 'gray', txt: 'Sem validade', dias: null };
  const dias = Math.round((new Date(c.validade + 'T12:00:00') - new Date(hoje + 'T12:00:00')) / 864e5);
  if (dias < 0) return { k: 'vencida', cor: 'red', txt: `Vencida há ${-dias} dia${dias === -1 ? '' : 's'}`, dias };
  if (dias <= 15) return { k: 'vence', cor: 'amber', txt: dias === 0 ? 'Vence hoje' : `Vence em ${dias} dia${dias === 1 ? '' : 's'}`, dias };
  return { k: 'ok', cor: 'green', txt: 'Válida', dias };
}
/**
 * a certidão mais nova de cada tipo, por empresa.
 * Com emps (todas as empresas conhecidas): a Federal e a Trabalhista valem para o CNPJ inteiro (matriz e filiais),
 * então a filial sem a própria usa a do grupo, marcada com herdada: true.
 */
export function ultimasPorTipo(lista, emps = null) {
  const m = new Map();
  const novo = (a, c) => !a || String(c.validade || '') > String(a.validade || '');
  for (const c of lista) { const k = c.empresa_id + '|' + c.tipo; if (novo(m.get(k), c)) m.set(k, c); }
  if (!emps) return m;
  const raizDe = new Map(emps.map((e) => [e.id, String(e.cnpj || '').slice(0, 8)]));
  const doGrupo = new Map();
  for (const c of lista) { if (!TIPOS_CERTIDAO[c.tipo]?.raiz) continue; const r = raizDe.get(c.empresa_id); if (!r) continue; const k = r + '|' + c.tipo; if (novo(doGrupo.get(k), c)) doGrupo.set(k, c); }
  for (const e of emps) for (const t of Object.keys(TIPOS_CERTIDAO).filter((x) => TIPOS_CERTIDAO[x].raiz)) {
    const g = doGrupo.get(String(e.cnpj || '').slice(0, 8) + '|' + t); if (!g) continue;
    const k = e.id + '|' + t; const own = m.get(k);
    if (!own || String(g.validade || '') > String(own.validade || '')) m.set(k, g.empresa_id === e.id ? g : { ...g, herdada: true });
  }
  return m;
}
/** ids de todas as empresas do mesmo CNPJ (matriz e filiais), para buscar as certidões do grupo */
export const idsDoGrupo = (emps, todas) => { const rs = new Set(emps.map((e) => String(e.cnpj || '').slice(0, 8))); return [...new Set([...emps.map((e) => e.id), ...todas.filter((e) => rs.has(String(e.cnpj || '').slice(0, 8))).map((e) => e.id)])]; };
