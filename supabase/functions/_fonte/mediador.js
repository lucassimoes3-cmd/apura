// apura. — consulta pública de instrumentos coletivos no Mediador (Ministério do Trabalho)
// Lê o formulário da página de consulta, preenche o CNPJ do sindicato e lê os registros que voltam.
// O site do governo muda de vez em quando: tudo aqui procura os campos pelo nome ou pelo texto, e quando
// não reconhece a página devolve "fora do ar" (o apura. avisa e a conferência pelo PDF continua valendo).
export const MEDIADOR = 'https://mediador.trabalho.gov.br/sistemas/mediador/ConsultarInstColetivo';
const UA = 'Mozilla/5.0 (compatible; apura/1.21; consulta de convencoes)';

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const ent = (s) => String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&([a-z]+);/gi, (m, n) => ({ ccedil: 'ç', atilde: 'ã', otilde: 'õ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', acirc: 'â', ecirc: 'ê', ocirc: 'ô', agrave: 'à', Ccedil: 'Ç', Atilde: 'Ã', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú' }[n] || m));
const attr = (tag, nome) => { const m = tag.match(new RegExp(`\\b${nome}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? ent(m[2] ?? m[3] ?? m[4] ?? '') : null; };
export const textoDe = (html) => ent(String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|td|th|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t\r\f\v]+/g, ' ').replace(/\n\s*/g, '\n').trim();
const dataIso = (d) => { const m = String(d || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

// ---------------------------------------------------------------- formulário
export function lerFormulario(html, base = MEDIADOR) {
  const forms = [...String(html).matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map((m) => m[0]);
  // o formulário certo é o que tem um campo de CNPJ
  const f = forms.find((x) => /cnpj/i.test(x)) || null;
  if (!f) return null;
  const tagForm = f.match(/<form\b[^>]*>/i)[0];
  const acao = new URL(attr(tagForm, 'action') || base, base).href;
  const metodo = (attr(tagForm, 'method') || 'get').toLowerCase();
  const campos = []; const botoes = [];
  for (const m of f.matchAll(/<input\b[^>]*>/gi)) {
    const t = m[0]; const nome = attr(t, 'name'); if (!nome) continue;
    const tipo = (attr(t, 'type') || 'text').toLowerCase(); const valor = attr(t, 'value') ?? '';
    if (tipo === 'submit' || tipo === 'image') { botoes.push({ nome, valor, id: attr(t, 'id') || '' }); continue; }
    if ((tipo === 'checkbox' || tipo === 'radio') && !/\bchecked\b/i.test(t)) { campos.push({ nome, valor, tipo, desmarcado: true, id: attr(t, 'id') || '' }); continue; }
    if (tipo === 'button' || tipo === 'reset' || tipo === 'file') continue;
    campos.push({ nome, valor, tipo, id: attr(t, 'id') || '' });
  }
  for (const m of f.matchAll(/<select\b[^>]*>([\s\S]*?)<\/select>/gi)) {
    const t = m[0].match(/<select\b[^>]*>/i)[0]; const nome = attr(t, 'name'); if (!nome) continue;
    const opcoes = [...m[1].matchAll(/<option\b([^>]*)>([\s\S]*?)(?=<option\b|$)/gi)].map((o) => ({ valor: attr('<o ' + o[1] + '>', 'value') ?? textoDe(o[2]), texto: textoDe(o[2]), sel: /\bselected\b/i.test(o[1]) }));
    const sel = opcoes.find((o) => o.sel) || opcoes[0];
    campos.push({ nome, valor: sel?.valor ?? '', tipo: 'select', opcoes, id: attr(t, 'id') || '' });
  }
  for (const m of f.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const nome = attr('<b ' + m[1] + '>', 'name'); const tipo = (attr('<b ' + m[1] + '>', 'type') || 'submit').toLowerCase();
    if (tipo === 'submit') botoes.push({ nome: nome || '', valor: attr('<b ' + m[1] + '>', 'value') ?? textoDe(m[2]), texto: textoDe(m[2]), id: attr('<b ' + m[1] + '>', 'id') || '' });
  }
  return { acao, metodo, campos, botoes };
}

// preenche: CNPJ do sindicato, vigência "todos", tipo "todos" (quando existirem essas opções)
export function preencher(form, cnpj, uf = '') {
  const dig = String(cnpj).replace(/\D/g, '');
  const pares = [];
  let achouCnpj = false;
  for (const c of form.campos) {
    const chave = semAcento(`${c.nome} ${c.id}`).toLowerCase();
    let v = c.valor;
    if (c.desmarcado) {
      // opção "todos" de vigência/tipo em botão de rádio
      if (c.tipo === 'radio' && /vigen|tipo|situa/.test(chave) && /^(0|t|todos|todas|-1)$/i.test(c.valor)) { pares.push([c.nome, c.valor]); }
      continue;
    }
    if (/cnpj|cpf|caepf|nrdocumento|documento/.test(chave) && c.tipo !== 'select' && c.tipo !== 'hidden') {
      // alguns formulários pedem só números, outros com máscara: vai só números (o site aceita os dois)
      v = dig; achouCnpj = true;
    } else if (c.tipo === 'select' && c.opcoes?.length) {
      const todos = c.opcoes.find((o) => /^\s*(todos|todas|todos os|qualquer)/i.test(semAcento(o.texto)));
      if (/vigen|situa/.test(chave)) v = (todos || c.opcoes.find((o) => /vigente|todos/i.test(semAcento(o.texto))) || { valor: v }).valor;
      else if (/tipo|instrumento/.test(chave)) v = (todos || { valor: v }).valor;
      else if (/(^|[^a-z])uf|estado/.test(chave)) v = (uf && c.opcoes.find((o) => o.valor.toUpperCase() === uf.toUpperCase() || o.texto.toUpperCase() === uf.toUpperCase())) ? '' : (todos?.valor ?? '');
    }
    pares.push([c.nome, v]);
  }
  // CNPJ por tipo de pessoa: às vezes há um rádio "CNPJ/CPF" antes; marca o de CNPJ
  for (const c of form.campos) if (c.tipo === 'radio' && c.desmarcado && /cnpj/i.test(c.valor) && !pares.some(([n]) => n === c.nome)) pares.push([c.nome, c.valor]);
  const botao = form.botoes.find((b) => /pesquis|consult|buscar|filtrar/i.test(semAcento(`${b.valor} ${b.texto || ''} ${b.nome} ${b.id}`))) || form.botoes[0];
  if (botao?.nome) pares.push([botao.nome, botao.valor || '']);
  return { pares, achouCnpj };
}

// ---------------------------------------------------------------- resultado
// registros no formato UF000000/AAAA (ex.: PB000123/2024); em volta de cada um, vigência, tipo e data de registro
export function lerRegistros(html) {
  const t = textoDe(html);
  const out = []; const vistos = new Set();
  const re = /\b([A-Z]{2}\d{6}\/\d{4})\b/g; let m;
  const ocorr = [];
  while ((m = re.exec(t))) if (!/^MR/.test(m[1])) ocorr.push({ reg: m[1], i: m.index }); // MR000000/AAAA é número de solicitação, não registro
  for (let k = 0; k < ocorr.length; k++) {
    const { reg, i } = ocorr[k];
    if (vistos.has(reg)) continue;
    // trecho até o próximo registro diferente (ou 900 caracteres)
    const prox = ocorr.slice(k + 1).find((x) => x.reg !== reg);
    const ini = Math.max(0, i - 260); const fim = Math.min(t.length, prox ? Math.max(prox.i, i + 40) : i + 900);
    const antes = t.slice(ini, i); const depois = t.slice(i, fim);
    vistos.add(reg);
    // procura primeiro depois do número (mesma linha da tabela); se não achar, no trecho logo antes
    const sd = semAcento(depois); const sa = semAcento(antes);
    const ultimo = (txt, re) => { let r = null; for (const x of txt.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))) r = x; return r; };
    const RV = /(\d{2}\/\d{2}\/\d{4})\s*(?:a|ate|-|–)\s*(\d{2}\/\d{2}\/\d{4})/i;
    const vig = sd.match(RV) || ultimo(sa, RV);
    const RD = /(?:data\s+(?:de|do)\s+registro|registrad[oa]\s+em)[^0-9]{0,20}(\d{2}\/\d{2}\/\d{4})/i;
    const dreg = sd.match(RD) || ultimo(sa, RD);
    const RT = /(termo aditivo (?:de|a|ao) (?:convencao|acordo) coletiv[oa]|convencao coletiva(?: de trabalho)?|acordo coletivo(?: de trabalho)?|termo aditivo)/i;
    const tipo = ((sd.match(RT) || ultimo(sa, RT)) || [])[1] || '';
    const sol = (depois.match(/\b(MR\d{6}\/\d{4})\b/) || [])[1] || '';
    out.push({
      registro: reg,
      tipo: tipo ? tipo.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/Convencao/g, 'Convenção').replace(/ De /g, ' de ').replace(/ A /g, ' a ').replace(/ Ao /g, ' ao ') : '',
      vigencia_ini: vig ? dataIso(vig[1]) : null, vigencia_fim: vig ? dataIso(vig[2]) : null,
      data_registro: dreg ? dataIso(dreg[1]) : null, solicitacao: sol,
    });
  }
  return out;
}
const pareceErro = (html) => /captcha|recaptcha|hcaptcha|acesso negado|access denied|servi[cç]o indispon|manuten[cç][aã]o|erro interno|error 5\d\d/i.test(semAcento(textoDe(html)).slice(0, 4000) + ' ' + String(html).slice(0, 3000));
const semResultado = (html) => /nenhum (registro|instrumento|resultado)|nao (foram )?encontrad|0 registros/i.test(semAcento(textoDe(html)));

// ---------------------------------------------------------------- consulta
function cookiesDe(res, jar) {
  const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : (res.headers.get('set-cookie') || '').split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
  for (const c of sc) { const p = c.split(';')[0]; const i = p.indexOf('='); if (i > 0) jar[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }
}
const cab = (jar, extra = {}) => ({ 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'pt-BR,pt;q=0.9', ...(Object.keys(jar).length ? { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...extra });
async function buscar(url, opts, ms) {
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ac.signal, redirect: 'follow' }); } finally { clearTimeout(tm); }
}
const decod = async (r) => { const b = new Uint8Array(await r.arrayBuffer()); const ct = r.headers.get('content-type') || ''; const cs = (ct.match(/charset=([\w-]+)/i) || [])[1] || (/<meta[^>]+charset=["']?iso-8859-1/i.test(new TextDecoder('latin1').decode(b.slice(0, 2000))) ? 'iso-8859-1' : 'utf-8'); try { return new TextDecoder(cs).decode(b); } catch { return new TextDecoder('utf-8').decode(b); } };

// devolve { ok, registros } ou { ok: false, motivo }
export async function consultarMediador(cnpj, { uf = '', ms = 7000 } = {}) {
  const t0 = Date.now(); const resta = () => Math.max(1500, ms - (Date.now() - t0));
  const jar = {};
  let r;
  try { r = await buscar(MEDIADOR, { headers: cab(jar) }, resta()); } catch (e) { return { ok: false, motivo: e?.name === 'AbortError' ? 'o site do Mediador não respondeu a tempo' : 'não foi possível abrir o site do Mediador' }; }
  if (!r.ok) return { ok: false, motivo: `o site do Mediador respondeu ${r.status}` };
  cookiesDe(r, jar);
  const html = await decod(r);
  if (pareceErro(html)) return { ok: false, motivo: 'o site do Mediador está pedindo verificação ou em manutenção' };
  const form = lerFormulario(html, r.url || MEDIADOR);
  if (!form) return { ok: false, motivo: 'a página de consulta do Mediador mudou (não achei o campo de CNPJ)' };
  const { pares, achouCnpj } = preencher(form, cnpj, uf);
  if (!achouCnpj) return { ok: false, motivo: 'a página de consulta do Mediador mudou (não achei o campo de CNPJ)' };
  const corpo = new URLSearchParams(pares).toString();
  let r2;
  try {
    r2 = form.metodo === 'post'
      ? await buscar(form.acao, { method: 'POST', headers: cab(jar, { 'Content-Type': 'application/x-www-form-urlencoded', Referer: MEDIADOR, Origin: new URL(MEDIADOR).origin }), body: corpo }, resta())
      : await buscar(form.acao + (form.acao.includes('?') ? '&' : '?') + corpo, { headers: cab(jar, { Referer: MEDIADOR }) }, resta());
  } catch (e) { return { ok: false, motivo: e?.name === 'AbortError' ? 'o site do Mediador não respondeu a tempo' : 'não foi possível consultar o Mediador' }; }
  if (!r2.ok) return { ok: false, motivo: `o site do Mediador respondeu ${r2.status}` };
  const h2 = await decod(r2);
  if (pareceErro(h2)) return { ok: false, motivo: 'o site do Mediador está pedindo verificação ou em manutenção' };
  const registros = lerRegistros(h2);
  if (!registros.length && !semResultado(h2)) {
    // a resposta não tem registros nem a frase de "nenhum resultado": não dá para afirmar nada
    if (lerFormulario(h2) && !/resultado|registro/i.test(semAcento(textoDe(h2)).replace(/consulta.*$/i, ''))) return { ok: false, motivo: 'o Mediador não aceitou a consulta automática' };
    return { ok: false, motivo: 'não reconheci a resposta do Mediador' };
  }
  return { ok: true, registros };
}

// situação do sindicato a partir do que foi encontrado e do que já está guardado no apura.
export function situacao(registros, conhecidos = [], hoje = new Date().toISOString().slice(0, 10)) {
  if (!registros.length) return { status: 'sem_registro', texto: 'Nenhuma convenção ou acordo registrado no Mediador para este CNPJ.' };
  const conv = registros.filter((r) => !/aditivo/i.test(r.tipo));
  const base = conv.length ? conv : registros;
  const ord = [...base].sort((a, b) => String(b.vigencia_ini || b.data_registro || '').localeCompare(String(a.vigencia_ini || a.data_registro || '')));
  const vig = ord.find((r) => r.vigencia_ini && r.vigencia_fim && r.vigencia_ini <= hoje && r.vigencia_fim >= hoje);
  const ult = ord[0];
  const novas = registros.filter((r) => !conhecidos.includes(r.registro) && (!r.vigencia_fim || r.vigencia_fim >= hoje));
  const dd = (d) => d ? d.split('-').reverse().join('/') : '';
  if (novas.length && conhecidos.length) {
    const n = novas.sort((a, b) => String(b.vigencia_ini || '').localeCompare(String(a.vigencia_ini || '')))[0];
    return { status: 'nova', texto: `Registro novo no Mediador: ${n.tipo || 'instrumento'} ${n.registro}${n.vigencia_ini ? `, vigência ${dd(n.vigencia_ini)} a ${dd(n.vigencia_fim)}` : ''}. Compare com a anterior.` };
  }
  if (!vig) {
    if (ult?.vigencia_ini && ult.vigencia_ini > hoje) return { status: 'nova', texto: `${ult.tipo || 'Instrumento'} ${ult.registro} registrado, começa em ${dd(ult.vigencia_ini)}.` };
    return { status: 'vencida', texto: `A última vigência registrada${ult?.vigencia_fim ? ` terminou em ${dd(ult.vigencia_fim)}` : ' já terminou'} (${ult?.registro || ''}). Ainda não há uma nova registrada no Mediador.` };
  }
  const dias = Math.round((new Date(vig.vigencia_fim) - new Date(hoje)) / 864e5);
  if (dias <= 60) return { status: 'vence', texto: `A vigência atual (${vig.registro}) termina em ${dd(vig.vigencia_fim)}, daqui a ${dias} dia(s).` };
  if (novas.length && !conhecidos.length) return { status: 'nova', texto: `Vigente: ${vig.tipo || 'instrumento'} ${vig.registro}, de ${dd(vig.vigencia_ini)} a ${dd(vig.vigencia_fim)}. Guarde e confira no apura.` };
  return { status: 'ok', texto: `Vigente: ${vig.tipo || 'instrumento'} ${vig.registro}, de ${dd(vig.vigencia_ini)} a ${dd(vig.vigencia_fim)}.` };
}
