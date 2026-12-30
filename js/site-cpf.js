// apura. — Calculadora "CPF ou empresa?" do site (para quem não é da área).
// Compara, por mês, trabalhar como pessoa física (com o CNPJ da pessoa física, o "CNPJ técnico", obrigatório a partir de
// 1º/03/2027) com uma empresa no Simples Nacional. Só duas perguntas: profissão e quanto recebe por mês.
// TODOS os números oficiais ficam em REGRAS: é aqui que se atualiza quando sair um valor novo.

export const REGRAS = {
  ano: 2027,
  salarioMinimo: 1743,          // Decreto 13.219/2026 (vale de 1º/01/2027)
  tetoInss: 8475.55,            // teto de 2026; o de 2027 sai em janeiro (só pesa em pró-labore alto)
  cbs: 0.104,                   // alíquota-padrão da CBS em 2027 (referência 10,5% da Res. Senado 61/2026, menos 0,1 do IBS de teste)
  ibs: 0.001,                   // IBS de teste em 2027
  limiteNano: 55000,            // nanoempreendedor: receita anual INFERIOR a 50% do limite do MEI (R$ 110 mil em 2027, LC 238/2026)
  limiteMei: 110000,
  meiServico: 0.05,             // DAS do MEI: 5% do salário mínimo + R$ 5 de ISS
  meiIss: 5,
  limiteSimples: 4800000,
  lucroIsentoMes: 50000,        // acima disso por mês, de uma mesma empresa, há retenção de 10% (Lei 15.270/2025)
  irTabela: [[2428.80, 0, 0], [2826.65, 0.075, 182.16], [3751.05, 0.15, 394.16], [4664.68, 0.225, 675.49], [Infinity, 0.275, 908.73]],
  irDescontoSimplificado: 607.20,
  irIsencao: 5000, irTransicao: 7350, irRedA: 978.62, irRedB: 0.133145, // redutor da Lei 15.270/2025
  inssClt: [[1621.00, 0.075], [2902.84, 0.09], [4354.27, 0.12], [8475.55, 0.14]], // desconto do empregado (tabela de 2026 até sair a de 2027)
  inssSimplificado: 0.11,       // 11% sobre o salário mínimo (autônomo, plano simplificado)
  inssProlabore: 0.11, cppAnexoIV: 0.20,
  fatorR: 0.28,
  margemParecido: 400,          // diferença por mês abaixo disso: "fica parecido" (a empresa tem o custo do contador)
};

// faixas do Simples (receita de 12 meses): [até, alíquota nominal, parcela a deduzir]
const ANEXOS = {
  III: [[180000, 0.06, 0], [360000, 0.112, 9360], [720000, 0.135, 17640], [1800000, 0.16, 35640], [3600000, 0.21, 125640], [4800000, 0.33, 648000]],
  IV: [[180000, 0.045, 0], [360000, 0.09, 8100], [720000, 0.102, 12420], [1800000, 0.14, 39780], [3600000, 0.22, 183780], [4800000, 0.33, 828000]],
  V: [[180000, 0.155, 0], [360000, 0.18, 4500], [720000, 0.195, 9900], [1800000, 0.205, 17100], [3600000, 0.23, 62100], [4800000, 0.305, 540000]],
};

