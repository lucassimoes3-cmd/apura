// apura. — DP · Regras de DP: as regras do ponto e da folha de cada empresa, por nível (grupo, empresa, loja, cargo ou setor,
// funcionário) e com vigência. Mostra de onde veio cada regra, guarda o histórico e simula antes de ativar.
import { h, toast, fmtMoeda, fmtCNPJ, compLonga, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { auditar, chaveFunc, fmtHora, justValida } from '../fiscal/ponto.js';
import { TIPOS, NIVEIS, BASES, nomeTipo, nomeNivel, nomeBase, padraoDoTipo, descreve, regrasNoDia, migrarSimples } from '../dp/regras.js';

const dataBr = (i) => (i ? `${i.slice(8, 10)}/${i.slice(5, 7)}/${i.slice(0, 4)}` : '');
const novoId = () => 'rg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const SIT = { ativa: ['Ativa', 'green'], simulacao: ['Em simulação', 'amber'], inativa: ['Inativa', 'gray'] };

// cadastro do ponto da empresa (onde ficam as regras)
export async function carregarRegrasDp(store, empId) {
  const r = (await store.modulosFeitos(empId, 'ponto_cadastro').catch(() => []))[0];
  return { id: r?.id, raw: r?.dados || {}, funcionarias: r?.dados?.funcionarias || {}, regras: r?.dados?.regras || {}, regrasNivel: r?.dados?.regrasNivel || null, historico: r?.dados?.regrasHist || [] };
}
export async function salvarRegrasDp(store, empId, cad) {
  const ap = await store.salvarApuracao({ id: cad.id, empresa_id: empId, competencia: '2000-01-01', modo: 'manual', status: 'concluida',
    dados: { ...(cad.raw || {}), modulo: 'ponto_cadastro', funcionarias: cad.funcionarias || {}, regras: cad.regras || {}, regrasNivel: cad.regrasNivel || [], regrasHist: (cad.historico || []).slice(-400) }, resultado: {} });
  cad.id = ap.id; return cad;
}
// pessoa do cartão para o motor de regras
export const pessoaDe = (c, funcionarias = {}) => { const fk = chaveFunc(c); const v = funcionarias[fk]; return { fk, funcao: c.funcao || '', depto: c.depto || '', sexo: v === true ? 'F' : v === false ? 'M' : '' }; };

// resultado de um cartão com um conjunto de regras (para a simulação)
function resultadoCartao(c, funcionarias, regras, simular) {
  const p = pessoaDe(c, funcionarias); const v = funcionarias[p.fk];
  const a = auditar(c, { funcionaria: v === undefined ? undefined : v, regrasDia: (d) => regrasNoDia(regras, p, d, simular) });
  const r = a.resumo; const he = r.semHE ? 0 : (r.ex100 || 0); const sd = r.semHE ? 0 : (r.saldo || 0);
  return { nome: c.nome, dom: a.indenizacoes.filter((x) => x.tipo !== 'Feriado trabalhado').reduce((s, x) => s + x.valor, 0), fer: a.indenizacoes.filter((x) => x.tipo === 'Feriado trabalhado').reduce((s, x) => s + x.valor, 0),
    he100: he, saldo: sd, faltas: r.faltas || 0, dsr: r.dsr || 0, fora: !!r.interm, ferCem: a.ocorrencias.filter((o) => o.tipo === 'Feriado do monitoramento').length };
}

export async function viewRegrasDp({ S, cabecalho }) {
  const store = S.store; const emp = S.empresa; const quem = S.perfil?.nome || 'Usuário';
  const raiz = h('div', { class: 'vin rgdp' });
  const cad = await carregarRegrasDp(store, emp.id);
  // primeira vez: as regras simples viram regras por nível, sem mudar nenhum resultado
  if (!Array.isArray(cad.regrasNivel)) {
    cad.regrasNivel = migrarSimples(cad.regras || {}, 'apura.');
    cad.historico = [...(cad.historico || []), { quando: new Date().toISOString(), quem: 'apura.', acao: 'Regras organizadas por nível a partir das regras da empresa', antes: '', depois: `${cad.regrasNivel.length} regra(s)` }];
    await salvarRegrasDp(store, emp.id, cad).catch(() => {});
  }
  // pessoas, cargos e lojas do ponto mais recente (para escolher a quem a regra se aplica)
  const pontos = (await store.modulosFeitos(emp.id, 'ponto').catch(() => [])).filter((r) => Array.isArray(r.dados?.cartoes) && r.dados.cartoes.length).sort((a, b) => String(b.competencia).localeCompare(String(a.competencia)));
  const ult = pontos[0]?.dados?.cartoes || [];
  const pessoas = []; const vistos = new Set(); for (const c of ult) { const fk = chaveFunc(c); if (!vistos.has(fk)) { vistos.add(fk); pessoas.push({ fk, nome: c.nome }); } }
  pessoas.sort((a, b) => a.nome.localeCompare(b.nome));
  const cargos = [...new Set(ult.map((c) => (c.funcao || '').trim()).filter(Boolean))].sort();
  const deptos = [...new Set(ult.map((c) => (c.depto || '').trim()).filter(Boolean))].sort();
  let filtroTipo = '';

  async function grava(acao, antes, depois) {
    cad.historico = [...(cad.historico || []), { quando: new Date().toISOString(), quem, acao, antes, depois }];
    await salvarRegrasDp(store, emp.id, cad);
    await store.registrar?.(emp.id, 'dp', 'Regras de DP alteradas', { texto: `${acao}${depois ? ' · ' + depois : ''}` }).catch(() => {});
  }
  const alvoTxt = (r) => { const a = r.alvo || { nivel: 'empresa' }; if (a.nivel === 'funcionario') return `Funcionário: ${String(a.valor || '').split('|').map((fk) => pessoas.find((p) => p.fk === fk)?.nome || fk).join(', ')}`; return a.nivel === 'empresa' || a.nivel === 'grupo' ? nomeNivel(a.nivel) : `${nomeNivel(a.nivel).split(' (')[0]}: ${a.valor}`; };
  const vigTxt = (r) => (r.ini || r.fim ? `${r.ini ? 'de ' + dataBr(r.ini) : 'desde sempre'}${r.fim ? ' até ' + dataBr(r.fim) : ''}` : 'sem prazo');

  // ---------------------------------------------------------------- nova / editar
  function editar(orig = null, tipoNovo = '') {
    const r = orig ? JSON.parse(JSON.stringify(orig)) : { id: novoId(), tipo: tipoNovo || 'domingo', params: padraoDoTipo(tipoNovo || 'domingo'), alvo: { nivel: 'empresa', valor: '' }, ini: '', fim: '', base: 'interno', baseRef: '', rubrica: '', situacao: 'simulacao', autor: quem, criadoEm: new Date().toISOString() };
    const corpoP = h('div', { class: 'fgrid2', id: 'rg-params' });
    const selTipo = h('select', { class: 'input', id: 'rg-tipo', disabled: !!orig, onchange: (e) => { r.tipo = e.target.value; r.params = padraoDoTipo(r.tipo); desenhaP(); } }, ...Object.entries(TIPOS).map(([k, t]) => h('option', { value: k, selected: r.tipo === k }, t.nome)));
    const desenhaP = () => corpoP.replaceChildren(...TIPOS[r.tipo].campos.map(([k, rot, tp, , ops]) => {
      const v = r.params[k];
      let el;
      if (tp === 'bool') el = h('label', { class: 'rgchk' }, h('input', { type: 'checkbox', checked: !!v, onchange: (e) => { r.params[k] = e.target.checked; } }), ' ', rot);
      else if (tp === 'sel') el = h('select', { class: 'input', onchange: (e) => { r.params[k] = e.target.value; } }, ...ops.map(([o, t]) => h('option', { value: o, selected: String(v) === o }, t)));
      else el = h('input', { class: 'input', value: tp === 'moeda' ? Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : String(v ?? ''), inputmode: tp === 'txt' ? undefined : 'decimal',
        onchange: (e) => { const t = e.target.value; r.params[k] = tp === 'txt' ? t.trim() : Number(String(t).replace(/\./g, '').replace(',', '.')) || 0; } });
      return tp === 'bool' ? h('div', { class: 'field' }, el) : h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot), el);
    }));
    desenhaP();
    const valorAlvo = h('div', { id: 'rg-alvo-valor' });
    const desenhaAlvo = () => {
      const a = r.alvo; const lista = a.nivel === 'cargo' ? cargos : ['loja', 'setor'].includes(a.nivel) ? deptos : [];
      if (a.nivel === 'funcionario') {
        const marc = new Set(String(a.valor || '').split('|').filter(Boolean));
        valorAlvo.replaceChildren(pessoas.length ? h('div', { class: 'rgpes' }, ...pessoas.map((p) => h('label', null, h('input', { type: 'checkbox', checked: marc.has(p.fk), onchange: (e) => { if (e.target.checked) marc.add(p.fk); else marc.delete(p.fk); a.valor = [...marc].join('|'); } }), ' ', p.nome)))
          : h('div', { class: 'small muted' }, 'Importe o ponto de algum mês para escolher os funcionários.'));
      } else if (['cargo', 'loja', 'setor'].includes(a.nivel)) {
        const dl = 'rg-dl-' + a.nivel;
        valorAlvo.replaceChildren(h('input', { class: 'input', list: dl, value: a.valor || '', placeholder: a.nivel === 'cargo' ? 'Ex.: GERENTE (vale para todo cargo que contém a palavra)' : 'Ex.: MONITORAMENTO', oninput: (e) => { a.valor = e.target.value.toUpperCase(); } }),
          h('datalist', { id: dl }, ...lista.map((x) => h('option', { value: x }))), h('small', { class: 'muted' }, 'Vale para quem tiver essa palavra no cartão. Separe várias por vírgula.'));
      } else valorAlvo.replaceChildren(a.nivel === 'grupo' ? h('small', { class: 'muted' }, 'Regra do grupo: use “Copiar para outras empresas” para levar às empresas do grupo.') : '');
    };
    const selNivel = h('select', { class: 'input', id: 'rg-nivel', onchange: (e) => { r.alvo = { nivel: e.target.value, valor: '' }; desenhaAlvo(); } }, ...NIVEIS.map(([k, t]) => h('option', { value: k, selected: r.alvo.nivel === k }, t)));
    desenhaAlvo();
    const ini = h('input', { class: 'input', type: 'date', value: r.ini || '', id: 'rg-ini' }); const fim = h('input', { class: 'input', type: 'date', value: r.fim || '', id: 'rg-fim' });
    const base = h('select', { class: 'input', id: 'rg-base' }, ...BASES.map(([k, t]) => h('option', { value: k, selected: r.base === k }, t)));
    const baseRef = h('input', { class: 'input', value: r.baseRef || '', placeholder: 'Ex.: cláusula 12 da CCT 2026/2027' });
    const rubrica = h('input', { class: 'input', value: r.rubrica || '', placeholder: 'Ex.: 0257', inputmode: 'numeric' });
    const sit = h('select', { class: 'input', id: 'rg-sit' }, ...Object.entries(SIT).map(([k, [t]]) => h('option', { value: k, selected: r.situacao === k }, t)));
    const campo = (rot, el, aj) => h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot), el, aj ? h('small', { class: 'muted' }, aj) : null);
    const fechar = abrirModal(orig ? `Editar regra · ${nomeTipo(r.tipo)}` : 'Nova regra', [
      campo('Tipo de regra', selTipo), h('h4', { class: 'rgsub' }, 'Parâmetros'), corpoP,
      h('h4', { class: 'rgsub' }, 'A quem se aplica'), h('div', { class: 'fgrid2' }, campo('Nível', selNivel), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Quem'), valorAlvo)),
      h('h4', { class: 'rgsub' }, 'Vigência e base'), h('div', { class: 'fgrid2' }, campo('Início', ini, 'Em branco: desde sempre'), campo('Fim', fim, 'Em branco: sem prazo'), campo('Base', base), campo('Referência da base', baseRef), campo('Rubrica no sistema de folha', rubrica), campo('Situação', sit, '“Em simulação” não vale ainda: use “Simular” para ver a diferença antes de ativar.'))],
    [['Salvar regra', async () => {
      if (['cargo', 'loja', 'setor', 'funcionario'].includes(r.alvo.nivel) && !String(r.alvo.valor || '').trim()) { toast('Escolha a quem a regra se aplica.'); return; }
      if (ini.value && fim.value && fim.value < ini.value) { toast('O fim da vigência é antes do início.'); return; }
      Object.assign(r, { ini: ini.value, fim: fim.value, base: base.value, baseRef: baseRef.value.trim(), rubrica: rubrica.value.replace(/\D/g, '').slice(0, 4), situacao: sit.value, alteradoPor: quem, alteradoEm: new Date().toISOString() });
      const antes = orig ? `${descreve(orig)} · ${alvoTxt(orig)} · ${vigTxt(orig)} · ${SIT[orig.situacao || 'ativa'][0]}` : '';
      cad.regrasNivel = orig ? cad.regrasNivel.map((x) => (x.id === r.id ? r : x)) : [...cad.regrasNivel, r];
      await grava(orig ? `Regra alterada: ${nomeTipo(r.tipo)}` : `Regra criada: ${nomeTipo(r.tipo)}`, antes, `${descreve(r)} · ${alvoTxt(r)} · ${vigTxt(r)} · ${SIT[r.situacao][0]}`);
      fechar(); toast(r.situacao === 'simulacao' ? 'Regra salva em simulação. Clique em “Simular” para ver a diferença.' : 'Regra salva.'); desenha();
    }, 'primary']], true);
  }
  function encerrar(r) {
    const fim = h('input', { class: 'input', type: 'date', value: new Date().toISOString().slice(0, 10) });
    const fechar = abrirModal(`Encerrar a vigência · ${nomeTipo(r.tipo)}`, [h('p', { class: 'small' }, `${descreve(r)} · ${alvoTxt(r)}`), h('p', { class: 'small muted' }, 'A regra continua valendo até a data escolhida (os meses anteriores não mudam) e fica no histórico.'), h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Último dia de vigência'), fim)],
      [['Encerrar', async () => { if (!fim.value) return; const antes = vigTxt(r); r.fim = fim.value; await grava(`Vigência encerrada: ${nomeTipo(r.tipo)}`, antes, vigTxt(r)); fechar(); desenha(); }, 'primary']]);
  }
  async function excluir(r) {
    if (!(await confirmar({ titulo: 'Excluir esta regra?', texto: 'Para uma regra que já valeu em meses passados, prefira “Encerrar” (os meses anteriores continuam com ela). Excluir tira a regra de todos os meses.', ok: 'Excluir' }))) return;
    cad.regrasNivel = cad.regrasNivel.filter((x) => x.id !== r.id); await grava(`Regra excluída: ${nomeTipo(r.tipo)}`, `${descreve(r)} · ${alvoTxt(r)} · ${vigTxt(r)}`, ''); desenha();
  }

  // ---------------------------------------------------------------- simular numa competência
  async function simular() {
    if (!pontos.length) { toast('Importe o ponto de algum mês para simular.'); return; }
    const emSim = cad.regrasNivel.filter((r) => r.situacao === 'simulacao');
    const sel = h('select', { class: 'input', id: 'rg-sim-comp', style: { maxWidth: '260px' } }, ...pontos.map((p, i) => h('option', { value: String(i) }, compLonga(String(p.competencia).slice(0, 7)))));
    const corpo = h('div', { id: 'rg-sim' });
    const roda = () => {
      const reg = pontos[Number(sel.value)]; const cs = reg.dados.cartoes || []; const func = cad.funcionarias || {};
      const linhas = []; const vistos2 = new Set();
      for (const c of cs) { const fk = chaveFunc(c); if (vistos2.has(fk)) continue; vistos2.add(fk);
        const a = resultadoCartao(c, func, cad.regrasNivel, false); const b = resultadoCartao(c, func, cad.regrasNivel, true);
        const dif = ['dom', 'fer', 'he100', 'saldo', 'faltas', 'dsr', 'fora', 'ferCem'].filter((k) => a[k] !== b[k]);
        if (dif.length) linhas.push({ a, b, dif }); }
      const fmt = { dom: fmtMoeda, fer: fmtMoeda, he100: (v) => fmtHora(v) || '00:00', saldo: (v) => fmtHora(v) || '00:00', faltas: String, dsr: String, fora: (v) => (v ? 'fora' : 'no arquivo'), ferCem: (v) => `${v} feriado(s) a 100%` };
      const rot = { dom: 'Domingos', fer: 'Feriados', he100: 'HE 100%', saldo: 'HE 50% (saldo)', faltas: 'Faltas', dsr: 'DSR', fora: 'Arquivo da folha', ferCem: 'Feriado a 100%' };
      corpo.replaceChildren(!emSim.length ? h('div', { class: 'msg info slim' }, 'Não há regra “Em simulação”. Crie ou edite uma regra com essa situação para ver a diferença antes de ativar.')
        : !linhas.length ? h('div', { class: 'msg ok slim' }, `Nenhuma diferença em ${compLonga(String(reg.competencia).slice(0, 7))} com as ${emSim.length} regra(s) em simulação.`)
          : h('div', null, h('p', { class: 'small' }, `${linhas.length} funcionário(s) mudam com as ${emSim.length} regra(s) em simulação:`),
            h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' }, h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'O que muda'), h('th', { class: 'r' }, 'Hoje'), h('th', { class: 'r' }, 'Com a simulação'))),
              h('tbody', null, ...linhas.flatMap(({ a, b, dif }) => dif.map((k, i) => h('tr', null, h('td', null, i ? '' : h('b', null, a.nome)), h('td', null, rot[k]), h('td', { class: 'r num' }, fmt[k](a[k])), h('td', { class: 'r num' }, h('b', null, fmt[k](b[k])))))))))));
    };
    sel.onchange = roda; roda();
    const fechar = abrirModal('Simular regras antes de ativar', [h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '10px' } }, h('span', { class: 'small' }, 'Competência'), sel), corpo],
      emSim.length ? [['Ativar as regras em simulação', async () => { for (const r of emSim) r.situacao = 'ativa'; await grava(`${emSim.length} regra(s) ativada(s) depois da simulação`, '', emSim.map((r) => `${nomeTipo(r.tipo)}: ${descreve(r)}`).join(' · ')); fechar(); toast('Regras ativadas. Reprocesse o ponto do mês para aplicar.'); desenha(); }, 'primary']] : [], true);
    [...document.querySelectorAll('.overlay .modal')].pop()?.classList.add('fo-m');
  }

  // ---------------------------------------------------------------- copiar
  async function copiarDe() {
    const outras = (S.empresas || []).filter((e) => e.id !== emp.id);
    const corpo = h('div', null, h('div', { class: 'small muted' }, 'Procurando empresas com regras…'));
    const fechar = abrirModal('Copiar regras de outra empresa', [h('p', { class: 'small muted' }, 'As regras escolhidas entram nesta empresa “Em simulação”: você simula e ativa. As marcações Mulher/Homem não são copiadas (cada empresa tem os seus funcionários).'), corpo]);
    const achadas = [];
    for (const e of outras) { const c = await carregarRegrasDp(store, e.id).catch(() => null); if (c?.regrasNivel?.length) achadas.push({ e, c }); }
    if (!achadas.length) { corpo.replaceChildren(h('div', { class: 'small' }, 'Nenhuma outra empresa tem regras de DP cadastradas ainda.')); return; }
    corpo.replaceChildren(...achadas.map(({ e, c }) => h('div', { class: 'ptgl' }, h('div', null, h('b', null, e.razao + (e.estabelecimento ? ' · ' + e.estabelecimento : '')), h('small', { class: 'muted' }, ` CNPJ ${fmtCNPJ(e.cnpj)} · ${c.regrasNivel.length} regra(s)`)),
      h('button', { class: 'btn ghost sm', onclick: async () => {
        const novas = c.regrasNivel.filter((r) => r.alvo?.nivel !== 'funcionario').map((r) => ({ ...JSON.parse(JSON.stringify(r)), id: novoId(), situacao: 'simulacao', autor: quem, criadoEm: new Date().toISOString(), copiadaDe: e.razao }));
        cad.regrasNivel = [...cad.regrasNivel, ...novas]; await grava(`${novas.length} regra(s) copiada(s) de ${e.razao}`, '', 'em simulação');
        fechar(); toast(`${novas.length} regra(s) copiada(s) em simulação. Simule e ative.`); desenha();
      } }, 'Copiar'))));
  }
  function copiarPara() {
    const outras = (S.empresas || []).filter((e) => e.id !== emp.id && (e.departamentos || ['dp']).includes('dp'));
    const marc = new Set();
    const fechar = abrirModal('Copiar estas regras para outras empresas', [h('p', { class: 'small muted' }, 'As regras ativas desta empresa (menos as de funcionário) entram nas empresas marcadas “Em simulação”. Lá, alguém simula e ativa.'),
      h('div', { class: 'rgcop' }, ...outras.map((e) => h('label', null, h('input', { type: 'checkbox', onchange: (ev) => { if (ev.target.checked) marc.add(e.id); else marc.delete(e.id); } }), ` ${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`)))],
    [['Copiar', async () => {
      if (!marc.size) { toast('Marque pelo menos uma empresa.'); return; }
      const base = cad.regrasNivel.filter((r) => r.situacao !== 'inativa' && r.alvo?.nivel !== 'funcionario');
      for (const id2 of marc) {
        const c2 = await carregarRegrasDp(store, id2); if (!Array.isArray(c2.regrasNivel)) c2.regrasNivel = migrarSimples(c2.regras || {}, 'apura.');
        c2.regrasNivel = [...c2.regrasNivel, ...base.map((r) => ({ ...JSON.parse(JSON.stringify(r)), id: novoId(), situacao: 'simulacao', autor: quem, criadoEm: new Date().toISOString(), copiadaDe: emp.razao }))];
        c2.historico = [...(c2.historico || []), { quando: new Date().toISOString(), quem, acao: `${base.length} regra(s) copiada(s) de ${emp.razao}`, antes: '', depois: 'em simulação' }];
        await salvarRegrasDp(store, id2, c2);
        await store.registrar?.(id2, 'dp', 'Regras de DP copiadas', { texto: `de ${emp.razao} · em simulação` }).catch(() => {});
      }
      fechar(); toast(`Regras copiadas para ${marc.size} empresa(s), em simulação.`);
    }, 'primary']]);
  }

  // ---------------------------------------------------------------- tela
  function desenha() {
    const lista = cad.regrasNivel.filter((r) => !filtroTipo || r.tipo === filtroTipo);
    const porTipo = Object.keys(TIPOS).map((t) => [t, lista.filter((r) => r.tipo === t)]).filter(([, l]) => l.length);
    const ORD = { funcionario: 0, cargo: 1, setor: 1, loja: 2, empresa: 3, grupo: 4 };
    const nSim = cad.regrasNivel.filter((r) => r.situacao === 'simulacao').length;
    raiz.replaceChildren(
      cabecalho('Regras de DP', `${emp.razao} · o que vale no ponto e no arquivo da folha desta empresa`, [
        h('button', { class: 'btn ghost', id: 'rg-copiar', onclick: copiarDe }, 'Copiar de outra empresa'),
        h('button', { class: 'btn ghost', id: 'rg-copiar-para', onclick: copiarPara }, 'Copiar para outras'),
        h('button', { class: 'btn ' + (nSim ? 'primary' : 'ghost'), id: 'rg-simular', onclick: simular }, nSim ? `Simular (${nSim})` : 'Simular'),
        h('button', { class: 'btn primary', id: 'rg-nova', onclick: () => editar(null, filtroTipo) }, '+ Nova regra')]),
      h('div', { class: 'msg info slim' }, h('b', null, 'Como vale: '), 'para cada funcionário e cada dia, vale a regra vigente mais específica: funcionário, depois cargo ou setor, loja, empresa e grupo. Regra que muda no meio do período vale a partir do dia dela. A marcação Mulher/Homem fica no cadastro de cada pessoa (Auditoria de ponto › Funcionárias).'),
      h('div', { class: 'tabs', id: 'rg-filtro', style: { margin: '12px 0' } }, h('button', { class: filtroTipo ? '' : 'on', onclick: () => { filtroTipo = ''; desenha(); } }, `Todas (${cad.regrasNivel.length})`),
        ...Object.entries(TIPOS).filter(([k]) => cad.regrasNivel.some((r) => r.tipo === k)).map(([k, t]) => h('button', { class: filtroTipo === k ? 'on' : '', onclick: () => { filtroTipo = k; desenha(); } }, t.nome))),
      ...porTipo.map(([t, l]) => h('div', { class: 'tcard nftab rgbloco', id: 'rg-b-' + t }, h('div', { class: 'ptgh' }, h('b', null, nomeTipo(t)), h('button', { class: 'btn ghost sm', onclick: () => editar(null, t) }, '+ Regra deste tipo')),
        h('table', { class: 'tbl res rgtab' }, h('colgroup', null, h('col'), h('col', { style: { width: '17%' } }), h('col', { style: { width: '13%' } }), h('col', { style: { width: '12%' } }), h('col', { style: { width: '70px' } }), h('col', { style: { width: '108px' } }), h('col', { style: { width: '222px' } })), h('thead', null, h('tr', null, h('th', null, 'Regra'), h('th', null, 'A quem se aplica'), h('th', null, 'Vigência'), h('th', null, 'Base'), h('th', null, 'Rubrica'), h('th', null, 'Situação'), h('th'))),
          h('tbody', null, ...l.sort((a, b) => ORD[a.alvo?.nivel || 'empresa'] - ORD[b.alvo?.nivel || 'empresa'] || String(a.ini).localeCompare(String(b.ini))).map((r) => h('tr', { class: r.situacao === 'inativa' ? 'rginat' : '' },
            h('td', null, h('b', null, descreve(r)), r.copiadaDe ? h('div', { class: 'small muted' }, `copiada de ${r.copiadaDe}`) : null),
            h('td', { class: 'small' }, alvoTxt(r)), h('td', { class: 'small' }, vigTxt(r)), h('td', { class: 'small' }, nomeBase(r.base || 'interno') + (r.baseRef ? ' · ' + r.baseRef : '')),
            h('td', { class: 'small num' }, r.rubrica || '—'), h('td', null, h('span', { class: 'pill ' + SIT[r.situacao || 'ativa'][1] }, SIT[r.situacao || 'ativa'][0])),
            h('td', { class: 'r', style: { whiteSpace: 'nowrap' } }, h('button', { class: 'btn ghost sm', onclick: () => editar(r) }, 'Editar'), ' ', r.fim ? null : h('button', { class: 'btn ghost sm', onclick: () => encerrar(r) }, 'Encerrar'), ' ', h('button', { class: 'btn ghost sm', onclick: () => excluir(r) }, 'Excluir')))))))),
      h('details', { class: 'card rghist', id: 'rg-hist', style: { marginTop: '14px' } }, h('summary', null, h('b', null, `Histórico de alterações (${(cad.historico || []).length})`)),
        ...(cad.historico || []).slice().reverse().slice(0, 200).map((x) => h('div', { class: 'rghl' }, h('small', { class: 'muted' }, `${new Date(x.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${x.quem}`), h('div', null, h('b', null, x.acao)),
          x.antes ? h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Antes: '), x.antes) : null, x.depois ? h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Depois: '), x.depois) : null))));
  }
  desenha();
  void justValida;
  return raiz;
}
