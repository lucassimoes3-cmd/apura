// Faturas de energia: só para conferir com a planilha e com o SPED Contribuições (nada é preenchido a partir delas).
// O PDF não fica guardado; só os números lidos de cada fatura.
const DIN = /(?<![\d,.])\d{1,3}(?:\.\d{3})*,\d{2}(?![\d%])(?!\s*%)/g;
const num = (s) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const c2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const sem = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

// junta os pedaços de texto de cada página em linhas (mesma altura)
export function linhasDasPaginas(paginas, tol = 2) {
  const out = [];
  for (const itens of paginas) {
    const rows = [];
    for (const it of [...itens].sort((a, b) => b.y - a.y)) {
      const r = rows.find((q) => Math.abs(q.y - it.y) <= tol);
      if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] });
    }
    for (const r of rows) out.push(r.its.sort((a, b) => a.x - b.x).map((i) => i.s).join(' '));
  }
  return out;
}

const valoresDepois = (linha, idx) => [...linha.slice(idx).matchAll(DIN)].map((m) => num(m[0]));

// lê uma fatura (texto em linhas). Devolve null quando não há texto (fatura escaneada ou foto).
export function lerFatura(linhas, arquivo = '', raiz = '') {
  const txt = linhas.join('\n');
  if (txt.replace(/\s/g, '').length < 40) return { arquivo, legivel: false, motivo: 'não deu para ler (PDF sem texto, talvez escaneado ou foto)' };
  const cnpjs = [...new Set([...txt.matchAll(/\d{2}\.?\d{3}\.?\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}/g)].map((m) => m[0].replace(/\D/g, '')).filter((d) => d.length === 14))];
  const daEmpresa = raiz ? cnpjs.filter((c) => c.startsWith(raiz)) : [];
  // total a pagar: o primeiro rótulo que tiver valor na mesma linha ou na linha de baixo
  const ROT_TOTAL = [/TOTAL\s*A\s*PAGAR/, /VALOR\s*A\s*PAGAR/, /TOTAL\s*DA\s*FATURA/, /VALOR\s*TOTAL\s*(DA\s*(FATURA|NOTA|CONTA))?/, /VALOR\s*DO\s*DOCUMENTO/];
  let total = null;
  const L = linhas.map(sem);
  for (const re of ROT_TOTAL) {
    for (let i = 0; i < L.length && total == null; i++) {
      const m = L[i].match(re); if (!m) continue;
      const v = valoresDepois(linhas[i], m.index + m[0].length).filter((x) => x > 0);
      if (v.length) total = v[0]; else { const v2 = (linhas[i + 1] || '').match(DIN); if (v2) total = num(v2[0]); }
    }
    if (total != null) break;
  }
  // itens que saem da conta de energia: iluminação pública, multa e juros (sem repetir a mesma linha)
  const soma = (re, nao = null) => {
    const vistos = new Set(); let t = 0;
    L.forEach((l, i) => {
      const m = l.match(re); if (!m || (nao && nao.test(l)) || vistos.has(l)) return;
      const v = valoresDepois(linhas[i], m.index + m[0].length).filter((x) => x > 0);
      if (v.length) { vistos.add(l); t += v[0]; }
    });
    return c2(t);
  };
  const cip = soma(/ILUM(INACAO|\.)?\s*PUB|\bCIP\b|\bCOSIP\b|CONTRIB(UICAO|\.)?\s*(DE\s*)?ILUM/);
  const multa = soma(/\bMULTA\b/, /MULTA\s*DE\s*\d|SUJEIT|COBRAD[AO]\s*NA\s*PROXIMA|APOS\s*O\s*VENCIMENTO/);
  const juros = soma(/\bJUROS\b|ATUALIZA(CAO|\.)\s*MONET/, /JUROS\s*DE\s*\d|SUJEIT|COBRAD[OA]S?\s*NA\s*PROXIMA|APOS\s*O\s*VENCIMENTO/);
  const ref = (txt.match(/\b(0[1-9]|1[0-2])\s*\/\s*(20\d{2})\b/) || [])[0]?.replace(/\s/g, '') || '';
  // mês de referência só quando vem junto do rótulo (REF, REFERÊNCIA, MÊS/ANO, COMPETÊNCIA): serve para avisar fatura de outro mês
  const MESES = { JAN: '01', FEV: '02', MAR: '03', ABR: '04', MAI: '05', JUN: '06', JUL: '07', AGO: '08', SET: '09', OUT: '10', NOV: '11', DEZ: '12' };
  const mr = sem(txt).match(/(?:\bREF(?:ERENCIA)?|MES\s*\/?\s*ANO|COMPETENCIA)\s*[:.\-]?\s*(0[1-9]|1[0-2]|JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s*\/\s*(20\d{2})\b/);
  const refRot = mr ? `${MESES[mr[1]] || mr[1]}/${mr[2]}` : '';
  if (total == null) return { arquivo, legivel: false, motivo: 'não achei o total a pagar', cnpj: daEmpresa[0] || '' };
  const base = { arquivo, legivel: true, total: c2(total), cip, multa, juros, liquido: c2(total - cip - multa - juros), ref, refRot };
  if (!daEmpresa.length) return { ...base, cnpj: '', semCnpj: true };
  return { ...base, cnpj: daEmpresa[0] };
}