// profissões: red = desconto na CBS/IBS (0,3 = 30% das 18 profissões do art. 127 da LC 214; 0,6 = saúde, Anexo III da LC 214);
// tipo no Simples: 'FR' (Anexo III com pró-labore de 28%, senão V), 'III' (Anexo III direto), 'IV' (Anexo IV, INSS patronal à parte);
// mei = a atividade pode ser MEI (aí também pode ser nanoempreendedor no CPF)
const S = 0.6, T = 0.3;
export const PROFISSOES = [
  ['Médico(a)', S, 'FR'], ['Dentista', S, 'FR'], ['Psicólogo(a)', S, 'FR'], ['Fisioterapeuta', S, 'FR'], ['Nutricionista', S, 'FR'],
  ['Fonoaudiólogo(a)', S, 'FR'], ['Enfermeiro(a)', S, 'FR'], ['Biomédico(a)', S, 'FR'],
  ['Advogado(a)', T, 'IV'], ['Contador(a)', T, 'III'], ['Engenheiro(a)', T, 'FR'], ['Arquiteto(a)', T, 'FR'], ['Administrador(a)', T, 'FR'],
  ['Economista', T, 'FR'], ['Economista doméstico(a)', T, 'FR'], ['Personal trainer (educação física)', T, 'III'], ['Agrônomo(a)', T, 'FR'],
  ['Veterinário(a)', T, 'FR'], ['Zootecnista', T, 'FR'], ['Biólogo(a)', T, 'FR'], ['Químico(a)', T, 'FR'], ['Estatístico(a)', T, 'FR'],
  ['Assistente social', T, 'FR'], ['Bibliotecário(a)', T, 'FR'], ['Museólogo(a)', T, 'FR'], ['Relações públicas', T, 'FR'],
  ['Técnico(a) industrial', T, 'FR'], ['Técnico(a) agrícola', T, 'FR'],
  ['Programador(a) / TI', 0, 'FR'], ['Designer', 0, 'FR'], ['Publicitário(a)', 0, 'FR'], ['Jornalista', 0, 'FR'], ['Consultor(a)', 0, 'FR'],
  ['Tradutor(a)', 0, 'FR'], ['Representante comercial', 0, 'FR'], ['Corretor(a) de imóveis', 0, 'III'], ['Corretor(a) de seguros', 0, 'III'],
  ['Fotógrafo(a)', 0, 'III', true], ['Professor(a) particular', 0, 'III', true], ['Esteticista', 0, 'III', true],
  ['Cabeleireiro(a)', 0, 'III', true], ['Maquiador(a)', 0, 'III', true], ['Manicure', 0, 'III', true],
].map(([nome, red, tipo, mei]) => ({ nome, red, tipo, mei: !!mei }));
export const OUTRA = { nome: 'Outra profissão', red: 0, tipo: 'FR', mei: false, outra: true };

const R = REGRAS;
const r2 = (v) => Math.round(v * 100) / 100;

export function irMensal(bruto, deducoes) {
  const base = Math.max(0, bruto - Math.max(deducoes, R.irDescontoSimplificado));
  const [, aliq, ded] = R.irTabela.find(([ate]) => base <= ate);
  let imp = Math.max(0, base * aliq - ded);
  if (bruto <= R.irIsencao) imp = 0;
  else if (bruto <= R.irTransicao) imp = Math.max(0, imp - Math.max(0, R.irRedA - R.irRedB * bruto));
  return r2(imp);
}

// INSS descontado do salário de carteira assinada (progressivo, até o teto)
export function inssClt(sal) {
  let tot = 0, ant = 0;
  for (const [ate, aliq] of R.inssClt) { if (sal > ant) tot += (Math.min(sal, ate) - ant) * aliq; ant = ate; }
  return r2(tot);
}
// IR a mais por causa de uma renda que soma com o salário (na declaração anual tudo é somado)
function irSomado(renda, deducao, sal, inssSal) {
  if (!sal) return irMensal(renda, deducao);
  return r2(Math.max(0, irMensal(sal + renda, inssSal + deducao) - irMensal(sal, inssSal)));
}

function simples(anexo, rbt12, fatMes) {
  const f = ANEXOS[anexo].find(([ate]) => rbt12 <= ate) || ANEXOS[anexo][5];
  const efetiva = rbt12 > 0 ? (rbt12 * f[1] - f[2]) / rbt12 : f[1];
  return { valor: r2(fatMes * efetiva), efetiva };
}

function opcaoEmpresa(anexo, prolabore, fat, rbt12, sal = 0) {
  const das = simples(anexo, rbt12, fat);
  const inss = r2(Math.max(0, Math.min(prolabore, R.tetoInss - sal)) * R.inssProlabore);
  const cpp = anexo === 'IV' ? r2(prolabore * R.cppAnexoIV) : 0;
  const ir = irSomado(prolabore, inss, sal, inssClt(sal));
  return { anexo, prolabore: r2(prolabore), das: das.valor, efetiva: das.efetiva, inss, cpp, ir, total: r2(das.valor + inss + cpp + ir) };
}

