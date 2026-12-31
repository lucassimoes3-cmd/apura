// apura. — Área do Cliente, lado do escritório: NFS-e pedida pelo app. O escritório confere, corrige se preciso e
// autoriza; o pedido volta ao cliente com a nota (ou devolvido, com o motivo). Também o modelo de cada empresa e o
// pedido de cancelamento. Etapa 1: a emissão é feita no Emissor Nacional com os dados prontos para copiar; a
// emissão direta (assinada com o certificado no servidor) entra na etapa 2 sem mudar este fluxo.
import { h, toast, fmtCNPJ, confirmar } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { resumoNota, sitTxt, imprimirSozinho, urlConsultaNfse } from './clienteServicos.js';
import { danfseOficial } from '../fiscal/danfseOficial.js';
import { pushParaCliente } from '../push.js';
import { caminhoCli, abrirArquivoCli } from './cliente.js';
import { buscarCnpj, ibgeDaEmpresa } from '../fiscal/nfseModelo.js';
import { conferir, calcular, montarPedido, modeloDe, servicoPadrao, TRIB_ISS, RET_ISS, RETENCOES, dig, situacaoSN, opcoesTotTrib, totTribPadrao, conferirModelo } from '../fiscal/nfseModelo.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const nomeEmp = (e) => `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`;
const quemSou = (S) => S.perfil?.chamar || String(S.perfil?.nome || '').split(' ')[0] || 'Escritório';
const docFmt = (d) => { const x = dig(d); return x.length === 14 ? fmtCNPJ(x) : x.length === 11 ? x.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : x; };
const empresaDe = (S, id) => (S.empresas || []).find((e) => e.id === id) || null;

export const ehNfseApp = (it) => it?.tipo === 'nota' && (it.dados?.v === 2 || it.dados?.acao === 'cancelar');
const salvarItem = (S, it, dados, status) => S.store.cliSalvarItem(S.escritorio, { id: it.id, tipo: it.tipo, empresa_id: it.empresa_id, titulo: it.titulo, texto: it.texto || '', comp: it.comp || '', venc: it.venc || '',
  valor: it.valor ?? '', dados, arquivo: it.arquivo || '', arquivo_nome: it.arquivo_nome || '', ...(status ? { status } : {}) });

