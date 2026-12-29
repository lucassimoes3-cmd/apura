// apura. — Auditoria: regras de conferência das notas (XML/PDF) e do SPED Fiscal, conforme o segmento e o regime da empresa.
// Só lê e aponta. A correção do SPED é feita em cima de uma cópia, apenas do que o usuário marcar.
import { itensDaNota, infoNota, editar, recontarBlocos, subUso } from './sped.js';
import { regrasPB, regrasPB2, penalidadesPB, aplicarPB, classificar } from './auditoriaPB.js';

const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const dig = (s) => String(s || '').replace(/\D/g, '');
const SSE = ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS'];               // Sul e Sudeste, sem o ES
const IMPORTADA = ['1', '2', '3', '8'];                          // origens com alíquota de 4% (Res. Senado 13/2012)
export const GRAV = { erro: 'Erro', atencao: 'Atenção', sugestao: 'Sugestão' };

// PIS/COFINS monofásico: quem revende não paga de novo (alíquota zero na revenda)
const MONO = [
  { rx: /^(2201|2202|2203|21069010)/, nome: 'bebidas frias', base: 'Lei 13.097/2015, arts. 14 a 25' },
  { rx: /^(271012|271019|271111|271119|2207)/, nome: 'combustíveis', base: 'Lei 9.718/1998, art. 4º, e Lei 9.990/2000' },
  { rx: /^(3003|3004)/, nome: 'medicamentos', base: 'Lei 10.147/2000, art. 1º' },
  { rx: /^(3303|3304|3305|3307|34011190)/, nome: 'perfumaria e higiene', base: 'Lei 10.147/2000, art. 1º' },
  { rx: /^(4011|4013)/, nome: 'pneus e câmaras', base: 'Lei 10.485/2002, art. 5º' },
  { rx: /^8708/, nome: 'autopeças', base: 'Lei 10.485/2002, art. 3º e Anexos I e II' },
];
const monofasico = (ncm) => MONO.find((m) => m.rx.test(String(ncm || '')));
const ALIQ_PISCOF = { cumulativo: [0.65, 3], nao_cumulativo: [1.65, 7.6] };

export function perfilDe(emp) {
  const pf = emp.perfil_fiscal || {}; const t = emp.tipos || [];
  return {
    ind: t.includes('industria'), com: t.includes('comercio'), serv: t.includes('servicos'), soServ: t.length === 1 && t[0] === 'servicos',
    simples: /simples/i.test(emp.regime || ''),
    pis: pf.pis_cofins || (/simples/i.test(emp.regime || '') ? 'simples' : /real/i.test(emp.regime || '') ? 'nao_cumulativo' : 'cumulativo'),
    ipi: pf.ipi ? pf.ipi === 'sim' : t.includes('industria'),
    destacaTransf: pf.destaca_transf || '',
    uf: emp.uf || 'PB', cnpj: dig(emp.cnpj),
    seg: pf.segmento || '', resp: pf.respostas || {},
    beneficio24: /restaurante/.test(pf.segmento || '') && (pf.respostas || {}).beneficio_24 === 'sim',
  };
}
// alíquota interestadual esperada (Res. Senado 22/1989 e 13/2012)
export function aliqInter(ufOrig, ufDest, orig) {
  if (!ufOrig || !ufDest || ufOrig === ufDest) return null;
  if (IMPORTADA.includes(String(orig))) return 4;
  return SSE.includes(ufOrig) && !SSE.includes(ufDest) ? 7 : 12;
}

// ============================================================ NOTAS (XML/PDF)
/**
 * notas: lidas por lerArquivos/lerXmlNFe. dir: 'entrada' | 'saida' (a aba em que foram importadas).
 * Devolve { achados, notas: [{nota, dir, erros, atencoes}], saude, impacto }
 */
