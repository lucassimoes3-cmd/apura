// apura. — Impostos do mês na tela inicial: por estabelecimento e pelo grupo (matriz + filiais do mesmo CNPJ raiz).
// Empresas diferentes nunca são somadas. Fontes: NFS-e (retenções), SPED Fiscal (ICMS próprio) e guias do Fronteira.
import { h, icon, toast, fmtMoeda, fmtCNPJ, compLonga } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { aPagarGuia } from '../painel.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { csrfDe, normalizarRetencoes, resumoGuias } from '../fiscal/nfse.js';
import { enviarGuiaModulo } from './clienteItens.js';

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const FEDERAIS = ['1708', '5952', '1162'];
const NOMES = { 1708: 'IRRF retido', 5952: 'PIS/COFINS/CSLL retidos', 1162: 'INSS retido (11%)', ISS: 'ISS retido', 1101: 'ICMS próprio (SPED)', 8109: 'PIS (8109)', 2172: 'COFINS (2172)', 6912: 'PIS (6912)', 5856: 'COFINS (5856)' };
const GRUPOS_TRIB = { federais: { nome: 'Retenções federais', ok: (c) => FEDERAIS.includes(c) }, iss: { nome: 'ISS', ok: (c) => c === 'ISS' }, icms: { nome: 'ICMS', ok: (c) => !FEDERAIS.includes(c) && c !== 'ISS' } };
const PC_ORD = { 8109: 25, 2172: 26, 6912: 27, 5856: 28 };
const ORDEM = (c) => (FEDERAIS.includes(c) ? FEDERAIS.indexOf(c) : c === 'ISS' ? 10 : c === '1101' ? 20 : PC_ORD[c] || 30 + Number(c) / 1e4);
const nomeRec = (c, desc) => NOMES[c] || (desc ? String(desc).replace(/^Guia\s*/i, '') : `ICMS ${c}`);
const estab = (e) => (e.estabelecimento ? e.estabelecimento : /0001\d\d$/.test(e.cnpj) ? 'Matriz' : `Filial ${e.cnpj.slice(8, 12)}`);
const ehMatriz = (e) => e.cnpj.slice(8, 12) === '0001';

/** valores do mês por empresa: { empId: { codigo: {valor, fonte, desc, venc, paga} } } */
export function valoresDoMes(D, comp, nfse = null) {
  const out = new Map();
  const put = (id, cod, v, extra = {}) => { if (!(v > 0.004)) return; const m = out.get(id) || {}; const a = m[cod] || { valor: 0, fontes: [] }; a.valor = r2(a.valor + v); Object.assign(a, extra, { fontes: [...a.fontes, extra.fonte].filter(Boolean) }); m[cod] = a; out.set(id, m); };
  for (const a of D.res || []) {
    if (String(a.competencia).slice(0, 7) !== comp) continue;
    const R = a.resultado || {};
    if (a.modulo === 'nfse' && !nfse) { put(a.empresa_id, '1708', R.irrf, { fonte: 'nfse' }); put(a.empresa_id, '5952', R.csrf, { fonte: 'nfse' }); put(a.empresa_id, '1162', R.inss, { fonte: 'nfse' }); put(a.empresa_id, 'ISS', R.issRetido, { fonte: 'nfse' }); }
    if (a.modulo === 'sped' && R.sped && a.status === 'concluida') put(a.empresa_id, '1101', (R.sped.recolher || 0) / 100, { fonte: 'sped' });
  }
  // NFS-e recalculada direto das notas tomadas (todas, de qualquer valor), com a regra atual
  if (nfse) for (const a of nfse) {
    const tom = (a.dados?.notas || []).map((x) => normalizarRetencoes({ ...x })).filter((x) => x.tipo === 'tomada');
    const R = resumoGuias(tom, 'tomada');
    put(a.empresa_id, '1708', R.irrf, { fonte: 'nfse' }); put(a.empresa_id, '5952', R.csrf, { fonte: 'nfse' }); put(a.empresa_id, '1162', R.inss, { fonte: 'nfse' });
    put(a.empresa_id, 'ISS', r2(R.iss.reduce((t, i) => t + i.v, 0)), { fonte: 'nfse' });
  }
  for (const g of D.guias || []) {
    if (String(g.competencia).slice(0, 7) !== comp || g.semFatura) continue;
    const paga = g.status === 'concluida';
    if (g.modulo === 'fronteira') put(g.empresa_id, String(g.receita), aPagarGuia(g), { fonte: 'fronteira', desc: g.receita_descricao, venc: g.vencimento, paga });
    else if (g.modulo === 'piscofins') put(g.empresa_id, String(g.receita), Number(g.valor_calculado) || 0, { fonte: 'piscofins', desc: g.receita_descricao, venc: g.vencimento, paga });
    else if (g.modulo === 'contrib') put(g.empresa_id, String(g.receita), Number(g.valor_calculado) || 0, { fonte: 'contrib', desc: g.receita_descricao, venc: g.vencimento, paga });
    else if (g.modulo === 'nfse') { const cod = /^ISS/.test(g.receita) ? 'ISS' : String(g.receita); const m = out.get(g.empresa_id); if (m?.[cod]) { m[cod].venc = g.vencimento; m[cod].paga = (m[cod].pagaN ?? true) && paga; m[cod].pagaN = m[cod].paga; } }
  }
  return out;
}