// ------------------------------------------------------------------ atender o pedido
export function atenderNfse({ S, it, depois, atenderPadrao }) {
  const d = it.dados || {};
  const cancel = d.acao === 'cancelar';
  // autorizada e esperando o PDF/XML da nota (ou do cancelamento): segue no atendimento de sempre (anexar e concluir)
  if (d.autorizado && it.status === 'andamento' && !d.devolvido) { atenderPadrao({ S, it, depois, extra: painelEmissor(S, it), concluirExtra: cancel ? () => marcarCancelada(S, it) : null }); return; }
  const fim = it.status === 'concluido' || d.devolvido;
  const cf = cancel ? { falta: [], alertas: [] } : conferir(d);
  // 1.31: o modelo da empresa também precisa estar completo (IBGE e valor aproximado dos tributos), senão a Receita recusa
  const empNf = (S.todasEmpresas || []).find((x) => x.id === it.empresa_id) || (S.empresas || []).find((x) => x.id === it.empresa_id);
  const faltaMod = cancel ? [] : conferirModelo(empNf); cf.falta.push(...faltaMod);
  const err = h('div', { class: 'small', id: 'nf-at-err', style: { color: '#B42318', minHeight: '16px' } });
  const cab = h('div', { class: 'cli-dcab' }, h('div', null, h('b', null, it.titulo), h('div', { class: 'small muted' }, `${it.razao ? nomeEmp(it) + ' · ' : ''}${it.cnpj ? fmtCNPJ(it.cnpj) + ' · ' : ''}pedido em ${dmy(it.criado_em)}`)),
    h('span', { class: 'chip ' + ({ ok: 'ok', venc: 'err', ab: 'warn' }[sitTxt(it)[1]] || '') }, sitTxt(it)[0]));
  const conf = !fim && !cancel ? h('div', { class: 'nf-conf', id: 'nf-conf' },
    cf.falta.length ? h('div', { class: 'msg erro slim', id: 'nf-falta' }, h('b', null, 'Falta antes de emitir: '), cf.falta.join(', '), faltaMod.length === cf.falta.length ? '. ' : '. Use “Corrigir” para o pedido. ', faltaMod.length && empNf ? h('a', { id: 'nf-abrir-modelo', style: { cursor: 'pointer', fontWeight: 600 }, onclick: () => editarModelo({ S, e: empNf, depois: () => {} }) }, 'Abrir o Modelo da nota') : null) : h('div', { class: 'msg ok slim' }, h('b', null, 'Campos obrigatórios preenchidos. '), 'Confira os valores e autorize.'),
    ...cf.alertas.map((a) => h('div', { class: 'msg warn slim' }, a))) : null;
  const acoes = fim ? [] : [
    ['Devolver ao cliente', () => devolver(), 'ghost'],
    ...(cancel ? [] : [['Corrigir', () => { fechar(); corrigir({ S, it, depois, atenderPadrao }); }, 'ghost']]),
    [cancel ? 'Autorizar o cancelamento' : 'Autorizar e emitir', (e) => autorizar(e.currentTarget), 'primary'],
  ];
  const devolver = () => {
    const mot = h('textarea', { class: 'input', rows: 3, id: 'nf-dev-mot', placeholder: cancel ? 'Ex.: o prazo de cancelamento da prefeitura já passou; vamos emitir uma nota de substituição.' : 'Ex.: o CNPJ do tomador está errado; confira e envie de novo.' });
    const f2 = abrirModal(cancel ? 'Não autorizar o cancelamento' : 'Devolver ao cliente', [h('p', { class: 'small muted' }, 'O cliente vê este motivo no app e recebe aviso no celular.'), mot], [['Devolver', async () => {
      if (mot.value.trim().length < 10) { toast('Escreva o motivo para o cliente.'); return; }
      try {
        const dados = { ...d, devolvido: { motivo: mot.value.trim(), quem: quemSou(S), quando: new Date().toISOString() } };
        await salvarItem(S, it, dados, 'respondido');
        pushParaCliente(S, { ...it, dados, status: 'respondido' }, S.escritorio, true);
        await S.store.registrar?.(it.empresa_id, 'cliente', cancel ? 'Cancelamento de NFS-e não autorizado' : 'Pedido de NFS-e devolvido ao cliente', { texto: `${it.titulo} · ${mot.value.trim()}` }).catch(() => {});
        f2(); fechar(); depois?.(); toast('Devolvido ao cliente.');
      } catch (er) { toast(er.message); }
    }, 'primary']]);
  };
  // emissão automática: o servidor monta a DPS, assina com o certificado da empresa e envia à Sefin Nacional
  const autorizar = async (b) => {
    err.textContent = '';
    if (!cancel && cf.falta.length) { err.textContent = 'Complete os campos que faltam (Corrigir) antes de autorizar.'; return; }
    b.disabled = true; const txt0 = b.textContent; b.textContent = cancel ? 'Cancelando na Sefin…' : 'Emitindo na Sefin…';
    const volta = () => { b.disabled = false; b.textContent = txt0; };
    const autorizado = { quem: quemSou(S), quando: new Date().toISOString() };
    try {
      if (!S.store.nfseEmitir) throw new Error('A emissão automática não está disponível nesta demonstração.');
      const r = cancel ? await S.store.nfseCancelar(it.empresa_id, it.id) : await S.store.nfseEmitir(it.empresa_id, it.id);
      if (!r?.ok) {
        await salvarItem(S, it, { ...d, ultimaRecusa: { motivo: r?.motivo || 'Recusada', quando: new Date().toISOString(), amb: r?.amb } }).catch(() => {});
        rc(err, h('b', null, 'A Sefin Nacional recusou: '), r?.motivo || 'sem motivo informado', '. Corrija e autorize de novo.', dicaAmbiente(S, it, r?.motivo)); volta(); return;
      }
      const dados = { ...d, autorizado, ultimaRecusa: null };
      let arquivo = ''; let arquivoNome = '';
      if (!cancel) {
        const up = (conteudo, nome, tipo) => S.store.cliUpload(caminhoCli(S.escritorio, it.empresa_id, nome), new File([conteudo], nome, { type: tipo }));
        const base = `NFSe ${r.nf.num || ''} ${String(d.tomador?.nome || '').slice(0, 30)}`.replace(/[^\p{L}\p{N} _-]/gu, '').trim();
        if (r.xml) dados.xml = { a: await up(r.xml, `${base}.xml`, 'application/xml'), n: `${base}.xml` };
        if (r.pdfB64) { const bin = Uint8Array.from(atob(r.pdfB64), (c) => c.charCodeAt(0)); arquivoNome = `${base}.pdf`; arquivo = await up(bin, arquivoNome, 'application/pdf'); }
        dados.nf = { num: r.nf.num, serie: r.nf.serie || '', emissao: r.nf.emissao, chave: r.nf.chave, total: r.nf.total || d.total, amb: r.amb };
        if (r.amb === 2) dados.teste = true;
        guardarTomador(S, it.empresa_id, d.tomador).catch(() => {});
      } else dados.cancelamento = { quando: new Date().toISOString(), amb: r.amb };
      await salvarItem(S, { ...it, arquivo: arquivo || it.arquivo, arquivo_nome: arquivoNome || it.arquivo_nome }, dados, 'concluido');
      if (cancel) await marcarCancelada(S, it);
      pushParaCliente(S, { ...it, dados, status: 'concluido' }, S.escritorio, true);
      await S.store.registrar?.(it.empresa_id, 'cliente', cancel ? 'NFS-e cancelada pela Sefin Nacional' : `NFS-e ${r.nf.num} emitida pela Sefin Nacional${r.amb === 2 ? ' (ambiente de teste)' : ''}`, { texto: it.titulo }).catch(() => {});
      fechar(); depois?.(); toast(cancel ? 'Nota cancelada na Sefin Nacional.' : `NFS-e nº ${r.nf.num} emitida${r.amb === 2 ? ' (teste)' : ''} e enviada ao cliente.`);
    } catch (er) {
      // reserva: sem a função no servidor, sem certificado ou com a Sefin fora do ar, dá para seguir pelo Emissor Nacional
      rc(err, h('b', null, 'Não deu para emitir automaticamente: '), er.message, ' ', h('a', { id: 'nf-manual', onclick: async () => {
        await salvarItem(S, it, { ...d, autorizado, manual: true }, 'andamento'); fechar(); depois?.();
        atenderPadrao({ S, it: { ...it, dados: { ...d, autorizado, manual: true }, status: 'andamento' }, depois, extra: painelEmissor(S, { ...it, dados: d }), concluirExtra: cancel ? () => marcarCancelada(S, it) : null });
      } }, 'Fazer manualmente pelo Emissor Nacional'));
      volta();
    }
  };
  const fechar = abrirModal(cancel ? 'Cancelamento de NFS-e' : 'Emissão de NFS-e', [h('div', { class: 'cli-form cli-atend' }, cab,
    conf, h('div', { class: 'cli-dped' }, resumoNota(d)),
    !cancel && !fim ? h('div', { class: 'nf-calc' }, ...(() => { const c = calcular(d); return [h('span', null, 'Base ', h('b', null, brl(c.base))), c.iss ? h('span', null, `ISS ${brl(c.iss)}${c.issRet ? ' (retido)' : ''}`) : null, c.totRet ? h('span', null, 'Retenções ', h('b', null, brl(c.totRet))) : null, h('span', null, 'Líquido ', h('b', null, brl(c.liquido)))]; })()) : null,
    d.autorizado ? h('div', { class: 'small muted' }, `Autorizado por ${d.autorizado.quem} em ${dmy(d.autorizado.quando)}`) : null,
    d.nf?.chave ? h('div', { class: 'small' }, `NFS-e nº ${d.nf.num}${d.nf.amb === 2 ? ' (ambiente de teste)' : ''} · chave ${d.nf.chave}`) : null,
    fim && !cancel && d.nf?.chave ? arquivosDaNota(S, it, depois) : null,
    !fim && d.ultimaRecusa ? h('div', { class: 'msg erro slim', id: 'nf-recusa' }, h('b', null, `${d.ultimaRecusa.auto ? 'A emissão automática não deu certo' : 'Última tentativa recusada'} (${dmy(d.ultimaRecusa.quando)}): `), d.ultimaRecusa.motivo, dicaAmbiente(S, it, d.ultimaRecusa.motivo)) : null,
    !fim && !cancel ? h('div', { class: 'small muted' }, `Emissão pela Sefin Nacional · ${modeloDe(empresaDe(S, it.empresa_id)).ambiente === 'producao' ? 'produção' : 'ambiente de TESTE (nota sem valor fiscal)'}`) : null,
    !cancel ? chaveAuto(S, it.empresa_id) : null,
    err)], acoes, true);
  [...document.querySelectorAll('.overlay .modal')].pop()?.classList.add('nf-m');
}

