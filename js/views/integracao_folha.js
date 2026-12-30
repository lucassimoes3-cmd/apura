// apura. — DP · Integração com a folha: configuração por empresa (sistema, planilha modelo, colunas e vínculos)
// e a conferência + geração do arquivo a partir do ponto validado ("Integrar ao Domínio").
import { h, toast, fmtMoeda, fmtCNPJ, compLonga, compBarra, confirmar } from '../ui.js';
import { abrirModal, imprimir } from './fronteira.js';
import { baixar } from '../fiscal/xlsx.js';
import { chaveFunc } from '../fiscal/ponto.js';
import { SISTEMAS, CAMPOS, nomeCampo, sugerirMapa, montarCabecalho, lerModelo, funcionariosDoModelo, vincular, montarArquivo, codigosRepetidos } from '../dp/folha.js';
import { fmtHora, justValida } from '../fiscal/ponto.js';

// ------------------------------------------------------------------ configuração guardada (apuracoes, competência fixa)
export async function carregarConfigFolha(store, empId) {
  const r = (await store.modulosFeitos(empId, 'folha_config').catch(() => []))[0];
  const cfg = { id: r?.id, sistema: 'dominio', modelo: null, mapa: [], vinculos: {}, tipoCalculo: '11', ...(r?.dados || {}) };
  // horas em hh:mm (o Domínio importa como "Horas minutos"): configurações antigas em decimal passam para hh:mm uma vez
  if (!cfg.horasHHMM) { cfg.mapa = (cfg.mapa || []).map((m) => (m && /_dec$/.test(m.campo || '') ? { ...m, campo: m.campo.replace(/_dec$/, '') } : m)); cfg.horasHHMM = true; }
  return cfg;
}
export async function salvarConfigFolha(store, empId, cfg) {
  const { id, ...dados } = cfg;
  const ap = await store.salvarApuracao({ id, empresa_id: empId, competencia: '2000-01-01', modo: 'manual', status: 'concluida', dados: { ...dados, modulo: 'folha_config' }, resultado: {} });
  cfg.id = ap.id; return cfg;
}
export const nomeSistema = (cfg) => SISTEMAS[cfg?.sistema] || 'folha';
export const configurada = (cfg) => !!(cfg?.modelo && cfg.mapa?.some((m) => m?.campo === 'codigo'));

