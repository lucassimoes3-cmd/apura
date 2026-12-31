// apura. — Captura de notas: download apenas pelo certificado digital (NF-e de entrada, CT-e tomados e NFS-e
// do padrão nacional), guarda por 40 dias, gera o PDF no padrão oficial e confronta com SPED, Fronteira e retenções.
import { h, icon, toast, fmtMoeda, fmtCNPJ, fmtData, compLonga, compBarra, confirmar, janelaFechavel } from '../ui.js';
import { lerXmlNFe, lerZip } from '../fiscal/leitura.js';
import { lerXmlNfse } from '../fiscal/nfse.js';
import { varrerNota } from '../fiscal/retencoes.js';
import { documentoDe } from '../fiscal/danfe.js';
import { baixar, zipArquivos } from '../fiscal/xlsx.js';
import { imprimir } from './fronteira.js';

export const DIAS_GUARDA = 40;
const TIPOS = { nfe: 'NF-e de entrada', cte: 'CT-e tomados', nfse_prest: 'NFS-e prestadas', nfse_tom: 'NFS-e tomadas', saida: 'Saídas anexadas' };
const CURTO = { nfe: 'NF-e', cte: 'CT-e', nfse_prest: 'NFS-e prest.', nfse_tom: 'NFS-e tom.', saida: 'Saídas' };
const ST = { modo: 'todas', sel: new Set(), busca: '', nfe: true, cte: true, nfsePrest: true, nfseTom: true, rodando: false, log: [], aberta: null, aba: {}, abertos: new Set() };
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const diasPara = (d) => Math.round((new Date(String(d).slice(0, 10) + 'T12:00:00') - new Date(hojeIso() + 'T12:00:00')) / 864e5);
const dDoc = (s) => (s ? s.split('-').reverse().join('/') : '');

/** certificado que vale para a empresa: o próprio ou, se for filial ligada à matriz com o mesmo CNPJ base, o da matriz */
export function certEfetivo(certs, emp, empresas = []) {
  const own = certs.find((c) => c.empresa_id === emp.id); if (own) return own;
  const mid = emp.perfil_fiscal?.matriz_id; if (!mid) return null;
  const m = empresas.find((x) => x.id === mid); if (!m || String(m.cnpj).slice(0, 8) !== String(emp.cnpj).slice(0, 8)) return null;
  const c = certs.find((x) => x.empresa_id === mid); return c ? { ...c, herdado: true, matriz: m } : null;
}
export const idsComMatriz = (lista) => [...new Set(lista.flatMap((e) => [e.id, e.perfil_fiscal?.matriz_id].filter(Boolean)))];

/** XMLs capturados de uma empresa na competência (para alimentar os módulos sem importar) */
export async function xmlsCapturados(store, empresaId, comp, tipos) {
  const l = (await store.capturadas([empresaId], { competencia: comp }).catch(() => [])).filter((n) => tipos.includes(n.tipo) && n.situacao === 'completa' && (tipos.includes('saida') || n.integrado_em));
  const out = [];
  for (const n of l) { const x = await store.xmlCapturado(n.id).catch(() => null); if (x) out.push(new File([x], `${n.tipo}-${n.numero || n.chave}.xml`, { type: 'text/xml' })); }
  return out;
}
/** botão "Usar notas capturadas (N)" para as telas de importação dos módulos */
export function botaoCapturadas({ S, emp, comp, tipos, receber, rotulo = 'Usar notas capturadas' }) {
  const b = h('button', { class: 'btn ghost sm hide', type: 'button', id: 'usar-capturadas', onclick: async (ev) => {
    ev.stopPropagation(); b.disabled = true; b.textContent = 'Carregando as notas…';
    try { const fs = await xmlsCapturados(S.store, emp.id, comp, tipos); if (!fs.length) { toast('Nenhuma nota completa capturada nesta competência.'); return; } await receber(fs); }
    finally { b.disabled = false; b.replaceChildren(icon('baixar', 14), ` ${rotulo}`); }
  } });
  // 1.29: só as notas que o Monitoramento integrou ao Fiscal (as saídas anexadas pelo usuário valem direto)
  const espera = h('small', { class: 'muted hide', id: 'cap-aguardando' });
  S.store.capturadas([emp.id], { competencia: comp }).then((l) => {
    const ok = (x) => tipos.includes(x.tipo) && x.situacao === 'completa'; const integ = (x) => x.tipo === 'saida' || !!x.integrado_em;
    const n = l.filter((x) => ok(x) && integ(x)).length; const fora = l.filter((x) => ok(x) && !integ(x)).length;
    if (n) { b.replaceChildren(icon('baixar', 14), ` ${rotulo} (${n})`); b.classList.remove('hide'); }
    if (fora) { espera.textContent = `${fora} nota(s) capturada(s) aguardando “Integrar com o Fiscal” no Monitoramento`; espera.classList.remove('hide'); }
  }).catch(() => {});
  return h('span', { class: 'capusar' }, b, espera);
}