// emissão automática por empresa: o cliente pede e a nota sai na hora; o escritório recebe notificação de cada nota (e dos erros)
async function ativarAuto(S, empId) {
  const pronto = await S.store.nfseAutoPronto?.().catch(() => null);
  if (pronto !== false) return;
  try { await S.store.nfseAutoRegistrar(empId); }
  catch (er) { throw new Error(`A emissão automática ainda não foi ligada no servidor do apura. (uma vez só, pelo administrador): ${er.message}`); }
}
export function chaveAuto(S, empId) {
  const e = empresaDe(S, empId); if (!e) return null;
  const cb = h('input', { type: 'checkbox', id: 'nf-auto', checked: modeloDe(e).auto === true, onchange: async (ev) => {
    const v = ev.target.checked; ev.target.disabled = true;
    try {
      if (v) await ativarAuto(S, empId);
      const pf = { ...(e.perfil_fiscal || {}), nfse: { ...(e.perfil_fiscal?.nfse || {}), auto: v } };
      await S.store.salvarEmpresa({ ...e, perfil_fiscal: pf }); e.perfil_fiscal = pf;
      await S.store.registrar?.(empId, 'cliente', v ? 'NFS-e: emissão automática ligada' : 'NFS-e: emissão automática desligada').catch(() => {});
      toast(v ? 'Pronto: os próximos pedidos desta empresa saem na hora. Você recebe uma notificação a cada nota (e se der erro).' : 'Emissão automática desligada: os pedidos voltam a esperar sua aprovação.');
    } catch (er) { toast(er.message); ev.target.checked = !v; }
    ev.target.disabled = false;
  } });
  return h('label', { class: 'nf-autochk', id: 'nf-auto-box' }, cb, h('span', null, h('b', null, 'Emitir automaticamente os próximos pedidos desta empresa'),
    h('small', { class: 'muted' }, 'Quando o cliente pedir, a nota sai na hora, sem esperar sua aprovação. Você recebe uma notificação a cada nota emitida e se algo der errado. O cancelamento continua sempre com a sua aprovação. Use para os clientes que já pedem certo.')));
}

// marca a nota original como cancelada (o cliente vê “Cancelada” na lista)
async function marcarCancelada(S, it) {
  const ref = it.dados?.ref?.id; if (!ref) return;
  const l = await S.store.cliItensEmp(it.empresa_id).catch(() => []);
  const o = l.find((x) => x.id === ref); if (!o) return;
  await salvarItem(S, o, { ...(o.dados || {}), cancelada: { quando: new Date().toISOString(), pedido: it.id } });
}

