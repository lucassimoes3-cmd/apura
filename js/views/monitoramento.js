// apura. — departamento Monitoramento: radar da carteira, certidões (PDF com vencimento),
// cadastro de fornecedores do escritório e o resumo de cada empresa.
// A Captura de notas e o Controle de entradas ficam neste departamento; as notas capturadas
// só chegam ao Fiscal depois do "Integrar com o Fiscal".
import { h, icon, toast, fmtData, fmtCNPJ, cnpjValido, compLonga, confirmar, soDigitos, fmtMoeda } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { TIPOS_CERTIDAO, ORDEM_CERTIDOES, lerCertidao, textoCorrido, statusCertidao, ultimasPorTipo, idsDoGrupo } from '../fiscal/certidao.js';
import { certEfetivo, idsComMatriz, cartaoCapturaEmpresa } from './captura.js';
import { situacaoEntrada, mapaFornecedores, nomesSemCadastro, normNome } from '../fiscal/faltantes.js';

const hojeISO = () => new Date().toISOString().slice(0, 10);
const dias = (iso) => Math.ceil((new Date(iso + 'T23:59:59') - new Date()) / 864e5);
const ehMatriz = (e) => (e.perfil_fiscal?.estab ? e.perfil_fiscal.estab !== 'filial' : String(e.cnpj).slice(8, 12) === '0001');
const nomeEmp = (e) => (e.estabelecimento && !/^matriz$/i.test(e.estabelecimento) ? `${e.razao} · ${e.estabelecimento}` : e.razao);
const curtoData = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '—');
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

/** escritório dono do cadastro de fornecedores (um cadastro para o escritório inteiro) */
export function escopoFornecedores(S, emp = null) {
  if (emp) return emp.meuEscritorio || null;
  if (S.escritorio) return S.escritorio;
  const escs = [...new Set((S.empresas || []).map((e) => e.meuEscritorio || null))];
  return escs.length === 1 ? escs[0] : null;
}
const avisoSql = (msg) => h('div', { class: 'msg warn', id: 'monit-sql' }, msg || 'Rode o SQL da versão 1.29 (schema_v29.sql) no Supabase para usar este recurso do Monitoramento.');

// período das entradas que contam para a competência (a nota pode chegar no mês seguinte)
function janelaEntradas(comp) { const [y, m] = comp.split('-').map(Number); return { ini: new Date(y, m - 2, 1).toISOString(), fim: new Date(y, m + 2, 1).toISOString() }; }

// ============================================================================ RADAR DA CARTEIRA
// grupos de empresa (matriz e filiais pelo CNPJ raiz), como na lista de Empresas; abrem e fecham ao clicar
const raiz8 = (e) => String(e.cnpj || '').slice(0, 8);
export function agruparPorRaiz(lista, emp = (x) => x) {
  const m = new Map();
  for (const x of lista) { const k = raiz8(emp(x)); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.entries()].map(([k, membros]) => {
    membros.sort((a, b) => ehMatriz(emp(b)) - ehMatriz(emp(a)) || String(emp(a).cnpj).localeCompare(String(emp(b).cnpj)));
    return { k, membros, cab: emp(membros[0]) };
  });
}
function abertos(chave) {
  let set = new Set(); try { set = new Set(JSON.parse(sessionStorage.getItem(chave) || '[]')); } catch { /* */ }
  return { tem: (k) => set.has(k), alterna: (k) => { if (set.has(k)) set.delete(k); else set.add(k); try { sessionStorage.setItem(chave, JSON.stringify([...set])); } catch { /* */ } } };
}
const rotEst = (e) => (ehMatriz(e) ? 'Matriz' : e.estabelecimento && !/^filial\b/i.test(e.estabelecimento) ? e.estabelecimento : `Filial ${String(e.cnpj).slice(8, 12)}`);
const ORD_ST = { vencida: 0, vence: 1, falta: 2, sem: 3, ok: 4 };

