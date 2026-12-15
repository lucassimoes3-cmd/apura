// apura. — Consertar erros do SPED (EFD ICMS/IPI e EFD-Contribuições).
// Lê o relatório de pendências do PVA (PDF), roda as conferências do próprio apura. no TXT,
// agrupa os erros em três faixas (corrijo sozinho / você escolhe / não consigo) e gera o TXT consertado.
// Nada é alterado sem a escolha do usuário: aplicar() só executa os grupos marcados.

import { catalogo, posCampo } from './consertar_catalogo.js';

const L = (...c) => '|' + c.join('|') + '|';
const c2 = (s) => { const t = String(s ?? '').trim(); if (!t) return 0; return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100) || 0; };
const v2 = (n) => (n / 100).toFixed(2).replace('.', ',');
const pctTxt = (p) => (Math.round(p * 100) / 100).toFixed(2).replace('.', ',');

// ------------------------------------------------------------------ TXT
export function tipoTxt(texto) {
  const l0 = (texto.split(/\r?\n/, 1)[0] || '');
  if (!l0.startsWith('|0000|')) return null;
  if (/\n\|M001\||\n\|F001\||\n\|A001\|/.test(texto)) return 'contrib';
  if (/\n\|E001\||\n\|C001\|/.test(texto)) return 'fiscal';
  return null;
}
export function cabecalhoTxt(texto, tipo) {
  const r = (texto.split(/\r?\n/, 1)[0] || '').split('|');
  if (tipo === 'contrib') return { nome: r[8] || '', cnpj: r[9] || '', uf: r[10] || '', ini: r[6] || '', fim: r[7] || '' };
  return { nome: r[6] || '', cnpj: r[7] || '', uf: r[9] || '', ie: r[10] || '', ini: r[4] || '', fim: r[5] || '', indAtiv: r[15] || '', perfil: r[14] || '' };
}
export const compDoTxt = (cab) => (cab.fim && cab.fim.length === 8 ? `${cab.fim.slice(4, 8)}-${cab.fim.slice(2, 4)}` : '');

// GTIN-8/12/13/14 com dígito verificador
export function gtinValido(s) {
  if (!/^\d+$/.test(s) || ![8, 12, 13, 14].includes(s.length)) return false;
  const d = s.split('').map(Number); const dv = d.pop(); let soma = 0;
  d.reverse().forEach((x, i) => { soma += x * (i % 2 === 0 ? 3 : 1); });
  return (10 - (soma % 10)) % 10 === dv;
}

// recontagem dos fechamentos de bloco (x990), 9900, 9990 e 9999 — vale para os dois SPEDs
export function recontar(linhas) {
  const corpo = linhas.filter((l) => !/^\|(9900|9990|9999)\|/.test(l));
  const blocos = {};
  for (const l of corpo) { const b = l.split('|')[1][0]; blocos[b] = (blocos[b] || 0) + 1; }
  const out = corpo.map((l) => { const r = l.split('|'); if (/^[0-9A-Z]990$/.test(r[1]) && r[1] !== '9990') return L(r[1], String(blocos[r[1][0]])); return l; });
  const cont = new Map(); for (const l of out) { const t = l.split('|')[1]; if (/^9(001|900|990|999)$/.test(t)) continue; cont.set(t, (cont.get(t) || 0) + 1); }
  cont.set('9001', 1);
  const regs9 = [...cont.keys(), '9900', '9990', '9999'];
  const l9900 = regs9.map((t) => L('9900', t, String(t === '9900' ? regs9.length : (cont.get(t) || 1))));
  const sem9 = out.filter((l) => !/^\|9(001|990|999)\|/.test(l));
  const r9001 = out.find((l) => l.startsWith('|9001|')) || L('9001', '0');
  const bloco9 = [r9001, ...l9900];
  const final = [...sem9, ...bloco9, L('9990', String(bloco9.length + 2))];
  final.push(L('9999', String(final.length + 1)));
  return final;
}

