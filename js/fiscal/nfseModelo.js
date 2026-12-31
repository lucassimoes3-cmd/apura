// apura. — NFS-e pelo app do cliente: modelo de cada empresa (o escritório preenche uma vez), pedido de emissão
// e de cancelamento, conferência dos campos e consulta do tomador pelo CNPJ/CEP. A emissão em si (DPS assinada
// com o certificado da empresa e enviada à Sefin Nacional) fica no servidor — etapa 2.

export const TRIB_ISS = [['1', 'Operação tributável'], ['2', 'Imunidade'], ['3', 'Exportação de serviço'], ['4', 'Não incidência']];
export const RET_ISS = [['1', 'Não retido'], ['2', 'Retido pelo tomador'], ['3', 'Retido pelo intermediário']];
export const RETENCOES = [['pis', 'PIS'], ['cofins', 'COFINS'], ['csll', 'CSLL'], ['irrf', 'IRRF'], ['inss', 'INSS']];
// motivos de cancelamento da NFS-e nacional (evento de cancelamento)
export const MOTIVOS_CANC = [['1', 'Erro na emissão'], ['2', 'Serviço não prestado'], ['9', 'Outros']];

const num = (v) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : 0; };
export const dig = (v) => String(v || '').replace(/\D/g, '');

export function servicoPadrao() {
  return { id: 's' + Math.random().toString(36).slice(2, 8), nome: '', cTribNac: '', cTribMun: '', cNBS: '', descricao: '', tribISS: '1', retISS: '1', aliqISS: '',
    ret: { pis: '', cofins: '', csll: '', irrf: '', inss: '' }, ibscbs: { cst: '', cClassTrib: '' }, cIndOp: '' };
}
export function modeloDe(empresa) {
  const m = empresa?.perfil_fiscal?.nfse || empresa?.nfse || null;
  return { ...(m || {}), servicos: Array.isArray(m?.servicos) ? m.servicos : [], tomadores: Array.isArray(m?.tomadores) ? m.tomadores : [], obs: m?.obs || '',
    ambiente: m?.ambiente === 'producao' ? 'producao' : 'teste', serie: m?.serie || '900', totTrib: m?.totTrib || {} };
}

// situação no Simples (vale para o valor aproximado dos tributos): 'mei' | 'mepp' (ME/EPP) | 'nao' (não optante)
export const situacaoSN = (regime) => (/mei/i.test(regime || '') ? 'mei' : /simples/i.test(regime || '') ? 'mepp' : 'nao');
// formas que a Receita aceita: MEI nunca a alíquota do Simples (E0710); ME/EPP nunca "não informar" (E0712);
// não optante nem "não informar" nem a alíquota do Simples (E0713)
export function opcoesTotTrib(sit) {
  const SN = ['sn', 'Alíquota do Simples Nacional']; const PCT = ['pct', 'Percentuais federal, estadual e municipal']; const NAO = ['nao', 'Não informar'];
  return sit === 'mei' ? [NAO, PCT] : sit === 'mepp' ? [SN, PCT] : [PCT];
}
export const totTribPadrao = (sit) => (sit === 'mei' ? 'nao' : sit === 'mepp' ? 'sn' : 'pct');
// o que falta no modelo da empresa para a nota não voltar recusada
export function conferirModelo(e) {
  const f = []; if (!e) return f;
  const m = modeloDe(e); const sit = situacaoSN(e.regime); const tt = m.totTrib || {};
  if (!/^\d{7}$/.test(dig(m.ibge))) f.push('código IBGE do município no Modelo da nota');
  const tipo = opcoesTotTrib(sit).some(([k]) => k === tt.tipo) ? tt.tipo : null;
  if (sit === 'mepp' && !(tipo === 'sn' && num(tt.sn) > 0) && !(tipo === 'pct' && [tt.fed, tt.est, tt.mun].some((x) => String(x ?? '').trim() !== ''))) f.push('alíquota do Simples (%) no Modelo da nota');
  if (sit === 'nao' && !(tipo === 'pct' && [tt.fed, tt.est, tt.mun].some((x) => String(x ?? '').trim() !== ''))) f.push('percentuais aproximados dos tributos no Modelo da nota');
  return f;
}
// endereço do tomador: em branco ou completo (pela metade a Receita recusa)
export function enderecoOk(t = {}) {
  const partes = [dig(t.cep), (t.logradouro || '').trim(), (t.bairro || '').trim()]; // sem número vai "S/N"
  const algum = partes.some(Boolean); const todos = dig(t.cep).length === 8 && partes.slice(1).every(Boolean);
  return { algum, todos, ok: !algum || todos };
}

