// apura. — DP · Integração com a folha: configuração por empresa (sistema, planilha modelo, colunas e vínculos)
// e a conferência + geração do arquivo a partir do ponto validado ("Integrar ao Domínio").
import { h, toast, fmtMoeda, fmtCNPJ, compLonga, compBarra, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { baixar } from '../fiscal/xlsx.js';
import { chaveFunc } from '../fiscal/ponto.js';
import { SISTEMAS, CAMPOS, nomeCampo, sugerirMapa, montarCabecalho, lerModelo, funcionariosDoModelo, vincular, montarArquivo } from '../dp/folha.js';

// ------------------------------------------------------------------ configuração guardada (apuracoes, competência fixa)
export async function carregarConfigFolha(store, empId) {
  const r = (await store.modulosFeitos(empId, 'folha_config').catch(() => []))[0];
  return { id: r?.id, sistema: 'dominio', modelo: null, mapa: [], vinculos: {}, ...(r?.dados || {}) };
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
      const sug = sugerirMapa(m.cab, { decimal: m.tipo === 'xls' || cfg.sistema === 'dominio' });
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
        return h('tr', null, h('td', null, h('b', null, t)), h('td', { class: 'small muted' }, exemplo(i)), h('td', null, h('div', { style: { display: 'flex', alignItems: 'center' } }, sel, fixo))); }))));
    const COMO = { salvo: ['Confirmado', 'green'], cpf: ['Pelo CPF', 'green'], nome: ['Pelo nome', 'green'], sugestao: ['Sugestão — confirme', 'amber'], '': ['Sem vínculo', 'red'] };
    const vinculos = !m ? null : !pessoas.length ? h('div', { class: 'small muted', style: { padding: '8px 0' } }, 'Importe o ponto de algum mês para vincular os funcionários. O vínculo também pode ser feito na hora de integrar.')
      : h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Funcionário no ponto'), h('th', null, `Funcionário no ${nomeSistema(cfg)}`), h('th', null, 'Situação'))),
        h('tbody', null, ...vinc.map((v) => {
          const grava = async (cod) => { if (cod) cfg.vinculos[v.fk] = cod; else delete cfg.vinculos[v.fk]; await salvarConfigFolha(store, emp.id, cfg); desenha(); };
          const sel = doModelo.length ? h('select', { class: 'input sm2', onchange: (e) => grava(e.target.value) },
            h('option', { value: '' }, '— escolher —'), ...doModelo.map((d) => h('option', { value: d.codigo, selected: v.codigo === d.codigo }, `${d.codigo} · ${d.nome}`)))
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
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } }, h('span', { class: 'small' }, 'Os títulos das colunas estão na linha'),
            h('select', { class: 'input sm2', id: 'fo-linha', style: { maxWidth: '360px' }, onchange: async (e) => { cfg.modelo = montarCabecalho(m, Number(e.target.value)); cfg.mapa = sugerirMapa(cfg.modelo.cab, { decimal: m.tipo === 'xls' || cfg.sistema === 'dominio' }); await salvarConfigFolha(store, emp.id, cfg); desenha(); } },
              ...m.linhas.slice(0, Math.min(12, m.linhas.length)).map((l, i) => h('option', { value: i, selected: i === m.iCab }, `${i + 1}: ${l.filter((x) => String(x).trim()).join(' | ').slice(0, 70)}`)))))
        : h('p', { class: 'small muted' }, 'Envie a planilha que vocês importam no sistema de folha (Excel 97-2003 .xls, Excel .xlsx ou CSV) (de preferência já com o código e o nome dos funcionários). O apura. lê os títulos e você diz o que vai em cada coluna.')),
      ...(m ? [h('h3', { style: { margin: '18px 0 8px' } }, '3. O que vai em cada coluna'), h('p', { class: 'small muted' }, 'Sugestão feita pelos títulos — confira. Colunas em “deixar como está” saem iguais ao modelo.'), colunas,
        h('h3', { style: { margin: '18px 0 8px' } }, '4. Vínculo dos funcionários'), h('p', { class: 'small muted' }, `Funcionários do último ponto importado${ult ? ` (${compLonga(String(ult.competencia).slice(0, 7))})` : ''}. O vínculo fica guardado para os próximos meses.`), vinculos] : []));
    void quem;
  }
  desenha();
  return raiz;
}