export function auditarNotas(notas, emp, { dir, comp } = {}) {
  const P = perfilDe(emp);
  const achados = []; const vistos = new Set(); const porNota = [];
  for (const n of notas) {
    const ehEmit = dig(n.emit.cnpj) === P.cnpj, ehDest = dig(n.dest?.cnpj) === P.cnpj;
    const saida = ehEmit && n.tpNF !== '0';
    const ref = { numero: n.numero, serie: n.serie, chave: n.chave, data: n.emissao, part: saida ? (n.dest?.nome || 'consumidor') : n.emit.nome, cnpj: saida ? n.dest?.cnpj : n.emit.cnpj, dir: saida ? 'saida' : 'entrada', origem: n.origem };
    const antes = achados.length;
    const add = (sev, grupo, titulo, o = {}) => achados.push({ sev, grupo, titulo, nota: ref, item: o.item ? { n: o.item.n, desc: o.item.xProd, ncm: o.item.ncm, cfop: o.item.cfop } : null, atual: o.atual || '', certo: o.certo || '', base: o.base || '', impacto: r2(o.impacto || 0), corrige: 'origem' });

    // ---- cadastro e situação
    if (!ehEmit && !ehDest) { add('erro', 'Cadastro', 'Nota não é desta empresa', { atual: `Emitente ${n.emit.cnpj} · destinatário ${n.dest?.cnpj || '—'}`, certo: `CNPJ da empresa ${emp.cnpj}` }); porNota.push({ n, erros: 1, atencoes: 0 }); continue; }
    if (dir && ref.dir !== dir) add('atencao', 'Cadastro', saida ? 'Nota de saída importada na aba Entradas' : 'Nota de entrada importada na aba Saídas', { certo: 'Foi analisada como ' + (saida ? 'saída' : 'entrada') });
    const k = n.chave || `${n.emit.cnpj}-${n.numero}`; if (vistos.has(k)) add('atencao', 'Cadastro', 'Nota repetida', { atual: 'Mesma chave importada mais de uma vez' }); vistos.add(k);
    if (n.origem === 'xml') {
      if (['101', '135', '151', '155'].includes(n.cStat)) add('erro', 'Situação', 'Nota cancelada', { atual: `Protocolo ${n.cStat}`, certo: 'Não escriturar como nota normal (situação 02 no SPED)', base: 'Ajuste SINIEF 07/2005' });
      else if (['110', '301', '302', '303'].includes(n.cStat)) add('erro', 'Situação', 'Nota denegada', { atual: `Protocolo ${n.cStat}`, certo: 'Uso denegado: não tem validade', base: 'Ajuste SINIEF 07/2005' });
      else if (!n.cStat) add('atencao', 'Situação', 'XML sem protocolo de autorização', { certo: 'Use o XML autorizado (nfeProc), com o protocolo' });
    }
    if (comp && n.emissao && n.emissao.slice(0, 7) !== comp) add('sugestao', 'Cadastro', 'Emissão fora da competência', { atual: n.emissao.split('-').reverse().join('/'), certo: `Competência ${comp.slice(5)}/${comp.slice(0, 4)}` });

    // ---- CFOP × tipo e destino da operação
    // o CFOP é sempre do ponto de vista de quem emitiu (tpNF da própria nota)
    const interna = n.emit.uf && n.dest?.uf ? n.emit.uf === n.dest.uf : null;
    const emiteSaida = n.tpNF !== '0';
    const dirDig = emiteSaida ? ['5', '6', '7'] : ['1', '2', '3'];
    for (const it of n.itens) {
      const c1 = String(it.cfop || '')[0];
      if (it.cfop && !dirDig.includes(c1) && n.origem === 'xml') add('erro', 'CFOP', `CFOP de ${emiteSaida ? 'entrada' : 'saída'} em nota de ${emiteSaida ? 'saída' : 'entrada'}`, { item: it, atual: it.cfop, certo: `CFOP começando com ${dirDig.join(', ')}`, base: 'Convênio s/nº de 1970 (Tabela de CFOP)' });
      else if (it.cfop && interna !== null && n.origem === 'xml' && n.idDest !== '3') {
        const esp = emiteSaida ? (interna ? '5' : '6') : (interna ? '1' : '2');
        if (c1 !== esp && c1 !== '3' && c1 !== '7') add('erro', 'CFOP', interna ? 'CFOP interestadual em operação interna' : 'CFOP interno em operação interestadual', { item: it, atual: it.cfop, certo: `CFOP ${esp}${it.cfop.slice(1)} (${n.emit.uf} → ${n.dest.uf})`, base: 'Convênio s/nº de 1970 (Tabela de CFOP)' });
      }
      if (saida) {
        const c3 = it.cfop.slice(1);
        if (c3 === '101' && !P.ind) add('atencao', 'CFOP', 'Venda de produção em empresa sem indústria', { item: it, atual: it.cfop, certo: `${it.cfop[0]}102 (revenda), se a empresa não fabrica o produto` });
        if (c3 === '102' && P.ind && !P.com) add('atencao', 'CFOP', 'CFOP de revenda em indústria', { item: it, atual: it.cfop, certo: `${it.cfop[0]}101, se o produto é fabricado pela empresa` });
      }
    }
    // ---- ICMS por item
    const simplesEmit = ['1', '4'].includes(n.emit.crt);
    for (const it of n.itens) {
      const cst = String(it.cst || ''); const csosn = cst.length === 3; const c2 = csosn ? cst : cst.slice(-2);
      if (n.origem === 'xml' && n.emit.crt) {
        if (simplesEmit && !csosn && cst) add('erro', 'ICMS', 'Emitente do Simples usando CST', { item: it, atual: `CST ${cst}`, certo: 'CSOSN (101, 102, 500…)', base: 'Ajuste SINIEF 07/2005, Anexo I (CRT 1)' });
        if (!simplesEmit && csosn) add('erro', 'ICMS', 'Emitente do regime normal usando CSOSN', { item: it, atual: `CSOSN ${cst}`, certo: 'CST da Tabela B (00, 20, 60…)', base: 'Ajuste SINIEF 07/2005, Anexo I (CRT 3)' });
      }
      if (!csosn) {
        if (['00', '20'].includes(c2) && saida && (it.vICMS <= 0 || it.pICMS <= 0) && it.vProd > 0) add('erro', 'ICMS', 'Item tributado sem ICMS', { item: it, atual: `CST ${c2} com ICMS zerado`, certo: 'Destacar o ICMS, ou usar o CST da isenção/não incidência', base: 'RICMS, regra geral de tributação' });
        if (c2 === '00' && it.pRedBC > 0) add('erro', 'ICMS', 'Redução de base com CST 00', { item: it, atual: `CST 00 · redução ${it.pRedBC}%`, certo: 'CST 20 (com redução de base)', base: 'Tabela B do CST' });
        if (['40', '41', '50'].includes(c2) && it.vICMS > 0) add('erro', 'ICMS', `ICMS destacado com CST ${c2}`, { item: it, atual: `ICMS ${it.vICMS.toFixed(2)}`, certo: 'Sem destaque de ICMS', base: 'Tabela B do CST', impacto: saida ? it.vICMS : 0 });
        if (c2 === '60' && it.vICMS > 0) add(saida ? 'erro' : 'atencao', 'ICMS-ST', saida ? 'ICMS próprio destacado em item com ST já recolhida' : 'Crédito de ICMS em item com ST (CST 60)', { item: it, atual: `CST 60 · ICMS ${it.vICMS.toFixed(2)}`, certo: saida ? 'CST 60 sem destaque de ICMS' : 'Item com ST não dá crédito do ICMS próprio', base: 'RICMS, substituição tributária', impacto: it.vICMS });
        if (it.vBC > 0 && it.pICMS > 0 && Math.abs(r2(it.vBC * it.pICMS / 100) - it.vICMS) > 0.02) add('erro', 'Valores', 'ICMS do item não confere com base × alíquota', { item: it, atual: `${it.vBC.toFixed(2)} × ${it.pICMS}% = ${it.vICMS.toFixed(2)}`, certo: r2(it.vBC * it.pICMS / 100).toFixed(2), impacto: Math.abs(r2(it.vBC * it.pICMS / 100) - it.vICMS) });
      }
      // ST: CFOP × CST
      const c3 = String(it.cfop).slice(1);
      if (saida && ['405', '404'].includes(c3) && !csosn && ['00', '20'].includes(c2)) add('erro', 'ICMS-ST', 'CFOP de mercadoria com ST e CST tributado', { item: it, atual: `CFOP ${it.cfop} · CST ${c2}`, certo: 'CST 60 (ICMS cobrado anteriormente por ST)', base: 'Tabela B do CST e Tabela de CFOP' });
      if (saida && c3 === '102' && (c2 === '60' || cst === '500')) add('atencao', 'ICMS-ST', 'Mercadoria com ST vendida com CFOP de revenda comum', { item: it, atual: `CFOP ${it.cfop} · ${csosn ? 'CSOSN' : 'CST'} ${cst}`, certo: `CFOP ${it.cfop[0]}405`, base: 'Tabela de CFOP' });
      const temST = (!csosn && ['10', '30', '60', '70'].includes(c2)) || ['201', '202', '203', '500'].includes(cst);
      if (temST && !it.cest && n.origem === 'xml') add('atencao', 'ICMS-ST', 'Item com ST sem CEST', { item: it, certo: 'Informar o CEST do produto', base: 'Convênio ICMS 142/2018' });
      // alíquota interestadual
      const ai = aliqInter(n.emit.uf, n.dest?.uf, it.orig);
      if (ai && it.pICMS > 0 && !csosn && (!saida || n.dest?.indIEDest === '1' || !n.dest?.indIEDest)) {
        if (it.pICMS > ai + 0.001) add('erro', 'ICMS', saida ? 'Alíquota interestadual acima da permitida' : 'Crédito acima da alíquota interestadual', { item: it, atual: `${it.pICMS}%`, certo: `${ai}% (${n.emit.uf} → ${n.dest.uf}${IMPORTADA.includes(String(it.orig)) ? ', importado' : ''})`, base: IMPORTADA.includes(String(it.orig)) ? 'Resolução do Senado 13/2012' : 'Resolução do Senado 22/1989', impacto: r2(it.vBC * (it.pICMS - ai) / 100) });
        else if (it.pICMS < ai - 0.001 && !(it.pRedBC > 0)) add('atencao', 'ICMS', 'Alíquota interestadual abaixo da esperada', { item: it, atual: `${it.pICMS}%`, certo: `${ai}%`, base: 'Resolução do Senado 22/1989 e 13/2012' });
      }
      // NCM
      if (n.origem === 'xml' && !/^\d{8}$/.test(String(it.ncm || ''))) add('erro', 'NCM', 'NCM inválido', { item: it, atual: it.ncm || '(vazio)', certo: 'NCM com 8 dígitos da TIPI' });
      // PIS/COFINS
      if (saida && n.origem === 'xml' && it.cstPis) {
        const mono = monofasico(it.ncm);
        if (mono && !P.ind && ['01', '02'].includes(it.cstPis) && it.vPIS + it.vCOFINS > 0) add('erro', 'PIS/COFINS', `PIS/COFINS cobrado na revenda de produto monofásico (${mono.nome})`, { item: it, atual: `CST ${it.cstPis} · PIS ${it.vPIS.toFixed(2)} + COFINS ${it.vCOFINS.toFixed(2)}`, certo: 'CST 04 (revenda de monofásico, alíquota zero)', base: mono.base, impacto: it.vPIS + it.vCOFINS });
        else if (it.cstPis === '01' && ALIQ_PISCOF[P.pis]) {
          const [ap, ac] = ALIQ_PISCOF[P.pis];
          if (Math.abs(it.pPIS - ap) > 0.001 || Math.abs(it.pCOFINS - ac) > 0.001) add('erro', 'PIS/COFINS', 'Alíquota de PIS/COFINS diferente do regime da empresa', { item: it, atual: `${it.pPIS}% / ${it.pCOFINS}%`, certo: `${ap}% / ${ac}% (${P.pis === 'cumulativo' ? 'cumulativo' : 'não cumulativo'})`, base: P.pis === 'cumulativo' ? 'Lei 9.718/1998' : 'Leis 10.637/2002 e 10.833/2003' });
        }
        if (P.simples && ['01', '02'].includes(it.cstPis) && it.vPIS > 0) add('erro', 'PIS/COFINS', 'PIS/COFINS destacado por empresa do Simples', { item: it, atual: `CST ${it.cstPis}`, certo: 'CST 49 ou 99 (recolhido no DAS)', base: 'LC 123/2006, art. 13' });
        if (it.cstPis && it.cstCofins && it.cstPis !== it.cstCofins) add('atencao', 'PIS/COFINS', 'CST do PIS diferente do CST da COFINS', { item: it, atual: `PIS ${it.cstPis} · COFINS ${it.cstCofins}`, certo: 'Normalmente o mesmo CST' });
      }
      // IPI
      if (saida && it.vIPI > 0 && !P.ipi) add('atencao', 'IPI', 'IPI destacado por empresa que não é contribuinte do IPI', { item: it, atual: `IPI ${it.vIPI.toFixed(2)}`, certo: 'Comércio não equiparado a indústria não destaca IPI', base: 'RIPI (Decreto 7.212/2010), art. 24' });
    }
    // ---- DIFAL para não contribuinte (EC 87/2015)
    if (saida && n.origem === 'xml' && n.idDest === '2' && n.dest?.indIEDest === '9' && n.indFinal === '1' && n.itens.some((it) => it.vICMS > 0) && !n.itens.some((it) => it.temIcmsUFDest))
      add('erro', 'ICMS', 'Venda interestadual a não contribuinte sem o grupo do DIFAL', { certo: 'Informar o grupo ICMSUFDest (DIFAL do estado de destino)', base: 'EC 87/2015 e LC 190/2022' });
    if (saida && n.dest?.indIEDest === '9' && n.dest?.ie) add('atencao', 'Cadastro', 'Destinatário com IE marcado como não contribuinte', { atual: `IE ${n.dest.ie}`, certo: 'indIEDest 1 (contribuinte)' });
    // ---- totais da nota
    if (n.origem === 'xml' && n.totais) {
      const t = n.totais; const somaProd = r2(n.itens.reduce((s, it) => s + it.vProd, 0)); const somaIcms = r2(n.itens.reduce((s, it) => s + it.vICMS, 0));
      if (Math.abs(somaProd - t.vProd) > 0.02) add('erro', 'Valores', 'Soma dos produtos não confere com o total', { atual: `Itens ${somaProd.toFixed(2)}`, certo: `Total ${t.vProd.toFixed(2)}` });
      if (Math.abs(somaIcms - t.vICMS) > 0.02) add('erro', 'Valores', 'Soma do ICMS dos itens não confere com o total', { atual: `Itens ${somaIcms.toFixed(2)}`, certo: `Total ${t.vICMS.toFixed(2)}` });
      const vnf = r2(t.vProd - t.vDesc + t.vST + (t.vFCPST || 0) + t.vFrete + t.vSeg + t.vOutro + (t.vII || 0) + t.vIPI + (t.vIPIDevol || 0));
      if (Math.abs(vnf - t.vNF) > 0.02 && Math.abs(vnf - (t.vICMSDeson || 0) - t.vNF) > 0.02) add('erro', 'Valores', 'Valor total da nota não fecha', { atual: `vNF ${t.vNF.toFixed(2)}`, certo: `${vnf.toFixed(2)} (produtos − desconto + ST + frete + seguro + outras + IPI)`, base: 'Manual de Orientação do Contribuinte (NF-e), regra W16' });
    }
    const minhas = achados.slice(antes);
    porNota.push({ n, dir: ref.dir, erros: minhas.filter((a) => a.sev === 'erro').length, atencoes: minhas.filter((a) => a.sev === 'atencao').length });
  }
  return resumir(achados, porNota.length, porNota.filter((x) => x.erros).length, porNota.filter((x) => !x.erros && x.atencoes).length, { porNota });
}