// ============================================================================ RADAR DA CARTEIRA
export async function viewRadar({ S, cabecalho, abrirEmpresa, irEsc, seletorComp }) {
  const emps = S.empresas; const ids = emps.map((e) => e.id); const todas = S.todasEmpresas || emps;
  let certidoes = []; let semSql = false;
  try { certidoes = await S.store.certidoes(idsDoGrupo(emps, todas)); } catch (e) { semSql = !!e.semSql; }
  const { ini, fim } = janelaEntradas(S.comp);
  const [certs, caps, estados, entradas, forn] = await Promise.all([
    S.store.certificados(idsComMatriz(emps)).catch(() => []), S.store.capturadas(ids, { competencia: S.comp }).catch(() => []),
    S.store.capturaEstado(ids).catch(() => []), S.store.notasArquivo(ids, { ini, fim }).catch(() => []), S.store.fornecedores(escopoFornecedores(S)).catch(() => [])]);
  const mapa = mapaFornecedores(forn);
  const ult = ultimasPorTipo(certidoes, todas);
  const linhas = emps.map((e) => {
    const cts = ORDEM_CERTIDOES.map((t) => { const c = ult.get(e.id + '|' + t); return { t, c, s: c ? statusCertidao(c) : { k: 'falta', cor: 'gray', txt: 'Falta' } }; });
    const cert = certEfetivo(certs, e, todas); const dc = cert ? dias(cert.validade) : null;
    const ns = caps.filter((n) => n.empresa_id === e.id && n.situacao !== 'cancelada');
    const ent = entradas.filter((x) => x.empresa_id === e.id);
    const semEnt = ns.filter((n) => n.tipo === 'nfe' && situacaoEntrada({ numero: n.numero, cnpj: n.emit_cnpj, nome: n.emit_nome }, ent, mapa).st !== 'ok');
    const pendInt = ns.filter((n) => !n.integrado_em && n.tipo !== 'saida').length;
    const ultCap = estados.filter((x) => x.empresa_id === e.id).map((x) => x.ultima).filter(Boolean).sort().pop() || ns.map((n) => n.criado_em).filter(Boolean).sort().pop();
    // a certidão do grupo (Federal e Trabalhista) conta só na empresa que a tem, para o alerta não se repetir em cada filial
    const proprias = cts.filter((x) => !x.c?.herdada);
    const alertas = proprias.filter((x) => x.s.k === 'vencida').length * 3 + proprias.filter((x) => x.s.k === 'vence').length * 2 + (dc !== null && dc < 0 ? 3 : dc !== null && dc <= 30 ? 2 : 0) + (semEnt.length ? 1 : 0) + (pendInt ? 1 : 0);
    return { e, cts, cert, dc, ns, semEnt, pendInt, ultCap, alertas };
  });
  // totais: cada certidão conta uma vez (a do grupo não se multiplica pelas filiais)
  const vistas = new Map(); let falta = 0;
  for (const l of linhas) for (const x of l.cts) { if (x.c) vistas.set(x.c.id, x.s.k); else falta++; }
  const tot = {
    venc: [...vistas.values()].filter((k) => k === 'vencida').length, vence: [...vistas.values()].filter((k) => k === 'vence').length, falta,
    certV: linhas.filter((l) => l.dc !== null && l.dc < 0).length, cert30: linhas.filter((l) => l.dc !== null && l.dc >= 0 && l.dc <= 30).length, semCert: linhas.filter((l) => l.dc === null).length,
    notas: linhas.reduce((t, l) => t + l.ns.length, 0), pendInt: linhas.reduce((t, l) => t + l.pendInt, 0), semEnt: linhas.reduce((t, l) => t + l.semEnt.length, 0),
  };
  const ST = { filtro: 'alerta' };
  const ab = abertos('apura.radar.grupos');
  const raiz = h('div', { class: 'vin', id: 'radar' });
  const kp = (id, ic, cor, t, v, sub, ir) => h('div', { class: 'k3 clic', id, role: 'button', tabindex: '0', onclick: ir, onkeydown: (ev) => { if (ev.key === 'Enter') ir(); } },
    h('div', { class: 't' }, h('span', { class: 'ic ' + cor }, icon(ic, 15)), t), h('div', { class: 'v num' }, v), h('small', null, sub));
  const pontos = (cts) => h('div', { class: 'rdots' }, ...cts.map((x) => h('span', { class: 'rdot ' + x.s.cor, title: `${TIPOS_CERTIDAO[x.t].nome}: ${x.c ? x.s.txt + ' · até ' + fmtData(x.c.validade) + (x.c.herdada ? ' (do CNPJ, enviada na matriz)' : '') : 'sem certidão'}` }, TIPOS_CERTIDAO[x.t].curto.slice(0, x.t === 'fgts' ? 4 : 3))));
  const pillCert = (l) => (l.dc === null ? h('span', { class: 'pill gray' }, 'Sem certificado') : h('span', { class: 'pill ' + (l.dc < 0 ? 'red' : l.dc <= 30 ? 'amber' : 'green') }, l.dc < 0 ? 'Vencido' : `até ${curtoData(l.cert.validade)}`));
  const celsDe = (r) => [
    h('div', { class: 'rc', 'data-l': 'Certidões' }, pontos(r.cts)),
    h('div', { class: 'rc', 'data-l': 'Certificado' }, r.certNode),
    h('div', { class: 'rc', 'data-l': 'Captura' }, h('span', null, plural(r.notas, 'nota', 'notas')), h('small', null, r.capSub)),
    h('div', { class: 'rc', 'data-l': 'Sem entrada' }, r.semEnt ? h('span', { class: 'pill amber' }, plural(r.semEnt, 'nota', 'notas')) : h('span', { class: 'pill green' }, 'Em dia')),
    h('div', { class: 'rc', 'data-l': 'Ao Fiscal' }, r.pendInt ? h('span', { class: 'pill blue' }, `${r.pendInt} a integrar`) : h('span', { class: 'muted small' }, '—'))];
  const linha = (l, filial) => h('div', { class: 'rrow' + (filial ? ' rfil' : ''), role: 'button', tabindex: '0', onclick: () => abrirEmpresa(l.e.id, 'resumo'), onkeydown: (ev) => { if (ev.key === 'Enter') abrirEmpresa(l.e.id, 'resumo'); } },
    h('div', { class: 'rn' }, filial ? h('b', null, rotEst(l.e)) : h('b', null, nomeEmp(l.e)), h('small', null, `${filial ? '' : (ehMatriz(l.e) ? 'Matriz · ' : 'Filial · ')}${fmtCNPJ(l.e.cnpj)}`)),
    ...celsDe({ cts: l.cts, certNode: pillCert(l), notas: l.ns.length, capSub: l.ultCap ? 'última ' + new Date(l.ultCap).toLocaleDateString('pt-BR').slice(0, 5) : 'sem captura', semEnt: l.semEnt.length, pendInt: l.pendInt }),
    h('span', { class: 'rseta' }, '›'));
  // cabeçalho do grupo: o pior de cada certidão, quantos certificados vencidos e os totais
  const cabGrupo = (g, mostra) => {
    const ls = g.membros; const aberto = ab.tem(g.k) || ST.filtro === 'busca';
    const cts = ORDEM_CERTIDOES.map((t) => { const xs = ls.map((l) => l.cts.find((x) => x.t === t)); const pior = xs.sort((a, b) => ORD_ST[a.s.k] - ORD_ST[b.s.k])[0];
      const n = xs.filter((x) => x.s.k === pior.s.k).length; return { ...pior, s: { ...pior.s, txt: `${pior.s.txt}${n > 1 && pior.s.k !== 'ok' && !pior.c?.herdada ? ` (${n} estabelecimentos)` : ''}` } }; });
    const venc = ls.filter((l) => l.dc !== null && l.dc < 0).length; const v30 = ls.filter((l) => l.dc !== null && l.dc >= 0 && l.dc <= 30).length; const sem = ls.filter((l) => l.dc === null).length;
    const certNode = venc ? h('span', { class: 'pill red' }, `${venc} vencido${venc > 1 ? 's' : ''}`) : v30 ? h('span', { class: 'pill amber' }, `${v30} vencendo`) : sem === ls.length ? h('span', { class: 'pill gray' }, 'Sem certificado') : h('span', { class: 'pill green' }, 'Em dia');
    const alterna = () => { ab.alterna(g.k); desenha(); };
    return h('div', { class: 'rrow rgrp', role: 'button', tabindex: '0', 'aria-expanded': String(aberto), onclick: alterna, onkeydown: (ev) => { if (ev.key === 'Enter') alterna(); } },
      h('div', { class: 'rn' }, h('b', null, h('span', { class: 'gseta' + (aberto ? ' on' : '') }, '▸'), ' ', g.cab.razao), h('small', null, `${ls.length} estabelecimentos${mostra < ls.length ? ` · ${mostra} com alerta` : ''}`)),
      ...celsDe({ cts, certNode, notas: ls.reduce((t, l) => t + l.ns.length, 0), capSub: 'no grupo', semEnt: ls.reduce((t, l) => t + l.semEnt.length, 0), pendInt: ls.reduce((t, l) => t + l.pendInt, 0) }),
      h('span', { class: 'rseta' }, aberto ? '▾' : '›'));
  };
  function desenha() {
    const grs = agruparPorRaiz(linhas, (l) => l.e).map((g) => ({ ...g, alertas: g.membros.reduce((t, l) => t + l.alertas, 0) }))
      .filter((g) => ST.filtro === 'todas' || g.alertas > 0).sort((a, b) => b.alertas - a.alertas || a.cab.razao.localeCompare(b.cab.razao));
    const comAlerta = linhas.filter((l) => l.alertas > 0).length;
    const rows = [];
    for (const g of grs) {
      const vis = g.membros.filter((l) => ST.filtro === 'todas' || l.alertas > 0);
      if (g.membros.length === 1) { rows.push(linha(g.membros[0])); continue; }
      rows.push(cabGrupo(g, vis.length));
      if (ab.tem(g.k)) rows.push(...vis.sort((a, b) => b.alertas - a.alertas || String(a.e.cnpj).localeCompare(String(b.e.cnpj))).map((l) => linha(l, true)));
    }
    const seg = h('div', { class: 'seg', id: 'radar-filtro' }, h('button', { class: ST.filtro === 'alerta' ? 'on' : '', onclick: () => { ST.filtro = 'alerta'; desenha(); } }, `Com alerta (${comAlerta})`),
      h('button', { class: ST.filtro === 'todas' ? 'on' : '', onclick: () => { ST.filtro = 'todas'; desenha(); } }, `Todas (${linhas.length})`));
    // próximos vencimentos (30 dias): cada certidão uma vez; certificados por estabelecimento
    const prox = []; const ja = new Set();
    for (const l of linhas) {
      for (const x of l.cts) if (x.c && ['vencida', 'vence'].includes(x.s.k) && !ja.has(x.c.id)) { ja.add(x.c.id); const dono = emps.find((e) => e.id === x.c.empresa_id) || l.e; prox.push({ d: x.c.validade, t: `Certidão ${TIPOS_CERTIDAO[x.t].nome}`, e: dono, s: x.s, sub: TIPOS_CERTIDAO[x.t].raiz && emps.filter((e) => raiz8(e) === raiz8(dono)).length > 1 ? 'vale para a matriz e as filiais' : '' }); }
      if (l.dc !== null && l.dc <= 30) prox.push({ d: l.cert.validade, t: 'Certificado digital', e: l.e, s: { cor: l.dc < 0 ? 'red' : 'amber', txt: l.dc < 0 ? 'Vencido' : `Vence em ${l.dc} dia${l.dc === 1 ? '' : 's'}` } });
    }
    prox.sort((a, b) => String(a.d).localeCompare(String(b.d)));
    raiz.replaceChildren(
      cabecalho('Radar da carteira', `Certidões, certificados, notas capturadas e entradas · ${compLonga(S.comp)}`, [seletorComp ? seletorComp() : null,
        h('button', { class: 'btn ghost', id: 'radar-cert', onclick: () => irEsc('certidoes') }, icon('cert', 15), ' Certidões'), h('button', { class: 'btn primary', id: 'radar-captura', onclick: () => irEsc('captura') }, icon('baixar', 15), ' Captura de notas')]),
      semSql ? avisoSql() : null,
      h('div', { class: 'kp kp4' },
        kp('rk-certidoes', 'cert', tot.venc ? 'red' : tot.vence ? 'amber' : 'green', 'Certidões', String(tot.venc + tot.vence), tot.venc || tot.vence ? `${tot.venc} vencida(s) · ${tot.vence} vencendo em 15 dias` : 'Nenhuma vencendo', () => irEsc('certidoes')),
        kp('rk-certificados', 'cert', tot.certV ? 'red' : tot.cert30 ? 'amber' : 'green', 'Certificados digitais', String(tot.certV + tot.cert30), `${tot.certV} vencido(s) · ${tot.cert30} vencendo em 30 dias${tot.semCert ? ` · ${tot.semCert} sem certificado` : ''}`, () => irEsc('captura')),
        kp('rk-integrar', 'baixar', tot.pendInt ? 'blue' : 'green', 'Notas capturadas', String(tot.notas), tot.pendInt ? `${tot.pendInt} aguardando integrar com o Fiscal` : 'Todas integradas com o Fiscal', () => irEsc('captura')),
        kp('rk-entradas', 'doc', tot.semEnt ? 'amber' : 'green', 'NF-e sem entrada', String(tot.semEnt), 'Capturadas no mês e sem entrada no Controle de entradas', () => { ST.filtro = 'alerta'; desenha(); document.getElementById('radar-lista')?.scrollIntoView({ behavior: 'smooth' }); })),
      h('div', { class: 'two r radar2' },
        h('div', { class: 'card rlist', id: 'radar-lista' }, h('div', { class: 'ch2' }, h('h3', null, 'Empresas'), seg),
          h('div', { class: 'rhead' }, h('span', null, 'Empresa'), h('span', null, 'Certidões'), h('span', null, 'Certificado'), h('span', null, 'Captura'), h('span', null, 'Sem entrada'), h('span', null, 'Ao Fiscal'), h('span')),
          ...(rows.length ? rows : [h('div', { class: 'allok', style: { padding: '26px' } }, h('div', { class: 'big' }, '✓'), 'Nenhuma empresa com alerta.')])),
        h('div', { class: 'card rprox', id: 'radar-prox' }, h('div', { class: 'ch2' }, h('h3', null, 'Próximos vencimentos')),
          ...(prox.length ? [h('div', { class: 'rpxs' }, ...prox.slice(0, 12).map((p) => h('div', { class: 'rpx', role: 'button', tabindex: '0', onclick: () => abrirEmpresa(p.e.id, 'resumo') }, h('span', { class: 'rpd ' + p.s.cor }, curtoData(p.d).slice(0, 5)), h('div', null, h('b', null, p.t), h('small', null, nomeEmp(p.e) + (p.sub ? ' · ' + p.sub : ''))), h('span', { class: 'pill ' + p.s.cor }, p.s.txt))))]
            : [h('div', { class: 'allok', style: { padding: '22px' } }, h('div', { class: 'big' }, '✓'), 'Nada vencendo nos próximos 30 dias.')]))));
  }
  desenha();
  return raiz;
}

