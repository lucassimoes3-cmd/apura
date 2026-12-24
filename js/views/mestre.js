// apura. — Área Mestre (só aparece para o Mestre; o banco também recusa qualquer outro usuário)
// O Mestre vê números e chamados — nunca as empresas ou apurações dos outros usuários.
import { h, toast, fmtDataHora, fmtData, confirmar, icon } from '../ui.js';
import { abrirModal, REV_PADRAO, limparCacheFiscal } from './fronteira.js';
import { VERSAO, NOVIDADES } from '../versao.js';

const ABAS = [['painel', 'Painel'], ['chamados', 'Chamados'], ['usuarios', 'Usuários'], ['tabelas', 'Tabelas fiscais'], ['avisos', 'Avisos'], ['versao', 'Versão']];

export async function viewMestre({ store, aba = 'painel', eu }) {
  const raiz = h('div');
  let atual = aba;
  const ir = async (k) => { atual = k; await desenha(); };
  async function desenha() {
    const nav = h('div', { class: 'seg', style: { marginBottom: '18px' } }, ...ABAS.map(([k, t]) => h('button', { class: atual === k ? 'on' : '', onclick: () => ir(k) }, t)));
    raiz.replaceChildren(h('div', { class: 'head' }, h('div', null, h('h1', null, 'Área Mestre'), h('div', { class: 'sub' }, 'Somente o seu acesso vê esta área. Dados das empresas dos usuários não aparecem aqui.'))), nav,
      h('div', { class: 'spin', style: { margin: '40px auto' } }));
    let corpo;
    try { corpo = await ({ painel, chamados, usuarios, tabelas, avisos, versao })[atual](); }
    catch (e) { corpo = h('div', { class: 'msg err' }, e.message); }
    raiz.replaceChildren(raiz.children[0], nav, corpo);
  }

  async function painel() {
    const r = await store.adminResumo();
    const k = (t, v, cor, alvo) => h('div', { class: 'kpi ' + (cor || '') + (alvo ? ' clic' : ''), onclick: alvo ? () => ir(alvo) : null }, h('div', { class: 'small muted' }, t), h('div', { class: 'v num' }, String(v ?? 0)));
    return h('div', null, h('div', { class: 'kpis' },
      k('Usuários', r.usuarios, '', 'usuarios'), k('Ativos nos últimos 30 dias', r.usuarios_ativos_30d), k('Bloqueados', r.bloqueados, r.bloqueados ? 'amber' : ''),
      k('Empresas cadastradas', r.empresas), k('Apurações neste mês', r.apuracoes_mes),
      k('Chamados abertos', r.chamados_abertos, r.chamados_abertos ? 'amber' : 'green', 'chamados'), k('Itens do Anexo 05 a conferir', r.st_conferir, r.st_conferir ? 'amber' : 'green', 'tabelas')),
    await (async () => {
      const u = await store.usoCaptura?.().catch(() => null); if (!u) return null;
      const mb = (b) => (b / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
      const pct = u.banco ? Math.round(u.banco / (500 * 1048576) * 100) : 0;
      return h('div', { class: 'card', style: { marginBottom: '14px' } }, h('h3', null, 'Uso da Captura de notas'),
        h('div', { class: 'small' }, `${(u.notas || 0).toLocaleString('pt-BR')} XMLs guardados · ${mb(u.bytes || 0)} · banco inteiro ${mb(u.banco || 0)} de 500 MB do plano gratuito (${pct}%)`),
        pct >= 70 ? h('div', { class: 'msg warn slim', style: { marginTop: '8px' } }, 'O banco passou de 70% do plano gratuito. Reduza o tempo de guarda dos XMLs ou considere o plano pago do Supabase.') : null,
        h('div', { class: 'small', style: { marginTop: '6px' } }, `Função do Netlify (NF-e e CT-e) neste mês: ${(u.sefaz_chamadas || 0).toLocaleString('pt-BR')} chamada(s) · ${((u.sefaz_ms || 0) / 60000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min de execução`),
        h('div', { class: 'small muted' }, 'O saldo de créditos fica no Netlify (Usage). Cada chamada usa poucos segundos.'));
    })(),
    h('div', { class: 'msg info slim' }, 'Para convidar alguém: Usuários › + Novo usuário (por link no WhatsApp ou por e-mail).'));
  }

  async function chamados() {
    const lst = await store.adminChamados();
    let filtro = 'aberto';
    const box = h('div');
    const nomeCat = { duvida: 'Dúvida', problema: 'Problema', sugestao: 'Sugestão ou pedido' };
    const desenhaLista = () => {
      const vis = lst.filter((c) => filtro === 'todos' || c.status === filtro);
      box.replaceChildren(h('div', { class: 'seg', style: { marginBottom: '12px' } }, ...[['aberto', 'Abertos'], ['respondido', 'Respondidos'], ['resolvido', 'Resolvidos'], ['todos', 'Todos']].map(([k, t]) =>
        h('button', { class: filtro === k ? 'on' : '', onclick: () => { filtro = k; desenhaLista(); } }, `${t} (${k === 'todos' ? lst.length : lst.filter((c) => c.status === k).length})`))),
      vis.length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl res' }, h('thead', null, h('tr', null, h('th', null, 'Quando'), h('th', null, 'De'), h('th', null, 'Assunto'), h('th', null, 'Tipo'), h('th', null, 'Situação'))),
        h('tbody', null, ...vis.map((c) => h('tr', { class: 'clic', onclick: () => responder(c) }, h('td', { class: 'num' }, fmtDataHora(c.criado_em)), h('td', null, c.email || '—'),
          h('td', null, h('div', { class: 'pn' }, h('b', null, c.assunto), c.anexos?.length ? h('span', { class: 'small muted' }, ` · 📎 ${c.anexos.length}`) : null), h('div', { class: 'small muted pn' }, c.mensagem)), h('td', null, h('span', { class: 'pill' }, nomeCat[c.categoria])),
          h('td', null, h('span', { class: 'pill ' + ({ aberto: 'amber', respondido: 'blue', resolvido: 'green' }[c.status]) }, c.status))))))) : h('div', { class: 'card allok' }, 'Nenhum chamado neste filtro.'));
    };
    const responder = (c) => {
      const ta = h('textarea', { class: 'input', rows: '6', style: { height: 'auto', padding: '10px 14px' } }); ta.value = c.resposta || '';
      const fechar = abrirModal(c.assunto, [
        h('div', { class: 'small muted' }, `${c.email || ''} · ${fmtDataHora(c.criado_em)}${c.contexto ? ' · ' + c.contexto : ''}`),
        h('div', { class: 'carta', style: { margin: '10px 0 14px', padding: '10px 12px', background: 'var(--bg)', borderRadius: '9px' } }, c.mensagem || '(sem mensagem)'),
        c.anexos?.length ? h('div', { class: 'anexos', style: { marginBottom: '14px' } }, h('div', { class: 'lbl' }, 'Anexos'), ...c.anexos.map((a) => h('button', { class: 'btn ghost xs', style: { marginRight: '6px', marginBottom: '6px' }, onclick: async () => {
          try { const url = await store.linkAnexo(a.caminho); const l = document.createElement('a'); l.href = url; l.target = '_blank'; l.rel = 'noopener'; l.download = a.nome; l.click(); } catch (e) { toast(e.message); }
        } }, '📎 ' + a.nome))) : null,
        h('label', { class: 'lbl' }, 'Sua resposta'), ta],
      [['Marcar como resolvido', async () => { await store.adminResponder(c.id, ta.value, 'resolvido'); Object.assign(c, { resposta: ta.value, status: 'resolvido' }); fechar(); desenhaLista(); toast('Chamado resolvido.'); }, 'ghost'],
        ['Responder', async () => { if (!ta.value.trim()) { ta.focus(); return; } await store.adminResponder(c.id, ta.value, 'respondido'); Object.assign(c, { resposta: ta.value, status: 'respondido' }); fechar(); desenhaLista(); toast('Resposta enviada. O usuário vê em “Falar com o suporte”.'); }, 'primary']], true);
    };
    desenhaLista(); return box;
  }

  // convidar um usuário do apura. (o servidor confere que é o Mestre antes de criar o convite)
  function convidar(pre = {}) {
    const nome = h('input', { class: 'input', id: 'mu-nome', placeholder: 'Nome', value: pre.nome || '' });
    const email = h('input', { class: 'input', id: 'mu-email', type: 'email', placeholder: 'nome@empresa.com.br', value: pre.email || '' });
    const res = h('div', { id: 'mu-res' });
    const vai = async (modo, b) => {
      const em = email.value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { toast('Informe um e-mail válido.'); email.focus(); return; }
      b.disabled = true;
      try {
        const r = await store.convidarUsuario(em, nome.value.trim(), modo);
        if (modo === 'email') { res.replaceChildren(h('div', { class: 'msg ok slim' }, r.tipo === 'senha' ? `${em} já tinha login: o Supabase mandou o e-mail para criar uma nova senha.` : `Convite enviado para ${em}. A pessoa cria a senha pelo e-mail.`)); }
        else {
          const txt = `Olá${nome.value.trim() ? ', ' + nome.value.trim().split(' ')[0] : ''}! Você foi convidado para o apura. Toque no link para criar a sua senha: ${r.link}`;
          res.replaceChildren(h('div', { class: 'msg ok slim' }, 'Link criado. Vale por 24 horas e só funciona uma vez.'), h('div', { class: 'mu-link' }, h('code', null, r.link)),
            h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' } },
              h('button', { class: 'btn ghost sm', onclick: () => { navigator.clipboard?.writeText(r.link); toast('Link copiado ✓'); } }, 'Copiar link'),
              h('a', { class: 'btn primary sm', href: 'https://wa.me/?text=' + encodeURIComponent(txt), target: '_blank', rel: 'noopener' }, 'Mandar pelo WhatsApp')));
        }
        ir('usuarios');
      } catch (e) { res.replaceChildren(h('div', { class: 'msg err slim' }, e.message)); }
      b.disabled = false;
    };
    const bLink = h('button', { class: 'btn primary', id: 'mu-link', onclick: () => vai('link', bLink) }, 'Gerar link (WhatsApp)');
    const bMail = h('button', { class: 'btn ghost', id: 'mu-mail', onclick: () => vai('email', bMail) }, 'Enviar por e-mail');
    abrirModal(pre.email ? 'Reenviar convite' : 'Novo usuário', [h('p', { class: 'small muted' }, 'A pessoa recebe o convite, cria a própria senha e entra direto no apura. (não na Área do Cliente).'),
      h('label', { class: 'lbl' }, 'Nome'), nome, h('label', { class: 'lbl', style: { marginTop: '10px' } }, 'E-mail'), email,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap' } }, bLink, bMail), res]);
    setTimeout(() => (pre.email ? bLink : nome).focus(), 50);
  }
  async function usuarios() {
    const lst = await store.adminUsuarios();
    return h('div', null, h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' } }, h('button', { class: 'btn primary sm', id: 'mu-novo', onclick: () => convidar() }, '+ Novo usuário')),
      h('div', { class: 'tcard' }, h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, h('th', null, 'Usuário'), h('th', { class: 'r' }, 'Empresas'), h('th', null, 'Último acesso'), h('th', null, 'Desde'), h('th', null, 'Situação'), h('th', null, ''))),
      h('tbody', null, ...lst.map((u) => {
        const btn = u.id === eu || u.admin ? h('span', { class: 'small muted' }, u.admin ? 'Mestre' : '')
          : h('button', { class: 'btn ghost xs', onclick: async () => {
            const b = !u.bloqueado;
            if (!(await confirmar({ titulo: b ? 'Bloquear este usuário?' : 'Desbloquear este usuário?', texto: b ? `${u.email} não vai mais conseguir entrar nem ver as próprias empresas até ser desbloqueado. Nada é apagado.` : `${u.email} volta a ter acesso normalmente.`, ok: b ? 'Bloquear' : 'Desbloquear', perigo: b }))) return;
            await store.adminBloquear(u.id, b); toast(b ? 'Usuário bloqueado.' : 'Usuário desbloqueado.'); ir('usuarios');
          } }, u.bloqueado ? 'Desbloquear' : 'Bloquear');
        return h('tr', null, h('td', null, h('b', null, u.nome || '—'), h('div', { class: 'small muted' }, u.email)), h('td', { class: 'r num' }, String(u.empresas ?? 0)),
          h('td', { class: 'num' }, u.ultimo_acesso ? fmtDataHora(u.ultimo_acesso) : 'nunca'), h('td', { class: 'num' }, fmtData(u.criado_em)),
          h('td', null, h('span', { class: 'pill ' + (u.bloqueado ? 'amber' : !u.ultimo_acesso ? 'blue' : 'green') }, u.bloqueado ? 'Bloqueado' : !u.ultimo_acesso ? 'Convite pendente' : 'Ativo')),
          h('td', { class: 'r' }, !u.ultimo_acesso && !u.bloqueado ? h('button', { class: 'btn ghost xs', style: { marginRight: '6px' }, onclick: () => convidar({ email: u.email, nome: u.nome }) }, 'Reenviar convite') : null, btn,
            u.id === eu || u.admin ? null : h('button', { class: 'btn ghost xs mu-exc', title: 'Excluir usuário', onclick: async () => {
              if (Number(u.empresas || 0) > 0) { toast(`${u.email} tem ${u.empresas} empresa(s) no apura. Para não apagar nada por engano, ele não pode ser excluído: use Bloquear.`); return; }
              if (!(await confirmar({ titulo: 'Excluir este usuário?', texto: `${u.email} será apagado do apura. de vez e o convite deixa de funcionar. Isso não pode ser desfeito.`, ok: 'Excluir', perigo: true }))) return;
              try { await store.adminExcluir(u.id); toast('Usuário excluído.'); ir('usuarios'); } catch (e) { toast(e.message); }
            } }, icon('lixo', 14))));
      })))));
  }

  async function tabelas() {
    const [par, st] = await Promise.all([store.parametros(), store.tabelaST()]);
    const P = Object.fromEntries(par.map((p) => [p.chave, p.valor]));
    const num = (v) => h('input', { class: 'input', type: 'number', step: '0.01', value: v ?? '', style: { height: '36px' } });
    const ai = P.aliquotas_interestaduais || {};
    const f = { interna: num(P.aliquota_interna?.PB), s7: num(ai.sul_sudeste), d12: num(ai.demais), i4: num(ai.importados), c52: num(P.carga_conv_52_91?.interna), tol: num(P.tolerancia_conferencia?.valor) };
    const campo = (t, el) => h('div', null, h('label', { class: 'lbl' }, t), el);
    const recs = (P.receitas || []).map((r) => ({ ...r }));
    const recBox = h('div');
    const desenhaRec = () => recBox.replaceChildren(...recs.map((r, i) => h('div', { class: 'gl', style: { padding: '6px 8px' } },
      h('input', { class: 'input', value: r.codigo, style: { width: '80px', height: '32px' }, oninput: (e) => { r.codigo = e.target.value.replace(/\D/g, ''); } }),
      h('input', { class: 'input', value: r.descricao, style: { height: '32px' }, oninput: (e) => { r.descricao = e.target.value; } }),
      h('button', { class: 'x', onclick: () => { recs.splice(i, 1); desenhaRec(); } }, '×'))),
    h('button', { class: 'btn ghost xs', onclick: () => { recs.push({ codigo: '', descricao: '' }); desenhaRec(); } }, '+ Receita'));
    desenhaRec();
    const salvar = async () => {
      const n = (el) => Number(el.value);
      await store.adminSalvarParametro('aliquota_interna', { PB: n(f.interna) });
      await store.adminSalvarParametro('aliquotas_interestaduais', { ...ai, sul_sudeste: n(f.s7), demais: n(f.d12), importados: n(f.i4) });
      await store.adminSalvarParametro('carga_conv_52_91', { interna: n(f.c52) });
      await store.adminSalvarParametro('tolerancia_conferencia', { valor: n(f.tol) });
      await store.adminSalvarParametro('receitas', recs.filter((r) => r.codigo));
      toast('Parâmetros salvos. Valem para todos a partir do próximo acesso.');
    };
    const parCard = h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h3', null, 'Alíquotas e parâmetros'),
      h('div', { class: 'pgrid' }, campo('Alíquota interna PB (%)', f.interna), campo('Interestadual S/SE (%)', f.s7), campo('Interestadual demais (%)', f.d12), campo('Importados (%)', f.i4),
        campo('Carga Conv. 52/91 (%)', f.c52), campo('Tolerância da conferência (R$)', f.tol)),
      h('div', { class: 'lbl', style: { marginTop: '16px' } }, 'Receitas sugeridas no campo “Receita”'), recBox,
      h('div', { class: 'acts-end' }, h('button', { class: 'btn primary', onclick: salvar }, 'Salvar parâmetros')));

    let q = '', soConferir = false, pag = 0;
    const lista = h('div');
    const busca = h('input', { class: 'input', placeholder: 'Buscar por CEST, NCM ou descrição', style: { height: '36px', maxWidth: '320px' }, oninput: (e) => { q = e.target.value.toLowerCase(); pag = 0; desenhaST(); } });
    const desenhaST = () => {
      const vis = st.filter((t) => (!soConferir || t.conferir) && (!q || t.cest.includes(q) || (t.ncm || []).join(' ').includes(q) || (t.descricao || '').toLowerCase().includes(q)));
      const fatia = vis.slice(pag * 40, pag * 40 + 40);
      lista.replaceChildren(h('div', { class: 'tcard' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, 'CEST'), h('th', null, 'NCM'), h('th', null, 'Descrição'), h('th', { class: 'r' }, 'MVA orig.'), h('th', { class: 'r' }, '4%'), h('th', { class: 'r' }, '7%'), h('th', { class: 'r' }, '12%'), h('th', null, 'Vigência'), h('th', null, ''))),
        h('tbody', null, ...fatia.map((t) => h('tr', { class: 'clic', onclick: () => editarST(t) }, h('td', { class: 'num' }, t.cest), h('td', { class: 'num small' }, (t.ncm || []).join(', ')),
          h('td', null, h('div', { class: 'pn', style: { maxWidth: '300px' } }, t.descricao)), ...['mva_original', 'mva_4', 'mva_7', 'mva_12'].map((c) => h('td', { class: 'r num' }, t[c] ?? '—')),
          h('td', { class: 'num small' }, fmtData(t.vigencia_inicio) + (t.vigencia_fim ? ' a ' + fmtData(t.vigencia_fim) : '')),
          h('td', null, t.conferir ? h('span', { class: 'pill amber' }, 'a conferir') : null)))))),
      h('div', { class: 'acts-end', style: { marginTop: '10px', alignItems: 'center' } }, h('span', { class: 'small muted' }, `${vis.length} itens`),
        h('button', { class: 'btn ghost xs', disabled: pag === 0, onclick: () => { pag--; desenhaST(); } }, '‹'), h('span', { class: 'small' }, `${pag + 1} / ${Math.max(1, Math.ceil(vis.length / 40))}`),
        h('button', { class: 'btn ghost xs', disabled: (pag + 1) * 40 >= vis.length, onclick: () => { pag++; desenhaST(); } }, '›')));
    };
    const editarST = (t) => {
      const novo = !t; t = t || { cest: '', ncm: [], descricao: '', mva_original: null, mva_4: null, mva_7: null, mva_12: null, aliquota: 20, fcp: 0, vigencia_inicio: new Date().toISOString().slice(0, 10), vigencia_fim: null, conferir: false };
      const i = (v, tipo = 'text') => h('input', { class: 'input', type: tipo, step: '0.01', value: v ?? '', style: { height: '34px' } });
      const c = { cest: i(t.cest), ncm: i((t.ncm || []).join(', ')), desc: h('textarea', { class: 'input', rows: '3', style: { height: 'auto', padding: '8px 12px' } }, t.descricao),
        mo: i(t.mva_original, 'number'), m4: i(t.mva_4, 'number'), m7: i(t.mva_7, 'number'), m12: i(t.mva_12, 'number'), vi: i(t.vigencia_inicio, 'date'), vf: i(t.vigencia_fim, 'date') };
      const conf = h('input', { type: 'checkbox', checked: !t.conferir });
      const nv = (el) => (el.value === '' ? null : Number(el.value));
      const fechar = abrirModal(novo ? 'Novo item do Anexo 05' : `CEST ${t.cest}`, [
        h('div', { class: 'pgrid' }, campo('CEST', c.cest), campo('NCM (separe por vírgula)', c.ncm)), campo('Descrição', c.desc),
        h('div', { class: 'pgrid', style: { marginTop: '10px' } }, campo('MVA original (%)', c.mo), campo('MVA 4%', c.m4), campo('MVA 7%', c.m7), campo('MVA 12%', c.m12), campo('Vigência — início', c.vi), campo('Vigência — fim', c.vf)),
        h('label', { class: 'chk', style: { marginTop: '12px' } }, conf, 'Conferido com o Anexo 05')],
      [['Salvar', async () => {
        const r = { id: t.id, cest: c.cest.value.trim(), ncm: c.ncm.value.split(/[,;\s]+/).map((x) => x.replace(/\D/g, '')).filter(Boolean), descricao: c.desc.value.trim(),
          mva_original: nv(c.mo), mva_4: nv(c.m4), mva_7: nv(c.m7), mva_12: nv(c.m12), vigencia_inicio: c.vi.value || new Date().toISOString().slice(0, 10), vigencia_fim: c.vf.value || null, conferir: !conf.checked };
        if (!/^\d{2}\.\d{3}\.\d{2}$/.test(r.cest)) { toast('CEST no formato 00.000.00'); return; }
        await store.adminSalvarST(r); Object.assign(t, r); if (novo) st.push(t); fechar(); desenhaST(); toast('Item salvo.');
      }, 'primary']], true);
    };
    desenhaST();
    // ---- revisão: motivos e modelos de justificativa
    const rv = P.revisao?.modelos?.length ? JSON.parse(JSON.stringify(P.revisao)) : JSON.parse(JSON.stringify(REV_PADRAO));
    const motTa = h('textarea', { class: 'input', rows: '5', style: { height: 'auto', padding: '8px 12px' } }); motTa.value = rv.motivos.join('\n');
    const modBox = h('div');
    const desenhaMod = () => modBox.replaceChildren(...rv.modelos.map((m, i) => h('div', { class: 'gl', style: { display: 'block', marginBottom: '8px' } },
      h('div', { style: { display: 'flex', gap: '8px', marginBottom: '6px' } }, h('input', { class: 'input', value: m.nome, style: { height: '32px' }, oninput: (e) => { m.nome = e.target.value; } }),
        (() => { const s = h('select', { class: 'input', title: 'Para que tipo de empresa', style: { height: '32px', width: '190px', flex: 'none' }, onchange: (e) => { m.para = e.target.value; } },
          ...[['todas', 'Todas as empresas'], ['industria', 'Indústria'], ['alimentos', 'Indústria de alimentos'], ['comercio', 'Comércio']].map(([v, t]) => h('option', { value: v }, t))); s.value = m.para || 'todas'; return s; })(),
        h('button', { class: 'x', title: 'Remover', onclick: () => { rv.modelos.splice(i, 1); desenhaMod(); } }, '×')),
      (() => { const t = h('textarea', { class: 'input', rows: '4', style: { height: 'auto', padding: '8px 12px', fontSize: '12px' }, oninput: (e) => { m.texto = e.target.value; } }); t.value = m.texto; return t; })())),
    h('button', { class: 'btn ghost xs', onclick: () => { rv.modelos.push({ id: 'M' + Date.now(), nome: 'Novo modelo', texto: '' }); desenhaMod(); } }, '+ Modelo'));
    desenhaMod();
    const revCard = h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h3', null, 'Revisão de fatura (Fronteira)'),
      h('label', { class: 'lbl' }, 'Motivos (um por linha, como aparecem na SEFAZ)'), motTa,
      h('label', { class: 'lbl', style: { marginTop: '14px' } }, 'Modelos de justificativa — use {cnae} e {devido} para o sistema preencher'), modBox,
      h('div', { class: 'acts-end' }, h('button', { class: 'btn primary', onclick: async () => {
        rv.motivos = motTa.value.split('\n').map((x) => x.trim()).filter(Boolean);
        await store.adminSalvarParametro('revisao', rv); limparCacheFiscal(); toast('Motivos e modelos salvos.');
      } }, 'Salvar revisão')));
    return h('div', null, parCard, revCard, h('div', { class: 'card' }, h('h3', null, 'Anexo 05 — MVA da substituição tributária'),
      h('div', { class: 'small muted', style: { margin: '-6px 0 12px' } }, 'Para mudar uma MVA a partir de uma data, feche a vigência do item atual e crie um novo com a data de início.'),
      h('div', { class: 'toolbar' }, busca, h('label', { class: 'chk' + (soConferir ? ' on' : '') }, h('input', { type: 'checkbox', onchange: (e) => { soConferir = e.target.checked; pag = 0; desenhaST(); e.target.parentElement.classList.toggle('on', soConferir); } }), 'Só os “a conferir”'),
        h('div', { class: 'grow' }), h('button', { class: 'btn ghost sm', onclick: () => editarST(null) }, '+ Novo item')), lista));
  }

  async function avisos() {
    const lst = await store.avisos();
    const editar = (a) => {
      const novo = !a; a = a || { titulo: '', texto: '', nivel: 'info', ativo: true };
      const t = h('input', { class: 'input', value: a.titulo }); const tx = h('textarea', { class: 'input', rows: '4', style: { height: 'auto', padding: '10px 14px' } }, a.texto);
      const at = h('input', { type: 'checkbox', checked: a.ativo }); const nivel = h('select', { class: 'input' }, h('option', { value: 'info' }, 'Informação (azul)'), h('option', { value: 'atencao' }, 'Atenção (amarelo)')); nivel.value = a.nivel;
      const fechar = abrirModal(novo ? 'Novo aviso' : 'Editar aviso', [h('label', { class: 'lbl' }, 'Título'), t, h('label', { class: 'lbl', style: { marginTop: '10px' } }, 'Texto'), tx,
        h('label', { class: 'lbl', style: { marginTop: '10px' } }, 'Tipo'), nivel, h('label', { class: 'chk', style: { marginTop: '12px' } }, at, 'Mostrar para os usuários')],
      [...(novo ? [] : [['Excluir', async () => { if (!(await confirmar({ titulo: 'Excluir aviso?', texto: a.titulo, ok: 'Excluir', perigo: true }))) return; await store.adminExcluirAviso(a.id); fechar(); ir('avisos'); }, 'ghost']]),
        ['Salvar', async () => { if (!t.value.trim()) { t.focus(); return; } await store.adminSalvarAviso({ id: a.id, titulo: t.value.trim(), texto: tx.value.trim(), nivel: nivel.value, ativo: at.checked }); fechar(); ir('avisos'); toast('Aviso salvo.'); }, 'primary']]);
    };
    return h('div', null, h('div', { class: 'toolbar' }, h('div', { class: 'small muted' }, 'Avisos ativos aparecem numa faixa no topo para todos os usuários.'), h('div', { class: 'grow' }), h('button', { class: 'btn primary sm', onclick: () => editar(null) }, '+ Novo aviso')),
      lst.length ? h('div', { class: 'tcard' }, h('table', { class: 'tbl res' }, h('tbody', null, ...lst.map((a) => h('tr', { class: 'clic', onclick: () => editar(a) },
        h('td', null, h('b', null, a.titulo), h('div', { class: 'small muted pn' }, a.texto)), h('td', null, h('span', { class: 'pill ' + (a.nivel === 'atencao' ? 'amber' : 'blue') }, a.nivel === 'atencao' ? 'Atenção' : 'Informação')),
        h('td', null, h('span', { class: 'pill ' + (a.ativo ? 'green' : '') }, a.ativo ? 'Visível' : 'Oculto')), h('td', { class: 'num small muted' }, fmtDataHora(a.criado_em))))))) : h('div', { class: 'card allok' }, 'Nenhum aviso.'));
  }

  async function versao() {
    return h('div', null, h('div', { class: 'kpis' }, h('div', { class: 'kpi blue' }, h('div', { class: 'small muted' }, 'Versão publicada'), h('div', { class: 'v' }, 'apura. ' + VERSAO))),
      ...NOVIDADES.map((n) => h('div', { class: 'card', style: { marginBottom: '12px' } }, h('h3', null, `Versão ${n.versao} · ${fmtData(n.data)}`), h('ul', { class: 'lista' }, ...n.itens.map((i) => h('li', null, i))))),
      h('div', { class: 'msg info slim' }, 'Para publicar uma versão nova: arraste a pasta atualizada no Netlify (Deploys). Mantenha o arquivo js/config.js com os seus dados do Supabase.'));
  }

  await desenha();
  return raiz;
}