// grupos: matriz + filiais do mesmo CNPJ raiz (ou ligadas pela matriz no cadastro)
export function gruposDeEmpresas(emps) {
  const porId = new Map(emps.map((e) => [e.id, e]));
  const k = (e) => { const m = e.perfil_fiscal?.matriz_id ? porId.get(e.perfil_fiscal.matriz_id) : null; return (m || e).cnpj.slice(0, 8); };
  const g = new Map(); for (const e of emps) { const kk = k(e); if (!g.has(kk)) g.set(kk, []); g.get(kk).push(e); }
  return [...g.entries()].map(([kk, l]) => { const ord = [...l].sort((a, b) => ehMatriz(b) - ehMatriz(a) || a.cnpj.localeCompare(b.cnpj)); return { k: kk, cab: ord.find(ehMatriz) || ord[0], ests: ord }; })
    .sort((a, b) => a.cab.razao.localeCompare(b.cab.razao));
}

// DCTFWeb colada: "1708-06 IRRF - ... 11/2026 245,56 ..." → { '1708': 245.56, ... }
export function lerDctf(txt) {
  const out = {}; const lin = String(txt || '').split(/\r?\n/);
  for (const l of lin) {
    const m = l.match(/\b(\d{4})-(\d{2})\b.*?\b\d{2}\/\d{4}\b\s*\t?\s*([\d.]+,\d{2})/);
    if (m) out[m[1]] = r2((out[m[1]] || 0) + Number(m[3].replace(/\./g, '').replace(',', '.')));
  }
  return out;
}