// ============================================================================ CERTIDÕES
/** tela de certidões: do escritório inteiro (emp = null) ou de uma empresa */
export async function viewCertidoes({ S, cabecalho, emp = null, abrirEmpresa, seletorComp }) {
  const emps = emp ? [emp] : S.empresas; const ids = emps.map((e) => e.id);
  const raiz = h('div', { class: 'vin', id: 'certidoes' });
  let lista = []; let erro = '';
  const todas = S.todasEmpresas || S.empresas; const abG = abertos('apura.cert.grupos'); let buscaG = '';
  const carregar = async () => { try { lista = await S.store.certidoes(idsDoGrupo(emps, todas)); erro = ''; } catch (e) { lista = []; erro = e.message; } };
  const inp = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, style: { display: 'none' }, onchange: () => { const fs = [...inp.files]; inp.value = ''; if (fs.length) processar(fs, inp._pre || {}); inp._pre = null; } });
  const enviar = (pre = {}) => { inp._pre = pre; inp.click(); };
  async function processar(files, pre) {
    toast(files.length > 1 ? `Lendo ${files.length} certidões…` : 'Lendo a certidão…');
    const L = await import('../fiscal/leitura.js');
    const todas = S.empresas;
    const itens = [];
    for (const f of files) {
      let info = { tipo: 'outra', situacao: '', cnpj: '', emissao: null, validade: null, numero: '' };
      try { info = lerCertidao(textoCorrido(await L.textoDoPdf(new Uint8Array(await f.arrayBuffer())))); } catch { /* PDF de imagem: o usuário preenche */ }
      let e = info.cnpj ? todas.find((x) => x.cnpj === info.cnpj) : null;
      if (!e && info.cnpj) { const gr = todas.filter((x) => String(x.cnpj).slice(0, 8) === info.cnpj.slice(0, 8)); e = gr.find(ehMatriz) || gr[0] || null; }
      if (!e && pre.empId) e = todas.find((x) => x.id === pre.empId);
      if (!e && emp) e = emp;
      if (info.tipo === 'outra' && pre.tipo) info.tipo = pre.tipo;
      itens.push({ f, info, empId: e?.id || '', achouPeloCnpj: !!(info.cnpj && e && String(e.cnpj).slice(0, 8) === info.cnpj.slice(0, 8)) });
    }
    revisar(itens);
  }
  function revisar(itens) {
    const opcEmp = (sel) => [h('option', { value: '' }, 'Escolha a empresa'), ...[...S.empresas].sort((a, b) => nomeEmp(a).localeCompare(nomeEmp(b))).map((e) => h('option', { value: e.id, selected: e.id === sel }, `${nomeEmp(e)} · ${fmtCNPJ(e.cnpj)}`))];
    const linhas = itens.map((it, i) => {
      const sE = h('select', { class: 'input', id: 'ct-emp-' + i, onchange: () => { it.empId = sE.value; sE.classList.remove('arqerr'); } }, ...opcEmp(it.empId));
      const fE = h('input', { class: 'input sm ctfil-busca', placeholder: 'Buscar empresa ou CNPJ', oninput: () => { const q = normNome(fE.value); const qd = soDigitos(fE.value);
        for (const o of sE.options) { if (!o.value) continue; o.hidden = !!q && !normNome(o.textContent).includes(q) && !(qd.length > 2 && soDigitos(o.textContent).includes(qd)); }
        const vis = [...sE.options].filter((o) => o.value && !o.hidden); if (vis.length === 1) { sE.value = vis[0].value; it.empId = sE.value; } } });
      const sT = h('select', { class: 'input', id: 'ct-tipo-' + i, onchange: () => { it.info.tipo = sT.value; } }, ...Object.entries(TIPOS_CERTIDAO).map(([k, t]) => h('option', { value: k, selected: k === it.info.tipo }, t.nome)));
      const iE = h('input', { class: 'input', type: 'date', value: it.info.emissao || '', onchange: () => { it.info.emissao = iE.value || null; } });
      const iV = h('input', { class: 'input', type: 'date', id: 'ct-val-' + i, value: it.info.validade || '', onchange: () => { it.info.validade = iV.value || null; iV.classList.remove('arqerr'); } });
      it.el = { sE, iV };
      return h('div', { class: 'ctrev' }, h('div', { class: 'ctrev-a' }, icon('doc', 16), h('div', null, h('b', null, it.f.name), h('small', { class: 'muted' }, [it.info.situacao, it.info.cnpj ? 'CNPJ ' + fmtCNPJ(it.info.cnpj) : 'CNPJ não encontrado no PDF', it.info.validade ? '' : 'validade não encontrada: preencha'].filter(Boolean).join(' · ')))),
        h('div', { class: 'ctrev-c' }, h('label', null, h('span', { class: 'lbl' }, 'Empresa'), fE, sE), h('label', null, h('span', { class: 'lbl' }, 'Certidão'), sT), h('label', null, h('span', { class: 'lbl' }, 'Emissão'), iE), h('label', null, h('span', { class: 'lbl' }, 'Válida até'), iV)));
    });
    const fechar = abrirModal(itens.length > 1 ? `Conferir ${itens.length} certidões` : 'Conferir a certidão', [h('p', { class: 'small muted' }, 'O apura. leu o PDF. Confira a empresa, o tipo e a validade antes de salvar.'), h('div', { class: 'ctrevs' }, ...linhas)],
      [['Salvar', async (ev) => {
        let falta = false;
        for (const it of itens) { if (!it.empId) { it.el.sE.classList.add('arqerr'); falta = true; } if (!it.info.validade) { it.el.iV.classList.add('arqerr'); falta = true; } }
        if (falta) { toast('Preencha a empresa e a validade de cada certidão.'); return; }
        const b = ev.currentTarget; b.disabled = true; b.textContent = 'Salvando…';
        try {
          for (const it of itens) {
            const caminho = await S.store.enviarPdfCertidao(it.empId, it.f);
            await S.store.salvarCertidao({ empresa_id: it.empId, tipo: it.info.tipo, orgao: TIPOS_CERTIDAO[it.info.tipo].orgao, situacao: it.info.situacao || '', numero: it.info.numero || '', emissao: it.info.emissao, validade: it.info.validade, arquivo: caminho, nome_arquivo: it.f.name, criado_nome: S.perfil?.chamar || S.perfil?.nome || '' });
          }
          fechar(); toast(itens.length > 1 ? `${itens.length} certidões salvas.` : 'Certidão salva.'); await carregar(); desenha();
        } catch (e) { b.disabled = false; b.textContent = 'Salvar'; toast(e.message); }
      }, 'primary']], true);
  }
  async function detalhe(c, e) {
    const s = statusCertidao(c);
    const fechar = abrirModal(`Certidão ${TIPOS_CERTIDAO[c.tipo]?.nome || ''}`, [
      h('div', { class: 'kv' }, h('span', null, 'Empresa'), h('b', null, nomeEmp(e))),
      h('div', { class: 'kv' }, h('span', null, 'Situação'), h('b', null, c.situacao || '—')),
      h('div', { class: 'kv' }, h('span', null, 'Emissão'), h('b', null, fmtData(c.emissao))),
      h('div', { class: 'kv' }, h('span', null, 'Válida até'), h('b', null, fmtData(c.validade), ' ', h('span', { class: 'pill ' + s.cor }, s.txt))),
      c.numero ? h('div', { class: 'kv' }, h('span', null, 'Código'), h('b', null, c.numero)) : null,
      h('div', { class: 'kv' }, h('span', null, 'Enviada por'), h('b', null, [c.criado_nome, c.criado_em ? new Date(c.criado_em).toLocaleDateString('pt-BR') : ''].filter(Boolean).join(' em ') || '—'))],
    [['Excluir', async () => { if (!(await confirmar({ titulo: 'Excluir a certidão?', texto: 'O PDF guardado também é apagado.', ok: 'Excluir', perigo: true }))) return; try { await S.store.excluirCertidao(c); fechar(); await carregar(); desenha(); toast('Certidão excluída.'); } catch (err) { toast(err.message); } }],
      ['Enviar nova', () => { fechar(); enviar({ empId: e.id, tipo: c.tipo }); }],
      ['Abrir PDF', async () => { try { const u = await S.store.linkCertidao(c.arquivo, c.nome_arquivo); window.open(u, '_blank', 'noopener'); } catch (err) { toast(err.message); } }, 'primary']]);
  }
  function desenha() {
    const ult = ultimasPorTipo(lista, todas);
    const dono = (c) => todas.find((x) => x.id === c.empresa_id);
    const cel = (e, t) => {
      const c = ult.get(e.id + '|' + t);
      if (!c) return h('button', { type: 'button', class: 'ctcel falta', 'data-l': TIPOS_CERTIDAO[t].nome, title: 'Enviar o PDF', onclick: () => enviar({ empId: e.id, tipo: t }) }, h('span', null, '+ Enviar'));
      const s = statusCertidao(c);
      return h('button', { type: 'button', class: 'ctcel ' + s.cor + (c.herdada ? ' herd' : ''), 'data-l': TIPOS_CERTIDAO[t].nome, title: c.herdada ? 'Vale para o CNPJ inteiro: enviada na matriz' : `${s.txt} · ${c.situacao || ''}`, onclick: () => detalhe(c, dono(c) || e) },
        h('b', null, curtoData(c.validade)), h('small', null, c.herdada ? 'da matriz' : s.k === 'ok' ? 'válida' : s.txt.toLowerCase()));
    };
    // contagem: cada certidão uma vez (a Federal e a Trabalhista do grupo não se multiplicam pelas filiais)
    const cont = { venc: 0, vence: 0, ok: 0, falta: 0 }; const vistas = new Set();
    for (const e of emps) for (const t of ORDEM_CERTIDOES) { const c = ult.get(e.id + '|' + t); if (!c) { cont.falta++; continue; } if (vistas.has(c.id)) continue; vistas.add(c.id); const k = statusCertidao(c).k; if (k === 'vencida') cont.venc++; else if (k === 'vence') cont.vence++; else cont.ok++; }
    const kp = (cls, t, v) => h('div', { class: 'ctk ' + cls }, h('small', null, t), h('b', null, String(v)));
    const linhaE = (e, filial) => h('div', { class: 'ctrow' + (filial ? ' ctfil' : '') },
      h('div', { class: 'ctn' }, emp || !abrirEmpresa ? h('b', null, filial ? rotEst(e) : nomeEmp(e)) : h('a', { onclick: () => abrirEmpresa(e.id, 'certidoesEmp') }, h('b', null, filial ? rotEst(e) : nomeEmp(e))), h('small', null, fmtCNPJ(e.cnpj))),
      ...ORDEM_CERTIDOES.map((t) => cel(e, t)));
    // cabeçalho do grupo: a certidão do CNPJ (Federal e Trabalhista) e, nas outras, quantas estão vencidas, vencendo ou faltando
    const resumoTipo = (g, t) => {
      if (TIPOS_CERTIDAO[t].raiz) return cel(g.cab, t);
      const st = g.membros.map((e) => { const c = ult.get(e.id + '|' + t); return c ? statusCertidao(c).k : 'falta'; });
      const n = (k) => st.filter((x) => x === k).length;
      const [cor, txt] = n('vencida') ? ['red', `${n('vencida')} vencida${n('vencida') > 1 ? 's' : ''}`] : n('vence') ? ['amber', `${n('vence')} vencendo`] : n('falta') === st.length ? ['falta', 'nenhuma'] : n('falta') ? ['gray', `${n('falta')} sem`] : ['green', 'todas válidas'];
      return h('div', { class: 'ctcel ' + cor + ' resumo', 'data-l': TIPOS_CERTIDAO[t].nome }, h('b', null, txt), h('small', null, `de ${st.length}`));
    };
    const cabG = (g) => { const aberto = abG.tem(g.k) || !!buscaG; const alterna = () => { abG.alterna(g.k); desenha(); };
      return h('div', { class: 'ctrow ctgrp', role: 'button', tabindex: '0', 'aria-expanded': String(aberto), onclick: (ev) => { if (!ev.target.closest('.ctcel:not(.resumo)')) alterna(); }, onkeydown: (ev) => { if (ev.key === 'Enter') alterna(); } },
        h('div', { class: 'ctn' }, h('b', null, h('span', { class: 'gseta' + (aberto ? ' on' : '') }, '▸'), ' ', g.cab.razao), h('small', null, `${g.membros.length} estabelecimentos`)), ...ORDEM_CERTIDOES.map((t) => resumoTipo(g, t))); };
    const q = normNome(buscaG); const qd = soDigitos(buscaG);
    const passa = (e) => !q || normNome(nomeEmp(e)).includes(q) || (qd.length > 2 && String(e.cnpj).includes(qd));
    const rows = [];
    if (emp) rows.push(linhaE(emp));
    else for (const g of agruparPorRaiz(emps).sort((a, b) => a.cab.razao.localeCompare(b.cab.razao))) {
      const vis = g.membros.filter(passa); if (!vis.length) continue;
      if (g.membros.length === 1) { rows.push(linhaE(g.membros[0])); continue; }
      rows.push(cabG(g));
      if (abG.tem(g.k) || buscaG) rows.push(...vis.map((e) => linhaE(e, true)));
    }
    const busca = emp ? null : h('div', { class: 'arqbusca fbusca ctbusca' }, icon('search', 16), h('input', { class: 'input', id: 'ct-busca', placeholder: 'Buscar empresa ou CNPJ', value: buscaG, oninput: (ev) => { buscaG = ev.target.value; const p = ev.target.selectionStart; desenha(); const n = document.getElementById('ct-busca'); if (n) { n.focus(); n.setSelectionRange(p, p); } } }));
    raiz.replaceChildren(
      cabecalho(emp ? 'Certidões' : 'Certidões da carteira', emp ? `${nomeEmp(emp)} · CNPJ ${fmtCNPJ(emp.cnpj)}` : 'Envie os PDFs: o apura. lê a validade e avisa antes de vencer', [
        h('button', { class: 'btn primary', id: 'ct-enviar', onclick: () => enviar(emp ? { empId: emp.id } : {}) }, icon('upload', 15), ' Enviar certidões (PDF)'), inp]),
      erro ? avisoSql(erro) : null,
      h('div', { class: 'ctks' }, kp('red', 'Vencidas', cont.venc), kp('amber', 'Vencem em 15 dias', cont.vence), kp('green', 'Válidas', cont.ok), kp('gray', 'Sem certidão', cont.falta)),
      busca,
      h('div', { class: 'card ctmat', id: 'ct-mat' },
        h('div', { class: 'ctrow cthead' }, h('span', null, 'Empresa'), ...ORDEM_CERTIDOES.map((t) => h('span', null, TIPOS_CERTIDAO[t].nome))),
        ...(rows.length ? rows : [h('div', { class: 'small muted', style: { padding: '16px 4px' } }, 'Nenhuma empresa encontrada.')])),
      h('p', { class: 'small muted', style: { marginTop: '10px' } }, 'A Federal (Receita/PGFN) e a Trabalhista (CNDT) valem para o CNPJ inteiro: enviada na matriz, vale para as filiais. A Estadual, a Municipal e a do FGTS são de cada estabelecimento. O aviso aparece 15 dias antes de vencer, nas pendências do Monitoramento.'));
  }
  await carregar(); desenha();
  return raiz;
}