// tomador novo usado numa nota emitida entra na lista da empresa (o cliente escolhe da próxima vez)
async function guardarTomador(S, empId, t) {
  const e = empresaDe(S, empId); if (!e || !dig(t?.doc)) return;
  const pf = { ...(e.perfil_fiscal || {}) }; const m = { ...(pf.nfse || {}) };
  const l = Array.isArray(m.tomadores) ? m.tomadores : [];
  if (l.some((x) => dig(x.doc) === dig(t.doc))) return;
  m.tomadores = [...l, { ...t, doc: dig(t.doc) }];
  const salvo = await S.store.salvarEmpresa({ ...e, perfil_fiscal: { ...pf, nfse: m } });
  Object.assign(e, salvo || {}, { perfil_fiscal: { ...pf, nfse: m } });
}
// dados prontos para copiar no Emissor Nacional (etapa 1: a emissão é feita lá; o PDF e o XML voltam aqui)
function painelEmissor(S, it) {
  const d = it.dados || {};
  const cp = (rot, v) => (v ? h('div', { class: 'nf-cp' }, h('small', { class: 'muted' }, rot), h('span', null, v), h('button', { class: 'btn ghost sm', onclick: () => { navigator.clipboard?.writeText(String(v)).then(() => toast(`${rot} copiado.`)).catch(() => toast('Não consegui copiar.')); } }, 'Copiar')) : null);
  if (d.acao === 'cancelar') {
    return h('div', { class: 'nf-emissor', id: 'nf-emissor' }, h('b', null, 'Cancele no Emissor Nacional e conclua aqui'),
      cp('Chave da nota', d.ref?.chave), cp('Número', d.ref?.num), cp('Justificativa', `${d.motivoTxt || ''}: ${d.motivo || ''}`),
      h('a', { class: 'small', href: 'https://www.nfse.gov.br/EmissorNacional/', target: '_blank', rel: 'noopener' }, 'Abrir o Emissor Nacional ↗'));
  }
  const t = d.tomador || {}; const sv = d.servico || {}; const tr = d.trib || {}; const c = calcular(d);
  return h('div', { class: 'nf-emissor', id: 'nf-emissor' }, h('b', null, 'Emita no Emissor Nacional com estes dados, depois anexe o PDF e o XML abaixo'),
    h('div', { class: 'nf-cps' },
      cp('CPF/CNPJ do tomador', docFmt(t.doc)), cp('Nome do tomador', t.nome), cp('CEP', t.cep), cp('Número', t.numero), cp('E-mail', t.email),
      cp('Data da prestação', dmy(d.data)), cp('Local da prestação', sv.local), cp('Código de tributação nacional', sv.cTribNac), cp('Código NBS', sv.cNBS), cp('Descrição', sv.descricao),
      cp('Valor do serviço', c.servico.toLocaleString('pt-BR', { minimumFractionDigits: 2 })), c.desconto ? cp('Desconto', c.desconto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })) : null,
      cp('ISS', [(TRIB_ISS.find((x) => x[0] === tr.tribISS) || [])[1], (RET_ISS.find((x) => x[0] === tr.retISS) || [])[1], tr.aliqISS ? tr.aliqISS + '%' : ''].filter(Boolean).join(' · ')),
      ...RETENCOES.filter(([k]) => c.ret[k] > 0).map(([k, n]) => cp(`${n} retido`, `${tr.ret[k]}% · ${brl(c.ret[k])}`))),
    h('a', { class: 'small', href: 'https://www.nfse.gov.br/EmissorNacional/', target: '_blank', rel: 'noopener' }, 'Abrir o Emissor Nacional ↗'));
}

