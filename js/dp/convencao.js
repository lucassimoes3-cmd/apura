// apura. — DP · leitura do PDF de convenção coletiva (o "extrato" do Mediador) e comparação entre duas convenções
// Não interpreta o direito: separa as cláusulas, acha números (pisos, percentuais, valores) e mostra o que mudou.
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const chave = (t) => semAcento(t).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const iso = (d) => { const m = String(d || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const num = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));

// páginas do textoDoPdf ({s,x,y,w}) → linhas de texto em ordem de leitura
export function linhasDoPdf(paginas) {
  const out = [];
  for (const itens of paginas) {
    const rows = [];
    for (const it of [...itens].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const r = rows.find((q) => Math.abs(q.y - it.y) <= 2.5);
      if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] });
    }
    for (const r of rows) out.push(r.its.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim());
  }
  return out.filter(Boolean);
}

const ORD = ['PRIMEIRA', 'SEGUNDA', 'TERCEIRA', 'QUARTA', 'QUINTA', 'SEXTA', 'SETIMA', 'OITAVA', 'NONA', 'DECIMA'];
const RE_CLAUSULA = /^CL[AÁ]USULA\s+([A-ZÀ-Ú0-9ºª°\s.-]+?)\s*[-–—:]\s*(.+)$/i;

// valores que importam numa cláusula: dinheiro, percentuais e quantidade de dias/horas
export function valoresDe(texto) {
  const t = String(texto || '');
  const v = [];
  for (const m of t.matchAll(/R\$\s*([\d.]+,\d{2})/g)) v.push({ tipo: 'R$', valor: num(m[1]), txt: 'R$ ' + m[1] });
  for (const m of t.matchAll(/(\d{1,3}(?:,\d{1,4})?)\s*%/g)) v.push({ tipo: '%', valor: num(m[1]), txt: m[1] + '%' });
  for (const m of t.matchAll(/\b(\d{1,3})\s*\(?[a-z\s]*\)?\s*(dias|horas)\b/gi)) v.push({ tipo: m[2].toLowerCase(), valor: Number(m[1]), txt: `${m[1]} ${m[2].toLowerCase()}` });
  return v;
}