// confere o pedido antes de autorizar: o que falta e o que parece errado (o escritório decide)
export function conferir(d = {}) {
  const f = []; const a = [];
  const t = d.tomador || {}; const s = d.servico || {}; const v = d.valores || {}; const tr = d.trib || {};
  if (![11, 14].includes(dig(t.doc).length)) f.push('CPF ou CNPJ do tomador');
  if ((t.nome || '').trim().length < 3) f.push('nome do tomador');
  const end = enderecoOk(t);
  if (dig(t.doc).length === 14 && !end.todos) f.push('endereço completo do tomador (CEP, rua e bairro)');
  else if (!end.ok) f.push('endereço do tomador completo (CEP, rua e bairro) ou em branco');
  if (!(t.cidade || '').trim()) f.push('cidade do tomador');
  if (!/^\d{6}$/.test(dig(s.cTribNac))) f.push('código de tributação nacional (6 dígitos)');
  if ((s.descricao || '').trim().length < 5) f.push('descrição do serviço');
  if (!(num(v.servico) > 0)) f.push('valor do serviço');
  if (!(s.local || '').trim()) f.push('local da prestação');
  if (!d.data) f.push('data da prestação');
  if (!/^\d{9}$/.test(dig(s.cNBS))) f.push('código NBS do serviço (9 dígitos)');
  if (tr.retISS === '2' && !(num(tr.aliqISS) > 0)) a.push('ISS retido pelo tomador sem alíquota informada.');
  if (num(v.desconto) >= num(v.servico) && num(v.servico) > 0) f.push('desconto menor que o valor do serviço');
  const retTot = RETENCOES.reduce((s2, [k]) => s2 + num(tr.ret?.[k]), 0);
  if (retTot >= 40) a.push(`Retenções somam ${retTot.toLocaleString('pt-BR')}%: confira.`);
  if (d.data && d.data > new Date().toISOString().slice(0, 10)) a.push('Data da prestação no futuro.');
  return { falta: f, alertas: a };
}

// valores da nota: base, ISS e retenções (o que a Sefin calcula; aqui é a prévia para o escritório conferir)
export function calcular(d = {}) {
  const v = d.valores || {}; const tr = d.trib || {};
  const serv = num(v.servico); const desc = num(v.desconto); const base = Math.max(0, serv - desc);
  const iss = tr.tribISS === '1' && num(tr.aliqISS) > 0 ? Math.round(base * num(tr.aliqISS)) / 100 : 0;
  const ret = Object.fromEntries(RETENCOES.map(([k]) => [k, Math.round(base * num(tr.ret?.[k])) / 100]));
  const issRet = tr.retISS === '2' || tr.retISS === '3' ? iss : 0;
  const totRet = Object.values(ret).reduce((s2, x) => s2 + x, 0) + issRet;
  return { servico: serv, desconto: desc, base, iss, issRet, ret, totRet: Math.round(totRet * 100) / 100, liquido: Math.round((base - totRet) * 100) / 100 };
}

// pedido montado a partir do formulário (o mesmo formato no app, na correção do escritório e no envio)
export function montarPedido(st, servicoModelo) {
  const sm = servicoModelo || {};
  return {
    tipo: 'nfse', v: 2, emissao: 'autorizar',
    tomador: { doc: dig(st.doc), nome: (st.nome || '').trim(), cep: dig(st.cep), logradouro: (st.logradouro || '').trim(), numero: (st.numero || '').trim(), bairro: (st.bairro || '').trim(),
      cidade: (st.cidade || '').trim(), uf: (st.uf || '').trim().toUpperCase(), ibge: dig(st.ibge), email: (st.email || '').trim(), fone: (st.fone || '').trim() },
    servico: { modelo: sm.id || '', nome: sm.nome || '', cTribNac: dig(st.cTribNac ?? sm.cTribNac), cTribMun: (st.cTribMun ?? sm.cTribMun ?? '').trim(), cNBS: dig(st.cNBS ?? sm.cNBS),
      descricao: (st.descricao || '').trim(), local: (st.local || '').trim() },
    valores: { servico: num(st.valor), desconto: num(st.desconto) },
    trib: { tribISS: st.tribISS ?? sm.tribISS ?? '1', retISS: st.retISS ?? sm.retISS ?? '1', aliqISS: String(st.aliqISS ?? sm.aliqISS ?? ''),
      ret: Object.fromEntries(RETENCOES.map(([k]) => [k, String(st.ret?.[k] ?? sm.ret?.[k] ?? '')])), ibscbs: { ...(sm.ibscbs || {}), ...(st.ibscbs || {}) } },
    data: st.data || new Date().toISOString().slice(0, 10), obs: (st.obs || '').trim(),
  };
}

