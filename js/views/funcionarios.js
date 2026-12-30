// apura. — DP · Funcionários: cadastro, importação (Ponto e planilha), férias com alerta e rescisão (para conferência)
import { h, icon, toast, fmtMoeda, fmtCNPJ, confirmar } from '../ui.js';
import { abrirModal, imprimir } from './fronteira.js';
import { periodosFerias, situacaoFerias, STATUS_FERIAS } from '../dp/ferias.js';
import { situacaoVigencia, pisoParaCargo } from '../dp/convencao.js';
import { calcularRescisao, TIPOS } from '../dp/rescisao.js';
import { dataBr, hojeIso, addDias, diasEntre } from '../dp/datas.js';
import { lerPlanilha, dataPlanilha, numPlanilha } from '../dp/planilha.js';
import { gerarXlsx, gerarXlsxCelulas, baixar } from '../fiscal/xlsx.js';
import { chaveFunc } from '../fiscal/ponto.js';
import { sugerirSexo } from '../dp/nomes.js';

const dig = (s) => String(s || '').replace(/\D/g, '');
const fmtCPF = (c) => { const d = dig(c); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : c || '—'; };
// LGPD: nas listas o CPF aparece mascarado; inteiro só na ficha do funcionário
const cpfMasc = (c) => { const d = dig(c); return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : ''; };
const cpfOk = (c) => { const d = dig(c); if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false; const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; }; return dv(9) === Number(d[9]) && dv(10) === Number(d[10]); };
const pill = (st) => { const [t, c] = STATUS_FERIAS[st] || ['—', 'gray']; return h('span', { class: 'pill ' + c }, t); };
const SIT = { ativo: ['Ativo', 'green'], afastado: ['Afastado', 'amber'], demitido: ['Demitido', 'gray'] };
const ESTADO = {};

