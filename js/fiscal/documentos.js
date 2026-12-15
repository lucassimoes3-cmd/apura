// apura. — leitura de documentos em PDF: Cartão CNPJ e termos de regime especial (TARE, FAIN e outros)
// Tudo é lido aqui no navegador. O resultado é sempre uma SUGESTÃO para o usuário conferir.
const dig = (s) => String(s || '').replace(/\D/g, '');
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

// linhas de texto (itens na mesma altura), de cima para baixo
export function linhasDoPdf(paginas, tol = 2.5) {
  return paginas.map((its, p) => {
    const rows = [];
    for (const it of [...its].sort((a, b) => b.y - a.y)) { const r = rows.find((q) => Math.abs(q.y - it.y) <= tol); if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] }); }
    rows.forEach((r) => r.its.sort((a, b) => a.x - b.x));
    return rows.map((r) => ({ p: p + 1, y: r.y, its: r.its, t: r.its.map((i) => i.s).join(' ') }));
  }).flat();
}

// ------------------------------------------------------------------ Cartão CNPJ (Comprovante de Inscrição e de Situação Cadastral)
export function lerCartaoCnpj(paginas) {
  const itens = paginas[0] || [];
  const texto = norm(itens.map((i) => i.s).join(' '));
  if (!/COMPROVANTE DE INSCRICAO|SITUACAO CADASTRAL|NUMERO DE INSCRICAO/.test(texto)) throw new Error('Não parece um Cartão CNPJ (Comprovante de Inscrição e de Situação Cadastral).');
  // valor logo abaixo do rótulo, na mesma coluna
  const abaixo = (re) => {
    const lab = itens.find((i) => re.test(norm(i.s))); if (!lab) return '';
    const cand = itens.filter((i) => i !== lab && i.y < lab.y - 2 && i.y > lab.y - 26 && i.x >= lab.x - 6 && i.x < lab.x + 260);
    if (!cand.length) return '';
    const yTop = Math.max(...cand.map((i) => i.y));
    return cand.filter((i) => Math.abs(i.y - yTop) < 2.5).sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').trim();
  };
  const tudo = itens.map((i) => i.s).join(' ');
  const cnpj = dig((tudo.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/) || [])[0]);
  const razao = abaixo(/^NOME EMPRESARIAL/);
  const fantasia = abaixo(/^TITULO DO ESTABELECIMENTO/);
  const ativ = abaixo(/^CODIGO E DESCRICAO DA ATIVIDADE ECONOMICA PRINCIPAL/);
  const cnaeM = ativ.match(/(\d{2})\.(\d{2})-(\d)-(\d{2})/);
  const cnae = cnaeM ? `${cnaeM[1]}${cnaeM[2]}-${cnaeM[3]}/${cnaeM[4]}` : '';
  const uf = (abaixo(/^UF$/).match(/\b[A-Z]{2}\b/) || [])[0] || '';
  const matriz = /\bMATRIZ\b/.test(texto) ? 'Matriz' : /\bFILIAL\b/.test(texto) ? 'Filial ' + cnpj.slice(8, 12) : '';
  const situacao = abaixo(/^SITUACAO CADASTRAL$/);
  // tipo pelo CNAE principal: 05–33 indústria; 45–47 comércio; demais serviços
  const div = Number(cnae.slice(0, 2));
  const tipos = !div ? [] : div >= 5 && div <= 33 ? ['industria'] : div >= 45 && div <= 47 ? ['comercio'] : ['servicos'];
  if (!cnpj) throw new Error('Não encontrei o CNPJ no documento.');
  const limpo = (v) => (/^\*+$/.test(v) ? '' : v);
  const endereco = { logradouro: limpo(abaixo(/^LOGRADOURO$/)), numero: limpo(abaixo(/^NUMERO$/)), complemento: limpo(abaixo(/^COMPLEMENTO$/)),
    cep: dig(abaixo(/^CEP$/)), bairro: limpo(abaixo(/^BAIRRO\/DISTRITO$/)), municipio: limpo(abaixo(/^MUNICIPIO$/)),
    email: limpo(abaixo(/^ENDERECO ELETRONICO$/)).toLowerCase(), telefone: limpo(abaixo(/^TELEFONE$/)) };
  return { cnpj, razao, fantasia: limpo(fantasia), cnae, atividade: ativ.replace(/^[\d.\-\s]+/, '').trim(), uf, estabelecimento: matriz, situacao, tipos, endereco };
}

