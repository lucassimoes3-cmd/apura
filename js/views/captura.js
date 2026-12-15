// apura. — Captura de notas: download apenas pelo certificado digital (NF-e de entrada, CT-e tomados e NFS-e
// do padrão nacional), guarda por 40 dias, gera o PDF no padrão oficial e confronta com SPED, Fronteira e retenções.
import { h, icon, toast, fmtMoeda, fmtCNPJ, fmtData, compLonga, compBarra, confirmar } from '../ui.js';
import { lerXmlNFe, lerZip } from '../fiscal/leitura.js';
import { lerXmlNfse } from '../fiscal/nfse.js';
import { varrerNota } from '../fiscal/retencoes.js';
import { documentoDe } from '../fiscal/danfe.js';
import { baixar, zipArquivos } from '../fiscal/xlsx.js';
import { imprimir } from './fronteira.js';

export const DIAS_GUARDA = 40;
const TIPOS = { nfe: 'NF-e de entrada', cte: 'CT-e tomados', nfse_prest: 'NFS-e prestadas', nfse_tom: 'NFS-e tomadas', saida: 'Saídas anexadas' };
const CURTO = { nfe: 'NF-e', cte: 'CT-e', nfse_prest: 'NFS-e prest.', nfse_tom: 'NFS-e tom.', saida: 'Saídas' };
const ST = { modo: 'todas', sel: new Set(), busca: '', nfe: true, cte: true, nfsePrest: true, nfseTom: true, rodando: false, log: [], aberta: null, aba: {} };
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const diasPara = (d) => Math.round((new Date(String(d).slice(0, 10) + 'T12:00:00') - new Date(hojeIso() + 'T12:00:00')) / 864e5);
const dDoc = (s) => (s ? s.split('-').reverse().join('/') : '');

/** XMLs capturados de uma empresa na competência (para alimentar os módulos sem importar) */
export async function xmlsCapturados(store, empresaId, comp, tipos) {
  const l = (await store.capturadas([empresaId], { competencia: comp }).catch(() => [])).filter((n) => tipos.includes(n.tipo) && n.situacao === 'completa');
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
  S.store.capturadas([emp.id], { competencia: comp }).then((l) => { const n = l.filter((x) => tipos.includes(x.tipo) && x.situacao === 'completa').length; if (n) { b.replaceChildren(icon('baixar', 14), ` ${rotulo} (${n})`); b.classList.remove('hide'); } }).catch(() => {});
  return b;
}