// ============================================================================ FORNECEDORES
/** cadastro de fornecedores do escritório: o conteúdo (serve à tela do menu e à janela do Controle de entradas) */
export function painelFornecedores({ S, escopo, ids, aoMudar }) {
  const box = h('div', { class: 'fornp', id: 'forn-painel' }, h('div', { class: 'spin', style: { margin: '20px auto' } }));
  let lista = []; let usados = []; let erro = ''; let busca = '';
  const carregar = async () => {
    try { [lista, usados] = await Promise.all([S.store.fornecedores(escopo), S.store.fornecedoresArquivo(ids)]); erro = ''; } catch (e) { erro = e.message; lista = []; usados = []; }
  };
  const mask = (inp) => { inp.addEventListener('input', () => { const d = soDigitos(inp.value).slice(0, 14); inp.value = d.length === 14 ? fmtCNPJ(d) : d; inp.classList.remove('arqerr'); }); return inp; };
  // salva o nome com o CNPJ; se o CNPJ já existe, o nome entra como mais um nome do mesmo fornecedor ("juntar")
  async function salvarNome(nome, cnpjTxt, inpErr) {
    const cnpj = soDigitos(cnpjTxt);
    if (!nome.trim()) { toast('Informe o nome do fornecedor.'); return false; }
    if (!cnpjValido(cnpj)) { inpErr?.classList.add('arqerr'); toast('CNPJ inválido. Confira os 14 números.'); return false; }
    const ja = lista.find((f) => f.cnpj === cnpj);
    try {
      if (ja) { const ap = [...new Set([...(ja.apelidos || []), nome.trim()])]; await S.store.salvarFornecedor({ id: ja.id, escritorio_id: ja.escritorio_id || null, nome: ja.nome, cnpj, apelidos: ap }); toast(`“${nome.trim()}” juntado a ${ja.nome}.`); }
      else { await S.store.salvarFornecedor({ escritorio_id: escopo, nome: nome.trim(), cnpj, apelidos: [nome.trim()] }); toast('Fornecedor cadastrado.'); }
      await carregar(); desenha(); aoMudar?.(); return true;
    } catch (e) { toast(e.message); return false; }
  }
  async function juntar(nome, f) {
    try { await S.store.salvarFornecedor({ id: f.id, escritorio_id: f.escritorio_id || null, nome: f.nome, cnpj: f.cnpj, apelidos: [...new Set([...(f.apelidos || []), nome])] }); toast(`“${nome}” juntado a ${f.nome}.`); await carregar(); desenha(); aoMudar?.(); } catch (e) { toast(e.message); }
  }
  async function editar(f0) {
    const f = { ...f0, apelidos: [...(f0.apelidos || [])] };
    const n = h('input', { class: 'input', value: f.nome }); const c = mask(h('input', { class: 'input', value: fmtCNPJ(f.cnpj), inputmode: 'numeric' }));
    const fechar = abrirModal('Fornecedor', [h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Nome'), n), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'CNPJ'), c),
      (f.apelidos || []).length ? h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Nomes usados nas entradas'), h('div', { class: 'fchips' }, ...(f.apelidos || []).map((a) => h('span', { class: 'chip' }, a, h('button', { type: 'button', class: 'chx', title: 'Separar este nome', onclick: async (ev) => { ev.currentTarget.parentNode.remove(); f.apelidos = f.apelidos.filter((x) => x !== a); } }, '×'))))) : null],
    [['Excluir', async () => { if (!(await confirmar({ titulo: 'Excluir o fornecedor?', texto: 'As entradas continuam; só o cadastro (CNPJ) sai.', ok: 'Excluir', perigo: true }))) return; try { await S.store.excluirFornecedor(f.id); fechar(); await carregar(); desenha(); aoMudar?.(); } catch (e) { toast(e.message); } }],
      ['Salvar', async () => { const cn = soDigitos(c.value); if (!cnpjValido(cn)) { c.classList.add('arqerr'); toast('CNPJ inválido.'); return; } try { await S.store.salvarFornecedor({ id: f.id, escritorio_id: f.escritorio_id || null, nome: n.value.trim() || f.nome, cnpj: cn, apelidos: f.apelidos || [] }); fechar(); await carregar(); desenha(); aoMudar?.(); toast('Fornecedor salvo.'); } catch (e) { toast(e.message); } }, 'primary']]);
  }
  function desenha() {
    if (erro) { box.replaceChildren(avisoSql(erro)); return; }
    const q = normNome(busca); const qd = soDigitos(busca);
    const passa = (nome, cnpj = '') => !q || normNome(nome).includes(q) || (qd.length > 2 && String(cnpj).includes(qd));
    const semCad = nomesSemCadastro(usados, lista).filter((u) => passa(u.nome));
    const cads = lista.filter((f) => passa(f.nome, f.cnpj) || (f.apelidos || []).some((a) => passa(a)));
    const nNome = h('input', { class: 'input', id: 'forn-nome', placeholder: 'Nome do fornecedor' });
    const nCnpj = mask(h('input', { class: 'input', id: 'forn-cnpj', placeholder: 'CNPJ', inputmode: 'numeric' }));
    const novo = h('form', { class: 'fornnovo', onsubmit: async (ev) => { ev.preventDefault(); if (await salvarNome(nNome.value, nCnpj.value, nCnpj)) { nNome.value = ''; nCnpj.value = ''; } } },
      nNome, nCnpj, h('button', { class: 'btn primary', id: 'forn-cadastrar', type: 'submit' }, 'Cadastrar'));
    const linhaSem = (u, i) => {
      const c = mask(h('input', { class: 'input sm', id: 'forn-sem-' + i, placeholder: 'CNPJ', inputmode: 'numeric', onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); salvarNome(u.nome, c.value, c); } } }));
      const j = lista.length ? h('select', { class: 'input sm', title: 'Juntar com um fornecedor já cadastrado', onchange: (ev) => { const f = lista.find((x) => x.id === ev.target.value); if (f) juntar(u.nome, f); } }, h('option', { value: '' }, 'Juntar com…'), ...lista.map((f) => h('option', { value: f.id }, f.nome))) : null;
      return h('div', { class: 'frow fsem' }, h('div', { class: 'fn' }, h('b', null, u.nome), h('small', null, plural(u.n, 'entrada', 'entradas'))), c, h('button', { class: 'btn sm', onclick: () => salvarNome(u.nome, c.value, c) }, 'Salvar'), j);
    };
    const linhaCad = (f) => h('div', { class: 'frow', role: 'button', tabindex: '0', onclick: () => editar(f) }, h('div', { class: 'fn' }, h('b', null, f.nome), h('small', null, fmtCNPJ(f.cnpj))),
      h('div', { class: 'fchips' }, ...(f.apelidos || []).filter((a) => a !== f.nome).slice(0, 3).map((a) => h('span', { class: 'chip' }, a))), h('span', { class: 'rseta' }, '›'));
    box.replaceChildren(
      h('div', { class: 'card fcard' }, h('h3', null, 'Cadastrar fornecedor'), h('p', { class: 'small muted' }, 'Nome e CNPJ. Vale para o escritório inteiro e para as entradas já lançadas (o cruzamento com o SPED e a Captura usa o CNPJ).'), novo),
      h('div', { class: 'arqbusca fbusca' }, icon('search', 16), h('input', { class: 'input', id: 'forn-busca', placeholder: 'Buscar fornecedor ou CNPJ', value: busca, oninput: (ev) => { busca = ev.target.value; const p = ev.target.selectionStart; desenha(); const n = document.getElementById('forn-busca'); if (n) { n.focus(); n.setSelectionRange(p, p); } } })),
      h('div', { class: 'card fcard', id: 'forn-sem' }, h('div', { class: 'ch2' }, h('h3', null, `Usados nas entradas, sem CNPJ (${semCad.length})`)), h('p', { class: 'small muted' }, 'Complete o CNPJ ou junte com um fornecedor já cadastrado (nomes escritos de jeitos diferentes viram um só).'),
        ...(semCad.length ? semCad.slice(0, 80).map(linhaSem) : [h('div', { class: 'small muted', style: { padding: '10px 0' } }, 'Todos os fornecedores usados nas entradas já têm CNPJ. ✓')])),
      h('div', { class: 'card fcard', id: 'forn-cad' }, h('div', { class: 'ch2' }, h('h3', null, `Cadastrados (${cads.length})`)),
        ...(cads.length ? cads.map(linhaCad) : [h('div', { class: 'small muted', style: { padding: '10px 0' } }, 'Nenhum fornecedor cadastrado ainda.')])));
  }
  carregar().then(desenha);
  return box;
}
export function viewFornecedores({ S, cabecalho }) {
  // em "Geral" com mais de um escritório: escolher de qual escritório é o cadastro (cada escritório tem o seu)
  const escs = [...new Set(S.empresas.map((e) => e.meuEscritorio || null))];
  let escopo = escopoFornecedores(S);
  if (!S.escritorio && escs.length > 1 && !escs.includes(escopo)) escopo = escs[0];
  const raiz = h('div', { class: 'vin', id: 'fornecedores' });
  const nomeEsc = (id) => (id ? S.escritorios?.find((x) => x.id === id)?.nome || 'Escritório' : 'Sem escritório');
  const desenha = () => {
    const sel = !S.escritorio && escs.length > 1 ? h('select', { class: 'input', id: 'forn-esc', title: 'Cadastro de qual escritório', onchange: (ev) => { escopo = ev.target.value || null; desenha(); } },
      ...escs.map((id) => h('option', { value: id || '', selected: id === escopo }, nomeEsc(id)))) : null;
    const ids = S.empresas.filter((e) => (e.meuEscritorio || null) === (escopo || null) || S.escritorio).map((e) => e.id);
    raiz.replaceChildren(cabecalho('Fornecedores', sel ? 'Cada escritório tem o seu cadastro: nome e CNPJ' : 'Um cadastro só para o escritório inteiro: nome e CNPJ', [sel]), painelFornecedores({ S, escopo, ids }));
  };
  desenha();
  return raiz;
}
/** janela do Controle de entradas: "Cadastrar fornecedor" */
export function abrirFornecedores({ S, emp, ids, aoMudar }) {
  const escopo = escopoFornecedores(S, emp);
  const fechar = abrirModal('Fornecedores', [painelFornecedores({ S, escopo, ids, aoMudar })], [], true);
  return fechar;
}