// conferência por filial: Filial | Fatura | Planilha | SPED Contribuições | Situação
// filiais: [{ suf, rot, energia }] (matriz incluída); sped: { cnpj: base } ou null
export function conferirEnergia({ raiz, filiais, faturas, sped = null }) {
  const lidas = faturas.filter((f) => f.legivel);
  const ilegiveis = faturas.filter((f) => !f.legivel).map((f) => ({ arquivo: f.arquivo, motivo: f.motivo }));
  const porSuf = new Map();
  const soltas = [];
  for (const f of lidas) {
    const suf = f.cnpj ? f.cnpj.slice(8) : '';
    if (!suf || !filiais.some((x) => x.suf === suf)) { soltas.push(f); continue; }
    const a = porSuf.get(suf) || { total: 0, liquido: 0, n: 0, arquivos: [] };
    a.total = c2(a.total + f.total); a.liquido = c2(a.liquido + f.liquido); a.n++; a.arquivos.push(f.arquivo);
    porSuf.set(suf, a);
  }
  const igual = (a, b) => Math.abs(c2(a) - c2(b)) < 0.015;
  const linhas = [];
  for (const fil of filiais) {
    const fat = porSuf.get(fil.suf) || null; const plan = c2(fil.energia || 0);
    const sp = sped ? c2(sped[raiz + fil.suf] || 0) : null;
    if (!fat && !plan && !sp) continue;
    let sit, cor, qual = '';
    if (!fat) { sit = 'Sem fatura'; cor = 'gray'; }
    else {
      const casa = (v) => (igual(v, fat.liquido) ? 'liquido' : igual(v, fat.total) ? 'total' : '');
      qual = casa(plan);
      const ref = qual === 'total' ? fat.total : qual === 'liquido' ? fat.liquido : (Math.abs(plan - fat.liquido) <= Math.abs(plan - fat.total) ? fat.liquido : fat.total);
      const difPlan = c2(plan - ref); const difSped = sp == null ? 0 : c2(sp - ref);
      if (!difPlan && !difSped) { sit = 'Bate'; cor = 'green'; }
      else if (difPlan) { sit = `Diferença de ${brl(Math.abs(difPlan))}${difSped && !igual(difSped, difPlan) ? ` (SPED: ${brl(Math.abs(difSped))})` : ''}`; cor = 'amber'; }
      else { sit = `Diferença de ${brl(Math.abs(difSped))} no SPED`; cor = 'amber'; }
      if (!qual && sp != null) qual = casa(sp);
    }
    linhas.push({ suf: fil.suf, rot: fil.rot, fatura: fat, planilha: plan, sped: sp, situacao: sit, cor, bateCom: qual === 'liquido' ? 'sem iluminação pública, multa e juros' : qual === 'total' ? 'total a pagar' : '' });
  }
  for (const f of soltas) linhas.push({ suf: f.cnpj ? f.cnpj.slice(8) : '', rot: f.cnpj ? fmtC(f.cnpj) : f.arquivo, fatura: { total: f.total, liquido: f.liquido, n: 1, arquivos: [f.arquivo] }, planilha: null, sped: null, situacao: 'Fatura sem filial', cor: 'gray', bateCom: '', semCnpj: !!f.semCnpj });
  const n = { bate: linhas.filter((l) => l.situacao === 'Bate').length, dif: linhas.filter((l) => l.cor === 'amber').length, semFatura: linhas.filter((l) => l.situacao === 'Sem fatura').length, soltas: soltas.length, ilegiveis: ilegiveis.length };
  return { linhas, ilegiveis, n, faturas: lidas.length };
}

const fmtC = (c) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const brl = (v) => 'R$ ' + c2(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// planilha do mês: soma as faturas por estabelecimento (pelo CNPJ impresso na fatura) para preencher a energia.
// Valor usado: total da fatura sem iluminação pública, multa e juros. comp = 'AAAA-MM' (para avisar fatura de outro mês).
export function energiaParaPlanilha({ raiz, faturas, comp = '' }) {
  const [a, m] = String(comp).split('-'); const mesComp = a && m ? `${m}/${a}` : '';
  const porSuf = {}; const soltas = []; const ilegiveis = [];
  for (const f of faturas || []) {
    if (!f.legivel) { ilegiveis.push({ arquivo: f.arquivo, motivo: f.motivo }); continue; }
    if (!f.cnpj || (raiz && f.cnpj.slice(0, 8) !== raiz)) { soltas.push({ arquivo: f.arquivo, valor: f.liquido }); continue; }
    const suf = f.cnpj.slice(8);
    const x = porSuf[suf] || (porSuf[suf] = { valor: 0, n: 0, arquivos: [], outroMes: [] });
    x.valor = c2(x.valor + f.liquido); x.n++; x.arquivos.push(f.arquivo);
    if (mesComp && f.refRot && f.refRot !== mesComp && !x.outroMes.includes(f.refRot)) x.outroMes.push(f.refRot);
  }
  return { porSuf, soltas, ilegiveis, lidas: (faturas || []).filter((f) => f.legivel).length };
}