// ------------------------------------------------------------------ tela de configuração
export async function viewIntegracaoFolha({ S, cabecalho }) {
  const store = S.store; const emp = S.empresa; const quem = S.perfil?.nome || 'Usuário';
  const raiz = h('div', { class: 'vin' });
  const cfg = await carregarConfigFolha(store, emp.id);
  // funcionários do ponto mais recente (para o vínculo)
  const regs = await store.modulosFeitos(emp.id, 'ponto').catch(() => []);
  const ult = regs[0]; const pessoas = [];
  { const vistos = new Set(); for (const c of ult?.dados?.cartoes || []) { const fk = chaveFunc(c); if (!vistos.has(fk)) { vistos.add(fk); pessoas.push({ fk, nome: c.nome, cpf: c.cpf, cargo: c.funcao }); } } }
  const inp = h('input', { type: 'file', accept: '.xls,.xlsx,.csv', style: { display: 'none' }, onchange: () => trocarModelo(inp.files[0]) });

  async function trocarModelo(file) {
    if (!file) return;
    try {
      const m = await lerModelo(file);
      if (m.tipo === 'csv') { const t = await file.text(); const l0 = t.split(/\r?\n/)[0] || ''; m.sep = (l0.match(/;/g) || []).length >= (l0.match(/,/g) || []).length ? ';' : ','; }
      const velho = Object.fromEntries((cfg.modelo?.cab || []).map((t, i) => [t, cfg.mapa[i]]));
      const sug = sugerirMapa(m.cab, { decimal: false });
      cfg.modelo = m; cfg.mapa = m.cab.map((t, i) => velho[t] || sug[i]);
      await salvarConfigFolha(store, emp.id, cfg); await store.registrar?.(emp.id, 'dp', 'Planilha modelo da folha enviada', { texto: `${nomeSistema(cfg)} · ${file.name}` }).catch(() => {});
      toast('Modelo lido. Confira as colunas.'); desenha();
    } catch (e) { toast('Não foi possível ler o modelo: ' + e.message); }
  }
  async function copiarDeOutra() {
    const outras = (S.empresas || []).filter((e) => e.id !== emp.id);
    const corpo = h('div', { class: 'ptgr' }, h('div', { class: 'small muted' }, 'Procurando empresas com a integração configurada…'));
    const fechar = abrirModal('Copiar configuração de outra empresa', [h('p', { class: 'small muted' }, 'Copia o sistema, o layout da planilha e o que vai em cada coluna. Os funcionários e os vínculos não são copiados: cada empresa tem os seus.'), corpo]);
    const achadas = [];
    for (const e of outras) { const c = await carregarConfigFolha(store, e.id).catch(() => null); if (configurada(c)) achadas.push({ e, c }); }
    achadas.sort((a, b) => a.e.razao.localeCompare(b.e.razao));
    if (!achadas.length) { corpo.replaceChildren(h('div', { class: 'small' }, 'Nenhuma outra empresa tem a integração configurada ainda.')); return; }
    corpo.replaceChildren(...achadas.map(({ e, c }) => h('div', { class: 'ptgl' }, h('div', null, h('b', null, e.razao + (e.estabelecimento ? ' · ' + e.estabelecimento : '')), h('small', { class: 'muted' }, `CNPJ ${fmtCNPJ(e.cnpj)} · ${nomeSistema(c)} · ${c.modelo.arquivo} · ${c.mapa.filter((x) => x?.campo).length} coluna(s) ligada(s)`)),
      h('button', { class: 'btn ghost sm', onclick: async () => {
        if (cfg.modelo && !(await confirmar({ titulo: 'Substituir a configuração desta empresa?', texto: `O layout e as colunas atuais serão trocados pelos de ${e.razao}. Os vínculos dos funcionários desta empresa continuam.`, ok: 'Substituir' }))) return;
        // só os títulos: as linhas de cima e os funcionários da outra empresa não vêm (nunca mistura empresas)
        const cab = c.modelo.cab.slice();
        cfg.sistema = c.sistema; cfg.modelo = { arquivo: `layout copiado de ${e.razao}`, tipo: c.modelo.tipo, sep: c.modelo.sep, iCab: 0, cab, linhas: [cab.slice()], copiadoDe: e.id };
        cfg.mapa = c.mapa.map((x) => (x?.campo === 'fixo' ? { campo: 'fixo', fixo: '' } : { ...x }));
        await salvarConfigFolha(store, emp.id, cfg);
        await store.registrar?.(emp.id, 'dp', 'Configuração da folha copiada', { texto: `de ${e.razao}` }).catch(() => {});
        fechar(); toast('Configuração copiada. Envie a planilha desta empresa ou digite os códigos dos funcionários.'); desenha();
      } }, 'Copiar'))));
  }
  function desenha() {
    const m = cfg.modelo;
    const doModelo = m ? funcionariosDoModelo(m, cfg.mapa) : [];
    const vinc = m ? vincular(pessoas, doModelo, cfg.vinculos) : [];
    const ok = configurada(cfg);
    const selSis = h('select', { class: 'input', id: 'fo-sistema', style: { maxWidth: '240px' }, onchange: async (e) => { cfg.sistema = e.target.value; await salvarConfigFolha(store, emp.id, cfg); desenha(); } }, ...Object.entries(SISTEMAS).map(([k, t]) => h('option', { value: k, selected: cfg.sistema === k }, t)));
    const exemplo = (i) => { const l = m.linhas.slice(m.iDados ?? m.iCab + 1).find((r) => String(r[i] || '').trim()); return l ? String(l[i]) : ''; };
    const colunas = !m ? null : h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
      h('thead', null, h('tr', null, h('th', null, 'Coluna do modelo'), h('th', null, 'Exemplo'), h('th', null, 'Recebe do apura.'))),
      h('tbody', null, ...m.cab.map((t, i) => { const mp = cfg.mapa[i] || { campo: '' };
        const fixo = h('input', { class: 'input sm2', value: mp.fixo || '', placeholder: 'valor', style: { maxWidth: '140px', marginLeft: '8px', display: mp.campo === 'fixo' ? '' : 'none' }, onchange: async (e) => { cfg.mapa[i] = { ...cfg.mapa[i], fixo: e.target.value }; await salvarConfigFolha(store, emp.id, cfg); } });
        const sel = h('select', { class: 'input sm2', style: { maxWidth: '300px' }, onchange: async (e) => { cfg.mapa[i] = { campo: e.target.value, fixo: cfg.mapa[i]?.fixo || '' }; await salvarConfigFolha(store, emp.id, cfg); desenha(); } }, ...CAMPOS.map(([k, tt]) => h('option', { value: k, selected: mp.campo === k }, tt)));
        const rub = m.duas && i > 2 ? h('input', { class: 'input sm2', id: 'fo-rub-' + i, value: mp.rubrica || '', placeholder: `rubrica ${String(m.linhas[m.iCab + 1]?.[i] || '').trim() || '—'}`, title: 'Código da rubrica no sistema de folha (ex.: 8792 para falta). Em branco, fica a do modelo.', style: { maxWidth: '110px', marginLeft: '8px' }, onchange: async (e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = v; cfg.mapa[i] = { ...(cfg.mapa[i] || { campo: '' }), rubrica: v }; await salvarConfigFolha(store, emp.id, cfg); } }) : null;
        return h('tr', null, h('td', null, h('b', null, t)), h('td', { class: 'small muted' }, exemplo(i)), h('td', null, h('div', { style: { display: 'flex', alignItems: 'center' } }, sel, fixo, rub))); }))));
    const COMO = { salvo: ['Confirmado', 'green'], cpf: ['Pelo CPF', 'green'], nome: ['Pelo nome', 'green'], sugestao: ['Sugestão — confirme', 'amber'], repetido: ['Código repetido', 'red'], '': ['Sem vínculo', 'red'] };
    const nomesFk = Object.fromEntries(pessoas.map((p) => [p.fk, p.nome]));
    const repetidos = codigosRepetidos(cfg.vinculos, nomesFk);
    const dono = (cod, fk) => Object.entries(cfg.vinculos).find(([f, c]) => c === cod && f !== fk)?.[0];
    const vinculos = !m ? null : !pessoas.length ? h('div', { class: 'small muted', style: { padding: '8px 0' } }, 'Importe o ponto de algum mês para vincular os funcionários. O vínculo também pode ser feito na hora de integrar.')
      : h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Funcionário no ponto'), h('th', null, `Funcionário no ${nomeSistema(cfg)}`), h('th', null, 'Situação'))),
        h('tbody', null, ...vinc.map((v) => {
          const grava = async (cod) => { const d = cod && dono(cod, v.fk); if (d) { toast(`O código ${cod} já é de ${nomesFk[d] || 'outra pessoa'}. Um código só pode ter um funcionário.`); desenha(); return; } if (cod) cfg.vinculos[v.fk] = cod; else delete cfg.vinculos[v.fk]; await salvarConfigFolha(store, emp.id, cfg); desenha(); };
          const sel = doModelo.length ? h('select', { class: 'input sm2', onchange: (e) => grava(e.target.value) },
            h('option', { value: '' }, '— escolher —'), ...doModelo.map((d) => { const outro = dono(d.codigo, v.fk); return h('option', { value: d.codigo, selected: v.codigo === d.codigo, disabled: !!outro && v.codigo !== d.codigo }, `${d.codigo} · ${d.nome}${outro ? ` (já é de ${nomesFk[outro] || 'outra pessoa'})` : ''}`); }))
            : h('input', { class: 'input sm2', style: { maxWidth: '160px' }, placeholder: 'código no sistema', value: v.codigo || '', onchange: (e) => grava(e.target.value.trim()) });
          const [t, c] = COMO[v.como];
          return h('tr', null, h('td', null, h('b', null, v.nome)), h('td', null, sel), h('td', null, h('span', { class: 'pill ' + c }, t), v.como === 'sugestao' ? h('button', { class: 'btn ghost sm', style: { marginLeft: '6px' }, onclick: async () => { cfg.vinculos[v.fk] = v.codigo; await salvarConfigFolha(store, emp.id, cfg); desenha(); } }, 'Confirmar') : null)); }))));
    raiz.replaceChildren(
      cabecalho('Integração com a folha', `${emp.razao} · CNPJ ${fmtCNPJ(emp.cnpj)} · liga o ponto validado ao seu sistema de folha`, [h('button', { class: 'btn ghost', id: 'fo-copiar', onclick: copiarDeOutra }, 'Copiar configuração de outra empresa'), h('button', { class: 'btn ' + (m ? 'ghost' : 'primary'), id: 'fo-modelo', onclick: () => inp.click() }, m ? 'Trocar planilha modelo' : 'Enviar planilha modelo')]), inp,
      h('div', { class: 'nfks' },
        h('div', { class: 'nfk' }, h('small', null, 'Sistema de folha'), h('b', null, nomeSistema(cfg)), h('em', null, 'escolha abaixo')),
        h('div', { class: 'nfk ' + (m ? 'ok' : 'alerta') }, h('small', null, 'Planilha modelo'), h('b', null, m ? 'Enviada' : 'Falta enviar'), h('em', null, m ? m.arquivo : '.xls (Excel 97-2003), .xlsx ou CSV')),
        h('div', { class: 'nfk ' + (ok ? 'ok' : m ? 'alerta' : '') }, h('small', null, 'Colunas'), h('b', null, m ? `${cfg.mapa.filter((x) => x?.campo).length} ligada(s)` : '—'), h('em', null, ok ? 'código ligado' : 'ligue a coluna do código')),
        h('div', { class: 'nfk' }, h('small', null, 'Funcionários no modelo'), h('b', null, String(doModelo.length)), h('em', null, 'linhas com código ou nome')),
        h('div', { class: 'nfk ' + (vinc.some((v) => !v.conf) ? 'alerta' : vinc.length ? 'ok' : '') }, h('small', null, 'Vínculos'), h('b', null, vinc.length ? `${vinc.filter((v) => v.conf).length} de ${vinc.length}` : '—'), h('em', null, 'ponto ↔ folha'))),
      h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '1. Sistema de folha'), h('p', { class: 'small muted' }, 'O nome aparece no botão do ponto: “Integrar ao Domínio”.'), selSis),
      h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', null, '2. Planilha modelo'), m
        ? h('div', null, h('p', { class: 'small' }, `${m.arquivo} · ${m.cab.length} coluna(s) · formato ${m.tipo.toUpperCase()}. O arquivo gerado mantém este layout, inclusive as linhas de cima (razão social, cabeçalho).`),
          m.duas ? h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', margin: '0 0 8px' } }, h('span', { class: 'small' }, 'Tipo de cálculo (1ª coluna)'),
            h('select', { class: 'input sm2', id: 'fo-tipocalc', style: { maxWidth: '260px' }, onchange: async (e) => { cfg.tipoCalculo = e.target.value; await salvarConfigFolha(store, emp.id, cfg); } },
              ...[['11', '11 · Folha mensal'], ['41', '41 · Adiantamento'], ['42', '42 · Complementar'], ['51', '51 · 13º adiantamento'], ['52', '52 · 13º integral']].map(([v, t]) => h('option', { value: v, selected: String(cfg.tipoCalculo || '11') === v }, t)))) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } }, h('span', { class: 'small' }, 'Os títulos das colunas estão na linha'),
            h('select', { class: 'input sm2', id: 'fo-linha', style: { maxWidth: '360px' }, onchange: async (e) => { cfg.modelo = montarCabecalho(m, Number(e.target.value)); cfg.mapa = sugerirMapa(cfg.modelo.cab, { decimal: false }); await salvarConfigFolha(store, emp.id, cfg); desenha(); } },
              ...m.linhas.slice(0, Math.min(12, m.linhas.length)).map((l, i) => h('option', { value: i, selected: i === m.iCab }, `${i + 1}: ${l.filter((x) => String(x).trim()).join(' | ').slice(0, 70)}`)))))
        : h('p', { class: 'small muted' }, 'Envie a planilha que vocês importam no sistema de folha (Excel 97-2003 .xls, Excel .xlsx ou CSV) (de preferência já com o código e o nome dos funcionários). O apura. lê os títulos e você diz o que vai em cada coluna.')),
      ...(m ? [h('h3', { style: { margin: '18px 0 8px' } }, '3. O que vai em cada coluna'), h('p', { class: 'small muted' }, 'Sugestão feita pelos títulos — confira. Colunas em “deixar como está” saem iguais ao modelo.'), colunas,
        h('h3', { style: { margin: '18px 0 8px' } }, '4. Vínculo dos funcionários'), h('p', { class: 'small muted' }, `Funcionários do último ponto importado${ult ? ` (${compLonga(String(ult.competencia).slice(0, 7))})` : ''}. O vínculo fica guardado para os próximos meses.`),
        ...(repetidos.length ? [h('div', { class: 'msg warn slim', id: 'fo-repetidos' }, h('b', null, `${repetidos.length} código(s) com mais de um funcionário. `), 'No arquivo, o segundo apagaria o primeiro. Desfaça o vínculo errado:',
          ...repetidos.map((r) => h('div', { style: { marginTop: '6px' } }, h('b', null, `Código ${r.codigo}: `), ...r.fks.map((fk) => h('span', null, `${nomesFk[fk] || fk} `, h('button', { class: 'btn ghost sm', onclick: async () => { delete cfg.vinculos[fk]; await salvarConfigFolha(store, emp.id, cfg); await store.registrar?.(emp.id, 'dp', 'Vínculo com a folha desfeito', { texto: `código ${r.codigo} · ${nomesFk[fk] || fk}` }).catch(() => {}); desenha(); } }, 'Desfazer'), ' ')))))] : []),
        vinculos] : []));
    void quem;
  }
  desenha();
  return raiz;
}