export async function viewCaptura({ S, cabecalho, abrirEmpresa, seletorComp }) {
  const store = S.store;
  const emps = S.empresas;
  const ids = emps.map((e) => e.id);
  const raiz = h('div', { class: 'vin' });
  let certs = [], cfg = [], notas = [], estados = [];
  const carregar = async () => {
    [certs, cfg, notas, estados] = await Promise.all([store.certificados(idsComMatriz(emps)).catch(() => []), store.capturaConfig(ids).catch(() => []), store.capturadas(ids, { competencia: S.comp }).catch((e) => { toast(e.message); return []; }), store.capturaEstado(ids).catch(() => [])]);
  };
  const certDe = (id) => { const e = emps.find((x) => x.id === id); return e ? certEfetivo(certs, e, S.todasEmpresas || S.empresas) : null; };
  const autoDe = (id) => !!cfg.find((c) => c.empresa_id === id)?.auto;
  const nomeEmp = (e) => (e.estabelecimento ? `${e.razao} · ${e.estabelecimento}` : e.razao);
  const statusCert = (id) => { const c = certDe(id); if (!c) return ['Sem certificado', 'gray']; const d = diasPara(c.validade); return d < 0 ? ['Certificado vencido', 'red'] : d <= 30 ? [`${c.herdado ? 'Certificado da matriz vence' : 'Vence'} em ${d} dia${d === 1 ? '' : 's'}`, 'amber'] : [`${c.herdado ? 'Certificado da matriz' : 'Certificado'} até ${dDoc(c.validade)}`, 'green']; };

  // ---------------------------------------------------------------- topo: o que baixar
  function cartaoOpcoes() {
    const chip = (k, t, desc) => h('button', { type: 'button', class: 'capchip' + (ST[k] ? ' on' : ''), id: 'cap-' + k, onclick: () => { ST[k] = !ST[k]; desenha(); } }, h('b', null, (ST[k] ? '✓ ' : '') + t), desc ? h('small', null, desc) : null);
    return h('div', { class: 'capops' },
      h('div', { class: 'capop' }, h('div', { class: 'capt' }, icon('doc', 16), h('b', null, 'Baixar NF-e')), h('div', { class: 'capchips' }, chip('nfe', 'Entradas', 'pelo certificado'),
        h('button', { type: 'button', class: 'capchip aviso', onclick: () => document.getElementById('cap-caixas')?.scrollIntoView({ behavior: 'smooth' }) }, h('b', null, 'Saídas'), h('small', null, 'anexe o .zip na empresa')))),
      h('div', { class: 'capop' }, h('div', { class: 'capt' }, icon('front', 16), h('b', null, 'Baixar CT-e')), h('div', { class: 'capchips' }, chip('cte', 'Tomados', 'os que podem gerar crédito'))),
      h('div', { class: 'capop' }, h('div', { class: 'capt' }, icon('nfse', 16), h('b', null, 'Baixar NFS-e')), h('div', { class: 'capchips' }, chip('nfsePrest', 'Prestador'), chip('nfseTom', 'Tomador'))));
  }

  // ---------------------------------------------------------------- empresas: todas ou escolher
  // empresa com filiais: o nome é o título e matriz/filiais ficam embaixo, no mesmo nível
  const ehMatrizE = (e) => (e.perfil_fiscal?.estab ? e.perfil_fiscal.estab !== 'filial' : e.cnpj.slice(8, 12) === '0001');
  const rotEst = (e) => (ehMatrizE(e) ? 'Matriz' : `Filial ${e.cnpj.slice(8, 12)}`);
  const base8 = (e) => e.cnpj.slice(0, 8);
  const emGrupo = (e) => emps.filter((x) => base8(x) === base8(e)).length > 1;
  const agrupado = (lst) => {
    const m = new Map(); for (const e of lst) { const k = base8(e); if (!m.has(k)) m.set(k, []); m.get(k).push(e); }
    return [...m.values()].map((membros) => { membros.sort((a, b) => ehMatrizE(b) - ehMatrizE(a) || a.cnpj.localeCompare(b.cnpj)); return { razao: membros[0].razao, membros }; }).sort((a, b) => a.razao.localeCompare(b.razao));
  };
  function cartaoEmpresas() {
    const seg = h('div', { class: 'seg', id: 'cap-modo' }, h('button', { type: 'button', class: ST.modo === 'todas' ? 'on' : '', onclick: () => { ST.modo = 'todas'; desenha(); } }, 'Todas as empresas'),
      h('button', { type: 'button', class: ST.modo === 'escolher' ? 'on' : '', onclick: () => { ST.modo = 'escolher'; desenha(); } }, 'Escolher empresas'));
    const comCert = emps.filter((e) => certDe(e.id) && diasPara(certDe(e.id).validade) >= 0).length;
    const q = ST.busca.trim().toLowerCase(); const qd = q.replace(/\D/g, '');
    const lista = emps.filter((e) => !q || nomeEmp(e).toLowerCase().includes(q) || (qd.length > 2 && e.cnpj.includes(qd)));
    const linha = (e) => {
      const [txt, cor] = statusCert(e.id); const marc = ST.modo === 'todas' || ST.sel.has(e.id);
      return h('div', { class: 'caprow' + (marc ? ' on' : '') },
        ST.modo === 'escolher' ? h('input', { type: 'checkbox', checked: ST.sel.has(e.id), onchange: (ev) => { if (ev.target.checked) ST.sel.add(e.id); else ST.sel.delete(e.id); desenha(); } }) : h('span'),
        emGrupo(e) ? h('div', { class: 'capn est' }, h('b', null, `• ${rotEst(e)}`, h('span', { class: 'muted', style: { fontWeight: 400 } }, ` · CNPJ ${fmtCNPJ(e.cnpj)}`))) : h('div', { class: 'capn' }, h('b', null, nomeEmp(e)), h('small', null, fmtCNPJ(e.cnpj))),
        h('span', { class: 'pill ' + cor }, txt),
        h('label', { class: 'capauto', title: 'Captura automática toda madrugada' }, h('input', { type: 'checkbox', checked: autoDe(e.id), disabled: !certDe(e.id), onchange: async (ev) => {
          try { await store.salvarCapturaConfig(e.id, ev.target.checked); const c = cfg.find((x) => x.empresa_id === e.id); if (c) c.auto = ev.target.checked; else cfg.push({ empresa_id: e.id, auto: ev.target.checked }); toast(ev.target.checked ? 'Captura automática ligada: toda madrugada.' : 'Captura automática desligada.'); }
          catch (err) { ev.target.checked = !ev.target.checked; toast(err.message); }
        } }), h('span', null, 'Automática')),
        h('button', { class: 'btn ghost sm', title: certDe(e.id) ? 'Trocar certificado' : 'Cadastrar certificado', onclick: () => abrirEmpresa(e.id, 'config') }, icon('cert', 14)));
    };
    return h('div', { class: 'card capemp' },
      h('div', { class: 'caph' }, h('h3', null, 'Empresas'), seg, h('small', { class: 'muted' }, `${comCert} de ${emps.length} com certificado válido`)),
      h('input', { class: 'input', id: 'cap-busca', placeholder: 'Buscar empresa ou CNPJ', value: ST.busca, oninput: (ev) => { ST.busca = ev.target.value; const pos = ev.target.selectionStart; desenha(); const n = document.getElementById('cap-busca'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } } }),
      h('div', { class: 'caplist' }, ...agrupado(lista).flatMap((g) => {
        if (g.membros.length === 1) return g.membros.map(linha);
        // grupo (matriz e filiais): fecha e abre como na lista de Empresas; com busca, fica aberto
        const k = base8(g.membros[0]); const aberto = ST.abertos.has(k) || !!q;
        const vencidos = g.membros.filter((e) => { const c = certDe(e.id); return c && diasPara(c.validade) < 0; }).length; const semC = g.membros.filter((e) => !certDe(e.id)).length;
        const marcados = g.membros.filter((x) => ST.sel.has(x.id)).length;
        const alterna = () => { if (ST.abertos.has(k)) ST.abertos.delete(k); else ST.abertos.add(k); desenha(); };
        return [h('div', { class: 'capgrp', role: 'button', tabindex: '0', 'aria-expanded': String(aberto), onclick: (ev) => { if (!ev.target.closest('a')) alterna(); }, onkeydown: (ev) => { if (ev.key === 'Enter') alterna(); } },
          h('b', null, h('span', { class: 'gseta' + (aberto ? ' on' : '') }, '▸'), ' ', g.razao, h('span', { class: 'muted', style: { fontWeight: 400 } }, ` · ${g.membros.length} estabelecimentos${ST.modo === 'escolher' && marcados ? ` · ${marcados} marcado(s)` : ''}`)),
          h('span', { class: 'capgrp-d' }, vencidos ? h('span', { class: 'pill red' }, `${vencidos} certificado(s) vencido(s)`) : null, semC ? h('span', { class: 'pill gray' }, `${semC} sem certificado`) : null,
            ST.modo === 'escolher' ? h('a', { class: 'small', onclick: () => { const todos = g.membros.every((x) => ST.sel.has(x.id)); for (const x of g.membros) { if (todos) ST.sel.delete(x.id); else ST.sel.add(x.id); } desenha(); } }, g.membros.every((x) => ST.sel.has(x.id)) ? 'Desmarcar todos' : 'Marcar todos') : null)),
          ...(aberto ? g.membros.map(linha) : [])];
      }), !lista.length ? h('div', { class: 'small muted', style: { padding: '10px' } }, 'Nenhuma empresa encontrada.') : null),
      h('small', { class: 'muted' }, 'Automática: a captura roda sozinha toda madrugada (entre 2h e 5h) para as empresas marcadas. De manhã, o painel mostra o que chegou.'));
  }

  // ---------------------------------------------------------------- capturar agora
  async function capturarAgora() {
    if (ST.rodando) return;
    const alvo = (ST.modo === 'todas' ? emps : emps.filter((e) => ST.sel.has(e.id)));
    const servicos = [ST.nfe ? 'nfe' : null, ST.cte ? 'cte' : null, ST.nfsePrest || ST.nfseTom ? 'nfse' : null].filter(Boolean);
    if (!alvo.length) { toast('Escolha ao menos uma empresa.'); return; }
    if (!servicos.length) { toast('Marque o que deseja baixar.'); return; }
    const comCert = alvo.filter((e) => certDe(e.id) && diasPara(certDe(e.id).validade) >= 0);
    const sem = alvo.filter((e) => !comCert.includes(e));
    ST.rodando = true; ST.log = sem.map((e) => ({ emp: e, msg: certDe(e.id) ? 'Certificado vencido: não capturada.' : 'Sem certificado: não capturada.', cor: 'gray' }));
    let feitas = 0; desenha();
    for (const e of comCert) {
      ST.atual = nomeEmp(e); ST.prog = feitas / comCert.length; desenha();
      try {
        const r = await store.capturar(e.id, servicos, (i) => { if (i > 1) { ST.atual = `${nomeEmp(e)} · parte ${i}`; desenha(); } });
        const c = r.conta || {}; const partes = [c.nfe ? `${c.nfe} NF-e` : '', c.cte ? `${c.cte} CT-e` : '', c.nfse_prest || c.nfse_tom ? `${(c.nfse_prest || 0) + (c.nfse_tom || 0)} NFS-e` : '', c.canceladas ? `${c.canceladas} cancelada(s)` : ''].filter(Boolean);
        const falhas = r.falhas || []; const todas = falhas.length && falhas.length >= (r.servicos || servicos).length;
        ST.log.push({ emp: e, linhas: [partes.length ? partes.join(' · ') : todas ? '' : 'Nenhuma nota nova', ...(r.mensagens || [])].filter(Boolean), cor: todas ? 'red' : falhas.length ? 'amber' : partes.length ? 'green' : 'blue' });
      } catch (err) { ST.log.push({ emp: e, msg: err.message, cor: 'red' }); }
      feitas++;
    }
    ST.rodando = false; ST.atual = ''; ST.prog = 1;
    await carregar();
    agendarNovaTentativa(comCert, servicos);
    desenha();
    const erros = ST.log.filter((l) => l.cor === 'red').length; const parciais = ST.log.filter((l) => l.cor === 'amber').length; const ok = comCert.length - erros - parciais;
    const pl = (n) => `${n} empresa${n === 1 ? '' : 's'}`;
    toast(erros || parciais ? [ok ? `Captura concluída em ${pl(ok)}` : '', parciais ? `parcial em ${pl(parciais)}` : '', erros ? `com erro em ${pl(erros)}` : ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : `Captura concluída em ${pl(comCert.length)}.`);
  }

  // quando a SEFAZ manda esperar (fila em dia ou limite atingido), tenta de novo sozinho na hora certa, com a tela aberta
  function agendarNovaTentativa(lista, servicos) {
    if (ST.retry) { clearTimeout(ST.retry.t); ST.retry = null; }
    const sv = servicos.filter((x) => x === 'nfe' || x === 'cte'); if (!sv.length) return;
    const agora = Date.now();
    const proxs = estados.filter((x) => lista.some((e) => e.id === x.empresa_id) && sv.includes(x.servico) && x.prox && new Date(x.prox).getTime() > agora && new Date(x.prox).getTime() - agora < 3 * 3600e3);
    if (!proxs.length) return;
    const quando = Math.max(...proxs.map((x) => new Date(x.prox).getTime())) + 60e3;
    const ids = [...new Set(proxs.map((x) => x.empresa_id))];
    const t = setTimeout(() => { if (!raiz.isConnected || ST.rodando) return; ST.retry = null; ST.modo = 'escolher'; ST.sel = new Set(ids); ST.nfe = sv.includes('nfe'); ST.cte = sv.includes('cte'); ST.nfsePrest = false; ST.nfseTom = false; capturarAgora(); }, quando - agora);
    ST.retry = { t, hora: new Date(quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) };
  }

  // ---------------------------------------------------------------- busca pela chave (não depende da fila da SEFAZ)
  async function buscarChaves(e) {
    const ja = new Set(notas.filter((n) => n.empresa_id === e.id && n.situacao === 'completa').map((n) => n.chave));
    const fontes = { sped: [], fronteira: [] };
    const txt = await store.lerArquivo(e.id, 'sped', S.comp).catch(() => null);
    if (txt) for (const l of new TextDecoder('latin1').decode(txt).split(/\r?\n/)) { const f = l.split('|'); if (f[1] === 'C100' && f[2] === '0' && f[3] === '1' && f[5] === '55' && /^\d{44}$/.test(f[9] || '')) fontes.sped.push(f[9]); }
    const fats = await store.faturas(e.id, S.comp + '-01').catch(() => []);
    for (const a of fats) for (const n of a.dados?.notas || []) if (/^\d{44}$/.test(n.chave || '') && n.chave.slice(20, 22) === '55') fontes.fronteira.push(n.chave);
    const area = h('textarea', { class: 'input', id: 'chv-lista', rows: 4, placeholder: 'Cole aqui chaves de NF-e (44 dígitos), uma por linha ou separadas por espaço' });
    const usa = { sped: h('input', { type: 'checkbox', checked: fontes.sped.length > 0, disabled: !fontes.sped.length }), fronteira: h('input', { type: 'checkbox', checked: fontes.fronteira.length > 0, disabled: !fontes.fronteira.length }) };
    const conta = (l) => { const u = [...new Set(l)]; return { total: u.length, faltam: u.filter((c) => !ja.has(c)).length }; };
    const linhaF = (k, rot, vazio) => { const c = conta(fontes[k]); return h('label', { class: 'chvf' }, usa[k], h('div', null, h('b', null, rot), h('small', null, fontes[k].length ? `${c.total} chave(s) de NF-e de entrada · ${c.faltam} ainda não capturada(s)` : vazio))); };
    const prog = h('div', { class: 'small muted', id: 'chv-prog' });
    const resultado = h('div', { id: 'chv-res' });
    const ir = h('button', { class: 'btn primary', id: 'chv-buscar', onclick: async () => {
      const lista = [...new Set([...(usa.sped.checked ? fontes.sped : []), ...(usa.fronteira.checked ? fontes.fronteira : []), ...(area.value.match(/\d{44}/g) || [])])].filter((c) => !ja.has(c));
      if (!lista.length) { prog.textContent = 'Nenhuma chave nova para buscar: as notas já estão capturadas.'; return; }
      ir.disabled = true;
      try {
        const r = await store.buscarPorChave(e.id, lista, (feitas, total) => { prog.textContent = `Buscando na SEFAZ… ${feitas} de ${total}`; });
        prog.textContent = '';
        resultado.replaceChildren(h('div', { class: 'cfks' },
          h('div', { class: 'cfk ok' }, h('small', null, 'XML completo'), h('b', null, String(r.completas.length))),
          h('div', { class: 'cfk at' }, h('small', null, 'Aguardando o XML (Ciência enviada)'), h('b', null, String(r.resumos.length))),
          h('div', { class: 'cfk' }, h('small', null, 'Não encontradas / de outro estabelecimento'), h('b', null, String(r.naoAchou.length + r.fora.length)))),
          ...(r.parou ? [h('div', { class: 'msg warn slim' }, r.parou + ` Faltaram ${r.restantes.length} chave(s); clique em Buscar de novo depois desse horário.`)] : []),
          ...(r.naoAchou.length ? [h('details', { class: 'tcdet' }, h('summary', null, 'Ver as não encontradas'), h('ul', null, ...r.naoAchou.slice(0, 60).map((x) => h('li', null, `${x.chave} · ${x.motivo}`))))] : []));
        await carregar(); desenha();
      } catch (err) { prog.textContent = err.message; }
      ir.disabled = false;
    } }, 'Buscar na SEFAZ');
    const ov = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === ov) ov.remove(); } }, h('div', { class: 'modal cfmodal', id: 'cap-chaves' },
      h('div', { class: 'cf-cab' }, h('div', null, h('h3', null, 'Buscar NF-e pela chave'), h('small', null, nomeEmp(e))), h('span', { class: 'cf-comp' }, compLonga(S.comp))),
      h('p', { class: 'small muted' }, 'Pede cada nota direto à SEFAZ, sem depender da fila. Serve para as notas que outro sistema já baixou. A SEFAZ guarda as NF-e por cerca de 3 meses. CT-e não tem busca por chave.'),
      linhaF('sped', 'SPED Fiscal da competência', 'Importe o SPED Fiscal desta competência no módulo SPED Fiscal.'),
      linhaF('fronteira', 'Faturas do Fronteira da competência', 'Nenhuma fatura do Fronteira nesta competência.'),
      h('div', { style: { margin: '10px 0' } }, h('b', { class: 'small' }, 'Outras chaves'), area), prog, resultado,
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => ov.remove() }, 'Fechar'), ir)));
    document.body.appendChild(janelaFechavel(ov, () => ov.remove(), { fora: false }));
  }

  // ---------------------------------------------------------------- testar conexão (não grava nada)
  async function testarConexao() {
    if (ST.rodando) return;
    const alvo = (ST.modo === 'todas' ? emps : emps.filter((e) => ST.sel.has(e.id))).find((e) => certDe(e.id) && diasPara(certDe(e.id).validade) >= 0);
    if (!alvo) { toast('Escolha uma empresa com certificado válido para testar.'); return; }
    const corpo = h('div', { class: 'tcbody' }, h('div', { class: 'prog' }, h('i', { style: { width: '35%' } })), h('small', { class: 'muted' }, 'Testando os servidores da SEFAZ e da NFS-e… pode levar até 1 minuto.'));
    const ov = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === ov) ov.remove(); } }, h('div', { class: 'modal tcmodal', id: 'cap-teste' }, h('h3', null, 'Testar conexão · ' + nomeEmp(alvo)), h('p', { class: 'muted' }, 'Tenta falar com cada servidor sem e com o certificado. Não baixa nem grava notas e não envia eventos.'), corpo,
      h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => ov.remove() }, 'Fechar'))));
    document.body.appendChild(janelaFechavel(ov, () => ov.remove(), { fora: false }));
    let r;
    try { r = await store.testarConexao(alvo.id); } catch (err) { corpo.replaceChildren(h('div', { class: 'msg err' }, err.message)); return; }
    const cel = (x) => x.ok ? h('span', { class: 'pill green' }, `Conectou (${x.status})`) : h('span', { class: 'pill red', title: x.erro }, 'Recusou');
    const linhas = r.testes.map((t) => h('tr', null, h('td', null, t.nome), h('td', null, cel(t.sem)), h('td', null, cel(t.com))));
    const det = r.testes.flatMap((t) => [t.sem, t.com].filter((x) => !x.ok).map((x, i) => h('li', null, h('b', null, t.nome + (i === 0 && !t.sem.ok ? ' · sem certificado' : ' · com certificado') + ': '), x.erro)));
    const semFalha = r.testes.every((t) => t.sem.ok && t.com.ok);
    const bloqueioRede = r.testes.every((t) => !t.sem.ok);
    const soCert = !bloqueioRede && r.testes.some((t) => t.sem.ok && !t.com.ok);
    const nfseOk = r.testes.some((t) => /NFS-e/.test(t.nome) && t.com.ok);
    const leitura = nfseOk ? h('div', { class: 'msg ok' }, 'A NFS-e conecta pelo Supabase. NF-e e CT-e usam o Netlify (abaixo).')
      : h('div', { class: 'msg warn' }, 'A NFS-e não conectou pelo Supabase. Mande este print para ajuste.');
    // segundo caminho: função do Netlify (Node/OpenSSL) para NF-e e CT-e
    const caixaN = h('div', { class: 'tcnet', id: 'cap-teste-netlify' }, h('div', { class: 'cfh' }, 'Pelo Netlify (NF-e e CT-e)'), h('small', { class: 'muted' }, 'Testando…'));
    (async () => {
      let n; try { n = await store.testarSefazNetlify(alvo.id); } catch (err) { caixaN.replaceChildren(h('div', { class: 'cfh' }, 'Pelo Netlify (NF-e e CT-e)'), h('div', { class: 'msg err' }, err.message)); return; }
      const ln = n.testes.map((t) => h('tr', null, h('td', null, t.nome), h('td', null, cel(t.sem)), h('td', null, cel(t.com))));
      const dn = n.testes.flatMap((t) => [['sem certificado', t.sem], ['com certificado', t.com]].map(([q, x]) => h('li', null, h('b', null, `${t.nome} · ${q}: `), x.ok ? `conectou (${x.status}) · ${x.tls || ''} ${x.cifra || ''}${x.motivo ? ' · ' + x.motivo : ''}` : x.erro)));
      const tudo = n.testes.every((t) => t.sem.ok && t.com.ok); const nada = n.testes.every((t) => !t.sem.ok);
      caixaN.replaceChildren(h('div', { class: 'cfh' }, 'Pelo Netlify (NF-e e CT-e)'),
        h('p', { class: 'tcorig' }, `Servidor: ${n.regiao || 'região não informada'}${n.pais ? ` · ${n.cidade ? n.cidade + ', ' : ''}${n.pais}` : ''}${n.ip ? ` · IP ${n.ip}` : ''}`),
        h('table', { class: 'tbl tctab' }, h('thead', null, h('tr', null, h('th', null, 'Servidor'), h('th', null, 'Sem certificado'), h('th', null, 'Com certificado'))), h('tbody', null, ...ln)),
        tudo ? h('div', { class: 'msg ok' }, 'Pelo Netlify, a SEFAZ aceitou a conexão. A captura de NF-e e CT-e usa este caminho.')
          : nada ? h('div', { class: 'msg warn' }, 'Pelo Netlify a SEFAZ também recusou, mesmo sem certificado. Mande este print para ajuste.')
          : h('div', { class: 'msg warn' }, 'Pelo Netlify, parte das conexões funcionou. Mande este print para ajuste.'),
        h('details', { class: 'tcdet', open: true }, h('summary', null, 'Detalhes técnicos (Netlify)'), h('ul', null, ...dn)));
    })();
    corpo.replaceChildren(
      h('div', { class: 'cfh' }, 'Pelo Supabase'),
      h('p', { class: 'tcorig' }, `Servidor do apura.: ${r.regiao || 'região não informada'}${r.pais ? ` · ${r.cidade ? r.cidade + ', ' : ''}${r.pais}` : ''}${r.ip ? ` · IP ${r.ip}` : ''}`),
      h('table', { class: 'tbl tctab' }, h('thead', null, h('tr', null, h('th', null, 'Servidor'), h('th', null, 'Sem certificado'), h('th', null, 'Com certificado'))), h('tbody', null, ...linhas)),
      leitura, ...(det.length ? [h('details', { class: 'tcdet' }, h('summary', null, 'Detalhes técnicos'), h('ul', null, ...det))] : []), caixaN);
  }

  function abrirNfse(e) { S.nfseAuto = e.id; abrirEmpresa(e.id, 'nfse'); }

  // ---------------------------------------------------------------- caixas por empresa (competência)
  function caixas() {
    const porEmp = new Map(); for (const n of notas) { if (!porEmp.has(n.empresa_id)) porEmp.set(n.empresa_id, []); porEmp.get(n.empresa_id).push(n); }
    const lst = emps.filter((e) => porEmp.has(e.id) || (ST.modo === 'escolher' && ST.sel.has(e.id)) || estados.some((x) => x.empresa_id === e.id));
    if (!lst.length) return h('div', { class: 'vazio2' }, icon('baixar', 28), h('b', null, `Nenhuma nota capturada em ${compLonga(S.comp)}.`), h('p', null, 'Escolha as empresas, marque o que baixar e clique em Capturar agora.'));
    return h('div', { class: 'capcx' }, ...lst.map((e, i) => caixa(e, porEmp.get(e.id) || [], i)));
  }
  function caixa(e, ns, i) {
    const cont = (t) => ns.filter((n) => n.tipo === t && n.situacao !== 'cancelada').length;
    const canc = ns.filter((n) => n.situacao === 'cancelada').length;
    const exp = ns.length ? Math.min(...ns.map((n) => diasPara(n.expira_em))) : null;
    const aberta = ST.aberta === e.id;
    const inpZip = h('input', { type: 'file', accept: '.zip,.xml', multiple: true, style: { display: 'none' }, onchange: (ev) => anexarSaidas(e, ev.target.files) });
    return h('div', { class: 'capbox', style: { animationDelay: (i * 50) + 'ms' } },
      h('div', { class: 'capbh' },
        h('div', { class: 'capn' }, h('b', null, nomeEmp(e)), h('small', null, fmtCNPJ(e.cnpj))),
        h('div', { class: 'capcnt' }, ...Object.keys(TIPOS).filter((t) => cont(t)).map((t) => h('span', { class: 'chip on' }, `${CURTO[t]} ${cont(t)}`)), canc ? h('span', { class: 'chip red' }, `Canceladas ${canc}`) : null),
        exp !== null ? h('span', { class: 'pill ' + (exp <= 5 ? 'red' : exp <= 10 ? 'amber' : 'blue'), title: `Os XMLs desta competência são apagados em ${exp} dia(s)` }, `faltam ${Math.max(0, exp)} dia${exp === 1 ? '' : 's'}`) : null,
        h('div', { class: 'capba' },
          pendInt(ns) ? h('button', { class: 'btn primary sm', id: 'cap-integrar-' + i, title: 'Leva as notas desta competência para o Fiscal (Fronteira, SPED, NFS-e e Auditoria)', onclick: () => integrar([e]) }, `Integrar com o Fiscal (${pendInt(ns)})`) : ns.length ? h('span', { class: 'pill green', title: 'Todas as notas desta competência já estão no Fiscal' }, '✓ No Fiscal') : null,
          ns.length ? h('button', { class: 'btn ghost sm', onclick: () => { ST.aberta = aberta ? null : e.id; desenha(); } }, aberta ? 'Fechar' : 'Ver notas') : null,
          ns.length ? h('button', { class: 'btn ghost sm', onclick: () => confronto(e, ns) }, 'Confrontar') : null,
          ns.length ? h('button', { class: 'btn ghost sm', onclick: () => baixarZip(e, ns) }, icon('baixar', 14), '.zip') : null,
          ns.some((n) => (n.tipo === 'nfse_tom' || n.tipo === 'nfse_prest') && n.situacao === 'completa') ? h('button', { class: 'btn ghost sm', title: 'Abre o módulo NFS-e já com estas notas e a verificação de retenções', onclick: () => abrirNfse(e) }, 'Importar para o módulo NFS-e') : null,
          h('button', { class: 'btn ghost sm', onclick: () => inpZip.click() }, 'Anexar saídas'), inpZip,
          certDe(e.id) ? h('button', { class: 'btn ghost sm', title: 'Pede as NF-e direto à SEFAZ pela chave (SPED, Fronteira ou lista)', onclick: () => buscarChaves(e) }, 'Buscar pela chave') : null,
          certDe(e.id) ? h('button', { class: 'btn ghost sm', title: 'Volta o controle do que já foi baixado e busca tudo de novo (sem duplicar)', onclick: () => baixarDeNovo(e) }, '↺ Baixar de novo') : null,
          ns.length ? h('button', { class: 'btn ghost sm perigo', onclick: () => descartar(e) }, 'Descartar agora') : null)),
      ultimaResposta(e), aberta ? tabelaNotas(e, ns) : null);
  }
  function ultimaResposta(e) {
    const NOME = { nfe: 'NF-e', cte: 'CT-e', nfse: 'NFS-e' };
    const es = estados.filter((x) => x.empresa_id === e.id && x.resultado);
    if (!es.length) return null;
    return h('div', { class: 'capult' }, h('b', null, 'Última resposta da SEFAZ'), ...es.sort((a, b) => String(a.servico).localeCompare(b.servico)).map((x) => h('div', null, h('span', { class: 'muted' }, `${NOME[x.servico] || x.servico} · ${x.ultima ? new Date(x.ultima).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''} · `), String(x.resultado).replace(/^(NF-e|CT-e|NFS-e): /, ''))));
  }
  function tabelaNotas(e, ns) {
    const tipos = Object.keys(TIPOS).filter((t) => ns.some((n) => n.tipo === t));
    const aba = ST.aba[e.id] && tipos.includes(ST.aba[e.id]) ? ST.aba[e.id] : tipos[0];
    const l = ns.filter((n) => n.tipo === aba);
    const total = l.filter((n) => n.situacao !== 'cancelada').reduce((t, n) => t + Number(n.valor || 0), 0);
    return h('div', { class: 'capnotas' },
      h('div', { class: 'abas' }, ...tipos.map((t) => h('button', { class: t === aba ? 'on' : '', onclick: () => { ST.aba[e.id] = t; desenha(); } }, `${TIPOS[t]} (${ns.filter((n) => n.tipo === t).length})`))),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Número'), h('th', null, aba === 'nfse_prest' ? 'Tomador' : 'Emitente'), h('th', null, 'UF'), h('th', null, 'Emissão'), h('th', { class: 'r' }, 'Valor'), h('th', null, 'Situação'), h('th'))),
        h('tbody', null, ...l.map((n) => h('tr', { class: n.situacao === 'cancelada' ? 'cancel' : '' },
          h('td', { class: 'num' }, n.numero || '—'), h('td', null, h('b', null, n.emit_nome || '—'), h('small', { class: 'muted', style: { display: 'block' } }, fmtCNPJ(aba === 'nfse_prest' ? n.dest_cnpj : n.emit_cnpj))),
          h('td', null, n.emit_uf || ''), h('td', null, fmtData(n.emissao)), h('td', { class: 'r num' }, fmtMoeda(Number(n.valor || 0))),
          h('td', null, h('span', { class: 'pill ' + ({ completa: 'green', resumo: 'amber', cancelada: 'red', denegada: 'red' }[n.situacao] || 'gray') }, { completa: 'XML completo', resumo: 'Resumo (aguardando XML)', cancelada: 'Cancelada', denegada: 'Denegada' }[n.situacao] || n.situacao),
            n.nao_reconhecida ? h('span', { class: 'pill red', style: { marginLeft: '6px' } }, 'Não reconhecida') : null),
          h('td', { class: 'r nowrap' },
            n.situacao === 'completa' || n.tipo === 'saida' ? h('button', { class: 'btn ghost sm', title: 'Baixar o XML', onclick: () => baixarXml(n) }, 'XML') : null,
            n.situacao === 'completa' || n.tipo === 'saida' ? h('button', { class: 'btn ghost sm', title: 'PDF no padrão oficial', onclick: () => pdf(n) }, 'PDF') : null,
            n.tipo === 'nfe' && !n.nao_reconhecida ? h('button', { class: 'btn ghost sm', title: 'Registrar que a empresa não reconhece esta operação', onclick: () => naoReconheco(e, n) }, 'Não reconheço') : null))))),
      h('div', { class: 'small muted', style: { marginTop: '8px' } }, `${l.length} nota(s) · ${fmtMoeda(total)} (sem as canceladas)`));
  }

  async function baixarXml(n) { const x = await store.xmlCapturado(n.id); if (!x) return toast('XML não disponível (modo demonstração ou nota só com resumo).'); baixar(new Blob([x], { type: 'text/xml' }), `${n.chave}.xml`); }
  async function pdf(n) {
    const x = await store.xmlCapturado(n.id); if (!x) return toast('XML não disponível (modo demonstração ou nota só com resumo).');
    const titulo = `${CURTO[n.tipo] || 'Nota'} ${n.numero} - ${n.emit_nome}`;
    try { if (/<(?:\w+:)?infNFSe\b/.test(x)) { const [{ danfseOficial }, { imprimirSozinho }] = await Promise.all([import('../fiscal/danfseOficial.js'), import('./clienteServicos.js')]); imprimirSozinho(await danfseOficial(x), titulo); return; }
      imprimir(documentoDe(x), titulo, { semMarca: true }); } catch (err) { toast(err.message); }
  }
  async function baixarZip(e, ns) {
    const l = ns.filter((n) => n.situacao === 'completa' || n.tipo === 'saida'); const arqs = [];
    for (const n of l) { const x = await store.xmlCapturado(n.id).catch(() => null); if (x) arqs.push([`${CURTO[n.tipo].replace(/\W+/g, '_')}/${n.chave}.xml`, x]); }
    if (!arqs.length) return toast('Nenhum XML completo para baixar.');
    baixar(zipArquivos(arqs), `XMLs ${compBarra(S.comp).replace('/', '-')} ${e.razao.slice(0, 30)}.zip`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
  }
  async function baixarDeNovo(e, semPerguntar = false) {
    if (!semPerguntar && !(await confirmar({ titulo: 'Baixar tudo de novo?', texto: `O apura. volta ao começo e busca de novo as notas de ${nomeEmp(e)}: as NFS-e que o portal nacional tiver e as NF-e e CT-e que a SEFAZ ainda guarda (cerca de 3 meses). Nada é duplicado. A SEFAZ não gosta de recomeço repetido na NF-e e no CT-e, por isso eles só podem recomeçar uma vez por hora.`, ok: 'Baixar de novo' }))) return false;
    try {
      const r = await store.reiniciarCaptura(e.id, ['nfe', 'cte', 'nfse']);
      const esp = Object.entries(r?.aguardar || {}).map(([s2, t]) => `${s2 === 'nfe' ? 'NF-e' : 'CT-e'} só depois das ${new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);
      toast('Pronto: na próxima captura as notas vêm de novo.' + (esp.length ? ` (${esp.join('; ')})` : ''));
      if (!semPerguntar) { ST.modo = 'escolher'; ST.sel = new Set([e.id]); await carregar(); desenha(); }
      return true;
    } catch (err) { toast(err.message); return false; }
  }
  async function descartar(e) {
    if (!(await confirmar({ titulo: 'Descartar os XMLs agora?', texto: `As notas capturadas de ${nomeEmp(e)} em ${compLonga(S.comp)} serão apagadas do apura. Baixe o .zip antes, se precisar. Esta ação não pode ser desfeita.`, ok: 'Descartar', perigo: true }))) return;
    await store.descartarCapturadas(e.id, S.comp); await store.registrar(e.id, 'geral', 'XMLs capturados descartados', { texto: compLonga(S.comp) }).catch(() => {});
    toast('XMLs descartados.');
    if (certDe(e.id) && await confirmar({ titulo: 'Poder baixar estas notas de novo?', texto: 'Se quiser trazer as notas de volta numa próxima captura, o apura. volta o controle do que já foi baixado para o começo. Se não, elas só voltam usando “Baixar de novo”.', ok: 'Sim, poder baixar de novo', cancelar: 'Não' })) await baixarDeNovo(e, true);
    await carregar(); desenha();
  }
  async function anexarSaidas(e, files) {
    const lidas = [];
    for (const f of [...files]) {
      try {
        const b = new Uint8Array(await f.arrayBuffer());
        const itens = /\.zip$/i.test(f.name) ? (await lerZip(b)).filter((z) => /\.xml$/i.test(z.nome)).map((z) => [z.nome, new TextDecoder('utf-8').decode(z.bytes)]) : [[f.name, new TextDecoder('utf-8').decode(b)]];
        for (const [nome, x] of itens) { try { const n = lerXmlNFe(x, nome); if (n.emit.cnpj !== e.cnpj) continue; lidas.push({ chave: n.chave, numero: n.numero, emit_cnpj: n.emit.cnpj, emit_nome: n.emit.nome, emit_uf: n.emit.uf, dest_cnpj: n.dest.cnpj, emissao: n.emissao, competencia: n.emissao.slice(0, 7), valor: n.totais.vNF, situacao: n.cStat && n.cStat !== '100' ? (['101', '135', '155'].includes(n.cStat) ? 'cancelada' : 'completa') : 'completa', xml: x }); } catch { /* não é NF-e */ } }
      } catch (err) { toast(`${f.name}: ${err.message}`); }
    }
    if (!lidas.length) return toast(`Nenhuma nota de saída de ${fmtCNPJ(e.cnpj)} encontrada nos arquivos.`);
    try { const n = await store.importarSaidas(e.id, lidas); toast(`${n} nota(s) de saída anexada(s).`); await carregar(); desenha(); } catch (err) { toast(err.message); }
  }
  async function naoReconheco(e, n) {
    const just = h('textarea', { class: 'input', rows: 3, placeholder: 'Ex.: A empresa não realizou esta compra e não conhece o fornecedor.', maxlength: 255 });
    const ov = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === ov) ov.remove(); } }, h('div', { class: 'modal' }, h('h3', null, 'Operação não realizada'),
      h('p', null, `Registra na SEFAZ que ${nomeEmp(e)} não reconhece a NF-e ${n.numero} de ${n.emit_nome} (${fmtMoeda(Number(n.valor || 0))}). Use quando a empresa não fez esta compra.`), just,
      h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: () => ov.remove() }, 'Cancelar'),
        h('button', { class: 'btn ghost', onclick: async () => { ov.remove(); await store.marcarNaoReconhecida(n.id, true); await carregar(); desenha(); toast('Marcada como não reconhecida (sem enviar à SEFAZ).'); } }, 'Só marcar no apura.'),
        h('button', { class: 'btn danger', onclick: async () => {
          const j = just.value.trim(); if (j.length < 15) { toast('Escreva a justificativa (mínimo de 15 caracteres).'); return; }
          ov.remove();
          try { const r = await store.manifestarNota(e.id, n.chave, 210240, j); if (!r.ok) throw new Error(`${r.cStat} ${r.xMotivo}`); await store.marcarNaoReconhecida(n.id, true); await store.registrar(e.id, 'geral', 'Operação não realizada registrada na SEFAZ', { texto: `NF-e ${n.numero} · ${n.emit_nome} · ${j}` }).catch(() => {}); toast('Registrado na SEFAZ: Operação não realizada.'); }
          catch (err) { toast('A SEFAZ não aceitou: ' + err.message); }
          await carregar(); desenha();
        } }, 'Registrar na SEFAZ'))));
    document.body.appendChild(janelaFechavel(ov, () => ov.remove(), { fora: false }));
  }

  // ---------------------------------------------------------------- confronto
  async function confronto(e, ns) {
    // cada conferência vira uma linha: { titulo, desc, st: 'ok'|'atencao'|'falta'|'erro', selo, itens, colunas, oque, acao }
    const secs = [];
    const ativas = ns.filter((n) => n.situacao !== 'cancelada');
    const ir = (mod) => () => { ov.remove(); if (mod === 'nfse') S.nfseAuto = e.id; abrirEmpresa(e.id, mod); };
    const col = { num: ['Nota', (n) => `${CURTO[n.tipo] || ''} ${n.numero || ''}`.trim()], emit: ['Emitente', (n) => n.emit_nome || n.emit || ''], data: ['Data', (n) => (n.emissao ? fmtData(n.emissao) : '')], valor: ['Valor', (n) => fmtMoeda(Number(n.valor || 0)), 'r'] };
    const padrao = [col.num, col.emit, col.data, col.valor];
    // SEFAZ × SPED Fiscal
    const txt = await store.lerArquivo(e.id, 'sped', S.comp).catch(() => null);
    if (!txt) secs.push({ titulo: 'SEFAZ × SPED Fiscal', desc: 'Confere se toda nota capturada foi escriturada no SPED', st: 'falta', selo: 'Falta o SPED', acao: ['Importar SPED', ir('sped')] });
    else {
      const linhas = new TextDecoder('latin1').decode(txt).split(/\r?\n/);
      const c100 = new Map(); const d100 = new Set();
      for (const l of linhas) { const f = l.split('|'); if (f[1] === 'C100' && f[9]) c100.set(f[9], f); if (f[1] === 'D100' && f[10]) d100.add(f[10]); }
      const foraSped = ativas.filter((n) => n.tipo === 'nfe' && !c100.has(n.chave));
      const cancNoSped = ns.filter((n) => n.situacao === 'cancelada' && c100.has(n.chave) && !['02', '03'].includes(c100.get(n.chave)[6]));
      const cteFora = ativas.filter((n) => n.tipo === 'cte' && !d100.has(n.chave));
      secs.push(foraSped.length ? { titulo: 'NF-e de entrada fora do SPED', desc: 'A nota existe na SEFAZ para a empresa, mas não está escriturada', st: 'erro', selo: `${foraSped.length} fora do SPED`, itens: foraSped, colunas: padrao, oque: 'Confira a entrada e escriture a nota. Nota não escriturada pode ser vista como omissão de entrada.', acao: ['Abrir o SPED Fiscal', ir('sped')] }
        : { titulo: 'NF-e de entrada × SPED Fiscal', desc: 'Todas as NF-e de entrada capturadas estão escrituradas', st: 'ok' });
      if (cancNoSped.length) secs.push({ titulo: 'Nota cancelada escriturada como normal', desc: 'A SEFAZ informa o cancelamento, mas no SPED a nota está como regular', st: 'erro', selo: `${cancNoSped.length} para corrigir`, itens: cancNoSped, colunas: padrao, oque: 'Escriture como cancelada (COD_SIT 02) ou retire a nota do SPED.', acao: ['Abrir o SPED Fiscal', ir('sped')] });
      else secs.push({ titulo: 'Canceladas × SPED Fiscal', desc: 'Nenhuma nota cancelada escriturada como normal', st: 'ok' });
      secs.push(cteFora.length ? { titulo: 'CT-e tomado fora do SPED', desc: 'Frete contratado pela empresa e não escriturado no D100', st: 'atencao', selo: `${cteFora.length} para conferir`, itens: cteFora, colunas: padrao, oque: 'Escriture o CT-e. Se o frete for tributado, pode haver crédito de ICMS.', acao: ['Abrir o SPED Fiscal', ir('sped')] }
        : { titulo: 'CT-e tomados × SPED Fiscal', desc: 'Todos os CT-e tomados estão escriturados', st: 'ok' });
    }
    // SEFAZ × Fronteira
    const fats = await store.faturas(e.id, S.comp + '-01').catch(() => []);
    const notasFat = fats.flatMap((a) => Object.values(a.dados?.concluidos || {}).flatMap((c) => c.notas || []));
    if (!fats.length) secs.push({ titulo: 'SEFAZ × Fronteira', desc: 'Confere as interestaduais capturadas com a fatura da SEFAZ-PB', st: 'falta', selo: 'Sem fatura no mês', acao: ['Abrir o Fronteira', ir('fronteira')] });
    else {
      const naFat = (n) => notasFat.some((x) => String(x.numero) === String(Number(n.numero)) && (!x.cnpj || x.cnpj === n.emit_cnpj));
      const inter = ativas.filter((n) => n.tipo === 'nfe' && n.emit_uf && n.emit_uf !== (e.uf || 'PB') && !naFat(n));
      const cancFat = ns.filter((n) => n.situacao === 'cancelada' && naFat(n));
      if (!inter.length && !cancFat.length) secs.push({ titulo: 'SEFAZ × Fronteira', desc: 'Todas as interestaduais estão na fatura e nenhuma cancelada foi cobrada', st: 'ok' });
      if (inter.length) secs.push({ titulo: 'Interestaduais fora da fatura', desc: 'Notas de outro estado capturadas que não aparecem na cobrança da Fronteira', st: 'atencao', selo: `${inter.length} para conferir`, itens: inter, colunas: [col.num, col.emit, ['UF', (n) => n.emit_uf || ''], col.data, col.valor], oque: 'Podem ter Fronteira ainda não cobrada. Confira na próxima fatura ou no ATF.', acao: ['Abrir o Fronteira', ir('fronteira')] });
      if (cancFat.length) secs.push({ titulo: 'Nota cancelada cobrada na fatura', desc: 'A SEFAZ informa o cancelamento, mas a nota está na cobrança', st: 'erro', selo: `${cancFat.length} para revisão`, itens: cancFat, colunas: padrao, oque: 'Peça a revisão da fatura: nota cancelada não deve ser cobrada.', acao: ['Abrir o Fronteira', ir('fronteira')] });
    }
    // NFS-e tomadas × retenções
    const toms = ativas.filter((n) => n.tipo === 'nfse_tom').slice(0, 60);
    if (toms.length) {
      const semRet = [];
      for (const n of toms) { const x = await store.xmlCapturado(n.id).catch(() => null); if (!x) continue; try { const nf = lerXmlNfse(x, n.chave); const v = varrerNota(nf, { emp: e }); if (v.length) semRet.push({ ...n, falta: v }); } catch { /* segue */ } }
      secs.push(semRet.length ? { titulo: 'NFS-e tomadas sem retenção', desc: 'Serviços que costumam ter retenção na fonte, mas a nota veio sem', st: 'atencao', selo: `${semRet.length} para conferir`, itens: semRet,
        colunas: [col.num, ['Prestador', (n) => n.emit_nome || ''], col.data, col.valor, ['Retenção esperada', (n) => n.falta.map((r) => `${r.trib} ${fmtMoeda(r.valor)}`).join(' · '), 'r']],
        oque: 'Confirme com o prestador. O que for retido vai para a EFD-Reinf. Os valores são referência (ex.: PIS/COFINS/CSLL 4,65%, IRRF conforme o serviço).', acao: ['Importar para o módulo NFS-e', ir('nfse')] }
        : { titulo: 'NFS-e tomadas × retenções', desc: 'Nenhuma NFS-e tomada sem a retenção esperada', st: 'ok' });
    }
    // não reconhecidas
    const nr = ns.filter((n) => n.nao_reconhecida);
    if (nr.length) secs.push({ titulo: 'Notas não reconhecidas', desc: 'Marcadas como "Não reconheço" (evento de operação não realizada)', st: 'erro', selo: `${nr.length}`, itens: nr, colunas: padrao, oque: 'Acompanhe: se a nota não for cancelada pelo emitente, guarde a comprovação.' });

    // ---- tela
    const tot = { ok: secs.filter((x) => x.st === 'ok').length, atencao: secs.filter((x) => x.st === 'atencao' || x.st === 'erro').reduce((t, x) => t + (x.itens?.length || 0), 0), falta: secs.filter((x) => x.st === 'falta').length };
    const ICO = { ok: 'check', atencao: 'alerta', erro: 'alerta', falta: 'upload' };
    const kpi = (cls, rot, val) => h('div', { class: 'cfk ' + cls }, h('small', null, rot), h('b', null, val));
    const linha = (x) => h('div', { class: 'cfs cfs-' + x.st },
      h('div', { class: 'cfs-top' }, h('span', { class: 'cfs-ic' }, x.st === 'ok' ? '✓' : x.st === 'falta' ? '○' : '!'),
        h('div', { class: 'cfs-tx' }, h('b', null, x.titulo), h('small', null, x.desc)),
        x.st === 'ok' ? h('span', { class: 'pill green' }, 'Tudo certo') : x.st === 'falta' ? (x.acao ? h('button', { class: 'btn sm', onclick: x.acao[1] }, x.acao[0]) : h('span', { class: 'pill gray' }, x.selo)) : h('span', { class: 'pill ' + (x.st === 'erro' ? 'red' : 'amber') }, x.selo)),
      ...(x.itens?.length ? [h('div', { class: 'cfs-tab' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ...x.colunas.map((c) => h('th', { class: c[2] || '' }, c[0])))),
        h('tbody', null, ...x.itens.slice(0, 50).map((n) => h('tr', null, ...x.colunas.map((c) => h('td', { class: c[2] || '' }, c[1](n)))))),
        ...(x.itens.length > 50 ? [h('caption', null, `+ ${x.itens.length - 50} nota(s); baixe o .zip para ver todas`)] : []))),
        h('div', { class: 'cfs-pe' }, h('small', null, h('b', null, 'O que fazer: '), x.oque), x.acao ? h('button', { class: 'btn sm', onclick: x.acao[1] }, x.acao[0]) : null)] : []));
    void ICO;
    const ordem = { erro: 0, atencao: 1, falta: 2, ok: 3 };
    const ov = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === ov) ov.remove(); } }, h('div', { class: 'modal cfmodal', id: 'cap-confronto' },
      h('div', { class: 'cf-cab' }, h('div', null, h('h3', null, 'Confronto das notas capturadas'), h('small', null, nomeEmp(e))), h('span', { class: 'cf-comp' }, compLonga(S.comp))),
      h('div', { class: 'cfks' }, kpi('ok', 'Tudo certo', String(tot.ok)), kpi('at', 'Para conferir', `${tot.atencao} nota${tot.atencao === 1 ? '' : 's'}`), kpi('fa', 'Falta arquivo', String(tot.falta))),
      ...secs.sort((a, b) => ordem[a.st] - ordem[b.st]).map(linha),
      h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => ov.remove() }, 'Fechar'))));
    document.body.appendChild(janelaFechavel(ov, () => ov.remove(), { fora: false }));
  }

  // 1.29: integrar com o Fiscal — as notas só aparecem nos módulos do Fiscal depois disso
  const pendInt = (ns) => ns.filter((n) => !n.integrado_em && n.tipo !== 'saida' && n.situacao !== 'cancelada').length;
  async function integrar(lista) {
    let tot = 0;
    try { for (const e of lista) tot += await store.integrarCapturadas(e.id, S.comp); } catch (err) { toast(err.message); return; }
    await carregar(); desenha();
    toast(tot ? `${tot} nota${tot === 1 ? '' : 's'} integrada${tot === 1 ? '' : 's'} com o Fiscal.` : 'Nada a integrar.');
  }

  // ---------------------------------------------------------------- tela
  function desenha() {
    const btn = h('button', { class: 'btn primary', id: 'cap-capturar', disabled: ST.rodando, onclick: capturarAgora }, icon('baixar', 16), ST.rodando ? ' Capturando…' : ' Capturar agora');
    const retry = ST.retry && !ST.rodando ? h('div', { class: 'capretry', id: 'cap-retry' }, `Nova tentativa automática às ${ST.retry.hora}, quando a SEFAZ libera. Deixe esta tela aberta (de madrugada, a captura automática também tenta).`, h('button', { class: 'btn ghost sm', onclick: () => { clearTimeout(ST.retry.t); ST.retry = null; desenha(); } }, 'Cancelar')) : null;
    const linhaLog = (x) => h('div', { class: 'capl' }, h('span', { class: 'pill ' + x.cor }, x.cor === 'red' ? 'Erro' : x.cor === 'amber' ? 'Parcial' : x.cor === 'gray' ? 'Ignorada' : 'OK'), h('b', null, nomeEmp(x.emp)), h('div', { class: 'capll' }, ...(x.linhas || [x.msg]).map((t) => h('div', null, t))));
    const prog = ST.rodando || ST.log.length ? h('div', { class: 'card caplog', id: 'cap-log' },
      ST.rodando ? h('div', null, h('div', { class: 'prog' }, h('i', { style: { width: Math.round((ST.prog || 0) * 100) + '%' } })), h('small', { class: 'muted' }, `Capturando: ${ST.atual}… (a SEFAZ entrega em lotes; pode levar alguns minutos)`)) : null,
      ...ST.log.map(linhaLog), retry) : null;
    raiz.replaceChildren(
      cabecalho('Captura de notas', 'Download apenas pelo certificado', [seletorComp ? seletorComp() : null]),
      h('div', { class: 'msg info capav' }, h('div', null, h('b', null, 'A captura traz as notas de entrada do período '), '(NF-e e CT-e tomados) e as NFS-e do padrão nacional. Para as ', h('b', null, 'saídas'), ', baixe o .zip no ATF da SEFAZ-PB ou no emissor e use ', h('b', null, '“Anexar saídas”'), ' na empresa.'),
        h('div', { style: { marginTop: '6px' } }, `Os XMLs ficam aqui por ${DIAS_GUARDA} dias: baixe o .zip da competência para guardar. A guarda legal dos XMLs (5 anos) é da empresa.`),
        h('div', { style: { marginTop: '6px' } }, h('b', null, 'Integrar com o Fiscal: '), 'depois de conferir, leve as notas para o Fiscal. Só então elas aparecem no Fronteira, no SPED, na NFS-e e na Auditoria.')),
      cartaoOpcoes(), cartaoEmpresas(),
      h('div', { class: 'capgo' }, btn, h('button', { class: 'btn', id: 'cap-testar', disabled: ST.rodando, onclick: testarConexao }, 'Testar conexão'), h('small', { class: 'muted' }, ST.modo === 'todas' ? `${emps.length} empresa${emps.length === 1 ? '' : 's'}` : `${ST.sel.size} empresa${ST.sel.size === 1 ? ' escolhida' : 's escolhidas'}`)), ...(prog ? [prog] : []),
      h('div', { class: 'caph2', id: 'cap-caixas' }, h('h3', null, `Notas capturadas · ${compLonga(S.comp)}`),
        (() => { const comPend = emps.filter((e) => pendInt(notas.filter((n) => n.empresa_id === e.id))); const tot = comPend.reduce((t, e) => t + pendInt(notas.filter((n) => n.empresa_id === e.id)), 0);
          return tot ? h('button', { class: 'btn primary sm', id: 'cap-integrar-todas', onclick: () => integrar(comPend) }, `Integrar todas com o Fiscal (${tot})`) : null; })()), caixas());
  }
  await carregar();
  desenha();
  return raiz;
}

/** cartão para o Resumo da empresa: última captura, novas e "Capturar agora" só desta empresa */
export function cartaoCapturaEmpresa({ S, emp, irEsc }) {
  const box = h('div', { class: 'card capres' }, h('small', { class: 'muted' }, 'Captura de notas…'));
  Promise.all([S.store.certificados(idsComMatriz([emp])).catch(() => []), S.store.capturadas([emp.id], { competencia: S.comp }).catch(() => []), S.store.capturaEstado([emp.id]).catch(() => [])]).then(([c, ns, es]) => {
    const cert = certEfetivo(c, emp, S.todasEmpresas || S.empresas); const ult = es.map((x) => x.ultima).filter(Boolean).sort().pop();
    const novas = ns.filter((n) => ult && n.criado_em >= new Date(new Date(ult).getTime() - 5 * 60e3).toISOString()).length;
    const b = h('button', { class: 'btn ghost sm', id: 'res-capturar', disabled: !cert, onclick: async () => {
      b.disabled = true; b.textContent = 'Capturando…';
      try { const r = await S.store.capturar(emp.id, ['nfe', 'cte', 'nfse']); toast(`Captura concluída: ${r.total || 0} nota(s).`); } catch (err) { toast(err.message); }
      b.disabled = false; b.textContent = 'Capturar agora'; const nb = cartaoCapturaEmpresa({ S, emp, irEsc }); box.replaceWith(nb);
    } }, 'Capturar agora');
    box.replaceChildren(h('span', { class: 'capri' }, icon('baixar', 16)),
      h('div', { class: 'capn' }, h('b', null, 'Captura de notas'), h('small', null, !cert ? 'Cadastre o certificado digital para capturar as notas desta empresa.' : `${ult ? 'Última em ' + new Date(ult).toLocaleDateString('pt-BR') : 'Nenhuma captura ainda'} · ${ns.length} nota(s) em ${compLonga(S.comp)}${novas ? ` · ${novas} nova(s)` : ''}`)),
      h('a', { class: 'small', onclick: () => irEsc('captura') }, 'Ver todas'), b);
  });
  return box;
}