export function lerConvencao(paginas) {
  const linhas = linhasDoPdf(paginas);
  const tudo = linhas.join('\n');
  const T = semAcento(tudo);
  const out = { registro: '', solicitacao: '', tipo: '', vigencia_ini: null, vigencia_fim: null, data_registro: null, data_base: '', sindicatos: [], clausulas: [] };
  out.registro = (tudo.match(/N[ºo°]?\s*(?:DE\s+)?REGISTRO\s*(?:NO\s+MTE|NO\s+MTPS|NO\s+MTB)?\s*:?\s*([A-Z]{2}\d{6}\/\d{4})/i) || tudo.match(/\b([A-Z]{2}\d{6}\/\d{4})\b/) || [])[1] || '';
  if (/^MR/.test(out.registro)) out.registro = '';
  out.solicitacao = (tudo.match(/\b(MR\d{6}\/\d{4})\b/) || [])[1] || '';
  const dr = T.match(/DATA\s+DE\s+REGISTRO\s*(?:NO\s+MTE)?\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i); if (dr) out.data_registro = iso(dr[1]);
  const vg = T.match(/vigencia[^0-9]{0,160}?(\d{2}\/\d{2}\/\d{4})\s*(?:a|ate|e)\s*(\d{2}\/\d{2}\/\d{4})/i);
  if (vg) { out.vigencia_ini = iso(vg[1]); out.vigencia_fim = iso(vg[2]); }
  const db = T.match(/data[- ]base[^.\n]{0,80}?\b(?:em\s+)?(\d{1,2}[º°]?\s*de\s+[a-z]+|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/i);
  if (db) out.data_base = db[1];
  out.tipo = /TERMO ADITIVO/i.test(T.slice(0, 3000)) ? 'Termo aditivo' : /ACORDO COLETIVO/i.test(T.slice(0, 3000)) ? 'Acordo coletivo' : 'Convenção coletiva';
  for (const m of tudo.matchAll(/(SIND[A-ZÀ-Ú .,&-]{8,140}?)\s*,?\s*CNPJ\s*(?:n\.?\s*[ºo°]?)?\s*:?\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/gi)) {
    const cnpj = m[2].replace(/\D/g, ''); if (!out.sindicatos.some((s) => s.cnpj === cnpj)) out.sindicatos.push({ nome: m[1].replace(/\s+/g, ' ').trim(), cnpj });
  }
  // cláusulas
  let atual = null;
  for (const l of linhas) {
    const m = l.match(RE_CLAUSULA);
    if (m && m[2].length >= 3 && m[2] === m[2].toUpperCase()) {
      atual = { numero: m[1].trim(), titulo: m[2].trim().replace(/\s+/g, ' '), texto: '' };
      out.clausulas.push(atual); continue;
    }
    if (atual) {
      // títulos de grupo ("SALÁRIOS, REAJUSTES E PAGAMENTO") e rodapés do Mediador não entram na cláusula
      if (/^(Piso Salarial|Reajustes\/Corre|Pagamento de Sal|Outras normas|Disposi[cç][oõ]es Gerais)$/i.test(l)) continue;
      if (/^p[aá]gina\s+\d+|mediador\.trabalho|^\d+\s*\/\s*\d+$/i.test(l)) continue;
      atual.texto += (atual.texto ? ' ' : '') + l;
    }
  }
  for (const c of out.clausulas) { c.texto = c.texto.slice(0, 4000); c.valores = valoresDe(c.texto); }
  return out;
}

// número da cláusula por extenso → número (para ordenar)
export function ordemClausula(n) {
  const s = chave(n);
  const d = s.match(/^(\d+)/); if (d) return Number(d[1]);
  const p = s.split(' ');
  let v = 0;
  for (const w of p) {
    const i = ORD.indexOf(w); if (i >= 0) { v += i === 9 ? 10 : i + 1; continue; }
    if (w.startsWith('VIGESIM')) v += 20; else if (w.startsWith('TRIGESIM')) v += 30; else if (w.startsWith('QUADRAGESIM')) v += 40; else if (w.startsWith('QUINQUAGESIM')) v += 50; else if (w.startsWith('SEXAGESIM')) v += 60; else if (w.startsWith('SEPTUAGESIM')) v += 70; else if (w.startsWith('OCTOGESIM')) v += 80; else if (w.startsWith('NONAGESIM')) v += 90;
  }
  return v || 999;
}

// compara a convenção nova (b) com a anterior (a): cláusula por título
export function compararConvencoes(a, b) {
  const A = new Map((a?.clausulas || []).map((c) => [chave(c.titulo), c]));
  const B = new Map((b?.clausulas || []).map((c) => [chave(c.titulo), c]));
  const out = [];
  for (const [k, cb] of B) {
    const ca = A.get(k);
    if (!ca) { out.push({ situacao: 'nova', titulo: cb.titulo, numero: cb.numero, depois: cb.valores || [], texto: cb.texto }); continue; }
    const va = (ca.valores || []).map((x) => x.txt); const vb = (cb.valores || []).map((x) => x.txt);
    const mudouValor = va.join('|') !== vb.join('|');
    const mudouTexto = chave(ca.texto) !== chave(cb.texto);
    out.push({ situacao: mudouValor ? 'valores' : mudouTexto ? 'texto' : 'igual', titulo: cb.titulo, numero: cb.numero, antes: ca.valores || [], depois: cb.valores || [], texto: cb.texto, textoAntes: ca.texto });
  }
  for (const [k, ca] of A) if (!B.has(k)) out.push({ situacao: 'removida', titulo: ca.titulo, numero: ca.numero, antes: ca.valores || [], texto: ca.texto });
  const peso = { valores: 0, nova: 1, removida: 2, texto: 3, igual: 4 };
  return out.sort((x, y) => peso[x.situacao] - peso[y.situacao] || ordemClausula(x.numero) - ordemClausula(y.numero));
}

// prazo para o alerta de vigência
export function situacaoVigencia(c, hoje = new Date().toISOString().slice(0, 10)) {
  if (!c?.vigencia_fim) return { status: 'sem', texto: 'Vigência não informada' };
  const dias = Math.round((new Date(c.vigencia_fim) - new Date(hoje)) / 864e5);
  if (dias < 0) return { status: 'vencida', dias, texto: `Vencida há ${-dias} dia(s)` };
  // avisos em três faixas: 90, 60 e 30 dias antes do fim da vigência
  if (dias <= 90) { const faixa = dias <= 30 ? 30 : dias <= 60 ? 60 : 90; return { status: 'vence', dias, faixa, texto: `Vence em ${dias} dia(s)${faixa === 30 ? ' · prepare o reajuste: a nova pode sair a qualquer momento' : faixa === 60 ? ' · acompanhe a negociação do sindicato' : ''}` }; }
  return { status: 'ok', dias, texto: 'Vigente' };
}

// ------------------------------------------------------------ 1.28.2 — pisos salariais
const semAc = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Procura as cláusulas de piso (piso salarial, salário normativo, salário de ingresso) e devolve [{ cargo, valor }] para conferir. */
export function pisosDaConvencao(clausulas = []) {
  const out = [];
  for (const c of clausulas) {
    if (!/piso|salario normativo|salario profissional|salario de ingresso|salario minimo profissional/.test(semAc(c.titulo + ' ' + String(c.texto || '').slice(0, 200)))) continue;
    const t = String(c.texto || '').replace(/\s+/g, ' ');
    for (const m of t.matchAll(/R\$\s*([\d.]+,\d{2})/g)) {
      const seg = t.slice(Math.max(0, m.index - 90), m.index).replace(/[\s:–—=-]+$/, '');
      let cargo = seg.split(/;|\.\s|\b[a-z]\)\s|\b\d+\)\s|\bserão\b|\bseguintes\b/i).pop().trim();
      cargo = cargo.replace(/^(e|para|aos?|às?|as|os|o|de|dos|das)\s+/i, '').replace(/\s*(fica|ficam|sera|serão|será|é de|de)$/i, '').trim().slice(0, 60);
      if (/^(o piso|piso|a partir|salario|salário)/i.test(cargo)) cargo = '';
      const valor = Number(m[1].replace(/\./g, '').replace(',', '.'));
      if (valor >= 500 && valor <= 30000) out.push({ cargo, valor, clausula: c.numero || '' });
    }
  }
  const vistos = new Set(); return out.filter((p) => { const k = semAc(p.cargo) + '|' + p.valor; if (vistos.has(k)) return false; vistos.add(k); return true; });
}
/** Piso que vale para o cargo: o de cargo parecido; senão, o geral (sem cargo, "demais", "geral"); senão, o menor. */
export function pisoParaCargo(pisos = [], cargo = '') {
  const v = pisos.filter((p) => Number(p.valor) > 0); if (!v.length) return null;
  const c = semAc(cargo).replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
  const casa = v.find((p) => { const pc = semAc(p.cargo); return pc && c.length && c.some((w) => pc.includes(w)); });
  if (casa) return casa;
  const geral = v.find((p) => !String(p.cargo || '').trim() || /geral|demais|todos|empregados|comerciarios/.test(semAc(p.cargo)));
  return geral || [...v].sort((a, b) => a.valor - b.valor)[0];
}