// consulta pública do tomador (CNPJ) e do endereço (CEP) — quando a internet não ajuda, o cliente digita
export async function buscarCnpj(cnpj) {
  const c = dig(cnpj); if (c.length !== 14) throw new Error('CNPJ incompleto.');
  const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${c}`); if (!r.ok) throw new Error('CNPJ não encontrado. Preencha os dados.');
  const j = await r.json();
  return { nome: j.razao_social || '', cep: dig(j.cep), logradouro: [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(' '), numero: j.numero || '', bairro: j.bairro || '',
    cidade: j.municipio || '', uf: j.uf || '', ibge: String(j.codigo_municipio_ibge || ''), email: (j.email || '').toLowerCase(), fone: j.ddd_telefone_1 || '' };
}
// "JOÃO PESSOA" → "João Pessoa" (preposições em minúsculo, como na nota)
// 1.31: nome com inicial maiúscula em cada palavra (menos de/da/do/das/dos/e no meio); o resto fica como foi digitado
export function iniciaisMaiusculas(t) {
  return String(t || '').replace(/\s+/g, ' ').trim().replace(/(^|[\s-])([^\s-]+)/g, (m, a, w) => a + (a && /^(de|da|do|das|dos|e|d')$/i.test(w) && w === w.toLowerCase() ? w : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)));
}
export function nomeProprio(t) {
  return String(t || '').toLowerCase().replace(/(^|[\s-])([^\s-]+)/g, (m, a, w) => a + (/^(de|da|do|das|dos|e)$/.test(w) && a ? w : w.charAt(0).toUpperCase() + w.slice(1)));
}
// município da empresa no formato da nota ("João Pessoa/PB"): pelo código IBGE (nome com acento) ou, sem ele, pelo CNPJ
export async function municipioDaEmpresa({ uf, ibge, cnpj }) {
  let cod = dig(ibge), u = String(uf || '').toUpperCase();
  if ((!cod || !u) && dig(cnpj).length === 14) { try { const c = await buscarCnpj(cnpj); cod = cod || dig(c.ibge); u = u || c.uf; if (!cod && c.cidade) return `${nomeProprio(c.cidade)}/${c.uf}`; } catch { /* sem internet */ } }
  if (!cod || !u) return '';
  const r = await fetch(`https://brasilapi.com.br/api/ibge/municipios/v1/${u}`); if (!r.ok) return '';
  const m = (await r.json()).find((x) => dig(x.codigo_ibge) === cod);
  return m ? `${nomeProprio(m.nome)}/${u}` : '';
}
// código IBGE do município da empresa: pela cidade e UF do cadastro; sem elas, pelo CNPJ
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
export async function ibgeDaEmpresa(e) {
  const pf = e?.perfil_fiscal || {}; let cid = pf.cidade || ''; let uf = String(e?.uf || '').toUpperCase();
  if (cid && uf) {
    try { const r = await fetch(`https://brasilapi.com.br/api/ibge/municipios/v1/${uf}`); if (r.ok) { const m = (await r.json()).find((x) => semAcento(x.nome) === semAcento(cid)); if (m) return { ibge: dig(m.codigo_ibge), cidade: nomeProprio(m.nome), uf }; } } catch { /* sem internet */ }
  }
  if (dig(e?.cnpj).length === 14) { try { const c = await buscarCnpj(e.cnpj); if (dig(c.ibge).length === 7) return { ibge: dig(c.ibge), cidade: nomeProprio(c.cidade), uf: c.uf }; } catch { /* sem internet */ } }
  return null;
}
export async function buscarCep(cep) {
  const c = dig(cep); if (c.length !== 8) throw new Error('CEP incompleto.');
  const r = await fetch(`https://brasilapi.com.br/api/cep/v1/${c}`); if (!r.ok) throw new Error('CEP não encontrado. Preencha o endereço.');
  const j = await r.json();
  return { logradouro: j.street || '', bairro: j.neighborhood || '', cidade: j.city || '', uf: j.state || '' };
}