// nota de saúde: 100 = nenhuma nota com erro
function resumir(achados, total, comErro, soAtencao, extra = {}) {
  const saude = total ? Math.max(0, Math.round(100 * (1 - (comErro + 0.3 * soAtencao) / total))) : 100;
  const impacto = r2(achados.filter((a) => a.sev === 'erro').reduce((s, a) => s + (a.impacto || 0), 0));
  const ordem = { erro: 0, atencao: 1, sugestao: 2 };
  const br = (t) => String(t || '').replace(/(\d)\.(\d{2})(?!\d)/g, '$1,$2');   // 1234.50 → 1234,50
  for (const a of achados) { a.atual = br(a.atual); a.certo = br(a.certo); }
  achados.sort((a, b) => ordem[a.sev] - ordem[b.sev] || (b.impacto || 0) - (a.impacto || 0));
  return { achados, total, comErro, saude, impacto, contagem: { erro: achados.filter((a) => a.sev === 'erro').length, atencao: achados.filter((a) => a.sev === 'atencao').length, sugestao: achados.filter((a) => a.sev === 'sugestao').length }, ...extra };
}

// ============================================================ SPED FISCAL
const num = (s) => (s === undefined || s === null || s === '' ? 0 : Number(String(s).replace(',', '.')) || 0);
const cents = (s) => Math.round(num(s) * 100);
const CAMPO_AJ = { 0: 4, 1: 5, 2: 8, 3: 9, 4: 12, 5: 15 };   // 4º caractere do código do E111 → campo do E110
function dvCnpj(c) { c = dig(c); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false; const calc = (b) => { let s = 0, p = b.length - 7; for (let i = 0; i < b.length; i++) { s += Number(b[i]) * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; }; const d1 = calc(c.slice(0, 12)); const d2 = calc(c.slice(0, 12) + d1); return c.endsWith(`${d1}${d2}`); }

/**
 * sp: lido por lerSpedEfd. xmls: notas lidas (opcional) para o cruzamento. fronteira: crédito do garantido sugerido (opcional).
 * Cada achado pode trazer `fix` (correção automática) — só é aplicada se o usuário marcar.
 */
export function auditarSped(sp, emp, { xmls = [], garantido = 0, regimes = [] } = {}) {
  const P = perfilDe(emp); const L = sp.L; const achados = [];
  let seq = 0;
  const add = (sev, grupo, titulo, o = {}) => achados.push({ id: 'a' + (++seq), sev, grupo, titulo, nota: o.nota || null, item: o.item || null, reg: o.reg || '', linha: o.linha ?? null, atual: o.atual || '', certo: o.certo || '', base: o.base || '', impacto: r2(o.impacto || 0), corrige: o.fix ? 'sozinho' : 'origem', fix: o.fix || null, cod: o.cod || '', conf: o.conf || '', valorDoc: o.valorDoc || 0 });
  const refNota = (d, info) => ({ numero: info.numero, chave: info.chave, data: info.emissao, part: info.emit.nome, cnpj: info.emit.cnpj, dir: d.r[2] === '0' ? 'entrada' : 'saida' });

  // ---- estrutura e cadastro
  if (dig(sp.cnpj) !== P.cnpj) add('erro', 'Estrutura', 'SPED de outra empresa', { atual: `CNPJ do arquivo ${sp.cnpj}`, certo: `CNPJ da empresa ${emp.cnpj}` });
  const n9999 = L.find((r) => r[1] === '9999');
  const contados = L.filter((r) => r[1]).length;
  if (n9999 && Number(n9999[2]) !== contados) add('erro', 'Estrutura', 'Total de linhas do arquivo (9999) não confere', { reg: '9999', atual: n9999[2], certo: String(contados), fix: { tipo: 'recontar' } });
  const porReg = new Map(); for (const r of L) if (r[1]) porReg.set(r[1], (porReg.get(r[1]) || 0) + 1);
  const erradosx990 = L.filter((r) => r[1] && /^.990$/.test(r[1]) && r[1] !== '9990' && Number(r[2]) !== L.filter((x) => x[1] && x[1][0] === r[1][0]).length);
  const errados9900 = L.filter((r) => r[1] === '9900' && r[2] !== '9900' && Number(r[3]) !== (porReg.get(r[2]) || 0));
  if (erradosx990.length || errados9900.length) add('erro', 'Estrutura', 'Totais de bloco (x990/9900) não conferem', { reg: [...erradosx990, ...errados9900].map((r) => r[1] === '9900' ? '9900 ' + r[2] : r[1]).join(', '), certo: 'Recontar os registros', fix: { tipo: 'recontar' } });
  const cods = new Map();
  for (const r of L.filter((x) => x[1] === '0150')) {
    if (cods.has(r[2])) add('erro', 'Cadastro', 'Participante (0150) com código repetido', { reg: '0150', atual: r[2] });
    cods.set(r[2], r);
    if (r[5] && !dvCnpj(r[5])) add('atencao', 'Cadastro', 'CNPJ de participante inválido', { reg: '0150', atual: `${r[3]} · ${r[5]}`, certo: 'Conferir o CNPJ no cadastro do Domínio' });
  }
  const usados = new Set();
  for (const r of L) if (r[1] && !['0200', '0205', '0206', '0210', '0220', '0221'].includes(r[1])) for (const c of r.slice(2)) if (c) usados.add(c);
  const naoUsados = L.filter((r) => r[1] === '0200' && !usados.has(r[2]));
  if (naoUsados.length) add('sugestao', 'Cadastro', `${naoUsados.length} produto(s) no 0200 sem uso no arquivo`, { reg: '0200', atual: naoUsados.slice(0, 5).map((r) => r[3]).join(' · '), certo: 'Remover os itens não referenciados (o PVA aceita, mas fica mais limpo)', fix: { tipo: 'remover0200', cods: naoUsados.map((r) => r[2]) } });
  for (const r of L.filter((x) => x[1] === '0200')) if (['00', '01', '02', '03', '04', '05', '06', '10'].includes(r[7]) && !/^\d{8}$/.test(r[8] || '')) add('atencao', 'Cadastro', 'Produto sem NCM válido', { reg: '0200', atual: `${r[3]} · NCM ${r[8] || 'vazio'}`, certo: 'NCM com 8 dígitos (obrigatório para mercadoria)', base: 'Guia Prático da EFD, registro 0200' });

  // ---- documentos (C100/C170/C190)
  const dec = {};
  for (const d of sp.docs) {
    const info = infoNota(sp, d); const entrada = d.r[2] === '0'; const nota = refNota(d, info);
    if (['02', '03', '04', '05'].includes(d.r[6]) && (num(d.r[12]) > 0 || d.c170.length)) {
      add('erro', 'Situação', entrada ? 'Nota de entrada cancelada com valores' : 'Nota de saída cancelada com valores', { nota, reg: 'C100', atual: `Situação ${d.r[6]} · ${num(d.r[12]).toFixed(2)}`, certo: 'Nota cancelada sem itens e sem valores', base: 'Guia Prático da EFD, registro C100', fix: entrada ? { tipo: 'removerNota', i: d.i } : null });
      continue;
    }
    const its = itensDaNota(sp, d);
    // C190 × C170 × C100
    if (d.c170.length) {
      const soma = (k) => r2(its.reduce((s, x) => s + x[k], 0));
      const c190 = d.c190.reduce((s, i) => s + num(L[i][7]), 0);
      if (Math.abs(soma('icms') - c190) > 0.02) add('erro', 'Valores', 'ICMS dos itens (C170) não fecha com o resumo (C190)', { nota, reg: 'C170/C190', atual: `C170 ${soma('icms').toFixed(2)}`, certo: `C190 ${c190.toFixed(2)}` });
    }
    const c190icms = r2(d.c190.reduce((s, i) => s + num(L[i][7]), 0));
    if (Math.abs(c190icms - num(d.r[22])) > 0.02) add('erro', 'Valores', 'ICMS do C100 diferente da soma do C190', { nota, reg: 'C100', atual: num(d.r[22]).toFixed(2), certo: c190icms.toFixed(2) });
    for (const x of its) {
      const c3 = x.cfop.slice(1); const c2 = x.cst.slice(-2); const it = { n: x.n, desc: x.desc, ncm: x.ncm, cfop: x.cfop };
      if (entrada) {
        if ((c3 === '556' || c3 === '407') && x.icms > 0) add('erro', 'Entradas', 'Crédito de ICMS em uso e consumo', { nota, item: it, reg: x.tipoLinha, atual: `CFOP ${x.cfop} · crédito ${x.icms.toFixed(2)}`, certo: 'Sem crédito (uso e consumo só gera crédito a partir de 2033)', base: 'LC 87/1996, art. 33, I', impacto: x.icms, fix: { tipo: 'dec', i: x.i, dec: { tipo: subUso(x.desc, x.ncm) } } });
        if ((c3 === '551' || c3 === '406') && x.icms > 0) add('atencao', 'Entradas', 'Crédito integral de ativo imobilizado na entrada', { nota, item: it, reg: x.tipoLinha, atual: `Crédito ${x.icms.toFixed(2)}`, certo: 'Crédito em 1/48 pelo CIAP (bloco G), ou a decisão da empresa', base: 'LC 87/1996, art. 20, §5º' });
        const ai = aliqInter(info.emit.uf, sp.uf, '0');
        if (ai && x.aliq > 12.001 && x.icms > 0) {
          const tipo = c3 === '102' ? 'revenda' : c3 === '101' ? 'insumo' : null;
          add('erro', 'Entradas', 'Crédito acima da alíquota interestadual', { nota, item: it, reg: x.tipoLinha, atual: `${x.aliq}% · ${info.emit.uf} → ${sp.uf}`, certo: `Até 12% (ou 7%/4%)`, base: 'Resolução do Senado 22/1989; LC 87/1996, art. 23', impacto: r2(x.icms - (x.vItem - x.vDesc) * 0.12),
            fix: tipo ? { tipo: 'dec', i: x.i, dec: { tipo, limite: Math.round(12 * (x.vItem - x.vDesc)) } } : null });
        }
        if ((c3 === '151' || c3 === '152') && P.destacaTransf === 'nao' && x.icms > 0) add('erro', 'Entradas', 'Crédito em transferência (a empresa não destaca ICMS)', { nota, item: it, reg: x.tipoLinha, atual: `Crédito ${x.icms.toFixed(2)}`, certo: 'Sem crédito', impacto: x.icms, fix: { tipo: 'dec', i: x.i, dec: { tipo: c3 === '151' ? 'transf_ind_sem' : 'transf_rev_sem' } } });
        if (/^\d(101|102|103)$/.test(x.cst) && x.cst.length === 3 && Number(x.cst) > 100) add('atencao', 'Entradas', 'CSOSN do fornecedor no campo CST', { nota, item: it, reg: x.tipoLinha, atual: `CST ${x.cst}`, certo: 'CST com origem + 90 (o SPED Fiscal do apura. converte)', base: 'Guia Prático da EFD' });
      } else {
        if (['40', '41', '50', '60'].includes(c2) && x.icms > 0) add('erro', 'Saídas', `ICMS destacado com CST ${c2}`, { nota, item: it, reg: x.tipoLinha, atual: `ICMS ${x.icms.toFixed(2)}`, certo: 'Sem destaque', base: 'Tabela B do CST', impacto: x.icms });
        if (['00', '20'].includes(c2) && x.icms <= 0 && x.vItem > 0) {
          if (P.beneficio24) add('atencao', 'Saídas', 'Saída com CST 00 e ICMS zero (benefício de 2,4%)', { nota, item: it, reg: x.tipoLinha, atual: `CST ${c2} · ICMS zero`, certo: 'Escriturar o débito e estornar na apuração (E111 PB030005), ou conferir o CST no emissor', base: 'Decreto 33.657/2012; Portaria 00182/2016, itens 2.3 e 2.4' });
          else add('erro', 'Saídas', 'Saída tributada sem ICMS', { nota, item: it, reg: x.tipoLinha, atual: `CST ${c2} · ICMS zero`, certo: 'Destacar o ICMS ou usar o CST correto', base: 'Tabela B do CST; RICMS/PB', impacto: r2((x.vItem - x.vDesc) * 0.2) });
        }
        if (['405', '404'].includes(c3) && ['00', '20'].includes(c2)) add('erro', 'Saídas', 'CFOP de mercadoria com ST e CST tributado', { nota, item: it, reg: x.tipoLinha, atual: `CFOP ${x.cfop} · CST ${c2}`, certo: 'CST 60' });
        if (x.cfop[0] === '6' && x.aliq > 12.001) add('erro', 'Saídas', 'Alíquota interestadual acima de 12%', { nota, item: it, reg: x.tipoLinha, atual: `${x.aliq}%`, certo: 'Até 12% (7% ou 4% conforme o caso)', base: 'Resolução do Senado 22/1989', impacto: r2((x.vItem - x.vDesc) * (x.aliq - 12) / 100) });
      }
    }
    // cruzamento com os XMLs
    if (xmls.length && info.chave) {
      const xm = xmls.find((n) => n.chave === info.chave);
      if (xm && Math.abs((xm.totais?.vNF || 0) - info.vDoc) > 0.02) add('erro', 'Cruzamento', 'Valor da nota no SPED diferente do XML', { nota, valorDoc: xm.totais?.vNF || 0, reg: 'C100', atual: `SPED ${info.vDoc.toFixed(2)}`, certo: `XML ${(xm.totais?.vNF || 0).toFixed(2)}` });
      if (xm && ['101', '135'].includes(xm.cStat) && d.r[6] === '00') add('erro', 'Cruzamento', 'Nota cancelada escriturada como normal', { nota, reg: 'C100', atual: 'Situação 00 no SPED', certo: 'Situação 02 (cancelada)' });
    }
  }
  if (xmls.length) {
    const noSped = new Set(sp.docs.map((d) => d.r[9]).filter(Boolean));
    for (const n of xmls) if (n.chave && !noSped.has(n.chave) && !['101', '135'].includes(n.cStat) && (dig(n.dest?.cnpj) === P.cnpj || dig(n.emit.cnpj) === P.cnpj) && n.emissao >= sp.ini && n.emissao <= sp.fim)
      add('erro', 'Cruzamento', dig(n.emit.cnpj) === P.cnpj ? 'Nota de saída não escriturada' : 'Nota de entrada não escriturada', { nota: { numero: n.numero, chave: n.chave, data: n.emissao, part: n.emit.nome, cnpj: n.emit.cnpj }, valorDoc: n.totais?.vNF || 0, reg: 'C100', certo: 'Escriturar no Domínio e gerar o SPED de novo' });
  }

  // ---- apuração (E110 / E111 / E116)
  const e = L.find((r) => r[1] === 'E110');
  if (e) {
    const deb = cents(e[2]) + cents(e[3]) + cents(e[4]) + cents(e[5]); const cred = cents(e[6]) + cents(e[7]) + cents(e[8]) + cents(e[9]) + cents(e[10]);
    const sld = deb - cred; const apur = Math.max(0, sld); const transp = Math.max(0, -sld); const rec = Math.max(0, apur - cents(e[12]));
    if (cents(e[11]) !== apur || cents(e[14]) !== transp || cents(e[13]) !== rec) add('erro', 'Apuração', 'Saldo do E110 não fecha', { reg: 'E110', atual: `apurado ${num(e[11]).toFixed(2)} · a recolher ${num(e[13]).toFixed(2)} · credor ${num(e[14]).toFixed(2)}`, certo: `apurado ${(apur / 100).toFixed(2)} · a recolher ${(rec / 100).toFixed(2)} · credor ${(transp / 100).toFixed(2)}`, base: 'Guia Prático da EFD, registro E110', fix: { tipo: 'e110' } });
    const somaAj = {}; for (const r of L.filter((x) => x[1] === 'E111')) {
      if (r[2].slice(0, 2) !== (sp.uf || P.uf)) add('erro', 'Apuração', 'Código de ajuste (E111) de outra UF', { reg: 'E111', atual: r[2], certo: `Código da tabela 5.1.1 de ${sp.uf || P.uf}`, base: 'Ato COTEPE 44/2018, tabela 5.1.1' });
      if (r[2][2] === '0') { const c = CAMPO_AJ[r[2][3]]; if (c) somaAj[c] = (somaAj[c] || 0) + cents(r[4]); }
    }
    const divAj = Object.entries(CAMPO_AJ).map(([, c]) => c).filter((c) => (somaAj[c] || 0) !== cents(e[c]) && (c !== 12 && c !== 15));
    if (divAj.length) add('erro', 'Apuração', 'Ajustes do E111 não batem com os totais do E110', { reg: 'E110/E111', atual: divAj.map((c) => `campo ${String(c).padStart(2, '0')}: ${(cents(e[c]) / 100).toFixed(2)}`).join(' · '), certo: divAj.map((c) => `${((somaAj[c] || 0) / 100).toFixed(2)}`).join(' · '), fix: { tipo: 'e111' } });
    const e116 = L.filter((r) => r[1] === 'E116').reduce((s, r) => s + cents(r[3]), 0);
    if (L.some((r) => r[1] === 'E116') && e116 !== rec + cents(e[15])) add('atencao', 'Apuração', 'Obrigações a recolher (E116) diferentes do E110', { reg: 'E116', atual: (e116 / 100).toFixed(2), certo: ((rec + cents(e[15])) / 100).toFixed(2) });
    if (!L.some((r) => r[1] === 'E116') && rec > 0) add('erro', 'Apuração', 'ICMS a recolher sem obrigação no E116', { reg: 'E116', certo: 'Informar o E116 com o vencimento', base: 'Guia Prático da EFD, registro E116' });
    if (P.beneficio24) {
      const temDeb = L.some((r) => r[1] === 'E111' && r[2] === 'PB030005'), temCred = L.some((r) => r[1] === 'E111' && r[2] === 'PB010007');
      if (!temDeb) add('erro', 'Apuração', 'Estorno de débito do benefício de 2,4% não lançado', { reg: 'E111', atual: 'Sem E111 PB030005', certo: 'Estornar o débito até a carga efetiva de 2,4% das refeições', base: 'Decreto 33.657/2012; Portaria 00182/2016, item 2.4' });
      if (cred > 0 && !temCred) add('erro', 'Apuração', 'Créditos não estornados no benefício de 2,4%', { reg: 'E111', atual: `Créditos de ${(cred / 100).toFixed(2)} no E110`, certo: 'Estornar os créditos (E111 PB010007): no 2,4% todo crédito é vedado', base: 'Decreto 33.657/2012, art. 1º, parágrafo único', impacto: cred / 100 });
    }
    if (garantido > 0.004 && !L.some((r) => r[1] === 'E111' && r[2] === 'PB020012')) add('sugestao', 'Apuração', 'Crédito do garantido (revenda) não lançado', { reg: 'E111', atual: 'Sem E111 PB020012', certo: `Crédito de ${garantido.toFixed(2)} (use “Utilizar crédito” no SPED Fiscal)`, base: 'Portaria SEFAZ-PB 12/2021', impacto: 0 });
  }
  // ---- outros blocos
  const mes = (sp.ini || '').slice(5, 7);
  if (mes === '02' && !L.some((r) => r[1] === 'H010')) add('atencao', 'Inventário', 'Fevereiro sem inventário (H010)', { reg: 'H005', certo: 'Informar o inventário de 31/12 na EFD de fevereiro', base: 'Guia Prático da EFD, bloco H' });
  if (sp.docs.some((d) => d.r[2] === '0' && itensDaNota(sp, d).some((x) => /^.(551|406)$/.test(x.cfop))) && !L.some((r) => r[1] === 'G110')) add('atencao', 'CIAP', 'Entrada de ativo sem bloco G (CIAP)', { reg: 'G110', certo: 'Controlar o crédito do ativo em 1/48 no CIAP', base: 'LC 87/1996, art. 20, §5º' });

  // ---- regras do manual de auditoria (PB): chaves, CFOP, C190, E110 × documentos, ST, DIFAL, energia, CT-e, bloco 1
  regrasPB(sp, emp, P, add, { xmls });
  regrasPB2(sp, emp, P, add, { regimes });
  achados.forEach(classificar);
  const penalidades = penalidadesPB(achados, sp);
  const docsCom = new Set(achados.filter((a) => a.sev === 'erro' && a.nota).map((a) => a.nota.chave || a.nota.numero));
  return resumir(achados, sp.docs.length || 1, docsCom.size + (achados.some((a) => a.sev === 'erro' && !a.nota) ? 1 : 0), 0, { penalidades });
}

/**
 * Aplica só as correções marcadas e devolve o TXT corrigido.
 */
export function corrigirSped(sp, selecionados) {
  const dec = {}; const remover = new Set(); let e111 = false; const rem0200 = new Set();
  for (const a of selecionados) {
    const f = a.fix; if (!f) continue;
    if (f.tipo === 'dec') dec[f.i] = f.dec;
    else if (f.tipo === 'removerNota') remover.add(f.i);
    else if (f.tipo === 'e111') e111 = true;
    else if (f.tipo === 'remover0200') f.cods.forEach((c) => rem0200.add(c));
  }
  let linhas; let R = null;
  if (Object.keys(dec).length || remover.size) { R = editar(sp, dec, { remover }); linhas = R.linhas; }
  else linhas = sp.L.map((r) => r.slice());
  if (rem0200.size) linhas = linhas.filter((r) => !(r[1] === '0200' && rem0200.has(r[2])));
  linhas = aplicarPB(linhas, selecionados);
  const e = linhas.find((r) => r[1] === 'E110');
  // o saldo só é recalculado se uma correção marcada mexe na apuração (nada muda por baixo dos panos)
  const mexeApuracao = e111 || R || selecionados.some((a) => ['totaisE110', 'e110'].includes(a.fix?.tipo));
  if (e && mexeApuracao) {
    const antesRec = cents(e[13]) + cents(e[15]);
    if (e111) { const soma = {}; for (const r of linhas.filter((x) => x[1] === 'E111')) if (r[2][2] === '0') { const c = CAMPO_AJ[r[2][3]]; if (c) soma[c] = (soma[c] || 0) + cents(r[4]); } for (const c of [4, 5, 8, 9]) e[c] = fmtC(soma[c] || 0); }
    const deb = cents(e[2]) + cents(e[3]) + cents(e[4]) + cents(e[5]); const cred = cents(e[6]) + cents(e[7]) + cents(e[8]) + cents(e[9]) + cents(e[10]);
    const sld = deb - cred; e[11] = fmtC(Math.max(0, sld)); e[13] = fmtC(Math.max(0, Math.max(0, sld) - cents(e[12]))); e[14] = fmtC(Math.max(0, -sld));
    // E116 único e que batia com o E110 antes: acompanha o novo valor
    const e116 = linhas.filter((r) => r[1] === 'E116');
    if (e116.length === 1 && cents(e116[0][3]) === antesRec) e116[0][3] = fmtC(cents(e[13]) + cents(e[15]));
  }
  recontarBlocos(linhas);
  const texto = linhas.map((r) => r.join('|')).join(sp.eol) + (sp.fimArquivo ? sp.eol : '');
  return { texto, linhas, mudancas: R?.mudancas || [], e110: e ? { recolher: num(e[13]), credor: num(e[14]) } : null };
}
const fmtC = (c) => { const neg = c < 0; c = Math.abs(Math.round(c)); return (neg ? '-' : '') + Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0'); };