// ------------------------------------------------------------------ "Integrar ao Domínio" a partir do ponto
// cons: consolidado do ponto (fk, nome, cpf, cargo, ex100, saldo, not, feriados, indFer, domPares, indDom)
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
  const mostra = (x, campo) => { if (/_dec$/.test(campo)) { const mm = x[campo.replace('_dec', '')]; return mm ? (Math.round((mm / 60) * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '—'; } const v = { ex100: x.ex100, saldo: x.saldo, not: x.not }[campo]; if (v !== undefined) return v ? `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}` : '—';
    const n = { indFer: x.indFer, indDom: x.indDom, indTotal: (x.indFer || 0) + (x.indDom || 0) }[campo]; if (n !== undefined) return n ? fmtMoeda(n) : '—'; const q = { feriados: x.feriados, domPares: x.domPares }[campo]; return q || '—'; };
  const escolhas = Object.fromEntries(vinc.map((v) => [v.fk, v.conf ? v.codigo : '']));
  const corpo = h('div');
  const desenha = () => {
    const sem = vinc.filter((v) => !escolhas[v.fk]);
    const foraDoPonto = doModelo.filter((d) => !Object.values(escolhas).includes(d.codigo));
    corpo.replaceChildren(
      h('p', { class: 'small muted' }, `Ponto de ${compLonga(comp)} → planilha do ${sis} (${cfg.modelo.arquivo}). Confira os vínculos e os valores antes de gerar.`),
      h('div', { class: 'tcard nftab' }, h('table', { class: 'tbl res' },
        h('thead', null, h('tr', null, h('th', null, 'Código'), h('th', null, 'Funcionário'), ...cols.map(({ i, m }) => h('th', { class: 'r', title: nomeCampo(m.campo) }, cfg.modelo.cab[i])))),
        h('tbody', null, ...vinc.map((v) => { const x = cons.find((c) => c.fk === v.fk);
          const sel = doModelo.length ? h('select', { class: 'input sm2', style: { maxWidth: '170px' }, onchange: (e) => { escolhas[v.fk] = e.target.value; desenha(); } }, h('option', { value: '' }, '— sem vínculo —'), ...doModelo.map((d) => h('option', { value: d.codigo, selected: escolhas[v.fk] === d.codigo }, `${d.codigo} · ${d.nome}`)))
            : h('input', { class: 'input sm2', style: { maxWidth: '130px' }, placeholder: 'código', value: escolhas[v.fk] || '', onchange: (e) => { escolhas[v.fk] = e.target.value.trim(); desenha(); } });
          return h('tr', { class: escolhas[v.fk] ? '' : 'semv' }, h('td', null, sel), h('td', null, h('b', null, v.nome), v.como === 'sugestao' && !escolhas[v.fk] ? h('div', { class: 'small', style: { color: 'var(--amber, #B7791F)' } }, `Sugestão: ${v.codigo} · ${v.nomeModelo}`) : null), ...cols.map(({ m }) => h('td', { class: 'r num' }, mostra(x, m.campo)))); })))),
      ...(sem.length ? [h('div', { class: 'msg warn slim' }, h('b', null, `${sem.length} funcionário(s) do ponto sem código: `), sem.map((v) => v.nome).join(', '), '. Ficam fora do arquivo até você escolher o código.')] : []),
      ...(foraDoPonto.length ? [h('div', { class: 'msg info slim' }, h('b', null, `${foraDoPonto.length} funcionário(s) do modelo sem cartão neste ponto: `), foraDoPonto.slice(0, 12).map((d) => `${d.codigo} · ${d.nome}`).join(', '), foraDoPonto.length > 12 ? '…' : '', '. Saem como estão no modelo.')] : []));
  };
  desenha();
  const fechar = abrirModal(`Integrar ao ${sis} · conferência`, [corpo], [[`Gerar arquivo do ${sis}`, async () => {
    const v2 = vinc.map((v) => ({ ...v, codigo: escolhas[v.fk] || '' }));
    // guarda os vínculos escolhidos para os próximos meses
    for (const v of v2) if (v.codigo) cfg.vinculos[v.fk] = v.codigo;
    await salvarConfigFolha(store, emp.id, cfg).catch(() => {});
    const r = montarArquivo(cfg, v2, cons, { compBarra: compBarra(comp), cnpj: fmtCNPJ(emp.cnpj) });
    const nome = `${sis} ${compBarra(comp).replace('/', '-')} ${emp.razao.slice(0, 30)}.${r.ext}`.replace(/[^\p{L}\p{N} ._-]/gu, '');
    baixar(r.blob, nome);
    await store.registrar?.(emp.id, 'ponto', `Ponto integrado ao ${sis}`, { texto: `${compLonga(comp)} · ${r.preenchidos} funcionário(s) · ${nome}` }).catch(() => {});
    aoGerar?.({ sistema: sis, arquivo: nome, preenchidos: r.preenchidos });
    fechar(); toast(`Arquivo do ${sis} gerado: ${r.preenchidos} funcionário(s).`);
  }, 'primary']], true);
}

// várias empresas: um arquivo por empresa, cada uma com a sua configuração
export async function integrarVarias({ S, blocos, comp }) {
  const sem = []; let n = 0;
  for (const b of blocos) {
    const cfg = await carregarConfigFolha(S.store, b.emp.id);
    if (!configurada(cfg)) { sem.push(b.emp.razao); continue; }
    const vinc = vincular(b.cons, funcionariosDoModelo(cfg.modelo, cfg.mapa), cfg.vinculos).map((v) => ({ ...v, codigo: v.conf ? v.codigo : '' }));
    const r = montarArquivo(cfg, vinc, b.cons, { compBarra: compBarra(comp), cnpj: fmtCNPJ(b.emp.cnpj) });
    baixar(r.blob, `${nomeSistema(cfg)} ${compBarra(comp).replace('/', '-')} ${b.emp.razao.slice(0, 30)}.${r.ext}`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
    await S.store.registrar?.(b.emp.id, 'ponto', `Ponto integrado ao ${nomeSistema(cfg)}`, { texto: `${compLonga(comp)} · ${r.preenchidos} funcionário(s)` }).catch(() => {});
    n++; await new Promise((ok) => setTimeout(ok, 350));
  }
  return { gerados: n, sem };
}