// ------------------------------------------------------------------ corrigir o pedido (o escritório edita tudo)
function corrigir({ S, it, depois, atenderPadrao }) {
  const d = it.dados || {}; const t = d.tomador || {}; const sv = d.servico || {}; const tr = d.trib || {};
  const emp = empresaDe(S, it.empresa_id); const modelo = modeloDe(emp);
  const st = { doc: docFmt(t.doc), nome: t.nome || '', cep: t.cep || '', logradouro: t.logradouro || '', numero: t.numero || '', bairro: t.bairro || '', cidade: t.cidade || '', uf: t.uf || '', ibge: t.ibge || '', email: t.email || '', fone: t.fone || '',
    serv: sv.modelo || '', cTribNac: sv.cTribNac || '', cTribMun: sv.cTribMun || '', cNBS: sv.cNBS || '', descricao: sv.descricao || '', local: sv.local || '', valor: d.valores?.servico ? String(d.valores.servico).replace('.', ',') : '',
    desconto: d.valores?.desconto ? String(d.valores.desconto).replace('.', ',') : '', data: d.data || '', obs: d.obs || '', tribISS: tr.tribISS || '1', retISS: tr.retISS || '1', aliqISS: tr.aliqISS || '', ret: { ...(tr.ret || {}) }, ibscbs: { ...(tr.ibscbs || {}) } };
  const I = (k, extra = {}) => h('input', { class: 'input', value: st[k] ?? '', oninput: (e) => { st[k] = e.target.value; }, ...extra });
  const S2 = (k, ops) => h('select', { class: 'input', onchange: (e) => { st[k] = e.target.value; } }, ...ops.map(([v, tx]) => h('option', { value: v, selected: st[k] === v }, tx)));
  const F = (rot, el, cls = '') => h('div', { class: 'field ' + cls }, h('label', { class: 'lbl' }, rot), el);
  const usarModelo = (id) => { const x = modelo.servicos.find((m) => m.id === id); if (!x) return; Object.assign(st, { serv: x.id, cTribNac: x.cTribNac, cTribMun: x.cTribMun || '', cNBS: x.cNBS || '', tribISS: x.tribISS, retISS: x.retISS, aliqISS: x.aliqISS || '', ret: { ...(x.ret || {}) }, ibscbs: { ...(x.ibscbs || {}) } }); if (!st.descricao) st.descricao = x.descricao || ''; f(); corrigir({ S, it: { ...it, dados: { ...d, ...montarPedido(st, x) } }, depois, atenderPadrao }); };
  const corpo = h('div', { class: 'nf-ed' },
    h('h4', null, 'Tomador'),
    h('div', { class: 'fgrid2' }, F('CPF ou CNPJ', I('doc', { id: 'nf-ed-doc' })), F('Nome ou razão social', I('nome', { id: 'nf-ed-nome' }))),
    h('div', { class: 'fgrid3' }, F('CEP', I('cep')), F('Rua', I('logradouro')), F('Número', I('numero'))),
    h('div', { class: 'fgrid3' }, F('Bairro', I('bairro')), F('Cidade', I('cidade')), F('UF', I('uf', { maxlength: 2 }))),
    h('div', { class: 'fgrid3' }, F('Código IBGE da cidade', I('ibge', { inputmode: 'numeric' })), F('E-mail', I('email')), F('Telefone', I('fone'))),
    h('h4', null, 'Serviço'),
    modelo.servicos.length ? F('Usar um serviço do modelo', h('select', { class: 'input', id: 'nf-ed-modelo', onchange: (e) => usarModelo(e.target.value) }, h('option', { value: '' }, '— escolher —'), ...modelo.servicos.map((x) => h('option', { value: x.id, selected: x.id === st.serv }, `${x.nome || 'Serviço'} · ${x.cTribNac}`)))) : null,
    h('div', { class: 'fgrid3' }, F('Código de tributação nacional', I('cTribNac', { id: 'nf-ed-ctrib', maxlength: 6, inputmode: 'numeric' })), F('Código municipal (opcional)', I('cTribMun')), F('Código NBS', I('cNBS', { inputmode: 'numeric' }))),
    F('Descrição', h('textarea', { class: 'input', rows: 3, oninput: (e) => { st.descricao = e.target.value; } }, st.descricao)),
    h('div', { class: 'fgrid3' }, F('Valor do serviço', I('valor', { inputmode: 'decimal' })), F('Desconto', I('desconto', { inputmode: 'decimal' })), F('Data da prestação', I('data', { type: 'date' }))),
    F('Local da prestação', I('local')),
    h('h4', null, 'Impostos'),
    h('div', { class: 'fgrid3' }, F('ISS', S2('tribISS', TRIB_ISS)), F('Retenção do ISS', S2('retISS', RET_ISS)), F('Alíquota do ISS (%)', I('aliqISS', { inputmode: 'decimal' }))),
    h('div', { class: 'fgrid5' }, ...RETENCOES.map(([k, n]) => F(`${n} (%)`, h('input', { class: 'input', value: st.ret[k] || '', inputmode: 'decimal', oninput: (e) => { st.ret[k] = e.target.value; } })))),
    h('div', { class: 'fgrid2' }, F('IBS/CBS · CST', h('input', { class: 'input', value: st.ibscbs.cst || '', oninput: (e) => { st.ibscbs.cst = e.target.value; } })), F('IBS/CBS · cClassTrib', h('input', { class: 'input', value: st.ibscbs.cClassTrib || '', oninput: (e) => { st.ibscbs.cClassTrib = e.target.value; } }))),
    F('Observações', h('textarea', { class: 'input', rows: 2, oninput: (e) => { st.obs = e.target.value; } }, st.obs)));
  const f = abrirModal('Corrigir o pedido de NFS-e', [corpo], [['Salvar e voltar', async () => {
    const x = modelo.servicos.find((m) => m.id === st.serv) || null;
    const nova = { ...d, ...montarPedido(st, x), anexos: d.anexos || [], corrigido: { quem: quemSou(S), quando: new Date().toISOString() } };
    nova.total = calcular(nova).base;
    try { await salvarItem(S, it, nova); f(); toast('Pedido corrigido.'); atenderNfse({ S, it: { ...it, dados: nova }, depois, atenderPadrao }); depois?.(); } catch (er) { toast(er.message); }
  }, 'primary']], true);
  [...document.querySelectorAll('.overlay .modal')].pop()?.classList.add('nf-m');
}

