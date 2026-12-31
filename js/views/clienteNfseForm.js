// apura. — App do cliente: pedido de NFS-e em três etapas, como o Emissor Nacional (Pessoas, Serviço, Valores).
// O que é fiscal (código de tributação, NBS, ISS, retenções, IBS/CBS) vem do modelo que o escritório preencheu e
// o cliente só vê, com um "?" explicando cada campo; ele escolhe o serviço entre os liberados, o tomador (da lista
// ou novo pelo CNPJ), a data, a descrição e o valor. Para questionar algo, fala com o escritório pelo próprio app.
import { h, icon, toast } from '../ui.js';
import { modeloDe, calcular, buscarCnpj, buscarCep, TRIB_ISS, RET_ISS, RETENCOES, dig, nomeProprio, municipioDaEmpresa, iniciaisMaiusculas, enderecoOk } from '../fiscal/nfseModelo.js';

const rc = (el, ...k) => el.replaceChildren(...k.flat().filter((x) => x != null && x !== false));
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hojeISO = () => new Date().toISOString().slice(0, 10);
const docFmt = (d) => { const x = dig(d); return x.length === 14 ? x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : x.length === 11 ? x.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : x; };
const num = (v) => { const s = String(v ?? '').trim(); if (!s) return 0; const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return Number.isFinite(n) ? n : 0; };
const fmtCod = (c) => { const d = dig(c); return d.length === 6 ? `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}` : d; };
const fmtNbs = (c) => { const d = dig(c); return d.length === 9 ? `${d[0]}.${d.slice(1, 5)}.${d.slice(5, 7)}.${d.slice(7)}` : d; };

// o que cada campo quer dizer (aparece ao tocar no "?")
export const AJN = {
  compet: 'O dia em que o serviço foi prestado. É a data que define o mês do imposto.',
  emit: 'A sua empresa, que presta o serviço e emite a nota. Vem do cadastro do escritório.',
  toma: 'Quem contratou e vai pagar o serviço. Escolha um dos que já receberam nota ou cadastre um novo pelo CNPJ.',
  dest: 'Para o IBS e a CBS, quem recebe o serviço. Na maioria dos casos é o próprio tomador.',
  local: 'A cidade onde o serviço foi feito. Ela define para qual prefeitura vai o ISS.',
  ctrib: 'O código do serviço na lista nacional (Lei Complementar 116). O escritório já escolheu os que valem para a sua empresa.',
  nbs: 'Nomenclatura Brasileira de Serviços: o código do serviço usado pela Receita e pelo IBS/CBS. O escritório já preencheu.',
  imun: 'Diz se o serviço tem imunidade, é exportação ou não tem ISS. Na maioria dos casos é “Não”.',
  cst: 'Código de Situação Tributária do IBS e da CBS (os impostos novos da reforma). O escritório já preencheu.',
  cclass: 'Código de Classificação Tributária do IBS e da CBS. Detalha o tipo de operação. O escritório já preencheu.',
  cind: 'Código que indica o tipo de operação para o IBS e a CBS. Quando não se aplica, fica em branco.',
  desc: 'O que foi feito, do jeito que deve sair escrito na nota.',
  compl: 'Algo a mais que deve sair na nota (ex.: período do contrato).',
  pedido: 'Se o cliente pediu com um número de pedido, ordem de compra ou ordem de serviço, informe aqui.',
  valor: 'O valor total do serviço, antes de qualquer imposto retido.',
  descInc: 'Desconto dado na hora, sem depender de nada. Diminui o valor da nota.',
  descCond: 'Desconto que depende de uma condição (ex.: pagar até o vencimento). Não diminui a base do imposto.',
  iss: 'Como o ISS é tratado neste serviço. No Simples Nacional o ISS é pago no DAS e só a retenção pode mudar.',
  retiss: 'Se quem contratou desconta o ISS ao pagar (retenção). O escritório já definiu.',
  susp: 'Se o ISS está suspenso por decisão judicial ou administrativa. Quase sempre é “Não”.',
  benef: 'Se o serviço tem algum benefício da prefeitura (redução ou isenção). Quase sempre é “Não”.',
  regesp: 'Regime especial de ISS (ex.: sociedade de profissionais). Quase sempre é “Nenhum”.',
  piscst: 'Como o PIS e a COFINS são tratados nesta nota. O escritório já definiu.',
  pisret: 'Se quem contratou desconta PIS, COFINS e CSLL ao pagar.',
  irrf: 'Imposto de Renda retido pelo tomador, quando a lei manda.',
  inss: 'INSS (contribuição previdenciária) retido pelo tomador, quando a lei manda.',
  aprox: 'O valor aproximado dos impostos que a lei manda informar na nota (Lei 12.741/2012).',
};
function rot(t, ajuda, obrig = false) {
  const txt = h('small', { class: 'ca-ajtxt', hidden: true }, ajuda);
  const b = ajuda ? h('button', { type: 'button', class: 'ca-aj', 'aria-label': 'O que é ' + t, onclick: () => { txt.hidden = !txt.hidden; } }, '?') : null;
  return h('div', { class: 'ca-rot' }, h('label', null, t, obrig ? h('span', { class: 'ca-ob' }, ' *') : null), b, txt);
}
const campo = (t, ajuda, el, obrig) => h('div', { class: 'ca-cp' }, rot(t, ajuda, obrig), el);
// campo só de leitura (vem do escritório)
const ver = (t, ajuda, valor) => h('div', { class: 'ca-cp ca-ro' }, rot(t, ajuda), h('div', { class: 'ca-rov' }, valor || '—'));