// ------------------------------------------------------------------ termo de regime especial
const PCT = /(\d{1,3}(?:[.,]\d{1,4})?)\s*%|(\d{1,3}(?:[.,]\d{1,4})?)\s*\(?[a-zçãéí ]{3,40}\)?\s*por\s*cento/i;
const pctDe = (t) => { const m = t.match(PCT); return m ? Number((m[1] || m[2]).replace(',', '.')) : null; };
const DATA = /(\d{2})\/(\d{2})\/(\d{4})/g;
const iso = (d) => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(d); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

export function lerTermo(paginas, emp) {
  const L = linhasDoPdf(paginas);
  if (!L.length) throw new Error('O PDF não tem texto (pode ser escaneado). Preencha manualmente.');
  const porPag = new Map(); for (const l of L) porPag.set(l.p, (porPag.get(l.p) || '') + ' ' + l.t);
  const tudo = [...porPag.values()].join(' ').replace(/\s+/g, ' ');
  const T = norm(tudo);
  const achado = {};   // campo -> { valor, p, trecho }
  const onde = (re) => { for (const [p, t] of porPag) { const m = t.replace(/\s+/g, ' ').match(re); if (m) return { m, p, trecho: t.replace(/\s+/g, ' ').slice(Math.max(0, m.index - 40), m.index + 140).trim() }; } return null; };
  // tipo
  const tipo = /\bFAIN\b|FUNDO DE APOIO AO DESENVOLVIMENTO INDUSTRIAL/.test(T) ? 'FAIN' : /\bTARE\b|TERMO DE ACORDO/.test(T) ? 'TARE' : 'Outro';
  achado.tipo = { valor: tipo };
  // número do termo / processo
  const n = onde(/(?:TARE|Termo de Acordo(?: de Regime Especial)?|Regime Especial|Resolu[çc][ãa]o|Processo)\s*(?:n[º°o.]*|n[úu]mero)\s*:?\s*([\d][\d./-]{2,})/i);
  if (n) achado.numero = { valor: n.m[1].replace(/[.-]$/, ''), p: n.p, trecho: n.trecho };
  // CNPJ e IE
  const c = onde(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
  if (c) achado.cnpj = { valor: dig(c.m[0]), p: c.p, trecho: c.trecho, confere: !emp || dig(c.m[0]) === emp.cnpj, mesmoGrupo: emp && dig(c.m[0]).slice(0, 8) === emp.cnpj.slice(0, 8) };
  const ie = onde(/(?:inscri[çc][ãa]o estadual|CCICMS|IE)\s*(?:n[º°o.]*)?\s*:?\s*([\d][\d.-]{6,})/i);
  if (ie) achado.ie = { valor: dig(ie.m[1]), p: ie.p, trecho: ie.trecho, confere: !emp?.ie || dig(ie.m[1]) === dig(emp.ie) };
  // vigência
  const vg = onde(/(?:vig[êe]ncia|vigorar[áa]?|prazo de validade|v[áa]lido|produzir[áa] efeitos)[^.]{0,160}?(\d{2}\/\d{2}\/\d{4})(?:[^.]{0,60}?(\d{2}\/\d{2}\/\d{4}))?/i);
  if (vg) {
    const d1 = iso(vg.m[1]), d2 = vg.m[2] ? iso(vg.m[2]) : '';
    if (d2) { achado.inicio = { valor: d1 < d2 ? d1 : d2, p: vg.p, trecho: vg.trecho }; achado.fim = { valor: d1 < d2 ? d2 : d1, p: vg.p, trecho: vg.trecho }; }
    else if (/at[ée]\s*$|at[ée]\s+\d|at[ée] o dia|at[ée] \d/i.test(vg.trecho) || /at[ée]/i.test(vg.m[0])) achado.fim = { valor: d1, p: vg.p, trecho: vg.trecho };
    else achado.inicio = { valor: d1, p: vg.p, trecho: vg.trecho };
  }
  if (!achado.fim) { const anos = onde(/prazo de (\d{1,2}|um|dois|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez)\s*\(?[a-z ]*\)?\s*anos/i);
    if (anos) achado.prazoAnos = { valor: { um: 1, dois: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 }[anos.m[1].toLowerCase()] || Number(anos.m[1]), p: anos.p, trecho: anos.trecho }; }
  // fundamento: artigos, decretos e leis citados
  const arts = [...new Set((tudo.match(/\b(?:art(?:igo)?\.?\s*\d+[º°]?(?:[^,;.]{0,25}?(?:inciso|§|al[íi]nea)[^,;.]{0,20})?|Decreto\s*(?:n[º°o.]*)?\s*[\d.]+(?:\/\d{2,4})?|Lei\s*(?:Complementar\s*)?(?:n[º°o.]*)?\s*[\d.]+(?:\/\d{2,4})?)/gi) || []).map((x) => x.replace(/\s+/g, ' ').trim()))].slice(0, 6);
  if (arts.length) achado.fundamento = { valor: arts.join('; ') };
  // objeto / resumo
  const obj = onde(/(?:objeto|tem por (?:objeto|finalidade)|fica(?:m)? concedid[oa]s?|concede)[^.]{20,320}\./i);
  if (obj) { const t = obj.m[0].replace(/\s+/g, ' ').trim(); achado.resumo = { valor: t[0].toUpperCase() + t.slice(1), p: obj.p, trecho: obj.trecho }; }
  // efeitos: uma frase com palavra-chave vira uma sugestão de efeito
  const efeitos = [];
  for (const [p, t] of porPag) {
    for (const fr of t.replace(/\s+/g, ' ').split(/(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9§])/)) {
      const F = norm(fr);
      let tipoE = null;
      if (/CREDITO PRESUMIDO/.test(F)) tipoE = 'credito_presumido';
      else if (/REDUCAO DA BASE DE CALCULO|BASE DE CALCULO REDUZIDA/.test(F)) tipoE = 'reducao_base';
      else if (/CARGA TRIBUTARIA (EFETIVA|LIQUIDA|FINAL)|CARGA EFETIVA/.test(F)) tipoE = 'carga_efetiva';
      else if (/DIFERIMENTO|DIFERID[OA]/.test(F)) tipoE = 'diferimento';
      else if (/DISPENSAD[OA].{0,60}(ANTECIPA|RECOLHIMENTO|PAGAMENTO)|NAO SE APLICA.{0,40}ANTECIPA|SUSPENS[AO].{0,40}(ANTECIPA|RECOLHIMENTO)/.test(F)) tipoE = 'dispensa';
      if (!tipoE) continue;
      const receitas = [];
      if (/ANTECIPA|FRONTEIRA|ENTRADA.{0,40}OUTRA[S]? UNIDADE|OPERACOES INTERESTADUAIS/.test(F)) receitas.push('1154');
      if (/SUBSTITUICAO TRIBUTARIA|SUBSTITUTO/.test(F)) receitas.push('1106');
      const classes = [];
      if (/INSUMO|MATERIA[S]?[- ]PRIMA|MATERIA[S]? PRIMA|PRODUTO[S]? INTERMEDIARIO/.test(F)) classes.push('insumo');
      if (/EMBALAGE/.test(F)) classes.push('embalagem');
      if (/ATIVO (IMOBILIZADO|FIXO)|BENS DE CAPITAL|MAQUINAS|EQUIPAMENTOS/.test(F)) classes.push('ativo');
      if (/USO E CONSUMO/.test(F)) classes.push('uso');
      if (/REVENDA|COMERCIALIZA/.test(F)) classes.push('revenda');
      const ncm = [...new Set((fr.match(/\b\d{4}\.\d{2}(?:\.\d{2})?\b/g) || []).map((x) => x.replace(/\D/g, '')))].join(', ');
      const sobre = tipoE === 'credito_presumido' && /(DO|DA) (IMPOSTO|ICMS|ANTECIPACAO|VALOR DO IMPOSTO|VALOR DA ANTECIPACAO)/.test(F) ? 'imposto' : 'operacao';
      efeitos.push({ tipo: tipoE, sobre, pct: tipoE === 'dispensa' || tipoE === 'diferimento' ? null : pctDe(fr), receitas, classes, ncm, descricao: fr.trim().slice(0, 220), p });
    }
  }
  // mesmo tipo repetido: fica o primeiro de cada combinação
  const vistos = new Set();
  const unicos = efeitos.filter((e) => { const k = `${e.tipo}|${e.pct}|${e.classes.join()}|${e.receitas.join()}`; if (vistos.has(k)) return false; vistos.add(k); return true; }).slice(0, 8);
  return { achado, efeitos: unicos, paginas: porPag.size };
}
