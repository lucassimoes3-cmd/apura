// apura. — escritório compartilhado (1.21)
// Convidar alguém para o escritório, escolher quais empresas levar, juntar CNPJs repetidos,
// responsável por departamento, quem vê e quem edita, e proteção dos salários do DP.
import { h, toast, fmtCNPJ, confirmar, iniciais } from '../ui.js';
import { abrirModal } from './fronteira.js';
import { ehFilial } from '../fiscal/biblioteca.js';

const DEP = { fiscal: 'Fiscal', compras: 'Controladoria', dp: 'Departamento Pessoal' };
const NIV = [['editar', 'Vê e edita'], ['ver', 'Só vê'], ['nenhum', 'Não vê']];
const ehMatriz = (e) => !ehFilial(e);

// ---------------------------------------------------------------- escolher empresas
// lista as empresas do usuário (matriz e filiais juntas) para levar ao escritório
export function escolherEmpresas({ S, titulo, texto, cnpjsLa = [], botao, aoConfirmar, jaNoEscritorio }) {
  const minhas = S.todasEmpresas.filter((e) => !e.deOutro && (!jaNoEscritorio || e.meuEscritorio !== jaNoEscritorio));
  const la = new Set(cnpjsLa);
  const marc = new Set();
  const grupos = new Map();
  for (const e of minhas) {
    const raiz = ehFilial(e) && e.perfil_fiscal?.matriz_id ? minhas.find((x) => x.id === e.perfil_fiscal.matriz_id) || e : e;
    const k = raiz.cnpj.slice(0, 8); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(e);
  }
  const grs = [...grupos.values()].map((l) => l.sort((a, b) => ehMatriz(b) - ehMatriz(a) || a.cnpj.localeCompare(b.cnpj)))
    .sort((a, b) => a[0].razao.localeCompare(b[0].razao));
  let q = '';
  const lista = h('div', { class: 'escl', id: 'esc-lista' });
  const contador = h('span', { class: 'small muted', id: 'esc-cont' });
  const rot = (e) => (ehMatriz(e) ? 'Matriz' : `Filial ${e.cnpj.slice(8, 12)}`);
  const chk = (on, fn, id) => { const c = h('input', { type: 'checkbox', checked: on, onchange: fn }); if (id) c.id = id; return c; };
  const desenha = () => {
    const ql = q.trim().toLowerCase(); const qd = ql.replace(/\D/g, '');
    const linhas = [];
    for (const g of grs) {
      const vis = g.filter((e) => !ql || e.razao.toLowerCase().includes(ql) || (e.estabelecimento || '').toLowerCase().includes(ql) || (qd.length > 2 && e.cnpj.includes(qd)));
      if (!vis.length) continue;
      const todos = g.every((e) => marc.has(e.id)); const alguns = g.some((e) => marc.has(e.id));
      const cab = chk(todos, () => { for (const e of g) todos ? marc.delete(e.id) : marc.add(e.id); desenha(); });
      cab.indeterminate = alguns && !todos;
      linhas.push(h('label', { class: 'escg' }, cab, h('span', { class: 'mm' }, iniciais(g[0].razao)),
        h('span', { class: 'cn' }, h('b', null, g[0].razao), h('small', null, g.length > 1 ? `Matriz e ${g.length - 1} filia${g.length === 2 ? 'l' : 'is'}` : `CNPJ ${fmtCNPJ(g[0].cnpj)}`))));
      if (g.length > 1) {
        for (const e of vis) {
        linhas.push(h('label', { class: 'esce' }, chk(marc.has(e.id), () => { marc.has(e.id) ? marc.delete(e.id) : marc.add(e.id); desenha(); }, 'esc-e-' + e.cnpj),
          h('span', { class: 'cn' }, h('b', null, rot(e)), h('small', null, `CNPJ ${fmtCNPJ(e.cnpj)}`)), la.has(e.cnpj) ? h('span', { class: 'pill blue', title: 'O escritório já tem este CNPJ: os dados se juntam na empresa de lá' }, 'será juntada') : null));
        }
      } else if (la.has(g[0].cnpj)) linhas[linhas.length - 1].append(h('span', { class: 'pill blue', title: 'O escritório já tem este CNPJ: os dados se juntam na empresa de lá' }, 'será juntada'));
    }
    lista.replaceChildren(...(linhas.length ? linhas : [h('div', { class: 'small muted', style: { padding: '14px 4px' } }, minhas.length ? 'Nenhuma empresa nesta busca.' : 'Você não tem empresas para levar.')]));
    const n = marc.size; const j = minhas.filter((e) => marc.has(e.id) && la.has(e.cnpj)).length;
    contador.textContent = n ? `${n} escolhida${n > 1 ? 's' : ''}${j ? ` · ${j} será${j > 1 ? 'ão' : ''} juntada${j > 1 ? 's' : ''}` : ''}` : 'Nenhuma escolhida';
  };
  const busca = h('input', { class: 'input', placeholder: 'Buscar por nome ou CNPJ', oninput: (ev) => { q = ev.target.value; desenha(); } });
  const todas = h('a', { onclick: () => { const all = minhas.every((e) => marc.has(e.id)); for (const e of minhas) all ? marc.delete(e.id) : marc.add(e.id); desenha(); } }, 'Marcar ou desmarcar todas');
  desenha();
  const fechar = abrirModal(titulo, [
    texto ? h('p', { class: 'small', style: { marginBottom: '10px' } }, texto) : null,
    la.size ? h('div', { class: 'msg slim info', style: { marginBottom: '10px' } }, 'Empresa com CNPJ que o escritório já tem não fica repetida: o que for seu (apurações, guias, funcionários) passa para a empresa de lá. O que já existir lá no mesmo mês fica guardado, sem apagar nada.') : null,
    h('div', { class: 'escbar' }, busca, todas), lista, h('div', { style: { marginTop: '8px' } }, contador)].filter(Boolean),
  [[botao || 'Confirmar', async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { await aoConfirmar([...marc]); fechar(); } catch (e) { toast(e.message); b.disabled = false; }
  }, 'primary']], true);
  setTimeout(() => busca.focus(), 50);
}