// ------------------------------------------------------------------ PDF do PVA
// O relatório "Pendências de Validação" vem às vezes girado (o pdf.js entrega x como linha).
// Lê pela posição das colunas do cabeçalho; o conteúdo do registro é o que começa com "|".
export function lerPva(paginas) {
  const plano = paginas.flat().map((i) => i.s).join(' ');
  if (!/Pend[êe]ncias de Valida[çc][ãa]o/i.test(plano)) throw new Error('Este PDF não parece o relatório de erros do PVA ("Pendências de Validação").');
  const out = { cnpj: (plano.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/) || [''])[0].replace(/\D/g, ''), periodo: (plano.match(/\d{2}\/\d{2}\/\d{4} [àa] \d{2}\/\d{2}\/\d{4}/) || [''])[0],
    nome: '', total: null, erros: [] };
  const mt = plano.match(/Total de Erros\s+(\d+)/i); if (mt) out.total = Number(mt[1]);
  let msgAtual = ''; let secao = 'erro';
  paginas.forEach((itens) => {
    const hdr = (re) => itens.find((i) => re.test(i.s));
    const hLinha = hdr(/^Linha Posi/i), hCampo = itens.find((i) => i.s === 'Campo'), hEsp = hdr(/^Valor Esperado/i), hCC = hdr(/^Conte[úu]do do Campo/i), hReg = itens.find((i) => i.s === 'Registro'), hCR = hdr(/^Conte[úu]do do Registro/i);
    if (!hLinha || !hCR) return;
    const girado = Math.abs(hLinha.x - hCR.x) < Math.abs(hLinha.y - hCR.y);
    const P = (i) => (girado ? { r: i.x, c: i.y } : { r: -i.y, c: i.x });
    const col = (i) => (i ? P(i).c : null);
    const cL = col(hLinha), cCa = col(hCampo) ?? cL + 70, cE = col(hEsp) ?? cCa + 60, cC = col(hCC) ?? cE + 85, cR = col(hReg) ?? cC + 100;
    const b1 = (cL + cCa) / 2, b2 = (cCa + cE) / 2, b3 = (cE + cC) / 2, b4 = (cC + cR) / 2, b5 = cR + 25;
    const rowHdr = Math.max(P(hLinha).r, P(hCR).r);
    if (!out.nome) { const n = itens.find((i) => /^Contribuinte:?$/.test(i.s)); if (n) { const pn = P(n); const viz = itens.filter((i) => i !== n && Math.abs(P(i).r - pn.r) < 4 && P(i).c > pn.c && !/:$/.test(i.s)).sort((a, b) => P(a).c - P(b).c)[0]; if (viz) out.nome = viz.s; } }
    const corpo = itens.filter((i) => P(i).r > rowHdr + 2 && !/^P[áa]gina \d+ de\s*\d+/i.test(i.s));
    // seções ERROS / ADVERTÊNCIAS no meio da página
    const marcas = corpo.filter((i) => i.s === 'Mensagem').map((i) => ({ r: P(i).r, msg: corpo.filter((j) => j !== i && Math.abs(P(j).r - P(i).r) < 3).sort((a, b) => P(a).c - P(b).c).map((j) => j.s).join(' ').trim() }));
    const secoes = itens.filter((i) => /^(ERROS|ADVERT[ÊE]NCIAS)$/i.test(i.s)).map((i) => ({ r: P(i).r, s: /^ERROS$/i.test(i.s) ? 'erro' : 'adv' }));
    const ehMsg = (i) => i.s === 'Mensagem' || marcas.some((m) => Math.abs(P(i).r - m.r) < 3);
    const ancoras = corpo.filter((i) => !ehMsg(i) && P(i).c < b1 && /^(\d+|N\/A)$/.test(i.s)).map((i) => P(i).r).sort((a, b) => a - b);
    const segs = []; // cada âncora vira um erro; a mensagem é a última que veio antes (pode estar na página anterior)
    for (const r of ancoras) {
      const m = marcas.filter((x) => x.r < r).pop(); const s = secoes.filter((x) => x.r < r).pop();
      segs.push({ r, msg: m ? m.msg : msgAtual, sec: s ? s.s : secao, its: [] });
    }
    if (marcas.length) msgAtual = marcas[marcas.length - 1].msg;
    if (secoes.length) secao = secoes.sort((a, b) => a.r - b.r)[secoes.length - 1].s;
    for (const i of corpo) {
      if (ehMsg(i) || /^(ERROS|ADVERT[ÊE]NCIAS)$/i.test(i.s)) continue;
      const p = P(i); if (!segs.length) continue;
      let best = segs[0]; for (const sg of segs) if (Math.abs(sg.r - p.r) < Math.abs(best.r - p.r)) best = sg;
      if (Math.abs(best.r - p.r) > 25) continue;
      best.its.push(i);
    }
    for (const sg of segs) {
      const ord = sg.its.sort((a, b) => P(a).r - P(b).r || P(a).c - P(b).c);
      const pega = (f) => ord.filter(f).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
      const conteudo = ord.filter((i) => i.s.startsWith('|') || P(i).c >= b5).sort((a, b) => P(a).r - P(b).r || P(a).c - P(b).c).map((i) => i.s).join('');
      const linhaTxt = pega((i) => P(i).c < b1 && !i.s.startsWith('|'));
      const campoTxt = pega((i) => P(i).c >= b1 && P(i).c < b2 && !i.s.startsWith('|'));
      const esperado = pega((i) => P(i).c >= b2 && P(i).c < b3 && !i.s.startsWith('|'));
      const conteudoCampo = pega((i) => P(i).c >= b3 && P(i).c < b4 && !i.s.startsWith('|'));
      const reg = pega((i) => P(i).c >= b4 && P(i).c < b5 && !i.s.startsWith('|'));
      const mc = campoTxt.match(/^(\d+)\s*-\s*([A-Z0-9_]+)/);
      const regTxt = (reg.match(/[0-9A-Z]\d{3}/) || [])[0] || (conteudo.match(/^\|([0-9A-Z]\d{3})\|/) || [])[1] || '';
      const soNome = !mc && /^[A-Z][A-Z0-9_]+$/.test(campoTxt) ? campoTxt : '';
      out.erros.push({ msg: sg.msg, adv: sg.sec === 'adv', linha: /^\d+$/.test(linhaTxt) ? Number(linhaTxt) : null, pos: mc ? Number(mc[1]) : (soNome ? posCampo(regTxt, soNome) : null), campo: mc ? mc[2] : soNome,
        esperado, conteudoCampo, reg: regTxt, conteudo });
    }
  });
  return out;
}

