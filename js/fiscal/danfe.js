// apura. — representação em PDF (via impressão) da NF-e (DANFE), do CT-e (DACTE) e da NFS-e (DANFSe),
// montada a partir do XML no layout dos manuais oficiais (retrato, com código de barras da chave).
import { h } from '../ui.js';

// ---------------------------------------------------------------- código de barras Code 128 (conjunto C, só dígitos)
const C128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
export function barras128(digitos, altura = 40) {
  const d = String(digitos).replace(/\D/g, ''); if (!d || d.length % 2) return h('span');
  const vals = [105]; for (let i = 0; i < d.length; i += 2) vals.push(Number(d.slice(i, i + 2)));
  let soma = 105; for (let i = 1; i < vals.length; i++) soma += vals[i] * i; vals.push(soma % 103, 106);
  const larg = vals.map((v) => C128[v]).join('');
  let x = 10; let rects = '';
  [...larg].forEach((w, i) => { const n = Number(w); if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${n}" height="${altura}"/>`; x += n; });
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', `0 0 ${x + 10} ${altura}`); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('class', 'cb128'); s.innerHTML = rects;
  return s;
}

// ---------------------------------------------------------------- leitura direta do XML
const doc = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const els = (n, tag) => (n ? Array.from(n.getElementsByTagNameNS('*', tag)) : []);
const el = (n, tag) => els(n, tag)[0] || null;
const t = (n, tag) => (el(n, tag)?.textContent || '').trim();
const m2 = (v) => (v === '' || v === null || v === undefined ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const q4 = (v) => (v === '' ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const dt = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
const hr = (s) => (s && s.length > 16 ? s.slice(11, 19) : '');
const fdoc = (s) => { const d = String(s || '').replace(/\D/g, ''); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d; };
const fchave = (c) => String(c).replace(/(\d{4})(?=\d)/g, '$1 ');
const end = (e) => (e ? [t(e, 'xLgr'), t(e, 'nro'), t(e, 'xCpl')].filter(Boolean).join(', ') : '');
// caixa de campo do DANFE: rótulo pequeno em cima, valor embaixo
const cx = (rot, val, cls = '') => h('div', { class: 'df-c ' + cls }, h('small', null, rot), h('b', null, val ?? ''));
const linha = (...cs) => h('div', { class: 'df-l' }, ...cs);
const sec = (titulo) => h('div', { class: 'df-sec' }, titulo);

/** DANFE (retrato) a partir do XML da NF-e */
export function danfe(xml) {
  const d = doc(xml); const inf = el(d, 'infNFe');
  if (!inf) throw new Error('XML de NF-e inválido.');
  const ide = el(inf, 'ide'), emit = el(inf, 'emit'), dest = el(inf, 'dest'), tot = el(inf, 'ICMSTot'), transp = el(inf, 'transp'), cobr = el(inf, 'cobr'), adic = el(inf, 'infAdic'), prot = el(d, 'infProt');
  const chave = (inf.getAttribute('Id') || '').replace(/^NFe/, '');
  const eEnd = el(emit, 'enderEmit'), dEnd = el(dest, 'enderDest');
  const nNF = String(t(ide, 'nNF')).padStart(9, '0').replace(/(\d{3})(\d{3})(\d{3})/, '$1.$2.$3');
  const tpNF = t(ide, 'tpNF');
  const cab = h('div', { class: 'df-cab' },
    h('div', { class: 'df-emit' }, h('b', { class: 'df-rz' }, t(emit, 'xNome')), h('span', null, end(eEnd)), h('span', null, `${t(eEnd, 'xBairro')} · ${t(eEnd, 'xMun')} - ${t(eEnd, 'UF')} · CEP ${t(eEnd, 'CEP')}`), t(eEnd, 'fone') ? h('span', null, 'Fone: ' + t(eEnd, 'fone')) : null),
    h('div', { class: 'df-tit' }, h('b', null, 'DANFE'), h('small', null, 'Documento Auxiliar da Nota Fiscal Eletrônica'),
      h('div', { class: 'df-es' }, h('span', null, '0 - ENTRADA', h('br'), '1 - SAÍDA'), h('b', { class: 'df-box' }, tpNF)),
      h('b', null, 'Nº ' + nNF), h('b', null, 'SÉRIE ' + t(ide, 'serie')), h('small', null, 'Folha 1/1')),
    h('div', { class: 'df-ch' }, barras128(chave, 46), cx('CHAVE DE ACESSO', fchave(chave)), h('small', { class: 'df-cons' }, 'Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora')));
  const nat = linha(cx('NATUREZA DA OPERAÇÃO', t(ide, 'natOp'), 'g2'), cx('PROTOCOLO DE AUTORIZAÇÃO DE USO', prot ? `${t(prot, 'nProt')} - ${dt(t(prot, 'dhRecbto'))} ${hr(t(prot, 'dhRecbto'))}` : ''));
  const ies = linha(cx('INSCRIÇÃO ESTADUAL', t(emit, 'IE')), cx('INSCRIÇÃO ESTADUAL DO SUBST. TRIB.', t(emit, 'IEST')), cx('CNPJ', fdoc(t(emit, 'CNPJ') || t(emit, 'CPF'))));
  const dst = [sec('DESTINATÁRIO / REMETENTE'),
    linha(cx('NOME / RAZÃO SOCIAL', t(dest, 'xNome'), 'g3'), cx('CNPJ / CPF', fdoc(t(dest, 'CNPJ') || t(dest, 'CPF'))), cx('DATA DA EMISSÃO', dt(t(ide, 'dhEmi') || t(ide, 'dEmi')))),
    linha(cx('ENDEREÇO', end(dEnd), 'g2'), cx('BAIRRO / DISTRITO', t(dEnd, 'xBairro')), cx('CEP', t(dEnd, 'CEP')), cx('DATA DA SAÍDA/ENTRADA', dt(t(ide, 'dhSaiEnt')))),
    linha(cx('MUNICÍPIO', t(dEnd, 'xMun'), 'g2'), cx('UF', t(dEnd, 'UF')), cx('FONE / FAX', t(dEnd, 'fone')), cx('INSCRIÇÃO ESTADUAL', t(dest, 'IE')), cx('HORA DA SAÍDA', hr(t(ide, 'dhSaiEnt'))))];
  const dups = els(cobr, 'dup');
  const fat = dups.length ? [sec('FATURA / DUPLICATAS'), h('div', { class: 'df-dups' }, ...dups.map((x) => h('div', null, h('span', null, t(x, 'nDup')), h('span', null, dt(t(x, 'dVenc'))), h('b', null, m2(t(x, 'vDup'))))))] : [];
  const imp = [sec('CÁLCULO DO IMPOSTO'),
    linha(cx('BASE DE CÁLC. DO ICMS', m2(t(tot, 'vBC'))), cx('VALOR DO ICMS', m2(t(tot, 'vICMS'))), cx('BASE DE CÁLC. ICMS S.T.', m2(t(tot, 'vBCST'))), cx('VALOR DO ICMS SUBST.', m2(t(tot, 'vST'))), cx('V. IMP. IMPORTAÇÃO', m2(t(tot, 'vII'))), cx('V. TOTAL PRODUTOS', m2(t(tot, 'vProd')))),
    linha(cx('VALOR DO FRETE', m2(t(tot, 'vFrete'))), cx('VALOR DO SEGURO', m2(t(tot, 'vSeg'))), cx('DESCONTO', m2(t(tot, 'vDesc'))), cx('OUTRAS DESPESAS', m2(t(tot, 'vOutro'))), cx('VALOR TOTAL IPI', m2(t(tot, 'vIPI'))), cx('V. TOTAL DA NOTA', m2(t(tot, 'vNF')), 'df-dest'))];
  const tr = el(transp, 'transporta'), vol = el(transp, 'vol');
  const modF = { 0: '0-Emitente', 1: '1-Destinatário', 2: '2-Terceiros', 3: '3-Próprio rem.', 4: '4-Próprio dest.', 9: '9-Sem frete' }[t(transp, 'modFrete')] || t(transp, 'modFrete');
  const tra = [sec('TRANSPORTADOR / VOLUMES TRANSPORTADOS'),
    linha(cx('NOME / RAZÃO SOCIAL', t(tr, 'xNome'), 'g2'), cx('FRETE POR CONTA', modF), cx('PLACA DO VEÍCULO', t(el(transp, 'veicTransp'), 'placa')), cx('UF', t(el(transp, 'veicTransp'), 'UF')), cx('CNPJ / CPF', fdoc(t(tr, 'CNPJ') || t(tr, 'CPF')))),
    linha(cx('QUANTIDADE', t(vol, 'qVol')), cx('ESPÉCIE', t(vol, 'esp')), cx('MARCA', t(vol, 'marca')), cx('NUMERAÇÃO', t(vol, 'nVol')), cx('PESO BRUTO', q4(t(vol, 'pesoB'))), cx('PESO LÍQUIDO', q4(t(vol, 'pesoL'))))];
  const itens = els(inf, 'det').map((det) => {
    const p = el(det, 'prod'); const ic = el(det, 'ICMS')?.firstElementChild; const ipi = el(det, 'IPITrib');
    const cst = (t(ic, 'orig') || '') + (t(ic, 'CST') || t(ic, 'CSOSN'));
    return h('tr', null, h('td', null, t(p, 'cProd')), h('td', { class: 'df-desc' }, t(p, 'xProd')), h('td', null, t(p, 'NCM')), h('td', null, cst), h('td', null, t(p, 'CFOP')), h('td', null, t(p, 'uCom')),
      h('td', { class: 'r' }, q4(t(p, 'qCom'))), h('td', { class: 'r' }, q4(t(p, 'vUnCom'))), h('td', { class: 'r' }, m2(t(p, 'vProd'))), h('td', { class: 'r' }, m2(t(ic, 'vBC'))), h('td', { class: 'r' }, m2(t(ic, 'vICMS'))),
      h('td', { class: 'r' }, m2(t(ipi, 'vIPI'))), h('td', { class: 'r' }, t(ic, 'pICMS') ? m2(t(ic, 'pICMS')) : ''), h('td', { class: 'r' }, t(ipi, 'pIPI') ? m2(t(ipi, 'pIPI')) : ''));
  });
  const prod = [sec('DADOS DOS PRODUTOS / SERVIÇOS'), h('table', { class: 'df-tab' }, h('thead', null, h('tr', null, ...['CÓDIGO', 'DESCRIÇÃO DO PRODUTO / SERVIÇO', 'NCM/SH', 'CST', 'CFOP', 'UN', 'QUANT.', 'V. UNIT.', 'V. TOTAL', 'BC ICMS', 'V. ICMS', 'V. IPI', 'ALÍQ. ICMS', 'ALÍQ. IPI'].map((x) => h('th', null, x)))), h('tbody', null, ...itens))];
  const ad = [sec('DADOS ADICIONAIS'), linha(cx('INFORMAÇÕES COMPLEMENTARES', t(adic, 'infCpl'), 'g3 df-inf'), cx('RESERVADO AO FISCO', t(adic, 'infAdFisco'), 'df-inf'))];
  const canhoto = h('div', { class: 'df-canhoto' }, h('div', null, h('small', null, `RECEBEMOS DE ${t(emit, 'xNome')} OS PRODUTOS/SERVIÇOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO`), h('div', { class: 'df-l' }, cx('DATA DE RECEBIMENTO', ''), cx('IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR', '', 'g3'))), h('div', { class: 'df-cnf' }, h('b', null, 'NF-e'), h('b', null, 'Nº ' + nNF), h('b', null, 'SÉRIE ' + t(ide, 'serie'))));
  return h('div', { class: 'danfe' }, canhoto, cab, nat, ies, ...dst, ...fat, ...imp, ...tra, ...prod, ...ad, h('small', { class: 'df-rod' }, 'Representação gerada pelo apura. a partir do XML. O documento fiscal válido é o arquivo XML.'));
}

/** DACTE (retrato, simplificado no padrão do manual) a partir do XML do CT-e */
export function dacte(xml) {
  const d = doc(xml); const inf = el(d, 'infCte'); if (!inf) throw new Error('XML de CT-e inválido.');
  const ide = el(inf, 'ide'), emit = el(inf, 'emit'), prot = el(d, 'infProt'), vp = el(inf, 'vPrest'), imp = el(inf, 'imp');
  const chave = (inf.getAttribute('Id') || '').replace(/^CTe/, '');
  const parte = (n, rot) => { const x = el(inf, n); return x ? linha(cx(rot, t(x, 'xNome'), 'g2'), cx('CNPJ/CPF', fdoc(t(x, 'CNPJ') || t(x, 'CPF'))), cx('IE', t(x, 'IE')), cx('MUNICÍPIO/UF', `${t(x, 'xMun')} - ${t(x, 'UF')}`)) : null; };
  const toma = { 0: 'Remetente', 1: 'Expedidor', 2: 'Recebedor', 3: 'Destinatário', 4: 'Outros' }[t(el(ide, 'toma3') || el(ide, 'toma4') || ide, 'toma')] || '';
  const ic = el(imp, 'ICMS')?.firstElementChild;
  return h('div', { class: 'danfe' },
    h('div', { class: 'df-cab' }, h('div', { class: 'df-emit' }, h('b', { class: 'df-rz' }, t(emit, 'xNome')), h('span', null, end(el(emit, 'enderEmit'))), h('span', null, `CNPJ ${fdoc(t(emit, 'CNPJ'))} · IE ${t(emit, 'IE')}`)),
      h('div', { class: 'df-tit' }, h('b', null, 'DACTE'), h('small', null, 'Documento Auxiliar do Conhecimento de Transporte Eletrônico'), h('b', null, 'Nº ' + t(ide, 'nCT')), h('b', null, 'SÉRIE ' + t(ide, 'serie')), h('small', null, 'Modal ' + ({ '01': 'Rodoviário', '02': 'Aéreo', '03': 'Aquaviário', '04': 'Ferroviário', '05': 'Dutoviário', '06': 'Multimodal' }[t(ide, 'modal')] || t(ide, 'modal')))),
      h('div', { class: 'df-ch' }, barras128(chave, 46), cx('CHAVE DE ACESSO', fchave(chave)), cx('PROTOCOLO DE AUTORIZAÇÃO', prot ? `${t(prot, 'nProt')} - ${dt(t(prot, 'dhRecbto'))}` : ''))),
    linha(cx('CFOP - NATUREZA DA PRESTAÇÃO', `${t(ide, 'CFOP')} - ${t(ide, 'natOp')}`, 'g2'), cx('DATA DE EMISSÃO', dt(t(ide, 'dhEmi'))), cx('TOMADOR DO SERVIÇO', toma)),
    linha(cx('INÍCIO DA PRESTAÇÃO', `${t(ide, 'xMunIni')} - ${t(ide, 'UFIni')}`, 'g2'), cx('TÉRMINO DA PRESTAÇÃO', `${t(ide, 'xMunFim')} - ${t(ide, 'UFFim')}`, 'g2')),
    sec('PARTES'), parte('rem', 'REMETENTE'), parte('dest', 'DESTINATÁRIO'), parte('exped', 'EXPEDIDOR'), parte('receb', 'RECEBEDOR'),
    sec('VALORES DA PRESTAÇÃO'), linha(...els(vp, 'Comp').map((c) => cx(t(c, 'xNome').toUpperCase(), m2(t(c, 'vComp')))), cx('VALOR TOTAL DA PRESTAÇÃO', m2(t(vp, 'vTPrest')), 'df-dest'), cx('VALOR A RECEBER', m2(t(vp, 'vRec')))),
    sec('IMPOSTOS'), linha(cx('SITUAÇÃO TRIBUTÁRIA', t(ic, 'CST')), cx('BASE DE CÁLCULO', m2(t(ic, 'vBC'))), cx('ALÍQ. ICMS', m2(t(ic, 'pICMS'))), cx('VALOR DO ICMS', m2(t(ic, 'vICMS')))),
    sec('DOCUMENTOS ORIGINÁRIOS'), h('div', { class: 'df-dups' }, ...els(inf, 'infNFe').map((n) => h('div', null, h('span', null, 'NF-e'), h('b', null, fchave(t(n, 'chave')))))),
    sec('OBSERVAÇÕES'), linha(cx('', t(el(inf, 'compl'), 'xObs'), 'g3 df-inf')),
    h('small', { class: 'df-rod' }, 'Representação gerada pelo apura. a partir do XML. O documento fiscal válido é o arquivo XML.'));
}

/** DANFSe (padrão nacional) a partir do XML da NFS-e */
export function danfse(xml) {
  const d = doc(xml); const inf = el(d, 'infNFSe'); if (!inf) throw new Error('XML de NFS-e (padrão nacional) inválido.');
  const dps = el(inf, 'infDPS'), emit = el(inf, 'emit'), toma = el(dps, 'toma'), serv = el(dps, 'serv'), val = el(inf, 'valores'), vdps = el(dps, 'valores');
  const chave = (inf.getAttribute('Id') || '').replace(/^NFS/, '');
  const trib = el(vdps, 'trib');
  const teste = t(dps, 'tpAmb') === '2';
  return h('div', { class: 'danfe' + (teste ? ' df-teste' : '') },
    teste ? h('div', { class: 'df-faixa-teste' }, 'NOTA DE TESTE · SEM VALOR FISCAL') : null,
    h('div', { class: 'df-cab' }, h('div', { class: 'df-emit' }, h('b', { class: 'df-rz' }, 'DANFSe v1.0'), h('small', null, 'Documento Auxiliar da NFS-e'), h('span', null, `Município: ${t(inf, 'xLocEmi')}`)),
      h('div', { class: 'df-tit' }, h('b', null, 'NFS-e Nº ' + t(inf, 'nNFSe')), h('small', null, 'Competência ' + dt(t(dps, 'dCompet'))), h('small', null, 'Emissão ' + dt(t(dps, 'dhEmi')) + ' ' + hr(t(dps, 'dhEmi')))),
      h('div', { class: 'df-ch' }, cx('CHAVE DE ACESSO DA NFS-e', fchave(chave)), cx('Nº DA DPS / SÉRIE', `${t(dps, 'nDPS')} / ${t(dps, 'serie')}`))),
    sec('EMITENTE DA NFS-e (PRESTADOR)'), linha(cx('NOME / NOME EMPRESARIAL', t(emit, 'xNome'), 'g2'), cx('CNPJ / CPF', fdoc(t(emit, 'CNPJ') || t(emit, 'CPF'))), cx('INSCRIÇÃO MUNICIPAL', t(emit, 'IM'))),
    linha(cx('ENDEREÇO', end(el(emit, 'enderNac')), 'g3'), cx('E-MAIL', t(emit, 'email'))),
    sec('TOMADOR DO SERVIÇO'), linha(cx('NOME / NOME EMPRESARIAL', t(toma, 'xNome'), 'g2'), cx('CNPJ / CPF', fdoc(t(toma, 'CNPJ') || t(toma, 'CPF'))), cx('INSCRIÇÃO MUNICIPAL', t(toma, 'IM'))),
    sec('SERVIÇO PRESTADO'), linha(cx('CÓDIGO DE TRIBUTAÇÃO NACIONAL', t(serv, 'cTribNac')), cx('CÓDIGO NBS', t(serv, 'cNBS')), cx('LOCAL DA PRESTAÇÃO', t(inf, 'xLocPrestacao'), 'g2')),
    linha(cx('DESCRIÇÃO DO SERVIÇO', t(serv, 'xDescServ'), 'g3 df-inf')),
    sec('VALORES E TRIBUTAÇÃO'), linha(cx('VALOR DO SERVIÇO', m2(t(vdps, 'vServ')), 'df-dest'), cx('BC ISSQN', m2(t(val, 'vBC'))), cx('ALÍQUOTA', t(val, 'pAliqAplic') ? m2(t(val, 'pAliqAplic')) + '%' : ''), cx('ISSQN', m2(t(val, 'vISSQN'))), cx('RETENÇÃO DO ISSQN', t(el(trib, 'tribMun'), 'tpRetISSQN') === '2' ? 'Retido pelo tomador' : 'Não retido')),
    linha(cx('IRRF', m2(t(trib, 'vRetIRRF'))), cx('CSLL', m2(t(trib, 'vRetCSLL'))), cx('PIS', m2(t(trib, 'vPis'))), cx('COFINS', m2(t(trib, 'vCofins'))), cx('CP', m2(t(trib, 'vRetCP'))), cx('VALOR LÍQUIDO', m2(t(val, 'vLiq')), 'df-dest')),
    h('small', { class: 'df-rod' }, 'Representação gerada pelo apura. a partir do XML. O documento fiscal válido é o arquivo XML.'));
}

export function documentoDe(xml) {
  if (/<(?:\w+:)?infCte\b/.test(xml)) return dacte(xml);
  if (/<(?:\w+:)?infNFSe\b/.test(xml)) return danfse(xml);
  if (/<(?:\w+:)?infNFe\b/.test(xml)) return danfe(xml);
  throw new Error('Tipo de XML não reconhecido.');
}