// ---------------------------------------------------------------------- suporte (todos os usuários)
export async function abrirSuporte(store, contexto = '', pre = {}) {
  const meus = await store.meusChamados().catch(() => []);
  let cat = pre.categoria || 'duvida';
  const seg = h('div', { class: 'seg', style: { marginBottom: '12px' } });
  const desenhaSeg = () => seg.replaceChildren(...[['duvida', 'Dúvida'], ['problema', 'Problema'], ['sugestao', 'Sugestão ou pedido']].map(([k, t]) => h('button', { class: cat === k ? 'on' : '', onclick: () => { cat = k; desenhaSeg(); } }, t)));
  desenhaSeg();
  const assunto = h('input', { class: 'input', placeholder: 'Resumo em poucas palavras', maxlength: '120' });
  const msg = h('textarea', { class: 'input', rows: '4', style: { height: 'auto', padding: '10px 14px' }, placeholder: pre.dica || 'Conte o que aconteceu ou o que você precisa.' });
  if (pre.assunto) assunto.value = pre.assunto;
  // anexos: até 5 arquivos de até 10 MB (print, planilha, PDF...)
  let arquivos = [];
  const lista = h('div', { class: 'anexos small' });
  const desenhaAnexos = () => lista.replaceChildren(...arquivos.map((f, i) => h('span', { class: 'anx' }, '📎 ' + f.name, h('button', { type: 'button', title: 'Tirar', onclick: () => { arquivos.splice(i, 1); desenhaAnexos(); } }, '×'))));
  const inpArq = h('input', { type: 'file', multiple: true, id: 'sup-anexo', style: { display: 'none' }, onchange: (ev) => {
    for (const f of ev.target.files) {
      if (arquivos.length >= 5) { toast('No máximo 5 anexos por chamado.'); break; }
      if (f.size > 10 * 1024 * 1024) { toast(`${f.name} passa de 10 MB.`); continue; }
      arquivos.push(f);
    }
    ev.target.value = ''; desenhaAnexos();
  } });
  const btnAnexo = h('button', { type: 'button', class: 'btn ghost sm', id: 'sup-anexar', onclick: () => inpArq.click() }, '📎 Anexar arquivo');
  const hist = meus.length ? h('details', { style: { marginTop: '14px' } }, h('summary', { class: 'small', style: { cursor: 'pointer', fontWeight: 600 } }, `Meus chamados (${meus.length})`),
    ...meus.slice(0, 10).map((c) => h('div', { class: 'gl', style: { marginTop: '8px', display: 'block' } }, h('div', null, h('b', null, c.assunto), ' ', h('span', { class: 'pill ' + ({ aberto: 'amber', respondido: 'blue', resolvido: 'green' }[c.status]) }, c.status)),
      h('div', { class: 'small muted' }, fmtDataHora(c.criado_em)), c.resposta ? h('div', { class: 'carta small', style: { marginTop: '6px' } }, 'Resposta: ' + c.resposta) : null))) : null;
  const fechar = abrirModal('Falar com o suporte', [seg, h('label', { class: 'lbl' }, 'Assunto'), assunto, h('label', { class: 'lbl', style: { marginTop: '10px' } }, 'Mensagem'), msg,
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '10px' } }, btnAnexo, inpArq, lista),
    h('div', { class: 'small muted', style: { marginTop: '8px' } }, 'Não envie senhas. O suporte só vê o que você escrever e anexar aqui.'), hist],
  [['Enviar', async () => {
    if (!assunto.value.trim()) { assunto.focus(); return; }
    try { await store.abrirChamado({ categoria: cat, assunto: assunto.value.trim(), mensagem: msg.value.trim(), contexto }, arquivos); } catch (e) { toast(e.message); return; }
    fechar(); toast('Chamado enviado. A resposta aparece aqui em “Falar com o suporte”.');
  }, 'primary']], true);
}