// ------------------------------------------------------------------ conferências e grupos
// cada grupo: { id, faixa: 'auto'|'escolha'|'manual', titulo, oque, como, porque, base, itens:[{idx, texto}], pva, opcoes, padrao, precisaXml }
function indice(linhas) {
  const regs = linhas.map((l) => l.split('|'));
  const pai = new Array(linhas.length).fill(-1);
  let c100 = -1;
  regs.forEach((r, i) => { const t = r[1] || ''; if (t === 'C100') c100 = i; else if (/^C1[0-9][0-9]$/.test(t) && t !== 'C100') pai[i] = c100; else if (!t.startsWith('C1')) c100 = -1; });
  return { regs, pai };
}
const REGULAR = ['00', '01', '06', '07', '08'];

export function conferir(texto, tipo, { pva = null, emp = null, lembrar = {} } = {}) {
  const linhas = texto.split(/\r?\n/).filter((l) => l.startsWith('|'));
  const { regs } = indice(linhas);
  const grupos = []; const usados = new Set(); // erros do PVA já explicados
  const doPva = (f) => (pva?.erros || []).filter((e, k) => { if (usados.has(k)) return false; if (f(e)) { usados.add(k); return true; } return false; }); // cada erro do PVA é explicado por um grupo só
  const add = (g) => { if (g.itens.length || g.pva) grupos.push(g); };

  // 1) código de barras inválido (0200) — "SEM GTIN", letras, dígito errado
  {
    const itens = []; regs.forEach((r, i) => { if (r[1] === '0200' && r[4] && !gtinValido(r[4].trim())) itens.push({ idx: i, texto: `${r[2]} · ${r[3]} · código "${r[4]}"` }); });
    const p = doPva((e) => /c[óo]digo de barras/i.test(e.msg) || e.campo === 'COD_BARRA');
    add({ id: 'gtin', faixa: 'auto', titulo: 'Código de barras inválido no cadastro de produtos (0200)', itens, pva: p.length,
      oque: `${itens.length} produto${itens.length === 1 ? '' : 's'} com o código de barras preenchido com texto ou número inválido (ex.: "SEM GTIN").`,
      como: 'O campo COD_BARRA fica em branco, que é o correto quando o produto não possui código de barras.',
      porque: 'O campo só aceita um GTIN válido (8, 12, 13 ou 14 dígitos com dígito verificador). Quando não há código, ele fica vazio.' + (p.length && p.length < itens.length ? ` O PVA apontou ${p.length}; todos os ${itens.length} são corrigidos para que o erro não se repita.` : ''),
      base: 'Guia Prático da EFD ICMS/IPI, registro 0200, campo 04', fix: (op) => { for (const it of itens) op.set(it.idx, 4, ''); } });
  }
  // 2) IPI (E500) sem ser contribuinte do IPI (EFD ICMS/IPI)
  if (tipo === 'fiscal') {
    const r0 = regs[0]; const temE500 = regs.some((r) => r[1] === 'E500');
    const p = doPva((e) => /contribuinte do IPI/i.test(e.msg) || (e.reg === '0000' && e.campo === 'IND_ATIV'));
    if ((r0 && r0[15] === '1' && temE500) || p.length) {
      const e510 = regs.filter((r) => r[1] === 'E510'); const cfops = [...new Set(e510.map((r) => r[2]))];
      const ipiTot = e510.reduce((t, r) => t + c2(r[5]), 0);
      const industria = (emp?.tipos || []).includes('industria');
      const sug = lembrar.ipi || (emp ? (industria ? 'industrial' : 'remover') : (ipiTot > 0 ? 'industrial' : 'remover'));
      const idxE5 = []; regs.forEach((r, i) => { if (/^E5\d\d$/.test(r[1])) idxE5.push(i); });
      add({ id: 'ipi', faixa: 'escolha', titulo: 'Bloco de IPI (E500) sem ser contribuinte do IPI', pva: p.length, itens: [{ idx: 0, texto: `0000 · atividade "${r0?.[15] === '1' ? 'Outros' : r0?.[15]}" · E500 com ${e510.length} CFOP(s): ${cfops.join(', ')} · IPI ${v2(ipiTot)}` }],
        oque: 'A empresa está como "Outros" no registro 0000, mas o arquivo traz a apuração do IPI (E500/E510/E520).',
        como: 'Escolha entre retirar o bloco do IPI ou alterar a atividade para industrial.',
        porque: ipiTot > 0 ? 'Há IPI lançado no E510: confira se o estabelecimento industrializa.' : `As operações do bloco são de ${cfops.some((x) => /^[15]1(0[1-3]|2)/.test(x)) ? 'industrialização e comércio' : 'comércio'} e o IPI está zerado.`,
        base: 'Guia Prático da EFD ICMS/IPI, registro 0000 (IND_ATIV) e bloco E500',
        opcoes: [
          { id: 'remover', rotulo: 'Retirar o bloco do IPI', desc: `Remove os registros E500/E510/E520 (${idxE5.length} linhas) e recalcula os totalizadores. Indicado para lojas e filiais que não industrializam.` },
          { id: 'industrial', rotulo: 'Alterar a atividade para "Industrial ou equiparado"', desc: 'Altera o campo IND_ATIV do registro 0000 para 0 e mantém o bloco. Indicado para estabelecimento industrial.' },
        ], padrao: sug,
        fix: (op, esc) => { if (esc === 'remover') idxE5.forEach((i) => op.del(i)); else op.set(0, 15, '0'); } });
    }
  }
  // 3) nota sem o resumo C190 (EFD ICMS/IPI): pede o XML da nota
  if (tipo === 'fiscal') {
    const temC190 = new Set(); let cur = -1;
    regs.forEach((r, i) => { if (r[1] === 'C100') cur = i; else if (r[1] === 'C190' && cur >= 0) temC190.add(cur); else if (!/^C1\d\d$/.test(r[1] || '')) cur = -1; });
    const faltam = []; regs.forEach((r, i) => { if (r[1] === 'C100' && REGULAR.includes(r[6]) && !temC190.has(i) && c2(r[12]) > 0) faltam.push(i); });
    const p = doPva((e) => /filho obrigat/i.test(e.msg) && (e.reg === 'C190' || /C190/.test(e.esperado + e.conteudoCampo + e.campo)));
    if (faltam.length || p.length) {
      add({ id: 'c190', faixa: 'escolha', precisaXml: true, titulo: 'Nota sem o resumo por CST/CFOP (C190)', pva: p.length,
        itens: faltam.map((i) => { const r = regs[i]; return { idx: i, chave: r[9], texto: `${r[5] === '65' ? 'NFC-e' : 'NF-e'} ${r[8]} · ${r[10] ? r[10].slice(0, 2) + '/' + r[10].slice(2, 4) + '/' + r[10].slice(4) : ''} · R$ ${r[12]} · linha ${i + 1}`, linha: i + 1 }; }),
        oque: `${faltam.length} nota${faltam.length === 1 ? '' : 's'} escriturada${faltam.length === 1 ? '' : 's'} como normal, mas sem o C190 (resumo por CST, CFOP e alíquota).`,
        como: 'Com o XML da nota, o C190 é gerado por CST, CFOP e alíquota, somando os valores dos itens; os totais do C100 (base, ICMS, ST e IPI) acompanham o C190 gerado.',
        porque: 'O TXT não informa qual produto foi vendido nessa nota, então o resumo só fica certo com o XML. Notas canceladas e denegadas não precisam de C190.',
        base: 'Guia Prático da EFD ICMS/IPI, registro C190 (obrigatório para documento regular)',
        opcoes: [{ id: 'xml', rotulo: 'Gerar pelo XML da nota', desc: 'Importe o XML no campo abaixo.' }], padrao: 'xml',
        fix: (op, esc, ctx) => {
          for (const i of faltam) {
            const n = (ctx.xmls || []).find((x) => x.chave === regs[i][9]); if (!n) continue;
            const novos = c190DoXml(n); op.after(ultimoFilho(regs, i), ...novos);
            // os totais do C100 passam a bater com o C190 gerado (base, ICMS, base ST, ST e IPI)
            const soma = (k) => novos.reduce((t, l) => t + c2(l.split('|')[k]), 0);
            for (const [campo, k] of [[21, 6], [22, 7], [23, 8], [24, 9], [25, 11]]) if (c2(regs[i][campo]) !== soma(k)) op.set(i, campo, v2(soma(k)));
          }
        } });
    }
  }
  // 4) contadores (x990, 9900, 9999) diferentes do arquivo
  {
    const rc = recontar(linhas); const dif = [];
    const mapa = (ls) => { const m = new Map(); for (const l of ls) { const r = l.split('|'); if (/^[0-9A-Z]990$/.test(r[1]) || r[1] === '9999') m.set(r[1], r[2]); else if (r[1] === '9900') m.set('9900:' + r[2], r[3]); } return m; };
    const a = mapa(linhas), b = mapa(rc);
    for (const [k, x] of b) if (a.get(k) !== x) dif.push({ idx: -1, texto: `${k.replace('9900:', '9900 do registro ')}: está ${a.get(k) ?? '(falta)'}, o certo é ${x}` });
    for (const [k] of a) if (!b.has(k)) dif.push({ idx: -1, texto: `${k.replace('9900:', '9900 do registro ')}: sobra (registro que não existe no arquivo)` });
    const p = doPva((e) => /quantidade de (linhas|registros)|totaliza|9900|9999|990/i.test(e.msg) && /^(9900|9990|9999|[0-9A-Z]990)$/.test(e.reg || 'x'));
    add({ id: 'contadores', faixa: 'auto', titulo: 'Totalizadores de linhas e registros (x990, 9900, 9999)', itens: dif, pva: p.length,
      oque: dif.length ? `${dif.length} totalizador${dif.length === 1 ? '' : 'es'} diferente${dif.length === 1 ? '' : 's'} do conteúdo do arquivo.` : '',
      como: 'Todos os blocos são recontados ao final, após as demais correções.', porque: 'Cada bloco fecha com a quantidade de linhas, e o 9900 informa quantas vezes cada registro aparece.',
      base: 'Guia Prático, registros x990, 9900, 9990 e 9999', fix: () => {} });
  }
  // 5) unidade usada e não cadastrada no 0190
  {
    const cad = new Set(regs.filter((r) => r[1] === '0190').map((r) => r[2]));
    const usadas = new Map(); regs.forEach((r, i) => { const u = r[1] === '0200' ? r[6] : r[1] === 'C170' ? r[6] : r[1] === '0220' ? r[2] : null; if (u && !cad.has(u) && !usadas.has(u)) usadas.set(u, i); });
    const p = doPva((e) => e.reg === '0190' || /0190/.test(e.msg));
    if (usadas.size || p.length) {
      const pos = Math.max(...regs.map((r, i) => (r[1] === '0190' || r[1] === '0175' || r[1] === '0150' || r[1] === '0100' || r[1] === '0005' ? i : -1)));
      add({ id: 'unid', faixa: 'auto', titulo: 'Unidade de medida usada e não cadastrada (0190)', pva: p.length, itens: [...usadas].map(([u, i]) => ({ idx: i, texto: `unidade "${u}" (linha ${i + 1})` })),
        oque: `${usadas.size} unidade${usadas.size === 1 ? '' : 's'} usada${usadas.size === 1 ? '' : 's'} nos produtos ou itens sem cadastro no 0190.`,
        como: 'É criado o registro 0190 de cada unidade, com a própria sigla como descrição.', porque: 'Toda unidade citada no 0200, 0220 ou C170 precisa estar no 0190.',
        base: 'Guia Prático, registro 0190', fix: (op) => { op.after(pos, ...[...usadas.keys()].map((u) => L('0190', u, u))); } });
    }
  }
  // 6) participante citado e não cadastrado (0150): não dá para inventar
  {
    const cad = new Set(regs.filter((r) => r[1] === '0150').map((r) => r[2]));
    const falt = []; regs.forEach((r, i) => { const cp = (r[1] === 'C100' || r[1] === 'C500' || r[1] === 'D100' || r[1] === 'A100') ? r[4] : null; if (cp && !cad.has(cp)) falt.push({ idx: i, texto: `${r[1]} linha ${i + 1} · participante "${cp}"` }); });
    const p = doPva((e) => e.reg === '0150' || (e.campo === 'COD_PART'));
    if (falt.length || p.length) add({ id: 'part', faixa: 'manual', titulo: 'Participante citado e não cadastrado (0150)', pva: p.length, itens: falt,
      oque: `${falt.length} documento${falt.length === 1 ? '' : 's'} com código de participante sem cadastro no 0150.`, como: 'Correção manual necessária.',
      porque: 'O 0150 exige nome, CNPJ/CPF, município e endereço do participante, dados que não constam no TXT. Corrija o cadastro no sistema de origem (Domínio) e gere o arquivo novamente.',
      base: 'Guia Prático, registro 0150' });
  }
  // 6b) catálogo de erros (EFD ICMS/IPI e EFD-Contribuições)
  catalogo({ regs, tipo, emp, lembrar, doPva, add });

  // 7) erros do PVA com o valor esperado informado: troco pelo valor que o PVA espera
  if (pva) {
    const porMsg = new Map();
    (pva.erros || []).forEach((e, k) => {
      if (usados.has(k)) return;
      const esp = (e.esperado || '').trim();
      if (!e.linha || !e.pos || !esp || /informado|inv[áa]lido|N\/A/i.test(esp) || esp.length > 60) return;
      usados.add(k); const key = e.msg; if (!porMsg.has(key)) porMsg.set(key, []); porMsg.get(key).push(e);
    });
    let n = 0;
    for (const [msg, es] of porMsg) {
      n++;
      add({ id: 'esperado' + n, faixa: 'auto', titulo: msg.replace(/\.$/, ''), pva: es.length, itens: es.map((e) => ({ idx: e.linha - 1, texto: `linha ${e.linha} · ${e.reg} · ${e.campo}: "${e.conteudoCampo}" → "${e.esperado}"` })),
        oque: `O PVA informou o valor correto de ${es.length} campo${es.length === 1 ? '' : 's'}.`, como: 'Cada campo recebe o valor indicado pelo PVA.',
        porque: 'Quando o PVA informa o valor correto (um total ou uma soma), esse valor é aplicado diretamente.', base: 'Relatório de pendências do PVA',
        fix: (op) => { for (const e of es) if (linhas[e.linha - 1]?.split('|')[1] === e.reg) op.set(e.linha - 1, e.pos, e.esperado); } });
    }
    // 8) o resto: o apura. ainda não sabe consertar sozinho
    const resto = (pva.erros || []).filter((e, k) => !usados.has(k));
    const porM = new Map(); for (const e of resto) { if (!porM.has(e.msg)) porM.set(e.msg, []); porM.get(e.msg).push(e); }
    let m = 0;
    for (const [msg, es] of porM) {
      m++;
      add({ id: 'pva' + m, faixa: 'manual', adv: es.every((e) => e.adv), titulo: (msg || 'Erro do PVA').replace(/\.$/, ''), pva: es.length,
        itens: es.map((e) => ({ idx: e.linha ? e.linha - 1 : -1, texto: [e.linha ? `linha ${e.linha}` : '', e.reg, e.campo ? `${e.campo} "${e.conteudoCampo}"` : '', e.conteudo ? e.conteudo.slice(0, 90) : ''].filter(Boolean).join(' · ') })),
        oque: `${es.length} ocorrência${es.length === 1 ? '' : 's'} apontada${es.length === 1 ? '' : 's'} pelo PVA.`, como: 'Correção manual necessária.',
        porque: 'Este tipo de erro depende de informações que não constam no TXT ou ainda não possui correção automática no apura. Corrija na origem ou ajuste diretamente no PVA.', base: 'Relatório de pendências do PVA' });
    }
  }
  const ordem = { escolha: 0, auto: 1, manual: 2 };
  grupos.sort((a, b) => ordem[a.faixa] - ordem[b.faixa]);
  const totalPva = pva ? (pva.erros || []).length : 0;
  const reconhecidos = pva ? (pva.erros || []).filter((e, k) => usados.has(k)).length : 0;
  return { tipo, linhas, grupos, totalPva, reconhecidos, nl: (texto.includes('\r\n') ? '\r\n' : '\n') };
}

