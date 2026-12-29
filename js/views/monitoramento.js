// apura. — departamento Monitoramento: radar da carteira, certidões (PDF com vencimento),
// cadastro de fornecedores do escritório e o resumo de cada empresa.
// A Captura de notas e o Controle de entradas ficam neste departamento; as notas capturadas
// só chegam ao Fiscal depois do "Integrar com o Fiscal".
import { h, icon, toast, fmtData, fmtCNPJ, cnpjValido, compLonga, confirmar, soDigitos, fmtMoeda } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { TIPOS_CERTIDAO, ORDEM_CERTIDOES, lerCertidao, textoCorrido, statusCertidao, ultimasPorTipo } from '../fiscal/certidao.js';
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
export async function viewRadar({ S, cabecalho, abrirEmpresa, irEsc, seletorComp }) {
  const emps = S.empresas; const ids = emps.map((e) => e.id);
  let certidoes = []; let semSql = false;
  try { certidoes = await S.store.certidoes(ids); } catch (e) { semSql = !!e.semSql; }
  const { ini, fim } = janelaEntradas(S.comp);
  const [certs, caps, estados, entradas, forn] = await Promise.all([
    S.store.certificados(idsComMatriz(emps)).catch(() => []), S.store.capturadas(ids, { competencia: S.comp }).catch(() => []),
    S.store.capturaEstado(ids).catch(() => []), S.store.notasArquivo(ids, { ini, fim }).catch(() => []), S.store.fornecedores(escopoFornecedores(S)).catch(() => [])]);
  const mapa = mapaFornecedores(forn);
  const ult = ultimasPorTipo(certidoes);
  const linhas = emps.map((e) => {
    const cts = ORDEM_CERTIDOES.map((t) => { const c = ult.get(e.id + '|' + t); return { t, c, s: c ? statusCertidao(c) : { k: 'falta', cor: 'gray', txt: 'Falta' } }; });
    const cert = certEfetivo(certs, e, S.todasEmpresas || emps); const dc = cert ? dias(cert.validade) : null;
    const ns = caps.filter((n) => n.empresa_id === e.id && n.situacao !== 'cancelada');
    const nfe = ns.filter((n) => n.tipo === 'nfe');
    const ent = entradas.filter((x) => x.empresa_id === e.id);
    const semEnt = nfe.filter((n) => situacaoEntrada({ numero: n.numero, cnpj: n.emit_cnpj, nome: n.emit_nome }, ent, mapa).st !== 'ok');
    const pendInt = ns.filter((n) => !n.integrado_em && n.tipo !== 'saida').length;
    const ultCap = estados.filter((x) => x.empresa_id === e.id).map((x) => x.ultima).filter(Boolean).sort().pop() || ns.map((n) => n.criado_em).filter(Boolean).sort().pop();
    const alertas = cts.filter((x) => x.s.k === 'vencida').length * 3 + cts.filter((x) => x.s.k === 'vence').length * 2 + (dc !== null && dc < 0 ? 3 : dc !== null && dc <= 30 ? 2 : 0) + (semEnt.length ? 1 : 0) + (pendInt ? 1 : 0);
    return { e, cts, cert, dc, ns, nfe, semEnt, pendInt, ultCap, alertas };
  });
  const tot = {
    venc: linhas.reduce((t, l) => t + l.cts.filter((x) => x.s.k === 'vencida').length, 0), vence: linhas.reduce((t, l) => t + l.cts.filter((x) => x.s.k === 'vence').length, 0),
    falta: linhas.reduce((t, l) => t + l.cts.filter((x) => x.s.k === 'falta').length, 0),
    certV: linhas.filter((l) => l.dc !== null && l.dc < 0).length, cert30: linhas.filter((l) => l.dc !== null && l.dc >= 0 && l.dc <= 30).length, semCert: linhas.filter((l) => l.dc === null).length,
    notas: linhas.reduce((t, l) => t + l.ns.length, 0), pendInt: linhas.reduce((t, l) => t + l.pendInt, 0), semEnt: linhas.reduce((t, l) => t + l.semEnt.length, 0),
  };
  const ST = { filtro: 'alerta' };
  const raiz = h('div', { class: 'vin', id: 'radar' });
  const kp = (id, ic, cor, t, v, sub, ir) => h('div', { class: 'k3 clic', id, role: 'button', tabindex: '0', onclick: ir, onkeydown: (ev) => { if (ev.key === 'Enter') ir(); } },
    h('div', { class: 't' }, h('span', { class: 'ic ' + cor }, icon(ic, 15)), t), h('div', { class: 'v num' }, v), h('small', null, sub));
  const pontos = (l) => h('div', { class: 'rdots' }, ...l.cts.map((x) => h('span', { class: 'rdot ' + x.s.cor, title: `${TIPOS_CERTIDAO[x.t].nome}: ${x.c ? x.s.txt + ' · até ' + fmtData(x.c.validade) : 'sem certidão'}` }, TIPOS_CERTIDAO[x.t].curto.slice(0, x.t === 'fgts' ? 4 : 3))));
  function desenha() {
    const lst = [...linhas].filter((l) => ST.filtro === 'todas' || l.alertas > 0).sort((a, b) => b.alertas - a.alertas || nomeEmp(a.e).localeCompare(nomeEmp(b.e)));
    const comAlerta = linhas.filter((l) => l.alertas > 0).length;
    const seg = h('div', { class: 'seg', id: 'radar-filtro' }, h('button', { class: ST.filtro === 'alerta' ? 'on' : '', onclick: () => { ST.filtro = 'alerta'; desenha(); } }, `Com alerta (${comAlerta})`),
      h('button', { class: ST.filtro === 'todas' ? 'on' : '', onclick: () => { ST.filtro = 'todas'; desenha(); } }, `Todas (${linhas.length})`));
    const linha = (l) => h('div', { class: 'rrow', role: 'button', tabindex: '0', onclick: () => abrirEmpresa(l.e.id, 'resumo'), onkeydown: (ev) => { if (ev.key === 'Enter') abrirEmpresa(l.e.id, 'resumo'); } },
      h('div', { class: 'rn' }, h('b', null, nomeEmp(l.e)), h('small', null, `${ehMatriz(l.e) ? 'Matriz' : 'Filial'} · ${fmtCNPJ(l.e.cnpj)}`)),
      h('div', { class: 'rc', 'data-l': 'Certidões' }, pontos(l)),
      h('div', { class: 'rc', 'data-l': 'Certificado' }, l.dc === null ? h('span', { class: 'pill gray' }, 'Sem certificado') : h('span', { class: 'pill ' + (l.dc < 0 ? 'red' : l.dc <= 30 ? 'amber' : 'green') }, l.dc < 0 ? 'Vencido' : `até ${curtoData(l.cert.validade)}`)),
      h('div', { class: 'rc', 'data-l': 'Captura' }, h('span', null, plural(l.ns.length, 'nota', 'notas')), h('small', null, l.ultCap ? 'última ' + new Date(l.ultCap).toLocaleDateString('pt-BR').slice(0, 5) : 'sem captura')),
      h('div', { class: 'rc', 'data-l': 'Sem entrada' }, l.semEnt.length ? h('span', { class: 'pill amber' }, plural(l.semEnt.length, 'nota', 'notas')) : h('span', { class: 'pill green' }, 'Em dia')),
      h('div', { class: 'rc', 'data-l': 'Ao Fiscal' }, l.pendInt ? h('span', { class: 'pill blue' }, `${l.pendInt} a integrar`) : h('span', { class: 'muted small' }, '—')),
      h('span', { class: 'rseta' }, '›'));
    // próximos vencimentos (30 dias): certidões e certificados
    const prox = [];
    for (const l of linhas) {
      for (const x of l.cts) if (x.c && ['vencida', 'vence'].includes(x.s.k)) prox.push({ d: x.c.validade, t: `Certidão ${TIPOS_CERTIDAO[x.t].nome}`, e: l.e, s: x.s });
      if (l.dc !== null && l.dc <= 30) prox.push({ d: l.cert.validade, t: 'Certificado digital', e: l.e, s: { cor: l.dc < 0 ? 'red' : 'amber', txt: l.dc < 0 ? 'Vencido' : `Vence em ${l.dc} dia${l.dc === 1 ? '' : 's'}` } });
    }
    prox.sort((a, b) => String(a.d).localeCompare(String(b.d)));
    raiz.replaceChildren(
      cabecalho('Radar da carteira', `Certidões, certificados, notas capturadas e entradas · ${compLonga(S.comp)}`, [seletorComp ? seletorComp() : null,
        h('button', { class: 'btn ghost', id: 'radar-cert', onclick: () => irEsc('certidoes') }, icon('cert', 15), ' Certidões'), h('button', { class: 'btn primary', id: 'radar-captura', onclick: () => irEsc('captura') }, icon('baixar', 15), ' Captura de notas')]),
      semSql ? avisoSql() : null,
      h('div', { class: 'kp kp4' },
        kp('rk-certidoes', 'cert', tot.venc ? 'red' : tot.vence ? 'amber' : 'green', 'Certidões', String(tot.venc + tot.vence), tot.venc || tot.vence ? `${tot.venc} vencida(s) · ${tot.vence} vencendo em 15 dias` : `Nenhuma vencendo${tot.falta ? ` · ${tot.falta} sem enviar` : ''}`, () => irEsc('certidoes')),
        kp('rk-certificados', 'cert', tot.certV ? 'red' : tot.cert30 ? 'amber' : 'green', 'Certificados digitais', String(tot.certV + tot.cert30), `${tot.certV} vencido(s) · ${tot.cert30} vencendo em 30 dias${tot.semCert ? ` · ${tot.semCert} sem certificado` : ''}`, () => irEsc('captura')),
        kp('rk-integrar', 'baixar', tot.pendInt ? 'blue' : 'green', 'Notas capturadas', String(tot.notas), tot.pendInt ? `${tot.pendInt} aguardando integrar com o Fiscal` : 'Todas integradas com o Fiscal', () => irEsc('captura')),
        kp('rk-entradas', 'doc', tot.semEnt ? 'amber' : 'green', 'NF-e sem entrada', String(tot.semEnt), 'Capturadas no mês e sem entrada no Controle de entradas', () => { ST.filtro = 'alerta'; desenha(); document.getElementById('radar-lista')?.scrollIntoView({ behavior: 'smooth' }); })),
      h('div', { class: 'two r radar2' },
        h('div', { class: 'card rlist', id: 'radar-lista' }, h('div', { class: 'ch2' }, h('h3', null, 'Empresas'), seg),
          h('div', { class: 'rhead' }, h('span', null, 'Empresa'), h('span', null, 'Certidões'), h('span', null, 'Certificado'), h('span', null, 'Captura'), h('span', null, 'Sem entrada'), h('span', null, 'Ao Fiscal'), h('span')),
          ...(lst.length ? lst.map(linha) : [h('div', { class: 'allok', style: { padding: '26px' } }, h('div', { class: 'big' }, '✓'), 'Nenhuma empresa com alerta.')])),
        h('div', { class: 'card rprox', id: 'radar-prox' }, h('div', { class: 'ch2' }, h('h3', null, 'Próximos vencimentos')),
          ...(prox.length ? [h('div', { class: 'rpxs' }, ...prox.slice(0, 12).map((p) => h('div', { class: 'rpx', role: 'button', tabindex: '0', onclick: () => abrirEmpresa(p.e.id, 'resumo') }, h('span', { class: 'rpd ' + p.s.cor }, curtoData(p.d).slice(0, 5)), h('div', null, h('b', null, p.t), h('small', null, nomeEmp(p.e))), h('span', { class: 'pill ' + p.s.cor }, p.s.txt))))]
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
  const carregar = async () => { try { lista = await S.store.certidoes(ids); erro = ''; } catch (e) { lista = []; erro = e.message; } };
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
      const sE = h('select', { class: 'input', id: 'ct-emp-' + i, onchange: () => { it.empId = sE.value; } }, ...opcEmp(it.empId));
      const sT = h('select', { class: 'input', id: 'ct-tipo-' + i, onchange: () => { it.info.tipo = sT.value; } }, ...Object.entries(TIPOS_CERTIDAO).map(([k, t]) => h('option', { value: k, selected: k === it.info.tipo }, t.nome)));
      const iE = h('input', { class: 'input', type: 'date', value: it.info.emissao || '', onchange: () => { it.info.emissao = iE.value || null; } });
      const iV = h('input', { class: 'input', type: 'date', id: 'ct-val-' + i, value: it.info.validade || '', onchange: () => { it.info.validade = iV.value || null; iV.classList.remove('arqerr'); } });
      it.el = { sE, iV };
      return h('div', { class: 'ctrev' }, h('div', { class: 'ctrev-a' }, icon('doc', 16), h('div', null, h('b', null, it.f.name), h('small', { class: 'muted' }, [it.info.situacao, it.info.cnpj ? 'CNPJ ' + fmtCNPJ(it.info.cnpj) : 'CNPJ não encontrado no PDF', it.info.validade ? '' : 'validade não encontrada: preencha'].filter(Boolean).join(' · ')))),
        h('div', { class: 'ctrev-c' }, h('label', null, h('span', { class: 'lbl' }, 'Empresa'), sE), h('label', null, h('span', { class: 'lbl' }, 'Certidão'), sT), h('label', null, h('span', { class: 'lbl' }, 'Emissão'), iE), h('label', null, h('span', { class: 'lbl' }, 'Válida até'), iV)));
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
    const ult = ultimasPorTipo(lista);
    const cel = (e, t) => {
      const c = ult.get(e.id + '|' + t);
      if (!c) return h('button', { type: 'button', class: 'ctcel falta', 'data-l': TIPOS_CERTIDAO[t].nome, title: 'Enviar o PDF', onclick: () => enviar({ empId: e.id, tipo: t }) }, h('span', null, '+ Enviar'));
      const s = statusCertidao(c);
      return h('button', { type: 'button', class: 'ctcel ' + s.cor, 'data-l': TIPOS_CERTIDAO[t].nome, title: `${s.txt} · ${c.situacao || ''}`, onclick: () => detalhe(c, e) }, h('b', null, curtoData(c.validade)), h('small', null, s.k === 'ok' ? 'válida' : s.txt.toLowerCase()));
    };
    const cont = { venc: 0, vence: 0, ok: 0, falta: 0 };
    for (const e of emps) for (const t of ORDEM_CERTIDOES) { const c = ult.get(e.id + '|' + t); const k = c ? statusCertidao(c).k : 'falta'; if (k === 'vencida') cont.venc++; else if (k === 'vence') cont.vence++; else if (k === 'ok') cont.ok++; else cont.falta++; }
    const kp = (cls, t, v) => h('div', { class: 'ctk ' + cls }, h('small', null, t), h('b', null, String(v)));
    raiz.replaceChildren(
      cabecalho(emp ? 'Certidões' : 'Certidões da carteira', emp ? `${nomeEmp(emp)} · CNPJ ${fmtCNPJ(emp.cnpj)}` : 'Envie os PDFs: o apura. lê a validade e avisa antes de vencer', [
        h('button', { class: 'btn primary', id: 'ct-enviar', onclick: () => enviar(emp ? { empId: emp.id } : {}) }, icon('upload', 15), ' Enviar certidões (PDF)'), inp]),
      erro ? avisoSql(erro) : null,
      h('div', { class: 'ctks' }, kp('red', 'Vencidas', cont.venc), kp('amber', 'Vencem em 15 dias', cont.vence), kp('green', 'Válidas', cont.ok), kp('gray', 'Sem certidão', cont.falta)),
      h('div', { class: 'card ctmat', id: 'ct-mat' },
        h('div', { class: 'ctrow cthead' }, h('span', null, 'Empresa'), ...ORDEM_CERTIDOES.map((t) => h('span', null, TIPOS_CERTIDAO[t].nome))),
        ...[...emps].sort((a, b) => nomeEmp(a).localeCompare(nomeEmp(b))).map((e) => h('div', { class: 'ctrow' },
          h('div', { class: 'ctn' }, emp || !abrirEmpresa ? h('b', null, nomeEmp(e)) : h('a', { onclick: () => abrirEmpresa(e.id, 'certidoesEmp') }, h('b', null, nomeEmp(e))), h('small', null, fmtCNPJ(e.cnpj))),
          ...ORDEM_CERTIDOES.map((t) => cel(e, t))))),
      h('p', { class: 'small muted', style: { marginTop: '10px' } }, 'Federal (Receita/PGFN), Estadual (SEFAZ), Municipal (Prefeitura), FGTS (CRF da Caixa) e Trabalhista (CNDT). O aviso aparece 15 dias antes de vencer, nas pendências do Monitoramento.'));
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
  const escopo = escopoFornecedores(S);
  return h('div', { class: 'vin', id: 'fornecedores' }, cabecalho('Fornecedores', 'Um cadastro só para o escritório inteiro: nome e CNPJ'), painelFornecedores({ S, escopo, ids: S.empresas.map((e) => e.id) }));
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
  try { certidoes = await S.store.certidoes([e.id]); } catch (er) { semSql = !!er.semSql; }
  const { ini, fim } = janelaEntradas(S.comp);
  const [caps, entradas, forn] = await Promise.all([S.store.capturadas([e.id], { competencia: S.comp }).catch(() => []), S.store.notasArquivo([e.id], { ini, fim }).catch(() => []), S.store.fornecedores(escopoFornecedores(S, e)).catch(() => [])]);
  const ult = ultimasPorTipo(certidoes);
  const mapa = mapaFornecedores(forn);
  const ns = caps.filter((n) => n.situacao !== 'cancelada' && n.tipo !== 'saida');
  const pend = ns.filter((n) => !n.integrado_em);
  const semEnt = ns.filter((n) => n.tipo === 'nfe' && situacaoEntrada({ numero: n.numero, cnpj: n.emit_cnpj, nome: n.emit_nome }, entradas.filter((x) => x.empresa_id === e.id), mapa).st !== 'ok');
  const [y, m] = S.comp.split('-').map(Number); const iniM = new Date(y, m - 1, 1).toISOString(), fimM = new Date(y, m, 1).toISOString();
  const entMes = entradas.filter((x) => x.entrada_em >= iniM && x.entrada_em < fimM).length;
  const cardCert = h('div', { class: 'card clic', id: 'mo-cert', onclick: () => irPara('certidoesEmp') }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Certidões'), h('div', { class: 'small muted' }, 'Federal, Estadual, Municipal, FGTS e Trabalhista'))),
    semSql ? h('div', { class: 'small muted' }, 'Rode o SQL da versão 1.29 (schema_v29.sql).') : h('div', { class: 'molist' }, ...ORDEM_CERTIDOES.map((t) => { const c = ult.get(e.id + '|' + t); const s = c ? statusCertidao(c) : { cor: 'gray', txt: 'Sem certidão' };
      return h('div', { class: 'moli' }, h('span', null, TIPOS_CERTIDAO[t].nome), h('span', { class: 'pill ' + s.cor }, c ? (s.k === 'ok' ? `até ${curtoData(c.validade)}` : s.txt) : s.txt)); })));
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
export function viewEntradasEsc({ S, cabecalho, abrirEmpresa }) {
  let ult = []; try { ult = JSON.parse(localStorage.getItem(ULT_K) || '[]'); } catch { /* */ }
  const emps = S.empresas; const porId = new Map(emps.map((e) => [e.id, e]));
  const recentes = ult.map((id) => porId.get(id)).filter(Boolean);
  const fav = (e) => !!S.favoritos?.has(e.id);
  const ir = (e) => abrirEmpresa(e.id, 'arquivo');
  let busca = '';
  const lista = h('div', { class: 'entlist', id: 'ent-lista' });
  const linha = (e, extra = '') => h('button', { type: 'button', class: 'entrow', onclick: () => ir(e) },
    h('span', { class: 'entic' }, (e.razao || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()),
    h('span', { class: 'entn' }, h('b', null, nomeEmp(e)), h('small', null, `${ehMatriz(e) ? 'Matriz' : 'Filial'} · ${fmtCNPJ(e.cnpj)}`)),
    extra ? h('span', { class: 'pill gray' }, extra) : null, h('span', { class: 'rseta' }, '›'));
  function desenha() {
    const q = normNome(busca); const qd = soDigitos(busca);
    const passa = (e) => !q || normNome(nomeEmp(e)).includes(q) || (qd.length > 2 && String(e.cnpj).includes(qd));
    const ord = [...emps].filter(passa).sort((a, b) => (fav(b) - fav(a)) || (recentes.indexOf(a) === -1 ? 999 : recentes.indexOf(a)) - (recentes.indexOf(b) === -1 ? 999 : recentes.indexOf(b)) || nomeEmp(a).localeCompare(nomeEmp(b)));
    const mostra = ord.slice(0, 60);
    lista.replaceChildren(...(mostra.length ? mostra.map((e) => linha(e, fav(e) ? '★ favorita' : recentes.includes(e) ? 'usada há pouco' : '')) : [h('div', { class: 'small muted', style: { padding: '16px' } }, 'Nenhuma empresa encontrada.')]),
      ord.length > 60 ? h('div', { class: 'small muted', style: { padding: '10px 14px' } }, `+ ${ord.length - 60} empresa(s): digite para encontrar`) : null);
  }
  const inp = h('input', { class: 'input', id: 'ent-busca', placeholder: 'Buscar empresa ou CNPJ', autocomplete: 'off', oninput: (ev) => { busca = ev.target.value; desenha(); }, onkeydown: (ev) => { if (ev.key === 'Enter') lista.querySelector('.entrow')?.click(); } });
  desenha(); setTimeout(() => inp.focus(), 60);
  const ultima = recentes[0];
  return h('div', { class: 'vin', id: 'entradas-esc' },
    cabecalho('Controle de entradas', 'Escolha a empresa para dar entrada nas notas que chegaram'),
    ultima ? h('button', { type: 'button', class: 'card entcont', id: 'ent-continuar', onclick: () => ir(ultima) }, h('span', { class: 'entic big' }, icon('doc', 20)),
      h('span', { class: 'entn' }, h('small', null, 'Continuar na última empresa'), h('b', null, nomeEmp(ultima))), h('span', { class: 'btn primary sm' }, 'Abrir')) : null,
    h('div', { class: 'card entcard' }, h('div', { class: 'arqbusca fbusca' }, icon('search', 16), inp), lista));
}