// ============================================================================ RESUMO DA EMPRESA (Monitoramento)
export async function viewResumoMonit({ S, cabecalho, emp, irPara, irEsc, seletorComp }) {
  const e = emp;
  let certidoes = []; let semSql = false;
  const todasR = S.todasEmpresas || S.empresas;
  try { certidoes = await S.store.certidoes(idsDoGrupo([e], todasR)); } catch (er) { semSql = !!er.semSql; }
  const { ini, fim } = janelaEntradas(S.comp);
  const [caps, entradas, forn] = await Promise.all([S.store.capturadas([e.id], { competencia: S.comp }).catch(() => []), S.store.notasArquivo([e.id], { ini, fim }).catch(() => []), S.store.fornecedores(escopoFornecedores(S, e)).catch(() => [])]);
  const ult = ultimasPorTipo(certidoes, todasR);
  const mapa = mapaFornecedores(forn);
  const ns = caps.filter((n) => n.situacao !== 'cancelada' && n.tipo !== 'saida');
  const pend = ns.filter((n) => !n.integrado_em);
  const semEnt = ns.filter((n) => n.tipo === 'nfe' && situacaoEntrada({ numero: n.numero, cnpj: n.emit_cnpj, nome: n.emit_nome }, entradas.filter((x) => x.empresa_id === e.id), mapa).st !== 'ok');
  const [y, m] = S.comp.split('-').map(Number); const iniM = new Date(y, m - 1, 1).toISOString(), fimM = new Date(y, m, 1).toISOString();
  const entMes = entradas.filter((x) => x.entrada_em >= iniM && x.entrada_em < fimM).length;
  const cardCert = h('div', { class: 'card clic', id: 'mo-cert', onclick: () => irPara('certidoesEmp') }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Certidões'), h('div', { class: 'small muted' }, 'Federal, Estadual, Municipal, FGTS e Trabalhista'))),
    semSql ? h('div', { class: 'small muted' }, 'Rode o SQL da versão 1.29 (schema_v29.sql).') : h('div', { class: 'molist' }, ...ORDEM_CERTIDOES.map((t) => { const c = ult.get(e.id + '|' + t); const s = c ? statusCertidao(c) : { cor: 'gray', txt: 'Sem certidão' };
      return h('div', { class: 'moli' }, h('span', null, TIPOS_CERTIDAO[t].nome, c?.herdada ? h('small', { class: 'muted' }, ' · do CNPJ (matriz)') : null), h('span', { class: 'pill ' + s.cor }, c ? (s.k === 'ok' ? `até ${curtoData(c.validade)}` : s.txt) : s.txt)); })));
  const bInt = h('button', { class: 'btn primary sm', id: 'mo-integrar', disabled: !pend.length, onclick: async (ev) => {
    ev.stopPropagation(); bInt.disabled = true; bInt.textContent = 'Integrando…';
    try { const n = await S.store.integrarCapturadas(e.id, S.comp); toast(n ? `${plural(n, 'nota integrada', 'notas integradas')} ao Fiscal.` : 'Nada a integrar.'); irPara('resumo'); } catch (err) { toast(err.message); bInt.disabled = false; bInt.textContent = 'Integrar com o Fiscal'; }
  } }, pend.length ? `Integrar com o Fiscal (${pend.length})` : 'Tudo integrado ✓');
  const cardNotas = h('div', { class: 'card', id: 'mo-notas' }, h('div', { class: 'chead' }, h('div', null, h('h3', null, `Notas de ${compLonga(S.comp)}`), h('div', { class: 'small muted' }, 'Capturadas pelo certificado e entradas do mês'))),
    h('div', { class: 'molist' },
      h('div', { class: 'moli' }, h('span', null, 'Notas capturadas'), h('b', null, String(ns.length))),
      h('div', { class: 'moli' }, h('span', null, 'Integradas com o Fiscal'), h('b', null, `${ns.length - pend.length} de ${ns.length}`)),
      h('div', { class: 'moli' }, h('span', null, 'Entradas no mês (Controle de entradas)'), h('b', null, String(entMes))),
      h('div', { class: 'moli' }, h('span', null, 'NF-e capturadas sem entrada'), semEnt.length ? h('span', { class: 'pill amber' }, String(semEnt.length)) : h('span', { class: 'pill green' }, 'Nenhuma'))),
    h('div', { class: 'moacts' }, bInt, h('button', { class: 'btn ghost sm', onclick: () => irPara('arquivo') }, 'Controle de entradas')));
  const sem = semEnt.length ? h('div', { class: 'card', id: 'mo-sement' }, h('div', { class: 'ch2' }, h('h3', null, 'NF-e capturadas sem entrada'), h('small', { class: 'muted' }, 'Pelo número e pelo fornecedor (CNPJ do cadastro)')),
    h('div', { class: 'tcard' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'NF-e'), h('th', null, 'Fornecedor'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor'))),
      h('tbody', null, ...semEnt.slice(0, 30).map((n) => h('tr', null, h('td', null, String(Number(n.numero) || n.numero)), h('td', null, n.emit_nome || '—'), h('td', null, fmtData(n.emissao)), h('td', { class: 'r num' }, fmtMoeda(n.valor)))))))) : null;
  return h('div', { class: 'vin' },
    cabecalho(nomeEmp(e), `${ehMatriz(e) ? 'Matriz' : 'Filial'} · CNPJ ${fmtCNPJ(e.cnpj)} · Monitoramento`, [seletorComp ? seletorComp() : null, h('button', { class: 'btn ghost', onclick: () => irEsc('captura') }, icon('baixar', 15), ' Captura de notas')]),
    h('div', { class: 'two' }, cardCert, cardNotas),
    cartaoCapturaEmpresa({ S, emp: e, irEsc }), sem);
}
// pendências do Monitoramento: certidões vencidas ou vencendo em 15 dias
export function itensDeCertidoes(certidoes, emps, comp) {
  const out = []; const ult = ultimasPorTipo(certidoes || []);
  for (const c of ult.values()) {
    const e = emps.find((x) => x.id === c.empresa_id); if (!e || !c.validade) continue;
    const s = statusCertidao(c); if (!['vencida', 'vence'].includes(s.k)) continue;
    out.push({ tipo: 'certidao', id: 'ct|' + c.id, a: { titulo: `Certidão ${TIPOS_CERTIDAO[c.tipo]?.nome || ''}`.trim() }, emp: e, comp, venc: c.validade < hojeISO() ? c.validade : c.validade, titulo: s.k === 'vencida' ? `Certidão ${TIPOS_CERTIDAO[c.tipo]?.nome || ''} vencida` : `Certidão ${TIPOS_CERTIDAO[c.tipo]?.nome || ''} vence`, sub2: 'Emita a nova e envie o PDF em Certidões', acao: 'certidoes' });
  }
  return out;
}