// ---------------------------------------------------------------- entrar com código de escritório
export async function entrarNoEscritorio({ S, codigo, depois }) {
  const conv = await S.store.verConvite(codigo);
  escolherEmpresas({
    S, titulo: 'Você deseja mover quais empresas suas para esse escritório?', cnpjsLa: conv.cnpjs || [], botao: 'Entrar no escritório',
    texto: `Escritório ${conv.nome}${conv.dono ? ` de ${conv.dono}` : ''}, com ${conv.empresas} empresa${conv.empresas === 1 ? '' : 's'}. Marque só as suas que devem ficar lá. As que você não marcar continuam só suas. Dá para levar mais depois.`,
    aoConfirmar: async (ids) => {
      const r = await S.store.entrarEscritorio(codigo, ids); const x = r.resultado || r;
      const partes = [x.movidas ? `${x.movidas} empresa${x.movidas > 1 ? 's' : ''} levada${x.movidas > 1 ? 's' : ''}` : '', x.juntadas ? `${x.juntadas} juntada${x.juntadas > 1 ? 's' : ''} com a de lá` : ''].filter(Boolean);
      toast(`Você entrou no escritório ${r.nome || conv.nome}${partes.length ? ': ' + partes.join(', ') : ''}.`);
      await depois(r.escritorio_id);
    },
  });
}