// ------------------------------------------------------------------ "Integrar ao Domínio" a partir do ponto
// cons: consolidado do ponto (fk, nome, cpf, cargo, ex100, saldo, not, feriados, indFer, domPares, indDom)
export const temValor = (x) => !!x && ['ex100', 'saldo', 'not', 'indFer', 'indDom', 'faltas', 'dsr'].some((k) => (x[k] || 0) > 0);
const MOTIVOS_FORA = ['Intermitente', 'Rescisão', 'Afastado', 'Outro'];
const mesAnterior = (comp) => { const [a, m] = String(comp).slice(0, 7).split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };
// prévia: total de cada rubrica neste mês × o arquivo gerado no mês anterior (variação grande pede conferência)
function previaRubricas(cfg, r, comp) {
  const ant = cfg.historico?.[mesAnterior(comp)] || null;
  return r.conferencia.map((c) => {
    const a = ant?.find((x) => x.coluna === c.coluna)?.arquivo;
    const varia = a ? (c.arquivo - a) / a : null;
    return { ...c, rubrica: c.rubrica || '', anterior: a ?? null, varia, chama: (a && Math.abs(varia) >= 0.3) || (!a && ant && c.arquivo > 0) || (a > 0 && !c.arquivo) };
  });
}
const fmtConf = (c) => (/^(ex100|saldo|not)$/.test(c.campo) ? (v) => fmtHora(v) || '00:00' : /^ind/.test(c.campo) ? (v) => fmtMoeda(v) : (v) => String(v));
export async function integrarPonto({ S, emp, comp, cons, abrirConfig, aoGerar }) {
  const store = S.store;
  const cfg = await carregarConfigFolha(store, emp.id);
  const sis = nomeSistema(cfg);
  if (!configurada(cfg)) {
    const fechar = abrirModal(`Integrar ao ${sis}`, [h('p', null, 'Esta empresa ainda não tem a integração configurada. Envie a planilha modelo do sistema de folha e ligue as colunas — é feito uma vez só.')],
      [['Configurar agora', () => { fechar(); abrirConfig?.(); }, 'primary']]);
    return;
  }
  const doModelo = funcionariosDoModelo(cfg.modelo, cfg.mapa);
  const vinc = vincular(cons, doModelo, cfg.vinculos);
  const cols = cfg.mapa.map((m, i) => ({ i, m })).filter(({ m }) => m?.campo && !['codigo', 'nome', 'cpf', 'cargo', 'competencia', 'cnpj', 'fixo'].includes(m.campo));
  const mostra = (x, campo) => { if (/_dec$/.test(campo)) { const mm = x[campo.replace('_dec', '')]; return mm ? (Math.round((mm / 60) * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '—'; } const v = { ex100: x.ex100, saldo: x.saldo, not: x.not }[campo]; if (v !== undefined) return v ? fmtHora(v) : '—';
    const n = { indFer: x.indFer, indDom: x.indDom, indTotal: (x.indFer || 0) + (x.indDom || 0) }[campo]; if (n !== undefined) return n ? fmtMoeda(n) : '—'; const q = { feriados: x.feriados, domPares: x.domPares, faltas: x.faltas, dsr: x.dsr }[campo]; return q || '—'; };
  const escolhas = Object.fromEntries(vinc.map((v) => [v.fk, v.conf ? v.codigo : '']));
  // fora do arquivo com motivo: intermitentes já vêm marcados pela regra da empresa
  const motivo = {}; for (const x of cons) if (x.interm) motivo[x.fk] = { m: 'Intermitente', t: 'regra da empresa' };
  const nomeDe = (fk) => cons.find((c) => c.fk === fk)?.nome || '';
  const corpo = h('div');
  let erro = null;
  const estado = () => {
    const dentro = vinc.filter((v) => escolhas[v.fk] && !motivo[v.fk]);
    const fora = vinc.filter((v) => !escolhas[v.fk] || motivo[v.fk]);
    const semMotivo = fora.filter((v) => temValor(cons.find((c) => c.fk === v.fk)) && !motivo[v.fk]);
    return { dentro, fora, semMotivo };
  };
  const desenha = () => {
    const { dentro, fora, semMotivo } = estado();
    const foraDoPonto = doModelo.filter((d) => !Object.values(escolhas).includes(d.codigo));
    const linhaFora = (v) => { const x = cons.find((c) => c.fk === v.fk); const mo = motivo[v.fk];
      const sel = h('select', { class: 'input sm2', style: { maxWidth: '150px' }, onchange: (e) => { if (!e.target.value) delete motivo[v.fk]; else motivo[v.fk] = { m: e.target.value, t: motivo[v.fk]?.t || '' }; desenha(); } },
        h('option', { value: '' }, temValor(x) ? '— motivo —' : '—'), ...MOTIVOS_FORA.map((m) => h('option', { value: m, selected: mo?.m === m }, m)));
      const txt = mo?.m === 'Outro' ? h('input', { class: 'input sm2', placeholder: 'qual motivo', value: mo.t || '', style: { maxWidth: '180px', marginLeft: '6px' }, onchange: (e) => { motivo[v.fk] = { m: 'Outro', t: e.target.value.trim() }; } }) : null;
      return h('tr', { class: temValor(x) && !mo ? 'semv' : '' }, h('td', null, h('b', null, v.nome), h('div', { class: 'small muted' }, mo ? '' : escolhas[v.fk] ? '' : 'sem código')), h('td', { class: 'small' }, temValor(x) ? cols.map(({ m }) => mostra(x, m.campo)).filter((t) => t !== '—').join(' · ') || '—' : 'sem valores'), h('td', null, sel, txt)); };
    corpo.replaceChildren(
      h('p', { class: 'small muted' }, `Ponto de ${compLonga(comp)} → planilha do ${sis} (${cfg.modelo.arquivo}). Confira quem entra, quem fica fora e os valores antes de gerar.`),
      h('div', { class: 'nfks', id: 'fo-resumo' },
        h('div', { class: 'nfk' }, h('small', null, 'Cartões importados'), h('b', null, String(cons.length)), h('em', null, 'funcionários no ponto')),
        h('div', { class: 'nfk ok' }, h('small', null, 'Vão para o arquivo'), h('b', null, String(dentro.length)), h('em', null, 'com código')),
        h('div', { class: 'nfk ' + (semMotivo.length ? 'alerta' : '') }, h('small', null, 'Ficam fora'), h('b', null, String(fora.length)), h('em', null, semMotivo.length ? `${semMotivo.length} com valor e sem motivo` : 'todos com motivo ou sem valor'))),
      ...(vinc.some((v) => v.como === 'repetido') ? [h('div', { class: 'msg warn slim' }, h('b', null, 'Código repetido nos vínculos gravados. '), vinc.filter((v) => v.como === 'repetido').map((v) => `${v.nome}: código ${v.repetido} já é de ${v.repetidoCom}`).join(' · '), '. Escolha o código certo abaixo ou corrija em Integração com a folha.')] : []),
      h('h4', { style: { margin: '12px 0 6px' } }, 'Vão para o arquivo'),
      h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', { style: { width: '250px' } }, 'Código'), h('th', { style: { width: '190px' } }, 'Funcionário'), ...cols.map(({ i, m }) => h('th', { class: 'r', title: nomeCampo(m.campo) }, cfg.modelo.cab[i])))),
        h('tbody', null, ...vinc.filter((v) => !motivo[v.fk]).map((v) => { const x = cons.find((c) => c.fk === v.fk);
          const usadoPor = (cod) => Object.entries(escolhas).find(([f, c]) => c === cod && f !== v.fk)?.[0];
          const troca = (cod) => { const d = cod && usadoPor(cod); if (d) { toast(`O código ${cod} já está com ${nomeDe(d)}. Um código só pode ter um funcionário.`); desenha(); return; } escolhas[v.fk] = cod; desenha(); };
          const sel = doModelo.length ? h('select', { class: 'input sm2', style: { width: '230px', maxWidth: '230px' }, onchange: (e) => troca(e.target.value) }, h('option', { value: '' }, '— sem vínculo —'), ...doModelo.map((d) => { const u = usadoPor(d.codigo); return h('option', { value: d.codigo, selected: escolhas[v.fk] === d.codigo, disabled: !!u }, `${d.codigo} · ${d.nome}${u ? ` (com ${nomeDe(u).split(' ')[0]})` : ''}`); }))
            : h('input', { class: 'input sm2', style: { maxWidth: '130px' }, placeholder: 'código', value: escolhas[v.fk] || '', onchange: (e) => troca(e.target.value.trim()) });
          return h('tr', { class: escolhas[v.fk] ? '' : 'semv' }, h('td', { style: { minWidth: '244px' } }, sel), h('td', null, h('b', null, v.nome), v.como === 'sugestao' && !escolhas[v.fk] ? h('div', { class: 'small', style: { color: 'var(--amber, #B7791F)' } }, `Sugestão: ${v.codigo} · ${v.nomeModelo}`) : null), ...cols.map(({ m }) => h('td', { class: 'r num' }, mostra(x, m.campo)))); })))),
      h('h4', { style: { margin: '14px 0 6px' } }, `Ficam fora (${fora.length})`),
      fora.length ? h('div', { class: 'tcard nftab', id: 'fo-fora' }, h('table', { class: 'tbl res' }, h('thead', null, h('tr', null, h('th', null, 'Funcionário'), h('th', null, 'Valores no ponto'), h('th', null, 'Motivo'))), h('tbody', null, ...fora.map(linhaFora))))
        : h('div', { class: 'small muted' }, 'Ninguém fica fora.'),
      ...(semMotivo.length ? [h('div', { class: 'msg warn slim' }, h('b', null, `${semMotivo.length} funcionário(s) com valor e sem código: `), semMotivo.map((v) => v.nome).join(', '), '. Escolha o código ou informe o motivo para ficar fora. Sem isso, o arquivo não é gerado.')] : []),
      ...(foraDoPonto.length ? [h('div', { class: 'msg info slim' }, h('b', null, `${foraDoPonto.length} funcionário(s) do modelo sem cartão neste ponto: `), foraDoPonto.slice(0, 12).map((d) => `${d.codigo} · ${d.nome}`).join(', '), foraDoPonto.length > 12 ? '…' : '', '. Saem sem valores (só código e nome).')] : []),
      ...((() => { // prévia por rubrica, comparada com o mês anterior
        const pv = previa(); if (!pv) return [];
        const temAnt = pv.some((c) => c.anterior !== null);
        return [h('h4', { style: { margin: '14px 0 6px' } }, 'Prévia por rubrica'), h('div', { class: 'tcard nftab', id: 'fo-previa' }, h('table', { class: 'tbl res' },
          h('thead', null, h('tr', null, h('th', null, 'Coluna'), h('th', null, 'Rubrica'), h('th', { class: 'r' }, compLonga(comp)), h('th', { class: 'r' }, temAnt ? compLonga(mesAnterior(comp)) : 'Mês anterior'), h('th', { class: 'r' }, 'Variação'))),
          h('tbody', null, ...pv.map((c) => h('tr', { class: c.chama ? 'semv' : '' }, h('td', null, c.coluna), h('td', { class: 'small' }, c.rubrica || nomeCampo(c.campo)), h('td', { class: 'r num' }, fmtConf(c)(c.arquivo)),
            h('td', { class: 'r num' }, c.anterior === null ? '—' : fmtConf(c)(c.anterior)), h('td', { class: 'r num' }, c.varia === null ? (c.chama ? 'novo' : '—') : `${c.varia > 0 ? '+' : ''}${Math.round(c.varia * 100)}%`)))))),
          !temAnt ? h('div', { class: 'small muted' }, 'A comparação com o mês anterior aparece a partir do segundo arquivo gerado pelo apura. para esta empresa.') : pv.some((c) => c.chama) ? h('div', { class: 'small', style: { color: 'var(--amber, #B7791F)' } }, 'Rubrica destacada: variou 30% ou mais em relação ao mês anterior. Confira antes de mandar para a folha.') : null];
      })()),
      ...(erro ? [erro] : []));
  };
  const montar = () => { const v2 = vinc.map((v) => ({ ...v, codigo: escolhas[v.fk] || '' })); return { v2, r: montarArquivo(cfg, v2, cons, { compBarra: compBarra(comp), cnpj: fmtCNPJ(emp.cnpj), excluir: new Set(Object.keys(motivo)) }) }; };
  const previa = () => { try { return previaRubricas(cfg, montar().r, comp); } catch { return null; } };
  desenha();
  // relatório de conferência: separado do arquivo, para arquivar ou mandar ao cliente
  const relatorio = () => {
    const { dentro, fora } = estado(); const pv = previa();
    if (!pv) { toast('Corrija os vínculos antes de emitir o relatório.'); return; }
    imprimir(h('div', { class: 'fo-print' }, h('h2', null, `${emp.razao} · Conferência da integração com o ${sis}`), h('p', null, `Ponto de ${compLonga(comp)} · CNPJ ${fmtCNPJ(emp.cnpj)} · emitido em ${new Date().toLocaleString('pt-BR')}`),
      h('h3', null, 'Totais por rubrica'), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Coluna'), h('th', null, 'Rubrica'), h('th', null, 'Este mês'), h('th', null, 'Mês anterior'), h('th', null, 'Variação'))),
        h('tbody', null, ...pv.map((c) => h('tr', null, h('td', null, c.coluna), h('td', null, c.rubrica || nomeCampo(c.campo)), h('td', null, fmtConf(c)(c.arquivo)), h('td', null, c.anterior === null ? '—' : fmtConf(c)(c.anterior)), h('td', null, c.varia === null ? '—' : `${Math.round(c.varia * 100)}%`))))),
      h('h3', null, `Vão para o arquivo (${dentro.length})`), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Código'), h('th', null, 'Funcionário'), ...cols.map(({ i }) => h('th', null, cfg.modelo.cab[i])))),
        h('tbody', null, ...dentro.map((v) => { const x = cons.find((c) => c.fk === v.fk); return h('tr', null, h('td', null, escolhas[v.fk]), h('td', null, v.nome), ...cols.map(({ m }) => h('td', null, mostra(x, m.campo)))); }))),
      h('h3', null, `Ficam fora (${fora.length})`), fora.length ? h('table', null, h('tbody', null, ...fora.map((v) => h('tr', null, h('td', null, v.nome), h('td', null, motivo[v.fk] ? motivo[v.fk].m + (motivo[v.fk].t ? ` (${motivo[v.fk].t})` : '') : 'sem código e sem valor'))))) : h('p', null, 'Ninguém.'),
      null), `Conferencia ${sis} ${compBarra(comp)} ${emp.razao.slice(0, 30)}`);
  };
  const fechar = abrirModal(`Integrar ao ${sis} · conferência`, [corpo], [['Relatório de conferência', relatorio], [`Gerar arquivo para o ${sis}`, async () => {
    const { semMotivo } = estado();
    if (semMotivo.length) { toast('Há funcionário com valor fora do arquivo e sem motivo.'); return; }
    if (Object.values(motivo).some((m) => m.m === 'Outro' && !justValida(m.t))) { toast('Escreva o motivo em “Outro”.'); return; }
    const v2 = vinc.map((v) => ({ ...v, codigo: escolhas[v.fk] || '' }));
    const excluir = new Set(Object.keys(motivo));
    let r;
    try { r = montarArquivo(cfg, v2, cons, { compBarra: compBarra(comp), cnpj: fmtCNPJ(emp.cnpj), excluir }); } catch (e) { toast(e.message); return; }
    // os totais por rubrica do arquivo têm de bater com a auditoria (sem os excluídos); se não bater, não gera
    const dif = r.conferencia.filter((c) => !c.ok);
    if (dif.length) {
      erro = h('div', { class: 'msg warn slim', id: 'fo-diferenca' }, h('b', null, 'O arquivo não foi gerado: os totais não batem com a auditoria. '), ...dif.map((c) => h('div', null, `${c.coluna}: arquivo ${fmtConf(c)(c.arquivo)} × auditoria ${fmtConf(c)(c.esperado)}`)));
      desenha(); return;
    }
    // guarda os vínculos escolhidos para os próximos meses (nunca dois funcionários no mesmo código)
    for (const v of v2) if (v.codigo && !excluir.has(v.fk)) cfg.vinculos[v.fk] = v.codigo;
    cfg.historico = { ...(cfg.historico || {}), [String(comp).slice(0, 7)]: r.conferencia.map((c) => ({ coluna: c.coluna, campo: c.campo, arquivo: c.arquivo })) };
    await salvarConfigFolha(store, emp.id, cfg).catch(() => {});
    const nome = `${sis} ${compBarra(comp).replace('/', '-')} ${emp.razao.slice(0, 30)}.${r.ext}`.replace(/[^\p{L}\p{N} ._-]/gu, '');
    baixar(r.blob, nome);
    const excluidos = [...excluir].map((fk) => ({ nome: nomeDe(fk), motivo: motivo[fk].m + (motivo[fk].t ? ` (${motivo[fk].t})` : '') }));
    const totais = r.conferencia.map((c) => `${c.coluna}: ${fmtConf(c)(c.arquivo)}`).join(' · ');
    await store.registrar?.(emp.id, 'ponto', `Ponto integrado ao ${sis}`, { texto: `${compLonga(comp)} · ${r.preenchidos} funcionário(s) · ${nome}${excluidos.length ? ` · fora: ${excluidos.map((x) => `${x.nome} (${x.motivo})`).join(', ')}` : ''} · ${totais}` }).catch(() => {});
    aoGerar?.({ sistema: sis, arquivo: nome, preenchidos: r.preenchidos, excluidos, totais: r.conferencia });
    fechar(); toast(`Arquivo do ${sis} gerado: ${r.preenchidos} funcionário(s). Totais conferidos com a auditoria.`);
  }, 'primary']], true);
  [...document.querySelectorAll('.overlay .modal')].pop()?.classList.add('fo-m');
}

