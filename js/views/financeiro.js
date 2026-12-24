// apura. — departamento Financeiro (terracota): organiza o financeiro de cada empresa que o escritório atende.
// Contas a pagar e a receber (com recorrência, dia fixo ou vencimento e a regra do fim de semana), calendário, fluxo de caixa,
// bancos, cartões, empréstimos e aplicações, conciliação pelo extrato (OFX), relatórios (DRE, DFC, orçamento, indicadores, sócios),
// cadastros e integração com o resto do apura. Cada empresa tem o seu financeiro: nunca soma empresas diferentes.
import { h, icon, toast, confirmar, compLonga, fmtCNPJ } from '../ui.js';
import { abrirModal, imprimir } from './fronteira.js';
import { gerarXlsx, baixar } from '../fiscal/xlsx.js';
import { lerPasta } from '../fiscal/piscofins.js';
import { r2, brl, iso, dataDe, hojeISO, somaDias, dmy, GRUPOS, CATEGORIAS_PADRAO, ajustarDiaUtil, datasDaSerie, valorFinal, situacao, saldos, saldoDisponivel, ehCaixa,
  fluxoDeCaixa, faturaDaCompra, tabelaPrice, lerOFX, conciliar, dre, dfc, indicadores, exportarContabil, lerPlanilhaFin } from '../fin/financeiro.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const novoId = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2));