// tomadores: os cadastrados pelo escritório e os que já receberam nota pelo app (sem repetir o documento)
export function tomadoresDe(modelo, notas = []) {
  const m = new Map();
  for (const t of modelo.tomadores || []) if (dig(t.doc)) m.set(dig(t.doc), { ...t, doc: dig(t.doc) });
  for (const n of notas) { const t = n.dados?.tomador; if (t && dig(t.doc) && !m.has(dig(t.doc))) m.set(dig(t.doc), { ...t, doc: dig(t.doc) }); }
  return [...m.values()].sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
}

// CPF: confere os dois dígitos verificadores
export function cpfValido(v) {
  const c = String(v || '').replace(/\D/g, ''); if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}
export function formNfseApp(ctx) {
  const { api, recarregar, fechar, D } = ctx;
  const E = D?.empresa || {};
  const modelo = modeloDe(E);
  const simples = /simples|mei/i.test(E.regime || '');
  const tomadores = tomadoresDe(modelo, D?.notas || []);
  const r0 = ctx.reenviar || null;
  const st = {
    passo: 1, data: r0?.data || hojeISO(), tomSel: r0?.tomador?.doc ? dig(r0.tomador.doc) : (tomadores.length === 1 ? tomadores[0].doc : ''), novo: !!(r0?.tomador?.doc && !tomadores.some((t) => t.doc === dig(r0.tomador.doc))),
    t: { doc: '', nome: '', cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '', ibge: '', email: '', fone: '', ...(r0?.tomador || {}) },
    serv: r0?.servico?.modelo || (modelo.servicos.length === 1 ? modelo.servicos[0].id : ''), abrirServ: false,
    descricao: r0?.servico?.descricao || '', local: r0?.servico?.local || (E.cidade ? `${nomeProprio(E.cidade)}${E.uf ? '/' + String(E.uf).toUpperCase() : ''}` : ''), compl: r0?.obs || '', pedido: r0?.pedidoB2B || '',
    valor: r0?.valores?.servico ? String(r0.valores.servico).replace('.', ',') : '', descInc: r0?.valores?.desconto ? String(r0.valores.desconto).replace('.', ',') : '', descCond: r0?.valores?.descCond ? String(r0.valores.descCond).replace('.', ',') : '',
  };
  if (st.tomSel && st.novo) st.t.doc = docFmt(st.tomSel);
  const servAtual = () => modelo.servicos.find((x) => x.id === st.serv) || null;
  if (!st.descricao && servAtual()?.descricao) st.descricao = servAtual().descricao;
  const tomAtual = () => (st.novo ? { ...st.t, doc: dig(st.t.doc) } : tomadores.find((t) => t.doc === st.tomSel) || null);
  const err = h('small', { class: 'ca-err', id: 'ca-nf-err' });
  const corpo = h('div', { class: 'ca-form ca-nfw' });
  const totBox = h('div', { class: 'ca-card ca-nf-tot', id: 'ca-nf-tot' });

  const pedido = () => {
    const sm = servAtual() || {}; const t = tomAtual() || {};
    return { tipo: 'nfse', v: 2, emissao: 'autorizar',
      tomador: { doc: dig(t.doc), nome: iniciaisMaiusculas(t.nome || ''), cep: dig(t.cep), logradouro: (t.logradouro || '').trim(), numero: (t.numero || '').trim(), complemento: (t.complemento || '').trim(), bairro: (t.bairro || '').trim(),
        cidade: (t.cidade || '').trim(), uf: (t.uf || '').trim().toUpperCase(), ibge: dig(t.ibge), email: (t.email || '').trim(), fone: (t.fone || '').trim() },
      servico: { modelo: sm.id || '', nome: sm.nome || '', cTribNac: dig(sm.cTribNac), cTribMun: sm.cTribMun || '', cNBS: dig(sm.cNBS), descricao: st.descricao.trim(), local: st.local.trim(), cIndOp: sm.cIndOp || '' },
      valores: { servico: num(st.valor), desconto: num(st.descInc), descCond: num(st.descCond) },
      trib: { tribISS: sm.tribISS || '1', retISS: sm.retISS || '1', aliqISS: String(sm.aliqISS || ''), ret: { ...(sm.ret || {}) }, ibscbs: { ...(sm.ibscbs || {}) } },
      data: st.data, obs: st.compl.trim(), pedidoB2B: st.pedido.trim(), destinatario: 'tomador' };
  };
  const pintaTot = () => {
    const c = calcular(pedido()); totBox.hidden = !(c.servico > 0);
    rc(totBox, h('div', { class: 'ca-gl' }, h('span', null, 'Valor da nota'), h('b', null, brl(c.base))),
      c.totRet > 0 ? h('div', { class: 'ca-gl' }, h('span', { class: 'ca-mut' }, 'Retenções'), h('span', null, '− ' + brl(c.totRet))) : null,
      c.totRet > 0 ? h('div', { class: 'ca-gl' }, h('span', null, 'Você recebe'), h('b', null, brl(c.liquido))) : null);
  };
  const inp = (o, k, extra = {}) => { const { muda, ...resto } = extra; return h('input', { class: 'ca-in', value: o[k] ?? '', oninput: (e) => { o[k] = e.target.value; if (muda) pintaTot(); }, ...resto }); };

  // questionar: motivo + texto, vai como mensagem para o escritório
  const questionar = () => {
    const q = { motivo: 'O serviço ou o código não é este', txt: '' };
    const caixa = h('div', { class: 'ca-card ca-quest', id: 'ca-nf-quest' },
      h('b', null, 'Falar com o escritório sobre esta nota'),
      h('select', { class: 'ca-in', id: 'ca-nf-qmot', onchange: (e) => { q.motivo = e.target.value; } }, ...['O serviço ou o código não é este', 'O imposto ou a retenção parece errado', 'O tomador não está na lista', 'Outro motivo'].map((m) => h('option', null, m))),
      h('textarea', { class: 'ca-ta', rows: 3, id: 'ca-nf-qtxt', placeholder: 'Explique, se quiser', oninput: (e) => { q.txt = e.target.value; } }),
      h('div', { class: 'ca-gl' }, h('button', { type: 'button', class: 'ca-bt', onclick: () => caixa.remove() }, 'Cancelar'), h('button', { type: 'button', class: 'ca-bt pri', id: 'ca-nf-qok', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; const sm = servAtual();
        try { await api.enviarMsg(`Sobre a nota de serviço que estou pedindo (${sm ? `${fmtCod(sm.cTribNac)} · ${sm.nome}` : 'sem serviço escolhido'}${st.valor ? ` · ${brl(num(st.valor))}` : ''}): ${q.motivo}.${q.txt.trim() ? ' ' + q.txt.trim() : ''}`); toast('Enviado ao escritório. A resposta chega em Mensagens.'); caixa.remove(); }
        catch (er) { toast(er.message); b.disabled = false; }
      } }, 'Enviar')));
    quest.replaceChildren(caixa);
  };
  const quest = h('div');
  const aviso = () => h('div', { class: 'ca-card ca-avq', id: 'ca-nf-aviso' }, h('span', null, 'Os códigos e os impostos foram definidos pelo escritório. Quer questionar algo?'),
    h('button', { type: 'button', class: 'ca-bt', id: 'ca-nf-quest-bt', onclick: questionar }, icon('msg', 14), ' Falar com o escritório'));

  const passos = () => h('div', { class: 'ca-passos', role: 'tablist' }, ...[['1', 'Pessoas'], ['2', 'Serviço'], ['3', 'Valores']].map(([n, t]) => h('button', { type: 'button', class: 'ca-passo' + (String(st.passo) === n ? ' on' : Number(n) < st.passo ? ' feito' : ''), onclick: () => { if (Number(n) < st.passo) { st.passo = Number(n); desenha(); } } }, h('i', null, n), h('span', null, t))));
  // "Copiar uma nota": as últimas notas emitidas (sem as canceladas); copia tomador, serviço, descrição e município.
  // Valor e data ficam em branco/hoje; códigos e impostos vêm sempre do modelo atual do escritório.
  const copiaveis = (D?.notas || []).filter((x) => x.dados?.v === 2 && x.status === 'concluido' && x.dados?.nf?.num && !x.dados.cancelada && !x.dados.acao)
    .sort((a, b) => String(b.dados.nf.emissao || b.criado_em || '').localeCompare(String(a.dados.nf.emissao || a.criado_em || ''))).slice(0, 10);
  const copiar = (x) => {
    const d = x.dados; const tdoc = dig(d.tomador?.doc);
    if (tdoc && tomadores.some((t) => t.doc === tdoc)) { st.tomSel = tdoc; st.novo = false; }
    else if (tdoc) { st.tomSel = tdoc; st.novo = true; st.t = { ...st.t, ...d.tomador, doc: docFmt(tdoc) }; }
    const sm = modelo.servicos.find((y) => y.id === d.servico?.modelo) || modelo.servicos.find((y) => dig(y.cTribNac) === dig(d.servico?.cTribNac));
    st.serv = sm ? sm.id : (modelo.servicos.length === 1 ? modelo.servicos[0].id : '');
    st.descricao = d.servico?.descricao || ''; st.local = d.servico?.local || st.local; st.compl = d.obs || '';
    st.valor = ''; st.descInc = ''; st.descCond = ''; st.data = hojeISO();
    st.copiada = x.id; st.abrirCopia = false; st.avisoCopia = sm ? '' : 'O serviço daquela nota não está mais liberado. Escolha o serviço na etapa 2.';
    desenha(); toast(`Dados da nota nº ${d.nf.num} copiados. Confira a data e informe o valor.`);
  };
  const blocoCopia = () => (copiaveis.length ? h('div', { class: 'ca-copiar ca-nf-copia' },
    h('button', { type: 'button', class: 'ca-bt lg', id: 'ca-nf-copiar', 'aria-expanded': st.abrirCopia ? 'true' : 'false', onclick: () => { st.abrirCopia = !st.abrirCopia; desenha(); } }, icon('doc', 16), st.copiada ? 'Copiar outra nota' : 'Copiar uma nota'),
    st.abrirCopia ? h('div', { class: 'ca-copiar', id: 'ca-nf-copia-lista' }, h('small', { class: 'ca-mut' }, 'Escolha a nota: copiamos o tomador, o serviço e a descrição. O valor e a data você informa.'),
      ...copiaveis.map((x) => h('button', { type: 'button', class: 'ca-copn' + (st.copiada === x.id ? ' on' : ''), id: 'ca-nf-cop-' + x.id, onclick: () => copiar(x) },
        h('span', null, h('b', null, `Nº ${x.dados.nf.num}`), ` · ${x.dados.tomador?.nome || ''}`),
        h('small', { class: 'ca-mut' }, [x.dados.nf.emissao ? x.dados.nf.emissao.split('-').reverse().join('/') : '', x.dados.servico?.nome || ''].filter(Boolean).join(' · '))))) : null,
    st.avisoCopia ? h('div', { class: 'ca-nf-aviso', id: 'ca-nf-copia-aviso' }, st.avisoCopia) : null) : null);
  const etapa1 = () => {
    const t = st.t;
    // 1.31: cidade do tomador novo começa com a da empresa (o cliente troca se for de outra cidade; o CEP preenche por cima)
    if (st.novo && !t.cidade && !t._cidMexeu && E.cidade) { t.cidade = nomeProprio(E.cidade); t.uf = t.uf || E.uf || ''; t._cidAuto = true; }
    const msg = h('small', { class: 'ca-mut', id: 'ca-nf-busca' });
    // CPF não tem consulta pública (LGPD): só o CNPJ é buscado; o CPF é conferido pelos dígitos
    const qual = () => { const n = dig(t.doc).length; return n === 11 ? 'cpf' : n === 14 ? 'cnpj' : ''; };
    const dica = () => { const q = qual(); bBusca.style.display = q === 'cpf' ? 'none' : '';
      msg.textContent = q === 'cpf' ? (cpfValido(t.doc) ? 'CPF: preencha o nome e o endereço (pessoa física não tem busca automática).' : 'CPF inválido: confira os números.') : q === 'cnpj' ? '' : dig(t.doc).length ? 'Digite o CPF (11 números) ou o CNPJ (14 números).' : ''; };
    const procurar = async () => { if (qual() !== 'cnpj') { dica(); return; } msg.textContent = 'Procurando…'; try { const r = await buscarCnpj(t.doc); Object.assign(t, { ...r, doc: t.doc }); t._cidAuto = false; desenha(); toast('Dados do CNPJ preenchidos. Confira.'); } catch (e) { msg.textContent = e.message; } };
    const bBusca = h('button', { type: 'button', class: 'ca-bt', id: 'ca-nf-cnpj', onclick: procurar }, 'Buscar');
    const cep = async () => { try { Object.assign(t, await buscarCep(t.cep)); t._cidAuto = false; desenha(); } catch (e) { toast(e.message); } };
    return [
      modelo.ambiente !== 'producao' ? h('div', { class: 'ca-nf-teste', id: 'ca-nf-teste', role: 'alert' }, h('b', null, 'Esta empresa está em ambiente de TESTE'), h('span', null, 'A nota sai sem valor fiscal. Solicite a seu contador para retirar do ambiente de TESTE.')) : null,
      blocoCopia(),
      h('div', { class: 'ca-sec' }, 'Informações gerais'),
      campo('Data de competência', AJN.compet, h('input', { class: 'ca-in', type: 'date', id: 'ca-nf-data', value: st.data, max: hojeISO(), oninput: (e) => { st.data = e.target.value; } }), true),
      h('div', { class: 'ca-sec' }, 'Emitente da NFS-e'),
      h('div', { class: 'ca-card ca-emit', id: 'ca-nf-emit' }, rot('Prestador', AJN.emit), h('b', null, E.razao || '—'), h('small', { class: 'ca-mut' }, [docFmt(E.cnpj), E.cidade ? `${E.cidade}${E.uf ? '/' + E.uf : ''}` : '', simples ? 'Optante do Simples Nacional' : E.regime].filter(Boolean).join(' · '))),
      h('div', { class: 'ca-sec' }, 'Tomador do serviço'),
      rot('Quem contratou', AJN.toma, true),
      h('div', { class: 'ca-toms', id: 'ca-nf-toms' },
        ...tomadores.map((x) => h('button', { type: 'button', class: 'ca-tom' + (!st.novo && st.tomSel === x.doc ? ' on' : ''), onclick: () => { st.novo = false; st.tomSel = x.doc; desenha(); } },
          h('i', { class: 'ca-radio' }), h('span', null, h('b', null, x.nome || docFmt(x.doc)), h('small', { class: 'ca-mut' }, [docFmt(x.doc), x.cidade].filter(Boolean).join(' · '))))),
        h('button', { type: 'button', class: 'ca-tom ca-tom-novo' + (st.novo ? ' on' : ''), id: 'ca-nf-tom-novo', onclick: () => { st.novo = true; desenha(); } }, h('i', { class: 'ca-radio' }), h('span', null, h('b', null, '+ Novo tomador'), h('small', { class: 'ca-mut' }, 'cadastrar pelo CNPJ ou CPF')))),
      st.novo ? h('div', { class: 'ca-card ca-form', id: 'ca-nf-novo' },
        campo('CNPJ ou CPF', '', h('div', { class: 'ca-gl ca-busca' }, (() => { const el = inp(t, 'doc', { id: 'ca-n-doc', inputmode: 'numeric', placeholder: 'CNPJ ou CPF, só números' }); el.addEventListener('input', dica); queueMicrotask(dica); return el; })(), bBusca), true), msg,
        campo('Nome ou razão social', '', inp(t, 'nome', { id: 'ca-n-nome', maxlength: 150 }), true),
        h('div', { class: 'ca-2' }, campo('CEP', 'Com o CEP o endereço se completa sozinho.', h('div', { class: 'ca-gl ca-busca' }, inp(t, 'cep', { id: 'ca-nf-cep', inputmode: 'numeric' }), h('button', { type: 'button', class: 'ca-bt', onclick: cep }, 'OK')), dig(t.doc).length === 14), campo('Número', '', inp(t, 'numero', { id: 'ca-nf-num' }))),
        campo('Rua', '', inp(t, 'logradouro', { id: 'ca-nf-rua' })), campo('Complemento', '', inp(t, 'complemento')),
        h('div', { class: 'ca-2' }, campo('Bairro', '', inp(t, 'bairro')), h('div', null, campo('Cidade/UF', '', h('div', { class: 'ca-gl' }, (() => { const el = inp(t, 'cidade', { id: 'ca-nf-cid' }); el.addEventListener('input', () => { t._cidMexeu = true; t._cidAuto = false; }); return el; })(), inp(t, 'uf', { id: 'ca-nf-uf', maxlength: 2, style: { maxWidth: '64px' } })), true), t._cidAuto ? h('small', { class: 'ca-mut ca-cid-dica', id: 'ca-nf-cid-dica' }, 'Preenchido com a cidade da sua empresa. Troque se o tomador for de outra cidade.') : null)),
        h('div', { class: 'ca-2' }, campo('E-mail', '', inp(t, 'email', { type: 'email' })), campo('Telefone', '', inp(t, 'fone', { inputmode: 'tel' })))) : null,
      ver('O destinatário é o próprio tomador?', AJN.dest, 'Sim'),
    ];
  };
  const etapa2 = () => {
    const sm = servAtual(); const ib = sm?.ibscbs || {};
    return [
      h('div', { class: 'ca-sec' }, 'Local da prestação'),
      campo('Município', AJN.local, inp(st, 'local', { id: 'ca-n-local', placeholder: 'Cidade/UF' }), true),
      h('div', { class: 'ca-sec' }, 'Serviço prestado'),
      campo('Código de Tributação Nacional', AJN.ctrib, h('div', { class: 'ca-cod' + (st.abrirServ ? ' aberto' : '') },
        h('button', { type: 'button', class: 'ca-in ca-cod-bt', id: 'ca-nf-cod', onclick: () => { st.abrirServ = !st.abrirServ; desenha(); } }, sm ? h('span', null, h('b', null, fmtCod(sm.cTribNac)), ` · ${sm.nome}`) : h('span', { class: 'ca-mut' }, 'Toque para escolher'), h('span', null, st.abrirServ ? '▴' : '▾')),
        st.abrirServ ? h('div', { class: 'ca-cod-lista', id: 'ca-nf-cod-lista' }, ...(modelo.servicos.length ? modelo.servicos.map((x) => h('button', { type: 'button', class: 'ca-tom' + (x.id === st.serv ? ' on' : ''), onclick: () => { st.serv = x.id; st.abrirServ = false; if (x.descricao) st.descricao = x.descricao; desenha(); } },
          h('i', { class: 'ca-radio' }), h('span', null, h('b', null, `${fmtCod(x.cTribNac)} · ${x.nome}`), x.descricao ? h('small', { class: 'ca-mut' }, x.descricao) : null))) : [h('small', { class: 'ca-mut' }, 'O escritório ainda não liberou os serviços da sua empresa. Fale com o escritório.')])) : null), true),
      sm ? h('div', { class: 'ca-ros' },
        ver('Imunidade, exportação ou não incidência do ISS?', AJN.imun, ['2', '3', '4'].includes(sm.tribISS) ? (TRIB_ISS.find((x) => x[0] === sm.tribISS) || [])[1] : 'Não'),
        ver('Item da NBS', AJN.nbs, sm.cNBS ? fmtNbs(sm.cNBS) : ''),
        ver('Código de Situação Tributária (IBS/CBS)', AJN.cst, ib.cst),
        ver('Código de Classificação Tributária', AJN.cclass, ib.cClassTrib),
        ver('Código indicador da operação', AJN.cind, sm.cIndOp)) : null,
      campo('Descrição do serviço', AJN.desc, h('textarea', { class: 'ca-ta', id: 'ca-n-serv', rows: 3, maxlength: 2000, oninput: (e) => { st.descricao = e.target.value; } }, st.descricao), true),
      h('div', { class: 'ca-sec' }, 'Informações complementares'),
      campo('Informações complementares', AJN.compl, h('textarea', { class: 'ca-ta', rows: 2, maxlength: 2000, oninput: (e) => { st.compl = e.target.value; } }, st.compl)),
      campo('Nº do pedido, ordem de compra ou de serviço', AJN.pedido, inp(st, 'pedido', { maxlength: 60 })),
    ];
  };
  const etapa3 = () => {
    const sm = servAtual() || {}; const ret = sm.ret || {}; const c = calcular(pedido());
    const pct = (k) => (num(ret[k]) > 0 ? `${String(ret[k]).replace('.', ',')}% · ${brl(c.ret[k])}` : 'Não retido');
    const tt = modelo.totTrib || {};
    pintaTot();
    return [
      h('div', { class: 'ca-sec' }, 'Valores do serviço'),
      campo('Valor do serviço (R$)', AJN.valor, inp(st, 'valor', { id: 'ca-n-valor', inputmode: 'decimal', placeholder: '0,00', muda: true }), true),
      h('div', { class: 'ca-2' }, campo('Desconto incondicionado', AJN.descInc, inp(st, 'descInc', { id: 'ca-nf-desc', inputmode: 'decimal', placeholder: '0,00', muda: true })),
        campo('Desconto condicionado', AJN.descCond, inp(st, 'descCond', { inputmode: 'decimal', placeholder: '0,00' }))),
      h('div', { class: 'ca-sec' }, 'ISS'),
      h('div', { class: 'ca-ros' },
        ver('Tributação do ISS', AJN.iss, (TRIB_ISS.find((x) => x[0] === (sm.tribISS || '1')) || [])[1]),
        ver('ISS com exigibilidade suspensa?', AJN.susp, 'Não'),
        ver('Retenção do ISS', AJN.retiss, (RET_ISS.find((x) => x[0] === (sm.retISS || '1')) || [])[1]),
        ver('Benefício municipal?', AJN.benef, 'Não'),
        ver('Regime especial de tributação', AJN.regesp, 'Nenhum')),
      h('div', { class: 'ca-sec' }, 'Outros tributos'),
      h('div', { class: 'ca-ros' },
        ver('Situação do PIS/COFINS', AJN.piscst, modelo.cstPisCofins ? `CST ${modelo.cstPisCofins}` : (simples ? 'Simples Nacional' : 'Definido pelo escritório')),
        ver('Retenção de PIS/COFINS/CSLL', AJN.pisret, ['pis', 'cofins', 'csll'].some((k) => num(ret[k]) > 0) ? RETENCOES.filter(([k]) => ['pis', 'cofins', 'csll'].includes(k) && num(ret[k]) > 0).map(([k, n]) => `${n} ${String(ret[k]).replace('.', ',')}%`).join(' · ') : 'Não retidos'),
        ver('IRRF', AJN.irrf, pct('irrf')), ver('INSS retido', AJN.inss, pct('inss')),
        ver('Valor aproximado dos tributos', AJN.aprox, tt.tipo === 'sn' && num(tt.sn) > 0 ? `Alíquota do Simples: ${String(tt.sn).replace('.', ',')}%` : tt.tipo === 'pct' ? `Federal ${tt.fed || 0}% · Estadual ${tt.est || 0}% · Municipal ${tt.mun || 0}%` : 'Não informado')),
      totBox, aviso(), quest,
    ];
  };
  const validar = (p) => {
    const d = pedido(); const f = [];
    if (p === 1) {
      if (!d.data) f.push('data de competência');
      if (!tomAtual()) f.push('tomador');
      else { const t = d.tomador; if (![11, 14].includes(dig(t.doc).length)) f.push('CPF ou CNPJ do tomador'); else if (dig(t.doc).length === 11 && !cpfValido(t.doc)) f.push('CPF do tomador (os números não conferem)'); if (t.nome.length < 3) f.push('nome do tomador'); if (!t.cidade) f.push('cidade do tomador'); const end = enderecoOk(t); if (dig(t.doc).length === 14 && !end.todos) f.push('endereço completo do tomador (CEP, rua e bairro)'); else if (!end.ok) f.push('endereço do tomador completo (CEP, rua e bairro) ou em branco'); }
    }
    if (p === 2) { if (!servAtual()) f.push('código de tributação (serviço)'); if (d.servico.descricao.length < 5) f.push('descrição do serviço'); if (!d.servico.local) f.push('município da prestação'); }
    if (p === 3) { if (!(d.valores.servico > 0)) f.push('valor do serviço'); if (d.valores.desconto >= d.valores.servico && d.valores.servico > 0) f.push('desconto menor que o valor'); }
    return f;
  };
  const avancar = async (b) => {
    const f = validar(st.passo); if (f.length) { err.textContent = 'Falta preencher: ' + f.join(', ') + '.'; return; }
    err.textContent = '';
    if (st.passo < 3) { st.passo++; desenha(); corpo.scrollIntoView?.({ block: 'start' }); return; }
    const dados = pedido(); dados.total = calcular(dados).base;
    b.disabled = true;
    try {
      // empresa no automático: o servidor emite na hora e avisa o escritório (sem a notificação de "pedido novo")
      const auto = modelo.auto === true && !!api.nfseAuto;
      const id = await api.pedir({ tipo: 'nota', titulo: `NFS-e para ${dados.tomador.nome}`.slice(0, 160), texto: brl(dados.total), dados }, [], { semAviso: auto });
      if (auto && id) {
        b.textContent = 'Emitindo sua nota…';
        let r = null; try { r = await api.nfseAuto(id); } catch (e2) { r = { ok: false, motivo: e2.message }; }
        if (r?.ok) toast(`Sua NFS-e nº ${r.nf?.num || ''} foi emitida${r.amb === 2 ? ' (teste, sem valor fiscal)' : ''}. Ela já está em Notas fiscais.`);
        else toast('Pedido enviado. O escritório vai conferir e concluir a emissão; a nota chega aqui.');
      } else toast('Pedido enviado. O escritório confere e autoriza; a nota chega aqui.');
      fechar?.(); recarregar?.();
    } catch (e) { err.textContent = e.message; b.disabled = false; }
  };
  const desenha = () => {
    rc(corpo, passos(), ...(st.passo === 1 ? etapa1() : st.passo === 2 ? etapa2() : etapa3()), err,
      h('div', { class: 'ca-gl ca-nf-nav' },
        st.passo > 1 ? h('button', { type: 'button', class: 'ca-bt lg', id: 'ca-nf-voltar', onclick: () => { st.passo--; err.textContent = ''; desenha(); } }, 'Voltar') : h('span'),
        h('button', { type: 'button', class: 'ca-bt pri lg', id: st.passo < 3 ? 'ca-nf-avancar' : 'ca-nota-ok', onclick: (e) => avancar(e.currentTarget) }, st.passo < 3 ? 'Avançar' : 'Enviar para o escritório')));
  };
  desenha();
  // município da prestação já preenchido com o da empresa, igual na nota (ex.: João Pessoa/PB); o cliente pode trocar
  // 1.31: a empresa não guarda o nome da cidade; vem do IBGE do Modelo da nota e também preenche a cidade do tomador novo
  if (!st.local || !E.cidade) municipioDaEmpresa({ uf: E.uf, ibge: modelo.ibge, cnpj: E.cnpj }).then((m) => {
    if (!m) return; const [cid, uf] = m.split('/');
    if (!E.cidade) { E.cidade = cid; E.uf = E.uf || uf; }
    let mudou = false;
    if (!st.local) { st.local = m; mudou = true; }
    const t = st.t; if (st.novo && !t.cidade && !t._cidMexeu) { t.cidade = cid; t.uf = t.uf || uf; if (!t.ibge && dig(modelo.ibge).length === 7) t.ibge = dig(modelo.ibge); t._cidAuto = true; mudou = true; }
    if (!mudou) return;
    // não redesenha enquanto o cliente digita: só preenche os campos da cidade que estão na tela
    const ae = document.activeElement; const cidEl = corpo.querySelector('#ca-nf-cid');
    if (ae && corpo.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) { if (cidEl && !cidEl.value) { cidEl.value = st.t.cidade; const ufEl = corpo.querySelector('#ca-nf-uf'); if (ufEl && !ufEl.value) ufEl.value = st.t.uf; } }
    else desenha();
  }).catch(() => {});
  return corpo;
}