// várias empresas: um arquivo por empresa, cada uma com a sua configuração
export async function integrarVarias({ S, blocos, comp }) {
  const sem = []; let n = 0;
  for (const b of blocos) {
    const cfg = await carregarConfigFolha(S.store, b.emp.id);
    if (!configurada(cfg)) { sem.push(b.emp.razao); continue; }
    const vinc = vincular(b.cons, funcionariosDoModelo(cfg.modelo, cfg.mapa), cfg.vinculos).map((v) => ({ ...v, codigo: v.conf ? v.codigo : '' }));
    // ninguém com valor pode ficar fora sem motivo (só os intermitentes saem sozinhos); totais têm de bater
    const excluir = new Set(b.cons.filter((x) => x.interm).map((x) => x.fk));
    const semCod = vinc.filter((v) => !v.codigo && !excluir.has(v.fk) && temValor(b.cons.find((c) => c.fk === v.fk)));
    if (semCod.length) { sem.push(`${b.emp.razao} (${semCod.length} com valor sem código: abra a empresa e integre por lá)`); continue; }
    let r; try { r = montarArquivo(cfg, vinc, b.cons, { compBarra: compBarra(comp), cnpj: fmtCNPJ(b.emp.cnpj), excluir }); } catch (e) { sem.push(`${b.emp.razao} (${e.message})`); continue; }
    if (r.conferencia.some((c) => !c.ok)) { sem.push(`${b.emp.razao} (totais não batem com a auditoria)`); continue; }
    baixar(r.blob, `${nomeSistema(cfg)} ${compBarra(comp).replace('/', '-')} ${b.emp.razao.slice(0, 30)}.${r.ext}`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
    await S.store.registrar?.(b.emp.id, 'ponto', `Ponto integrado ao ${nomeSistema(cfg)}`, { texto: `${compLonga(comp)} · ${r.preenchidos} funcionário(s)` }).catch(() => {});
    n++; await new Promise((ok) => setTimeout(ok, 350));
  }
  return { gerados: n, sem };
}