function ultimoFilho(regs, i) { let j = i; while (j + 1 < regs.length && /^C1\d\d$/.test(regs[j + 1][1]) && regs[j + 1][1] !== 'C100' && !/^C19[5-9]$/.test(regs[j + 1][1])) j++; return j; }
// C190 a partir do XML: agrupa os itens por CST (origem + CST), CFOP e alíquota
export function c190DoXml(n) {
  const g = new Map();
  for (const it of n.itens) {
    const cs = String(it.cst || '00'); const cstF = cs.length >= 3 ? cs : (it.orig || '0') + cs.padStart(2, '0');
    const k = `${cstF}|${it.cfop}|${it.pICMS || 0}`;
    const a = g.get(k) || { cst: cstF, cfop: it.cfop, aliq: it.pICMS || 0, opr: 0, bc: 0, icms: 0, bcst: 0, st: 0, ipi: 0 };
    a.opr += Math.round(((it.vProd || 0) - (it.vDesc || 0) + (it.vFrete || 0) + (it.vSeg || 0) + (it.vOutro || 0) + (it.vICMSST || 0) + (it.vIPI || 0)) * 100);
    a.bc += Math.round((it.vBC || 0) * 100); a.icms += Math.round((it.vICMS || 0) * 100); a.bcst += Math.round((it.vBCST || 0) * 100); a.st += Math.round((it.vICMSST || 0) * 100); a.ipi += Math.round((it.vIPI || 0) * 100);
    g.set(k, a);
  }
  return [...g.values()].map((a) => L('C190', a.cst, a.cfop, a.aliq ? pctTxt(a.aliq) : '0,00', v2(a.opr), v2(a.bc), v2(a.icms), v2(a.bcst), v2(a.st), '0,00', v2(a.ipi), ''));
}