const TIPOS_CONTA = { banco: 'Conta bancária', caixa: 'Caixa (dinheiro)', cartao: 'Cartão de crédito', emprestimo: 'Empréstimo ou financiamento', aplicacao: 'Aplicação' };
const FREQ = { mensal: 'Todo mês', quinzenal: 'A cada 15 dias', semanal: 'Toda semana', trimestral: 'A cada 3 meses', semestral: 'A cada 6 meses', anual: 'Todo ano' };
const UTIL = { adia: 'Adia para o próximo dia útil', antecipa: 'Antecipa para o dia útil anterior', mantem: 'Mantém a data' };
const nomeArq = (n) => String(n || 'arquivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);

export function viewsFin({ S, cabecalho, irPara }) {
  const emp = S.empresa;
  const uf = emp?.uf || 'PB'; const cidade = emp?.perfil_fiscal?.cidade || '';
  let cache = null;
  async function carregar(forcar = false) {
    if (cache && !forcar && cache.emp === emp.id) return cache;
    const [contas, lancs, cfg0] = await Promise.all([S.store.finContas(emp.id), S.store.finLancs(emp.id), S.store.finConfig(emp.id)]);
    const cfg = { categorias: CATEGORIAS_PADRAO.map((c) => ({ ...c })), centros: [], socios: [], aprovacao: false, regraUtil: 'adia', orcamento: {}, ...(cfg0 || {}) };
    cache = { emp: emp.id, contas, lancs, cfg }; return cache;
  }
  const recarregar = () => { cache = null; irPara(S.view); };
  const salvarCfg = async (cfg) => { await S.store.salvarFinConfig(emp.id, cfg); toast('Salvo.'); };
  const erroTela = (e) => h('div', null, cabecalho('Financeiro', emp.razao), h('div', { class: 'msg warn' }, e.message));
  const kpi = (rot, v, sub, cls = '', onclick = null) => h('div', { class: 'nfk ' + cls + (onclick ? ' clic' : ''), onclick }, h('small', null, rot), h('b', null, v), sub ? h('em', null, sub) : null);
  const opt = (v, t, sel) => h('option', { value: v, selected: v === sel }, t);
  const nomeConta = (D, id) => D.contas.find((c) => c.id === id)?.nome || '';
  const abrirArq = async (p, nome) => { const w = window.open('', '_blank'); try { const u = await S.store.finLink(p, nome); if (w) w.location.href = u; else location.href = u; } catch (e) { w?.close(); toast(e.message); } };
  const copiar = (t, msg) => { try { navigator.clipboard.writeText(t); toast(msg || 'Copiado ✓'); try { navigator.vibrate?.(14); } catch { /* */ } } catch { /* */ } };

  // ---------------------------------------------------------------- lançar (pagar, receber) com repetição
  function formLanc(D, tipo, l = null, pre = {}) {
    const st = l ? { ...l } : { tipo, descricao: '', parceiro: '', parceiro_doc: '', valor: '', venc: hojeISO(), competencia: hojeISO().slice(0, 7), categoria: '', centro: '', conta_id: D.contas.find(ehCaixa)?.id || null, forma: '', codigo_barras: '', pix: '', obs: '', socio: '', ...pre };
    const rep = { modo: 'unico', vezes: 12, freq: 'mensal', ate: '', regra: 'venc', util: D.cfg.regraUtil || 'adia' };
    let anexo = null;
    const err = h('div', { class: 'small', style: { color: '#B42318', minHeight: '16px' } });
    const inp = (k, a = {}) => h('input', { class: 'input', value: st[k] ?? '', oninput: (e) => { st[k] = e.target.value; err.textContent = ''; }, ...a });
    const campo = (rot, el, cls = '') => h('label', { class: 'fn-c ' + cls }, h('small', null, rot), el);
    const cats = D.cfg.categorias.filter((c) => (tipo === 'receber' ? ['receita', 'financeiro', 'financiamento'].includes(c.grupo) : c.grupo !== 'receita'));
    const parceiros = [...new Set(D.lancs.filter((x) => x.tipo === tipo && x.parceiro).map((x) => x.parceiro))].slice(0, 300);
    const dlP = h('datalist', { id: 'fn-parc-l' }, ...parceiros.map((p) => h('option', { value: p })));
    const selCat = h('select', { class: 'input', id: 'fn-cat', onchange: (e) => { st.categoria = e.target.value; boxSocio.style.display = /pró-labore|distribuição|retirada/i.test(st.categoria) ? '' : 'none'; } }, opt('', 'Escolha', st.categoria),
      ...Object.keys(GRUPOS).map((g) => { const l2 = cats.filter((c) => c.grupo === g); return l2.length ? h('optgroup', { label: GRUPOS[g] }, ...l2.map((c) => opt(c.nome, c.nome, st.categoria))) : null; }).filter(Boolean));
    const boxSocio = campo('Sócio', h('select', { class: 'input', onchange: (e) => { st.socio = e.target.value; } }, opt('', 'Escolha o sócio', st.socio), ...D.cfg.socios.map((s) => opt(s, s, st.socio))));
    boxSocio.style.display = /pró-labore|distribuição|retirada/i.test(st.categoria) ? '' : 'none';
    // repetição (só no lançamento novo)
    const boxRep = h('div', { class: 'fn-rep' });
    const pintaRep = () => {
      const prev = rep.modo === 'unico' || !st.venc ? [] : datasDaSerie({ primeiro: st.venc, freq: rep.modo === 'parcelado' ? 'mensal' : rep.freq, vezes: rep.modo === 'recorrente' && rep.ate ? 240 : Number(rep.vezes) || 1, ate: rep.modo === 'recorrente' ? rep.ate : '', dia: rep.regra === 'fixo' ? dataDe(st.venc).getDate() : null, util: rep.util, uf, cidade });
      rc(boxRep, h('div', { class: 'seg', id: 'fn-rep-modo' }, ...[['unico', 'Uma vez'], ['parcelado', 'Parcelado'], ['recorrente', 'Recorrente']].map(([k, t]) => h('button', { type: 'button', class: rep.modo === k ? 'on' : '', onclick: () => { rep.modo = k; pintaRep(); } }, t))),
        rep.modo === 'unico' ? h('div', { class: 'fn-g2' }, campo('Se cair em fim de semana ou feriado', h('select', { class: 'input', id: 'fn-util1', onchange: (e) => { rep.util = e.target.value; } }, ...Object.entries(UTIL).map(([k, t]) => opt(k, t, rep.util))))) : null,
        rep.modo === 'parcelado' ? h('div', { class: 'fn-g2' }, campo('Número de parcelas', h('input', { class: 'input', type: 'number', min: '2', max: '120', id: 'fn-parcelas', value: rep.vezes, oninput: (e) => { rep.vezes = e.target.value; pintaPrev(); } })), campo('Valor', h('small', { class: 'muted' }, 'O valor acima é o de cada parcela'))) : null,
        rep.modo === 'recorrente' ? h('div', { class: 'fn-g2' }, campo('Repete', h('select', { class: 'input', id: 'fn-freq', onchange: (e) => { rep.freq = e.target.value; pintaPrev(); } }, ...Object.entries(FREQ).map(([k, t]) => opt(k, t, rep.freq)))),
          campo('Até (vazio = 12 vezes)', h('input', { class: 'input', type: 'date', id: 'fn-ate', value: rep.ate, oninput: (e) => { rep.ate = e.target.value; pintaPrev(); } }))) : null,
        rep.modo !== 'unico' ? h('div', { class: 'fn-g2' }, campo('Data de cada mês', h('select', { class: 'input', id: 'fn-regra', onchange: (e) => { rep.regra = e.target.value; pintaPrev(); } }, opt('venc', 'Pela data de vencimento', rep.regra), opt('fixo', `Dia fixo (todo dia ${st.venc ? dataDe(st.venc).getDate() : '…'})`, rep.regra))),
          campo('Se cair em fim de semana ou feriado', h('select', { class: 'input', id: 'fn-util', onchange: (e) => { rep.util = e.target.value; pintaPrev(); } }, ...Object.entries(UTIL).map(([k, t]) => opt(k, t, rep.util))))) : null,
        rep.modo !== 'unico' ? h('div', { class: 'fn-prev', id: 'fn-prev' }, prev.length ? `${prev.length} lançamento${prev.length > 1 ? 's' : ''}: ${prev.slice(0, 6).map((p) => dmy(p.venc).slice(0, 5) + (p.venc !== p.original ? '*' : '')).join(' · ')}${prev.length > 6 ? ' …' : ''}${prev.some((p) => p.venc !== p.original) ? ' (* ajustado ao dia útil)' : ''}` : '') : null);
    };
    const pintaPrev = () => pintaRep();
    let fecha = null;
    const salvar = async (b) => {
      if (!String(st.descricao).trim()) { err.textContent = 'Escreva a descrição.'; return; }
      const v = Number(String(st.valor).replace(',', '.')); if (!(v > 0)) { err.textContent = 'Informe o valor.'; return; }
      if (!st.venc) { err.textContent = 'Informe o vencimento.'; return; }
      b.disabled = true;
      try {
        if (anexo) { st.anexo = await S.store.finUpload(`${emp.id}/${Date.now().toString(36)}-${nomeArq(anexo.name)}`, anexo); st.anexo_nome = anexo.name; }
        const base = { empresa_id: emp.id, tipo, descricao: String(st.descricao).trim(), parceiro: String(st.parceiro || '').trim(), parceiro_doc: String(st.parceiro_doc || '').replace(/\D/g, '').slice(0, 14), valor: r2(v), competencia: st.competencia || st.venc.slice(0, 7), categoria: st.categoria || '', centro: st.centro || '', conta_id: st.conta_id || null,
          forma: st.forma || '', codigo_barras: String(st.codigo_barras || '').replace(/\s/g, ''), pix: st.pix || '', obs: st.obs || '', socio: st.socio || '', anexo: st.anexo || '', anexo_nome: st.anexo_nome || '', aprovacao: l ? l.aprovacao : D.cfg.aprovacao && tipo === 'pagar' ? 'pendente' : 'livre' };
        if (l) { await S.store.salvarFinLanc({ ...base, id: l.id, venc: st.venc }); toast('Alterado.'); }
        else if (rep.modo === 'unico') { await S.store.salvarFinLanc({ ...base, venc: ajustarDiaUtil(st.venc, rep.util, uf, cidade) }); toast(tipo === 'pagar' ? 'Conta a pagar lançada.' : 'Conta a receber lançada.'); }
        else {
          const ds = datasDaSerie({ primeiro: st.venc, freq: rep.modo === 'parcelado' ? 'mensal' : rep.freq, vezes: rep.modo === 'recorrente' && rep.ate ? 240 : Number(rep.vezes) || 12, ate: rep.modo === 'recorrente' ? rep.ate : '', dia: rep.regra === 'fixo' ? dataDe(st.venc).getDate() : null, util: rep.util, uf, cidade });
          const serie = novoId();
          await S.store.salvarFinLancs(ds.map((d, i) => ({ ...base, venc: d.venc, competencia: d.original.slice(0, 7), serie, parcela: i + 1, parcelas: ds.length, descricao: rep.modo === 'parcelado' ? `${base.descricao} (${i + 1}/${ds.length})` : base.descricao,
            recorrencia: rep.modo === 'recorrente' ? { freq: rep.freq, regra: rep.regra, util: rep.util, ate: rep.ate || null } : null, anexo: i === 0 ? base.anexo : '', anexo_nome: i === 0 ? base.anexo_nome : '' })));
          toast(`${ds.length} lançamentos criados.`);
        }
        fecha(); recarregar();
      } catch (e) { err.textContent = e.message; b.disabled = false; }
    };
    pintaRep();
    const bOk = h('button', { class: 'btn primary', id: 'fn-salvar', onclick: () => salvar(bOk) }, l ? 'Salvar' : 'Lançar');
    fecha = abrirModal(l ? 'Alterar lançamento' : tipo === 'pagar' ? 'Nova conta a pagar' : 'Nova conta a receber', [h('div', { class: 'fn-form' },
      campo('Descrição', inp('descricao', { id: 'fn-desc', maxlength: 160, placeholder: tipo === 'pagar' ? 'Ex.: Aluguel da loja' : 'Ex.: Venda a prazo · pedido 123' }), 'full'),
      h('div', { class: 'fn-g2' }, campo('Valor (R$)', inp('valor', { id: 'fn-valor', inputmode: 'decimal', type: 'number', step: '0.01', min: '0' })), campo('Vencimento', inp('venc', { id: 'fn-venc', type: 'date', oninput: (e) => { st.venc = e.target.value; if (!l) { st.competencia = e.target.value.slice(0, 7); pintaRep(); } } }))),
      h('div', { class: 'fn-g2' }, campo(tipo === 'pagar' ? 'Fornecedor' : 'Cliente', h('div', null, inp('parceiro', { id: 'fn-parc', list: 'fn-parc-l', maxlength: 160 }), dlP)), campo('CNPJ ou CPF (opcional)', inp('parceiro_doc', { id: 'fn-doc', inputmode: 'numeric', maxlength: 18 }))),
      h('div', { class: 'fn-g2' }, campo('Categoria', selCat), campo('Centro de custo', h('select', { class: 'input', onchange: (e) => { st.centro = e.target.value; } }, opt('', 'Nenhum', st.centro), ...D.cfg.centros.map((c) => opt(c, c, st.centro))))),
      boxSocio,
      h('div', { class: 'fn-g2' }, campo('Conta', h('select', { class: 'input', id: 'fn-conta', onchange: (e) => { st.conta_id = e.target.value || null; } }, opt('', 'Escolher ao pagar', st.conta_id || ''), ...D.contas.filter((c) => c.ativo !== false && (ehCaixa(c) || (tipo === 'pagar' && c.tipo === 'cartao'))).map((c) => opt(c.id, c.nome + (c.tipo === 'cartao' ? ' (cartão)' : ''), st.conta_id)))),
        campo('Competência', inp('competencia', { type: 'month' }))),
      tipo === 'pagar' ? h('div', { class: 'fn-g2' }, campo('Código de barras (opcional)', inp('codigo_barras', { id: 'fn-barras', inputmode: 'numeric', maxlength: 60 })), campo('Pix copia e cola (opcional)', inp('pix', { maxlength: 600 }))) : null,
      campo(tipo === 'pagar' ? 'Boleto ou nota (opcional)' : 'Documento (opcional)', h('input', { type: 'file', class: 'input', accept: 'application/pdf,image/*', onchange: (e) => { anexo = e.target.files?.[0] || null; } }), 'full'),
      l ? null : h('div', { class: 'fn-c full' }, h('small', null, 'Repetir'), boxRep),
      campo('Observação', h('textarea', { class: 'input', rows: 2, oninput: (e) => { st.obs = e.target.value; } }, st.obs || ''), 'full'), err)], [['__ok', null]], true);
    // botão principal no lugar do "OK" genérico
    const acts = [...document.querySelectorAll('.overlay .acts')].pop(); acts?.querySelector('button:last-child')?.remove(); acts?.append(bOk);
    setTimeout(() => document.getElementById('fn-desc')?.focus(), 60);
  }
  // baixa: pagar ou receber (data, valor, juros, multa, desconto, conta e comprovante)
  function formBaixa(D, l) {
    const st = { pago_em: hojeISO(), juros: 0, multa: 0, desconto: 0, conta_id: l.conta_id || D.contas.find(ehCaixa)?.id || null };
    let comp = null; const tot = h('b', { id: 'fn-bx-tot' }, brl(l.valor));
    const conta = () => { tot.textContent = brl(Number(l.valor) + Number(st.juros || 0) + Number(st.multa || 0) - Number(st.desconto || 0)); };
    const num = (k, rot) => h('label', { class: 'fn-c' }, h('small', null, rot), h('input', { class: 'input', type: 'number', step: '0.01', min: '0', value: st[k], oninput: (e) => { st[k] = Number(e.target.value) || 0; conta(); } }));
    const f = abrirModal(l.tipo === 'receber' ? 'Registrar recebimento' : 'Registrar pagamento', [h('div', { class: 'fn-form' },
      h('div', { class: 'fn-bxt' }, h('span', null, l.descricao, h('small', { class: 'muted' }, ` · vence ${dmy(l.venc)}`)), tot),
      h('div', { class: 'fn-g2' }, h('label', { class: 'fn-c' }, h('small', null, l.tipo === 'receber' ? 'Recebido em' : 'Pago em'), h('input', { class: 'input', type: 'date', id: 'fn-bx-data', value: st.pago_em, oninput: (e) => { st.pago_em = e.target.value; } })),
        h('label', { class: 'fn-c' }, h('small', null, 'Conta'), h('select', { class: 'input', id: 'fn-bx-conta', onchange: (e) => { st.conta_id = e.target.value || null; } }, opt('', 'Sem conta', st.conta_id || ''), ...D.contas.filter((c) => c.ativo !== false && (ehCaixa(c) || c.tipo === 'cartao')).map((c) => opt(c.id, c.nome, st.conta_id))))),
      h('div', { class: 'fn-g3' }, num('juros', 'Juros'), num('multa', 'Multa'), num('desconto', 'Desconto')),
      h('label', { class: 'fn-c full' }, h('small', null, 'Comprovante (opcional)'), h('input', { type: 'file', class: 'input', accept: 'application/pdf,image/*', onchange: (e) => { comp = e.target.files?.[0] || null; } })))],
    [['Confirmar', async () => {
      try {
        const extra = {}; if (comp) { extra.comprovante = await S.store.finUpload(`${emp.id}/${Date.now().toString(36)}-${nomeArq(comp.name)}`, comp); extra.comprovante_nome = comp.name; }
        await S.store.salvarFinLanc({ id: l.id, status: 'pago', pago_em: st.pago_em, conta_id: st.conta_id, juros: r2(st.juros), multa: r2(st.multa), desconto: r2(st.desconto), valor_pago: r2(Number(l.valor) + Number(st.juros) + Number(st.multa) - Number(st.desconto)), pago_por: S.eu || null, ...extra });
        f(); try { navigator.vibrate?.([10, 40, 18]); } catch { /* */ } toast(l.tipo === 'receber' ? 'Recebimento registrado ✓' : 'Pagamento registrado ✓'); recarregar();
      } catch (e) { toast(e.message); }
    }, 'primary']]);
  }
  async function excluirLanc(l) {
    const daSerie = l.serie ? (cache?.lancs || []).filter((x) => x.serie === l.serie && x.status !== 'pago' && x.venc >= l.venc) : [];
    if (daSerie.length > 1) {
      const f = abrirModal('Excluir lançamento', [h('p', null, `“${l.descricao}” faz parte de uma série.`)], [['Só este', async () => { f(); await S.store.excluirFinLanc(l.id); toast('Excluído.'); recarregar(); }], [`Este e os próximos (${daSerie.length})`, async () => { f(); for (const x of daSerie) await S.store.excluirFinLanc(x.id); toast(`${daSerie.length} excluídos.`); recarregar(); }, 'danger']]);
      return;
    }
    if (!(await confirmar({ titulo: 'Excluir este lançamento?', texto: `“${l.descricao}” · ${brl(l.valor)}. Não dá para desfazer.`, ok: 'Excluir', perigo: true }))) return;
    await S.store.excluirFinLanc(l.id); toast('Excluído.'); recarregar();
  }
  const acoesLanc = (D, l) => h('div', { class: 'fn-acts' },
    l.status === 'aberto' && l.aprovacao === 'pendente' ? h('button', { class: 'btn ghost xs', onclick: async () => { await S.store.salvarFinLanc({ id: l.id, aprovacao: 'aprovado', aprovado_por: S.eu || null, aprovado_em: new Date().toISOString() }); toast('Aprovado ✓'); recarregar(); } }, 'Aprovar') : null,
    l.status === 'aberto' && l.aprovacao !== 'pendente' ? h('button', { class: 'btn primary xs', onclick: () => formBaixa(D, l) }, l.tipo === 'receber' ? 'Receber' : 'Pagar') : null,
    l.status === 'aberto' && l.codigo_barras ? h('button', { class: 'btn ghost xs', title: 'Copiar o código de barras', onclick: () => copiar(l.codigo_barras, 'Código de barras copiado ✓') }, 'Código') : null,
    l.status === 'aberto' && l.pix ? h('button', { class: 'btn ghost xs', onclick: () => copiar(l.pix, 'Pix copiado ✓') }, 'Pix') : null,
    l.anexo ? h('button', { class: 'btn ghost xs', title: l.anexo_nome, onclick: () => abrirArq(l.anexo) }, icon('doc', 13)) : null,
    l.comprovante ? h('button', { class: 'btn ghost xs', title: 'Comprovante', onclick: () => abrirArq(l.comprovante) }, '✓') : null,
    l.status === 'pago' ? h('button', { class: 'btn ghost xs', onclick: async () => { await S.store.salvarFinLanc({ id: l.id, status: 'aberto', pago_em: null, valor_pago: null, juros: 0, multa: 0, desconto: 0 }); toast('Voltou para em aberto.'); recarregar(); } }, 'Desfazer') : h('button', { class: 'btn ghost xs', onclick: () => formLanc(D, l.tipo, l) }, 'Alterar'),
    h('button', { class: 'btn ghost xs fn-x', title: 'Excluir', onclick: () => excluirLanc(l) }, '×'));

  // ---------------------------------------------------------------- listas (pagar e receber)
  async function lista(tipo) {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const hoje = hojeISO(); const st = (S.finFiltro ||= {})[tipo] ||= { f: 'aberto', q: '', mes: '' };
    const corpo = h('div');
    const FILTROS = [['aberto', 'Em aberto'], ['vencidos', tipo === 'pagar' ? 'Vencidos' : 'Atrasados'], ['semana', 'Próximos 7 dias'], ['aprovar', 'A aprovar'], ['pagos', tipo === 'pagar' ? 'Pagos' : 'Recebidos'], ['todos', 'Todos']].filter(([k]) => k !== 'aprovar' || (tipo === 'pagar' && D.cfg.aprovacao));
    const passa = (l) => {
      if (l.tipo !== tipo) return false; const f = st.f;
      if (f === 'aberto' && l.status !== 'aberto') return false; if (f === 'vencidos' && !(l.status === 'aberto' && l.venc < hoje)) return false;
      if (f === 'semana' && !(l.status === 'aberto' && l.venc >= hoje && l.venc <= somaDias(hoje, 7))) return false; if (f === 'pagos' && l.status !== 'pago') return false;
      if (f === 'aprovar' && !(l.status === 'aberto' && l.aprovacao === 'pendente')) return false; if (f !== 'todos' && l.status === 'cancelado') return false;
      if (st.mes && (f === 'pagos' ? (l.pago_em || '').slice(0, 7) : l.venc.slice(0, 7)) !== st.mes) return false;
      const q = st.q.toLowerCase(); return !q || `${l.descricao} ${l.parceiro} ${l.categoria} ${l.centro}`.toLowerCase().includes(q);
    };
    const desenha = () => {
      const l = D.lancs.filter(passa).sort((a, b) => (st.f === 'pagos' ? String(b.pago_em).localeCompare(String(a.pago_em)) : a.venc.localeCompare(b.venc)));
      const tot = r2(l.reduce((t, x) => t + (x.status === 'pago' ? valorFinal(x) : Number(x.valor)), 0));
      const ab = D.lancs.filter((x) => x.tipo === tipo && x.status === 'aberto');
      rc(corpo,
        h('div', { class: 'nfks', style: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } },
          kpi('Em aberto', brl(ab.reduce((t, x) => t + Number(x.valor), 0)), `${ab.length} lançamento${ab.length === 1 ? '' : 's'}`, '', () => { st.f = 'aberto'; desenha(); }),
          kpi(tipo === 'pagar' ? 'Vencidos' : 'Atrasados', brl(ab.filter((x) => x.venc < hoje).reduce((t, x) => t + Number(x.valor), 0)), `${ab.filter((x) => x.venc < hoje).length} lançamento(s)`, ab.some((x) => x.venc < hoje) ? 'alerta' : 'ok', () => { st.f = 'vencidos'; desenha(); }),
          kpi('Hoje', brl(ab.filter((x) => x.venc === hoje).reduce((t, x) => t + Number(x.valor), 0)), 'vence hoje'),
          kpi('Próximos 7 dias', brl(ab.filter((x) => x.venc > hoje && x.venc <= somaDias(hoje, 7)).reduce((t, x) => t + Number(x.valor), 0)), 'a partir de amanhã', '', () => { st.f = 'semana'; desenha(); })),
        h('div', { class: 'fn-filtros' }, h('div', { class: 'seg' }, ...FILTROS.map(([k, t]) => h('button', { class: st.f === k ? 'on' : '', id: `fn-f-${k}`, onclick: () => { st.f = k; desenha(); } }, t))),
          h('input', { class: 'input fn-mes', type: 'month', value: st.mes, title: 'Mês', onchange: (e) => { st.mes = e.target.value; desenha(); } }),
          h('input', { class: 'input fn-q', placeholder: 'Buscar', value: st.q, oninput: (e) => { st.q = e.target.value; clearTimeout(desenha.t); desenha.t = setTimeout(desenha, 200); } })),
        l.length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl fn-tab' },
          h('thead', null, h('tr', null, h('th', null, 'Vencimento'), h('th', null, 'Descrição'), h('th', null, 'Categoria'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Situação'), h('th', null, ''))),
          h('tbody', null, ...l.map((x) => { const [sit, cor] = situacao(x, hoje); return h('tr', null, h('td', { class: 'num' }, dmy(x.venc), x.status === 'pago' ? h('div', { class: 'small muted' }, (x.tipo === 'receber' ? 'recebido ' : 'pago ') + dmy(x.pago_em)) : null),
            h('td', null, h('b', null, x.descricao), h('div', { class: 'small muted' }, [x.parceiro, x.parcelas ? `${x.parcela}/${x.parcelas}` : '', x.recorrencia ? '↻ recorrente' : '', x.origem ? 'do apura.' : ''].filter(Boolean).join(' · '))),
            h('td', null, x.categoria || '—', x.centro ? h('div', { class: 'small muted' }, x.centro) : null), h('td', { class: 'r num' }, h('b', null, brl(x.status === 'pago' ? valorFinal(x) : x.valor))),
            h('td', null, h('span', { class: 'pill ' + cor }, sit)), h('td', { class: 'r' }, acoesLanc(D, x))); }))),
          h('div', { class: 'cli-tot' }, h('span', null, `${l.length} lançamento${l.length === 1 ? '' : 's'}`), h('b', null, brl(tot))))
          : h('div', { class: 'vazio2' }, icon(tipo === 'pagar' ? 'pagar' : 'caixa', 28), h('b', null, D.lancs.some((x) => x.tipo === tipo) ? 'Nada neste filtro' : tipo === 'pagar' ? 'Nenhuma conta a pagar ainda' : 'Nenhuma conta a receber ainda'), h('p', null, D.lancs.some((x) => x.tipo === tipo) ? 'Troque o filtro acima.' : `Toque em “+ ${tipo === 'pagar' ? 'Conta a pagar' : 'Conta a receber'}” para começar. Dá para repetir todo mês.`)));
    };
    desenha();
    return h('div', null, cabecalho(tipo === 'pagar' ? 'Contas a pagar' : 'Contas a receber', `${emp.razao}${emp.estabelecimento ? ' · ' + emp.estabelecimento : ''}`, [h('button', { class: 'btn primary sm', id: 'fn-novo', onclick: () => formLanc(D, tipo) }, tipo === 'pagar' ? '+ Conta a pagar' : '+ Conta a receber')]), corpo);
  }

  // ---------------------------------------------------------------- visão geral (agenda do dia, saldos e o aviso de caixa negativo)
  async function painel() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const hoje = hojeISO(); const em30 = somaDias(hoje, 30);
    const disp = saldoDisponivel(D.contas, D.lancs); const F = fluxoDeCaixa(D.contas, D.lancs, hoje, em30, 'dia');
    const ab = D.lancs.filter((x) => x.status === 'aberto');
    const soma = (l) => r2(l.reduce((t, x) => t + Number(x.valor), 0));
    const pagHoje = ab.filter((x) => x.tipo === 'pagar' && x.venc <= hoje); const recHoje = ab.filter((x) => x.tipo === 'receber' && x.venc <= hoje);
    const prev30 = F.linhas.length ? F.linhas[F.linhas.length - 1].saldo : disp;
    const aprovar = ab.filter((x) => x.aprovacao === 'pendente');
    const item = (x) => { const [sit, cor] = situacao(x, hoje); return h('div', { class: 'fn-ag' }, h('span', { class: 'fn-agt ' + x.tipo }, x.tipo === 'pagar' ? '−' : '+'), h('span', null, h('b', null, x.descricao), h('small', { class: 'muted' }, [x.parceiro, dmy(x.venc)].filter(Boolean).join(' · '))), h('b', { class: 'num' }, brl(x.valor)), h('span', { class: 'pill ' + cor }, sit), acoesLanc(D, x)); };
    const proximos = ab.filter((x) => x.venc <= somaDias(hoje, 7)).sort((a, b) => a.venc.localeCompare(b.venc));
    return h('div', null, cabecalho('Financeiro', `${emp.razao}${emp.estabelecimento ? ' · ' + emp.estabelecimento : ''}`, [h('button', { class: 'btn ghost sm', id: 'fn-p-receber', onclick: () => formLanc(D, 'receber') }, '+ Receber'), h('button', { class: 'btn primary sm', id: 'fn-p-pagar', onclick: () => formLanc(D, 'pagar') }, '+ Pagar')]),
      !D.contas.length ? h('div', { class: 'msg info slim fn-dica' }, h('b', null, 'Comece cadastrando as contas: '), 'banco, caixa, cartões. Assim o apura. mostra os saldos e o fluxo de caixa. ', h('button', { class: 'lnk', onclick: () => irPara('fin_bancos') }, 'Cadastrar contas ›')) : null,
      F.negativo ? h('div', { class: 'msg warn fn-neg', id: 'fn-negativo' }, h('b', null, `Atenção: o caixa fica negativo em ${dmy(F.negativo.k)} `), `(${brl(F.negativo.saldo)}). Antecipe recebimentos ou reprograme pagamentos.`) : null,
      h('div', { class: 'nfks seis' },
        kpi('Saldo disponível', brl(disp), 'bancos, caixa e aplicações', disp < 0 ? 'alerta' : ''),
        kpi('A pagar hoje', brl(soma(pagHoje)), pagHoje.some((x) => x.venc < hoje) ? 'inclui vencidos' : 'vence hoje', pagHoje.length ? 'alerta' : '', () => irPara('fin_pagar')),
        kpi('A receber hoje', brl(soma(recHoje)), recHoje.some((x) => x.venc < hoje) ? 'inclui atrasados' : 'vence hoje', '', () => irPara('fin_receber')),
        kpi('Saldo previsto em 30 dias', brl(prev30), dmy(em30), prev30 < 0 ? 'alerta' : 'ok', () => irPara('fin_fluxo')),
        kpi('A pagar em 30 dias', brl(soma(ab.filter((x) => x.tipo === 'pagar' && x.venc <= em30))), `${ab.filter((x) => x.tipo === 'pagar' && x.venc <= em30).length} conta(s)`),
        kpi('A receber em 30 dias', brl(soma(ab.filter((x) => x.tipo === 'receber' && x.venc <= em30))), `${ab.filter((x) => x.tipo === 'receber' && x.venc <= em30).length} conta(s)`)),
      aprovar.length ? h('div', { class: 'card fn-box' }, h('h3', null, `Aguardando aprovação (${aprovar.length})`), ...aprovar.slice(0, 8).map(item)) : null,
      h('div', { class: 'card fn-box', id: 'fn-agenda' }, h('h3', null, 'Agenda dos próximos 7 dias'), proximos.length ? h('div', null, ...proximos.slice(0, 20).map(item)) : h('div', { class: 'vazio2 slim' }, icon('pend', 24), h('b', null, 'Nada vence nos próximos 7 dias'), h('p', null, 'Os lançamentos com vencimento aparecem aqui, do mais urgente para o menos urgente.'))),
      D.contas.length ? h('div', { class: 'card fn-box' }, h('h3', null, 'Saldos'), h('div', { class: 'fn-saldos' }, ...D.contas.filter((c) => c.ativo !== false).map((c) => { const s = saldos(D.contas, D.lancs)[c.id] || 0; return h('div', { class: 'fn-sl' }, icon(c.tipo === 'cartao' ? 'pagar' : 'dinheiro', 16), h('span', null, h('b', null, c.nome), h('small', { class: 'muted' }, TIPOS_CONTA[c.tipo])), h('b', { class: 'num' + (s < 0 ? ' neg' : '') }, brl(s))); }))) : null);
  }

  // ---------------------------------------------------------------- calendário financeiro (bolinhas por dia, lista do dia embaixo)
  async function calendario() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const hoje = hojeISO(); let mes = S.finMes || hoje.slice(0, 7); let sel = hoje.slice(0, 7) === mes ? hoje : null;
    const box = h('div');
    const desenha = () => {
      const [y, m] = mes.split('-').map(Number); const ini = new Date(y, m - 1, 1); ini.setDate(1 - ini.getDay());
      const cels = Array.from({ length: 42 }, (_, k) => { const d = new Date(ini); d.setDate(ini.getDate() + k); return iso(d); }); const ult = cels.findLastIndex((d) => Number(d.slice(5, 7)) === m); const n = Math.ceil((ult + 1) / 7) * 7;
      const doDia = (d) => D.lancs.filter((x) => x.status !== 'cancelado' && (x.status === 'pago' ? x.pago_em : x.venc) === d);
      const nomeMes = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      const lst = sel ? doDia(sel) : [];
      rc(box, h('div', { class: 'card fn-cal' }, h('div', { class: 'fn-calh' }, h('button', { class: 'btn ghost sm', onclick: () => { mes = iso(new Date(y, m - 2, 1)).slice(0, 7); S.finMes = mes; sel = null; desenha(); } }, '‹'), h('b', null, nomeMes[0].toUpperCase() + nomeMes.slice(1)), h('button', { class: 'btn ghost sm', onclick: () => { mes = iso(new Date(y, m, 1)).slice(0, 7); S.finMes = mes; sel = null; desenha(); } }, '›'),
        h('span', { class: 'fn-leg' }, h('i', { class: 'pg' }), 'a pagar', h('i', { class: 'rc' }), 'a receber', h('i', { class: 'ok' }), 'pago/recebido', h('i', { class: 'at' }), 'vencido')),
        h('div', { class: 'fn-grd' }, ...['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => h('div', { class: 'wd' }, d)), ...cels.slice(0, n).map((d) => { const l = doDia(d); const pg = l.filter((x) => x.tipo === 'pagar' && x.status === 'aberto'); const rcb = l.filter((x) => x.tipo === 'receber' && x.status === 'aberto'); const tot = r2(rcb.reduce((t, x) => t + Number(x.valor), 0) - pg.reduce((t, x) => t + Number(x.valor), 0));
          return h('button', { type: 'button', class: 'fn-dd' + (Number(d.slice(5, 7)) !== m ? ' o' : '') + (d === hoje ? ' h' : '') + (d === sel ? ' s' : ''), onclick: () => { sel = d; desenha(); } }, h('span', { class: 'n' }, String(Number(d.slice(8)))),
            h('span', { class: 'fn-dots' }, ...l.slice(0, 4).map((x) => h('i', { class: x.status === 'pago' ? 'ok' : x.venc < hoje ? 'at' : x.tipo === 'pagar' ? 'pg' : 'rc' }))), tot ? h('small', { class: 'fn-dt ' + (tot < 0 ? 'neg' : 'pos') }, (tot > 0 ? '+' : '−') + Math.abs(tot).toLocaleString('pt-BR', { maximumFractionDigits: 0 })) : null); }))),
        h('div', { class: 'card fn-box' }, h('h3', null, sel ? dataDe(sel).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Escolha um dia'),
          sel ? (lst.length ? h('div', null, ...lst.map((x) => { const [sit, cor] = situacao(x, hoje); return h('div', { class: 'fn-ag' }, h('span', { class: 'fn-agt ' + x.tipo }, x.tipo === 'pagar' ? '−' : '+'), h('span', null, h('b', null, x.descricao), h('small', { class: 'muted' }, x.parceiro || x.categoria || '')), h('b', { class: 'num' }, brl(x.status === 'pago' ? valorFinal(x) : x.valor)), h('span', { class: 'pill ' + cor }, sit), acoesLanc(D, x)); })) : h('small', { class: 'muted' }, 'Nada neste dia.')) : h('small', { class: 'muted' }, 'Toque num dia para ver o que vence.')));
    };
    desenha();
    return h('div', null, cabecalho('Calendário financeiro', 'Tudo o que vence e o que já foi pago, dia a dia', [h('button', { class: 'btn primary sm', onclick: () => formLanc(D, 'pagar') }, '+ Pagar')]), box);
  }

  // ---------------------------------------------------------------- fluxo de caixa
  async function fluxo() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const hoje = hojeISO(); const st = S.finFluxo ||= { grao: 'dia', dias: 30, passado: 0 };
    const box = h('div');
    const desenha = () => {
      const ini = somaDias(hoje, -st.passado); const fim = somaDias(hoje, st.dias); const F = fluxoDeCaixa(D.contas, D.lancs, ini, fim, st.grao);
      const max = Math.max(1, ...F.linhas.map((x) => Math.max(x.entra + x.entraPrev, x.sai + x.saiPrev)));
      const rot = (k) => (st.grao === 'mes' ? compLonga(k) : st.grao === 'semana' ? `semana de ${dmy(k).slice(0, 5)}` : dmy(k).slice(0, 5));
      rc(box, h('div', { class: 'fn-filtros' }, h('div', { class: 'seg' }, ...[['dia', 'Por dia'], ['semana', 'Por semana'], ['mes', 'Por mês']].map(([k, t]) => h('button', { class: st.grao === k ? 'on' : '', onclick: () => { st.grao = k; desenha(); } }, t))),
        h('div', { class: 'seg' }, ...[[30, '30 dias'], [60, '60 dias'], [90, '90 dias'], [180, '6 meses']].map(([k, t]) => h('button', { class: st.dias === k ? 'on' : '', onclick: () => { st.dias = k; desenha(); } }, t))),
        h('div', { class: 'seg' }, ...[[0, 'Só futuro'], [30, '+ 30 dias passados'], [90, '+ 90 dias passados']].map(([k, t]) => h('button', { class: st.passado === k ? 'on' : '', onclick: () => { st.passado = k; desenha(); } }, t)))),
        F.negativo ? h('div', { class: 'msg warn' }, h('b', null, `O caixa fica negativo em ${rot(F.negativo.k)}: `), brl(F.negativo.saldo)) : h('div', { class: 'msg ok slim' }, 'O caixa não fica negativo neste período ✓'),
        h('div', { class: 'card fn-box' }, h('div', { class: 'small muted', style: { marginBottom: '8px' } }, `Saldo inicial ${brl(F.saldoIni)} · realizado (pago e recebido) e previsto (em aberto)`),
          F.linhas.length ? h('div', { class: 'fn-barras' }, ...F.linhas.map((x) => h('div', { class: 'fn-bl' }, h('small', null, rot(x.k)),
            h('div', { class: 'fn-bb' }, h('i', { class: 'e', style: { width: (x.entra / max * 100) + '%' } }), h('i', { class: 'ep', style: { width: (x.entraPrev / max * 100) + '%' } })),
            h('div', { class: 'fn-bb' }, h('i', { class: 's', style: { width: (x.sai / max * 100) + '%' } }), h('i', { class: 'sp', style: { width: (x.saiPrev / max * 100) + '%' } })),
            h('b', { class: 'num' + (x.saldo < 0 ? ' neg' : '') }, brl(x.saldo))))) : h('small', { class: 'muted' }, 'Sem movimento neste período.'),
          h('div', { class: 'fn-leg2' }, h('span', null, h('i', { class: 'e' }), 'entrou'), h('span', null, h('i', { class: 'ep' }), 'a receber'), h('span', null, h('i', { class: 's' }), 'saiu'), h('span', null, h('i', { class: 'sp' }), 'a pagar'))),
        h('div', { class: 'tcard' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Período'), h('th', { class: 'r' }, 'Entradas'), h('th', { class: 'r' }, 'Saídas'), h('th', { class: 'r' }, 'A receber'), h('th', { class: 'r' }, 'A pagar'), h('th', { class: 'r' }, 'Saldo'))),
          h('tbody', null, ...F.linhas.map((x) => h('tr', null, h('td', null, rot(x.k)), h('td', { class: 'r num' }, brl(x.entra)), h('td', { class: 'r num' }, brl(x.sai)), h('td', { class: 'r num' }, brl(x.entraPrev)), h('td', { class: 'r num' }, brl(x.saiPrev)), h('td', { class: 'r num' }, h('b', { class: x.saldo < 0 ? 'neg' : '' }, brl(x.saldo)))))))));
    };
    desenha();
    return h('div', null, cabecalho('Fluxo de caixa', 'O que entrou e saiu e o que ainda vai entrar e sair, com o saldo dia a dia'), box);
  }

  // ---------------------------------------------------------------- bancos, caixa, cartões, empréstimos e aplicações
  async function bancos() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const S0 = saldos(D.contas, D.lancs);
    const formConta = (tipo, c = null) => {
      const st = c ? { ...c, dados: { ...(c.dados || {}) } } : { empresa_id: emp.id, tipo, nome: '', saldo_inicial: 0, saldo_data: hojeISO(), dados: {}, ativo: true };
      const d = st.dados; const inp = (k, rot, a = {}, alvo = st) => h('label', { class: 'fn-c' }, h('small', null, rot), h('input', { class: 'input', value: alvo[k] ?? '', oninput: (e) => { alvo[k] = a.type === 'number' ? Number(e.target.value) || 0 : e.target.value; }, ...a }));
      const extra = tipo === 'banco' ? [h('div', { class: 'fn-g3' }, inp('banco', 'Banco', {}, d), inp('agencia', 'Agência', {}, d), inp('numero', 'Conta', {}, d))]
        : tipo === 'cartao' ? [h('div', { class: 'fn-g2' }, inp('fecha', 'Dia do fechamento', { type: 'number', min: '1', max: '31' }, d), inp('vence', 'Dia do vencimento', { type: 'number', min: '1', max: '31' }, d)), inp('limite', 'Limite (R$)', { type: 'number', step: '0.01' }, d)]
          : tipo === 'emprestimo' ? [h('div', { class: 'fn-g3' }, inp('valor', 'Valor recebido (R$)', { type: 'number', step: '0.01' }, d), inp('taxa', 'Juros ao mês (%)', { type: 'number', step: '0.01' }, d), inp('parcelas', 'Parcelas', { type: 'number', min: '1' }, d)), inp('primeira', 'Vencimento da 1ª parcela', { type: 'date' }, d), h('small', { class: 'muted' }, 'O apura. cria as parcelas (tabela Price) em Contas a pagar, separando juros de amortização.')]
            : tipo === 'aplicacao' ? [inp('instituicao', 'Banco ou corretora', {}, d)] : [];
      const f = abrirModal(c ? 'Alterar conta' : `Nova ${TIPOS_CONTA[tipo].toLowerCase()}`, [h('div', { class: 'fn-form' }, inp('nome', 'Nome', { id: 'fn-c-nome', placeholder: tipo === 'banco' ? 'Ex.: Banco do Brasil' : tipo === 'cartao' ? 'Ex.: Cartão Nubank' : '' }),
        ['banco', 'caixa', 'aplicacao'].includes(tipo) ? h('div', { class: 'fn-g2' }, inp('saldo_inicial', 'Saldo inicial (R$)', { type: 'number', step: '0.01' }), inp('saldo_data', 'Na data', { type: 'date' })) : null,
        ...extra, inp('contaContabil', 'Conta contábil (para exportar à contabilidade)', { placeholder: 'Ex.: 1.1.1.02' }, d))],
      [...(c ? [['Excluir', async () => { if (!(await confirmar({ titulo: 'Excluir esta conta?', texto: 'Os lançamentos ficam, só sem a conta.', ok: 'Excluir', perigo: true }))) return; await S.store.excluirFinConta(c.id); f(); recarregar(); }]] : []),
        ['Salvar', async () => {
          if (!String(st.nome).trim()) { toast('Dê um nome à conta.'); return; }
          try {
            const r = await S.store.salvarFinConta({ ...st, nome: st.nome.trim() });
            if (!c && tipo === 'emprestimo' && d.valor > 0 && d.parcelas > 0 && d.primeira) {
              const tab = tabelaPrice(Number(d.valor), Number(d.taxa) || 0, Number(d.parcelas)); const ds = datasDaSerie({ primeiro: d.primeira, freq: 'mensal', vezes: tab.length, util: 'adia', uf, cidade }); const serie = novoId();
              await S.store.salvarFinLancs(tab.map((p, i) => ({ empresa_id: emp.id, tipo: 'pagar', descricao: `${st.nome} · parcela ${p.n}/${tab.length}`, parceiro: st.nome, valor: p.parcela, venc: ds[i].venc, competencia: ds[i].original.slice(0, 7), categoria: 'Empréstimos (parcelas)', obs: `Juros ${brl(p.juros)} · amortização ${brl(p.amortizacao)} · saldo devedor ${brl(p.saldo)}`, serie, parcela: p.n, parcelas: tab.length, origem: 'emprestimo', origem_id: `${r.id}-${p.n}`, conta_id: null })));
              toast(`${tab.length} parcelas lançadas em Contas a pagar.`);
            } else toast('Conta salva.');
            f(); recarregar();
          } catch (e) { toast(e.message); }
        }, 'primary']]);
    };
    const transferir = () => {
      const st = { de: D.contas.find(ehCaixa)?.id || '', para: '', valor: '', data: hojeISO() }; const cs = D.contas.filter(ehCaixa);
      const sel = (k, rot) => h('label', { class: 'fn-c' }, h('small', null, rot), h('select', { class: 'input', onchange: (e) => { st[k] = e.target.value; } }, opt('', 'Escolha', st[k]), ...cs.map((c) => opt(c.id, c.nome, st[k]))));
      const f = abrirModal('Transferência entre contas', [h('div', { class: 'fn-form' }, h('p', { class: 'small muted' }, 'Não é despesa nem receita: só muda o dinheiro de lugar (inclui aplicar e resgatar).'), h('div', { class: 'fn-g2' }, sel('de', 'De'), sel('para', 'Para')),
        h('div', { class: 'fn-g2' }, h('label', { class: 'fn-c' }, h('small', null, 'Valor (R$)'), h('input', { class: 'input', type: 'number', step: '0.01', oninput: (e) => { st.valor = e.target.value; } })), h('label', { class: 'fn-c' }, h('small', null, 'Data'), h('input', { class: 'input', type: 'date', value: st.data, oninput: (e) => { st.data = e.target.value; } }))))],
      [['Transferir', async () => { const v = Number(st.valor); if (!st.de || !st.para || st.de === st.para || !(v > 0)) { toast('Escolha as duas contas e o valor.'); return; } await S.store.salvarFinLanc({ empresa_id: emp.id, tipo: 'transferencia', descricao: `Transferência: ${nomeConta(D, st.de)} → ${nomeConta(D, st.para)}`, valor: r2(v), venc: st.data, pago_em: st.data, status: 'pago', valor_pago: r2(v), conta_id: st.de, conta_destino: st.para, competencia: st.data.slice(0, 7) }); f(); toast('Transferência registrada.'); recarregar(); }, 'primary']]);
    };
    // faturas do cartão: compras pagas com o cartão viram uma conta a pagar no vencimento da fatura
    const faturas = (c) => {
      const fe = Number(c.dados?.fecha) || 1, ve = Number(c.dados?.vence) || 10; const por = {};
      for (const l of D.lancs.filter((x) => x.conta_id === c.id && x.tipo === 'pagar' && x.origem !== 'fatura')) { const f2 = faturaDaCompra(l.status === 'pago' ? l.pago_em || l.venc : l.venc, fe, ve); (por[f2.venc] ||= { ...f2, itens: [], total: 0 }).itens.push(l); por[f2.venc].total = r2(por[f2.venc].total + Number(l.valor)); }
      return Object.values(por).sort((a, b) => b.venc.localeCompare(a.venc));
    };
    const gerarFatura = async (c, F2) => {
      try { await S.store.salvarFinLanc({ empresa_id: emp.id, tipo: 'pagar', descricao: `Fatura ${c.nome} · ${compLonga(F2.ref)}`, parceiro: c.nome, valor: F2.total, venc: ajustarDiaUtil(F2.venc, 'adia', uf, cidade), competencia: F2.ref, categoria: '', origem: 'fatura', origem_id: `${c.id}-${F2.venc}`, obs: `${F2.itens.length} compra(s): ${F2.itens.map((i) => i.descricao).join('; ').slice(0, 1500)}` }); toast('Fatura lançada em Contas a pagar.'); recarregar(); }
      catch (e) { toast(/duplicate|unique/i.test(e.message) ? 'Esta fatura já foi lançada.' : e.message); }
    };
    const grupos = Object.keys(TIPOS_CONTA).map((t) => ({ t, l: D.contas.filter((c) => c.tipo === t) }));
    return h('div', null, cabecalho('Bancos e cartões', 'Contas bancárias, caixa, cartões de crédito, empréstimos e aplicações', [h('button', { class: 'btn ghost sm', id: 'fn-transf', onclick: transferir }, '⇄ Transferir')]),
      h('div', { class: 'nfks', style: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } }, kpi('Saldo disponível', brl(saldoDisponivel(D.contas, D.lancs)), 'bancos, caixa e aplicações'),
        kpi('Faturas em aberto', brl(D.lancs.filter((x) => x.origem === 'fatura' && x.status === 'aberto').reduce((t, x) => t + Number(x.valor), 0)), 'cartões'),
        kpi('Empréstimos a pagar', brl(D.lancs.filter((x) => x.origem === 'emprestimo' && x.status === 'aberto').reduce((t, x) => t + Number(x.valor), 0)), 'parcelas em aberto')),
      ...grupos.map(({ t, l }) => h('div', { class: 'card fn-box' }, h('div', { class: 'fn-bh' }, h('h3', null, TIPOS_CONTA[t] + (l.length > 1 ? 's' : '')), h('button', { class: 'btn ghost sm', id: 'fn-nova-' + t, onclick: () => formConta(t) }, '+ Adicionar')),
        l.length ? h('div', null, ...l.map((c) => h('div', { class: 'fn-conta' }, h('div', { class: 'fn-sl' }, icon(t === 'cartao' ? 'pagar' : 'dinheiro', 16), h('span', null, h('b', null, c.nome), h('small', { class: 'muted' }, t === 'banco' ? [c.dados?.banco, c.dados?.agencia && 'ag. ' + c.dados.agencia, c.dados?.numero && 'cc ' + c.dados.numero].filter(Boolean).join(' · ') : t === 'cartao' ? `fecha dia ${c.dados?.fecha || '?'} · vence dia ${c.dados?.vence || '?'}` : t === 'emprestimo' ? `${brl(c.dados?.valor)} em ${c.dados?.parcelas || '?'}x · ${c.dados?.taxa || 0}% ao mês` : '')),
          ['banco', 'caixa', 'aplicacao'].includes(t) ? h('b', { class: 'num' + ((S0[c.id] || 0) < 0 ? ' neg' : '') }, brl(S0[c.id] || 0)) : t === 'emprestimo' ? h('b', { class: 'num' }, `${brl(D.lancs.filter((x) => x.origem === 'emprestimo' && String(x.origem_id).startsWith(c.id) && x.status === 'aberto').reduce((s, x) => s + Number(x.valor), 0))} a pagar`) : null,
          h('button', { class: 'btn ghost xs', onclick: () => formConta(t, c) }, 'Alterar')),
          t === 'cartao' ? h('div', { class: 'fn-fat' }, ...faturas(c).slice(0, 4).map((F2) => { const lanc = D.lancs.find((x) => x.origem === 'fatura' && x.origem_id === `${c.id}-${F2.venc}`); return h('div', { class: 'fn-fl' }, h('span', null, `Fatura de ${compLonga(F2.ref)} · vence ${dmy(F2.venc)} · ${F2.itens.length} compra(s)`), h('b', { class: 'num' }, brl(F2.total)), lanc ? h('span', { class: 'pill ' + situacao(lanc)[1] }, situacao(lanc)[0]) : h('button', { class: 'btn ghost xs', onclick: () => gerarFatura(c, F2) }, 'Lançar fatura')); }), faturas(c).length ? null : h('small', { class: 'muted' }, 'Lance as compras em Contas a pagar escolhendo este cartão como conta: elas caem na fatura certa.')) : null)))
          : h('small', { class: 'muted' }, t === 'banco' ? 'Nenhuma conta bancária.' : t === 'caixa' ? 'Nenhum caixa.' : t === 'cartao' ? 'Nenhum cartão.' : t === 'emprestimo' ? 'Nenhum empréstimo.' : 'Nenhuma aplicação.'))));
  }

  // ---------------------------------------------------------------- conciliação bancária (extrato OFX)
  async function concil() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const cs = D.contas.filter((c) => ['banco', 'aplicacao'].includes(c.tipo));
    const st = S.finConcil ||= { conta: cs[0]?.id || '', itens: null, nome: '' };
    const box = h('div');
    const desenha = () => {
      const res = st.itens ? conciliar(st.itens, D.lancs, st.conta) : [];
      const n = (s) => res.filter((x) => x.sit === s).length;
      rc(box, h('div', { class: 'fn-filtros' }, h('select', { class: 'input', id: 'fn-cc-conta', style: { maxWidth: '260px' }, onchange: (e) => { st.conta = e.target.value; desenha(); } }, ...cs.map((c) => opt(c.id, c.nome, st.conta))),
        h('label', { class: 'btn primary sm', for: 'fn-ofx' }, icon('upload', 14), 'Importar extrato (OFX)'), h('input', { type: 'file', id: 'fn-ofx', accept: '.ofx,.OFX,.txt', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files?.[0]; if (!f) return; const t = await f.text(); const o = lerOFX(t); if (!o.itens.length) { toast('Não encontrei lançamentos neste arquivo. Use o extrato em OFX do internet banking.'); return; } st.itens = o.itens; st.nome = f.name; desenha(); } })),
        !cs.length ? h('div', { class: 'msg info slim' }, 'Cadastre a conta bancária em Bancos e cartões para conciliar.') : null,
        !st.itens ? h('div', { class: 'vazio2' }, icon('conf', 28), h('b', null, 'Importe o extrato do banco'), h('p', null, 'Baixe o extrato em OFX no internet banking. O apura. encontra o lançamento de cada linha (mesmo valor, data próxima) e dá baixa no que já foi pago.'))
          : h('div', null, h('div', { class: 'nfks', style: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } }, kpi('Já conciliados', String(n('conciliado')), 'baixados antes', 'ok'), kpi('Encontrados', String(n('sugerido')), 'confirme a baixa', n('sugerido') ? 'alerta' : ''), kpi('Sem lançamento', String(n('novo')), 'crie ou ignore')),
            n('sugerido') ? h('button', { class: 'btn primary sm', id: 'fn-cc-todos', style: { margin: '6px 0 10px' }, onclick: async () => { for (const x of res.filter((y) => y.sit === 'sugerido')) await baixarOfx(x); toast('Conciliado ✓'); recarregarConcil(); } }, `Confirmar os ${n('sugerido')} encontrados`) : null,
            h('div', { class: 'tcard' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'No extrato'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'No apura.'), h('th', null, ''))),
              h('tbody', null, ...res.map((x) => h('tr', null, h('td', { class: 'num' }, dmy(x.data)), h('td', null, x.memo || '—'), h('td', { class: 'r num' }, h('b', { class: x.valor < 0 ? 'neg' : 'pos' }, brl(x.valor))),
                h('td', null, x.lanc ? h('span', null, h('b', null, x.lanc.descricao), h('small', { class: 'muted', style: { display: 'block' } }, `${x.lanc.status === 'pago' ? 'pago em ' + dmy(x.lanc.pago_em) : 'vence ' + dmy(x.lanc.venc)}`)) : h('small', { class: 'muted' }, 'nenhum lançamento')),
                h('td', { class: 'r' }, x.sit === 'conciliado' ? h('span', { class: 'pill green' }, 'Conciliado') : x.sit === 'sugerido' ? h('button', { class: 'btn primary xs', onclick: async () => { await baixarOfx(x); toast('Conciliado ✓'); recarregarConcil(); } }, 'Confirmar') : h('button', { class: 'btn ghost xs', onclick: () => criarDoOfx(x) }, 'Criar lançamento')))))))));
    };
    const baixarOfx = async (x) => { const l = x.lanc; await S.store.salvarFinLanc({ id: l.id, ofx_id: x.id, ...(l.status === 'pago' ? {} : { status: 'pago', pago_em: x.data, valor_pago: Math.abs(x.valor), conta_id: st.conta || l.conta_id }) }); };
    const recarregarConcil = async () => { cache = null; D = await carregar(); desenha(); };
    const criarDoOfx = (x) => { formLanc(D, x.valor < 0 ? 'pagar' : 'receber', null, { descricao: x.memo || 'Lançamento do extrato', valor: String(Math.abs(x.valor)), venc: x.data, conta_id: st.conta }); };
    desenha();
    return h('div', null, cabecalho('Conciliação bancária', 'Confira o extrato do banco com os lançamentos e dê baixa de uma vez'), box);
  }

  // ---------------------------------------------------------------- relatórios: DRE, DFC, orçamento, indicadores, sócios, relatórios e exportação
  async function relat() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const st = S.finRel ||= { aba: 'dre', regime: 'competencia', fim: hojeISO().slice(0, 7), n: innerWidth <= 760 ? 3 : 6 };
    const box = h('div');
    const meses = () => { const out = []; const [y, m] = st.fim.split('-').map(Number); for (let i = st.n - 1; i >= 0; i--) out.push(iso(new Date(y, m - 1 - i, 1)).slice(0, 7)); return out; };
    const tabMeses = (linhas, ms) => h('div', { class: 'tcard fn-rolar' }, h('table', { class: 'tbl fn-dre', 'data-rot': '0' }, h('thead', null, h('tr', null, h('th', null, ''), ...ms.map((m) => h('th', { class: 'r' }, compLonga(m).replace(/\/\d{4}$/, '/' + m.slice(2, 4)))))),
      h('tbody', null, ...linhas.map(([rot, f, cls]) => h('tr', { class: cls || '' }, h('td', null, rot), ...ms.map((m) => { const v = f(m); return h('td', { class: 'r num' + (v < 0 ? ' neg' : '') }, v ? brl(v) : '—'); }))))));
    const desenha = () => {
      const ms = meses(); const ini = ms[0] + '-01'; const fimD = (() => { const [y, m] = st.fim.split('-').map(Number); return iso(new Date(y, m, 0)); })();
      let conteudo;
      if (st.aba === 'dre') {
        const T = dre(D.lancs, D.cfg.categorias, ms, st.regime);
        conteudo = h('div', null, h('div', { class: 'seg', style: { marginBottom: '10px' } }, ...[['competencia', 'Por competência'], ['caixa', 'Pelo pagamento (caixa)']].map(([k, t]) => h('button', { class: st.regime === k ? 'on' : '', onclick: () => { st.regime = k; desenha(); } }, t))),
          tabMeses([['Receitas', (m) => T[m].receita], ['(−) Impostos sobre vendas', (m) => T[m].imposto], ['= Receita líquida', (m) => T[m].liquida, 'sub'], ['(−) Custos', (m) => T[m].custo], ['= Lucro bruto', (m) => T[m].bruto, 'sub'], ['(−) Despesas', (m) => T[m].despesa], ['= Resultado operacional', (m) => T[m].operacional, 'sub'], ['(±) Resultado financeiro', (m) => T[m].financeiro], ['= Resultado do mês', (m) => T[m].resultado, 'tot'], ['(−) Pró-labore e distribuição', (m) => T[m].socios], ['= Depois dos sócios', (m) => T[m].aposSocios, 'sub']], ms),
          h('small', { class: 'muted' }, 'DRE gerencial: vem dos lançamentos do Financeiro. Não substitui a DRE contábil.'));
      } else if (st.aba === 'dfc') {
        const R = dfc(D.lancs, D.cfg.categorias, ini, fimD); const lin = (atv) => Object.entries(R.linhas).filter(([k]) => k.startsWith(atv + '|')).map(([k, v]) => h('tr', null, h('td', { style: { paddingLeft: '22px' } }, k.split('|')[1]), h('td', { class: 'r num' + (v < 0 ? ' neg' : '') }, brl(v))));
        conteudo = h('div', { class: 'tcard' }, h('table', { class: 'tbl fn-dre', 'data-rot': '0' }, h('tbody', null, h('tr', { class: 'sub' }, h('td', null, 'Atividades operacionais'), h('td', { class: 'r num' }, brl(R.operacional))), ...lin('operacional'), h('tr', { class: 'sub' }, h('td', null, 'Atividades de investimento'), h('td', { class: 'r num' }, brl(R.investimento))), ...lin('investimento'),
          h('tr', { class: 'sub' }, h('td', null, 'Atividades de financiamento (inclui sócios)'), h('td', { class: 'r num' }, brl(R.financiamento))), ...lin('financiamento'), h('tr', { class: 'tot' }, h('td', null, `Variação do caixa · ${dmy(ini)} a ${dmy(fimD)}`), h('td', { class: 'r num' }, brl(R.total))))));
      } else if (st.aba === 'orc') {
        const orc = D.cfg.orcamento || {}; const T = dre(D.lancs, D.cfg.categorias, ms, 'competencia');
        const cats = D.cfg.categorias.filter((c) => !['investimento', 'financiamento'].includes(c.grupo));
        conteudo = h('div', null, h('p', { class: 'small muted' }, 'Quanto pretende gastar (ou receber) por mês em cada categoria. A tabela compara com o realizado do último mês escolhido.'),
          h('div', { class: 'tcard' }, h('table', { class: 'tbl', 'data-rot': '0' }, h('thead', null, h('tr', null, h('th', null, 'Categoria'), h('th', { class: 'r' }, 'Orçado por mês'), h('th', { class: 'r' }, `Realizado ${compLonga(st.fim)}`), h('th', { class: 'r' }, 'Diferença'))),
            h('tbody', null, ...cats.map((c) => { const real = Math.abs(T[st.fim]?.porCat[c.nome] || 0); const o = Number(orc[c.nome]) || 0; const dif = r2(o - real); return h('tr', null, h('td', null, c.nome, h('small', { class: 'muted' }, ' · ' + GRUPOS[c.grupo])), h('td', { class: 'r' }, h('input', { class: 'input num', type: 'number', step: '0.01', value: o || '', style: { width: '120px' }, onchange: (e) => { orc[c.nome] = Number(e.target.value) || 0; D.cfg.orcamento = orc; S.store.salvarFinConfig(emp.id, D.cfg).catch((er) => toast(er.message)); desenha(); } })), h('td', { class: 'r num' }, brl(real)), h('td', { class: 'r num' + (o && dif < 0 ? ' neg' : '') }, o ? brl(dif) : '—')); })))));
      } else if (st.aba === 'ind') {
        const I = indicadores(D.lancs); const T = dre(D.lancs, D.cfg.categorias, ms, 'competencia'); const at = T[st.fim]; const ant = T[ms[ms.length - 2]];
        const top = Object.entries(at?.porCat || {}).filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).slice(0, 8);
        const porForn = {}; for (const l of D.lancs.filter((x) => x.tipo === 'pagar' && x.status !== 'cancelado' && (x.competencia || x.venc.slice(0, 7)) === st.fim)) porForn[l.parceiro || '(sem fornecedor)'] = r2((porForn[l.parceiro || '(sem fornecedor)'] || 0) + Number(l.valor));
        conteudo = h('div', null, h('div', { class: 'nfks seis' }, kpi('Prazo médio de pagamento', I.pmp == null ? '—' : `${I.pmp} dias`, 'do lançamento ao pagamento'), kpi('Prazo médio de recebimento', I.pmr == null ? '—' : `${I.pmr} dias`, 'do lançamento ao recebimento'),
          kpi('Inadimplência', brl(I.inadimplencia), `${I.inadPct.toLocaleString('pt-BR')}% do que há a receber · ${I.atrasados} atrasado(s)`, I.atrasados ? 'alerta' : 'ok'), kpi('Resultado do mês', brl(at?.resultado || 0), compLonga(st.fim), (at?.resultado || 0) < 0 ? 'alerta' : 'ok'),
          kpi('Mês anterior', brl(ant?.resultado || 0), ant && at ? `variação ${brl((at.resultado || 0) - (ant.resultado || 0))}` : ''), kpi('Receitas do mês', brl(at?.receita || 0), ant ? `antes ${brl(ant.receita)}` : '')),
          h('div', { class: 'fn-2col' }, h('div', { class: 'card fn-box' }, h('h3', null, 'Maiores despesas do mês'), ...top.map(([k, v]) => h('div', { class: 'fn-rk' }, h('span', null, k), h('b', { class: 'num' }, brl(-v))))),
            h('div', { class: 'card fn-box' }, h('h3', null, 'Maiores fornecedores do mês'), ...Object.entries(porForn).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => h('div', { class: 'fn-rk' }, h('span', null, k), h('b', { class: 'num' }, brl(v)))))));
      } else if (st.aba === 'socios') {
        const ano = st.fim.slice(0, 4); const doAno = D.lancs.filter((l) => l.tipo === 'pagar' && l.status === 'pago' && (l.pago_em || '').startsWith(ano) && D.cfg.categorias.find((c) => c.nome === l.categoria)?.grupo === 'socios');
        const por = {}; for (const l of doAno) { const s = l.socio || '(sócio não informado)'; (por[s] ||= {})[l.categoria] = r2((por[s][l.categoria] || 0) + valorFinal(l)); }
        const cats = [...new Set(doAno.map((l) => l.categoria))];
        conteudo = doAno.length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl', 'data-rot': '0' }, h('thead', null, h('tr', null, h('th', null, `Sócio · ${ano}`), ...cats.map((c) => h('th', { class: 'r' }, c)), h('th', { class: 'r' }, 'Total'))),
          h('tbody', null, ...Object.entries(por).map(([s, v]) => h('tr', null, h('td', null, h('b', null, s)), ...cats.map((c) => h('td', { class: 'r num' }, brl(v[c] || 0))), h('td', { class: 'r num' }, h('b', null, brl(Object.values(v).reduce((t, x) => t + x, 0)))))))))
          : h('div', { class: 'vazio2' }, icon('users', 26), h('b', null, `Nada pago aos sócios em ${ano}`), h('p', null, 'Use as categorias Pró-labore, Distribuição de lucros ou Retirada de sócio e escolha o sócio no lançamento.'));
      } else if (st.aba === 'lista') {
        const tipos = { pagas: ['pagar', 'pago'], apagar: ['pagar', 'aberto'], recebidas: ['receber', 'pago'], areceber: ['receber', 'aberto'] };
        const sel = st.lista ||= 'pagas'; const [tp, sit] = tipos[sel]; const per = (l) => (sit === 'pago' ? (l.pago_em || '') : l.venc).slice(0, 10);
        const l = D.lancs.filter((x) => x.tipo === tp && x.status === sit && per(x) >= ini && per(x) <= fimD).sort((a, b) => per(a).localeCompare(per(b)));
        const agrup = st.agrup ||= 'nenhum'; const g = {}; if (agrup !== 'nenhum') for (const x of l) { const k = (agrup === 'parceiro' ? x.parceiro : agrup === 'categoria' ? x.categoria : x.centro) || '(vazio)'; g[k] = r2((g[k] || 0) + (sit === 'pago' ? valorFinal(x) : Number(x.valor))); }
        const exp = () => baixar(gerarXlsx([{ nome: 'Relatório', titulo: `${emp.razao} · ${{ pagas: 'Contas pagas', apagar: 'Contas a pagar', recebidas: 'Contas recebidas', areceber: 'Contas a receber' }[sel]} · ${dmy(ini)} a ${dmy(fimD)}`, colunas: [{ titulo: 'Data', w: 12 }, { titulo: 'Descrição', w: 40 }, { titulo: 'Fornecedor/cliente', w: 30 }, { titulo: 'Categoria', w: 24 }, { titulo: 'Centro de custo', w: 18 }, { titulo: 'Valor', tipo: 'moeda' }],
          linhas: l.map((x) => [dmy(per(x)), x.descricao, x.parceiro, x.categoria, x.centro, sit === 'pago' ? valorFinal(x) : Number(x.valor)]) }, ...(agrup !== 'nenhum' ? [{ nome: 'Agrupado', colunas: [{ titulo: agrup, w: 40 }, { titulo: 'Total', tipo: 'moeda' }], linhas: Object.entries(g).sort((a, b) => b[1] - a[1]) }] : [])]), `Relatorio financeiro ${sel} ${st.fim} - ${emp.razao.slice(0, 30)}.xlsx`);
        conteudo = h('div', null, h('div', { class: 'fn-filtros' }, h('div', { class: 'seg' }, ...[['pagas', 'Pagas'], ['apagar', 'A pagar'], ['recebidas', 'Recebidas'], ['areceber', 'A receber']].map(([k, t]) => h('button', { class: sel === k ? 'on' : '', onclick: () => { st.lista = k; desenha(); } }, t))),
          h('select', { class: 'input', style: { maxWidth: '200px' }, onchange: (e) => { st.agrup = e.target.value; desenha(); } }, opt('nenhum', 'Sem agrupar', agrup), opt('parceiro', 'Por fornecedor/cliente', agrup), opt('categoria', 'Por categoria', agrup), opt('centro', 'Por centro de custo', agrup)),
          h('button', { class: 'btn ghost sm', onclick: exp }, icon('baixar', 14), 'Excel'), h('button', { class: 'btn ghost sm', onclick: () => imprimir(box.cloneNode(true), `Relatório financeiro ${st.fim}`) }, icon('doc', 14), 'PDF')),
          agrup !== 'nenhum' ? h('div', { class: 'card fn-box' }, ...Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v]) => h('div', { class: 'fn-rk' }, h('span', null, k), h('b', { class: 'num' }, brl(v))))) : null,
          h('div', { class: 'tcard' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Data'), h('th', null, 'Descrição'), h('th', null, 'Categoria'), h('th', { class: 'r' }, 'Valor'))), h('tbody', null, ...l.map((x) => h('tr', null, h('td', { class: 'num' }, dmy(per(x))), h('td', null, h('b', null, x.descricao), x.parceiro ? h('div', { class: 'small muted' }, x.parceiro) : null), h('td', null, x.categoria || '—'), h('td', { class: 'r num' }, brl(sit === 'pago' ? valorFinal(x) : x.valor)))))),
            h('div', { class: 'cli-tot' }, h('span', null, `${l.length} lançamento(s)`), h('b', null, brl(l.reduce((t, x) => t + (sit === 'pago' ? valorFinal(x) : Number(x.valor)), 0))))));
      } else {
        const R = exportarContabil(D.lancs, D.cfg.categorias, D.contas, ini, fimD);
        conteudo = h('div', { class: 'card fn-box' }, h('h3', null, 'Exportar para a contabilidade (Domínio)'), h('p', { class: 'small muted' }, `Os pagamentos, recebimentos e transferências de ${dmy(ini)} a ${dmy(fimD)} saem num arquivo CSV (data; conta débito; conta crédito; valor; histórico) para importar como lançamentos contábeis.`),
          R.faltam.length ? h('div', { class: 'msg warn slim' }, h('b', null, 'Falta a conta contábil: '), R.faltam.join(', '), '. Informe em Cadastros (categorias) e em Bancos e cartões (contas).') : h('div', { class: 'msg ok slim' }, 'Todas as contas contábeis informadas ✓'),
          h('button', { class: 'btn primary sm', id: 'fn-exp-dominio', style: { marginTop: '10px' }, disabled: !R.n, onclick: () => baixar(new Blob([R.csv], { type: 'text/csv;charset=utf-8' }), `Lancamentos ${st.fim} - ${emp.razao.slice(0, 30)}.csv`) }, `Baixar ${R.n} lançamento(s)`));
      }
      rc(box, h('div', { class: 'fn-filtros' }, h('div', { class: 'seg' }, ...[['dre', 'DRE'], ['dfc', 'DFC'], ['orc', 'Orçamento'], ['ind', 'Indicadores'], ['socios', 'Sócios'], ['lista', 'Relatórios'], ['exp', 'Exportar']].map(([k, t]) => h('button', { class: st.aba === k ? 'on' : '', id: 'fn-r-' + k, onclick: () => { st.aba = k; desenha(); } }, t))),
        h('label', { class: 'fn-mesl' }, h('small', null, 'Até'), h('input', { class: 'input', type: 'month', value: st.fim, onchange: (e) => { st.fim = e.target.value || st.fim; desenha(); } })),
        h('select', { class: 'input', style: { maxWidth: '140px' }, onchange: (e) => { st.n = Number(e.target.value); desenha(); } }, ...[[3, '3 meses'], [6, '6 meses'], [12, '12 meses']].map(([k, t]) => opt(String(k), t, String(st.n))))), conteudo);
    };
    desenha();
    return h('div', null, cabecalho('Relatórios e DRE', 'Resultado, de onde veio e para onde foi o dinheiro, orçamento, indicadores e exportação'), box);
  }

  // ---------------------------------------------------------------- cadastros: categorias, centros, sócios, aprovação, importação e integração
  async function cad() {
    let D; try { D = await carregar(); } catch (e) { return erroTela(e); }
    const C = D.cfg; const box = h('div');
    const desenha = () => {
      const listaSimples = (titulo, k, ph) => h('div', { class: 'card fn-box' }, h('h3', null, titulo), h('div', { class: 'fn-chips' }, ...C[k].map((x, i) => h('span', { class: 'fn-chip' }, x, h('button', { type: 'button', onclick: () => { C[k].splice(i, 1); desenha(); } }, '×')))),
        h('div', { class: 'es-row' }, h('input', { class: 'input', id: 'fn-add-' + k, placeholder: ph, style: { maxWidth: '260px' }, onkeydown: (e) => { if (e.key === 'Enter') { const v = e.target.value.trim(); if (v && !C[k].includes(v)) { C[k].push(v); desenha(); } } } }), h('button', { class: 'btn ghost sm', onclick: () => { const el = document.getElementById('fn-add-' + k); const v = el.value.trim(); if (v && !C[k].includes(v)) { C[k].push(v); desenha(); } } }, '+ Adicionar')));
      rc(box,
        h('div', { class: 'card fn-box' }, h('h3', null, 'Categorias (plano de contas)'), h('p', { class: 'small muted' }, 'O grupo decide onde a categoria entra na DRE e no DFC. A conta contábil serve para exportar à contabilidade.'),
          h('div', { class: 'fn-cats' }, ...C.categorias.map((c, i) => h('div', { class: 'fn-cat' }, h('input', { class: 'input', value: c.nome, oninput: (e) => { c.nome = e.target.value; } }), h('select', { class: 'input', onchange: (e) => { c.grupo = e.target.value; } }, ...Object.entries(GRUPOS).map(([k, t]) => opt(k, t, c.grupo))),
            h('input', { class: 'input', value: c.conta || '', placeholder: 'Conta contábil', oninput: (e) => { c.conta = e.target.value; } }), h('button', { class: 'btn ghost xs', onclick: () => { C.categorias.splice(i, 1); desenha(); } }, '×')))),
          h('button', { class: 'btn ghost sm', onclick: () => { C.categorias.push({ nome: '', grupo: 'despesa', conta: '' }); desenha(); } }, '+ Categoria')),
        listaSimples('Centros de custo', 'centros', 'Ex.: Loja Centro, Fábrica, Administrativo'),
        listaSimples('Sócios', 'socios', 'Nome do sócio'),
        h('div', { class: 'card fn-box' }, h('h3', null, 'Regras'), h('label', { class: 'cli-at' }, h('input', { type: 'checkbox', id: 'fn-aprov', checked: !!C.aprovacao, onchange: (e) => { C.aprovacao = e.target.checked; } }), h('span', null, 'Aprovação de pagamentos: um usuário lança e outro aprova antes de pagar')),
          h('label', { class: 'fn-c', style: { maxWidth: '360px' } }, h('small', null, 'Padrão quando o vencimento cair em fim de semana ou feriado'), h('select', { class: 'input', onchange: (e) => { C.regraUtil = e.target.value; } }, ...Object.entries(UTIL).map(([k, t]) => opt(k, t, C.regraUtil))))),
        h('div', { class: 'card fn-box' }, h('h3', null, 'Trazer do apura.'), h('p', { class: 'small muted' }, 'Guias de impostos lançadas nos módulos (Fiscal e DP) e os honorários da Área do Cliente entram como contas a pagar, sem digitar de novo. O que já foi trazido não duplica.'),
          h('button', { class: 'btn primary sm', id: 'fn-trazer', onclick: trazer }, 'Trazer guias e honorários')),
        h('div', { class: 'card fn-box' }, h('h3', null, 'Importar planilha'), h('p', { class: 'small muted' }, 'Para quem já controla no Excel: colunas Data, Descrição, Valor (negativo = saída), Categoria e Fornecedor/cliente, nessa ordem, a partir da 2ª linha.'),
          h('label', { class: 'btn ghost sm', for: 'fn-imp' }, icon('upload', 14), 'Escolher planilha (.xlsx ou .csv)'), h('input', { type: 'file', id: 'fn-imp', accept: '.xlsx,.csv', style: { display: 'none' }, onchange: (e) => importar(e.target.files?.[0]) })),
        h('div', { class: 'acts-end sticky' }, h('button', { class: 'btn primary', id: 'fn-cad-salvar', onclick: async () => { C.categorias = C.categorias.filter((c) => String(c.nome).trim()); await salvarCfg(C); desenha(); } }, 'Salvar cadastros')));
    };
    const trazer = async () => {
      try {
        const ja = new Set(D.lancs.filter((x) => x.origem).map((x) => x.origem + '|' + x.origem_id)); const novos = [];
        const guias = await S.store.guias(emp.id).catch(() => []);
        for (const g of guias) { if (g.status === 'concluida' || !g.vencimento || !(Number(g.valor_calculado) > 0)) continue; const k = 'guia|' + g.id; if (ja.has(k)) continue;
          novos.push({ empresa_id: emp.id, tipo: 'pagar', descricao: g.receita_descricao || `Guia ${g.receita || ''}`.trim(), parceiro: g.modulo === 'piscofins' || /DARF/i.test(g.receita_descricao || '') ? 'Receita Federal' : 'Fazenda', valor: r2(g.valor_calculado), venc: String(g.vencimento).slice(0, 10), competencia: String(g.competencia || '').slice(0, 7), categoria: /fgts|inss|gps/i.test(g.receita_descricao || '') ? 'Encargos (FGTS e INSS)' : /irpj|csll/i.test(g.receita_descricao || '') ? 'Impostos sobre o lucro' : 'Impostos sobre vendas', origem: 'guia', origem_id: g.id, codigo_barras: g.dados?.linha ? String(g.dados.linha).replace(/\D/g, '') : '' }); }
        const hon = (await (S.store.cliItensEsc?.([emp.meuEscritorio].filter(Boolean), emp.id) || Promise.resolve([])).catch(() => [])).filter((i) => i.tipo === 'honorario' && i.status !== 'pago' && i.venc && Number(i.valor) > 0);
        for (const i of hon) { const k = 'honorario|' + i.id; if (ja.has(k)) continue; novos.push({ empresa_id: emp.id, tipo: 'pagar', descricao: i.titulo || 'Honorário contábil', parceiro: (S.escritorios || []).find((x) => x.id === emp.meuEscritorio)?.nome || 'Escritório de contabilidade', valor: r2(i.valor), venc: String(i.venc).slice(0, 10), competencia: i.comp || String(i.venc).slice(0, 7), categoria: 'Honorários contábeis', origem: 'honorario', origem_id: i.id }); }
        if (!novos.length) { toast('Nada novo para trazer.'); return; }
        await S.store.salvarFinLancs(novos); toast(`${novos.length} conta(s) a pagar trazida(s) do apura.`); recarregar();
      } catch (e) { toast(e.message); }
    };
    const importar = async (f) => {
      if (!f) return;
      try {
        let linhas;
        if (/\.csv$/i.test(f.name)) linhas = (await f.text()).split(/\r?\n/).map((l) => l.split(/;|\t/)).slice(1);
        else { const p = await lerPasta(new Uint8Array(await f.arrayBuffer())); const ab = (p.abas || p)[0]; const max = Math.max(...[...ab.cel.keys()].map((k) => Number(k.replace(/[A-Z]+/, '')))); linhas = []; for (let r = 2; r <= max; r++) linhas.push(['A', 'B', 'C', 'D', 'E'].map((c) => ab.cel.get(c + r)?.v)); }
        const l = lerPlanilhaFin(linhas); if (!l.length) { toast('Não encontrei linhas com data, descrição e valor.'); return; }
        if (!(await confirmar({ titulo: `Importar ${l.length} lançamento(s)?`, texto: `${l.filter((x) => x.tipo === 'pagar').length} a pagar e ${l.filter((x) => x.tipo === 'receber').length} a receber, todos em aberto. Datas de ${dmy(l[0].venc)} a ${dmy(l[l.length - 1].venc)}.`, ok: 'Importar' }))) return;
        await S.store.salvarFinLancs(l.map((x) => ({ ...x, empresa_id: emp.id, competencia: x.venc.slice(0, 7), origem: 'planilha' }))); toast(`${l.length} lançamento(s) importados.`); recarregar();
      } catch (e) { toast('Não consegui ler a planilha: ' + e.message); }
    };
    desenha();
    return h('div', null, cabecalho('Cadastros do Financeiro', `${emp.razao} · categorias, centros de custo, sócios, regras e importação`), box);
  }

  return { fin_painel: painel, fin_pagar: () => lista('pagar'), fin_receber: () => lista('receber'), fin_cal: calendario, fin_fluxo: fluxo, fin_bancos: bancos, fin_concil: concil, fin_relat: relat, fin_cad: cad };
}
void fmtCNPJ;