// ============================================================================ CONTROLE DE ENTRADAS (menu do escritório)
// Atalho do menu: escolher a empresa (favoritas e últimas usadas em cima) ou continuar na última.
const ULT_K = 'apura.entradas.ult';
export function lembrarEmpresaEntradas(id) { try { const l = JSON.parse(localStorage.getItem(ULT_K) || '[]').filter((x) => x !== id); localStorage.setItem(ULT_K, JSON.stringify([id, ...l].slice(0, 8))); } catch { /* */ } }
export function viewEntradasEsc({ S, cabecalho, abrirEmpresa, lista }) {
  let ult = []; try { ult = JSON.parse(localStorage.getItem(ULT_K) || '[]'); } catch { /* */ }
  const ultima = ult.map((id) => S.empresas.find((e) => e.id === id)).find(Boolean);
  return h('div', { class: 'vin', id: 'entradas-esc' },
    cabecalho('Controle de entradas', 'Escolha a empresa para dar entrada nas notas que chegaram'),
    ultima ? h('button', { type: 'button', class: 'card entcont', id: 'ent-continuar', onclick: () => abrirEmpresa(ultima.id, 'arquivo') }, h('span', { class: 'entic big' }, icon('doc', 20)),
      h('span', { class: 'entn' }, h('small', null, 'Continuar na última empresa'), h('b', null, nomeEmp(ultima))), h('span', { class: 'btn primary sm' }, 'Abrir')) : null,
    lista);
}

