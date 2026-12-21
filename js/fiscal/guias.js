// apura. — leitura de guias em PDF (DAS, DARF, DCTFWeb, parcelamentos, DAR-PB, DAM/ISS de prefeituras, FGTS Digital)
// A empresa sai do CNPJ (ou da Inscrição Estadual) escrito DENTRO do PDF, nunca do nome do arquivo.
// O valor é conferido com o valor que vem embutido no código de barras (e os dígitos verificadores).

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const sem = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const num = (t) => Number(String(t).replace(/[^\d,]/g, '').replace(',', '.'));
const r2 = (v) => Math.round(v * 100) / 100;
const dataISO = (t) => { const m = String(t).match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const RX_DATA = /^\d{2}\/\d{2}\/\d{4}$/;
const RX_MOEDA = /^(R\$\s?)?\d{1,3}(\.\d{3})*,\d{2}$/;
const RX_CNPJ = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;

// ------------------------------------------------------------------ código de barras
const mod10 = (s) => { let soma = 0; let p = 2; for (let i = s.length - 1; i >= 0; i--) { let x = Number(s[i]) * p; if (x > 9) x = Math.floor(x / 10) + (x % 10); soma += x; p = p === 2 ? 1 : 2; } return (10 - (soma % 10)) % 10; };
const mod11arr = (s) => { let soma = 0; let p = 2; for (let i = s.length - 1; i >= 0; i--) { soma += Number(s[i]) * p; p = p === 9 ? 2 : p + 1; } const r = soma % 11; return r === 0 || r === 1 ? 0 : 11 - r; };
const mod11bol = (s) => { let soma = 0; let p = 2; for (let i = s.length - 1; i >= 0; i--) { soma += Number(s[i]) * p; p = p === 9 ? 2 : p + 1; } const d = 11 - (soma % 11); return d === 0 || d > 9 ? 1 : d; };

/** confere uma linha digitável (48 dígitos de arrecadação ou 47 de boleto). Devolve { tipo, ok, valor, linha } */
export function conferirLinha(digitos) {
  const d = String(digitos || '').replace(/\D/g, '');
  if (d.length === 48 && d[0] === '8') {
    const blocos = [0, 1, 2, 3].map((i) => d.slice(i * 12, i * 12 + 12));
    const ref = d[2];
    const f = ref === '6' || ref === '7' ? mod10 : ref === '8' || ref === '9' ? mod11arr : null;
    if (!f) return { tipo: 'arrecadacao', ok: false, valor: null, linha: d };
    const okBlocos = blocos.every((b) => f(b.slice(0, 11)) === Number(b[11]));
    const barras = blocos.map((b) => b.slice(0, 11)).join('');
    const okGeral = f(barras.slice(0, 3) + barras.slice(4)) === Number(barras[3]);
    const valor = ref === '6' || ref === '8' ? Number(barras.slice(4, 15)) / 100 : null; // 7 e 9: valor de referência, não em reais
    return { tipo: 'arrecadacao', ok: okBlocos && okGeral, valor, linha: blocos.map((b) => `${b.slice(0, 11)}-${b[11]}`).join(' ') };
  }
  if (d.length === 47) {
    const c1 = d.slice(0, 10); const c2 = d.slice(10, 21); const c3 = d.slice(21, 32);
    const okCampos = mod10(c1.slice(0, 9)) === Number(c1[9]) && mod10(c2.slice(0, 10)) === Number(c2[10]) && mod10(c3.slice(0, 10)) === Number(c3[10]);
    const barras = d.slice(0, 4) + d[32] + d.slice(33, 47) + c1.slice(4, 9) + c2.slice(0, 10) + c3.slice(0, 10);
    const okGeral = mod11bol(barras.slice(0, 4) + barras.slice(5)) === Number(barras[4]);
    const valor = Number(d.slice(37, 47)) / 100;
    return { tipo: 'boleto', ok: okCampos && okGeral, valor: valor || null, linha: `${c1.slice(0, 5)}.${c1.slice(5)} ${c2.slice(0, 5)}.${c2.slice(5)} ${c3.slice(0, 5)}.${c3.slice(5)} ${d[32]} ${d.slice(33)}` };
  }
  return null;
}
// procura a linha digitável no texto (com ou sem pontos, traços e espaços)
function acharLinha(texto) {
  const cands = [];
  const rxArr = /8\d{10}[\s.-]*\d[\s.-]+\d{11}[\s.-]*\d[\s.-]+\d{11}[\s.-]*\d[\s.-]+\d{11}[\s.-]*\d/g;
  const rxBol = /\d{5}[.\s]?\d{5}\s+\d{5}[.\s]?\d{6}\s+\d{5}[.\s]?\d{6}\s+\d\s+\d{14}/g;
  for (const rx of [rxArr, rxBol]) for (const m of texto.matchAll(rx)) { const c = conferirLinha(m[0]); if (c) cands.push(c); }
  return cands.find((c) => c.ok) || cands[0] || null;
}

// ------------------------------------------------------------------ ajudas de leitura
// primeira data depois de um rótulo (até n pedaços à frente)
function depoisDe(tk, rx, teste, n = 8) {
  const achados = [];
  tk.forEach((t, i) => { if (rx.test(t)) { for (let j = i + 1; j <= Math.min(tk.length - 1, i + n); j++) { const v = teste(tk[j]); if (v != null) { achados.push(v); break; } } } });
  if (!achados.length) return null;
  // o mais repetido (as guias repetem os campos nas vias)
  const cont = new Map(); for (const a of achados) cont.set(a, (cont.get(a) || 0) + 1);
  return [...cont.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
const comoData = (t) => (RX_DATA.test(t) ? dataISO(t) : null);
const comoMoeda = (t) => (RX_MOEDA.test(t.replace(/\s/g, '')) ? r2(num(t)) : null);
const mesAno = (t) => { const m = sem(t).toLowerCase().match(/^(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\/(\d{4})$/); return m ? `${m[2]}-${String(MESES.map(sem).indexOf(m[1]) + 1).padStart(2, '0')}` : null; };
const compMM = (t) => { const m = String(t).match(/^(0[1-9]|1[0-2])\/(\d{4})$/); return m ? `${m[2]}-${m[1]}` : null; };
const mesAnterior = (iso) => { if (!iso) return ''; const [a, m] = iso.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };

// nomes curtos dos códigos de receita mais comuns
const RECEITAS = {
  6912: 'PIS não cumulativo', 5856: 'COFINS não cumulativa', 8109: 'PIS cumulativo', 2172: 'COFINS cumulativa', 2089: 'IRPJ Lucro Presumido', 2372: 'CSLL Lucro Presumido',
  5993: 'IRPJ Lucro Real', 2362: 'IRPJ estimativa', 2484: 'CSLL Lucro Real', 6012: 'CSLL estimativa', 1708: 'IRRF serviços', 5952: 'PIS/COFINS/CSLL retidos', '0561': 'IRRF salários',
  1162: 'INSS retido', 3208: 'IRRF aluguéis', 1082: 'Contribuição previdenciária', 1099: 'Contribuição previdenciária', 1138: 'Contribuição previdenciária', 1646: 'Contribuição previdenciária',
};
const PREVID = /^(1082|1099|1138|1141|1646|1170|1176|1181|1191|1196|1200|1213|1221|1260|1270|1279|1280|1307)$/;

/**
 * Lê uma guia a partir dos pedaços de texto do PDF (pdf.js) — páginas: [[{s}]] ou lista de textos.
 * Devolve { modelo, nomeModelo, cnpj, ie, razao, venc, comp, compAdivinhada, valor, valorTexto, linha, barras, codigos, parcela, titulo, chave, orgao, municipio, pix, problemas, avisos }
 */
export function lerGuia(paginas) {
  const tk = (Array.isArray(paginas?.[0]) ? paginas.flat().map((i) => i.s) : Array.isArray(paginas) ? paginas : String(paginas || '').split('\n')).map((s) => String(s).trim()).filter(Boolean);
  const texto = tk.join(' \n ');
  const T = sem(texto).toUpperCase();
  const r = { modelo: 'desconhecido', nomeModelo: 'Guia', cnpj: null, ie: null, razao: '', venc: null, comp: '', compAdivinhada: false, valor: null, valorTexto: null, linha: null, barras: null, codigos: [], parcela: '', titulo: '', chave: '', orgao: '', municipio: '', pix: false, problemas: [], avisos: [] };

  // ---- qual guia é
  if (/DOCUMENTO DE ARRECADACAO\s*\n?\s*DO SIMPLES NACIONAL/.test(T) || /DOCUMENTO DE ARRECADACAO DO SIMPLES NACIONAL/.test(T)) { r.modelo = 'das'; r.nomeModelo = 'DAS'; r.orgao = 'Receita Federal'; }
  else if (/DOCUMENTO DE ARRECADACAO\s*\n?\s*DE RECEITAS FEDERAIS/.test(T) || /DOCUMENTO DE ARRECADACAO DE RECEITAS FEDERAIS/.test(T)) { r.modelo = 'darf'; r.nomeModelo = 'DARF'; r.orgao = 'Receita Federal'; }
  else if (/DAR\s*-\s*MOD/.test(T) && /PARAIBA/.test(T)) { r.modelo = 'dar-pb'; r.nomeModelo = 'DAR · Paraíba'; r.orgao = 'SEFAZ-PB'; }
  else if (/GUIA DO FGTS|FGTS DIGITAL|\bGFD\b/.test(T)) { r.modelo = 'gfd'; r.nomeModelo = 'FGTS Digital'; r.orgao = 'FGTS'; }
  else if (/PREFEITURA|D\.?A\.?M\.?\b|ARRECADACAO MUNICIPAL|SECRETARIA (MUNICIPAL )?DE (FINANCAS|RECEITA|ADMINISTRACAO E FINANCAS)/.test(T)) { r.modelo = 'dam'; r.nomeModelo = 'DAM · ISS'; r.orgao = 'Prefeitura'; }
  { const m = texto.replace(/\s+\n\s+/g, '').match(/000201[0-9A-Za-z.:/@\-* ]{40,500}?6304[0-9A-F]{4}/); if (m) r.pixCopia = m[0].replace(/ /g, ''); }
  r.pix = /PAGUE COM O PIX|PIX COPIA E COLA|QR ?CODE/.test(T);

  // ---- quem paga
  const cnpjs = [...new Set((texto.match(RX_CNPJ) || []).map((c) => c.replace(/\D/g, '')))];
  if (cnpjs.length) r.cnpj = cnpjs[0];
  if (cnpjs.length > 1) r.avisos.push(`O PDF tem mais de um CNPJ (${cnpjs.length}). Usei o primeiro.`);
  if (!r.cnpj) { const c = (texto.match(/\b\d{14}\b/) || [])[0]; if (c && r.modelo !== 'desconhecido') r.cnpj = c; }
  if (r.modelo === 'dar-pb') {
    const ie = depoisDe(tk, /Inscri[çc][ãa]o\/CGC\/CPF/i, (t) => (/^\d{2}\.\d{3}\.\d{3}-\d$/.test(t) || /^\d{9}$/.test(t) ? t.replace(/\D/g, '') : null), 6);
    if (ie) r.ie = ie;
  }
  const iRaz = tk.findIndex((t) => /^(Raz[ãa]o Social|Nome da Firma|Sacado:|Contribuinte)/i.test(t) || /Nome da Firma ou Raz[ãa]o Social/i.test(t));
  if (r.modelo === 'das' || r.modelo === 'darf') { const i = tk.findIndex((t) => RX_CNPJ.test(t)); RX_CNPJ.lastIndex = 0; if (i >= 0 && tk[i + 1] && !/\d{2}\//.test(tk[i + 1])) r.razao = tk[i + 1]; }
  else if (iRaz >= 0) { for (let j = iRaz + 1; j < Math.min(tk.length, iRaz + 5); j++) if (/[A-Z]{3,}/.test(tk[j]) && !/^\d/.test(tk[j]) && !/^\d{2} - /.test(tk[j])) { r.razao = tk[j].replace(/\s+\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/, ''); break; } }
  RX_CNPJ.lastIndex = 0;

  // ---- vencimento
  r.venc = depoisDe(tk, /^(Pagar (este documento )?at[ée]:?|Data de Vencimento|\d{2} - Data de Vencimento|Vencimento:?|Data limite.*|Pagar at[ée].*|Vencimento da guia)$/i, comoData, 8);
  if (!r.venc) { const m = texto.match(/Vencimento:?\s*(\d{2}\/\d{2}\/\d{4})/i); if (m) r.venc = dataISO(m[1]); }

  // ---- valor (texto) e código de barras
  r.valorTexto = depoisDe(tk, /^(Valor Total do Documento|Valor:|\d{2} - TOTAL A RECOLHER|TOTAL A RECOLHER|Valor do Documento|Valor total( da guia)?:?|TOTAL R\$|Total a recolher:?|Valor a recolher:?)$/i, comoMoeda, 6);
  r.barras = acharLinha(texto);
  if (r.barras) { r.linha = r.barras.linha; if (r.barras.valor != null) r.valor = r.barras.valor; }
  if (r.valor == null) r.valor = r.valorTexto;

  // ---- competência
  if (r.modelo === 'das' || r.modelo === 'darf') r.comp = depoisDe(tk, /^Raz[ãa]o Social$|^Per[íi]odo de Apura[çc][ãa]o$/i, mesAno, 4) || tk.map(mesAno).find(Boolean) || '';
  if (!r.comp) r.comp = depoisDe(tk, /Refer[êe]ncia|Compet[êe]ncia|Per[íi]odo de apura/i, compMM, 8) || '';
  if (!r.comp) { const m = texto.match(/\b(?:PA|Compet[êe]ncia|Refer[êe]ncia)\s*:?\s*(0[1-9]|1[0-2])\/(\d{4})/i); if (m) r.comp = `${m[2]}-${m[1]}`; }
  if (!r.comp) { const m = sem(texto).toLowerCase().match(/\b(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+(?:de\s+)?(\d{4})\b/); if (m) { r.comp = `${m[2]}-${String(MESES.map(sem).indexOf(m[1]) + 1).padStart(2, '0')}`; r.compAdivinhada = true; } }
  if (!r.comp && r.venc) { r.comp = mesAnterior(r.venc.slice(0, 7)); r.compAdivinhada = true; }

  // ---- códigos de receita
  if (r.modelo === 'das' || r.modelo === 'darf') {
    const ini = tk.findIndex((t) => /Composi[çc][ãa]o do Documento/i.test(t)); const fim = tk.findIndex((t, i) => i > ini && /^Totais$/i.test(t));
    if (ini >= 0) {
      const seg = tk.slice(ini + 1, fim > 0 ? fim : undefined);
      for (let i = 0; i < seg.length; i++) {
        if (!/^\d{4}$/.test(seg[i])) continue;
        const nome = []; let j = i + 1; const vals = [];
        while (j < seg.length && !RX_MOEDA.test(seg[j])) { nome.push(seg[j]); j++; }
        while (j < seg.length && RX_MOEDA.test(seg[j])) { vals.push(num(seg[j])); j++; }
        const varia = /^\d{2}$/.test(seg[j] || '') ? seg[j] : '';
        if (vals.length) r.codigos.push({ cod: seg[i], varia, nome: nome.join(' ').replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ').trim(), valor: r2(vals[vals.length - 1]) });
      }
    }
  }
  if (r.modelo === 'dar-pb') {
    const cod = depoisDe(tk, /^\d{2} - Receita$/i, (t) => (/^\d{4}$/.test(t) ? t : null), 5);
    const esp = depoisDe(tk, /^DAR - MOD/i, (t) => (/[A-Z]{3,}/.test(t) ? t : null), 2);
    if (cod) r.codigos.push({ cod, varia: '', nome: esp || '', valor: r.valor });
    const p = depoisDe(tk, /^\d{2} - Parcela$/i, (t) => (/^\d{1,3}$/.test(t) ? t : null), 6); if (p && p !== '0') r.parcela = p;
  }
  if (r.modelo === 'dam') {
    const m = texto.match(/\b(\d{4})\s*-\s*(I\.?S\.?S\.?(?:Q\.?N\.?)?|ISS[^\n]{0,30}?)(?=\s|R\$|$)/i); if (m) r.codigos.push({ cod: m[1], varia: '', nome: 'ISSQN', valor: r.valor });
    const pm = sem(texto).match(/PREFEITURA (?:MUNICIPAL )?D[EOA]S? ([A-Z][A-Z ]{2,40}?)(?=\s*\n|\s{2}|$)/i); if (pm) r.municipio = pm[1].trim().replace(/\s+/g, ' ');
    if (/SERVICOS TOMADOS|RETID/i.test(sem(texto))) r.avisos.push('ISS de serviços tomados (retido).');
  }
  { const m = texto.match(/Parcela:?\s*(\d{1,3}\s*\/\s*\d{1,3})/i); if (m) r.parcela = m[1].replace(/\s/g, ''); }

  // ---- nome e chave (para a agenda e para conferir os módulos)
  const cods = r.codigos.map((c) => c.cod);
  if (r.modelo === 'das') {
    const pgfn = /DIVIDA ATIVA|PGFN|SISPAR/.test(T); const parc = /PARCSN|PARCELAMENTO|PARCELA:/.test(T) && !pgfn;
    r.titulo = pgfn ? 'DAS · Dívida ativa (PGFN)' : parc ? 'DAS · Parcelamento' : 'DAS · Simples Nacional';
    r.chave = pgfn ? 'DAS-PGFN' : parc ? 'DAS-PARC' : 'DAS';
  } else if (r.modelo === 'darf') {
    const prev = cods.some((c) => PREVID.test(c)) || /DCTFWEB/.test(T);
    if (prev || new Set(cods).size > 2) { r.titulo = 'DARF DCTFWeb'; r.chave = 'DCTFWEB'; }
    else if (cods.length) { const c = cods[0]; const v = r.codigos[0].varia; r.titulo = `DARF ${c}${v ? '-' + v : ''} · ${RECEITAS[c] || r.codigos[0].nome || 'Receita Federal'}`; r.chave = `DARF-${c}`; if (cods.length === 2) { r.titulo = `DARF ${cods.join(' + ')}`; r.chave = `DARF-${cods.join('-')}`; } }
    else { r.titulo = 'DARF'; r.chave = 'DARF'; }
    if (/PARCELAMENTO|PARCELA:/.test(T)) { r.titulo += ' · Parcelamento'; r.chave = 'DARF-PARC'; }
  } else if (r.modelo === 'dar-pb') {
    const c = r.codigos[0]; const parc = /PARCELAMENTO/.test(sem(c?.nome || '').toUpperCase());
    r.titulo = `ICMS${c ? ' ' + c.cod : ''}${c?.nome ? ' · ' + c.nome.charAt(0) + c.nome.slice(1).toLowerCase() : ''}`.replace(/\s+/g, ' ').slice(0, 120);
    r.chave = parc ? 'ICMS-PARC' : `ICMS-${c?.cod || 'PB'}`;
  } else if (r.modelo === 'dam') {
    const mun = r.municipio ? r.municipio.toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase()) : '';
    r.titulo = `ISS${mun ? ' · ' + mun : ''}${/SERVICOS TOMADOS|RETID/i.test(sem(texto)) ? ' · retido' : ''}`;
    r.chave = 'ISS';
  } else if (r.modelo === 'gfd') { r.titulo = 'FGTS Digital'; r.chave = 'FGTS'; }
  else r.titulo = 'Guia';
  if (r.parcela) r.titulo += ` · parcela ${r.parcela}`;

  // ---- conferências
  if (!r.barras && r.modelo !== 'gfd' && r.valor == null) r.problemas.push('Não encontrei o valor nem o código de barras: não parece uma guia.');
  if (r.barras && !r.barras.ok) r.problemas.push('O código de barras tem dígito verificador errado. Confira a guia.');
  if (r.barras?.valor != null && r.valorTexto != null && Math.abs(r.barras.valor - r.valorTexto) > 0.009) r.problemas.push(`O valor escrito (R$ ${fmt(r.valorTexto)}) não bate com o do código de barras (R$ ${fmt(r.barras.valor)}).`);
  if (r.barras?.valor != null && r.valorTexto == null && !texto.includes(fmt(r.barras.valor))) r.avisos.push('Não achei o valor escrito no PDF: confira o valor.');
  if (!r.barras && r.modelo === 'gfd') r.avisos.push('O FGTS Digital é pago só por Pix: confira o valor antes de enviar.');
  if (!r.barras && r.modelo !== 'gfd' && r.valor != null) r.avisos.push('Não encontrei o código de barras: confira o valor.');
  if (!r.cnpj && !r.ie) r.problemas.push('Não encontrei o CNPJ nem a Inscrição Estadual no PDF.');
  if (!r.venc) r.avisos.push('Não encontrei o vencimento: preencha.');
  if (r.compAdivinhada) r.avisos.push('Competência deduzida: confira.');
  if (r.modelo === 'desconhecido') r.avisos.push('Modelo de guia que o apura. ainda não conhece: confira tudo antes de enviar.');
  return r;
}
const fmt = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ------------------------------------------------------------------ de quem é a guia
const norm = (t) => sem(t).toUpperCase().replace(/\b(LTDA|ME|EPP|EIRELI|S\/?A|SA|COMERCIO|INDUSTRIA|DE|DA|DO|DOS|DAS|E)\b/g, ' ').replace(/[^A-Z0-9]+/g, ' ').trim();
function parecido(a, b) {
  const A = new Set(norm(a).split(' ').filter((x) => x.length > 2)); const B = new Set(norm(b).split(' ').filter((x) => x.length > 2));
  if (!A.size || !B.size) return null;
  let c = 0; for (const x of A) if (B.has(x)) c++;
  return c / Math.min(A.size, B.size);
}
/**
 * Acha a empresa da guia entre as empresas do escritório. Devolve { empresa, nivel: 'ok'|'conferir'|'travada', motivo }
 *  - CNPJ igual: ok
 *  - só a raiz igual (estabelecimento não cadastrado): conferir (vai para a matriz)
 *  - Inscrição Estadual igual (DAR): ok
 *  - nada: travada
 * fixa: empresa já escolhida (envio na página do cliente): outra empresa no PDF → travada
 */
export function empresaDaGuia(g, empresas, fixa = null) {
  const so = (x) => String(x || '').replace(/\D/g, '');
  let achada = null; let nivel = 'travada'; let motivo = '';
  if (g.cnpj) {
    achada = empresas.find((e) => so(e.cnpj) === g.cnpj) || null;
    if (achada) nivel = 'ok';
    else {
      const mesmas = empresas.filter((e) => so(e.cnpj).slice(0, 8) === g.cnpj.slice(0, 8));
      const mat = mesmas.find((e) => so(e.cnpj).slice(8, 12) === '0001') || mesmas[0];
      if (mat) { achada = mat; nivel = 'conferir'; motivo = `O estabelecimento ${g.cnpj.slice(8, 12)} não está cadastrado: vai para ${so(mat.cnpj).slice(8, 12) === '0001' ? 'a matriz' : 'o estabelecimento ' + so(mat.cnpj).slice(8, 12)} (mesmo CNPJ raiz).`; }
      else motivo = 'O CNPJ desta guia não é de nenhuma empresa deste escritório.';
    }
  } else if (g.ie) {
    const ies = empresas.filter((e) => so(e.ie).replace(/^0+/, '') === g.ie.replace(/^0+/, '') && so(e.ie));
    if (ies.length === 1) { achada = ies[0]; nivel = 'ok'; }
    else if (ies.length > 1) motivo = 'A Inscrição Estadual aparece em mais de uma empresa: escolha a empresa.';
    else motivo = `A Inscrição Estadual ${g.ie} não está no cadastro de nenhuma empresa deste escritório.`;
  } else motivo = 'Não consegui ler o CNPJ: escolha a empresa.';
  if (achada && nivel === 'ok' && g.razao) { const p = parecido(g.razao, achada.razao); if (p != null && p < 0.34) { nivel = 'conferir'; motivo = `A razão social da guia (${g.razao}) é diferente do cadastro (${achada.razao}).`; } }
  if (fixa) {
    if (achada && achada.id !== fixa.id) {
      const mesmaRaiz = so(achada.cnpj).slice(0, 8) === so(fixa.cnpj).slice(0, 8);
      return { empresa: fixa, nivel: 'travada', motivo: mesmaRaiz ? `Esta guia é do estabelecimento ${so(achada.cnpj).slice(8, 12)} (${achada.estabelecimento || achada.razao}), e não ${fixa.estabelecimento ? 'de ' + fixa.estabelecimento : 'do estabelecimento escolhido'}.` : `Esta guia é de OUTRA empresa: ${achada.razao}.` };
    }
    if (!achada && g.cnpj) return { empresa: fixa, nivel: 'travada', motivo: so(fixa.cnpj).slice(0, 8) === g.cnpj.slice(0, 8) ? `Esta guia é do estabelecimento ${g.cnpj.slice(8, 12)}, que não está cadastrado.` : 'O CNPJ desta guia não é desta empresa.' };
    if (!achada) return { empresa: fixa, nivel: 'conferir', motivo: motivo || 'Não consegui confirmar a empresa pelo PDF: confira.' };
  }
  return { empresa: achada, nivel, motivo };
}