// fat = quanto recebe por mês (média); sal = salário de carteira assinada (0 se não tem). O salário não entra no imposto
// novo nem no limite do CNPJ técnico, mas soma no Imposto de Renda (declaração anual) e no teto do INSS.
export function calcular(prof, fat, sal = 0) {
  fat = Number(fat) || 0; sal = Number(sal) || 0;
  const inssSal = inssClt(sal);
  const anual = fat * 12;
  // pessoa física (CPF + CNPJ da pessoa física)
  const nano = prof.mei && anual < R.limiteNano;
  const cbs = nano ? 0 : r2(fat * (R.cbs + R.ibs) * (1 - prof.red));
  const inssPF = sal >= R.tetoInss ? 0 : r2(R.salarioMinimo * R.inssSimplificado);
  const irPF = irSomado(fat, inssPF, sal, inssSal);
  const pf = { cbs, inss: inssPF, ir: irPF, nano, total: r2(cbs + inssPF + irPF) };
  // empresa no Simples
  let emp = null;
  if (anual <= R.limiteSimples) {
    const min = R.salarioMinimo;
    if (prof.tipo === 'III') emp = opcaoEmpresa('III', min, fat, anual, sal);
    else if (prof.tipo === 'IV') emp = opcaoEmpresa('IV', min, fat, anual, sal);
    else {
      const a = opcaoEmpresa('III', Math.max(min, fat * R.fatorR), fat, anual, sal);
      const b = opcaoEmpresa('V', min, fat, anual, sal);
      emp = a.total <= b.total ? a : b;
    }
  }
  const dif = emp ? r2(pf.total - emp.total) : null;
  const veredito = !emp ? 'semSimples' : dif <= 0 ? 'cpf' : dif < R.margemParecido ? 'parecido' : 'empresa';
  const mei = prof.mei && anual <= R.limiteMei ? r2(R.salarioMinimo * R.meiServico + R.meiIss) : null;
  const lucroAlto = emp && (fat - emp.total - emp.prolabore) > R.lucroIsentoMes;
  const obrigaCnpjPF = !nano;
  return { fat, sal, anual, pf, emp, dif, veredito, mei, lucroAlto, obrigaCnpjPF };
}

// ------------------------------------------------------------------ tela
const brl = (v) => 'R$\u00a0' + Math.round(v).toLocaleString('pt-BR');
const brl2 = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const sem = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) e.append(f.nodeType ? f : document.createTextNode(String(f)));
  return e;
}
const ICONES = {
  'ic-pessoa': '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>',
  'ic-predio': '<path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4h7A1.5 1.5 0 0 1 15 5.5V20M15 10h3.5A1.5 1.5 0 0 1 20 11.5V20M3.5 20h17M8.5 8h3M8.5 11.5h3M8.5 15h3"/>',
};
function icone(nome) {
  const ns = 'http://www.w3.org/2000/svg', sv = document.createElementNS(ns, 'svg');
  sv.setAttribute('viewBox', '0 0 24 24'); sv.setAttribute('width', '20'); sv.setAttribute('height', '20'); sv.setAttribute('aria-hidden', 'true'); sv.setAttribute('class', 'cpf-ic');
  sv.innerHTML = ICONES[nome]; return sv;
}
const lerValor = (s) => { const d = String(s).replace(/[^\d,]/g, '').replace(',', '.'); return Number(d) || 0; };