// ------------------------------------------------------------------ modelo da NFS-e da empresa (feito uma vez)
// PDF oficial (DANFSe do ambiente nacional): busca pelo servidor, com o certificado da empresa, e guarda na nota
export async function buscarPdfOficial(S, it) {
  if (!S.store.nfsePdf) return { ok: false, motivo: 'indisponível nesta demonstração' };
  const r = await S.store.nfsePdf(it.empresa_id, it.id);
  if (!r?.ok || !r.pdfB64) return r || { ok: false };
  const d = it.dados || {};
  const nome = `NFSe ${d.nf?.num || ''} ${String(d.tomador?.nome || '').slice(0, 30)}`.replace(/[^\p{L}\p{N} _-]/gu, '').trim() + '.pdf';
  const bin = Uint8Array.from(atob(r.pdfB64), (c) => c.charCodeAt(0));
  const arquivo = await S.store.cliUpload(caminhoCli(S.escritorio, it.empresa_id, nome), new File([bin], nome, { type: 'application/pdf' }));
  await salvarItem(S, { ...it, arquivo, arquivo_nome: nome }, d, it.status || 'concluido');
  return { ok: true, arquivo, nome };
}
// PDF e XML da nota emitida, na janela do escritório. O PDF é o DANFSe v2.0 montado pelo apura. a partir do XML,
// no leiaute oficial (NT 008/2026); a conferência fica no portal nacional (consulta pública, o mesmo endereço do QR Code)
function arquivosDaNota(S, it) {
  const d = it.dados || {};
  const caixa = h('div', { class: 'nf-arqs', id: 'nf-arqs' });
  const bts = [];
  if (it.arquivo) bts.push(h('button', { type: 'button', class: 'btn ghost sm', id: 'nf-ver-pdf', onclick: () => abrirArquivoCli(S.store, it.arquivo, it.arquivo_nome, true) }, 'Ver PDF'));
  else if (d.xml?.a) bts.push(h('button', { type: 'button', class: 'btn ghost sm', id: 'nf-ver-pdf', onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; try { const xml = new TextDecoder().decode(await S.store.cliBytes(d.xml.a)); imprimirSozinho(await danfseOficial(xml), `NFS-e ${d.nf?.num || ''}${d.nf?.amb === 2 ? ' TESTE' : ''}`); } catch (e) { toast(e.message); } b.disabled = false; } }, 'Ver PDF'));
  if (d.xml?.a) bts.push(h('button', { type: 'button', class: 'btn ghost sm', id: 'nf-baixar-xml', onclick: () => abrirArquivoCli(S.store, d.xml.a, d.xml.n || 'nota.xml') }, 'Baixar XML'));
  if (d.nf?.chave && d.nf?.amb !== 2) bts.push(h('a', { class: 'btn ghost sm', id: 'nf-portal', href: urlConsultaNfse(d.nf.chave), target: '_blank', rel: 'noopener' }, 'Ver no portal oficial'));
  caixa.replaceChildren(h('b', null, 'Arquivos da nota'), h('div', { class: 'nf-arqs-bts' }, ...bts));
  return caixa;
}
// recusa por formato (E1235): quase sempre é o ambiente da empresa (teste × produção); mostra o caminho e abre o modelo
function dicaAmbiente(S, it, motivo) {
  if (!/E1235/.test(String(motivo || ''))) return null;
  const e = (S.empresas || []).find((x) => x.id === it.empresa_id);
  return h('div', { class: 'nf-dica-amb', id: 'nf-dica-amb' },
    h('b', null, 'Pode ser o ambiente da empresa (teste ou produção). '),
    'Confira em: Área do Cliente › Clientes e acessos › ', e ? nomeEmp(e) : 'empresa', ' › Modelo da NFS-e › Ambiente.',
    e ? h('button', { type: 'button', class: 'btn ghost sm', id: 'nf-dica-abrir', onclick: () => editarModelo({ S, e, depois: () => {} }) }, 'Abrir o modelo da NFS-e') : null,
    // o servidor já tentou os dois formatos conhecidos (1.01 e 1.02): se ainda é formato, a Receita mudou o leiaute
    /versao|TVerNFSe|finNFSe|indDest|cNBS|xDescServ|TSIdPedRegEvt|TSChaveNFSe|invalid child element|expected/i.test(String(motivo || ''))
      ? h('div', { class: 'nf-dica-leiaute', id: 'nf-dica-leiaute' }, h('b', null, 'Se o ambiente estiver certo: '), 'a Receita pode ter mudado o formato da nota e o apura. precisa de atualização. Enquanto isso, emita pelo Emissor Nacional (nfse.gov.br/EmissorNacional).') : null);
}
export function editarModelo({ S, e, depois }) {
  const pf = { ...(e.perfil_fiscal || {}) };
  const m0 = modeloDe(e);
  const simples = /simples|mei/i.test(e.regime || '');
  const m = { ...m0, servicos: (m0.servicos || []).map((x) => ({ ...servicoPadrao(), ...x, ret: { ...servicoPadrao().ret, ...(x.ret || {}) }, ibscbs: { ...(x.ibscbs || {}) } })),
    tomadores: (m0.tomadores || []).map((t) => ({ ...t })), totTrib: { ...(m0.totTrib || {}) } };
  // valor aproximado dos tributos: só as formas que a Receita aceita para a situação da empresa no Simples
  const sitSN = situacaoSN(e.regime); const opsTT = opcoesTotTrib(sitSN);
  if (!opsTT.some(([k]) => k === m.totTrib.tipo)) m.totTrib.tipo = totTribPadrao(sitSN);
  if (!m.servicos.length) m.servicos.push(servicoPadrao());
  // 1.31: código IBGE já preenchido pela cidade do cadastro (ex.: João Pessoa/PB = 2507507); dá para trocar
  if (!dig(m.ibge)) ibgeDaEmpresa(e).then((r) => { if (r && !dig(m.ibge)) { m.ibge = r.ibge; m._ibgeAuto = `${r.cidade}/${r.uf}`; desenha(); } }).catch(() => {});
  const box = h('div', { class: 'nf-mod' });
  const F = (rot, el) => h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot), el);
  const I = (o, k, extra = {}) => h('input', { class: 'input', value: o[k] ?? '', oninput: (ev) => { o[k] = ev.target.value; }, ...extra });
  const Sel = (o, k, ops, extra = {}) => h('select', { class: 'input', onchange: (ev) => { o[k] = ev.target.value; extra.depois?.(); }, id: extra.id }, ...ops.map(([v, t]) => h('option', { value: v, selected: String(o[k] ?? '') === v }, t)));
  const novoTom = { doc: '', msg: '' };
  const addTom = async () => {
    const d = dig(novoTom.doc); if (![11, 14].includes(d.length)) { toast('CNPJ ou CPF incompleto.'); return; }
    if (m.tomadores.some((t) => dig(t.doc) === d)) { toast('Este tomador já está na lista.'); return; }
    let t = { doc: d, nome: '' };
    if (d.length === 14) { try { t = { ...(await buscarCnpj(d)), doc: d }; } catch (er) { toast(er.message + ' Complete os dados.'); } }
    m.tomadores.push(t); novoTom.doc = ''; desenha();
  };
  const desenha = () => rc(box,
    h('p', { class: 'small muted' }, 'O que você deixa aqui já abre preenchido no app do cliente. Ele escolhe o serviço e o tomador e informa o valor; códigos e impostos ele só vê. Você confere e autoriza cada nota, e o apura. emite na Sefin Nacional.'),
    h('div', { class: 'card nf-serv', id: 'nf-mod-geral' }, h('div', { class: 'nf-serv-cab' }, h('b', null, 'Emissão')),
      h('div', { class: 'fgrid3' },
        F('Ambiente', Sel(m, 'ambiente', [['teste', 'Teste (produção restrita, sem valor fiscal)'], ['producao', 'Produção (nota real)']], { id: 'nf-mod-amb', depois: desenha })),
        F('Série da DPS', I(m, 'serie', { maxlength: 5, inputmode: 'numeric', placeholder: '900' })),
        F('Inscrição municipal (opcional)', I(m, 'im'))),
      h('div', { class: 'fgrid3' },
        F('Aprovação das notas', h('select', { class: 'input', id: 'nf-mod-auto', onchange: (ev) => { m.auto = ev.target.value === 'sim'; } },
          h('option', { value: 'nao', selected: m.auto !== true }, 'Eu confiro e aprovo cada nota'), h('option', { value: 'sim', selected: m.auto === true }, 'Automática: sai na hora e eu recebo notificação'))), h('span'), h('span')),
      h('div', { class: 'fgrid3' },
        F('Código IBGE do município da empresa', h('div', null, I(m, 'ibge', { maxlength: 7, inputmode: 'numeric', placeholder: 'em branco: pela cidade do cadastro', id: 'nf-mod-ibge' }), m._ibgeAuto ? h('small', { class: 'muted', id: 'nf-mod-ibge-dica' }, `Preenchido pelo cadastro: ${m._ibgeAuto}. Confira.`) : null)),
        F('CST do PIS/COFINS', I(m, 'cstPisCofins', { maxlength: 2, inputmode: 'numeric', placeholder: simples ? '00 (Simples)' : 'ex.: 01' })),
        F('Valor aproximado dos tributos', Sel(m.totTrib, 'tipo', opsTT, { depois: desenha, id: 'nf-mod-tt' }))),
      m.totTrib.tipo === 'sn' ? h('div', { class: 'fgrid3' }, F('Alíquota do Simples (%)', I(m.totTrib, 'sn', { inputmode: 'decimal', placeholder: 'ex.: 6' }))) : m.totTrib.tipo === 'pct' ? h('div', { class: 'fgrid3' }, F('Federal (%)', I(m.totTrib, 'fed', { inputmode: 'decimal' })), F('Estadual (%)', I(m.totTrib, 'est', { inputmode: 'decimal' })), F('Municipal (%)', I(m.totTrib, 'mun', { inputmode: 'decimal' }))) : null,
      m.ambiente === 'producao' ? h('div', { class: 'msg warn slim' }, h('b', null, 'Produção: '), 'as notas autorizadas valem de verdade. Use depois de testar no ambiente de teste.') : h('div', { class: 'msg info slim' }, 'Ambiente de teste: a Sefin responde como de verdade, mas a nota não tem valor fiscal. Mude para Produção depois do piloto.')),
    ...m.servicos.map((sv, i) => h('div', { class: 'nf-serv card', id: 'nf-serv-' + i },
      h('div', { class: 'nf-serv-cab' }, h('b', null, `Serviço ${i + 1}`), m.servicos.length > 1 ? h('button', { class: 'btn ghost sm', onclick: () => { m.servicos.splice(i, 1); desenha(); } }, 'Tirar') : null),
      h('div', { class: 'fgrid3' }, F('Nome (o cliente vê)', I(sv, 'nome', { placeholder: 'Ex.: Consultoria mensal', id: i ? null : 'nf-mod-nome' })), F('Código de tributação nacional', I(sv, 'cTribNac', { maxlength: 8, inputmode: 'numeric', placeholder: '000000', id: i ? null : 'nf-mod-ctrib' })), F('Código municipal (opcional)', I(sv, 'cTribMun'))),
      F('Descrição padrão na nota', h('textarea', { class: 'input', rows: 2, oninput: (ev) => { sv.descricao = ev.target.value; } }, sv.descricao || '')),
      h('div', { class: 'fgrid3' }, F('Código NBS', I(sv, 'cNBS', { inputmode: 'numeric' })), F('ISS', Sel(sv, 'tribISS', TRIB_ISS)), F('Retenção do ISS', Sel(sv, 'retISS', RET_ISS))),
      h('div', { class: 'fgrid3' }, F(simples ? 'Alíquota do ISS (%) · no Simples só na retenção' : 'Alíquota do ISS (%)', I(sv, 'aliqISS', { inputmode: 'decimal' })), F('IBS/CBS · CST', I(sv.ibscbs, 'cst')), F('IBS/CBS · cClassTrib', I(sv.ibscbs, 'cClassTrib'))),
      h('div', { class: 'fgrid3' }, F('Indicador da operação (opcional)', I(sv, 'cIndOp')), h('span'), h('span')),
      h('div', { class: 'nf-sub' }, 'Retenções federais (% sobre o valor)'),
      h('div', { class: 'fgrid5' }, ...RETENCOES.map(([k, n]) => F(`${n} (%)`, I(sv.ret, k, { inputmode: 'decimal' })))))),
    h('button', { class: 'btn ghost', id: 'nf-mod-mais', onclick: () => { m.servicos.push(servicoPadrao()); desenha(); } }, '+ Outro serviço'),
    h('div', { class: 'card nf-serv', id: 'nf-mod-toms' }, h('div', { class: 'nf-serv-cab' }, h('b', null, `Tomadores (${m.tomadores.length})`), h('small', { class: 'muted' }, 'o cliente escolhe desta lista; quem receber nota pelo app entra sozinho')),
      ...m.tomadores.map((t, i) => h('div', { class: 'nf-tom' }, h('span', null, h('b', null, t.nome || '(sem nome)'), h('small', { class: 'muted' }, ` ${docFmt(t.doc)}${t.cidade ? ' · ' + t.cidade + (t.uf ? '/' + t.uf : '') : ''}`)),
        h('button', { class: 'btn ghost sm', onclick: () => { m.tomadores.splice(i, 1); desenha(); } }, 'Tirar'))),
      h('div', { class: 'nf-tom-add' }, h('input', { class: 'input', id: 'nf-mod-tomdoc', placeholder: 'CNPJ ou CPF do tomador', value: novoTom.doc, oninput: (ev) => { novoTom.doc = ev.target.value; } }), h('button', { class: 'btn ghost', id: 'nf-mod-tomadd', onclick: addTom }, '+ Adicionar'))));
  desenha();
  const f = abrirModal(`Modelo da NFS-e · ${nomeEmp(e)}`, [box], [['Salvar o modelo', async () => {
    const ruins = m.servicos.filter((x) => !/^\d{6}$/.test(dig(x.cTribNac)) || !(x.nome || '').trim());
    if (ruins.length) { toast('Cada serviço precisa de nome e do código de tributação nacional (6 dígitos).'); return; }
    if (m.ibge && !/^\d{7}$/.test(dig(m.ibge))) { toast('O código IBGE do município tem 7 dígitos.'); return; }
    // campos que a Receita exige: sem eles a nota volta recusada
    if (!/^\d{7}$/.test(dig(m.ibge))) { toast('Preencha o código IBGE do município da empresa (7 dígitos).'); return; }
    const semNbs = m.servicos.findIndex((x) => !/^\d{9}$/.test(dig(x.cNBS))); if (semNbs >= 0) { toast(`Serviço ${semNbs + 1}: preencha o código NBS (9 dígitos).`); return; }
    const semDesc = m.servicos.findIndex((x) => (x.descricao || '').trim().length < 5); if (semDesc >= 0) { toast(`Serviço ${semDesc + 1}: preencha a descrição padrão na nota.`); return; }
    const nTT = (k) => String(m.totTrib?.[k] ?? '').trim() !== '';
    if (m.totTrib.tipo === 'sn' && !(Number(String(m.totTrib.sn || '').replace(',', '.')) > 0)) { toast('Preencha a alíquota do Simples (%): para ME e EPP a Receita exige esse percentual na nota.'); return; }
    if (m.totTrib.tipo === 'pct' && !['fed', 'est', 'mun'].some(nTT)) { toast('Preencha os percentuais aproximados dos tributos (federal, estadual e municipal).'); return; }
    m.servicos.forEach((x) => { x.cTribNac = dig(x.cTribNac); x.cNBS = dig(x.cNBS); });
    // ir para Produção pede duas confirmações: daqui em diante as notas valem de verdade
    if (m.ambiente === 'producao' && pf.nfse?.ambiente !== 'producao') {
      if (!(await confirmar({ titulo: 'Mudar para Produção?', texto: `As notas de ${nomeEmp(e)} passam a ser reais, com valor fiscal, e o tomador pode ser avisado pelo ambiente nacional.`, ok: 'Sim, mudar' }))) return;
      if (!(await confirmar({ titulo: 'Confirme de novo', texto: 'A próxima nota autorizada será emitida de verdade. Para corrigir, só cancelando a nota. Confirma a mudança para Produção?', ok: 'Confirmo: Produção', perigo: true }))) return;
    }
    const nfse = { ...(pf.nfse || {}), servicos: m.servicos, tomadores: m.tomadores, obs: m.obs || '', ambiente: m.ambiente, serie: dig(m.serie) || '900', im: (m.im || '').trim(), ibge: dig(m.ibge), cstPisCofins: dig(m.cstPisCofins), totTrib: m.totTrib };
    nfse.auto = m.auto === true;
    try {
      if (nfse.auto && pf.nfse?.auto !== true) await ativarAuto(S, e.id);
      const salvo = await S.store.salvarEmpresa({ ...e, perfil_fiscal: { ...pf, nfse } });
      Object.assign(e, salvo || {}); e.perfil_fiscal = { ...pf, nfse };
      const orig = (S.empresas || []).find((x) => x.id === e.id); if (orig) orig.perfil_fiscal = e.perfil_fiscal;
      await S.store.registrar?.(e.id, 'cliente', 'Modelo da NFS-e salvo', { texto: `${m.servicos.map((x) => `${x.nome} (${x.cTribNac})`).join(', ')} · ${m.ambiente === 'producao' ? 'produção' : 'teste'}` }).catch(() => {});
      f(); toast('Modelo salvo. O app do cliente já abre com estes serviços e tomadores.'); depois?.();
    } catch (er) { toast(er.message); }
  }, 'primary']], true);
  [...document.querySelectorAll('.overlay .modal')].pop()?.classList.add('nf-m');
}