// ============================================================================ NO FISCAL: as notas do mês (informação do Monitoramento)
/** cartão do Resumo da empresa no Fiscal: notas capturadas (integradas ou aguardando) e entradas do Controle de entradas */
export function cartaoNotasFiscal({ S, emp, irMonit }) {
  const box = h('div', { class: 'card capres', id: 'fi-notas' }, h('small', { class: 'muted' }, 'Notas do mês…'));
  const [y, m] = S.comp.split('-').map(Number); const ini = new Date(y, m - 1, 1).toISOString(), fim = new Date(y, m, 1).toISOString();
  Promise.all([S.store.capturadas([emp.id], { competencia: S.comp }).catch(() => []), S.store.notasArquivo([emp.id], { ini, fim }).catch(() => null)]).then(([caps, ents]) => {
    const ns = caps.filter((n) => n.situacao !== 'cancelada' && n.tipo !== 'saida');
    const integ = ns.filter((n) => n.integrado_em).length; const agu = ns.length - integ;
    const partes = [ns.length ? `${plural(integ, 'nota capturada no Fiscal', 'notas capturadas no Fiscal')}` : 'Nenhuma nota capturada', agu ? `${agu} aguardando integração` : '', ents ? `${plural(ents.length, 'entrada', 'entradas')} no Controle de entradas` : ''].filter(Boolean);
    box.replaceChildren(h('span', { class: 'capri' }, icon('doc', 16)),
      h('div', { class: 'capn' }, h('b', null, `Notas de ${compLonga(S.comp)}`), h('small', null, partes.join(' · '))),
      agu ? h('span', { class: 'pill blue' }, `${agu} a integrar`) : null,
      h('button', { class: 'btn ghost sm', id: 'fi-notas-monit', onclick: () => irMonit(emp.id) }, 'Abrir no Monitoramento'));
  });
  return box;
}