export function montarCalculadora(raiz) {
  if (!raiz) return;
  const whats = raiz.dataset.whats || '';
  let prof = null;
  const id = (s) => 'cpf-' + s;
  const inProf = el('input', { id: id('prof'), class: 'cpf-in', placeholder: 'Comece a digitar: dentista, engenheiro…', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id('lista'), 'aria-describedby': id('e-prof') });
  const lista = el('ul', { id: id('lista'), class: 'cpf-lista', role: 'listbox', hidden: true });
  const erroProf = el('p', { id: id('e-prof'), class: 'cpf-erro', 'aria-live': 'polite' });
  const outraBox = el('label', { class: 'cpf-outra', hidden: true }, el('span', {}, 'Qual é a sua profissão?'), el('input', { id: id('outra'), class: 'cpf-in', maxlength: '60', placeholder: 'Ex.: tatuador(a)' }));
  const inValor = el('input', { id: id('valor'), class: 'cpf-in', inputmode: 'numeric', placeholder: 'R$ 0', autocomplete: 'off', 'aria-describedby': id('e-valor') });
  const erroValor = el('p', { id: id('e-valor'), class: 'cpf-erro', 'aria-live': 'polite' });
  const res = el('div', { class: 'cpf-res', id: id('res'), 'aria-live': 'polite' });
  const inSal = el('input', { id: id('sal'), class: 'cpf-in', inputmode: 'numeric', placeholder: 'R$ 0', autocomplete: 'off', 'aria-describedby': id('e-sal') });
  const erroSal = el('p', { id: id('e-sal'), class: 'cpf-erro', 'aria-live': 'polite' });
  const salBox = el('div', { class: 'cpf-salbox', hidden: true }, el('label', { class: 'cpf-campo', for: id('sal') }, el('span', {}, 'Qual o seu salário por mês (bruto)?')), inSal, erroSal);
  const chkClt = el('input', { type: 'checkbox', id: id('clt'), onchange: () => { salBox.hidden = !chkClt.checked; if (chkClt.checked) inSal.focus(); } });
  const cltBox = el('label', { class: 'cpf-chk', for: id('clt') }, chkClt, el('span', {}, 'Também trabalho de carteira assinada'));

  let ativo = -1;
  const escolher = (p) => {
    prof = p; inProf.value = p.nome; lista.hidden = true; inProf.setAttribute('aria-expanded', 'false'); erroProf.textContent = '';
    outraBox.hidden = !p.outra; if (p.outra) outraBox.querySelector('input').focus(); else inValor.focus();
  };
  const desenhaLista = () => {
    const q = sem(inProf.value.trim());
    const achou = q ? PROFISSOES.filter((p) => sem(p.nome).includes(q)) : PROFISSOES;
    const itens = [...achou.slice(0, 7), OUTRA];
    ativo = -1;
    lista.replaceChildren(...itens.map((p, i) => el('li', { role: 'option', id: id('op' + i), class: p.outra ? 'outra' : '', onmousedown: (e) => { e.preventDefault(); escolher(p); } }, p.nome)));
    lista._itens = itens; lista.hidden = false; inProf.setAttribute('aria-expanded', 'true');
  };
  inProf.addEventListener('input', () => { prof = null; outraBox.hidden = true; desenhaLista(); });
  inProf.addEventListener('focus', desenhaLista);
  inProf.addEventListener('blur', () => setTimeout(() => { lista.hidden = true; inProf.setAttribute('aria-expanded', 'false');
    if (!prof) { const q = sem(inProf.value.trim()); const ex = PROFISSOES.find((p) => sem(p.nome) === q); if (ex) escolher(ex); } }, 120));
  inProf.addEventListener('keydown', (e) => {
    const itens = lista._itens || [];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (lista.hidden) desenhaLista(); ativo = (ativo + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length;
      [...lista.children].forEach((li, i) => li.classList.toggle('on', i === ativo)); inProf.setAttribute('aria-activedescendant', id('op' + ativo)); }
    else if (e.key === 'Enter' && !lista.hidden && itens[ativo >= 0 ? ativo : 0]) { e.preventDefault(); escolher(itens[ativo >= 0 ? ativo : 0]); }
    else if (e.key === 'Escape') { lista.hidden = true; }
  });
  const mascara = (inp, erro) => inp.addEventListener('input', () => {
    erro.textContent = '';
    const n = Math.floor(lerValor(inp.value));
    inp.value = n ? 'R$ ' + n.toLocaleString('pt-BR') : '';
  });
  mascara(inValor, erroValor); mascara(inSal, erroSal);

  const calcularTela = (e) => {
    e?.preventDefault();
    let ok = true;
    if (!prof) { erroProf.textContent = 'Escolha a sua profissão na lista (ou "Outra profissão").'; ok = false; }
    const fat = lerValor(inValor.value);
    if (!fat) { erroValor.textContent = 'Informe quanto você recebe por mês.'; ok = false; }
    const sal = chkClt.checked ? lerValor(inSal.value) : 0;
    if (chkClt.checked && !sal) { erroSal.textContent = 'Informe o seu salário, ou desmarque a carteira assinada.'; ok = false; }
    if (!ok) return;
    mostrar(calcular(prof, fat, sal));
  };

  function mostrar(c) {
    const nomeProf = prof.outra ? (outraBox.querySelector('input').value.trim() || 'Outra profissão') : prof.nome;
    const cab = el('p', { class: 'cpf-cab' }, `${nomeProf} · ${brl(c.fat)} por mês` + (c.sal ? ` · salário de ${brl(c.sal)}` : ''));
    const cartao = (cls, ic, tit, valor) => el('div', { class: 'cpf-op ' + cls }, el('span', { class: 'cpf-op-t' }, icone(ic), tit),
      el('b', {}, valor), el('small', {}, 'por mês em impostos'));
    const melhorEmp = c.veredito === 'empresa', melhorCpf = c.veredito === 'cpf';
    const blocos = [cab,
      cartao(melhorCpf ? 'melhor' : '', 'ic-pessoa', 'No seu CPF (CNPJ técnico)', brl(c.pf.total)),
      c.emp ? cartao(melhorEmp ? 'melhor' : '', 'ic-predio', 'Com uma empresa no Simples', brl(c.emp.total)) : null];
    const frases = {
      empresa: ['Abrir empresa compensa', `Você economizaria cerca de ${brl(c.dif)} por mês, ou ${brl(Math.round(c.dif) * 12)} por ano.`, 'ok'],
      parecido: ['Fica parecido', `A diferença é de cerca de ${brl(Math.abs(c.dif))} por mês. Como a empresa tem o custo do contador, vale conversar antes de decidir.`, 'meio'],
      cpf: ['No CPF tende a sair melhor', `Trabalhando no CPF, você pagaria cerca de ${brl(Math.abs(c.dif))} a menos por mês.`, 'cpf'],
      semSimples: ['Acima do limite do Simples', 'Com esse valor, a empresa não pode ficar no Simples. Fale com o escritório para ver o melhor caminho.', 'meio'],
    }[c.veredito];
    blocos.push(el('div', { class: 'cpf-ver ' + frases[2] }, el('b', {}, frases[0]), el('span', {}, frases[1])));
    const avisos = [];
    if (prof.red === 0.6) avisos.push('Serviços de saúde têm 60% de desconto no imposto novo (CBS).');
    else if (prof.red === 0.3) avisos.push('A sua profissão tem 30% de desconto no imposto novo (CBS).');
    if (c.pf.nano) avisos.push(`Como você recebe menos de ${brl(R.limiteNano)} por ano, no CPF não paga o imposto novo (CBS).`);
    else avisos.push('No CPF, a partir de março de 2027 você precisa do CNPJ da pessoa física ("CNPJ técnico") e passa a pagar o imposto novo (CBS).');
    if (c.mei) avisos.push(`A sua atividade pode ser MEI: com MEI, o imposto fica em cerca de ${brl(c.mei)} por mês (até ${brl(R.limiteMei)} por ano).`);
    if (c.lucroAlto) avisos.push(`Lucro acima de ${brl(R.lucroIsentoMes)} por mês tirado de uma mesma empresa tem imposto de 10%. O escritório ajuda a planejar.`);
    if (c.sal) avisos.push('O seu salário não entra no imposto novo, mas soma no Imposto de Renda: na declaração anual, a renda extra é calculada junto com o salário.');
    if (prof.outra) avisos.push('Para "Outra profissão" usamos a regra mais comum. A sua pode ter regras próprias.');
    blocos.push(el('ul', { class: 'cpf-avisos' }, avisos.map((a) => el('li', {}, a))));
    const msg = `Olá! Usei a calculadora "CPF ou empresa?" do site. Profissão: ${nomeProf}. Recebo cerca de ${brl(c.fat)} por mês${c.sal ? ` e tenho carteira assinada com salário de ${brl(c.sal)}` : ''}. Quero entender o melhor caminho para mim.`;
    blocos.push(el('a', { class: 'bt bt-pri cpf-cta', id: id('cta'), href: whats ? `https://wa.me/${whats}?text=${encodeURIComponent(msg)}` : '#', target: '_blank', rel: 'noopener' }, 'Quero falar com o escritório'));
    // de onde vêm os números
    const linha = (t, v) => el('div', {}, el('dt', {}, t), el('dd', {}, v));
    const pctCbs = ((R.cbs + R.ibs) * (1 - prof.red) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    const det = el('details', { class: 'cpf-det' }, el('summary', {}, 'Ver de onde vêm os números'),
      el('h4', {}, 'No CPF (CNPJ técnico)'), el('dl', {},
        linha(c.pf.nano ? 'Imposto novo (CBS e IBS): não paga' : `Imposto novo (CBS e IBS), ${pctCbs}%`, brl2(c.pf.cbs)),
        linha(c.sal >= R.tetoInss ? 'INSS (já pago no teto pela carteira assinada)' : 'INSS (11% sobre o salário mínimo)', brl2(c.pf.inss)),
        linha(c.sal ? 'Imposto de Renda a mais (somado com o salário)' : 'Imposto de Renda (carnê-leão)', brl2(c.pf.ir))),
      c.emp ? el('h4', {}, 'Na empresa') : null,
      c.emp ? el('dl', {},
        linha(`Simples Nacional (${(c.emp.efetiva * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%)`, brl2(c.emp.das)),
        linha(`INSS do seu salário na empresa (pró-labore de ${brl(c.emp.prolabore)})`, brl2(c.emp.inss)),
        c.emp.cpp ? linha('INSS da empresa sobre o pró-labore (20%)', brl2(c.emp.cpp)) : null,
        linha(c.sal ? 'Imposto de Renda a mais do pró-labore (somado com o salário)' : 'Imposto de Renda do pró-labore', brl2(c.emp.ir))) : null,
      el('p', {}, c.emp ? 'O que sobra na empresa você retira como lucro, sem imposto até R$ 50 mil por mês.' : ''),
      el('p', { class: 'cpf-mini' }, `Regras de ${R.ano}: salário mínimo de ${brl2(R.salarioMinimo)}, CBS de ${(R.cbs * 100).toLocaleString('pt-BR')}% e IBS de ${(R.ibs * 100).toLocaleString('pt-BR')}%, tabela do Imposto de Renda com a isenção até R$ 5 mil (Lei 15.270/2025) e tabelas do Simples Nacional. Considera você sem despesas para abater e não inclui o ISS da prefeitura nem o custo do contador. Com carteira assinada, usa a tabela de INSS do empregado de 2026 até sair a de 2027.`));
    blocos.push(det);
    blocos.push(el('p', { class: 'cpf-mini' }, 'Estimativa com as regras de 2027. O cálculo exato é com o escritório.'));
    res.replaceChildren(...blocos.filter(Boolean));
    res.hidden = false;
    if (window.innerWidth < 900) res.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  const form = el('form', { class: 'cpf-form', id: id('form'), novalidate: true, onsubmit: calcularTela },
    el('label', { class: 'cpf-campo', for: id('prof') }, el('span', {}, 'Qual a sua profissão?')),
    el('div', { class: 'cpf-busca' }, inProf, lista), erroProf, outraBox,
    el('label', { class: 'cpf-campo', for: id('valor') }, el('span', {}, 'Quanto você recebe por mês, em média?')), inValor, erroValor,
    cltBox, salBox,
    el('button', { class: 'bt bt-pri cpf-calc', id: id('calcular'), type: 'submit' }, 'Calcular'),
    el('p', { class: 'cpf-mini cpf-gratis' }, 'Gratuito. Não pedimos seus dados.'));
  res.hidden = true;
  raiz.replaceChildren(form, res);
}

montarCalculadora(document.getElementById('cpf-calc'));
