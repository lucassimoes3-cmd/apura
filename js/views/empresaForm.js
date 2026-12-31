// apura. — formulário de cadastro/edição da empresa
import { SEGMENTOS, GRUPOS_SEG, segmento, perguntasDe, PRAZOS, regimeAgenda } from '../fiscal/biblioteca.js';
import { alvaraConhecido } from '../feriados.js';
import { h, soDigitos, fmtCNPJ, cnpjValido, toast, confirmar } from '../ui.js';
import { textoDoPdf } from '../fiscal/leitura.js';
import { lerCartaoCnpj } from '../fiscal/documentos.js';

const TIPOS = [['industria', 'Indústria'], ['comercio', 'Comércio'], ['servicos', 'Serviços']];
const REGIMES = ['Lucro Real', 'Lucro Presumido', 'Simples Nacional', 'MEI', 'Outro'];
const UFS = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');

export function formEmpresa({ store, empresa, aoSalvar, aoCancelar, aoExcluir, regimes, abrirRegime, escritorios = [], escritorioPadrao = null, depto = 'fiscal', empresas = [] }) {
  const e = {
    razao: '', estabelecimento: '', cnpj: '', ie: '', uf: 'PB', regime: 'Lucro Real', tipos: [],
    sobre: '', insumos: '', embalagens: '', revenda: '', regime_especial: false, regime_especial_obs: '',
    credito_imobilizado: 'integral', cnae: '', iss_dia: null, escritorio_id: escritorioPadrao, ...(empresa || {}),
  };
  e.perfil_fiscal = { ...(e.perfil_fiscal || {}) };
  if (!Array.isArray(e.departamentos)) e.departamentos = [];
  for (const k of ['compartilhada', 'deOutro', 'meuEscritorio']) delete e[k];
  const novo = !empresa;

  const campo = (rotulo, el, opcional) => h('div', { class: 'field' },
    h('label', { class: 'lbl' }, rotulo, opcional ? h('span', { class: 'opt' }, ' · opcional') : null), el);
  const inp = (k, ph, extra = {}) => h('input', { class: 'input', value: e[k] ?? '', placeholder: ph || '', oninput: (ev) => { e[k] = ev.target.value; }, ...extra });
  const area = (k, ph, rows = 3) => { const t = h('textarea', { class: 'input', rows, placeholder: ph, oninput: (ev) => { e[k] = ev.target.value; } }); t.value = e[k] || ''; return t; };
  const sobreTa = area('sobre', 'Descreva em poucas linhas o que a empresa faz: o que produz, o que revende e o que compra para uso próprio.');

  // CNPJ com máscara
  const erroCnpj = h('div', { class: 'ferr hide' });
  const cnpjIn = h('input', { class: 'input num', value: fmtCNPJ(e.cnpj), placeholder: '00.000.000/0000-00', inputmode: 'numeric', maxlength: 18,
    oninput: (ev) => { const d = soDigitos(ev.target.value).slice(0, 14); e.cnpj = d; ev.target.value = fmtCNPJ(d); cnpjIn.classList.remove('err'); erroCnpj.classList.add('hide'); if (typeof cnpjMudou === 'function') cnpjMudou(); } });
  const razaoIn = inp('razao', 'Razão social');
  const estIn = inp('estabelecimento', 'Ex.: Matriz, Filial 02');
  const cnaeIn = inp('cnae', '0000-0/00', { maxlength: 9, oninput: (ev) => { const d = soDigitos(ev.target.value).slice(0, 7); e.cnae = d.length > 5 ? `${d.slice(0, 4)}-${d.slice(4, 5)}/${d.slice(5)}` : d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d; ev.target.value = e.cnae; } });
  const ufSel = h('select', { class: 'input', onchange: (ev) => { e.uf = ev.target.value; } }, UFS.map((u) => h('option', { value: u, selected: u === e.uf }, u)));
  const regSel = h('select', { class: 'input', id: 'emp-regime', onchange: (ev) => { e.regime = ev.target.value; refazSeg?.(); } }, REGIMES.map((r) => h('option', { value: r, selected: r === e.regime }, r)));

  const tiposBox = h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } });
  const desenhaTipos = () => {
    tiposBox.replaceChildren(...TIPOS.map(([k, rot]) => h('button', { type: 'button', class: 'chk' + (e.tipos.includes(k) ? ' on' : ''),
      onclick: () => { e.tipos = e.tipos.includes(k) ? e.tipos.filter((x) => x !== k) : [...e.tipos, k]; desenhaTipos(); desenhaPerfil(); } },
    (e.tipos.includes(k) ? '✓ ' : '') + rot)));
  };
  // o perfil mostra só o que vale para os tipos marcados (indústria, comércio, serviços — qualquer segmento)
  const perfilAjuda = h('div', { class: 'small muted', style: { marginTop: '8px' } });
  const perfilCampos = h('div', { class: 'grid3' });
  const camposTipo = {};
  const desenhaPerfil = () => {
    const t = e.tipos || [];
    const ajuda = [
      t.includes('industria') ? 'Indústria: insumos e embalagens ficam fora do cálculo do Fronteira (regime normal).' : null,
      t.includes('comercio') ? 'Comércio: o que é comprado para revender entra como revenda.' : null,
      t.includes('servicos') ? (t.length === 1 ? 'Só Serviços: Fronteira e SPED ficam com cadeado.' : 'Serviços: a NFS-e confere ISS e retenções. Descreva no “Sobre a empresa” o que é comprado para aplicar no serviço.') : null,
    ].filter(Boolean);
    perfilAjuda.textContent = ajuda.length ? ajuda.join(' ') : 'Marque o que a empresa faz: indústria, comércio e/ou serviços.';
    camposTipo.insumos ||= campo('Principais insumos', inp('insumos', 'matérias-primas usadas na produção'), true);
    camposTipo.embalagens ||= campo('Embalagens', inp('embalagens', 'caixas, rótulos, filmes…'), true);
    camposTipo.revenda ||= campo('O que revende', inp('revenda', 'mercadorias compradas para revender'), true);
    perfilCampos.replaceChildren(...[t.includes('industria') ? camposTipo.insumos : null, t.includes('industria') ? camposTipo.embalagens : null, t.includes('comercio') ? camposTipo.revenda : null].filter(Boolean));
    perfilCampos.classList.toggle('hide', !perfilCampos.children.length);
  };
  desenhaTipos(); desenhaPerfil();


  const seg = h('div', { class: 'seg' });
  const desenhaSeg = () => seg.replaceChildren(
    h('button', { type: 'button', class: e.credito_imobilizado === 'integral' ? 'on' : '', onclick: () => { e.credito_imobilizado = 'integral'; desenhaSeg(); } }, 'Integral'),
    h('button', { type: 'button', class: e.credito_imobilizado === 'ciap' ? 'on' : '', onclick: () => { e.credito_imobilizado = 'ciap'; desenhaSeg(); } }, 'CIAP 1/48'));
  desenhaSeg();

  // importar o Cartão CNPJ (PDF da Receita): preenche razão, CNPJ, estabelecimento, CNAE, UF e sugere o tipo
  const cartaoMsg = h('div', { class: 'msg slim hide' });
  const cartaoInp = h('input', { type: 'file', accept: '.pdf', style: { display: 'none' }, onchange: async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const c = lerCartaoCnpj(await textoDoPdf(new Uint8Array(await f.arrayBuffer())));
      if (!novo && e.cnpj && c.cnpj !== e.cnpj) { cartaoMsg.className = 'msg warn slim'; cartaoMsg.textContent = `O cartão é do CNPJ ${fmtCNPJ(c.cnpj)}, diferente desta empresa. Nada foi alterado.`; return; }
      if (c.razao) { e.razao = c.razao; razaoIn.value = c.razao; }
      e.cnpj = c.cnpj; cnpjIn.value = fmtCNPJ(c.cnpj);
      if (c.estabelecimento && !e.estabelecimento) { e.estabelecimento = c.estabelecimento; estIn.value = c.estabelecimento; }
      if (/^Matriz/i.test(c.estabelecimento || '')) { e.perfil_fiscal.estab = 'matriz'; delete e.perfil_fiscal.matriz_id; estabManual = true; } else if (/^Filial/i.test(c.estabelecimento || '')) { e.perfil_fiscal.estab = 'filial'; estabManual = true; sugerirMatriz(); }
      desenhaEstab();
      if (c.cnae) { e.cnae = c.cnae; cnaeIn.value = c.cnae; }
      if (c.uf) { e.uf = c.uf; ufSel.value = c.uf; }
      if (c.municipio) { e.perfil_fiscal.cidade = c.municipio; cidadeIn.value = c.municipio; desenhaAlvara(); }
      if (c.tipos.length && !e.tipos.length) { e.tipos = c.tipos; desenhaTipos(); }
      if (c.atividade && !e.sobre) { e.sobre = c.atividade; sobreTa.value = c.atividade; }
      cartaoMsg.className = 'msg ok slim'; cartaoMsg.textContent = `Cartão CNPJ lido${c.situacao ? ' · situação ' + c.situacao : ''}. Confira os campos e informe a inscrição estadual e o regime.`;
    } catch (err) { cartaoMsg.className = 'msg warn slim'; cartaoMsg.textContent = err.message; }
    ev.target.value = '';
  } });
  const erroGeral = h('div', { class: 'msg err hide' });
  const btnSalvar = h('button', { class: 'btn primary', type: 'submit' }, novo ? 'Cadastrar empresa' : 'Salvar alterações');

  async function salvar(ev) {
    ev.preventDefault(); erroGeral.classList.add('hide');
    e.razao = (e.razao || '').trim();
    if (!e.razao) { razaoIn.classList.add('err'); razaoIn.focus(); return; }
    if (!cnpjValido(e.cnpj)) { cnpjIn.classList.add('err'); erroCnpj.textContent = 'CNPJ inválido. Confira os números.'; erroCnpj.classList.remove('hide'); cnpjIn.focus(); return; }
    if (!e.tipos.length) { erroGeral.textContent = 'Marque pelo menos um tipo de atividade.'; erroGeral.classList.remove('hide'); return; }
    btnSalvar.disabled = true; btnSalvar.textContent = 'Salvando…';
    try {
      const salvo = await store.salvarEmpresa(escritorios.length || e.escritorio_id ? e : (() => { const x = { ...e }; if (!x.escritorio_id) delete x.escritorio_id; return x; })());
      await store.registrar(salvo.id, 'geral', novo ? 'Empresa cadastrada' : 'Cadastro da empresa alterado', { texto: salvo.razao });
      const SQL_COL = { cnae: ['CNAE', 'schema_v3.sql'], iss_dia: ['dia do ISS', 'schema_v4.sql'], travas: ['competências fechadas', 'schema_v4.sql'], escritorio_id: ['escritório', 'schema_v5.sql'], departamentos: ['departamentos', 'schema_v9.sql'], perfil_fiscal: ['perfil fiscal', 'schema_v9.sql'] };
      const falt = (salvo.colunasFaltando || []).filter((c) => c !== 'escritorio_id' || e.escritorio_id).map((c) => SQL_COL[c]).filter(Boolean);
      if (falt.length) await confirmar({ titulo: 'Parte do cadastro não foi salva', ok: 'Entendi', cancelar: 'Fechar',
        texto: `${falt.map((f) => f[0]).join(', ')}: o banco ainda não tem esse campo. Rode ${[...new Set(falt.map((f) => f[1]))].join(' e ')} no Supabase (SQL Editor) e salve de novo. O resto foi salvo.` });
      else toast(novo ? 'Empresa cadastrada.' : 'Alterações salvas.');
      aoSalvar(salvo);
    } catch (err) {
      erroGeral.textContent = err.message; erroGeral.classList.remove('hide');
    } finally { btnSalvar.disabled = false; btnSalvar.textContent = novo ? 'Cadastrar empresa' : 'Salvar alterações'; }
  }

  async function excluir() {
    const okk = await confirmar({ titulo: 'Excluir empresa?', perigo: true, ok: 'Excluir definitivamente',
      texto: `“${e.razao}” e todos os dados ligados a ela (guias, notas transferidas e produtos aprendidos) serão apagados. Isso não pode ser desfeito.` });
    if (!okk) return;
    try { await store.excluirEmpresa(e.id); await store.registrar(null, 'geral', 'Empresa excluída', { texto: e.razao }); toast('Empresa excluída.'); aoExcluir(); }
    catch (err) { erroGeral.textContent = err.message; erroGeral.classList.remove('hide'); }
  }

  // ---- departamentos: nova empresa → em todos ou só neste; existente → marca onde aparece
  const NOMES_DEP = { fiscal: 'Fiscal', compras: 'Controladoria', dp: 'Departamento Pessoal' };
  const depBox = h('div');
  const desenhaDep = () => {
    if (novo) {
      const so = e.departamentos.length === 1;
      depBox.replaceChildren(h('div', { class: 'seg' },
        h('button', { type: 'button', class: so ? '' : 'on', onclick: () => { e.departamentos = []; desenhaDep(); } }, 'Todos os departamentos'),
        h('button', { type: 'button', class: so ? 'on' : '', onclick: () => { e.departamentos = [depto]; desenhaDep(); } }, `Apenas ${NOMES_DEP[depto]}`)));
    } else {
      const tem = (k) => !e.departamentos.length || e.departamentos.includes(k);
      depBox.replaceChildren(h('div', { class: 'chks' }, ...Object.entries(NOMES_DEP).map(([k, n]) => h('button', { type: 'button', class: 'chk' + (tem(k) ? ' on' : ''), onclick: () => {
        const atual = Object.keys(NOMES_DEP).filter(tem); const prox = atual.includes(k) ? atual.filter((x) => x !== k) : [...atual, k];
        if (!prox.length) return; e.departamentos = prox.length === Object.keys(NOMES_DEP).length ? [] : prox; desenhaDep();
      } }, tem(k) ? '✓ ' + n : n))));
    }
  };
  desenhaDep();
  // ---- perfil fiscal para as análises (Auditoria e SPED): abre ao clicar
  const pf = e.perfil_fiscal;
  // ---- 1.9.0: matriz ou filial (e a matriz vinculada). Obrigações centralizadas só aparecem na matriz.
  const outras = empresas.filter((x) => x.id !== e.id);
  const raiz8 = () => String(e.cnpj || '').slice(0, 8);
  const ehMatrizX = (x) => (x.perfil_fiscal?.estab ? x.perfil_fiscal.estab === 'matriz' : String(x.cnpj).slice(8, 12) === '0001');
  let estabManual = !!pf0().estab;
  function pf0() { return e.perfil_fiscal; }
  if (!e.perfil_fiscal.estab) e.perfil_fiscal.estab = String(e.cnpj || '').length === 14 && e.cnpj.slice(8, 12) !== '0001' ? 'filial' : 'matriz';
  const sugerirMatriz = () => {
    const P = e.perfil_fiscal; if (P.estab !== 'filial' || P.matriz_id || P.sem_matriz) return;
    const cands = outras.filter((x) => ehMatrizX(x) && String(x.cnpj).slice(0, 8) === raiz8());
    if (cands.length === 1) P.matriz_id = cands[0].id;
  };
  sugerirMatriz();
  const estBox = h('div');
  let refazSeg = () => {};
  let buscaMat = '';
  const desenhaEstab = () => {
    const P = e.perfil_fiscal;
    const btns = h('div', { class: 'seg', id: 'emp-estab' }, ...[['matriz', 'Matriz'], ['filial', 'Filial']].map(([v, t]) => h('button', { type: 'button', class: P.estab === v ? 'on' : '', onclick: () => { P.estab = v; estabManual = true; if (v === 'matriz') { delete P.matriz_id; delete P.sem_matriz; } else sugerirMatriz(); desenhaEstab(); } }, t)));
    const partes = [h('div', { class: 'estrow' }, btns, h('small', { class: 'muted' }, P.estab === 'matriz' ? 'Entrega as obrigações centralizadas do grupo: EFD-Contribuições, DCTFWeb, EFD-Reinf, PIS/COFINS, IRPJ/CSLL, ECD, ECF (e DAS no Simples).' : 'A filial não recebe as obrigações centralizadas: elas ficam na matriz.'))];
    if (P.estab === 'filial') {
      const mat = outras.find((x) => x.id === P.matriz_id);
      if (mat) partes.push(h('div', { class: 'matsel' }, h('span', { class: 'chip on' }, `✓ Matriz: ${mat.razao}${mat.estabelecimento ? ' · ' + mat.estabelecimento : ''} · ${fmtCNPJ(mat.cnpj)}`), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { delete P.matriz_id; desenhaEstab(); } }, 'Trocar')));
      else if (P.sem_matriz) partes.push(h('div', { class: 'matsel' }, h('span', { class: 'chip on' }, '✓ Não faço a matriz'), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { delete P.sem_matriz; desenhaEstab(); } }, 'Vincular uma matriz')));
      else {
        const q = buscaMat.trim().toLowerCase(); const qd = q.replace(/\D/g, '');
        const lista = outras.filter((x) => ehMatrizX(x) || String(x.cnpj).slice(0, 8) === raiz8())
          .filter((x) => !q || x.razao.toLowerCase().includes(q) || (x.estabelecimento || '').toLowerCase().includes(q) || (qd.length > 2 && String(x.cnpj).includes(qd)))
          .sort((a, b) => (String(b.cnpj).slice(0, 8) === raiz8()) - (String(a.cnpj).slice(0, 8) === raiz8()) || (ehMatrizX(b) - ehMatrizX(a)) || a.razao.localeCompare(b.razao));
        const lst = h('div', { class: 'matlist' }, ...lista.slice(0, 8).map((x) => h('button', { type: 'button', class: 'matopt', onclick: () => { P.matriz_id = x.id; delete P.sem_matriz; desenhaEstab(); } },
          h('b', null, x.razao), h('small', null, [x.estabelecimento || (ehMatrizX(x) ? 'Matriz' : 'Filial'), fmtCNPJ(x.cnpj), String(x.cnpj).slice(0, 8) === raiz8() ? 'mesmo CNPJ raiz' : ''].filter(Boolean).join(' · ')))),
          lista.length > 8 ? h('small', { class: 'muted' }, `+ ${lista.length - 8}: refine a busca`) : null, !lista.length ? h('small', { class: 'muted' }, 'Nenhuma matriz cadastrada encontrada.') : null);
        const busca = h('input', { class: 'input', id: 'mat-busca', placeholder: 'Buscar a matriz por nome ou CNPJ', value: buscaMat, oninput: (ev) => { buscaMat = ev.target.value; const pos = ev.target.selectionStart; desenhaEstab(); const n = document.getElementById('mat-busca'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } } });
        partes.push(h('div', { class: 'matbox' }, h('label', { class: 'lbl' }, 'Vincular à matriz'), busca, lst,
          h('button', { type: 'button', class: 'btn ghost sm', id: 'sem-matriz', onclick: () => { P.sem_matriz = true; delete P.matriz_id; desenhaEstab(); } }, 'Não faço a matriz')));
      }
      // 1.23.5: filial que funciona como uma matriz (ex.: Galpão) ganha bloco próprio nos relatórios do grupo
      partes.push(h('label', { class: 'destq', id: 'emp-destaque' },
        h('input', { type: 'checkbox', checked: !!P.destaque, onchange: (ev) => { if (ev.target.checked) P.destaque = true; else { delete P.destaque; delete P.destaque_nome; } desenhaEstab(); } }),
        h('span', null, h('b', null, 'Filial em destaque nos relatórios'), h('small', { class: 'muted' }, 'Aparece num bloco próprio, como a matriz, no PIS e COFINS (ex.: Galpão). A guia continua uma só, pela matriz.'))));
      if (P.destaque) partes.push(h('div', { class: 'destqn' }, h('label', { class: 'lbl' }, 'Nome nos relatórios'),
        h('input', { class: 'input', id: 'emp-destaque-nome', value: P.destaque_nome || '', placeholder: e.estabelecimento || 'Ex.: Galpão', oninput: (ev) => { const v = ev.target.value.trim(); if (v) P.destaque_nome = v; else delete P.destaque_nome; } })));
    }
    estBox.replaceChildren(...partes); refazSeg();
  };
  desenhaEstab();
  const cnpjMudou = () => { if (!estabManual && String(e.cnpj).length === 14) { e.perfil_fiscal.estab = e.cnpj.slice(8, 12) === '0001' ? 'matriz' : 'filial'; sugerirMatriz(); desenhaEstab(); } };

  // ---- 1.10.0: certificado digital da empresa (vai direto para o servidor, criptografado)
  const certBox = h('div');
  const desenhaCert = async () => {
    if (novo) { certBox.replaceChildren(); return; }
    const todos = await store.certificados([e.id, e.perfil_fiscal?.matriz_id].filter(Boolean)).catch(() => []);
    const c = todos.find((x) => x.empresa_id === e.id);
    const mat = !c && e.perfil_fiscal?.estab === 'filial' && e.perfil_fiscal?.matriz_id ? empresas.find((x) => x.id === e.perfil_fiscal.matriz_id) : null;
    const cm = mat && String(mat.cnpj).slice(0, 8) === String(e.cnpj).slice(0, 8) ? todos.find((x) => x.empresa_id === mat.id) : null;
    const herdado = cm ? { ...cm, matriz: mat } : null;
    const arq = h('input', { type: 'file', accept: '.pfx,.p12', id: 'cert-arquivo', class: 'input' });
    const senha = h('input', { type: 'password', class: 'input', id: 'cert-senha', placeholder: 'Senha do certificado', autocomplete: 'new-password', onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); env.click(); } } });
    const msg = h('div', { class: 'small muted' });
    // cópia opcional no cofre da Área do Cliente (o arquivo que o escritório entrega ao cliente quando ele pede)
    const cofre = e.escritorio_id && store.cliCertSalvar && store.cliUpload ? h('input', { type: 'checkbox', id: 'cert-cofre', checked: true }) : null;
    const env = h('button', { type: 'button', class: 'btn primary sm', id: 'cert-enviar', onclick: async () => {
      const f = arq.files[0]; if (!f) { msg.textContent = 'Escolha o arquivo .pfx do certificado A1.'; return; }
      if (!senha.value) { msg.textContent = 'Informe a senha do certificado.'; return; }
      env.disabled = true; msg.textContent = 'Enviando e conferindo no servidor…';
      try { const r = await store.enviarCertificado(e.id, new Uint8Array(await f.arrayBuffer()), senha.value);
        if (cofre?.checked) { try { const nome = String(f.name || 'certificado.pfx').replace(/[^\w.\-]+/g, '_'); const arquivo = await store.cliUpload(`${e.escritorio_id}/cofre/${e.id}/${Date.now().toString(36)}-${nome}`, f); await store.cliCertSalvar(e.id, { arquivo, arquivo_nome: f.name, senha: senha.value, validade: String(r.validade || '').slice(0, 10) }); toast('Cópia guardada no cofre da Área do Cliente.'); } catch (er2) { toast('O certificado foi guardado, mas a cópia no cofre falhou: ' + er2.message); } }
        senha.value = ''; toast(`Certificado de ${r.titular || 'empresa'} guardado. Válido até ${String(r.validade).split('-').reverse().join('/')}.`); await store.registrar(e.id, 'geral', 'Certificado digital enviado', { texto: `válido até ${String(r.validade).split('-').reverse().join('/')}` }).catch(() => {}); desenhaCert(); }
      catch (err) { msg.textContent = err.message; env.disabled = false; }
    } }, c ? 'Trocar certificado' : 'Enviar certificado');
    const dias = c ? Math.ceil((new Date(c.validade + 'T23:59:59') - new Date()) / 864e5) : null;
    certBox.replaceChildren(h('div', { class: 'card', id: 'card-certificado' }, h('h3', null, 'Certificado digital'),
      h('div', { class: 'small muted', style: { marginBottom: '10px' } }, 'Certificado A1 (.pfx) da empresa. É enviado uma única vez direto para o servidor e guardado criptografado; o navegador não o guarda. Usado para a Captura de notas.'),
      herdado ? h('div', { class: 'msg info slim', id: 'cert-matriz', style: { marginBottom: '10px' } }, h('b', null, 'Usa o certificado da matriz. '), `${herdado.matriz.razao}${herdado.matriz.estabelecimento ? ' · ' + herdado.matriz.estabelecimento : ''} · válido até ${String(herdado.validade).split('-').reverse().join('/')}. A SEFAZ aceita o certificado da matriz para as filiais com o mesmo CNPJ base. Envie um certificado aqui só se a filial tiver o próprio.`) : null,
      c ? h('div', { class: 'certst' }, h('span', { class: 'pill ' + (dias < 0 ? 'red' : dias <= 30 ? 'amber' : 'green') }, dias < 0 ? 'Vencido' : dias <= 30 ? `Vence em ${dias} dia${dias === 1 ? '' : 's'}` : 'Válido'),
        h('b', null, c.titular || '—'), h('span', { class: 'muted' }, `CNPJ ${fmtCNPJ(c.cnpj)} · válido até ${String(c.validade).split('-').reverse().join('/')} · enviado em ${new Date(c.enviado_em).toLocaleDateString('pt-BR')}`),
        h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => { if (!(await confirmar({ titulo: 'Remover o certificado?', texto: 'A Captura de notas desta empresa para de funcionar até um novo certificado ser enviado.', ok: 'Remover', perigo: true }))) return; try { await store.removerCertificado(e.id); toast('Certificado removido.'); desenhaCert(); } catch (err) { toast(err.message); } } }, 'Remover')) : null,
      h('div', { class: 'certup' }, arq, senha, env),
      cofre ? h('label', { class: 'cert-cofre small' }, cofre, ' Guardar também uma cópia no cofre da Área do Cliente, para enviar ao cliente quando ele pedir') : null, msg));
  };
  desenhaCert();
  // ---- 1.9.0: copiar produtos aprendidos e o segmento de outra empresa do grupo
  const grupo = () => outras.filter((x) => String(x.cnpj).slice(0, 8) === raiz8() || x.id === e.perfil_fiscal.matriz_id || x.perfil_fiscal?.matriz_id === e.id || (e.perfil_fiscal.matriz_id && x.perfil_fiscal?.matriz_id === e.perfil_fiscal.matriz_id));
  const copiaBox = h('div');
  const desenhaCopia = () => {
    const g = grupo(); if (novo || !g.length) { copiaBox.replaceChildren(); return; }
    let origem = g.find((x) => x.id === e.perfil_fiscal.matriz_id) || g[0];
    const sel = h('select', { class: 'input', onchange: (ev) => { origem = g.find((x) => x.id === ev.target.value); } }, ...g.map((x) => h('option', { value: x.id, selected: x === origem }, `${x.razao}${x.estabelecimento ? ' · ' + x.estabelecimento : ''} · ${fmtCNPJ(x.cnpj)}${(x.tipos || []).includes('industria') ? ' · indústria' : ' · loja'}`)));
    const msg = h('div', { class: 'small muted' });
    const btn = h('button', { type: 'button', class: 'btn ghost sm', id: 'btn-copiar', onclick: async () => {
      btn.disabled = true;
      try {
        const indO = (origem.tipos || []).includes('industria'), indD = (e.tipos || []).includes('industria');
        const lst = await store.aprendidos([origem.id]); const meus = new Set((await store.aprendidos([e.id])).map((x) => x.chave));
        // regra de indústria só vai para indústria: insumo e embalagem não existem numa loja
        const copiar = lst.filter((x) => !meus.has(x.chave) && (indD || !['insumo', 'embalagem'].includes(x.classificacao)));
        const pulados = lst.filter((x) => !meus.has(x.chave)).length - copiar.length;
        await store.aprender(e.id, copiar.map((x) => ({ chave: x.chave, classe: x.classificacao, descricao: x.descricao, ncm: x.ncm })));
        if (!e.perfil_fiscal.segmento && origem.perfil_fiscal?.segmento && indO === indD) { e.perfil_fiscal.segmento = origem.perfil_fiscal.segmento; e.perfil_fiscal.respostas = { ...(origem.perfil_fiscal.respostas || {}), ...(e.perfil_fiscal.respostas || {}) }; desenhaSegmento(); }
        await store.registrar(e.id, 'geral', 'Regras e produtos copiados do grupo', { texto: `${copiar.length} produto(s) de ${origem.razao}${origem.estabelecimento ? ' · ' + origem.estabelecimento : ''}` });
        msg.textContent = `${copiar.length} produto${copiar.length === 1 ? '' : 's'} copiado${copiar.length === 1 ? '' : 's'}${pulados ? `; ${pulados} de indústria (insumo/embalagem) não foram copiados, pois esta empresa não é indústria` : ''}. As classificações já existentes foram mantidas.${indO !== indD ? ' O segmento não foi copiado: apenas uma das empresas é indústria.' : ''}`;
        toast('Cópia concluída.');
      } catch (err) { msg.textContent = err.message; }
      btn.disabled = false;
    } }, 'Copiar');
    copiaBox.replaceChildren(h('div', { class: 'card' }, h('h3', null, 'Copiar regras e produtos do grupo'),
      h('div', { class: 'small muted', style: { marginBottom: '10px' } }, 'Importa a classificação dos produtos (revenda, uso e consumo, ativo etc.) e o segmento de outra empresa do grupo. Regras de indústria são copiadas apenas para indústria; as informações já existentes nesta empresa são mantidas.'),
      h('div', { class: 'cprow' }, sel, btn), msg));
  };
  desenhaCopia();
  // ---- 1.8.0: segmento (manuais da Biblioteca fiscal) e as perguntas de cada um
  pf.respostas ||= {};
  const segBox = h('div');
  const desenhaSegmento = () => {
    const sg = segmento(pf.segmento);
    const pergs = pf.segmento ? perguntasDe(pf.segmento).filter((q) => q.id !== 'regime_pc') : [];
    const resp = (q) => q.tipo === 'sim_nao'
      ? h('div', { class: 'seg' }, ...[['sim', 'Sim'], ['nao', 'Não']].map(([v, t]) => h('button', { type: 'button', class: pf.respostas[q.id] === v ? 'on' : '', onclick: () => { pf.respostas[q.id] = v; desenhaSegmento(); } }, t)))
      : h('select', { class: 'input', onchange: (ev) => { pf.respostas[q.id] = ev.target.value; } }, h('option', { value: '' }, 'Não informado'), ...q.opcoes.map(([v, t]) => h('option', { value: v, selected: pf.respostas[q.id] === v }, t)));
    const reg = regimeAgenda(e); const offs = new Set(pf.obrig_off || []); const semMov = { ...(pf.sem_mov || {}) };
    const tp = e.tipos || [];
    const obrig = PRAZOS.filter((p2) => (p2.regimes.includes(reg) || (reg === 'simples' && p2.regimes.includes('simples_icms'))) && !(p2.centralizada && pf.estab === 'filial') && (!p2.soIndustria || tp.includes('industria')) && (!p2.soComercio || tp.includes('comercio')) && (!p2.soServicos || tp.includes('servicos')) && !(p2.naoIndustria && tp.length && tp.every((t) => t === 'industria')) && !(p2.mercadoria && tp.length && tp.every((t) => t === 'servicos')) && !(p2.id === 'iss' && pf.sua) && !(reg === 'mei' && p2.meiSoComEmpregado && pf.mei_empregado !== 'sim'));
    segBox.replaceChildren(...[
      h('div', { class: 'grid3' }, campo('Segmento', h('select', { class: 'input', id: 'emp-segmento', onchange: (ev) => { pf.segmento = ev.target.value; desenhaSegmento(); } }, h('option', { value: '' }, 'Escolha o segmento'),
        ...GRUPOS_SEG.map((g) => { const og = document.createElement('optgroup'); og.label = g; SEGMENTOS.filter((x) => x.grupo === g).forEach((x) => og.append(h('option', { value: x.id, selected: pf.segmento === x.id }, x.nome))); return og; }))),
        sg ? h('div', { class: 'segres', style: { gridColumn: 'span 2' } }, h('small', null, sg.generico ? '' : 'Pelo manual: '), sg.resumo[0]) : h('div', { class: 'small muted', style: { gridColumn: 'span 2', alignSelf: 'center' } }, 'O segmento aplica as regras do manual em todo o sistema: classificação das entradas, Auditoria, apuração, SPED Contribuições e Compras.')),
      pergs.length ? h('div', { class: 'pergs' }, ...pergs.map((q) => h('div', { class: 'perg' }, h('div', null, h('b', null, q.texto), q.ajuda ? h('small', null, q.ajuda) : null), resp(q)))) : null,
      reg === 'mei' ? h('div', { class: 'perg' }, h('div', null, h('b', null, 'O MEI tem empregado?'), h('small', null, 'Sem empregado, o MEI não entrega a DCTFWeb (IN RFB 2.237/2024). Com empregado, ela entra no calendário.')),
        h('div', { class: 'seg', id: 'emp-mei-empregado' }, ...[['sim', 'Sim'], ['nao', 'Não']].map(([v, t]) => h('button', { type: 'button', class: (pf.mei_empregado || 'nao') === v ? 'on' : '', onclick: () => { pf.mei_empregado = v; desenhaSegmento(); } }, t)))) : null,
      reg === 'outro' ? h('div', { class: 'small muted', style: { margin: '6px 0' } }, 'Regime “Outro”: o apura. não coloca obrigações automáticas no calendário. Cadastre as que valem para esta empresa em Atividades.') : null,
      Object.keys(semMov).length ? h('div', { class: 'msg slim', id: 'emp-semmov' }, h('span', null, 'Escondidas por estar sem movimento: '),
        ...Object.entries(semMov).map(([id, desde]) => h('button', { type: 'button', class: 'chip on', title: 'Voltar a mostrar no calendário', onclick: () => { delete semMov[id]; pf.sem_mov = semMov; desenhaSegmento(); } }, `${(PRAZOS.find((x) => x.id === id) || { nome: id }).nome} · desde ${desde.slice(5, 7)}/${desde.slice(0, 4)} · reativar`))) : null,
      h('div', { class: 'obrigs' }, h('small', null, 'Obrigações que entram no calendário (clique para tirar as que não se aplicam):'),
        h('div', { class: 'chips' }, ...obrig.map((o) => h('button', { type: 'button', class: 'chip' + (offs.has(o.id) ? ' off' : ' on'), title: o.base, onclick: () => { if (offs.has(o.id)) offs.delete(o.id); else offs.add(o.id); pf.obrig_off = [...offs]; desenhaSegmento(); } }, (offs.has(o.id) ? '' : '✓ ') + o.nome))))].filter(Boolean));
  };
  desenhaSegmento(); refazSeg = desenhaSegmento;
  if (!pf.pis_cofins) pf.pis_cofins = /simples|\bmei\b/i.test(e.regime) ? 'simples' : /real/i.test(e.regime) ? 'nao_cumulativo' : 'cumulativo';
  // município (feriados e alvará) e alvará / taxa de funcionamento anual
  e.perfil_fiscal ||= {};
  const cidadeIn = h('input', { class: 'input', id: 'emp-cidade', value: e.perfil_fiscal.cidade || '', placeholder: 'Ex.: João Pessoa', oninput: (ev) => { e.perfil_fiscal.cidade = ev.target.value; desenhaAlvara(); } });
  const alvBox = h('div', { class: 'alvbox' });
  function desenhaAlvara() {
    const a = e.perfil_fiscal.alvara || {}; const sug = alvaraConhecido(e.uf, e.perfil_fiscal.cidade);
    const set = (k, v) => { e.perfil_fiscal.alvara = { ...(e.perfil_fiscal.alvara || {}), [k]: v }; };
    alvBox.replaceChildren(h('div', { class: 'grid4' },
      campo('Alvará · taxa anual (nome)', h('input', { class: 'input', id: 'emp-alv-nome', value: a.nome || '', placeholder: 'Ex.: TFF, TLL, alvará de funcionamento', oninput: (ev) => set('nome', ev.target.value) }), true),
      campo('Vence no dia', h('input', { class: 'input', id: 'emp-alv-dia', type: 'number', min: 1, max: 31, value: a.dia || '', oninput: (ev) => set('dia', Number(ev.target.value) || '') }), true),
      campo('do mês', h('select', { class: 'input', id: 'emp-alv-mes', onchange: (ev) => set('mes', Number(ev.target.value) || '') }, h('option', { value: '' }, '—'), ...['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'].map((t, i) => h('option', { value: i + 1, selected: Number(a.mes) === i + 1 }, t))), true),
      h('div', { class: 'field', style: { alignSelf: 'end' } }, sug ? h('button', { type: 'button', class: 'btn ghost sm', id: 'emp-alv-sug', title: sug.obs, onclick: () => { e.perfil_fiscal.alvara = { nome: sug.nome, dia: sug.dia, mes: sug.mes, obs: sug.obs }; desenhaAlvara(); } }, `Usar o prazo de ${e.perfil_fiscal.cidade}`) : h('small', { class: 'muted' }, 'Entra no calendário da empresa e na agenda do cliente, todo ano.'))),
      sug && a.mes === sug.mes && a.dia === sug.dia ? h('div', { class: 'small muted' }, sug.obs) : null);
  }
  desenhaAlvara();
  const pfIn = (k, ph) => h('input', { class: 'input', value: pf[k] || '', placeholder: ph, oninput: (ev) => { pf[k] = ev.target.value; } });
  const pfSel = (k, ops) => h('select', { class: 'input', onchange: (ev) => { pf[k] = ev.target.value; } }, ...ops.map(([v, t]) => h('option', { value: v, selected: (pf[k] || '') === v }, t)));
  const pfCorpo = h('div', { class: 'pfcorpo' },
    h('div', { class: 'grid3' },
      campo('CNAEs secundários', pfIn('cnaes_sec', 'ex.: 4711-3/02, 5611-2/01'), true),
      campo('PIS/COFINS', pfSel('pis_cofins', [['cumulativo', 'Cumulativo (Lucro Presumido)'], ['nao_cumulativo', 'Não cumulativo (Lucro Real)'], ['simples', 'Simples Nacional']])),
      campo('Destaca ICMS nas transferências?', pfSel('destaca_transf', [['', 'Não informado'], ['sim', 'Sim, destaca'], ['nao', 'Não destaca']]))),
    h('div', { class: 'grid3' },
      campo('Vende produtos monofásicos (PIS/COFINS)', pfIn('monofasicos', 'ex.: bebidas frias, combustível, cosméticos'), true),
      campo('Vende produtos com ICMS-ST', pfIn('st_vende', 'ex.: bebidas, peças, materiais de construção'), true),
      campo('Contribuinte do IPI', pfSel('ipi', [['', 'Pelo tipo de atividade'], ['sim', 'Sim'], ['nao', 'Não']]))),
    h('div', { class: 'grid3' },
      campo('Emite para consumidor final (NFC-e)', pfSel('nfce', [['', 'Não informado'], ['sim', 'Sim'], ['nao', 'Não']])),
      campo('UFs com que mais opera', pfIn('ufs', 'ex.: PB, PE, SP'), true),
      campo('Observações para as análises', pfIn('obs', 'o que a auditoria precisa saber'), true)));
  const pfAberto = { v: false };
  const pfCab = h('button', { type: 'button', class: 'pfcab', onclick: () => { pfAberto.v = !pfAberto.v; pfCab.classList.toggle('aberto', pfAberto.v); pfWrap.classList.toggle('aberto', pfAberto.v); } },
    h('span', null, h('b', null, 'Perfil fiscal para análises'), h('small', null, 'Melhora a Auditoria e o SPED: CNAEs, PIS/COFINS, transferências, monofásicos e ST')), h('span', { class: 'seta' }, '›'));
  const pfWrap = h('div', { class: 'subgrp pfwrap' }, h('div', { class: 'subin' }, pfCorpo));

  return h('form', { onsubmit: salvar, novalidate: true },
    h('div', { class: 'head' },
      h('div', null, h('h1', null, novo ? 'Cadastrar empresa' : 'Cadastro da empresa'), h('div', { class: 'sub' }, novo ? 'Os dados ficam visíveis só para você.' : `${e.razao} · ${e.estabelecimento || ''}`)),
      h('div', { style: { display: 'flex', gap: '8px' } }, h('button', { type: 'button', class: 'btn ghost', id: 'btn-cartao', title: 'PDF do Comprovante de Inscrição e de Situação Cadastral', onclick: () => cartaoInp.click() }, 'Importar Cartão CNPJ'), cartaoInp,
        aoCancelar ? h('button', { type: 'button', class: 'btn ghost', onclick: aoCancelar }, 'Cancelar') : null, btnSalvar)),
    erroGeral, cartaoMsg,
    h('div', { class: 'card' }, h('h3', null, 'Identificação'),
      h('div', { class: 'grid3' }, campo('Razão social', razaoIn), campo('Estabelecimento', estIn, true),
        h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'CNPJ'), cnpjIn, erroCnpj)),
      escritorios.length ? h('div', { class: 'grid3' }, campo('Escritório', (() => { const s = h('select', { class: 'input', onchange: (ev) => { e.escritorio_id = ev.target.value || null; } }, h('option', { value: '' }, 'Geral (sem escritório)'), ...escritorios.map((x) => h('option', { value: x.id }, x.nome))); s.value = e.escritorio_id || ''; return s; })(), true)) : null,
      h('div', { class: 'grid4' }, campo('Inscrição estadual', inp('ie', ''), true), campo('CNAE principal', cnaeIn, true), campo('UF', ufSel), campo('Regime de apuração', regSel)),
      h('div', { class: 'grid3' }, campo('Município', cidadeIn, true), h('label', { class: 'chkline', style: { gridColumn: 'span 2', alignSelf: 'end' } }, h('input', { type: 'checkbox', id: 'emp-sua', checked: !!e.perfil_fiscal.sua, onchange: (ev) => { e.perfil_fiscal.sua = ev.target.checked; refazSeg?.(); } }), h('span', null, 'Sociedade de advogados / Sociedade Unipessoal de Advocacia (registro na OAB, ISS fixo por profissional)'))),
      alvBox),
    h('div', { class: 'card' }, h('h3', null, 'Matriz ou filial'), estBox),
    h('div', { class: 'card' }, h('h3', null, 'Perfil de atividade'),
      h('div', { class: 'field' }, h('label', { class: 'lbl' }, 'Tipo de atividade'), tiposBox,
        perfilAjuda),
      campo('Sobre a empresa — ajuda o sistema a separar insumo, uso e consumo, imobilizado e revenda', sobreTa),
      perfilCampos),
    h('div', { class: 'card' }, h('h3', null, 'Segmento e manual fiscal'), segBox),
    h('div', { class: 'card' }, h('h3', null, 'Departamentos'), h('div', { class: 'small muted', style: { marginBottom: '10px' } }, novo ? 'Onde esta empresa vai aparecer.' : 'Em quais departamentos esta empresa aparece.'), depBox),
    h('div', { class: 'card pfcard' }, pfCab, pfWrap),
    certBox,
    copiaBox,
    h('div', { class: 'card' }, h('h3', null, 'Parâmetros'),
      h('div', { class: 'grid3' },
        h('div', { style: { border: '1px solid var(--line)', borderRadius: '10px', padding: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } },
          h('div', null, h('b', { style: { fontSize: '12px' } }, 'Regime especial (TARE, FAIN…)'), h('div', { class: 'small muted' }, novo ? 'Depois de cadastrar, importe o termo em Empresa › Regime especial' : `${(regimes || []).length} termo(s) cadastrado(s)`)),
          !novo && abrirRegime ? h('button', { type: 'button', class: 'btn ghost sm', onclick: abrirRegime }, 'Abrir') : null),
        h('div', { style: { border: '1px solid var(--line)', borderRadius: '10px', padding: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } },
          h('div', null, h('b', { style: { fontSize: '12px' } }, 'Crédito do imobilizado'), h('div', { class: 'small muted' }, 'Padrão da empresa · a lei prevê CIAP 1/48')), seg),
        h('div', { style: { border: '1px solid var(--line)', borderRadius: '10px', padding: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' } },
          h('div', null, h('b', { style: { fontSize: '12px' } }, 'Vencimento do ISS retido'), h('div', { class: 'small muted' }, 'Dia do mês seguinte, conforme a lei do município')),
          h('input', { class: 'input num', style: { width: '80px' }, type: 'number', min: '1', max: '31', placeholder: 'dia', value: e.iss_dia ?? '', oninput: (ev) => { const v = parseInt(ev.target.value, 10); e.iss_dia = v >= 1 && v <= 31 ? v : null; } })))),
    !novo && aoExcluir ? h('div', { style: { marginTop: '22px', display: 'flex', justifyContent: 'flex-end' } }, h('button', { type: 'button', class: 'btn danger', onclick: excluir }, 'Excluir empresa')) : null,
  );
}