export async function viewFuncionarios({ S, cabecalho }) {
  const store = S.store; const emp = S.empresa; const quem = S.perfil?.nome || 'Usuário';
  const F = ESTADO[emp.id] || (ESTADO[emp.id] = { aba: 'ativos', busca: '' });
  const raiz = h('div', { class: 'vin' });
  let lista = []; let erroTabela = ''; let pisos = []; let convPiso = null;
  async function carregar() {
    try { lista = await store.funcionarios(emp.id); erroTabela = ''; } catch (e) { lista = []; erroTabela = e.message; }
    // piso da convenção vigente (a mais recente com pisos informados)
    try { const cs = (await store.convencoes(emp.id)).filter((c) => (c.resumo?.pisos || []).length && ['ok', 'vence'].includes(situacaoVigencia(c).status)); convPiso = cs[0] || null; pisos = convPiso?.resumo?.pisos || []; } catch { pisos = []; convPiso = null; }
  }
  const hoje = hojeIso();

  // ------------------------------------------------------------------ tela
  async function desenha() {
    const ativos = lista.filter((f) => f.situacao !== 'demitido'); const dem = lista.filter((f) => f.situacao === 'demitido');
    const sit = new Map(ativos.map((f) => [f.id, situacaoFerias(f, hoje)]));
    const conta = (st) => ativos.filter((f) => sit.get(f.id).status === st).length;
    const pendRes = dem.filter((f) => f.rescisao?.resultado && !f.rescisao?.paga);
    const abaixo = new Map(); for (const f of ativos) { if (f.salarioRestrito || !Number(f.salario)) continue; const p = pisoParaCargo(pisos, f.cargo); if (p && Number(f.salario) < p.valor - 0.004) abaixo.set(f.id, p); }
    F.abaixo = abaixo;
    const k = (cls, rot, val, sub, aba) => h('div', { class: 'nfk ' + cls + ' clic', onclick: () => { F.aba = aba; desenha(); } }, h('small', null, rot), h('b', null, val), h('em', null, sub));
    const acoes = [
      h('button', { class: 'btn ghost', id: 'fu-ponto', onclick: importarPonto }, icon('clock', 14), ' Importar do Ponto'),
      h('button', { class: 'btn ghost', id: 'fu-planilha', onclick: () => inpPl.click() }, icon('baixar', 14), ' Importar planilha'),
      h('button', { class: 'btn primary', id: 'fu-novo', onclick: () => editar(null) }, '+ Cadastrar funcionário')];
    const inpPl = h('input', { type: 'file', accept: '.xls,.xlsx,.csv', style: { display: 'none' }, onchange: () => importarPlanilha(inpPl.files[0]) });
    const busca = h('input', { class: 'input', placeholder: 'Buscar por nome, CPF ou cargo', value: F.busca, style: { maxWidth: '280px' }, oninput: (e) => { F.busca = e.target.value; corpo.replaceChildren(telaAba()); } });
    const seg = h('div', { class: 'seg' }, ...[['ativos', `Ativos (${ativos.length})`], ['ferias', 'Férias'], ['demitidos', `Demitidos (${dem.length})`]].map(([a, t]) => h('button', { id: 'fu-aba-' + a, class: F.aba === a ? 'on' : '', onclick: () => { F.aba = a; desenha(); } }, t)));
    const corpo = h('div');
    function telaAba() {
      const q = F.busca.trim().toLowerCase(); const filtra = (l) => (q ? l.filter((f) => [f.nome, f.cpf, f.cargo, dig(f.cpf)].join(' ').toLowerCase().includes(q)) : l);
      if (F.aba === 'ferias') return telaFerias(filtra(ativos));
      if (F.aba === 'demitidos') return telaDemitidos(filtra(dem));
      return telaAtivos(filtra(ativos), sit);
    }
    corpo.replaceChildren(erroTabela ? h('div', { class: 'msg warn' }, h('b', null, 'Cadastro de funcionários indisponível. '), erroTabela) : telaAba());
    raiz.replaceChildren(
      cabecalho('Funcionários', `${emp.razao} · CNPJ ${fmtCNPJ(emp.cnpj)} · férias e rescisões`, acoes), inpPl,
      h('div', { class: 'nfks seis' },
        k('', 'Funcionários ativos', String(ativos.length), `${lista.length} no cadastro`, 'ativos'),
        k(conta('vencida') ? 'alerta' : 'ok', 'Férias vencidas', String(conta('vencida')), 'pagar em dobro (art. 137)', 'ferias'),
        k(conta('vence30') ? 'alerta' : '', 'Iniciar em até 30 dias', String(conta('vence30')), 'prazo para começar as férias', 'ferias'),
        k(conta('vence60') ? 'alerta' : '', 'Iniciar em até 60 dias', String(conta('vence60')), 'programe as férias', 'ferias'),
        k('', 'Demitidos', String(dem.length), 'com o cálculo da rescisão', 'demitidos'),
        k(pendRes.length ? 'alerta' : '', 'Rescisões a pagar', String(pendRes.length), pendRes.length ? `prazo mais próximo ${dataBr(pendRes.map((f) => f.rescisao.resultado.prazos[0].data).sort()[0])}` : 'nada pendente', 'demitidos')),
      abaixo.size ? h('div', { class: 'msg warn slim', id: 'fu-piso-aviso', style: { margin: '10px 0 0' } }, h('b', null, `${abaixo.size} funcionário(s) com salário abaixo do piso da convenção. `), `Piso pela ${convPiso?.tipo || 'convenção'} ${convPiso?.registro || ''} (vigente). Confira o cargo e o salário: ${[...abaixo.keys()].map((id) => lista.find((x) => x.id === id)?.nome).slice(0, 4).join(', ')}${abaixo.size > 4 ? '…' : ''}.`) : null,
      h('div', { class: 'ptbh', style: { margin: '4px 0 0' } }, busca, seg), corpo);
  }
  function telaAtivos(l, sit) {
    if (!l.length) return h('div', { class: 'card allok', style: { marginTop: '14px' } }, lista.length ? 'Nenhum funcionário encontrado.' : 'Nenhum funcionário cadastrado. Cadastre, importe dos cartões do Ponto ou de uma planilha.');
    const sel = F.sel || (F.sel = new Set());
    const cont = h('b', { id: 'fu-cont' }, `${sel.size} selecionado(s)`);
    const conta = () => { cont.textContent = `${sel.size} selecionado(s)`; };
    const marcar = (lst) => { sel.clear(); lst.forEach((f) => sel.add(f.id)); desenha(); };
    const sugerir = () => { F.sug = {}; sel.clear(); let fm = 0; let m = 0; let n = 0;
      for (const f of l.filter((x) => x.funcionaria == null)) { const s2 = sugerirSexo(f.nome); if (s2) F.sug[f.id] = s2; if (s2 === 'F') { sel.add(f.id); fm++; } else if (s2 === 'M') m++; else n++; }
      desenha(); toast(`Sugestão: ${fm} mulher(es) pré-selecionada(s), ${m} homem(ns), ${n} sem sugestão. Confira e clique em “Marcar selecionados”.`); };
    const lote = async (v) => {
      const ids = [...sel]; if (!ids.length) { toast('Selecione pelo menos um funcionário.'); return; }
      for (const f of lista.filter((x) => ids.includes(x.id))) await store.salvarFuncionario({ ...f, funcionaria: v }).catch((e) => toast(e.message));
      await store.registrar?.(emp.id, 'dp', 'Marcação em lote da regra dos domingos', { texto: `${ids.length} funcionário(s) como ${v ? 'mulher' : 'homem'}` }).catch(() => {});
      F.sel = new Set(); F.sug = {}; await carregar(); desenha(); toast(`${ids.length} funcionário(s) marcado(s) como ${v ? 'mulher (recebe domingos)' : 'homem'}. Vale para o ponto de todos os meses.`);
    };
    const dom = (f) => h('span', { class: 'pill ' + (f.funcionaria === true ? 'green' : f.funcionaria === false ? 'gray' : 'amber') }, f.funcionaria === true ? 'Mulher' : f.funcionaria === false ? 'Homem' : 'A marcar');
    return h('div', null,
      h('div', { class: 'ptlote' },
        h('button', { type: 'button', class: 'btn ghost sm', id: 'fu-sel-todos', onclick: () => marcar(l) }, 'Selecionar todos'),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'fu-sel-sem', onclick: () => marcar(l.filter((f) => f.funcionaria == null)) }, 'Selecionar sem marcação'),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'fu-sug', onclick: sugerir }, 'Sugerir pelo nome'),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: () => marcar([]) }, 'Limpar'),
        h('span', { style: { flex: 1 } }), cont,
        h('button', { type: 'button', class: 'btn primary sm', id: 'fu-lote-f', onclick: () => lote(true) }, 'Marcar selecionados: Mulher'),
        h('button', { type: 'button', class: 'btn ghost sm', id: 'fu-lote-m', onclick: () => lote(false) }, 'Marcar selecionados: Homem')),
      h('div', { class: 'tcard nftab', style: { marginTop: '8px' } }, h('table', { class: 'tbl res' },
      h('thead', null, h('tr', null, h('th', { style: { width: '34px' } }), h('th', null, 'Funcionário'), h('th', null, 'Admissão'), h('th', { class: 'r' }, 'Salário'), h('th', null, 'Domingos'), h('th', null, 'Férias'), h('th', null, 'Iniciar até'), h('th', null, 'Situação'), h('th'))),
      h('tbody', null, ...l.map((f) => { const s = sit.get(f.id); const p = s.periodo; const sug = F.sug?.[f.id];
        return h('tr', { class: 'clic' + (sel.has(f.id) ? ' selr' : ''), onclick: () => ficha(f) },
          h('td', { onclick: (e) => e.stopPropagation() }, h('input', { type: 'checkbox', checked: sel.has(f.id), onchange: (e) => { if (e.target.checked) sel.add(f.id); else sel.delete(f.id); e.target.closest('tr').classList.toggle('selr', e.target.checked); conta(); } })),
          h('td', null, h('b', null, f.nome), h('div', { class: 'small muted' }, [f.cargo, cpfMasc(f.cpf), sug ? `sugestão: ${sug === 'F' ? 'mulher' : 'homem'}` : ''].filter(Boolean).join(' · '))),
          h('td', { class: 'num' }, f.admissao ? dataBr(f.admissao) : h('span', { class: 'pill amber' }, 'Informar')), h('td', { class: 'r num' }, f.salarioRestrito ? h('span', { class: 'small muted', title: 'O responsável pelo DP restringiu os salários' }, 'restrito') : f.salario ? fmtMoeda(f.salario) : '—', F.abaixo?.get(f.id) ? h('div', null, h('span', { class: 'pill red', title: `Piso ${F.abaixo.get(f.id).cargo ? 'de ' + F.abaixo.get(f.id).cargo : 'da categoria'}: ${fmtMoeda(F.abaixo.get(f.id).valor)}` }, `abaixo do piso (${fmtMoeda(F.abaixo.get(f.id).valor)})`)) : null), h('td', null, dom(f)),
          h('td', null, f.admissao ? pill(s.status) : '—'), h('td', { class: 'num' }, p?.limiteInicio ? dataBr(p.limiteInicio) : p?.status === 'aquisicao' ? `aquisição ${p.avos}/12` : '—'),
          h('td', null, h('span', { class: 'pill ' + SIT[f.situacao || 'ativo'][1] }, SIT[f.situacao || 'ativo'][0])), h('td', { class: 'r' }, h('span', { class: 'small', style: { color: 'var(--b-d)' } }, 'Abrir ›'))); })))));
  }
  function telaFerias(l) {
    const linhas = [];
    for (const f of l) for (const p of periodosFerias(f, hoje)) if (p.status !== 'gozadas') linhas.push({ f, p });
    linhas.sort((a, b) => STATUS_FERIAS[a.p.status][2] - STATUS_FERIAS[b.p.status][2] || String(a.p.limiteInicio || a.p.aqFim).localeCompare(String(b.p.limiteInicio || b.p.aqFim)));
    if (!linhas.length) return h('div', { class: 'card allok', style: { marginTop: '14px' } }, 'Nenhum período de férias em aberto.');
    return h('div', null, h('div', { class: 'msg info slim', style: { marginTop: '12px' } }, 'As férias precisam terminar dentro do período concessivo (12 meses depois do aquisitivo). Fora do prazo, são pagas em dobro (CLT, art. 137). "Iniciar até" é o último dia para começar e não estourar o prazo.'),
      h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Período aquisitivo'), h('th', null, 'Concessivo até'), h('th', { class: 'r' }, 'Saldo'), h('th', null, 'Iniciar até'), h('th', null, 'Situação'), h('th'))),
        h('tbody', null, ...linhas.map(({ f, p }) => h('tr', null, h('td', null, h('b', null, f.nome), h('div', { class: 'small muted' }, f.cargo || '')), h('td', { class: 'num' }, `${dataBr(p.aqIni)} a ${dataBr(p.aqFim)}`),
          h('td', { class: 'num' }, dataBr(p.concFim)), h('td', { class: 'r num' }, p.status === 'aquisicao' ? `${p.avos}/12` : `${p.saldo} dias`), h('td', { class: 'num' }, p.limiteInicio ? dataBr(p.limiteInicio) : '—'), h('td', null, pill(p.status)),
          h('td', { class: 'r' }, p.status !== 'aquisicao' ? h('button', { class: 'btn ghost sm', onclick: () => registrarFerias(f, p) }, 'Registrar férias') : null)))))));
  }
  function telaDemitidos(l) {
    if (!l.length) return h('div', { class: 'card allok', style: { marginTop: '14px' } }, 'Nenhum funcionário demitido.');
    return h('div', { class: 'tcard nftab', style: { marginTop: '12px' } }, h('table', { class: 'tbl res' },
      h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Tipo'), h('th', null, 'Saída'), h('th', { class: 'r' }, 'Líquido'), h('th', { class: 'r' }, 'Multa FGTS'), h('th', null, 'Pagar até'), h('th', null, 'Pagamento'), h('th'))),
      h('tbody', null, ...l.map((f) => { const r = f.rescisao?.resultado; const pz = r?.prazos?.[0]?.data; const d = pz ? diasEntre(hoje, pz) : null;
        return h('tr', { class: 'clic', onclick: () => (r ? verRescisao(f) : ficha(f)) }, h('td', null, h('b', null, f.nome), h('div', { class: 'small muted' }, f.cargo || '')), h('td', { class: 'small' }, r?.tipoNome || '—'), h('td', { class: 'num' }, dataBr(f.demissao)),
          h('td', { class: 'r num' }, r ? fmtMoeda(r.totais.liquido) : '—'), h('td', { class: 'r num' }, r?.fgts?.multa ? fmtMoeda(r.fgts.multa) : '—'), h('td', { class: 'num' }, pz ? dataBr(pz) : '—'),
          h('td', null, f.rescisao?.paga ? h('span', { class: 'pill green' }, 'Paga') : d === null ? '—' : h('span', { class: 'pill ' + (d < 0 ? 'red' : d <= 3 ? 'red' : 'amber') }, d < 0 ? `Atrasada ${-d} dia(s)` : d === 0 ? 'Vence hoje' : `Faltam ${d} dia(s)`)),
          h('td', { class: 'r' }, h('span', { class: 'small', style: { color: 'var(--b-d)' } }, 'Ver rescisão ›'))); }))));
  }

  // ------------------------------------------------------------------ ficha
  function ficha(f) {
    const per = periodosFerias(f, f.situacao === 'demitido' && f.demissao ? f.demissao : hoje);
    const lin = (r, v) => h('div', { class: 'nfl' }, h('span', null, r), h('b', null, v || '—'));
    const fechar = abrirModal(f.nome, [
      h('div', { class: 'nfgrid' },
        h('div', { class: 'nfb' }, h('h4', null, 'Identificação'), lin('CPF', fmtCPF(f.cpf)), lin('Nº folha', f.folha), lin('Cargo', f.cargo), lin('Departamento', f.depto), lin('Admissão', f.admissao ? dataBr(f.admissao) : ''), lin('Salário', f.salarioRestrito ? 'Restrito pelo responsável do DP' : f.salario ? fmtMoeda(f.salario) : ''), lin('Jornada', f.jornada),
          lin('Regra dos domingos (ponto)', f.funcionaria === true ? 'Recebe (funcionária)' : f.funcionaria === false ? 'Não recebe' : 'A marcar'), lin('Situação', SIT[f.situacao || 'ativo'][0] + (f.demissao ? ' em ' + dataBr(f.demissao) : ''))),
        h('div', { class: 'nfb' }, h('h4', null, 'Férias'), !f.admissao ? h('div', { class: 'small muted' }, 'Informe a admissão para calcular as férias.') : h('div', null,
          per.some((p) => p.status === 'semhist') ? h('div', { class: 'msg info slim', id: 'fu-semhist' }, h('b', null, 'Histórico de férias não informado. '), 'Os períodos antigos sem férias lançadas não contam como vencidos (podem ter sido gozados antes do apura.). Lance as férias já gozadas ou ', h('a', { id: 'fu-histok', onclick: () => histCompleto(f, fechar) }, 'marque o histórico como completo'), '.') : null,
          ...per.slice().reverse().map((p) => h('div', { class: 'ptdec' }, h('div', null, h('b', null, `${dataBr(p.aqIni)} a ${dataBr(p.aqFim)}`), h('small', { class: 'muted' }, p.status === 'aquisicao' ? `Em aquisição · ${p.avos}/12` : `Saldo ${p.saldo} de ${p.direito} dias · concessivo até ${dataBr(p.concFim)}${p.limiteInicio ? ' · iniciar até ' + dataBr(p.limiteInicio) : ''}`),
            ...p.gozos.map((g) => h('small', null, `Gozou ${g.dias} dia(s) a partir de ${dataBr(g.ini)}${g.abono ? ` + ${g.abono} vendido(s)` : ''} `, h('a', { onclick: () => removerFerias(f, g, fechar) }, 'remover')))), pill(p.status)))))),
      f.rescisao?.resultado ? h('div', { class: 'nfb' }, h('h4', null, 'Rescisão'), lin('Tipo', f.rescisao.resultado.tipoNome), lin('Líquido a pagar', f.rescisao.protegida ? 'Restrito pelo responsável do DP' : fmtMoeda(f.rescisao.resultado.totais?.liquido)), lin('Pagar até', dataBr(f.rescisao.resultado.prazos[0].data)), lin('Calculada por', `${f.rescisao.quem || ''} · ${f.rescisao.em ? new Date(f.rescisao.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}`)) : null],
    [['Excluir', () => excluir(f, fechar)], ['Editar', () => { fechar(); editar(f); }],
      ...(f.situacao !== 'demitido' ? [['Registrar férias', () => { fechar(); registrarFerias(f); }], ['Informar demissão', () => { fechar(); demitir(f); }, 'primary']] : [['Ver rescisão', () => { fechar(); verRescisao(f); }, 'primary']])], true);
  }

  async function histCompleto(f, fechar) {
    if (!(await confirmar({ titulo: 'Histórico de férias completo?', texto: `Confirma que todas as férias já gozadas por ${f.nome} estão lançadas? A partir daqui, período sem férias conta como vencido (pagamento em dobro).`, ok: 'Confirmar' }))) return;
    try { await store.salvarFuncionario({ ...f, dados: { ...(f.dados || {}), feriasHistoricoCompleto: true } }); await store.registrar?.(emp.id, 'dp', 'Histórico de férias marcado como completo', { texto: f.nome }).catch(() => {}); fechar(); await carregar(); desenha(); toast('Histórico marcado como completo.'); } catch (e) { toast(e.message); }
  }
  // ------------------------------------------------------------------ cadastro
  function campo(rot, el, dica) { return h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot), el, dica ? h('small', { class: 'muted' }, dica) : null); }
  function editar(f) {
    const v = f || { situacao: 'ativo' };
    const I = (k, extra = {}) => h('input', { class: 'input', value: v[k] ?? '', ...extra });
    const nome = I('nome'); const cpf = I('cpf', { value: v.cpf ? fmtCPF(v.cpf) : '', placeholder: '000.000.000-00' }); const folha = I('folha'); const cargo = I('cargo'); const depto = I('depto');
    const adm = I('admissao', { type: 'date' }); const sal = I('salario', { value: v.salario ? String(v.salario).replace('.', ',') : '', placeholder: v.salarioRestrito ? 'restrito pelo responsável do DP' : '0,00', inputmode: 'decimal', disabled: !!v.salarioRestrito }); const jor = I('jornada', { placeholder: 'Ex.: 44h semanais · 6x1' });
    const fem = h('select', { class: 'input' }, ...[['', 'A marcar'], ['true', 'Mulher · recebe domingos'], ['false', 'Homem · não recebe domingos']].map(([x, t]) => h('option', { value: x, selected: String(v.funcionaria ?? '') === x }, t)));
    const sit = h('select', { class: 'input' }, ...[['ativo', 'Ativo'], ['afastado', 'Afastado']].map(([x, t]) => h('option', { value: x, selected: v.situacao === x }, t)));
    const fechar = abrirModal(f ? 'Editar funcionário' : 'Cadastrar funcionário', [h('div', { class: 'fgrid2' },
      campo('Nome completo', nome), campo('CPF', cpf), campo('Cargo', cargo), campo('Departamento', depto), campo('Admissão', adm), campo('Salário (R$)', sal), campo('Nº folha', folha), campo('Jornada', jor),
      campo('Regra dos domingos (ponto)', fem), ...(v.situacao !== 'demitido' ? [campo('Situação', sit)] : []))],
    [['Salvar', async () => {
      if (!nome.value.trim()) { toast('Informe o nome.'); return; }
      // admissão: campos que a folha e o eSocial exigem
      if (!f) { const falta = [!dig(cpf.value) && 'CPF', !cargo.value.trim() && 'cargo', !adm.value && 'admissão'].filter(Boolean);
        if (falta.length) { toast(`Para admitir, informe: ${falta.join(', ')}.`); return; } }
      if (cpf.value.trim() && !cpfOk(cpf.value)) { toast('CPF inválido. Confira os números.'); return; }
      const novo = { ...(f || {}), empresa_id: emp.id, nome: nome.value.trim().toUpperCase(), cpf: dig(cpf.value), folha: folha.value.trim(), cargo: cargo.value.trim().toUpperCase(), depto: depto.value.trim().toUpperCase(),
        admissao: adm.value || null, salario: numPlanilha(sal.value), jornada: jor.value.trim(), funcionaria: fem.value === '' ? null : fem.value === 'true', situacao: v.situacao === 'demitido' ? 'demitido' : sit.value };
      try { await store.salvarFuncionario(novo); await store.registrar?.(emp.id, 'dp', f ? 'Funcionário alterado' : 'Funcionário cadastrado', { texto: novo.nome }).catch(() => {}); fechar(); toast('Salvo.'); await carregar(); desenha(); } catch (e) { toast(e.message); }
    }, 'primary']]);
    nome.focus();
  }
  async function excluir(f, fecharFicha) {
    if (!(await confirmar({ titulo: `Excluir ${f.nome}?`, texto: 'Apaga o cadastro, as férias registradas e o cálculo da rescisão. Não dá para desfazer.', ok: 'Excluir' }))) return;
    try { await store.excluirFuncionario(f.id); await store.registrar?.(emp.id, 'dp', 'Funcionário excluído', { texto: f.nome }).catch(() => {}); fecharFicha?.(); await carregar(); desenha(); toast('Excluído.'); } catch (e) { toast(e.message); }
  }

  // ------------------------------------------------------------------ importações
  async function importarPonto() {
    const regs = await store.modulosFeitos(emp.id, 'ponto').catch(() => []);
    const porChave = new Map();
    for (const r of regs.slice().reverse()) for (const c of r.dados?.cartoes || []) porChave.set(chaveFunc(c), c); // o mais recente prevalece
    if (!porChave.size) { toast('Nenhum cartão de ponto importado nesta empresa ainda.'); return; }
    const cad = (await store.modulosFeitos(emp.id, 'ponto_cadastro').catch(() => []))[0]?.dados?.funcionarias || {};
    let novos = 0; let atual = 0;
    for (const [k, c] of porChave) {
      const ex = lista.find((f) => (c.cpf && f.cpf === dig(c.cpf)) || (!c.cpf && f.nome === c.nome));
      const base = { empresa_id: emp.id, nome: c.nome, cpf: dig(c.cpf), folha: c.folha || '', cargo: c.funcao || '', depto: c.depto || '', admissao: c.admissao || null };
      try {
        if (!ex) { await store.salvarFuncionario({ ...base, funcionaria: cad[k] ?? null, situacao: 'ativo', ferias: [], dados: {} }); novos++; }
        else { const up = { id: ex.id }; for (const kk of ['folha', 'cargo', 'depto', 'admissao']) if (!ex[kk] && base[kk]) up[kk] = base[kk]; if (ex.funcionaria == null && cad[k] != null) up.funcionaria = cad[k]; if (Object.keys(up).length > 1) { await store.salvarFuncionario({ ...ex, ...up }); atual++; } }
      } catch (e) { toast(e.message); return; }
    }
    await store.registrar?.(emp.id, 'dp', 'Funcionários importados do Ponto', { texto: `${novos} novo(s), ${atual} atualizado(s)` }).catch(() => {});
    await carregar(); desenha();
    toast(`${novos} funcionário(s) novo(s) e ${atual} atualizado(s). Confira o salário de cada um.`);
  }
  async function importarPlanilha(file) {
    if (!file) return;
    try {
      const l = await lerPlanilha(file);
      const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
      const iCab = l.findIndex((r) => r.some((c) => norm(c) === 'nome'));
      if (iCab < 0) { toast('Não achei a coluna "Nome". Use o modelo da planilha.'); return; }
      const cab = l[iCab].map(norm); const col = (...n) => cab.findIndex((c) => n.includes(c));
      const C = { nome: col('nome', 'funcionario'), cpf: col('cpf'), cargo: col('cargo', 'funcao'), depto: col('departamento', 'depto', 'setor'), adm: col('admissao', 'dataadmissao'), sal: col('salario', 'salariobase'), folha: col('nfolha', 'folha', 'matricula', 'numerofolha'), jor: col('jornada'), sexo: col('sexo', 'genero') };
      let novos = 0; let atual = 0; const erros = [];
      for (const r of l.slice(iCab + 1)) {
        const nome = String(r[C.nome] || '').trim().toUpperCase(); if (!nome) continue;
        const cpf = C.cpf >= 0 ? dig(r[C.cpf]) : '';
        if (cpf && !cpfOk(cpf)) { erros.push(`${nome}: CPF inválido`); continue; }
        const sx = C.sexo >= 0 ? norm(r[C.sexo]) : '';
        const dados = { empresa_id: emp.id, nome, cpf, cargo: C.cargo >= 0 ? String(r[C.cargo] || '').trim().toUpperCase() : '', depto: C.depto >= 0 ? String(r[C.depto] || '').trim().toUpperCase() : '', admissao: C.adm >= 0 ? dataPlanilha(r[C.adm]) || null : null,
          salario: C.sal >= 0 ? numPlanilha(r[C.sal]) : 0, folha: C.folha >= 0 ? String(r[C.folha] || '').trim() : '', jornada: C.jor >= 0 ? String(r[C.jor] || '').trim() : '' };
        if (sx) dados.funcionaria = /^(f|feminino|mulher)/.test(sx) ? true : /^(m|masculino|homem)/.test(sx) ? false : null;
        const ex = lista.find((f) => (cpf && f.cpf === cpf) || (!cpf && f.nome === nome));
        try {
          if (ex) { const up = { ...ex }; for (const [kk, vv] of Object.entries(dados)) if (vv !== '' && vv !== null && vv !== 0) up[kk] = vv; await store.salvarFuncionario(up); atual++; }
          else { await store.salvarFuncionario({ ...dados, situacao: 'ativo', ferias: [], dados: {} }); novos++; }
        } catch (e) { erros.push(`${nome}: ${e.message}`); }
      }
      await store.registrar?.(emp.id, 'dp', 'Funcionários importados da planilha', { texto: `${file.name}: ${novos} novo(s), ${atual} atualizado(s)` }).catch(() => {});
      await carregar(); desenha();
      if (erros.length) abrirModal('Importação da planilha', [h('p', null, `${novos} novo(s) e ${atual} atualizado(s). Linhas não importadas:`), ...erros.map((x) => h('div', { class: 'small' }, '• ' + x))]);
      else toast(`${novos} funcionário(s) novo(s) e ${atual} atualizado(s).`);
    } catch (e) { toast('Não foi possível ler a planilha: ' + e.message); }
  }

  // ------------------------------------------------------------------ férias
  function registrarFerias(f, p0) {
    const per = periodosFerias(f, hoje).filter((p) => p.saldo > 0);
    if (!f.admissao) { toast('Informe a admissão no cadastro para registrar férias.'); return; }
    if (!per.length) { toast('Sem saldo de férias para registrar.'); return; }
    const selP = h('select', { class: 'input' }, ...per.map((p) => h('option', { value: p.n, selected: p0 ? p.n === p0.n : false }, `${dataBr(p.aqIni)} a ${dataBr(p.aqFim)} · saldo ${p.saldo} dias${p.completo ? '' : ' (antecipação)'}`)));
    const ini = h('input', { class: 'input', type: 'date', value: addDias(hoje, 30) });
    const dias = h('input', { class: 'input', type: 'number', min: 5, max: 30, value: 30 });
    const abono = h('input', { class: 'input', type: 'number', min: 0, max: 10, value: 0 });
    const info = h('div', { class: 'small muted' });
    const atualiza = () => { const p = per.find((x) => String(x.n) === selP.value); const d = Number(dias.value || 0); const fim = ini.value ? addDias(ini.value, d - 1) : '';
      info.textContent = fim ? `Férias de ${dataBr(ini.value)} a ${dataBr(fim)} · retorno em ${dataBr(addDias(fim, 1))}. Pagamento até ${dataBr(addDias(ini.value, -2))} (CLT, art. 145).${p && fim > p.concFim ? ' Atenção: termina depois do concessivo — dobro (art. 137).' : ''}` : ''; };
    [selP, ini, dias].forEach((x) => x.addEventListener('input', atualiza)); atualiza();
    const fechar = abrirModal(`Registrar férias · ${f.nome}`, [h('div', { class: 'fgrid2' }, campo('Período aquisitivo', selP), campo('Início', ini), campo('Dias de gozo', dias, 'Mínimo 5; um período precisa ter 14 ou mais (art. 134, § 1º)'), campo('Dias vendidos (abono)', abono, 'Até 1/3 (art. 143)')), info],
      [['Registrar', async () => {
        const p = per.find((x) => String(x.n) === selP.value); const d = Number(dias.value || 0); const a = Number(abono.value || 0);
        if (!ini.value) { toast('Informe o início.'); return; }
        if (d < 5) { toast('O mínimo é 5 dias (CLT, art. 134, § 1º).'); return; }
        if (a > 10) { toast('O abono é de no máximo 10 dias (1/3).'); return; }
        if (d + a > p.saldo) { toast(`O período tem ${p.saldo} dia(s) de saldo.`); return; }
        const novo = { ...f, ferias: [...(f.ferias || []), { ini: ini.value, dias: d, abono: a, periodo: p.n, quem, em: new Date().toISOString() }] };
        try { await store.salvarFuncionario(novo); await store.registrar?.(emp.id, 'dp', 'Férias registradas', { texto: `${f.nome}: ${d} dia(s) a partir de ${dataBr(ini.value)}` }).catch(() => {}); fechar(); toast('Férias registradas.'); await carregar(); desenha(); } catch (e) { toast(e.message); }
      }, 'primary']]);
  }
  async function removerFerias(f, g, fecharFicha) {
    if (!(await confirmar({ titulo: 'Remover estas férias?', texto: `${g.dias} dia(s) a partir de ${dataBr(g.ini)}.`, ok: 'Remover' }))) return;
    await store.salvarFuncionario({ ...f, ferias: (f.ferias || []).filter((x) => x !== g && !(x.ini === g.ini && x.dias === g.dias && x.periodo === g.periodo)) });
    fecharFicha?.(); await carregar(); desenha(); toast('Removidas.');
  }

  // ------------------------------------------------------------------ demissão e rescisão
  function demitir(f) {
    if (!f.admissao) { toast('Informe a admissão no cadastro antes de calcular a rescisão.'); return; }
    const tipo = h('select', { class: 'input', id: 'rs-tipo' }, ...Object.entries(TIPOS).map(([k, t]) => h('option', { value: k }, t.nome)));
    const saida = h('input', { class: 'input', type: 'date', id: 'rs-saida', value: hoje });
    const modo = h('select', { class: 'input', id: 'rs-modo' });
    const sal = h('input', { class: 'input', id: 'rs-sal', value: f.salario ? String(f.salario).replace('.', ',') : '', inputmode: 'decimal', placeholder: '0,00' });
    const varr = h('input', { class: 'input', id: 'rs-var', value: '', inputmode: 'decimal', placeholder: '0,00' });
    const deps = h('input', { class: 'input', type: 'number', min: 0, value: 0 });
    const fgts = h('input', { class: 'input', id: 'rs-fgts', value: '', inputmode: 'decimal', placeholder: 'extrato do FGTS Digital' });
    const ad13 = h('input', { class: 'input', value: '', inputmode: 'decimal', placeholder: '0,00' });
    const fimExp = h('input', { class: 'input', type: 'date' });
    const boxExp = campo('Fim previsto da experiência', fimExp);
    const res = h('div', { class: 'rsprev' }, h('div', { class: 'small muted' }, 'Preencha e clique em Calcular.'));
    let calc = null;
    const modos = () => { const t = TIPOS[tipo.value];
      const ops = t.aviso === 'proporcional' || t.aviso === 'metade' ? [['indenizado', 'Aviso indenizado'], ['trabalhado', 'Aviso trabalhado (saída = último dia do aviso)'], ...(t.aviso === 'proporcional' ? [['dispensado', 'Empregado dispensado do aviso']] : [])]
        : t.aviso === 'empregado' ? [['trabalhado', 'Empregado cumpriu o aviso'], ['nao_cumprido', 'Não cumpriu (descontar 30 dias)'], ['dispensado', 'Empresa dispensou o cumprimento']] : [['nenhum', 'Sem aviso prévio']];
      modo.replaceChildren(...ops.map(([x, tt]) => h('option', { value: x }, tt))); boxExp.style.display = tipo.value.startsWith('exp') ? '' : 'none'; };
    tipo.addEventListener('change', modos); modos();
    const entrada = () => ({ tipo: tipo.value, admissao: f.admissao, saida: saida.value, avisoModo: modo.value, salario: numPlanilha(sal.value), variaveis: numPlanilha(varr.value), dependentes: Number(deps.value || 0),
      saldoFgts: numPlanilha(fgts.value), adiantamento13: numPlanilha(ad13.value), fimExperiencia: fimExp.value || null, ferias: f.ferias || [], faltas: f.dados?.faltas || {} });
    const calcular = () => { try { calc = calcularRescisao(entrada()); res.replaceChildren(resumoCalc(calc)); } catch (e) { calc = null; res.replaceChildren(h('div', { class: 'msg warn slim' }, e.message)); } };
    const fechar = abrirModal(`Informar demissão · ${f.nome}`, [
      h('div', { class: 'rsform' }, h('div', { class: 'fgrid2' }, campo('Tipo de rescisão', tipo), campo('Data de saída', saida, 'Indenizado: dia da comunicação. Trabalhado: último dia do aviso.'), campo('Aviso prévio', modo), campo('Salário (R$)', sal),
        campo('Média das variáveis (R$)', varr, 'Horas extras, comissões e adicionais habituais'), campo('Saldo do FGTS (R$)', fgts, 'Base da multa (40% ou 20%)'), campo('Dependentes (IRRF)', deps), campo('Adiantamento do 13º já pago (R$)', ad13), boxExp),
        h('div', { style: { margin: '10px 0' } }, h('button', { type: 'button', class: 'btn ghost', id: 'rs-calc', onclick: calcular }, 'Calcular')), res)],
      [['Confirmar demissão', async () => {
        calcular(); if (!calc) return;
        if (!(await confirmar({ titulo: `Confirmar a demissão de ${f.nome}?`, texto: `${calc.tipoNome} em ${dataBr(saida.value)}. Líquido ${fmtMoeda(calc.totais.liquido)}. Pagar até ${dataBr(calc.prazos[0].data)}.`, ok: 'Confirmar' }))) return;
        const novo = { ...f, situacao: 'demitido', demissao: saida.value, salario: f.salario || entrada().salario, rescisao: { entrada: entrada(), resultado: calc, quem, em: new Date().toISOString(), paga: false } };
        try { const salvo = await store.salvarFuncionario(novo); await store.registrar?.(emp.id, 'dp', 'Demissão informada e rescisão calculada', { texto: `${f.nome}: ${calc.tipoNome} · líquido ${fmtMoeda(calc.totais.liquido)}` }).catch(() => {});
          fechar(); await carregar(); F.aba = 'demitidos'; desenha(); verRescisao(salvo || novo); } catch (e) { toast(e.message); }
      }, 'primary']], true);
  }
  function resumoCalc(r) {
    return h('div', { class: 'nfb' }, h('h4', null, 'Prévia do cálculo'),
      h('div', { class: 'nfl' }, h('span', null, 'Proventos'), h('b', null, fmtMoeda(r.totais.proventos))), h('div', { class: 'nfl' }, h('span', null, 'Descontos'), h('b', null, fmtMoeda(r.totais.descontos))),
      h('div', { class: 'nfl' }, h('span', null, 'Líquido a pagar'), h('b', { id: 'rs-liq' }, fmtMoeda(r.totais.liquido))), h('div', { class: 'nfl' }, h('span', null, `Multa do FGTS${r.fgts.multaPct ? ` (${r.fgts.multaPct * 100}%)` : ''}`), h('b', null, fmtMoeda(r.fgts.multa))),
      h('div', { class: 'nfl' }, h('span', null, 'Pagar até'), h('b', null, dataBr(r.prazos[0].data))), ...r.avisos.map((a) => h('div', { class: 'small', style: { color: 'var(--amber, #B7791F)', marginTop: '4px' } }, '⚠ ' + a)));
  }
  function verRescisao(f) {
    const R = f.rescisao; const r = R?.resultado; if (!r) return;
    // valores restritos pelo responsável do DP: só tipo, prazos e se foi paga
    if (R.protegida) {
      const fechar = abrirModal(`Rescisão · ${f.nome}`, [h('div', { class: 'msg slim info', style: { marginBottom: '12px' } }, 'Os valores desta rescisão estão restritos pelo responsável do DP.'),
        h('div', { class: 'nfb' }, h('h4', null, r.tipoNome || 'Rescisão'), ...(r.prazos || []).map((p) => h('div', { class: 'nfl' }, h('span', null, p.rotulo), h('b', null, dataBr(p.data)))), h('div', { class: 'nfl' }, h('span', null, 'Situação'), h('b', null, R.paga ? 'Paga' : 'A pagar')))],
      R.paga ? [] : [['Marcar como paga', async () => { try { await store.salvarFuncionario({ ...f, rescisao: { ...R, paga: true, pagaEm: new Date().toISOString(), pagaPor: quem } }); } catch (e) { toast(e.message); return; } await store.registrar?.(emp.id, 'dp', 'Rescisão marcada como paga', { texto: f.nome }).catch(() => {}); fechar(); await carregar(); desenha(); toast('Rescisão marcada como paga.'); }, 'primary']], true);
      return;
    }
    const E = R.entrada || {};
    const tab = (titulo, l, total) => h('div', { class: 'nfb' }, h('h4', null, titulo), h('table', { class: 'tbl res rstab' },
      h('thead', null, h('tr', null, h('th', null, 'Verba'), h('th', null, 'Referência'), h('th', null, 'Base legal'), h('th', { class: 'r' }, 'Valor'))),
      h('tbody', null, ...(l.length ? l.map((x) => h('tr', null, h('td', null, x.rotulo), h('td', { class: 'small num' }, x.ref || ''), h('td', { class: 'small muted' }, x.base), h('td', { class: 'r num' }, fmtMoeda(x.valor)))) : [h('tr', null, h('td', { colspan: 4, class: 'small muted' }, 'Nenhum.'))])),
      h('tfoot', null, h('tr', null, h('td', { colspan: 3 }, h('b', null, 'Total')), h('td', { class: 'r num' }, h('b', null, fmtMoeda(total)))))));
    const pg = h('div', { class: 'rsdoc' },
      h('div', { class: 'nfhero' }, h('div', null, h('small', null, `Rescisão · ${r.tipoNome}`), h('h2', null, f.nome), h('div', { class: 'small' }, `${emp.razao} · CNPJ ${fmtCNPJ(emp.cnpj)} · CPF ${fmtCPF(f.cpf)}`)),
        h('div', { class: 'r' }, h('small', null, 'Líquido a pagar'), h('h2', { id: 'rs-liquido' }, fmtMoeda(r.totais.liquido)))),
      h('div', { class: 'nfgrid' },
        h('div', { class: 'nfb' }, h('h4', null, 'Contrato'), ...[['Admissão', dataBr(E.admissao)], ['Saída', dataBr(E.saida)], ['Tempo de casa', `${r.anos} ano(s) completo(s)`], ['Aviso prévio', r.diasAviso ? `${r.diasAviso} dias (${r.diasIndenizados} indenizado(s))` : 'Não se aplica'], ['Saída projetada', r.projetada !== E.saida ? dataBr(r.projetada) : '—'], ['Salário', fmtMoeda(E.salario)], ['Média das variáveis', E.variaveis ? fmtMoeda(E.variaveis) : '—'], ['Base do tipo', r.baseTipo]].map(([a, b]) => h('div', { class: 'nfl' }, h('span', null, a), h('b', null, b)))),
        h('div', { class: 'nfb' }, h('h4', null, 'Prazos'), ...r.prazos.map((p) => { const d = diasEntre(hoje, p.data); return h('div', { class: 'ptdec' }, h('div', null, h('b', null, p.rotulo), h('small', { class: 'muted' }, p.base)), h('span', { class: 'pill ' + (R.paga && p === r.prazos[0] ? 'green' : d < 0 ? 'red' : d <= 3 ? 'red' : 'amber') }, dataBr(p.data))); }))),
      tab('Proventos', r.verbas, r.totais.proventos), tab('Descontos', r.descontos, r.totais.descontos),
      h('div', { class: 'nfgrid' },
        h('div', { class: 'nfb' }, h('h4', null, 'FGTS'), ...[['Depósito do mês da rescisão (8%)', fmtMoeda(r.fgts.deposito)], ['Saldo informado', r.fgts.saldoInformado ? fmtMoeda(r.fgts.saldoInformado) : 'não informado'], [`Multa rescisória${r.fgts.multaPct ? ` (${r.fgts.multaPct * 100}%)` : ''}`, fmtMoeda(r.fgts.multa)], ['Saque', r.fgts.saque], ['Seguro-desemprego', r.seguro ? 'Tem direito, se cumprir os requisitos (Lei 7.998/90)' : 'Não tem direito']].map(([a, b]) => h('div', { class: 'nfl' }, h('span', null, a), h('b', null, b))),
          h('small', { class: 'muted' }, 'Depósito e multa são recolhidos em guia no FGTS Digital; não entram no líquido do termo.')),
        h('div', { class: 'nfb' }, h('h4', null, 'Observações'), ...[...r.avisos, `Tabelas ${r.tabelas}. INSS e IRRF calculados separados para o saldo de salário e para o 13º; férias indenizadas e aviso indenizado não têm IRRF (Lei 7.713/88, art. 6º, V; Súmula 386 do STJ).`, 'Cálculo do apura. para conferência: o valor oficial é o do sistema de folha. Convenção coletiva pode prever verbas a mais.'].map((a) => h('div', { class: 'small', style: { marginBottom: '6px' } }, '• ' + a)),
          h('small', { class: 'muted' }, `Calculado por ${R.quem || '—'} em ${R.em ? new Date(R.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}`))));
    const fechar = abrirModal(`Rescisão · ${f.nome}`, [pg],
      [['Desfazer demissão', async () => {
        if (!(await confirmar({ titulo: 'Desfazer a demissão?', texto: 'O funcionário volta para ativo e o cálculo é apagado.', ok: 'Desfazer' }))) return;
        await store.salvarFuncionario({ ...f, situacao: 'ativo', demissao: null, rescisao: null }); await store.registrar?.(emp.id, 'dp', 'Demissão desfeita', { texto: f.nome }).catch(() => {}); fechar(); await carregar(); F.aba = 'ativos'; desenha();
      }], ['Demonstrativo em PDF', () => imprimir(pg.cloneNode(true), `Rescisão ${f.nome} - ${emp.razao}`)],
      ...(R.paga ? [] : [['Marcar como paga', async () => { await store.salvarFuncionario({ ...f, rescisao: { ...R, paga: true, pagaEm: new Date().toISOString(), pagaPor: quem } }); await store.registrar?.(emp.id, 'dp', 'Rescisão marcada como paga', { texto: f.nome }).catch(() => {}); fechar(); await carregar(); desenha(); toast('Rescisão marcada como paga.'); }, 'primary']])], true);
  }

  await carregar(); await desenha();
  return raiz;
}