export async function viewCaptura({ S, cabecalho, abrirEmpresa }) {
  const store = S.store;
  const emps = S.empresas;
  const ids = emps.map((e) => e.id);
  const raiz = h('div', { class: 'vin' });
  let certs = [], cfg = [], notas = [], estados = [];
  const carregar = async () => {
    [certs, cfg, notas, estados] = await Promise.all([store.certificados(ids).catch(() => []), store.capturaConfig(ids).catch(() => []), store.capturadas(ids, { competencia: S.comp }).catch((e) => { toast(e.message); return []; }), store.capturaEstado(ids).catch(() => [])]);
  };
  const certDe = (id) => certs.find((c) => c.empresa_id === id);
  const autoDe = (id) => !!cfg.find((c) => c.empresa_id === id)?.auto;
  const nomeEmp = (e) => (e.estabelecimento ? `${e.razao} · ${e.estabelecimento}` : e.razao);
  const statusCert = (id) => { const c = certDe(id); if (!c) return ['Sem certificado', 'gray']; const d = diasPara(c.validade); return d < 0 ? ['Certificado vencido', 'red'] : d <= 30 ? [`Vence em ${d} dia${d === 1 ? '' : 's'}`, 'amber'] : [`Certificado até ${dDoc(c.validade)}`, 'green']; };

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
        h('div', { class: 'capn' }, h('b', null, nomeEmp(e)), h('small', null, fmtCNPJ(e.cnpj))),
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
      h('div', { class: 'caplist' }, ...lista.map(linha), !lista.length ? h('div', { class: 'small muted', style: { padding: '10px' } }, 'Nenhuma empresa encontrada.') : null),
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
        const r = await store.capturar(e.id, servicos);
        const c = r.conta || {}; const partes = [c.nfe ? `${c.nfe} NF-e` : '', c.cte ? `${c.cte} CT-e` : '', c.nfse_prest || c.nfse_tom ? `${(c.nfse_prest || 0) + (c.nfse_tom || 0)} NFS-e` : '', c.canceladas ? `${c.canceladas} cancelada(s)` : ''].filter(Boolean);
        const falhas = r.falhas || []; const todas = falhas.length && falhas.length >= (r.servicos || servicos).length;
        ST.log.push({ emp: e, msg: (partes.length ? partes.join(' · ') : todas ? '' : 'Nenhuma nota nova') + ((r.mensagens || []).length ? (partes.length || !todas ? ' · ' : '') + r.mensagens.join(' · ') : ''), cor: todas ? 'red' : falhas.length ? 'amber' : partes.length ? 'green' : 'blue' });
      } catch (err) { ST.log.push({ emp: e, msg: err.message, cor: 'red' }); }
      feitas++;
    }
    ST.rodando = false; ST.atual = ''; ST.prog = 1;
    await carregar(); desenha();
    const erros = ST.log.filter((l) => l.cor === 'red').length; const parciais = ST.log.filter((l) => l.cor === 'amber').length; const ok = comCert.length - erros - parciais;
    const pl = (n) => `${n} empresa${n === 1 ? '' : 's'}`;
    toast(erros || parciais ? [ok ? `Captura concluída em ${pl(ok)}` : '', parciais ? `parcial em ${pl(parciais)}` : '', erros ? `com erro em ${pl(erros)}` : ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : `Captura concluída em ${pl(comCert.length)}.`);
  }

  // ---------------------------------------------------------------- testar conexão (não grava nada)
  async function testarConexao() {
    if (ST.rodando) return;
    const alvo = (ST.modo === 'todas' ? emps : emps.filter((e) => ST.sel.has(e.id))).find((e) => certDe(e.id) && diasPara(certDe(e.id).validade) >= 0);
    if (!alvo) { toast('Escolha uma empresa com certificado válido para testar.'); return; }
    const corpo = h('div', { class: 'tcbody' }, h('div', { class: 'prog' }, h('i', { style: { width: '35%' } })), h('small', { class: 'muted' }, 'Testando os servidores da SEFAZ e da NFS-e… pode levar até 1 minuto.'));
    const ov = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === ov) ov.remove(); } }, h('div', { class: 'modal tcmodal', id: 'cap-teste' }, h('h3', null, 'Testar conexão · ' + nomeEmp(alvo)), h('p', { class: 'muted' }, 'Tenta falar com cada servidor sem e com o certificado. Não baixa nem grava notas e não envia eventos.'), corpo,
      h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => ov.remove() }, 'Fechar'))));
    document.body.appendChild(ov);
    let r;
    try { r = await store.testarConexao(alvo.id); } catch (err) { corpo.replaceChildren(h('div', { class: 'msg err' }, err.message)); return; }
    const cel = (x) => x.ok ? h('span', { class: 'pill green' }, `Conectou (${x.status})`) : h('span', { class: 'pill red', title: x.erro }, 'Recusou');
    const linhas = r.testes.map((t) => h('tr', null, h('td', null, t.nome), h('td', null, cel(t.sem)), h('td', null, cel(t.com))));
    const det = r.testes.flatMap((t) => [t.sem, t.com].filter((x) => !x.ok).map((x, i) => h('li', null, h('b', null, t.nome + (i === 0 && !t.sem.ok ? ' · sem certificado' : ' · com certificado') + ': '), x.erro)));
    const semFalha = r.testes.every((t) => t.sem.ok && t.com.ok);
    const bloqueioRede = r.testes.every((t) => !t.sem.ok);
    const soCert = !bloqueioRede && r.testes.some((t) => t.sem.ok && !t.com.ok);
    const leitura = semFalha ? h('div', { class: 'msg ok' }, 'Todos os servidores aceitaram a conexão. Pode usar “Capturar agora”.')
      : bloqueioRede ? h('div', { class: 'msg warn' }, 'Pelo Supabase, nenhum servidor aceitou a conexão, nem sem o certificado. Veja o resultado pelo Netlify abaixo.')
      : soCert ? h('div', { class: 'msg warn' }, 'Os servidores aceitam a conexão, mas recusam quando o certificado é apresentado: o ajuste é no modo de envio do certificado. Mande este print para ajuste.')
      : h('div', { class: 'msg warn' }, 'Parte dos servidores recusou. Mande este print para ajuste.');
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
        tudo ? h('div', { class: 'msg ok' }, 'Pelo Netlify, a SEFAZ aceitou a conexão. Dá para levar a captura de NF-e e CT-e para esse caminho.')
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

  // ---------------------------------------------------------------- caixas por empresa (competência)
  function caixas() {
    const porEmp = new Map(); for (const n of notas) { if (!porEmp.has(n.empresa_id)) porEmp.set(n.empresa_id, []); porEmp.get(n.empresa_id).push(n); }
    const lst = emps.filter((e) => porEmp.has(e.id) || ST.modo === 'escolher' && ST.sel.has(e.id));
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
          ns.length ? h('button', { class: 'btn ghost sm', onclick: () => { ST.aberta = aberta ? null : e.id; desenha(); } }, aberta ? 'Fechar' : 'Ver notas') : null,
          ns.length ? h('button', { class: 'btn ghost sm', onclick: () => confronto(e, ns) }, 'Confrontar') : null,
          ns.length ? h('button', { class: 'btn ghost sm', onclick: () => baixarZip(e, ns) }, icon('baixar', 14), '.zip') : null,
          h('button', { class: 'btn ghost sm', onclick: () => inpZip.click() }, 'Anexar saídas'), inpZip,
          ns.length ? h('button', { class: 'btn ghost sm perigo', onclick: () => descartar(e) }, 'Descartar agora') : null)),
      aberta ? tabelaNotas(e, ns) : null);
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
    try { imprimir(documentoDe(x), `${CURTO[n.tipo] || 'Nota'} ${n.numero} - ${n.emit_nome}`); } catch (err) { toast(err.message); }
  }
  async function baixarZip(e, ns) {
    const l = ns.filter((n) => n.situacao === 'completa' || n.tipo === 'saida'); const arqs = [];
    for (const n of l) { const x = await store.xmlCapturado(n.id).catch(() => null); if (x) arqs.push([`${CURTO[n.tipo].replace(/\W+/g, '_')}/${n.chave}.xml`, x]); }
    if (!arqs.length) return toast('Nenhum XML completo para baixar.');
    baixar(zipArquivos(arqs), `XMLs ${compBarra(S.comp).replace('/', '-')} ${e.razao.slice(0, 30)}.zip`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
  }
  async function descartar(e) {
    if (!(await confirmar({ titulo: 'Descartar os XMLs agora?', texto: `As notas capturadas de ${nomeEmp(e)} em ${compLonga(S.comp)} serão apagadas do apura. Baixe o .zip antes, se precisar. Esta ação não pode ser desfeita.`, ok: 'Descartar', perigo: true }))) return;
    await store.descartarCapturadas(e.id, S.comp); await store.registrar(e.id, 'geral', 'XMLs capturados descartados', { texto: compLonga(S.comp) }).catch(() => {});
    await carregar(); desenha(); toast('XMLs descartados.');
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
    document.body.appendChild(ov);
  }

  // ---------------------------------------------------------------- confronto
  async function confronto(e, ns) {
    const blocos = [];
    const ok = (t) => h('div', { class: 'cfok' }, '✓ ', t);
    const lista = (titulo, itens, cor = 'amber', dica = '') => h('div', { class: 'cfb ' + cor }, h('b', null, `${titulo} (${itens.length})`), dica ? h('small', null, dica) : null,
      h('ul', null, ...itens.slice(0, 30).map((n) => h('li', null, `${CURTO[n.tipo] || ''} ${n.numero || ''} · ${n.emit_nome || n.emit || ''} · ${fmtMoeda(Number(n.valor || n.vDoc || 0))}${n.emissao ? ' · ' + fmtData(n.emissao) : ''}`)), itens.length > 30 ? h('li', { class: 'muted' }, `+ ${itens.length - 30}`) : null));
    const ativas = ns.filter((n) => n.situacao !== 'cancelada');
    // SEFAZ × SPED Fiscal
    const txt = await store.lerArquivo(e.id, 'sped', S.comp).catch(() => null);
    if (!txt) blocos.push(h('div', { class: 'cfb gray' }, h('b', null, 'SEFAZ × SPED Fiscal'), h('small', null, 'Importe o SPED Fiscal desta competência no módulo SPED Fiscal para confrontar.')));
    else {
      const linhas = new TextDecoder('latin1').decode(txt).split(/\r?\n/);
      const c100 = new Map(); const d100 = new Set();
      for (const l of linhas) { const f = l.split('|'); if (f[1] === 'C100' && f[9]) c100.set(f[9], f); if (f[1] === 'D100' && f[10]) d100.add(f[10]); }
      const foraSped = ativas.filter((n) => n.tipo === 'nfe' && !c100.has(n.chave));
      const cancNoSped = ns.filter((n) => n.situacao === 'cancelada' && c100.has(n.chave) && !['02', '03'].includes(c100.get(n.chave)[6]));
      const cteFora = ativas.filter((n) => n.tipo === 'cte' && !d100.has(n.chave));
      blocos.push(h('div', { class: 'cfh' }, 'SEFAZ × SPED Fiscal'));
      blocos.push(foraSped.length ? lista('NF-e de entrada na SEFAZ e fora do SPED', foraSped, 'red', 'Possível omissão de entrada: confira e escriture.') : ok('Todas as NF-e de entrada capturadas estão no SPED.'));
      blocos.push(cancNoSped.length ? lista('No SPED, mas cancelada na SEFAZ', cancNoSped, 'red', 'Escriture como cancelada (COD_SIT 02) ou exclua do SPED.') : ok('Nenhuma nota cancelada escriturada como normal.'));
      blocos.push(cteFora.length ? lista('CT-e tomado fora do SPED (D100)', cteFora, 'amber', 'Frete contratado pela empresa e não escriturado: pode haver crédito.') : ok('Todos os CT-e tomados estão no SPED.'));
    }
    // SEFAZ × Fronteira
    const fats = await store.faturas(e.id, S.comp + '-01').catch(() => []);
    const notasFat = fats.flatMap((a) => Object.values(a.dados?.concluidos || {}).flatMap((c) => c.notas || []));
    blocos.push(h('div', { class: 'cfh' }, 'SEFAZ × Fronteira'));
    if (!fats.length) blocos.push(h('div', { class: 'cfb gray' }, h('small', null, 'Nenhuma fatura do Fronteira nesta competência.')));
    else {
      const naFat = (n) => notasFat.some((x) => String(x.numero) === String(Number(n.numero)) && (!x.cnpj || x.cnpj === n.emit_cnpj));
      const inter = ativas.filter((n) => n.tipo === 'nfe' && n.emit_uf && n.emit_uf !== (e.uf || 'PB') && !naFat(n));
      const cancFat = ns.filter((n) => n.situacao === 'cancelada' && naFat(n));
      blocos.push(inter.length ? lista('Interestaduais capturadas e fora da fatura', inter, 'amber', 'Podem ter Fronteira a recolher fora da cobrança ou ainda não cobrada.') : ok('Todas as interestaduais capturadas estão na fatura.'));
      blocos.push(cancFat.length ? lista('Na fatura, mas cancelada na SEFAZ', cancFat, 'red', 'Peça a revisão: nota cancelada não deve ser cobrada.') : ok('Nenhuma nota cancelada cobrada na fatura.'));
    }
    // NFS-e tomadas × retenções
    const toms = ativas.filter((n) => n.tipo === 'nfse_tom').slice(0, 40);
    if (toms.length) {
      const semRet = [];
      for (const n of toms) { const x = await store.xmlCapturado(n.id).catch(() => null); if (!x) continue; try { const nf = lerXmlNfse(x, n.chave); const v = varrerNota(nf, { emp: e }); if (v.length) semRet.push({ ...n, emit_nome: `${n.emit_nome} — sem ${v.map((r) => r.trib).join(', ')}` }); } catch { /* segue */ } }
      blocos.push(h('div', { class: 'cfh' }, 'NFS-e tomadas × retenções'));
      blocos.push(semRet.length ? lista('Notas que deveriam ter retenção', semRet, 'amber', 'Confira no módulo NFS-e; o que for retido vai para a EFD-Reinf.') : ok('Nenhuma NFS-e tomada sem a retenção esperada.'));
    }
    // não reconhecidas
    const nr = ns.filter((n) => n.nao_reconhecida);
    if (nr.length) { blocos.push(h('div', { class: 'cfh' }, 'Notas não reconhecidas')); blocos.push(lista('Marcadas como não reconhecidas', nr, 'red')); }
    const ov = h('div', { class: 'overlay', onclick: (ev) => { if (ev.target === ov) ov.remove(); } }, h('div', { class: 'modal cfmodal', id: 'cap-confronto' }, h('h3', null, `Confronto · ${nomeEmp(e)} · ${compLonga(S.comp)}`), ...blocos,
      h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => ov.remove() }, 'Fechar'))));
    document.body.appendChild(ov);
  }

  // ---------------------------------------------------------------- tela
  function desenha() {
    const btn = h('button', { class: 'btn primary', id: 'cap-capturar', disabled: ST.rodando, onclick: capturarAgora }, icon('baixar', 16), ST.rodando ? ' Capturando…' : ' Capturar agora');
    const prog = ST.rodando || ST.log.length ? h('div', { class: 'card caplog', id: 'cap-log' },
      ST.rodando ? h('div', null, h('div', { class: 'prog' }, h('i', { style: { width: Math.round((ST.prog || 0) * 100) + '%' } })), h('small', { class: 'muted' }, `Capturando: ${ST.atual}… (a SEFAZ entrega em lotes; pode levar alguns minutos)`)) : null,
      ...ST.log.map((x) => h('div', { class: 'capl' }, h('span', { class: 'pill ' + x.cor }, x.cor === 'red' ? 'Erro' : x.cor === 'amber' ? 'Parcial' : x.cor === 'gray' ? 'Ignorada' : 'OK'), h('b', null, nomeEmp(x.emp)), h('span', null, x.msg)))) : null;
    raiz.replaceChildren(
      cabecalho('Captura de notas', 'Download apenas pelo certificado'),
      h('div', { class: 'msg info capav' }, h('b', null, 'A captura traz as notas de entrada do período '), '(NF-e e CT-e tomados) e as NFS-e do padrão nacional. Para as ', h('b', null, 'saídas'), ', baixe o .zip no ATF da SEFAZ-PB ou no emissor e use ', h('b', null, '“Anexar saídas”'), ' na empresa.'),
      h('div', { class: 'msg warn slim capav' }, `Os XMLs ficam disponíveis por ${DIAS_GUARDA} dias. Baixe o .zip da competência para guardar. A guarda legal dos XMLs (5 anos) é da empresa.`),
      cartaoOpcoes(), cartaoEmpresas(),
      h('div', { class: 'capgo' }, btn, h('button', { class: 'btn', id: 'cap-testar', disabled: ST.rodando, onclick: testarConexao }, 'Testar conexão'), h('small', { class: 'muted' }, ST.modo === 'todas' ? `${emps.length} empresa(s)` : `${ST.sel.size} empresa(s) escolhida(s)`)), ...(prog ? [prog] : []),
      h('div', { class: 'caph2', id: 'cap-caixas' }, h('h3', null, `Notas capturadas · ${compLonga(S.comp)}`)), caixas());
  }
  await carregar();
  desenha();
  return raiz;
}

/** cartão para o Resumo da empresa: última captura, novas e "Capturar agora" só desta empresa */
export function cartaoCapturaEmpresa({ S, emp, irEsc }) {
  const box = h('div', { class: 'card capres' }, h('small', { class: 'muted' }, 'Captura de notas…'));
  Promise.all([S.store.certificados([emp.id]).catch(() => []), S.store.capturadas([emp.id], { competencia: S.comp }).catch(() => []), S.store.capturaEstado([emp.id]).catch(() => [])]).then(([c, ns, es]) => {
    const cert = c[0]; const ult = es.map((x) => x.ultima).filter(Boolean).sort().pop();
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