export function blocoImpostos({ S, D, abrirEmpresa }) {
  const comp = S.comp;
  let vals = valoresDoMes(D, comp);
  let nfseRegs = null; // null = ainda carregando
  const todosGrupos = gruposDeEmpresas(D.emps);
  let grupos = todosGrupos.filter((g) => g.ests.some((e) => vals.has(e.id)));
  const nfseOk = (e) => !nfseRegs || nfseRegs.some((a) => a.empresa_id === e.id && a.status === 'concluida');
  const nfseAndamento = (e) => !!nfseRegs && nfseRegs.some((a) => a.empresa_id === e.id && a.status !== 'concluida' && (a.dados?.notas || []).length);
  let filtro = 'todos'; const abertos = new Set(JSON.parse(sessionStorage.getItem('apura.impAbertos') || '[]'));
  const dctf = (() => { try { return JSON.parse(localStorage.getItem('apura.dctf.' + comp) || '{}'); } catch { return {}; } })();
  const guardaDctf = () => { try { localStorage.setItem('apura.dctf.' + comp, JSON.stringify(dctf)); } catch { /* */ } };
  const box = h('div', { class: 'card impcard', id: 'impostos' });
  const passa = (c) => filtro === 'todos' || GRUPOS_TRIB[filtro].ok(c);
  const codigosDe = (g) => [...new Set(g.ests.flatMap((e) => Object.keys(vals.get(e.id) || {})))].filter(passa).sort((a, b) => ORDEM(a) - ORDEM(b));
  const v = (e, c) => vals.get(e.id)?.[c]?.valor || 0;
  const totG = (g, c) => r2(g.ests.reduce((s, e) => s + v(e, c), 0));
  const fed = (g, e) => r2(FEDERAIS.reduce((s, c) => s + (e ? v(e, c) : totG(g, c)), 0));
  const dif = (g, c) => { const d = dctf[g.k]; if (!d || !FEDERAIS.includes(c)) return null; return r2((d[c] || 0) - totG(g, c)); };
  const selo = (g, c) => { const x = dif(g, c); if (x === null) return null; return Math.abs(x) < 0.01 ? h('span', { class: 'impok', title: 'Confere com a DCTFWeb' }, '✓') : h('span', { class: 'impdif', title: `DCTFWeb ${fmtMoeda(dctf[g.k][c] || 0)} · diferença ${fmtMoeda(x)}` }, '!'); };
  const vence = (g) => g.ests.flatMap((e) => Object.values(vals.get(e.id) || {})).filter((x) => x.venc && !x.paga);

  function desenha() {
    const hoje = new Date().toISOString().slice(0, 10); const em7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const venc7 = grupos.reduce((n, g) => n + vence(g).filter((x) => x.venc >= hoje && x.venc <= em7).length, 0);
    const difs = grupos.filter((g) => FEDERAIS.some((c) => { const x = dif(g, c); return x !== null && Math.abs(x) >= 0.01; })).length;
    const conferidos = grupos.filter((g) => dctf[g.k]).length;
    const seg = h('div', { class: 'tabs' }, ...[['todos', 'Todos'], ['federais', 'Retenções federais'], ['iss', 'ISS'], ['icms', 'ICMS']].map(([k, t]) => h('button', { class: filtro === k ? 'on' : '', id: 'imp-f-' + k, onclick: () => { filtro = k; desenha(); } }, t)));
    const lista = grupos.filter((g) => codigosDe(g).length);
    box.replaceChildren(
      h('div', { class: 'chead' }, h('div', null, h('h3', null, `Impostos de ${compLonga(comp)}`), h('div', { class: 'small muted' }, 'Por estabelecimento e pelo total do grupo (matriz + filiais). Empresas diferentes não são somadas.')),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, h('button', { class: 'btn ghost sm', id: 'imp-dctf', onclick: conferirDctf }, icon('conf', 13), ' Conferir com a DCTFWeb'), h('button', { class: 'btn ghost sm', id: 'imp-excel', onclick: excel }, icon('baixar', 13), ' Excel'))),
      h('div', { class: 'impks' },
        h('div', null, h('small', null, 'Grupos com impostos'), h('b', null, String(grupos.length)), h('em', null, ((n) => `${n} ${n === 1 ? 'estabelecimento' : 'estabelecimentos'}`)(D.emps.filter((e) => vals.has(e.id)).length))),
        h('div', { class: venc7 ? 'al' : '' }, h('small', null, 'Guias vencendo em 7 dias'), h('b', null, String(venc7)), h('em', null, 'ainda não pagas')),
        h('div', { class: difs ? 'al' : conferidos ? 'ok' : '' }, h('small', null, 'Conferência DCTFWeb'), h('b', null, conferidos ? (difs ? `${difs} com diferença` : 'Tudo confere') : '—'), h('em', null, conferidos ? `${conferidos} grupo(s) conferido(s)` : 'cole o resumo da DCTFWeb'))),
      seg,
      !lista.length ? h('div', { class: 'small muted', style: { padding: '16px 2px' } }, grupos.length ? 'Nenhum imposto deste tipo no mês.' : 'Nenhum imposto apurado no mês ainda. Os valores aparecem quando a NFS-e, o SPED Fiscal ou o Fronteira da competência são concluídos.')
        : h('div', { class: 'implista' }, ...lista.map(linhaGrupo)));
  }
  function linhaGrupo(g) {
    const cods = codigosDe(g); const ab = abertos.has(g.k); const varios = g.ests.length > 1;
    const chips = cods.map((c) => h('span', { class: 'impchip' }, h('small', null, c === 'ISS' || c === '1101' || NOMES[c] ? (FEDERAIS.includes(c) ? c : nomeRec(c)) : c), h('b', { class: 'num' }, fmtMoeda(totG(g, c))), selo(g, c)));
    const temFed = cods.some((c) => FEDERAIS.includes(c));
    const cab = h('div', { class: 'impg' + (ab ? ' ab' : ''), onclick: () => { if (ab) abertos.delete(g.k); else abertos.add(g.k); sessionStorage.setItem('apura.impAbertos', JSON.stringify([...abertos])); desenha(); } },
      h('div', { class: 'impn' }, h('span', { class: 'chev' }, ab ? '▾' : '▸'), h('div', null, h('b', null, g.cab.razao), h('small', { class: 'muted' }, varios ? `${g.ests.length} estabelecimentos · CNPJ raiz ${fmtCNPJ(g.cab.cnpj).slice(0, 10)}` : `CNPJ ${fmtCNPJ(g.cab.cnpj)}`))),
      h('div', { class: 'impchips' }, ...chips),
      temFed && filtro !== 'iss' && filtro !== 'icms' ? h('div', { class: 'impfed' }, h('small', null, varios ? 'Retenções federais · grupo' : 'Retenções federais'), h('b', { class: 'num' }, fmtMoeda(fed(g)))) : null);
    if (!ab) return h('div', { class: 'impgrp' }, cab);
    const cel = (e, c) => { const x = vals.get(e.id)?.[c]; if (!x) return h('td', { class: 'r num muted' }, '—');
      return h('td', { class: 'r num' }, h('a', { class: 'impv', onclick: (ev) => { ev.stopPropagation(); detalhe(g, e, c); } }, fmtMoeda(x.valor)), x.venc ? h('div', { class: 'small ' + (x.paga ? 'ok' : 'muted') }, x.paga ? 'paga' : `vence ${x.venc.slice(8, 10)}/${x.venc.slice(5, 7)}`) : null); };
    const fedRow = temFed && filtro !== 'iss' && filtro !== 'icms';
    const tab = h('div', { class: 'tcard nftab impt' }, h('table', { class: 'tbl res' },
      h('thead', null, h('tr', null, h('th', null, 'Receita'), ...g.ests.map((e) => h('th', { class: 'r' }, h('a', { onclick: () => abrirEmpresa(e.id), title: 'Abrir ' + estab(e) }, estab(e)), h('div', { class: 'small muted' }, fmtCNPJ(e.cnpj).slice(11)), !nfseOk(e) ? h('div', { class: 'impnc' + (nfseAndamento(e) ? ' and' : '') }, nfseAndamento(e) ? 'NFS-e em andamento' : 'NFS-e não concluída') : null)), ...(varios ? [h('th', { class: 'r tg' }, 'Total do grupo')] : []), h('th', { class: 'r' }, 'DCTFWeb'))),
      h('tbody', null, ...cods.map((c) => h('tr', null, h('td', null, h('b', null, FEDERAIS.includes(c) || /^\d{4}$/.test(c) ? c : ''), ' ', nomeRec(c, vals.get(g.ests.find((e) => vals.get(e.id)?.[c])?.id)?.[c]?.desc)),
        ...g.ests.map((e) => cel(e, c)), ...(varios ? [h('td', { class: 'r num tg' }, h('b', null, fmtMoeda(totG(g, c))))] : []),
        h('td', { class: 'r num' }, dctf[g.k] && FEDERAIS.includes(c) ? h('span', null, fmtMoeda(dctf[g.k][c] || 0), ' ', selo(g, c)) : '—')))),
      fedRow ? h('tfoot', null, h('tr', null, h('td', null, h('b', null, 'Retenções federais')), ...g.ests.map((e) => h('td', { class: 'r num' }, h('b', null, fmtMoeda(fed(g, e))))), ...(varios ? [h('td', { class: 'r num tg' }, h('b', null, fmtMoeda(fed(g))))] : []), h('td', { class: 'r num' }, dctf[g.k] ? h('b', null, fmtMoeda(r2(FEDERAIS.reduce((s, c) => s + (dctf[g.k][c] || 0), 0)))) : '—'))) : null));
    const extras = dctf[g.k] ? Object.entries(dctf[g.k]).filter(([c]) => !FEDERAIS.includes(c)) : [];
    const pequenos = ['1708', '5952'].filter((c) => cods.includes(c) && totG(g, c) > 0 && totG(g, c) < 10);
    const semNfse = g.ests.filter((e) => !nfseOk(e));
    return h('div', { class: 'impgrp ab' }, cab, tab,
      semNfse.filter((e) => !nfseAndamento(e)).length ? h('div', { class: 'impav' }, h('b', null, 'Atenção: '), `NFS-e de ${compLonga(comp)} não feita em ${semNfse.filter((e) => !nfseAndamento(e)).map(estab).join(', ')}: as retenções ainda não entram no total do grupo.`) : null,
      semNfse.filter(nfseAndamento).length ? h('div', { class: 'impav' }, h('b', null, 'Atenção: '), `NFS-e de ${compLonga(comp)} em andamento em ${semNfse.filter(nfseAndamento).map(estab).join(', ')}: os valores são das notas já importadas e podem mudar até a conclusão.`) : null,
      pequenos.length ? h('div', { class: 'impav info' }, `${pequenos.map((c) => `${c}: ${fmtMoeda(totG(g, c))}`).join(' · ')} — DARF abaixo de R$ 10,00 não é recolhido sozinho: soma com o mês seguinte até chegar a R$ 10,00 (Lei 9.430/1996, art. 68). O valor continua declarado no mês.`) : null,
      extras.length ? h('div', { class: 'small muted', style: { padding: '6px 14px 12px' } }, 'Só na DCTFWeb (folha e outros, não apurados no apura.): ', extras.map(([c, x]) => `${c} ${fmtMoeda(x)}`).join(' · ')) : null);
  }
  async function detalhe(g, e, c) {
    const x = vals.get(e.id)?.[c];
    if (!x) return;
    if (!x.fontes.includes('nfse')) { abrirModal(`${nomeRec(c, x.desc)} · ${estab(e)}`, [h('p', null, `${fmtMoeda(x.valor)} — vem ${x.fontes.includes('sped') ? 'da apuração do SPED Fiscal' : 'das guias do Fronteira'} de ${compLonga(comp)}.`), h('button', { class: 'btn ghost sm', onclick: () => abrirEmpresa(e.id) }, 'Abrir a empresa')], [['Enviar ao cliente', () => paraCliente(g, e, c, x), 'primary']]); return; }
    const regs = await S.store.faturas(e.id, comp + '-01').catch(() => []);
    const notas = (regs.find((a) => a.dados?.modulo === 'nfse')?.dados?.notas || []).map(normalizarRetencoes).filter((n) => n.tipo === 'tomada');
    const val = (n) => (c === '1708' ? n.irrf : c === '5952' ? csrfDe(n) : c === '1162' ? n.inss : c === 'ISS' ? (n.issRetido ? n.vISS : 0) : 0) || 0;
    const l = notas.filter((n) => val(n) > 0).sort((a, b) => val(b) - val(a));
    const soma = r2(l.reduce((s, n) => s + val(n), 0));
    abrirModal(`${c === 'ISS' ? 'ISS retido' : c + ' · ' + nomeRec(c)} · ${estab(e)}`, [
      h('p', { class: 'small muted' }, `${e.razao} · CNPJ ${fmtCNPJ(e.cnpj)} · ${compLonga(comp)}`),
      h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Nota'), h('th', null, 'Prestador'), h('th', { class: 'r' }, 'Serviço'), h('th', { class: 'r' }, 'Retido'))),
        h('tbody', null, ...l.map((n) => h('tr', null, h('td', { class: 'num' }, n.numero || '—'), h('td', null, h('b', null, n.prest?.nome || '—'), h('div', { class: 'small muted' }, n.prest?.cnpj ? fmtCNPJ(n.prest.cnpj) : '')), h('td', { class: 'r num' }, fmtMoeda(n.vServ || 0)), h('td', { class: 'r num' }, fmtMoeda(val(n)))))),
        h('tfoot', null, h('tr', null, h('td', { colspan: 3 }, h('b', null, `${l.length} nota(s)`)), h('td', { class: 'r num' }, h('b', null, fmtMoeda(soma))))))),
    ], [['Abrir a NFS-e', () => { S.comp = comp; abrirEmpresa(e.id, 'nfse'); }], ['Enviar ao cliente', () => paraCliente(g, e, c, x), 'primary']], true);
  }
  // guia do módulo → Área do Cliente: retenções federais saem num DARF só, pela matriz (total do grupo)
  function paraCliente(g, e, c, x) {
    const fed = FEDERAIS.includes(c);
    const emp = fed ? g.cab : e;
    const valor = fed ? totG(g, c) : x.valor;
    const titulo = c === 'ISS' ? `ISS${e.cidade ? ' · ' + e.cidade : ''}` : fed ? `DARF ${c} · ${nomeRec(c)}` : /^\d{4}$/.test(c) && ['6912', '5856', '8109', '2172'].includes(c) ? `DARF ${c}-01 · ${nomeRec(c)}` : `ICMS ${c} · ${nomeRec(c, x.desc)}`.replace(/ICMS (\d+) · ICMS \1/, 'ICMS $1');
    enviarGuiaModulo(S, { empresa: emp, titulo, comp, venc: x.venc || '', valor, codigos: /^\d{4}$/.test(c) ? [c] : [] });
  }
  function conferirDctf() {
    if (!grupos.length) { toast('Nenhum imposto apurado no mês para conferir.'); return; }
    const sel = h('select', { class: 'input', id: 'imp-dctf-grupo' }, ...grupos.map((g) => h('option', { value: g.k, selected: abertos.has(g.k) }, `${g.cab.razao} · CNPJ ${fmtCNPJ(g.cab.cnpj).slice(0, 10)}`)));
    const txt = h('textarea', { class: 'input', rows: 9, id: 'imp-dctf-txt', placeholder: 'Na DCTFWeb, abra o resumo das vinculações do mês, selecione a tabela (Ctrl+A), copie (Ctrl+C) e cole aqui.\n\nEx.: 1708-06 IRRF - REMUNER SERV PRESTADOS POR PJ   11/2026   245,56' });
    const fechar = abrirModal('Conferir com a DCTFWeb', [h('p', { class: 'small muted' }, `A DCTFWeb traz o total por código de receita da empresa (matriz + filiais). O apura. compara as retenções federais (1708, 5952 e 1162) com o total do grupo em ${compLonga(comp)}.`),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Empresa (grupo)'), sel), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Resumo da DCTFWeb'), txt)],
    [['Limpar conferência', () => { delete dctf[sel.value]; guardaDctf(); fechar(); desenha(); }], ['Conferir', () => {
      const d = lerDctf(txt.value); if (!Object.keys(d).length) { toast('Não encontrei códigos de receita no texto colado.'); return; }
      dctf[sel.value] = d; guardaDctf(); abertos.add(sel.value); sessionStorage.setItem('apura.impAbertos', JSON.stringify([...abertos])); fechar(); desenha();
      const g = grupos.find((x) => x.k === sel.value); const n = FEDERAIS.filter((c) => { const x = dif(g, c); return x !== null && Math.abs(x) >= 0.01; }).length;
      toast(n ? `${n} código(s) com diferença. Veja no grupo.` : 'As retenções federais conferem com a DCTFWeb.');
    }, 'primary']]);
  }
  function excel() {
    const lin = [];
    for (const g of grupos) { const cods = codigosDe(g); if (!cods.length) continue;
      for (const c of cods) {
        for (const e of g.ests) if (v(e, c)) lin.push([g.cab.razao, estab(e), fmtCNPJ(e.cnpj), c, nomeRec(c), v(e, c), vals.get(e.id)[c].venc ? vals.get(e.id)[c].venc.split('-').reverse().join('/') : '', vals.get(e.id)[c].paga ? 'Paga' : '', '']);
        if (g.ests.length > 1) lin.push([{ v: g.cab.razao, s: 'total' }, { v: 'Total do grupo', s: 'total' }, { v: fmtCNPJ(g.cab.cnpj).slice(0, 10), s: 'total' }, { v: c, s: 'total' }, { v: nomeRec(c), s: 'total' }, { v: totG(g, c), s: 'total' }, { v: '', s: 'total' }, { v: '', s: 'total' }, { v: dctf[g.k] && FEDERAIS.includes(c) ? (Math.abs(dif(g, c)) < 0.01 ? 'Confere' : `Diferença ${fmtMoeda(dif(g, c))}`) : '', s: 'total' }]);
      }
    }
    if (!lin.length) { toast('Nada para exportar.'); return; }
    baixar(gerarXlsx([{ nome: 'Impostos', titulo: `Impostos de ${compLonga(comp)} · por estabelecimento e total do grupo`, colunas: [{ titulo: 'Empresa', largura: 36 }, { titulo: 'Estabelecimento', largura: 18 }, { titulo: 'CNPJ', largura: 20 }, { titulo: 'Código', largura: 8 }, { titulo: 'Tributo', largura: 26 }, { titulo: 'Valor', tipo: 'moeda', largura: 14 }, { titulo: 'Vencimento', largura: 12 }, { titulo: 'Situação', largura: 10 }, { titulo: 'DCTFWeb', largura: 22 }], linhas: lin }], 'apura.'), `Impostos ${compLonga(comp).replace('/', '-')}.xlsx`);
  }
  desenha();
  S.store.nfseDoMes?.(D.emps.map((e) => e.id), comp + '-01').then((l) => {
    nfseRegs = l || []; vals = valoresDoMes(D, comp, nfseRegs);
    grupos = todosGrupos.filter((g) => g.ests.some((e) => vals.has(e.id))); desenha();
  }).catch(() => {});
  return box;
}