// modelo da planilha de importação (padrão apura.: logo, cores e células de preenchimento em amarelo)
export function baixarModeloFuncionarios() {
  const C = new Map(); const mg = ['A2:I2', 'A3:I3']; const alt = { 1: 52, 2: 24, 3: 34, 4: 8, 5: 30 };
  C.set('A2', { v: 'Modelo de importação de funcionários', s: 'h1' });
  C.set('A3', { v: 'Um funcionário por linha, a partir da linha 6. Exemplo: MARIA DA SILVA · 000.000.000-00 · ATENDENTE · LOJA · 01/03/2025 · 1.621,00 · 1001 · 44h 6x1 · F. Não mude os títulos das colunas.', s: 'nota' });
  const cols = [['A', 'Nome', 'intxt'], ['B', 'CPF', 'intxt'], ['C', 'Cargo', 'intxt'], ['D', 'Departamento', 'intxt'], ['E', 'Admissão', 'intxt'], ['F', 'Salário', 'in'], ['G', 'Nº folha', 'intxt'], ['H', 'Jornada', 'intxt'], ['I', 'Sexo', 'intxt']];
  cols.forEach(([c, t]) => C.set(c + '5', { v: t, s: 'th' }));
  for (let r = 6; r < 306; r++) cols.forEach(([c, , st]) => C.set(c + r, { v: '', s: st }));
  baixar(gerarXlsxCelulas([{ nome: 'Funcionários', cels: C, larguras: { A: 38, B: 17, C: 24, D: 18, E: 13, F: 14, G: 10, H: 14, I: 8 }, mesclar: mg, alturas: alt, grade: false, imagem: { tam: [165, 43], col: 0, lin: 0, dx: 4, dy: 12 }, congelar: 'A6', paisagem: true }], 'Modelo de importação de funcionários · apura.'), 'Modelo funcionarios apura.xlsx');
}

