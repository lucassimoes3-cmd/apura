// apura. — NFS-e padrão nacional: leitura (XML e DANFSe em PDF), alertas e resumo para guias
const n = (s) => { if (s === undefined || s === null || s === '' || s === '-') return 0; const t = String(s).replace(/R\$\s*/, '').trim(); return t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) || 0 : Number(t) || 0; };
const dig = (s) => String(s || '').replace(/\D/g, '');
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const UF = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };

// ---------------------------------------------------------------- XML (Sefin Nacional, leiaute 1.x)
export function lerXmlNfse(texto, arquivo = '') {
  const doc = new DOMParser().parseFromString(texto, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML inválido');
  const all = (el, t) => Array.from(el.getElementsByTagNameNS('*', t));
  const one = (el, t) => (el ? all(el, t)[0] : null);
  const g = (el, t) => one(el, t)?.textContent.trim() || '';
  const inf = one(doc, 'infNFSe');
  if (!inf) { if (one(doc, 'infNFe')) throw new Error('É uma NF-e (mercadoria) — use o módulo Fronteira'); throw new Error('Não é uma NFS-e do padrão nacional'); }
  const dps = one(inf, 'infDPS'); const emit = one(inf, 'emit'); const prest = one(dps, 'prest'); const toma = one(dps, 'toma');
  const valNFSe = Array.from(inf.children).find((c) => c.localName === 'valores');
  const valDps = one(dps, 'valores'); const trib = one(valDps, 'trib'); const tribMun = one(trib, 'tribMun'); const tribFed = one(trib, 'tribFed'); const pc = one(tribFed, 'piscofins');
  const ibs = Array.from(inf.children).find((c) => c.localName === 'IBSCBS');
  const cTrib = g(one(dps, 'cServ'), 'cTribNac');
  // NT SE/CGNFS-e 007/2026: o retido de PIS/COFINS/CSLL vem somado em vRetCSLL ("Contribuições Sociais – Retidas");
  // vPis/vCofins são o débito da apuração própria do prestador — só informativos, nunca retenção
  const retPC = g(pc, 'tpRetPisCofins');
  const pisProp = n(g(pc, 'vPis')), cofProp = n(g(pc, 'vCofins')), contribRet = n(g(tribFed, 'vRetCSLL'));
  const tpRet = g(tribMun, 'tpRetISSQN');
  const vServ = n(g(one(valDps, 'vServPrest'), 'vServ'));
  const sn = g(one(prest, 'regTrib'), 'opSimpNac');
  return {
    origem: 'xml', arquivo, chave: dig(inf.getAttribute('Id')), numero: g(inf, 'nNFSe'), competencia: g(dps, 'dCompet'), emissao: g(dps, 'dhEmi').slice(0, 10),
    situacao: g(inf, 'cStat'),
    prest: { cnpj: dig(g(prest, 'CNPJ') || g(emit, 'CNPJ') || g(prest, 'CPF')), nome: g(emit, 'xNome') || g(prest, 'xNome'), ibge: g(one(emit, 'enderNac'), 'cMun'), uf: g(one(emit, 'enderNac'), 'UF'), mun: g(inf, 'xLocEmi'),
      sn: sn === '2' ? 'MEI' : sn === '3' ? 'ME/EPP' : 'Não optante' },
    toma: { cnpj: dig(g(toma, 'CNPJ') || g(toma, 'CPF')), nome: g(toma, 'xNome'), ibge: g(toma, 'cMun'), mun: '' },
    cTribNac: cTrib ? `${cTrib.slice(0, 2)}.${cTrib.slice(2, 4)}.${cTrib.slice(4, 6)}` : '', subitem: cTrib ? `${Number(cTrib.slice(0, 2))}.${cTrib.slice(2, 4)}` : '',
    servico: g(inf, 'xTribNac'), descricao: g(dps, 'xDescServ'),
    locPrest: { ibge: g(dps, 'cLocPrestacao'), nome: g(inf, 'xLocPrestacao') }, locIncid: { ibge: g(inf, 'cLocIncid'), nome: g(inf, 'xLocIncid') },
    tribISS: { 1: 'Operação tributável', 2: 'Imunidade', 3: 'Exportação', 4: 'Não incidência' }[g(tribMun, 'tribISSQN')] || '',
    vServ, vDesc: n(g(one(valDps, 'vDescCondIncond'), 'vDescIncond')), vBC: n(g(valNFSe, 'vBC')) || vServ, aliq: n(g(tribMun, 'pAliq')) || n(g(valNFSe, 'pAliqAplic')),
    vISS: n(g(valNFSe, 'vISSQN')), issRetido: tpRet === '2' || tpRet === '3',
    irrf: n(g(tribFed, 'vRetIRRF')), inss: n(g(tribFed, 'vRetCP')), pis: 0, cofins: 0, csll: 0, csrf: contribRet, tpRetPisCofins: retPC, pisProprio: pisProp, cofinsProprio: cofProp, vLiq: n(g(valNFSe, 'vLiq')),
    ibscbs: ibs ? { base: n(g(ibs, 'vBC')), ibs: n(g(ibs, 'vIBSTot')), cbs: n(g(ibs, 'vCBS')) } : null,
  };
}

// ---------------------------------------------------------------- DANFSe v2 (PDF)
export function lerDanfse(rows, arquivo = '') {
  // rows: linhas de texto com colunas separadas por " | "
  const idx = (re, de = 0) => rows.findIndex((r, i) => i >= de && re.test(r));
  const prox = (re, de = 0, pula = 0) => { const i = idx(re, de); if (i < 0) return []; let j = i + 1 + pula; return (rows[j] || '').split(' | ').map((x) => x.trim()); };
  const valores = (re) => { const i = idx(re); if (i < 0) return []; for (let j = i + 1; j < i + 4; j++) if (/(R\$|^-|\d,\d{2}|\|)/.test(rows[j] || '') && !/^[A-ZÇÃÕÁÉÍÓÚ ()\/-]{8,}$/.test(rows[j])) return rows[j].split(' | ').map((x) => x.trim()); return []; };
  const chave = (rows[idx(/^CHAVE DE ACESSO DA NFS-e/) + 1] || '').replace(/\D/g, '');
  if (!chave) throw new Error('Não reconheci a DANFSe (chave de acesso não encontrada)');
  const [numero, compet, emissao] = prox(/^NÚMERO DA NFS-e \| COMPET/);
  const iP = idx(/^PRESTADOR \/ FORNECEDOR/); const iT = idx(/^TOMADOR \/ ADQUIRENTE/);
  const cnpjP = (rows[iP + 1] || '').split(' | ')[0]; const cnpjT = (rows[iT + 1] || '').split(' | ')[0];
  const [nomeP, munP, ibgeP] = prox(/^Nome \/ Nome Empresarial/, iP); const [nomeT, munT, ibgeT] = prox(/^Nome \/ Nome Empresarial/, iT);
  const snTxt = rows[idx(/^Simples Nacional na Data/) + 1] || '';
  const iS0 = idx(/^Código de Tributação Nacional/); const iS = idx(/^\d{2}\.\d{2}\.\d{2}/, iS0);
  const [cod, , locP] = (rows[iS] || '').split(' | ').map((x) => x.trim());
  const iD = idx(/^Descrição do Serviço/, iS);
  const servico = rows.slice(iS + 1, iD > iS ? Math.min(iD, iS + 4) : iS + 3).join(' ');
  const desc = rows[idx(/^Descrição do Serviço/) + 1] || '';
  const iTrib = idx(/^(Operação Tributável|Imunidade|Exportação|Não Incidência)/);
  const [tribTxt, incid] = (rows[iTrib] || '').split(' | ');
  const [bc, aliq, ret, iss] = valores(/^BC ISSQN \| Alíquota/);
  const [irrf, inss, csrf] = valores(/^IRRF \| Contribuição Previdenciária/);
  const [vServ, vDesc] = valores(/^VALOR DA OPERAÇÃO \/ SERVIÇO/);
  const [, vLiq] = valores(/^Total das Retenções/);
  const [nomeMunP, ufP] = String(munP || '').split(' / ');
  const ibgeNum = (s) => String(s || '').split(' / ')[0].replace(/\D/g, '');
  const iib = valores(/^Valor Total Apurado – IBS/);
  const dt = (s) => (s && /\d{2}\/\d{2}\/\d{4}/.test(s) ? s.slice(6, 10) + '-' + s.slice(3, 5) + '-' + s.slice(0, 2) : '');
  const sub = cod ? cod.split(' / ')[0].trim() : '';
  const csrfV = n(csrf);
  return {
    origem: 'pdf', arquivo, chave, numero: String(numero || '').trim(), competencia: dt(compet), emissao: dt(emissao), situacao: '100',
    prest: { cnpj: dig(cnpjP), nome: nomeP || '', ibge: ibgeNum(ibgeP), uf: (ufP || '').trim(), mun: (nomeMunP || '').trim(), sn: /Não Optante/i.test(snTxt) ? 'Não optante' : /MEI/i.test(snTxt) ? 'MEI' : snTxt ? 'ME/EPP' : '' },
    toma: { cnpj: dig(cnpjT), nome: nomeT || '', ibge: ibgeNum(ibgeT), mun: String(munT || '').split(' / ')[0].trim() },
    cTribNac: sub, subitem: sub ? `${Number(sub.split('.')[0])}.${sub.split('.')[1]}` : '', servico, descricao: desc,
    locPrest: { ibge: '', nome: String(locP || '').split(' / ')[0].trim() }, locIncid: { ibge: '', nome: String(incid || '').split(' / ')[0].trim() },
    tribISS: (tribTxt || '').trim(), vServ: n(vServ), vDesc: n(vDesc), vBC: n(bc) || n(vServ), aliq: n(String(aliq || '').replace('%', '')), vISS: n(iss), issRetido: /^Retido/i.test(ret || ''),
    irrf: n(irrf), inss: n(inss), pis: 0, cofins: 0, csll: 0, csrf: csrfV, vLiq: n(vLiq),
    ibscbs: iib.length && n(iib[0]) ? { base: 0, ibs: n(iib[0]), cbs: n(iib[3]) } : null,
  };
}

const titulo = (t) => String(t || '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos)\b/g, (w) => w.toLowerCase());
// notas guardadas antes da 1.14: o retido era a soma de vPis + vCofins + vRetCSLL; agora só vale vRetCSLL
export function normalizarRetencoes(x) {
  if (x && x.origem === 'xml' && x.csrf === undefined) { x.pisProprio = x.pis || 0; x.cofinsProprio = x.cofins || 0; x.csrf = x.csll || 0; x.pis = 0; x.cofins = 0; x.csll = 0; }
  return x;
}
export const csrfDe = (x) => r2((x.csrf ?? 0) || (x.pis + x.cofins + x.csll));
export const totalRet = (x) => r2((x.issRetido ? x.vISS : 0) + x.irrf + x.inss + csrfDe(x));

// ---------------------------------------------------------------- regras / alertas
// LC 116/2003, art. 3º: subitens em que o ISS é devido no local da prestação (ou do tomador)
const LOCAL_PRESTACAO = new Set(['3.04', '3.05', '7.02', '7.04', '7.05', '7.09', '7.10', '7.11', '7.12', '7.14', '7.15', '7.16', '7.17', '7.18', '7.19', '11.01', '11.02', '11.04',
  '12.01', '12.02', '12.03', '12.04', '12.05', '12.06', '12.07', '12.08', '12.09', '12.10', '12.11', '12.12', '12.14', '12.15', '12.16', '12.17', '14.14', '16.01', '16.02', '17.05', '17.10', '20.01', '20.02', '20.03', '22.01']);
const OBRA = new Set(['7.02', '7.04', '7.05', '7.06', '7.07', '7.08', '7.19']);
const CESSAO_MO = new Set(['17.05', '7.10', '7.11', '11.02', '11.04']);
const RET_CSRF = new Set(['7.10', '7.11', '11.02', '14.01', '14.02', '14.03', '14.06', '17.05', '17.01', '17.02', '17.06', '17.14', '17.16', '17.19', '17.20', '1.01', '1.02', '1.03', '1.04', '1.05', '1.06', '1.07', '1.08']);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

export function alertas(x, ctx) {
  const A = [];
  const tomada = ctx.tipo === 'tomada';
  const pre = norm(x.prest.mun), inc = norm(x.locIncid.nome), loc = norm(x.locPrest.nome);
  const devido = LOCAL_PRESTACAO.has(x.subitem) ? 'prestacao' : 'prestador';
  const esperado = devido === 'prestacao' ? (x.locPrest.ibge || loc) : (x.prest.ibge || pre);
  const atual = x.locIncid.ibge || inc;
  if (x.tribISS === 'Operação tributável' && atual && esperado && atual !== esperado && (x.locIncid.ibge ? x.locIncid.ibge !== esperado : inc !== esperado))
    A.push({ nivel: 'atencao', titulo: 'Município de incidência do ISS', texto: `A nota indica ${x.locIncid.nome}. Pelo subitem ${x.subitem}, o ISS é devido ${devido === 'prestacao' ? `no local da prestação (${x.locPrest.nome})` : `no estabelecimento do prestador (${x.prest.mun || 'município do prestador'})`}.`, base: 'LC 116/2003, art. 3º' });
  const noTomador = x.locIncid.ibge && x.toma.ibge ? x.locIncid.ibge === x.toma.ibge : (inc && inc === norm(x.toma.mun));
  const prestFora = x.prest.ibge && x.toma.ibge ? x.prest.ibge !== x.toma.ibge : pre !== norm(x.toma.mun);
  if (tomada && !x.issRetido && x.tribISS === 'Operação tributável' && noTomador && prestFora && x.vServ > 0)
    A.push({ nivel: 'atencao', titulo: 'ISS devido no seu município, sem retenção', texto: `O ISS é devido em ${x.locIncid.nome} e o prestador é de outro município. Confira se a lei municipal obriga o tomador a reter${x.prest.sn !== 'Não optante' ? ' (prestador do Simples: retenção pela alíquota informada)' : ''}.`, base: 'LC 116/2003, art. 6º' });
  if (ctx.comp && x.competencia && x.competencia.slice(0, 7) !== ctx.comp)
    A.push({ nivel: 'atencao', titulo: 'Competência diferente', texto: `A competência da nota é ${x.competencia.slice(5, 7)}/${x.competencia.slice(0, 4)}. Os tributos (e as retenções) seguem a competência informada.`, base: 'Data de competência da NFS-e' });
  const csrf = csrfDe(x);
  if (csrf > 0 && csrf <= 10) A.push({ nivel: 'atencao', titulo: 'Retenção de PIS/COFINS/CSLL até R$ 10,00', texto: `Foram retidos ${fmt(csrf)}. Retenção igual ou inferior a R$ 10,00 é dispensada.`, base: 'Lei 10.833/2003, art. 31, §3º' });
  if (x.irrf > 0 && x.irrf <= 10) A.push({ nivel: 'atencao', titulo: 'IRRF até R$ 10,00', texto: `IRRF de ${fmt(x.irrf)}: valor igual ou inferior a R$ 10,00 é dispensado de recolhimento.`, base: 'Lei 9.430/1996, art. 67' });
  if (tomada && (OBRA.has(x.subitem) || CESSAO_MO.has(x.subitem)) && !x.inss && x.prest.sn !== 'MEI')
    A.push({ nivel: 'atencao', titulo: 'INSS de 11%', texto: `Serviço ${OBRA.has(x.subitem) ? 'de obra/construção' : 'com cessão de mão de obra'} sem retenção de INSS informada. Verifique a retenção de 11% (${fmt(r2(x.vServ * 0.11))}).`, base: 'Lei 8.212/1991, art. 31' });
  if (tomada && RET_CSRF.has(x.subitem) && !csrf && x.prest.sn === 'Não optante' && x.vServ * 0.0465 > 10)
    A.push({ nivel: 'atencao', titulo: 'PIS/COFINS/CSLL não retidos', texto: `Serviço sujeito à retenção de 4,65% (${fmt(r2(x.vServ * 0.0465))}) quando o prestador não é do Simples. Confira.`, base: 'Lei 10.833/2003, art. 30' });
  if (x.ibscbs && x.ibscbs.base && x.vISS && x.ibscbs.base > r2(x.vServ - x.vDesc - x.vISS) + 0.05)
    A.push({ nivel: 'info', titulo: 'Base do IBS/CBS', texto: `A base do IBS/CBS (${fmt(x.ibscbs.base)}) inclui o ISS. Pela regra, o ISS não integra a base.`, base: 'LC 214/2025 (base de cálculo do IBS/CBS) — confira' });
  if (x.ibscbs && (x.ibscbs.ibs || x.ibscbs.cbs)) A.push({ nivel: 'info', titulo: 'IBS/CBS destacados', texto: `IBS ${fmt(x.ibscbs.ibs)} e CBS ${fmt(x.ibscbs.cbs)}. Em 2026 os valores são informativos (fase de teste).`, base: 'LC 214/2025 (regras de 2026)' });
  if (x.issRetido && tomada) A.push({ nivel: 'info', titulo: 'ISS retido', texto: `Você reteve ${fmt(x.vISS)} de ISS. Recolha a guia de ${x.locIncid.nome}.`, base: 'LC 116/2003, art. 6º' });
  return A;
}
const fmt = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------------------------------------------------------- resumo para guias
export function resumoGuias(notas, tipo) {
  const iss = new Map();
  let csrf = 0, irrf = 0, inss = 0;
  for (const x of notas) {
    const mun = titulo(x.locIncid.nome);
    if (tipo === 'tomada') { if (x.issRetido && x.vISS) iss.set(mun, r2((iss.get(mun) || 0) + x.vISS)); }
    else if (!x.issRetido && x.vISS) iss.set(mun, r2((iss.get(mun) || 0) + x.vISS));
    const c = csrfDe(x); if (c > 10) csrf += c; if (x.irrf > 10) irrf += x.irrf; inss += x.inss;
  }
  return { iss: [...iss.entries()].map(([mun, v]) => ({ mun, v })), csrf: r2(csrf), irrf: r2(irrf), inss: r2(inss) };
}
export { UF };