// ---------------------------------------------------------------- pessoas, responsáveis e acessos
export async function painelEscritorio({ S, esc, recarregar, renomear }) {
  const corpo = h('div', { class: 'escpainel' });
  let fechar = null;
  const nomeDe = (p) => p.nome || p.email || 'Usuário';
  const desenha = async () => {
    let pessoas, pod;
    try { [pessoas, pod] = await Promise.all([S.store.pessoasEscritorio(esc.id), S.store.meusPoderes(esc.id)]); } catch (e) { corpo.replaceChildren(h('div', { class: 'msg err' }, e.message)); return; }
    pod = pod || { dono: true, pode_convidar: true, deptos: {} };
    const eu = S.eu || 'demo';
    const quem = (id) => pessoas.find((p) => p.user_id === id);
    const secoes = [];

    // convite
    if (pod.pode_convidar) {
      const cod = h('div', { class: 'esccod hide', id: 'esc-codigo' });
      secoes.push(h('div', { class: 'card escsec' }, h('h4', null, 'Convidar para o escritório'),
        h('p', { class: 'small muted' }, 'Gere um código e mande para a pessoa. Ela entra em “Entrar com código”, escolhe quais empresas dela vêm para cá e vocês passam a trabalhar juntos. O código vale por 24 horas e só pode ser usado uma vez.'),
        h('button', { class: 'btn primary sm', id: 'esc-gerar', onclick: async () => {
          try {
            const c = await S.store.conviteEscritorio(esc.id);
            cod.className = 'esccod'; cod.replaceChildren(h('b', { class: 'num' }, c), h('button', { class: 'btn ghost xs', onclick: () => { navigator.clipboard?.writeText(c).then(() => toast('Código copiado.'), () => {}); } }, 'Copiar'));
          } catch (e) { toast(e.message); }
        } }, 'Gerar código de convite'), cod));
    }

    // nome (o dono pode renomear; sugestão quando já tem mais gente)
    if (pod.dono && pessoas.length > 1) {
      const sug = /^grupo /i.test(esc.nome) ? null : `Grupo ${esc.nome}`;
      secoes.push(h('div', { class: 'card escsec' }, h('h4', null, 'Nome do escritório'),
        h('p', { class: 'small muted' }, `Hoje: ${esc.nome}. Como agora são ${pessoas.length} pessoas, dá para manter esse nome ou usar um que represente os dois lados.`),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, sug ? h('button', { class: 'btn ghost sm', id: 'esc-sugestao', onclick: async () => { await renomear(sug); esc.nome = sug; desenha(); } }, `Usar “${sug}”`) : null,
          h('button', { class: 'btn ghost sm', onclick: () => { fechar?.(); renomear(null); } }, 'Outro nome'))));
    }

    // pessoas
    secoes.push(h('div', { class: 'card escsec' }, h('h4', null, `Pessoas (${pessoas.length})`),
      ...pessoas.map((p) => {
        const linha = h('div', { class: 'escp' }, h('span', { class: 'mm' }, iniciais(nomeDe(p))),
          h('span', { class: 'cn' }, h('b', null, nomeDe(p), p.user_id === eu ? ' (você)' : ''), h('small', null, [p.dono ? 'Dono do escritório' : 'Participante', `${p.empresas} empresa${Number(p.empresas) === 1 ? '' : 's'} levada${Number(p.empresas) === 1 ? '' : 's'}`].join(' · '))));
        if (pod.dono && !p.dono) {
          const t = (on, rot, fn) => h('label', { class: 'esct' }, h('button', { type: 'button', class: 'toggle' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: fn }), rot);
          linha.append(h('div', { class: 'escpod' },
            t(p.pode_gerar_codigo_empresa, 'Gera código das empresas', async () => { try { await S.store.definirPoderes(esc.id, p.user_id, !p.pode_gerar_codigo_empresa, p.pode_convidar); desenha(); } catch (e) { toast(e.message); } }),
            t(p.pode_convidar, 'Convida pessoas', async () => { try { await S.store.definirPoderes(esc.id, p.user_id, p.pode_gerar_codigo_empresa, !p.pode_convidar); desenha(); } catch (e) { toast(e.message); } }),
            h('button', { class: 'btn ghost xs', onclick: async () => {
              if (!(await confirmar({ titulo: `Tirar ${nomeDe(p)} do escritório?`, texto: 'As empresas que essa pessoa trouxe voltam a ser só dela. Nada é apagado.', ok: 'Tirar', perigo: true }))) return;
              try { await S.store.removerDoEscritorio(esc.id, p.user_id); desenha(); recarregar(); } catch (e) { toast(e.message); }
            } }, 'Tirar do escritório')));
        }
        return linha;
      }),
      !pod.dono ? h('div', { style: { marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn ghost sm', onclick: async () => {
          if (!(await confirmar({ titulo: 'Sair deste escritório?', texto: 'As empresas que você trouxe voltam a ser só suas, em “Geral”. Você deixa de ver as empresas dos outros.', ok: 'Sair', perigo: true }))) return;
          try { await S.store.sairEscritorio(esc.id); fechar?.(); toast('Você saiu do escritório.'); recarregar(true); } catch (e) { toast(e.message); }
        } }, 'Sair do escritório')) : null));

    // departamentos
    const dsec = h('div', { class: 'card escsec' }, h('h4', null, 'Departamentos'),
      h('p', { class: 'small muted' }, 'Cada departamento pode ter um responsável. É ele quem decide quem vê e quem edita o que tem lá. Sem responsável, quem decide é o dono do escritório.'));
    for (const dep of ['fiscal', 'dp', 'compras']) {
      const d = pod.deptos?.[dep] || {};
      const resp = d.responsavel ? quem(d.responsavel) : null;
      const souResp = d.responsavel === eu;
      const decido = souResp || (!d.responsavel && pod.dono);
      const bloco = h('div', { class: 'escdep', id: 'esc-dep-' + dep }, h('div', { class: 'escdh' }, h('b', null, DEP[dep]), h('span', { class: 'small muted' }, resp ? `Responsável: ${nomeDe(resp)}${souResp ? ' (você)' : ''}` : 'Sem responsável')));
      // trocar o responsável: o dono indica; o responsável atual passa adiante
      if (pod.dono || souResp) {
        const sel = h('select', { class: 'input sm', id: 'esc-resp-' + dep }, h('option', { value: '' }, 'Sem responsável'), ...pessoas.map((p) => h('option', { value: p.user_id, selected: p.user_id === d.responsavel }, nomeDe(p) + (p.user_id === eu ? ' (você)' : ''))));
        bloco.append(h('div', { class: 'escrow' }, h('span', { class: 'small' }, 'Responsável'), sel, h('button', { class: 'btn ghost xs', id: 'esc-resp-ok-' + dep, onclick: async () => {
          try {
            const r = await S.store.definirResponsavel(esc.id, dep, sel.value || null);
            toast(r === 'aguardando' ? `Pedido enviado. ${resp ? nomeDe(resp) : 'O responsável atual'} precisa aceitar a troca.` : 'Responsável definido.');
            desenha(); recarregar();
          } catch (e) { toast(e.message); }
        } }, 'Salvar')));
      }
      if (d.proposto) {
        const prop = quem(d.proposto);
        bloco.append(souResp
          ? h('div', { class: 'msg slim warn escrow' }, `${prop ? nomeDe(prop) : 'Outra pessoa'} foi indicado para ser o responsável. Você aceita passar o departamento?`,
            h('button', { class: 'btn ghost xs', onclick: async () => { try { await S.store.responderResponsavel(esc.id, dep, false); desenha(); } catch (e) { toast(e.message); } } }, 'Recusar'),
            h('button', { class: 'btn primary xs', onclick: async () => { try { await S.store.responderResponsavel(esc.id, dep, true); desenha(); recarregar(); } catch (e) { toast(e.message); } } }, 'Aceitar'))
          : h('div', { class: 'small muted escrow' }, `Aguardando ${resp ? nomeDe(resp) : 'o responsável'} aceitar ${prop ? nomeDe(prop) : 'a troca'}.`));
      }
      // quem vê e quem edita
      if (decido) {
        for (const p of pessoas) {
          if (p.user_id === eu || p.user_id === d.responsavel) continue;
          const a = p.acessos?.[dep] || {}; const niv = a.nivel || 'editar';
          const s = h('select', { class: 'input sm', id: `esc-niv-${dep}-${p.user_id}` }, ...NIV.map(([v, t]) => h('option', { value: v, selected: v === niv }, t)));
          const sal = dep === 'dp' ? h('input', { type: 'checkbox', checked: !!a.ver_salarios, id: `esc-sal-${p.user_id}` }) : null;
          const salvar = async () => { try { await S.store.definirAcesso(esc.id, p.user_id, dep, s.value, sal?.checked); p.acessos = { ...(p.acessos || {}), [dep]: { nivel: s.value, ver_salarios: !!sal?.checked } }; toast('Acesso salvo.'); } catch (e) { toast(e.message); desenha(); } };
          s.onchange = salvar; if (sal) sal.onchange = salvar;
          bloco.append(h('div', { class: 'escrow' }, h('span', { class: 'small' }, nomeDe(p)), s, sal ? h('label', { class: 'small', title: 'Ver salários e valores de rescisão quando estiverem protegidos' }, sal, ' vê salários') : null));
        }
      } else {
        bloco.append(h('div', { class: 'small muted escrow' }, `Você: ${NIV.find(([v]) => v === (pod.niveis?.[dep] || 'editar'))[1].toLowerCase()}${dep === 'dp' && d.protege_salarios ? (pod.ver_salarios ? ', vê os salários' : ', sem ver os salários') : ''}.`));
      }
      // proteção dos salários (só o responsável do DP)
      if (dep === 'dp') {
        const on = !!d.protege_salarios;
        if (souResp) {
          bloco.append(h('div', { class: 'escrow' }, h('button', { type: 'button', class: 'toggle' + (on ? ' on' : ''), id: 'esc-protege', 'aria-pressed': String(on), onclick: async () => {
            if (!on && !(await confirmar({ titulo: 'Proteger os salários?', texto: 'Salários e valores de rescisão passam a aparecer só para você e para quem você marcar em “vê salários”. Os outros continuam vendo nomes, admissões, férias e prazos.', ok: 'Proteger' }))) return;
            try { await S.store.protegerSalarios(esc.id, !on); toast(on ? 'Proteção desligada.' : 'Salários protegidos.'); desenha(); recarregar(); } catch (e) { toast(e.message); }
          } }), h('span', { class: 'small' }, 'Proteger salários e valores de rescisão')));
        } else if (on) bloco.append(h('div', { class: 'small muted escrow' }, '🔒 Salários protegidos pelo responsável do DP.'));
      }
      dsec.append(bloco);
    }
    secoes.push(dsec);

    // mais empresas
    secoes.push(h('div', { class: 'card escsec' }, h('h4', null, 'Empresas'),
      h('p', { class: 'small muted' }, 'Leve mais empresas suas para cá, ou tire as que você trouxe (voltam a ser só suas).'),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn ghost sm', id: 'esc-mover', onclick: () => {
          const la = S.todasEmpresas.filter((e) => e.meuEscritorio === esc.id).map((e) => e.cnpj);
          escolherEmpresas({ S, titulo: 'Quais empresas suas vêm para este escritório?', cnpjsLa: la, jaNoEscritorio: esc.id, botao: 'Levar para o escritório',
            aoConfirmar: async (ids) => { if (!ids.length) return; const r = await S.store.moverEmpresas(esc.id, ids); toast(`${r.movidas || 0} levada(s)${r.juntadas ? `, ${r.juntadas} juntada(s)` : ''}.`); await recarregar(); desenha(); } });
        } }, 'Levar mais empresas'),
        pod.dono ? null : h('button', { class: 'btn ghost sm', onclick: () => {
          escolherEmpresas({ S: { ...S, todasEmpresas: S.todasEmpresas.filter((e) => e.meuEscritorio === esc.id) }, titulo: 'Quais empresas suas saem do escritório?', botao: 'Tirar do escritório',
            aoConfirmar: async (ids) => { if (!ids.length) return; const n = await S.store.retirarEmpresas(esc.id, ids); toast(`${n} empresa(s) voltaram a ser só suas.`); await recarregar(); desenha(); } });
        } }, 'Tirar empresas minhas'))));

    corpo.replaceChildren(...secoes);
  };
  fechar = abrirModal(`Escritório ${esc.nome}`, [corpo], [], true);
  corpo.replaceChildren(h('div', { class: 'small muted' }, 'Carregando…'));
  await desenha();
}