// ------------------------------------------------------------------ aplicar
// escolhas: { [grupoId]: true | false | 'opcao' }   ctx: { xmls }
export function aplicar(conf, escolhas, ctx = {}) {
  const sets = new Map(), dels = new Set(), afters = new Map(); const feitos = [];
  const op = {
    set: (i, pos, val) => { if (!sets.has(i)) sets.set(i, []); sets.get(i).push([pos, val]); },
    del: (i) => dels.add(i),
    after: (i, ...ls) => { if (!afters.has(i)) afters.set(i, []); afters.get(i).push(...ls); },
  };
  for (const g of conf.grupos) {
    const e = escolhas[g.id]; if (!e || !g.fix) continue;
    const esc = typeof e === 'string' ? e : g.padrao;
    const antes = sets.size + dels.size + afters.size;
    g.fix(op, esc, ctx);
    feitos.push({ id: g.id, titulo: g.titulo, opcao: esc, rotulo: g.opcoes?.find((o) => o.id === esc)?.rotulo || '', n: g.itens.length, mudou: sets.size + dels.size + afters.size > antes || g.id === 'contadores' });
  }
  const out = [];
  conf.linhas.forEach((l, i) => {
    if (!dels.has(i)) {
      let r = l;
      if (sets.has(i)) { const f = l.split('|'); for (const [pos, val] of sets.get(i)) { while (f.length <= pos + 1) f.push(''); f[pos] = val; } r = f.join('|'); }
      out.push(r);
    }
    if (afters.has(i)) out.push(...afters.get(i));
  });
  const final = recontar(out);
  return { linhas: final, texto: final.join(conf.nl) + conf.nl, feitos };
}
