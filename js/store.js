// apura. — camada de dados
// Dois "motores" com a mesma interface:
//   SupabaseStore: dados reais, salvos na nuvem, isolados por usuário (RLS no banco)
//   DemoStore:     dados fictícios em memória (modo demonstração) — nada é salvo
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { demoSeed } from './demo-data.js';

export const configurado = () =>
  /^https:\/\/.+/.test(SUPABASE_URL || '') && (SUPABASE_ANON_KEY || '').length > 20;

function erroAmigavel(e) {
  const m = String(e?.message || e || '');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'E-mail ainda não confirmado. Use o link do convite.';
  if (/Password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  if (/duplicate key.*cnpj|empresas_owner_cnpj_key/i.test(m)) return 'Você já cadastrou uma empresa com este CNPJ.';
  if (/funcionarios_cpf/i.test(m)) return 'Já existe um funcionário com este CPF nesta empresa.';
  if (/funcionarios.*(does not exist|schema cache|Could not find)|(does not exist|Could not find).*funcionarios/i.test(m)) return 'Rode o SQL da versão 1.15 (schema_v17.sql) no Supabase para usar o cadastro de funcionários.';
  if (/Cannot coerce the result to a single JSON object|JSON object requested|PGRST116/i.test(m)) return SEM_PERMISSAO;
  if (/row-level security|violates row-level|permission denied/i.test(m)) return 'Você não tem permissão para alterar isso neste escritório. Fale com o responsável pelo departamento.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.';
  if (/JWT|session|not authenticated|autenticado/i.test(m)) return 'Sua sessão expirou. Entre novamente.';
  return 'Não foi possível concluir: ' + m;
}
const ok = ({ data, error }) => { if (error) throw new Error(erroAmigavel(error)); return data; };
// apagar/alterar que o banco recusou pelas regras de acesso volta sem erro e sem nenhuma linha: avisa em vez de fingir que fez
const SEM_PERMISSAO = 'Você não tem permissão para mudar isso: só quem criou ou o responsável pelo departamento. Nada foi alterado.';
const feito = (r) => { const d = ok(r); if (Array.isArray(d) && !d.length) throw new Error(SEM_PERMISSAO); return d; };
const semTabela = (e) => /does not exist|schema cache|Could not find/i.test(String(e?.message || ''));
const PRECISA_V7 = 'Rode o SQL da versão 1.7 (schema_v7.sql) no Supabase para salvar o preenchimento e o histórico da auditoria.';
const PRECISA_V5 = 'Rode o SQL da versão 1.6 (schema_v5.sql) no Supabase para usar escritórios, compartilhamento e atividades.';
const PRECISA_V23 = 'Rode o SQL da versão 1.25.0 (schema_v23.sql) no Supabase para usar pedidos, notas, certidões e a agenda da Área do Cliente.';
const PRECISA_V25 = 'Rode o SQL da versão 1.25.2 (schema_v25.sql) no Supabase para usar o Pix e o cofre do certificado.';
const PRECISA_V21 = 'Rode o SQL da versão 1.24.0 (schema_v21.sql) no Supabase para usar guias, comunicados e mensagens da Área do Cliente.';
const PRECISA_V27 = 'Rode o SQL da versão 1.28.0 (schema_v27.sql) no Supabase para usar holerites, processos, boas-vindas e a leitura dos comunicados.';
const PRECISA_V20 = 'Rode o SQL da versão 1.23.5 (schema_v20.sql) no Supabase para usar a Área do Cliente.';
const PRECISA_V18 = 'Rode o SQL da versão 1.21 (schema_v18.sql) no Supabase para usar escritório compartilhado, favoritas e convenções.';
const PRECISA_V29 = 'Rode o SQL da versão 1.29 (schema_v29.sql) no Supabase para usar este recurso do Monitoramento.';
const PRECISA_V19 = 'Rode o SQL da versão 1.22 (schema_v19.sql) no Supabase para usar o Controle de entradas.';
export const AVISO_EXCLUIR_NOTA = 'Esse lançamento só pode ser excluído pelo usuário que deu entrada ou pelo gestor do departamento.';
const msgSql = (e) => String(e?.message || e || '').replace(/^.*?ERROR:\s*/, '');

// ============================ SUPABASE ============================
// gzip pelo navegador (CompressionStream); sem suporte, guarda sem compactar
export async function gzip(bytes) { if (typeof CompressionStream === 'undefined') return bytes; const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')); return new Uint8Array(await new Response(cs).arrayBuffer()); }
export async function gunzip(bytes) { if (bytes[0] !== 0x1f || bytes[1] !== 0x8b || typeof DecompressionStream === 'undefined') return bytes; const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')); return new Uint8Array(await new Response(ds).arrayBuffer()); }
export class SupabaseStore {
  constructor(client) { this.sb = client; this.demo = false; }

  static async criar() {
    let mod;
    if (window.__APURA_SUPABASE_MODULE__) mod = window.__APURA_SUPABASE_MODULE__; // usado só nos testes
    else mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    const client = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    });
    return new SupabaseStore(client);
  }

  // ---- autenticação ----
  async sessao() { const { data } = await this.sb.auth.getSession(); return data.session; }
  aoMudarAuth(cb) { return this.sb.auth.onAuthStateChange((evt, sess) => cb(evt, sess)); }
  async entrar(email, senha) {
    try { return ok(await this.sb.auth.signInWithPassword({ email: email.trim(), password: senha })); }
    catch (e) { throw new Error(erroAmigavel(e)); }
  }
  async sair() { await this.sb.auth.signOut(); }
  async esqueciSenha(email) {
    const redirectTo = location.origin + location.pathname;
    try { ok(await this.sb.auth.resetPasswordForEmail(email.trim(), { redirectTo })); }
    catch (e) { throw new Error(erroAmigavel(e)); }
  }
  async definirSenha(senha, nome) {
    try {
      ok(await this.sb.auth.updateUser({ password: senha, data: nome ? { nome } : undefined }));
      if (nome) {
        const s = await this.sessao();
        ok(await this.sb.from('perfis').update({ nome }).eq('id', s.user.id));
      }
    } catch (e) { throw new Error(erroAmigavel(e)); }
  }
  async perfil() {
    const s = await this.sessao(); if (!s) return null;
    const { data } = await this.sb.from('perfis').select('nome').eq('id', s.user.id).maybeSingle();
    return { id: s.user.id, email: s.user.email, nome: data?.nome || s.user.user_metadata?.nome || s.user.email.split('@')[0], chamar: s.user.user_metadata?.chamar || null };
  }
  // como a pessoa quer ser chamada: fica na conta (vale em qualquer computador), perguntado uma vez só
  async salvarChamar(nome) {
    try { ok(await this.sb.auth.updateUser({ data: { chamar: nome } })); } catch (e) { throw new Error(erroAmigavel(e)); }
  }

  // ---- empresas ----
  async empresas() { return ok(await this.sb.from('empresas').select('*').order('razao')); }
  async salvarEmpresa(e) {
    // colunas novas (cnae, iss_dia, travas): se o SQL da versão ainda não foi rodado, salva sem elas
    let x = { ...e }; const faltou = [];
    const marca = (r) => { if (faltou.length && r) Object.defineProperty(r, 'colunasFaltando', { value: faltou, enumerable: false }); return r; };
    for (let i = 0; i < 4; i++) {
      try { return marca(await this._salvarEmpresa(x)); }
      catch (err) {
        const col = ['cnae', 'iss_dia', 'travas', 'escritorio_id', 'departamentos', 'perfil_fiscal'].find((c) => new RegExp(c, 'i').test(err.message) && c in x);
        if (!col) throw err; delete x[col]; faltou.push(col);
      }
    }
    return marca(await this._salvarEmpresa(x));
  }
  async _salvarEmpresa(e) {
    const campos = { ...e }; for (const k of ['owner', 'criado_em', 'atualizado_em', 'compartilhada', 'deOutro', 'meuEscritorio', 'modulo', 'receita']) delete campos[k];
    if (campos.id) {
      const id = campos.id; delete campos.id;
      return ok(await this.sb.from('empresas').update(campos).eq('id', id).select().single());
    }
    delete campos.id;
    return ok(await this.sb.from('empresas').insert(campos).select().single());
  }
  async excluirEmpresa(id) { feito(await this.sb.from('empresas').delete().eq('id', id).select('id')); }


  // ---- acesso / v2 ----
  async acesso() {
    const { data, error } = await this.sb.rpc('apura_registrar_acesso');
    if (error) { if (/function .* does not exist|Could not find the function/i.test(error.message)) return { bloqueado: false, admin: false, semV2: true }; throw new Error(erroAmigavel(error)); }
    return data || { bloqueado: false, admin: false };
  }
  async parametros() { const { data, error } = await this.sb.from('parametros').select('*'); if (error) return []; return data; }
  async tabelaST() {
    const out = []; for (let de = 0; ; de += 1000) {
      const { data, error } = await this.sb.from('tabela_st').select('*').order('cest').range(de, de + 999);
      if (error) return out; out.push(...data); if (data.length < 1000) return out;
    }
  }
  async avisos() { const { data, error } = await this.sb.from('avisos').select('*').order('criado_em', { ascending: false }); return error ? [] : data; }
  // ---- fronteira ----
  async aprendidos(ids) {
    const lista = [].concat(ids); const out = [];
    for (let de = 0; ; de += 1000) {
      const r = ok(await this.sb.from('produtos_aprendidos').select('id,empresa_id,chave,classificacao,descricao,ncm,atualizado_em').in('empresa_id', lista).order('atualizado_em').range(de, de + 999));
      out.push(...r); if (r.length < 1000) return out;
    }
  }
  async excluirAprendido(id) { ok(await this.sb.from('produtos_aprendidos').delete().eq('id', id)); }
  async aprender(empresaId, lista) {
    if (!lista.length) return;
    const linhas = lista.map((x) => ({ empresa_id: empresaId, chave: x.chave, descricao: x.descricao || '', ncm: x.ncm || '', classificacao: x.classe, atualizado_em: new Date().toISOString() }));
    ok(await this.sb.from('produtos_aprendidos').upsert(linhas, { onConflict: 'empresa_id,chave' }));
  }
  async excluirGuia(id) { ok(await this.sb.from('guias').delete().eq('id', id)); }
  async salvarGuia(g) {
    const { id, ...resto } = g;
    const vai = async (x) => (id ? this.sb.from('guias').update(x).eq('id', id).select().single() : this.sb.from('guias').insert(x).select().single());
    let r = await vai(resto);
    if (r.error && /apuracao_id|dados/i.test(r.error.message)) { const x = { ...resto }; delete x.apuracao_id; delete x.dados; r = await vai(x); }
    return ok(r);
  }
  async apuracoes(empresaId, competencia) {
    return ok(await this.sb.from('apuracoes').select('id,modo,status,dados->>receita,resultado,criado_em,atualizado_em').eq('empresa_id', empresaId).eq('competencia', competencia).order('criado_em', { ascending: false }));
  }
  // faturas/apurações completas de uma competência (com os dados para reabrir)
  async faturas(empresaId, competencia) {
    return ok(await this.sb.from('apuracoes').select('*').eq('empresa_id', empresaId).eq('competencia', competencia).order('criado_em', { ascending: false }));
  }
  async apuracao(id) { return ok(await this.sb.from('apuracoes').select('*').eq('id', id).maybeSingle()); }
  // resumo de várias empresas e meses (sem os dados pesados) — relatórios, comparações e fechamento
  async resumos(empresaIds, de, ate) {
    const ids = [].concat(empresaIds); if (!ids.length) return [];
    const out = [];
    for (let i = 0; ; i += 1000) {
      const r = ok(await this.sb.from('apuracoes').select('id,empresa_id,competencia,status,modo,resultado,criado_em,atualizado_em,modulo:dados->>modulo,receita:dados->>receita')
        .in('empresa_id', ids).gte('competencia', de).lte('competencia', ate).order('competencia').range(i, i + 999));
      out.push(...r); if (r.length < 1000) return out;
    }
  }
  async guiasDe(empresaIds) { const ids = [].concat(empresaIds); if (!ids.length) return []; return ok(await this.sb.from('guias').select('*').in('empresa_id', ids).order('vencimento')); }
  // ---- usuário, escritórios e compartilhamento (v5) ----
  async eu() { return (await this.sessao())?.user?.id || null; }
  async escritorios() { const { data, error } = await this.sb.from('escritorios').select('*').order('nome'); if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); } return data; }
  async salvarEscritorio(x) { const { id, owner, criado_em, ...r } = x; void owner; void criado_em; const res = id ? await this.sb.from('escritorios').update(r).eq('id', id).select().single() : await this.sb.from('escritorios').insert(r).select().single(); if (res.error && semTabela(res.error)) throw new Error(PRECISA_V5); return ok(res); }
  async excluirEscritorio(id) { feito(await this.sb.from('escritorios').delete().eq('id', id).select('id')); }
  async participacoes() { const eu = await this.eu(); const { data, error } = await this.sb.from('empresa_membros').select('*').eq('user_id', eu); if (error) return []; return data; }
  async salvarParticipacao(empresaId, escritorioId) { const eu = await this.eu(); ok(await this.sb.from('empresa_membros').update({ escritorio_id: escritorioId }).eq('empresa_id', empresaId).eq('user_id', eu)); }
  async sairEmpresa(empresaId) { const eu = await this.eu(); ok(await this.sb.from('empresa_membros').delete().eq('empresa_id', empresaId).eq('user_id', eu)); }
  async membros(empresaId) { const { data, error } = await this.sb.rpc('apura_membros', { e: empresaId }); if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); } return data || []; }
  async removerMembro(empresaId, userId) { feito(await this.sb.from('empresa_membros').delete().eq('empresa_id', empresaId).eq('user_id', userId).select('user_id')); }
  async gerarCodigo(empresaId) { const { data, error } = await this.sb.rpc('apura_gerar_codigo', { e: empresaId }); if (error) throw new Error(semTabela(error) ? PRECISA_V5 : msgSql(error)); return data; }
  async usarCodigo(codigo, escritorioId) { const { data, error } = await this.sb.rpc('apura_usar_codigo', { c: codigo, esc: escritorioId || null }); if (error) throw new Error(semTabela(error) ? PRECISA_V5 : msgSql(error)); return data; }
  // ---- atividades (lembretes) ----
  // ---- preenchimento para declarações (contador / dados de EFD da empresa)
  async preench(chave) {
    const { data, error } = await this.sb.from('preenchimentos').select('*').eq('chave', chave).order('atualizado_em', { ascending: false });
    if (error) { if (semTabela(error)) return null; throw new Error(erroAmigavel(error)); }
    return data?.[0]?.dados || null;
  }
  async salvarPreench(chave, empresaId, dados) {
    const r = await this.sb.from('preenchimentos').upsert({ chave, empresa_id: empresaId || null, dados, atualizado_em: new Date().toISOString() }, { onConflict: 'owner,chave' }).select();
    if (r.error && semTabela(r.error)) throw new Error(PRECISA_V7);
    return ok(r);
  }
  async auditorias(empresaId) {
    const { data, error } = await this.sb.from('auditorias').select('id,empresa_id,competencia,fontes,resumo,criado_em').eq('empresa_id', empresaId).order('competencia', { ascending: false }).limit(24);
    if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); }
    return data;
  }
  async salvarAuditoria(a) {
    const r = await this.sb.from('auditorias').insert(a).select().single();
    if (r.error && semTabela(r.error)) throw new Error(PRECISA_V7);
    return ok(r);
  }
  async atividades() { const { data, error } = await this.sb.from('atividades').select('*').order('titulo'); if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); } return data; }
  async salvarAtividade(a) { const { id, owner, criado_em, atualizado_em, ...r } = a; void owner; void criado_em; void atualizado_em; const res = id ? await this.sb.from('atividades').update(r).eq('id', id).select().single() : await this.sb.from('atividades').insert(r).select().single(); if (res.error && semTabela(res.error)) throw new Error(PRECISA_V5); return ok(res); }
  async excluirAtividade(id) { feito(await this.sb.from('atividades').delete().eq('id', id).select('id')); }
  async feitas(de, ate) { const { data, error } = await this.sb.from('atividades_feitas').select('*').gte('competencia', de).lte('competencia', ate); if (error) return []; return data; }
  async marcarFeita(f) { const r = await this.sb.from('atividades_feitas').insert(f).select().single(); if (r.error && /comentario/i.test(r.error.message || '')) throw new Error('Rode o SQL da versão 1.6.4 (schema_v6.sql) no Supabase para salvar o comentário.'); return ok(r); }
  async desmarcarFeita(id) { feito(await this.sb.from('atividades_feitas').delete().eq('id', id).select('id')); }
  // ---- aviso de edição da fatura ----
  async travarEdicao(apId, nome) { const eu = await this.eu(); await this.sb.from('apuracoes').update({ editando_por: eu, editando_nome: nome || '', editando_em: new Date().toISOString() }).eq('id', apId); }
  async liberarEdicao(apId) { const eu = await this.eu(); await this.sb.from('apuracoes').update({ editando_por: null, editando_em: null }).eq('id', apId).eq('editando_por', eu); }
  // ---- regimes especiais ----
  async regimes(empresaIds) {
    const ids = [].concat(empresaIds); if (!ids.length) return [];
    const { data, error } = await this.sb.from('regimes').select('*').in('empresa_id', ids).order('criado_em');
    if (error) { if (/regimes|does not exist|schema cache/i.test(error.message)) return []; throw new Error(erroAmigavel(error)); }
    return data;
  }
  async salvarRegime(r) {
    const { id, owner, criado_em, atualizado_em, ...resto } = r; void owner; void criado_em; void atualizado_em;
    const res = id ? await this.sb.from('regimes').update(resto).eq('id', id).select().single() : await this.sb.from('regimes').insert(resto).select().single();
    if (res.error && /regimes|does not exist|schema cache/i.test(res.error.message)) throw new Error('Rode o SQL da versão 1.5 (schema_v4.sql) no Supabase para salvar regimes especiais.');
    return ok(res);
  }
  async excluirRegime(id) { feito(await this.sb.from('regimes').delete().eq('id', id).select('id')); }
  async enviarTermo(empresaId, arquivo) {
    const s = await this.sessao();
    const nome = arquivo.name.normalize('NFD').replace(/[^\w.-]+/g, '_');
    const caminho = `${s.user.id}/${empresaId}/${Date.now()}-${nome}`;
    const { error } = await this.sb.storage.from('termos').upload(caminho, arquivo, { contentType: 'application/pdf', upsert: false });
    if (error) throw new Error(/bucket|not found/i.test(error.message) ? 'Rode o SQL da versão 1.5 (schema_v4.sql) para guardar o PDF do termo.' : erroAmigavel(error));
    return caminho;
  }
  async linkTermo(caminho) { const { data, error } = await this.sb.storage.from('termos').createSignedUrl(caminho, 300); if (error) throw new Error(erroAmigavel(error)); return data.signedUrl; }
  async apagarTermo(caminho) { if (caminho) await this.sb.storage.from('termos').remove([caminho]); }
  async rascunho(empresaId, competencia, modulo) {
    const r = ok(await this.sb.from('apuracoes').select('id,dados,atualizado_em').eq('empresa_id', empresaId).eq('competencia', competencia).eq('status', 'rascunho').order('atualizado_em', { ascending: false }));
    return r.find((x) => x.dados?.modulo === modulo) || null;
  }
  async excluirApuracao(id) { ok(await this.sb.from('apuracoes').delete().eq('id', id)); }
  async salvarApuracao(a) {
    const { id, ...resto } = a;
    if (id) return ok(await this.sb.from('apuracoes').update(resto).eq('id', id).select('id').single());
    return ok(await this.sb.from('apuracoes').insert(resto).select('id').single());
  }
  // ---- 1.8.0: arquivos TXT guardados (compactados, últimas 3 competências por módulo) ----
  async guardarArquivo(empresaId, modulo, comp, bytes) {
    const gz = await gzip(bytes); const pasta = `${empresaId}/${modulo}`; const caminho = `${pasta}/${comp}.txt.gz`;
    const { error } = await this.sb.storage.from('arquivos').upload(caminho, new Blob([gz]), { contentType: 'application/gzip', upsert: true });
    if (error) throw new Error(/bucket|not found/i.test(error.message) ? 'Execute o SQL da versão 1.8.0 (schema_v10.sql) para guardar os arquivos.' : erroAmigavel(error));
    const { data } = await this.sb.storage.from('arquivos').list(pasta, { limit: 100 });
    const velhos = (data || []).map((x) => x.name).filter((n) => /\.txt\.gz$/.test(n)).sort().reverse().slice(3);
    if (velhos.length) await this.sb.storage.from('arquivos').remove(velhos.map((n) => `${pasta}/${n}`));
    return caminho;
  }
  async arquivosGuardados(empresaId, modulo) { const { data, error } = await this.sb.storage.from('arquivos').list(`${empresaId}/${modulo}`, { limit: 100 }); if (error) return []; return (data || []).map((x) => x.name.replace('.txt.gz', '')).sort().reverse(); }
  async lerArquivo(empresaId, modulo, comp) {
    const { data, error } = await this.sb.storage.from('arquivos').download(`${empresaId}/${modulo}/${comp}.txt.gz`);
    if (error || !data) return null; return gunzip(new Uint8Array(await data.arrayBuffer()));
  }
  // ---- 1.8.0: histórico de preços ----
  async salvarPrecos(lista) {
    if (!lista.length) return;
    for (let i = 0; i < lista.length; i += 500) { const { error } = await this.sb.from('precos').upsert(lista.slice(i, i + 500), { onConflict: 'empresa_id,chave_nota,chave_prod', ignoreDuplicates: true }); if (error) { if (semTabela(error)) return; throw new Error(erroAmigavel(error)); } }
  }
  async precos(empresaIds, { de } = {}) {
    let q = this.sb.from('precos').select('*').in('empresa_id', [].concat(empresaIds)).order('data', { ascending: true }).limit(5000);
    if (de) q = q.gte('competencia', de);
    const { data, error } = await q; if (error) return []; return data;
  }
  // ---- 1.17.2: NFS-e do mês com as notas (painel de impostos recalcula direto das notas)
  async nfseDoMes(ids, comp) { const l = [].concat(ids); if (!l.length) return []; return ok(await this.sb.from('apuracoes').select('id,empresa_id,status,competencia,dados').in('empresa_id', l).eq('competencia', comp).eq('dados->>modulo', 'nfse')); }
  // ---- 1.15.0: Departamento Pessoal — funcionários (tabela funcionarios, schema_v17.sql)
  async funcionarios(empresaId) { return this._privado(ok(await this.sb.from('funcionarios').select('*').eq('empresa_id', empresaId).order('nome', { ascending: true }))); }
  async funcionariosDe(ids) {
    const l = [].concat(ids); if (!l.length) return []; const out = [];
    for (let i = 0; ; i += 1000) { const r = ok(await this.sb.from('funcionarios').select('id,empresa_id,nome,admissao,ferias,dados,situacao,demissao,rescisao').in('empresa_id', l).range(i, i + 999)); out.push(...r); if (r.length < 1000) break; }
    return this._privado(out);
  }
  async salvarFuncionario(f) {
    const { id, criado_em, atualizado_em, criado_por, salarioRestrito, ...resto } = f; // eslint-disable-line no-unused-vars
    if (id) return ok(await this.sb.from('funcionarios').update(resto).eq('id', id).select('*').single());
    return ok(await this.sb.from('funcionarios').insert(resto).select('*').single());
  }
  async excluirFuncionario(id) { feito(await this.sb.from('funcionarios').delete().eq('id', id).select('id')); }
  async modulosFeitos(empresaId, modulo) { const r = ok(await this.sb.from('apuracoes').select('id,competencia,status,resultado,dados,atualizado_em').eq('empresa_id', empresaId).eq('dados->>modulo', modulo).order('competencia', { ascending: false }).limit(240)); return r.filter((x) => (x.dados?.modulo || x.modulo) === modulo); }
  // ---- 1.10.0: certificado digital por empresa e Captura de notas (Edge Functions no servidor)
  async _funcao(nome, body) {
    // roda em São Paulo (a SEFAZ recusa conexões de fora); se essa chamada não sair, tenta pelo caminho normal
    let { data, error } = await this.sb.functions.invoke(nome, { body, region: 'sa-east-1' });
    if (error && /Failed to send|FunctionsFetchError/i.test(error.message || error.name || '')) ({ data, error } = await this.sb.functions.invoke(nome, { body }));
    if (error) {
      let m = error.message || 'Falha na função do servidor';
      try { const j = await error.context?.json?.(); if (j?.erro) m = j.erro; } catch { /* sem corpo */ }
      if (/Failed to send|NOT_FOUND|not found|404|FunctionsFetchError/i.test(m)) m = 'A função do servidor ainda não foi publicada no Supabase (veja o passo a passo da versão 1.10.0).';
      throw new Error(m);
    }
    if (data?.erro) throw new Error(data.erro);
    return data;
  }
  async certificados(empresaIds) {
    const ids = [].concat(empresaIds);
    let { data, error } = await this.sb.from('certificados').select('empresa_id,titular,cnpj,validade,enviado_em,origem').in('empresa_id', ids);
    if (error) ({ data, error } = await this.sb.from('certificados').select('empresa_id,titular,cnpj,validade,enviado_em').in('empresa_id', ids)); // antes do schema_v33
    if (error) return []; return data;
  }
  // certificado enviado pelo próprio cliente (app) e aprovação do escritório
  async certClienteEnviar(emp, bytes, senha) { let s2 = ''; for (let i = 0; i < bytes.length; i += 8192) s2 += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return this._nfse({ acao: 'cert_enviar', empresa: emp, pfx_b64: btoa(s2), senha }); }
  async certClienteRemover(emp) { const { error } = await this.sb.rpc('apura_cli_cert_remover', { p_empresa: emp }); if (error) throw new Error(error.message); }
  async certPendente(emp) { const { data, error } = await this.sb.rpc('apura_cert_pendente', { p_empresa: emp }); if (error) return null; return data || null; }
  async certAprovar(emp) { return this._nfse({ acao: 'cert_aprovar', empresa: emp }); }
  async certRecusar(emp) { const { error } = await this.sb.rpc('apura_cert_recusar', { p_empresa: emp }); if (error) throw new Error(error.message); }
  async enviarCertificado(empresaId, bytes, senha) { let s2 = ''; for (let i = 0; i < bytes.length; i += 8192) s2 += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return this._funcao('apura-certificado', { empresa_id: empresaId, pfx_b64: btoa(s2), senha }); }
  async removerCertificado(empresaId) { return this._funcao('apura-certificado', { acao: 'remover', empresa_id: empresaId }); }
  // NF-e e CT-e pelo Netlify (em partes, até terminar); NFS-e pelo Supabase
  async capturar(empresaId, servicos, aoAndar) {
    const conta = { nfe: 0, cte: 0, nfse_prest: 0, nfse_tom: 0, canceladas: 0 }; const vistas = new Set(); const canc = new Set(); const msgs = []; const falhas = [];
    const somar = (r) => {
      if (r.chaves) { for (const k of r.chaves) if (!vistas.has(k)) { vistas.add(k); const t = k.split(':')[0]; if (t in conta) conta[t]++; } for (const k of r.canceladas || []) canc.add(k); for (const k of r.ignoradas || []) if (vistas.delete(k)) { const t = k.split(':')[0]; if (t in conta) conta[t]--; } }
      else for (const k in r.conta || {}) if (k in conta) conta[k] += r.conta[k] || 0;
      for (const m of r.mensagens || []) if (!msgs.includes(m)) msgs.push(m);
      for (const f of r.falhas || []) if (!falhas.includes(f)) falhas.push(f);
    };
    const sef = servicos.filter((s) => s === 'nfe' || s === 'cte');
    if (sef.length) {
      try { for (let i = 0; i < 20; i++) { aoAndar?.(i + 1); const r = await this._netlify({ acao: 'capturar', empresa_id: empresaId, servicos: sef }); somar(r); if (!r.continuar) break; } }
      catch (e) { if (/certificado/i.test(e.message) && !/SEFAZ/.test(e.message) && !servicos.includes('nfse')) throw e; for (const f of sef) if (!falhas.includes(f)) falhas.push(f); msgs.push('NF-e/CT-e: ' + e.message); }
    }
    let nfseMais = false;
    if (servicos.includes('nfse')) {
      // 1.31: em lote — repete enquanto o Ambiente Nacional tiver notas (cada chamada traz até ~1.000)
      // 1.31: primeiro pelo Netlify (Node, o mesmo caminho da emissão); se o Netlify não responder, pela função do Supabase
      let viaNode = true;
      try { for (let i = 0; i < 20; i++) { aoAndar?.(i + 1); const r = await this._netlify({ acao: 'capturar', empresa_id: empresaId, servicos: ['nfse'] }); somar(r); nfseMais = !!r.continuar && !(r.falhas || []).includes('nfse'); if (!nfseMais) break; } }
      catch (e) { if (/certificado/i.test(e.message) && !/Ambiente Nacional|SEFAZ/.test(e.message)) throw e; viaNode = false; }
      if (!viaNode) try { for (let i = 0; i < 10; i++) { aoAndar?.(i + 1); const r = await this._funcao('apura-captura', { empresa_id: empresaId, servicos: ['nfse'] }); somar(r); nfseMais = (r.mais || []).includes('nfse') && !(r.falhas || []).includes('nfse'); if (!nfseMais) break; } }
      catch (e) { if (/certificado/i.test(e.message) && !sef.length) throw e; if (!falhas.includes('nfse')) falhas.push('nfse'); msgs.push('NFS-e: ' + e.message); }
    }
    if (canc.size) conta.canceladas = Math.max(conta.canceladas, canc.size);
    if (falhas.length === servicos.length && msgs.length && msgs.every((m) => /Cadastre o certificado|vencido/.test(m))) throw new Error(msgs[0].replace(/^[^:]+:\s*/, ''));
    return { ok: true, conta, total: Object.values(conta).reduce((a, b) => a + b, 0), mensagens: msgs, falhas, servicos, mais: nfseMais ? ['nfse'] : [] };
  }
  // função do Netlify (Node/OpenSSL) para a SEFAZ
  async _netlify(body) {
    if (window.__FAKE_NETLIFY_FN__) { const j = await window.__FAKE_NETLIFY_FN__(body); if (j?.erro) throw new Error(j.erro); return j; }
    const { data } = await this.sb.auth.getSession(); const tk = data?.session?.access_token;
    if (!tk) throw new Error('Sessão expirada: entre de novo no apura.');
    let r; try { r = await fetch('/.netlify/functions/apura-sefaz', { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error('Não foi possível chamar a função do Netlify.'); }
    if (r.status === 404) throw new Error('A função do Netlify ainda não está publicada (aguarde o Netlify terminar a publicação).');
    const j = await r.json().catch(() => ({})); if (!r.ok || j.erro) throw new Error(j.erro || (r.status >= 500 ? 'A SEFAZ demorou a responder; tente de novo em alguns minutos.' : `O Netlify respondeu ${r.status}.`)); return j;
  }
  async testarSefazNetlify(empresaId) { if (window.__FAKE_NETLIFY__) return window.__FAKE_NETLIFY__; return this._netlify({ acao: 'testar', empresa_id: empresaId }); }
  async testarConexao(empresaId) { return this._funcao('apura-captura', { acao: 'testar', empresa_id: empresaId }); }
  // NFS-e pelo app do cliente: emissão e cancelamento pela Sefin Nacional (Edge Function apura-nfse)
  // NFS-e pelo app do cliente: emissão e cancelamento pela Sefin Nacional. Vai pela função do Netlify (Node/OpenSSL),
  // porque a Sefin derruba a conexão aberta pelas funções do Supabase; se a do Netlify não existir (ex.: teste local),
  // usa a do Supabase.
  async _nfse(body) {
    const { data } = await this.sb.auth.getSession(); const tk = data?.session?.access_token;
    if (!tk) return this._funcao('apura-nfse', body);
    let r = null;
    try { r = await fetch('/.netlify/functions/apura-nfse', { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { r = null; }
    if (!r || r.status === 404) return this._funcao('apura-nfse', body);
    if (r.status >= 500 && !/json/i.test(r.headers.get('content-type') || '')) throw new Error('A Sefin Nacional demorou a responder; tente de novo em alguns minutos.');
    const j = await r.json().catch(() => ({}));
    if (j.erro) throw new Error(j.erro);
    if (!r.ok) throw new Error(r.status >= 500 ? 'A Sefin Nacional demorou a responder; tente de novo em alguns minutos.' : `O Netlify respondeu ${r.status}.`);
    return j;
  }
  async nfseEmitir(empresa, item) { return this._nfse({ acao: 'emitir', empresa, item }); }
  async nfseCancelar(empresa, item) { return this._nfse({ acao: 'cancelar', empresa, item }); }
  async nfsePdf(empresa, item) { return this._nfse({ acao: 'pdf', empresa, item }); }
  // emissão automática: o cliente pede e o servidor emite (só em empresa ligada no automático)
  async nfseAuto(empresa, item) { return this._nfse({ acao: 'emitir_auto', empresa, item }); }
  async nfseAutoRegistrar(empresa) { return this._nfse({ acao: 'auto_registrar', empresa }); }
  async nfseAutoPronto() { const { data, error } = await this.sb.rpc('apura_nfse_auto_pronto'); if (error) return null; return !!data; }
  // busca pela chave, em partes; as que vierem só com o resumo recebem a Ciência e são buscadas de novo uma vez
  async buscarPorChave(empresaId, chaves, aoAndar) {
    const fila = [...chaves]; const tot = { completas: [], resumos: [], fora: [], naoAchou: [], parou: '' }; const rebusca = new Set(); let feitas = 0;
    for (let i = 0; i < 60 && fila.length; i++) {
      aoAndar?.(feitas, chaves.length);
      const lote = fila.splice(0, 40);
      const r = await this._netlify({ acao: 'chaves', empresa_id: empresaId, chaves: lote });
      const ok = new Set(r.feitas || []); fila.unshift(...lote.filter((c) => !ok.has(c)));
      feitas += ok.size; tot.completas.push(...(r.completas || [])); tot.fora.push(...(r.fora || [])); tot.naoAchou.push(...(r.naoAchou || []));
      for (const c of r.resumos || []) if (!tot.completas.includes(c)) tot.resumos.push(c);
      for (const c of r.rebuscar || []) if (!rebusca.has(c)) { rebusca.add(c); fila.push(c); }
      if (r.parou) { tot.parou = r.parou; break; }
      if (!ok.size) break;
    }
    tot.resumos = [...new Set(tot.resumos)].filter((c) => !tot.completas.includes(c));
    tot.completas = [...new Set(tot.completas)];
    return { ...tot, restantes: fila };
  }
  async manifestarNota(empresaId, chave, tpEvento, just) { return this._netlify({ acao: 'manifestar', empresa_id: empresaId, chave, tpEvento, just }); }
  async capturadas(empresaIds, { competencia } = {}) {
    const campos = 'id,empresa_id,tipo,chave,numero,emit_cnpj,emit_nome,emit_uf,dest_cnpj,emissao,competencia,valor,situacao,manifestada,nao_reconhecida,origem,criado_em,expira_em';
    const busca = (cs) => { let q = this.sb.from('notas_capturadas').select(cs).in('empresa_id', [].concat(empresaIds)).order('emissao', { ascending: true }).limit(5000);
      if (competencia) q = q.eq('competencia', competencia);
      return q.neq('situacao', 'ignorada'); }; // nota de outro estabelecimento: fica só como controle, não aparece
    let { data, error } = await busca(this._semInteg ? campos : campos + ',integrado_em');
    // 1.29: sem o SQL v29 ainda não existe a coluna integrado_em → tudo conta como integrado (como era antes)
    if (error && /integrado_em/.test(error.message || '')) { this._semInteg = true; ({ data, error } = await busca(campos)); }
    if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); }
    return this._semInteg ? data.map((n) => ({ ...n, integrado_em: n.criado_em || 'sim' })) : data;
  }
  async xmlCapturado(id) { const { data, error } = await this.sb.from('notas_capturadas').select('xml_gz').eq('id', id).single(); if (error || !data?.xml_gz) return null; return new TextDecoder().decode(await gunzip(Uint8Array.from(atob(data.xml_gz), (c) => c.charCodeAt(0)))); }
  async descartarCapturadas(empresaId, competencia) { ok(await this.sb.from('notas_capturadas').delete().eq('empresa_id', empresaId).eq('competencia', competencia)); }
  async marcarNaoReconhecida(id, v) { ok(await this.sb.from('notas_capturadas').update({ nao_reconhecida: v }).eq('id', id)); }
  // 1.29: leva as notas capturadas da competência para o Fiscal (Fronteira, SPED, NFS-e e Auditoria passam a vê-las)
  async integrarCapturadas(empresaId, competencia) {
    if (this._semInteg) throw new Error(PRECISA_V29);
    const { data, error } = await this.sb.from('notas_capturadas').update({ integrado_em: new Date().toISOString() }).eq('empresa_id', empresaId).eq('competencia', competencia).is('integrado_em', null).select('id');
    if (error) throw new Error(/integrado_em/.test(error.message || '') ? PRECISA_V29 : erroAmigavel(error)); return (data || []).length;
  }
  async importarSaidas(empresaId, notas) {
    const linhas = [];
    for (const n of notas) { const gz = await gzip(new TextEncoder().encode(n.xml)); let s2 = ''; for (let i = 0; i < gz.length; i += 8192) s2 += String.fromCharCode.apply(null, gz.subarray(i, i + 8192)); const { xml, ...m } = n; void xml; linhas.push({ ...m, empresa_id: empresaId, tipo: 'saida', origem: 'zip', xml_gz: btoa(s2) }); }
    for (let i = 0; i < linhas.length; i += 200) { const { error } = await this.sb.from('notas_capturadas').upsert(linhas.slice(i, i + 200), { onConflict: 'empresa_id,tipo,chave' }); if (error) throw new Error(semTabela(error) ? 'Execute o SQL da versão 1.10.0 (schema_v12.sql).' : erroAmigavel(error)); }
    return linhas.length;
  }
  async reiniciarCaptura(empresaId, servicos) { const { data, error } = await this.sb.rpc('apura_cap_reiniciar', { p_empresa: empresaId, p_servicos: servicos }); if (error) { if (/function|does not exist|schema cache/i.test(error.message)) throw new Error('Falta rodar o schema_v16.sql no Supabase (passo a passo da versão 1.13.1).'); throw new Error(erroAmigavel(error)); } return data; }
  async capturaEstado(empresaIds) { const { data, error } = await this.sb.from('captura_estado').select('*').in('empresa_id', [].concat(empresaIds)); return error ? [] : data; }
  async capturaConfig(empresaIds) { const { data, error } = await this.sb.from('captura_config').select('*').in('empresa_id', [].concat(empresaIds)); return error ? [] : data; }
  async salvarCapturaConfig(empresaId, auto) { const { error } = await this.sb.from('captura_config').upsert({ empresa_id: empresaId, auto }, { onConflict: 'empresa_id' }); if (error) throw new Error(semTabela(error) ? 'Execute o SQL da versão 1.10.0 (schema_v12.sql).' : erroAmigavel(error)); }
  async usoCaptura() { const { data, error } = await this.sb.rpc('apura_uso_captura'); return error ? null : data; }
  // ---- 1.9.0: Ferramentas rápidas (trabalhos avulsos, sem empresa cadastrada) ----
  async avulsos() { const { data, error } = await this.sb.from('avulsos').select('*').order('criado_em', { ascending: false }).limit(300); if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); } return data; }
  async salvarAvulso(a) {
    const { id, ...resto } = a;
    const q = id ? this.sb.from('avulsos').update(resto).eq('id', id) : this.sb.from('avulsos').insert(resto);
    const { data, error } = await q.select('id').single();
    if (error) throw new Error(semTabela(error) ? 'Execute o SQL da versão 1.9.0 (schema_v11.sql) para guardar os trabalhos sem cadastro.' : erroAmigavel(error));
    return data;
  }
  async excluirAvulso(id) { const uid = await this.eu(); const { data } = await this.sb.storage.from('arquivos').list(`av_${uid}/${id}`, { limit: 50 }); if (data?.length) await this.sb.storage.from('arquivos').remove(data.map((x) => `av_${uid}/${id}/${x.name}`)); ok(await this.sb.from('avulsos').delete().eq('id', id)); }
  async guardarAvulso(id, nome, bytes) {
    const uid = await this.eu(); const gz = await gzip(bytes);
    const { error } = await this.sb.storage.from('arquivos').upload(`av_${uid}/${id}/${nome}.gz`, new Blob([gz]), { contentType: 'application/gzip', upsert: true });
    if (error) throw new Error(erroAmigavel(error));
  }
  async lerAvulso(id, nome) { const uid = await this.eu(); const { data, error } = await this.sb.storage.from('arquivos').download(`av_${uid}/${id}/${nome}.gz`); if (error || !data) return null; return gunzip(new Uint8Array(await data.arrayBuffer())); }
  // ---- 1.21: salários protegidos pelo responsável do DP (o banco guarda à parte e só mostra a quem pode ver)
  async _privado(lista) {
    const emps = [...new Set(lista.map((f) => f.empresa_id))]; if (!emps.length) return lista;
    const prot = {}; const ve = {};
    for (let i = 0; i < emps.length; i += 300) {
      const { data, error } = await this.sb.rpc('apura_salarios_info', { ids: emps.slice(i, i + 300) });
      if (error) return lista; // SQL 1.21 ainda não rodado: tudo como antes
      for (const x of data || []) { prot[x.empresa_id] = !!x.protegido; ve[x.empresa_id] = !!x.ve; }
    }
    if (!emps.some((e) => prot[e])) return lista;
    const ids = lista.filter((f) => prot[f.empresa_id] && ve[f.empresa_id]).map((f) => f.id); const priv = {};
    for (let i = 0; i < ids.length; i += 200) { const { data } = await this.sb.from('funcionarios_privado').select('funcionario_id,salario,rescisao').in('funcionario_id', ids.slice(i, i + 200)); for (const p of data || []) priv[p.funcionario_id] = p; }
    return lista.map((f) => {
      if (!prot[f.empresa_id]) return f;
      if (!ve[f.empresa_id]) return { ...f, salarioRestrito: true };
      const p = priv[f.id]; if (!p) return f;
      return { ...f, salario: Number(p.salario) || 0, rescisao: p.rescisao ?? f.rescisao };
    });
  }
  // ---- 1.21: empresas favoritas (ficam no topo)
  async favoritos() {
    // favorita é pessoal: junta as do banco com as guardadas neste computador (caso o banco tenha recusado alguma)
    let loc = []; try { loc = JSON.parse(localStorage.getItem('apura.favoritas') || '[]'); } catch { /* */ }
    const { data, error } = await this.sb.from('favoritos').select('empresa_id');
    if (error) return loc;
    return [...new Set([...data.map((x) => x.empresa_id), ...loc])];
  }
  async salvarFavorito(empresaId, ligar) {
    // insert simples: o upsert pede permissão de alterar (UPDATE), que a tabela favoritos não concede (só select/insert/delete).
    // Já favoritada (chave repetida, 23505) conta como feito. Se o banco recusar por outro motivo, guarda neste computador.
    const r = ligar ? await this.sb.from('favoritos').insert({ user_id: await this.eu(), empresa_id: empresaId }) : await this.sb.from('favoritos').delete().eq('empresa_id', empresaId);
    let l = []; try { l = JSON.parse(localStorage.getItem('apura.favoritas') || '[]'); } catch { /* */ }
    l = l.filter((x) => x !== empresaId);
    if (r.error && r.error.code !== '23505' && ligar) l.push(empresaId);
    try { localStorage.setItem('apura.favoritas', JSON.stringify(l)); } catch { /* */ }
  }
  // ---- 1.21: escritório compartilhado
  async _rpc(nome, args) { const { data, error } = await this.sb.rpc(nome, args); if (error) throw new Error(semTabela(error) || /function .* does not exist|Could not find the function/i.test(error.message || '') ? PRECISA_V18 : msgSql(error)); return data; }
  async conviteEscritorio(esc) { return this._rpc('apura_convite_escritorio', { esc }); }
  // ---- 1.23.5: Área do Cliente (marca do escritório e acessos dos clientes)
  async _rpcCli(nome, args) { const { data, error } = await this.sb.rpc(nome, args); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? PRECISA_V20 : msgSql(error)); return data; }
  async clienteMarca(esc) { return (await this._rpcCli('apura_cliente_marca', { esc })) || { logo: '', paleta: 'azul' }; }
  async salvarClienteMarca(esc, logo, paleta) { return this._rpcCli('apura_cliente_marca_salvar', { esc, logo: logo || '', paleta }); }
  async clienteAcessos(esc) { return (await this._rpcCli('apura_cliente_acessos', { esc })) || []; }
  async salvarClienteAcesso(esc, a) { return this._rpcCli('apura_cliente_salvar', { esc, aid: a.id || null, p_nome: a.nome, p_email: a.email, p_empresas: a.empresas, p_ativo: a.ativo !== false }); }
  async removerClienteAcesso(aid) { return this._rpcCli('apura_cliente_remover', { aid }); }
  async clienteEu() { try { return (await this._rpcCli('apura_cliente_eu', {})) || []; } catch { return []; } }
  // ---- 1.24.0: Área do Cliente, etapa 2 (itens, mensagens e arquivos no cofre 'cliente')
  async _rpcCli2(nome, args) { const { data, error } = await this.sb.rpc(nome, args); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? PRECISA_V21 : msgSql(error)); return data; }
  async cliItens(esc, tipo, comp = null) { return (await this._rpcCli2('apura_cli_itens', { esc, p_tipo: tipo, p_comp: comp })) || []; }
  async cliSalvarItem(esc, p) { return this._rpcCli2('apura_cli_item_salvar', { esc, p }); }
  // ---- 1.28.0: boas-vindas e leitura dos comunicados
  async _rpc27(nome, args) { const { data, error } = await this.sb.rpc(nome, args); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache|violates check constraint/i.test(error.message || '') ? PRECISA_V27 : msgSql(error)); return data; }
  async salvarBoasVindas(esc, txt) { return this._rpc27('apura_cliente_marca_boasvindas', { esc, p_txt: txt || '' }); }
  async cliComLeitura(esc) { return (await this._rpc27('apura_cli_com_leitura', { esc })) || []; }
  async cliExcluirItem(id) { const r = await this._rpcCli2('apura_cli_item_excluir', { aid: id }); const l = (r?.arquivos || []).filter(Boolean); if (l.length) await this.sb.storage.from('cliente').remove(l); }
  async cliResumo(esc) { return this._rpcCli2('apura_cli_resumo', { esc }); }
  async _rpcCli3(nome, args) { const { data, error } = await this.sb.rpc(nome, args); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? PRECISA_V23 : msgSql(error)); return data; }
  async _rpcCli5(nome, args) { const { data, error } = await this.sb.rpc(nome, args); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? PRECISA_V25 : msgSql(error)); return data; }
  async pushChave() { return this._funcao('apura-push', { acao: 'chave' }).catch((e) => { throw new Error(/ainda não foi publicada/.test(e.message) ? 'As notificações ainda não estão ligadas no servidor do escritório (função apura-push). Avise o escritório.' : e.message); }); }
  async pushSalvar(endpoint, p256dh, auth, papel) { const { error } = await this.sb.rpc('apura_push_salvar', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_papel: papel }); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? 'As notificações ainda não estão ligadas no servidor do escritório (schema_v26). Avise o escritório.' : msgSql(error)); }
  async pushEnviar(msg) { return this._funcao('apura-push', { acao: 'enviar', ...msg }); }
  async cliMarcaHorario(esc, p) { return this._rpcCli5('apura_cliente_marca_horario', { esc, p }); }
  async cliMarcaPix(esc, pix) { return this._rpcCli5('apura_cliente_marca_pix', { esc, p_pix: pix || '' }); }
  async cliCert(emp) { return this._rpcCli5('apura_cli_cert', { emp }); }
  async cliCertSalvar(emp, p) { return this._rpcCli5('apura_cli_cert_salvar', { emp, p }); }
  async cliCopiar(de, para) { const { error } = await this.sb.storage.from('cliente').copy(de, para); if (error) throw new Error(erroAmigavel(error)); return para; }
  async cliItensEsc(escs = [], emp = null) {
    if (emp) return this.cliItensEmp(emp).catch(() => []);
    const l = await Promise.all(escs.flatMap((esc) => ['guia', 'honorario', 'solicitacao', 'certidao'].map((t) => this.cliItens(esc, t).catch(() => []))));
    return l.flat();
  }
  async cliItensEmp(emp) { return (await this._rpcCli3('apura_cli_itens_emp', { emp })) || []; }
  async cliEscVer(esc, tipos) { try { await this._rpcCli3('apura_cli_esc_ver', { esc, p_tipos: tipos }); } catch { /* antes do v23: sem aviso */ } }
  async cliAgenda(esc) { return (await this._rpcCli3('apura_cli_agenda', { esc })) || []; }
  async cliAgendaSalvar(esc, p) { return this._rpcCli3('apura_cli_agenda_salvar', { esc, p }); }
  async cliAgendaExcluir(id) { return this._rpcCli3('apura_cli_agenda_excluir', { aid: id }); }
  async cliPedir(emp, p) { return this._rpcCli3('apura_cli_pedir', { emp, p }); }
  async cliTemLogin(acessoId) { const { data, error } = await this.sb.rpc('apura_cliente_tem_login', { aid: acessoId }); if (error) return null; return !!data; }
  async convidarCliente(acessoId, modo) {
    try { return await this._funcao('apura-convite', { acesso_id: acessoId, modo, origem: location.origin }); }
    catch (e) { if (/ainda não foi publicada/.test(e.message)) throw new Error('A função do convite (apura-convite) ainda não foi publicada no Supabase. Veja o passo a passo da versão 1.25.0.'); throw e; }
  }
  // 1.28.0: Financeiro (contas, lançamentos e cadastro de cada empresa)
  _fin(error) { return new Error(/relation|does not exist|schema cache/i.test(error?.message || '') ? PRECISA_V27 : msgSql(error)); }
  async finContas(emp) { const { data, error } = await this.sb.from('fin_contas').select('*').eq('empresa_id', emp).order('criado_em'); if (error) throw this._fin(error); return data || []; }
  async salvarFinConta(c) { const { id, ...r } = c; const q = id ? this.sb.from('fin_contas').update(r).eq('id', id) : this.sb.from('fin_contas').insert(r); const { data, error } = await q.select('id').single(); if (error) throw this._fin(error); return data; }
  async excluirFinConta(id) { const { error } = await this.sb.from('fin_contas').delete().eq('id', id); if (error) throw this._fin(error); }
  async finLancs(emp) { const out = []; for (let p = 0; p < 50; p++) { const { data, error } = await this.sb.from('fin_lanc').select('*').eq('empresa_id', emp).order('venc').range(p * 1000, p * 1000 + 999); if (error) throw this._fin(error); out.push(...(data || [])); if ((data || []).length < 1000) break; } return out; }
  async salvarFinLanc(l) { const { id, criado_em, atualizado_em, ...r } = l; void criado_em; void atualizado_em; const q = id ? this.sb.from('fin_lanc').update(r).eq('id', id) : this.sb.from('fin_lanc').insert(r); const { data, error } = await q.select('*').single(); if (error) throw this._fin(error); return data; }
  async salvarFinLancs(lista) { const { data, error } = await this.sb.from('fin_lanc').insert(lista).select('*'); if (error) throw this._fin(error); return data || []; }
  async excluirFinLanc(id) { const { error } = await this.sb.from('fin_lanc').delete().eq('id', id); if (error) throw this._fin(error); }
  async finConfig(emp) { const { data, error } = await this.sb.from('fin_config').select('dados').eq('empresa_id', emp).maybeSingle(); if (error) throw this._fin(error); return data?.dados || null; }
  async salvarFinConfig(emp, dados) { const { error } = await this.sb.from('fin_config').upsert({ empresa_id: emp, dados, atualizado_em: new Date().toISOString() }); if (error) throw this._fin(error); }
  async finUpload(caminho, arquivo) { const { error } = await this.sb.storage.from('financeiro').upload(caminho, arquivo, { contentType: arquivo.type || 'application/octet-stream', upsert: false }); if (error) throw new Error(erroAmigavel(error)); return caminho; }
  async finLink(caminho, nome) { const { data, error } = await this.sb.storage.from('financeiro').createSignedUrl(caminho, 300, nome ? { download: nome } : undefined); if (error) throw new Error(erroAmigavel(error)); return data.signedUrl; }
  // 1.28.0: escala montada pelo gerente (link avulso, sem login)
  async escalaCriarLink(empresaId, dados) {
    const ALF = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    for (let t = 0; t < 4; t++) { const r = crypto.getRandomValues(new Uint8Array(12)); const codigo = Array.from(r, (x) => ALF[x % ALF.length]).join('');
      const { error } = await this.sb.from('escala_links').insert({ codigo, empresa_id: empresaId, dados, status: 'aberto', comentario: '', criado_em: new Date().toISOString() });
      if (!error) return { codigo }; if (!/duplicate|unique/i.test(error.message || '')) throw new Error(/relation|does not exist|schema cache/i.test(error.message || '') ? PRECISA_V27 : msgSql(error)); }
    throw new Error('Não consegui criar o link. Tente de novo.');
  }
  async escalaLinks(empresaId) { const { data, error } = await this.sb.from('escala_links').select('*').eq('empresa_id', empresaId).order('criado_em', { ascending: false }).limit(30); if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message || '') ? PRECISA_V27 : msgSql(error)); return data || []; }
  async escalaLinkStatus(codigo, status, comentario = '') { ok(await this.sb.from('escala_links').update({ status, comentario }).eq('codigo', codigo)); }
  async escalaLerPublico(codigo) { const { data, error } = await this.sb.rpc('apura_escala_link_ler', { p_codigo: codigo }); if (error) throw new Error(msgSql(error)); return data; }
  async escalaEnviarPublico(codigo, proposta) { const { error } = await this.sb.rpc('apura_escala_link_enviar', { p_codigo: codigo, p_proposta: proposta }); if (error) throw new Error(msgSql(error)); }
  // 1.28.0: o Mestre convida usuários do apura. (e-mail ou link para o WhatsApp)
  async convidarUsuario(email, nome, modo = 'link') {
    try { return await this._funcao('apura-convite', { acao: 'convidar', email, nome, modo, origem: location.origin }); }
    catch (e) { if (/ainda não foi publicada/.test(e.message)) throw new Error('Publique de novo a função apura-convite (versão 1.28.0) no Supabase para convidar pelo apura.'); throw e; }
  }
  async adminExcluir(id) {
    try { return await this._funcao('apura-convite', { acao: 'excluir', id }); }
    catch (e) { if (/ainda não foi publicada/.test(e.message)) throw new Error('Publique de novo a função apura-convite (versão 1.28.1) no Supabase para excluir usuários.'); throw e; }
  }
  async resgatarConvite(codigo) { const { data, error } = await this.sb.rpc('apura_convite_resgatar', { p_codigo: codigo }); if (error) throw new Error(msgSql(error)); return data || null; }
  async confirmarConvite(tokenHash, tipo) { try { ok(await this.sb.auth.verifyOtp({ token_hash: tokenHash, type: tipo === 's' ? 'recovery' : 'invite' })); } catch (e) { throw new Error(/expired|invalid|not found/i.test(e.message || '') ? 'Este convite expirou ou já foi usado. Peça um novo ao escritório.' : erroAmigavel(e)); } }
  async cliConversas(esc) { return (await this._rpcCli2('apura_cli_conversas', { esc })) || []; }
  async cliMsgs(emp) { return (await this._rpcCli2('apura_cli_msgs', { emp })) || []; }
  async cliEnviarMsg(emp, texto, arquivo = '', nome = '') { return this._rpcCli2('apura_cli_msg_enviar', { emp, p_texto: texto, p_arquivo: arquivo, p_nome: nome }); }
  async cliMeus(emp) { return (await this._rpcCli2('apura_cli_meus', { emp })) || { itens: [], msgs_nao_lidas: 0 }; }
  async cliVer(ids) { if (ids.length) await this._rpcCli2('apura_cli_ver', { ids }); }
  async cliPagar(id, arquivo = '', nome = '') { return this._rpcCli2('apura_cli_pagar', { aid: id, p_arquivo: arquivo, p_nome: nome }); }
  async cliResponder(id, texto, arquivo = '', nome = '') { return this._rpcCli2('apura_cli_responder', { aid: id, p_texto: texto, p_arquivo: arquivo, p_nome: nome }); }
  async cliMarcaNome(esc, nome) { return this._rpcCli2('apura_cliente_marca_nome', { esc, p_nome: nome }); }
  async cliWhats(aid, w) { return this._rpcCli2('apura_cliente_whats', { aid, p_whats: w }); }
  async cliEndereco(esc, e) { const { error } = await this.sb.rpc('apura_cliente_endereco', { esc, p_endereco: e || '' }); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? 'Rode o SQL da versão 1.24.1 (schema_v22.sql) no Supabase para usar o endereço próprio.' : msgSql(error)); }
  async cliMarcaPublica(e) { const { data, error } = await this.sb.rpc('apura_cliente_marca_publica', { p_endereco: e }); if (error) throw new Error(msgSql(error)); return data || null; }
  async cliUpload(caminho, arquivo) { const { error } = await this.sb.storage.from('cliente').upload(caminho, arquivo, { contentType: arquivo.type || 'application/octet-stream', upsert: false }); if (error) throw new Error(/bucket/i.test(error.message || '') ? PRECISA_V21 : erroAmigavel(error)); return caminho; }
  async cliLink(caminho, nome) { const { data, error } = await this.sb.storage.from('cliente').createSignedUrl(caminho, 300, nome ? { download: nome } : undefined); if (error) throw new Error(erroAmigavel(error)); return data.signedUrl; }
  // 1.31: notas emitidas (histórico) e faturamento
  async faturamento(emp) { const { data, error } = await this.sb.rpc('apura_faturamento', { p_empresa: emp }); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? 'Rode o schema_v35.sql no Supabase.' : msgSql(error)); return data || {}; }
  async nfseImportar(emp, notas) { const { data, error } = await this.sb.rpc('apura_nfse_importar', { p_empresa: emp, p_notas: notas }); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? 'Rode o schema_v35.sql no Supabase.' : msgSql(error)); return data; }
  async nfseEmitidas(emp) { const { data, error } = await this.sb.from('nfse_emitidas').select('chave,numero,emissao,competencia,tomador_doc,tomador_nome,valor,situacao,origem,item_id').eq('empresa_id', emp).order('emissao', { ascending: false }).limit(600); if (error) return []; return data || []; }
  async nfseXmlEsc(emp, chave) { const { data, error } = await this.sb.from('nfse_emitidas').select('xml_gz,xml_path').eq('empresa_id', emp).eq('chave', chave).maybeSingle(); if (error) throw new Error(msgSql(error)); return data; }
  async cliFaturamento(emp) { const { data, error } = await this.sb.rpc('apura_cli_faturamento', { emp }); if (error) throw new Error(/function .* does not exist|Could not find the function|schema cache/i.test(error.message || '') ? 'O faturamento ainda não está disponível.' : msgSql(error)); return data || {}; }
  async cliNfseXml(emp, chave) { const { data, error } = await this.sb.rpc('apura_cli_nfse_xml', { emp, p_chave: chave }); if (error) throw new Error(msgSql(error)); return data; }
  async cliBytes(caminho) { const { data, error } = await this.sb.storage.from('cliente').download(caminho); if (error) throw new Error(erroAmigavel(error)); return new Uint8Array(await data.arrayBuffer()); }
  async verConvite(c) { return this._rpc('apura_ver_convite', { c }); }
  async entrarEscritorio(c, ids) { return this._rpc('apura_entrar_escritorio', { c, ids }); }
  async moverEmpresas(esc, ids) { return this._rpc('apura_mover_empresas', { esc, ids }); }
  async retirarEmpresas(esc, ids) { return this._rpc('apura_retirar_empresas', { esc, ids }); }
  async sairEscritorio(esc) { return this._rpc('apura_sair_escritorio', { esc }); }
  async removerDoEscritorio(esc, u) { return this._rpc('apura_remover_do_escritorio', { esc, u }); }
  async pessoasEscritorio(esc) { return this._rpc('apura_escritorio_pessoas', { esc }) || []; }
  async definirPoderes(esc, u, gerarEmpresa, convidar) { return this._rpc('apura_definir_poderes', { esc, u, gerar_empresa: !!gerarEmpresa, convidar: !!convidar }); }
  async definirResponsavel(esc, dep, u) { return this._rpc('apura_definir_responsavel', { esc, dep, u: u || null }); }
  async responderResponsavel(esc, dep, aceitar) { return this._rpc('apura_responder_responsavel', { esc, dep, aceitar: !!aceitar }); }
  async definirAcesso(esc, u, dep, niv, salarios) { return this._rpc('apura_definir_acesso', { esc, u, dep, niv, salarios: !!salarios }); }
  async protegerSalarios(esc, ligar) { return this._rpc('apura_proteger_salarios', { esc, ligar: !!ligar }); }
  async meusPoderes(esc) { if (!esc) return null; const { data, error } = await this.sb.rpc('apura_meus_poderes', { esc }); return error ? null : data; }
  // ---- 1.21: convenção coletiva (DP)
  // ---- Controle de entradas (Controladoria)
  async notasArquivo(empresaId, { ini = null, fim = null, busca = '' } = {}) {
    const ids = [].concat(empresaId); let q = this.sb.from('notas_arquivo').select('*').in('empresa_id', ids).is('excluida_em', null);
    if (ini) q = q.gte('entrada_em', ini); if (fim) q = q.lt('entrada_em', fim);
    const b = String(busca || '').replace(/[%_,()*]/g, '').trim();
    if (b) q = /^\d+$/.test(b) ? q.ilike('numero', '%' + b.replace(/^0+/, '') + '%') : q.ilike('fornecedor', '%' + b + '%');
    const { data, error } = await q.order('entrada_em', { ascending: false }).limit(ids.length > 1 ? 10000 : 2000);
    if (error) throw new Error(semTabela(error) ? PRECISA_V19 : erroAmigavel(error)); return data;
  }
  async fornecedoresArquivo(empresaId) {
    const { data, error } = await this.sb.from('notas_arquivo').select('fornecedor').in('empresa_id', [].concat(empresaId)).is('excluida_em', null).order('entrada_em', { ascending: false }).limit(5000);
    if (error) return []; const m = new Map(); for (const r of data) if (r.fornecedor) m.set(r.fornecedor, (m.get(r.fornecedor) || 0) + 1);
    return [...m].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n);
  }
  async salvarNotaArquivo(x) {
    const { id, criado_por, alterado_por, alterado_em, entrada_em, ...r } = x; void criado_por; void alterado_por; void alterado_em;
    const res = id ? await this.sb.from('notas_arquivo').update(r).eq('id', id).select().single() : await this.sb.from('notas_arquivo').insert({ ...r, ...(entrada_em ? { entrada_em } : {}) }).select().single();
    if (res.error && semTabela(res.error)) throw new Error(PRECISA_V19); return ok(res);
  }
  // só quem deu entrada ou o gestor da Controladoria pode excluir (o banco também confere)
  async podeExcluirNotaArquivo(id) { const { data, error } = await this.sb.rpc('apura_pode_excluir_nota', { nid: id }); return error ? true : !!data; }
  async excluirNotaArquivo(id, nome = '') {
    const { data, error } = await this.sb.from('notas_arquivo').update({ excluida_em: new Date().toISOString(), excluida_nome: nome || '' }).eq('id', id).select('id');
    if (error) throw new Error(/só pode ser excluído/i.test(error.message || '') ? AVISO_EXCLUIR_NOTA : erroAmigavel(error));
    if (!data?.length) throw new Error(AVISO_EXCLUIR_NOTA);
  }  // ---- 1.29: Monitoramento — certidões (PDF) e cadastro de fornecedores do escritório
  async certidoes(empresaIds) {
    const { data, error } = await this.sb.from('certidoes').select('*').in('empresa_id', [].concat(empresaIds)).order('validade', { ascending: false }).limit(5000);
    if (error) { if (semTabela(error)) { const e = new Error(PRECISA_V29); e.semSql = true; throw e; } throw new Error(erroAmigavel(error)); } return data;
  }
  async salvarCertidao(x) {
    const { id, criado_em, criado_por, ...r } = x; void criado_em; void criado_por;
    const res = id ? await this.sb.from('certidoes').update(r).eq('id', id).select().single() : await this.sb.from('certidoes').insert(r).select().single();
    if (res.error && semTabela(res.error)) throw new Error(PRECISA_V29); return ok(res);
  }
  async excluirCertidao(c) {
    if (c.arquivo) await this.sb.storage.from('arquivos').remove([c.arquivo]).catch(() => {});
    ok(await this.sb.from('certidoes').delete().eq('id', c.id));
  }
  async enviarPdfCertidao(empresaId, arquivo) {
    const caminho = `${empresaId}/certidoes/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`;
    const { error } = await this.sb.storage.from('arquivos').upload(caminho, arquivo, { contentType: 'application/pdf', upsert: false });
    if (error) throw new Error(erroAmigavel(error)); return caminho;
  }
  async linkCertidao(caminho, nome) { const { data, error } = await this.sb.storage.from('arquivos').createSignedUrl(caminho, 300, nome ? { download: nome } : undefined); if (error) throw new Error(erroAmigavel(error)); return data.signedUrl; }
  async fornecedores(escId) {
    let q = this.sb.from('fornecedores').select('*').order('nome').limit(5000);
    q = escId ? q.eq('escritorio_id', escId) : q.is('escritorio_id', null);
    const { data, error } = await q;
    if (error) { if (semTabela(error)) { const e = new Error(PRECISA_V29); e.semSql = true; throw e; } throw new Error(erroAmigavel(error)); } return data;
  }
  async salvarFornecedor(x) {
    const { id, owner, criado_em, ...r } = x; void owner; void criado_em; r.alterado_em = new Date().toISOString();
    const res = id ? await this.sb.from('fornecedores').update(r).eq('id', id).select().single() : await this.sb.from('fornecedores').insert(r).select().single();
    if (res.error) { if (semTabela(res.error)) throw new Error(PRECISA_V29); if (/duplicate|unique/i.test(res.error.message || '')) throw new Error('Já existe um fornecedor com este CNPJ no escritório.'); }
    return ok(res);
  }
  async excluirFornecedor(id) { ok(await this.sb.from('fornecedores').delete().eq('id', id)); }

  async sindicatos(empresaId) { const { data, error } = await this.sb.from('convencoes_sindicatos').select('*').eq('empresa_id', empresaId).order('nome'); if (error) { if (semTabela(error)) throw new Error(PRECISA_V18); throw new Error(erroAmigavel(error)); } return data || []; }
  async sindicatosDe(ids) { const l = [].concat(ids); if (!l.length) return []; const { data, error } = await this.sb.from('convencoes_sindicatos').select('*').in('empresa_id', l); return error ? [] : data || []; }
  async salvarSindicato(x) { const { id, criado_em, criado_por, ...r } = x; void criado_em; void criado_por; return ok(id ? await this.sb.from('convencoes_sindicatos').update(r).eq('id', id).select().single() : await this.sb.from('convencoes_sindicatos').insert(r).select().single()); }
  async excluirSindicato(id) { feito(await this.sb.from('convencoes_sindicatos').delete().eq('id', id).select('id')); }
  async convencoes(empresaId) { const { data, error } = await this.sb.from('convencoes').select('*').eq('empresa_id', empresaId).order('vigencia_ini', { ascending: false }); if (error) { if (semTabela(error)) return []; throw new Error(erroAmigavel(error)); } return data || []; }
  async salvarConvencao(x) { const { id, criado_em, criado_por, ...r } = x; void criado_em; void criado_por; return ok(id ? await this.sb.from('convencoes').update(r).eq('id', id).select().single() : await this.sb.from('convencoes').insert(r).select().single()); }
  async excluirConvencao(c) { feito(await this.sb.from('convencoes').delete().eq('id', c.id).select('id')); if (c.arquivo) await this.sb.storage.from('convencoes').remove([c.arquivo]); }
  async guardarConvencaoPdf(empresaId, bytes, nome) {
    const caminho = `${empresaId}/${crypto.randomUUID()}/${String(nome || 'convencao.pdf').replace(/[^\w.\-]+/g, '_')}`;
    const { error } = await this.sb.storage.from('convencoes').upload(caminho, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf' });
    if (error) throw new Error(erroAmigavel(error)); return caminho;
  }
  async linkConvencaoPdf(caminho) { const { data, error } = await this.sb.storage.from('convencoes').createSignedUrl(caminho, 600); if (error) throw new Error(erroAmigavel(error)); return data.signedUrl; }
  async consultarConvencoes(empresaId, sindicatoId) {
    const tk = (await this.sessao())?.access_token; if (!tk) throw new Error('Sua sessão expirou. Entre novamente.');
    let r; try { r = await fetch('/.netlify/functions/apura-convencoes', { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'consultar', empresa_id: empresaId, sindicato_id: sindicatoId || null }) }); } catch { throw new Error('Não foi possível chamar a consulta agora.'); }
    if (r.status === 404) throw new Error('A consulta ainda não foi publicada no servidor (aguarde o Netlify terminar a publicação).');
    const j = await r.json().catch(() => ({})); if (!r.ok || j.erro) throw new Error(j.erro || `O servidor respondeu ${r.status}.`); return j;
  }
  // ---- suporte ----
  async meusChamados() { const { data, error } = await this.sb.from('chamados').select('*').order('criado_em', { ascending: false }); return error ? [] : data; }
  async abrirChamado(c, arquivos = []) {
    const anexos = [];
    if (arquivos.length) {
      const uid = await this.eu(); const pasta = `${uid}/${crypto.randomUUID()}`;
      for (const f of arquivos) {
        const nome = String(f.name || 'anexo').replace(/[^\w.\-]+/g, '_'); const caminho = `${pasta}/${nome}`;
        const { error } = await this.sb.storage.from('suporte').upload(caminho, f, { contentType: f.type || 'application/octet-stream' });
        if (error) throw new Error(/not found|bucket/i.test(error.message || '') ? PRECISA_V18 : erroAmigavel(error));
        anexos.push({ nome: f.name || nome, caminho, tamanho: f.size || 0 });
      }
    }
    const r = await this.sb.from('chamados').insert(anexos.length ? { ...c, anexos } : c);
    if (r.error && /anexos/i.test(r.error.message || '')) throw new Error(PRECISA_V18);
    ok(r);
  }
  async linkAnexo(caminho) { const { data, error } = await this.sb.storage.from('suporte').createSignedUrl(caminho, 600); if (error) throw new Error(erroAmigavel(error)); return data.signedUrl; }
  // ---- Área Mestre (o banco recusa se não for o Mestre) ----
  async adminResumo() { return ok(await this.sb.rpc('apura_admin_resumo')); }
  async adminUsuarios() { return ok(await this.sb.rpc('apura_admin_usuarios')); }
  async adminBloquear(alvo, bloquear) { ok(await this.sb.rpc('apura_admin_bloquear', { alvo, bloquear })); }
  async adminChamados() {
    const ch = ok(await this.sb.from('chamados').select('*').order('criado_em', { ascending: false }));
    const ids = [...new Set(ch.map((c) => c.owner))];
    const em = ids.length ? ok(await this.sb.rpc('apura_admin_emails', { ids })) : [];
    const mapa = Object.fromEntries((em || []).map((x) => [x.id, x.email]));
    return ch.map((c) => ({ ...c, email: mapa[c.owner] || '' }));
  }
  async adminResponder(id, resposta, status) { ok(await this.sb.from('chamados').update({ resposta, status, respondido_em: new Date().toISOString() }).eq('id', id)); }
  async adminSalvarAviso(a) { const { id, ...r } = a; ok(id ? await this.sb.from('avisos').update(r).eq('id', id) : await this.sb.from('avisos').insert(r)); }
  async adminExcluirAviso(id) { ok(await this.sb.from('avisos').delete().eq('id', id)); }
  async adminSalvarParametro(chave, valor) { ok(await this.sb.from('parametros').upsert({ chave, valor, atualizado_em: new Date().toISOString() }, { onConflict: 'chave' })); }
  async adminSalvarST(t) { const { id, ...r } = t; r.atualizado_em = new Date().toISOString(); ok(id ? await this.sb.from('tabela_st').update(r).eq('id', id) : await this.sb.from('tabela_st').insert(r)); }

  // ---- pendências ----
  async guias(empresaId) {
    return ok(await this.sb.from('guias').select('*').eq('empresa_id', empresaId).order('vencimento'));
  }
  async salvarTransferida(t) { ok(await this.sb.from('notas_transferidas').insert(t)); }
  async marcarTransferida(id, status) { ok(await this.sb.from('notas_transferidas').update({ status }).eq('id', id)); }
  async transferidas(empresaId) {
    return ok(await this.sb.from('notas_transferidas').select('*').eq('empresa_id', empresaId).eq('status', 'pendente'));
  }

  // ---- histórico ----
  async registrar(empresaId, modulo, acao, detalhe = {}) {
    // o histórico nunca deve travar o trabalho: falha aqui só vai para o console
    const { error } = await this.sb.from('historico').insert({ empresa_id: empresaId || null, modulo, acao, detalhe });
    if (error) console.warn('histórico:', error.message);
  }
  async historico(empresaId, limite = 200) {
    let q = this.sb.from('historico').select('*').order('criado_em', { ascending: false }).limit(limite);
    if (empresaId) q = q.eq('empresa_id', empresaId);
    return ok(await q);
  }
}

// ========================= DEMONSTRAÇÃO =========================
export class DemoStore {
  constructor() { this.demo = true; this.db = demoSeed(); }
  async sessao() { return { user: { id: 'demo', email: 'demo@apura.exemplo' } }; }
  aoMudarAuth() { return { data: { subscription: { unsubscribe() {} } } }; }
  async entrar() { return {}; }
  async sair() {}
  async esqueciSenha() {}
  async definirSenha() {}
  async perfil() { return { id: 'demo', email: 'demo@apura.exemplo', nome: 'Usuário Demonstração', chamar: 'Visitante' }; }
  async empresas() { return [...this.db.empresas].map((e) => ({ owner: 'demo', ...e })).sort((a, b) => a.razao.localeCompare(b.razao)); }
  async salvarEmpresa(e) {
    if (e.id) { const i = this.db.empresas.findIndex((x) => x.id === e.id); this.db.empresas[i] = { ...this.db.empresas[i], ...e }; return this.db.empresas[i]; }
    if (this.db.empresas.some((x) => x.cnpj === e.cnpj)) throw new Error('Você já cadastrou uma empresa com este CNPJ.');
    const n = { ...e, id: 'demo-' + Math.random().toString(36).slice(2) }; this.db.empresas.push(n); return n;
  }
  async excluirEmpresa(id) { this.db.empresas = this.db.empresas.filter((x) => x.id !== id); }
  async acesso() { return { bloqueado: false, admin: true }; }
  async parametros() { return this.db.parametros || (this.db.parametros = [
    { chave: 'aliquota_interna', valor: { PB: 20 } }, { chave: 'aliquotas_interestaduais', valor: { sul_sudeste: 7, demais: 12, importados: 4, ufs_7: ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS'] } },
    { chave: 'carga_conv_52_91', valor: { interna: 8.8 } }, { chave: 'tolerancia_conferencia', valor: { valor: 0.05 } },
    { chave: 'receitas', valor: [{ codigo: '1154', descricao: 'ICMS Normal Fronteira' }, { codigo: '1106', descricao: 'ICMS ST por Entradas' }, { codigo: '1108', descricao: 'ICMS Diferencial de Alíquota' }, { codigo: '1124', descricao: 'ICMS Simples Nacional Fronteira' }, { codigo: '1131', descricao: 'ICMS ST por Entradas – Bebida Quente' }] }]); }
  async tabelaST() { return this.db.tabelaST || []; }
  async avisos() { return this.db.avisos; }
  async aprendidos(ids) { const l = [].concat(ids); return this.db.aprendidos.filter((x) => l.includes(x.empresa_id)); }
  async excluirAprendido(id) { this.db.aprendidos = this.db.aprendidos.filter((x) => x.id !== id); }
  async aprender(id, lista) { for (const x of lista) { const i = this.db.aprendidos.findIndex((a) => a.empresa_id === id && a.chave === x.chave); const r = { id: i >= 0 ? this.db.aprendidos[i].id : 'ap-' + Math.random().toString(36).slice(2), empresa_id: id, chave: x.chave, classificacao: x.classe, descricao: x.descricao || '', ncm: x.ncm || '', atualizado_em: new Date().toISOString() }; if (i >= 0) this.db.aprendidos[i] = r; else this.db.aprendidos.push(r); } }
  async excluirGuia(id) { this.db.guias = this.db.guias.filter((x) => x.id !== id); }
  async salvarGuia(g) {
    if (g.id) { const i = this.db.guias.findIndex((x) => x.id === g.id); this.db.guias[i] = { ...this.db.guias[i], ...g }; return this.db.guias[i]; }
    const n = { ...g, id: 'g-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; this.db.guias.push(n); return n;
  }
  async eu() { return 'demo'; }
  async escritorios() { return (this.db.escritorios ||= []).slice().sort((a, b) => a.nome.localeCompare(b.nome)); }
  async salvarEscritorio(x) { this.db.escritorios ||= []; if (x.id) { const i = this.db.escritorios.findIndex((e) => e.id === x.id); this.db.escritorios[i] = { ...this.db.escritorios[i], ...x }; return this.db.escritorios[i]; } const n = { ...x, id: 'es-' + Math.random().toString(36).slice(2), owner: 'demo' }; this.db.escritorios.push(n); return n; }
  async excluirEscritorio(id) { this.db.escritorios = this.db.escritorios.filter((e) => e.id !== id); for (const e of this.db.empresas) if (e.escritorio_id === id) e.escritorio_id = null; }
  async participacoes() { return (this.db.membros ||= []).filter((m) => m.user_id === 'demo'); }
  async salvarParticipacao(eid, esc) { const m = (this.db.membros ||= []).find((x) => x.empresa_id === eid && x.user_id === 'demo'); if (m) m.escritorio_id = esc; }
  async sairEmpresa(eid) { this.db.membros = (this.db.membros || []).filter((m) => !(m.empresa_id === eid && m.user_id === 'demo')); }
  async membros(eid) { const e = this.db.empresas.find((x) => x.id === eid); const l = [{ user_id: e?.owner || 'demo', nome: e?.owner === 'u2' ? 'Maria Exemplo' : 'Usuário Demonstração', email: '', desde: e?.criado_em || new Date().toISOString(), dono: true }];
    for (const m of (this.db.membros || []).filter((x) => x.empresa_id === eid)) l.push({ user_id: m.user_id, nome: m.nome || 'Maria Exemplo', email: '', desde: m.criado_em, dono: false }); return l; }
  async removerMembro(eid, uid) { this.db.membros = (this.db.membros || []).filter((m) => !(m.empresa_id === eid && m.user_id === uid)); }
  async gerarCodigo() { const L = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const r = () => Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join(''); return `APR-${r()}-${r()}`; }
  async usarCodigo() { throw new Error('No modo demonstração não há códigos de outros usuários.'); }
  // ---- 1.21 (demonstração): favoritas, escritório compartilhado e convenções, tudo em memória
  async favoritos() { return [...(this.db.favoritos ||= [])]; }
  // Área do Cliente (demonstração: tudo fica só nesta aba)
  async clienteMarca(esc) { return (this.db.cliMarca ||= {})[esc] || { logo: '', paleta: 'azul' }; }
  async salvarClienteMarca(esc, logo, paleta) { const m = (this.db.cliMarca ||= {}); m[esc] = { ...(m[esc] || {}), logo: logo || '', paleta }; }
  async clienteAcessos(esc) { return (this.db.cliAcessos ||= []).filter((a) => a.escritorio_id === esc).map((a) => ({ ...a })).sort((a, b) => a.nome.localeCompare(b.nome)); }
  async salvarClienteAcesso(esc, a) {
    const l = (this.db.cliAcessos ||= []); const em = String(a.email || '').trim().toLowerCase();
    if (!a.empresas?.length) throw new Error('Escolha pelo menos uma empresa');
    if (l.some((x) => x.escritorio_id === esc && x.email === em && x.id !== a.id)) throw new Error('Este e-mail já tem acesso neste escritório');
    if (a.id) { const x = l.find((y) => y.id === a.id); Object.assign(x, { nome: a.nome.trim(), email: em, empresas: [...a.empresas], ativo: a.ativo !== false }); return x.id; }
    const id = 'cli-' + Math.random().toString(36).slice(2); l.push({ id, escritorio_id: esc, nome: a.nome.trim(), email: em, empresas: [...a.empresas], ativo: true, vinculado: false, criado_em: new Date().toISOString() }); return id;
  }
  async removerClienteAcesso(id) { this.db.cliAcessos = (this.db.cliAcessos || []).filter((x) => x.id !== id); }
  async clienteEu() { return []; }
  async salvarBoasVindas(esc, txt) { const m = (this.db.cliMarca ||= {}); m[esc] = { ...(m[esc] || {}), boas_vindas: txt || '' }; }
  async cliComLeitura(esc) { const acs = (this.db.cliAcessos || []).filter((a) => a.escritorio_id === esc && a.ativo !== false); return (this.db.cliItens || []).filter((i) => i.escritorio_id === esc && i.tipo === 'comunicado').map((i) => ({ id: i.id, total: acs.length, lidos: 0, nao_leram: acs.map((a) => ({ id: a.id, nome: a.nome })) })); }
  // Área do Cliente, etapa 2 (demonstração: fica só nesta aba)
  _ci() { return (this.db.cliItens ||= []); }
  async cliItens(esc, tipo, comp = null) { const emps = Object.fromEntries((this.db.empresas || []).map((e) => [e.id, e])); return this._ci().filter((i) => i.escritorio_id === esc && i.tipo === tipo && (comp == null || i.comp === comp)).map((i) => ({ ...i, ...(i.empresa_id ? { razao: emps[i.empresa_id]?.razao, estabelecimento: emps[i.empresa_id]?.estabelecimento, cnpj: emps[i.empresa_id]?.cnpj } : {}), vistos: 0, visto_em: null })).sort((a, b) => String(b.venc || b.criado_em).localeCompare(String(a.venc || a.criado_em))); }
  async cliSalvarItem(esc, p) {
    if (p.tipo !== 'comunicado' && !p.empresa_id) throw new Error('Escolha uma empresa deste escritório');
    const base = { escritorio_id: esc, empresa_id: p.tipo === 'comunicado' ? null : p.empresa_id, tipo: p.tipo, titulo: String(p.titulo || '').trim(), texto: p.texto || '', comp: p.comp || '', venc: p.venc || null, valor: p.valor === '' || p.valor == null ? null : Number(p.valor), dados: p.dados || {}, arquivo: p.arquivo || '', arquivo_nome: p.arquivo_nome || '', destino: p.destino?.length ? p.destino : null };
    if (p.id) { const x = this._ci().find((i) => i.id === p.id); Object.assign(x, base, p.status ? { status: p.status, pago_em: p.status === 'pago' ? (x.pago_em || new Date().toISOString()) : p.status === 'aberto' ? null : x.pago_em } : {}); return x.id; }
    const id = 'ci-' + Math.random().toString(36).slice(2); this._ci().push({ id, ...base, status: 'aberto', criado_em: new Date().toISOString() }); return id;
  }
  async cliExcluirItem(id) { this.db.cliItens = this._ci().filter((i) => i.id !== id); }
  async pushChave() { throw new Error('Na demonstração não há notificações.'); }
  async pushSalvar() {}
  async pushEnviar() {}
  async cliMarcaHorario(esc, p) { ((this.db.cliMarca ||= {})[esc] ||= { logo: '', paleta: 'azul' }).horario = p; }
  async cliMarcaPix(esc, pix) { ((this.db.cliMarca ||= {})[esc] ||= { logo: '', paleta: 'azul' }).pix = pix; }
  async cliCert(emp) { return (this.db.cliCert ||= {})[emp] || null; }
  async cliCertSalvar(emp, p) { (this.db.cliCert ||= {})[emp] = p; }
  async cliCopiar(de, para) { const f = this.db.cliArquivos?.[de]; if (f) this.db.cliArquivos[para] = f; return para; }
  async cliItensEsc(escs = [], emp = null) { return this._ci().filter((i) => (emp ? i.empresa_id === emp : escs.includes(i.escritorio_id))); }
  async cliItensEmp(emp) { return this._ci().filter((i) => i.empresa_id === emp); }
  async cliEscVer() {}
  async cliAgenda(esc) { return (this.db.cliAgenda ||= []).filter((a) => a.escritorio_id === esc); }
  async cliAgendaSalvar(esc, p) { const l = (this.db.cliAgenda ||= []); const x = l.find((a) => a.empresa_id === p.empresa_id && a.chave === String(p.chave).toUpperCase()); if (x) Object.assign(x, { titulo: p.titulo, dia: Number(p.dia) }); else l.push({ id: 'ag-' + Math.random().toString(36).slice(2), escritorio_id: esc, empresa_id: p.empresa_id, chave: String(p.chave).toUpperCase(), titulo: p.titulo, dia: Number(p.dia) }); }
  async cliAgendaExcluir(id) { this.db.cliAgenda = (this.db.cliAgenda || []).filter((a) => a.id !== id); }
  async cliPedir() { throw new Error('Na demonstração o cliente não envia pedidos.'); }
  async convidarCliente() { throw new Error('Na demonstração o convite não é enviado.'); }
  async cliResumo() { return { nao_vistas: 0, vencendo: 0, vencidas: 0, solicitacoes: this._ci().filter((i) => i.tipo === 'solicitacao' && i.status === 'aberto').length, respondidas: 0, mensagens: 0 }; }
  async cliConversas() { return []; }
  async cliMsgs(emp) { return (this.db.cliMsgs ||= []).filter((m) => m.empresa_id === emp); }
  async cliEnviarMsg(emp, texto, arquivo = '', nome = '') { (this.db.cliMsgs ||= []).push({ id: 'cm-' + Math.random().toString(36).slice(2), empresa_id: emp, do_cliente: false, autor_nome: 'Você', texto, arquivo, arquivo_nome: nome, criado_em: new Date().toISOString() }); }
  async cliMeus() { return { itens: [], msgs_nao_lidas: 0 }; }
  async cliVer() {}
  async cliPagar() {}
  async cliResponder() {}
  async cliMarcaNome(esc, nome) { ((this.db.cliMarca ||= {})[esc] ||= { logo: '', paleta: 'azul' }).nome = nome; }
  async cliEndereco(esc, e) { ((this.db.cliMarca ||= {})[esc] ||= { logo: '', paleta: 'azul' }).endereco = e || null; }
  async cliMarcaPublica() { return null; }
  async cliWhats(aid, w) { const x = (this.db.cliAcessos || []).find((a) => a.id === aid); if (x) x.whatsapp = String(w || '').replace(/\D/g, '').slice(0, 13); }
  async cliUpload(caminho, arquivo) { (this.db.cliArquivos ||= {})[caminho] = arquivo; return caminho; }
  async cliLink(caminho) { const f = this.db.cliArquivos?.[caminho]; if (!f) throw new Error('Arquivo não encontrado nesta demonstração'); return URL.createObjectURL(f); }
  async cliBytes(caminho) { const f = this.db.cliArquivos?.[caminho]; if (!f) throw new Error('Arquivo não encontrado nesta demonstração'); return new Uint8Array(await f.arrayBuffer()); }
  async salvarFavorito(id, ligar) { this.db.favoritos = (this.db.favoritos || []).filter((x) => x !== id); if (ligar) this.db.favoritos.push(id); }
  _esc(esc) { this.db.escCompart ||= {}; return (this.db.escCompart[esc] ||= { membros: [], deptos: {}, acessos: {} }); }
  async conviteEscritorio() { const L = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const r = () => Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join(''); return `ESC-${r()}-${r()}`; }
  async verConvite(c) {
    if (String(c).trim().toUpperCase() !== 'ESC-DEMO-0000') throw new Error('No modo demonstração só o código ESC-DEMO-0000 funciona.');
    const x = (this.db.escritorios || []).find((e) => e.owner === 'outro');
    if (x && this._esc(x.id).membros.some((m) => m.user_id === 'demo')) throw new Error('Você já está neste escritório.');
    return { escritorio_id: x?.id || 'esc-demo-outro', nome: 'Escritório de exemplo', dono: 'Arthur (exemplo)', empresas: 1, cnpjs: [this.db.empresas[0]?.cnpj].filter(Boolean) };
  }
  async entrarEscritorio(c, ids) {
    await this.verConvite(c);
    this.db.escritorios ||= []; let x = this.db.escritorios.find((e) => e.owner === 'outro');
    if (!x) { x = { id: 'esc-demo-outro', nome: 'Escritório de exemplo', owner: 'outro' }; this.db.escritorios.push(x); }
    this._esc(x.id).membros.push({ user_id: 'demo', pode_gerar_codigo_empresa: false, pode_convidar: false });
    return { escritorio_id: x.id, nome: x.nome, resultado: await this.moverEmpresas(x.id, ids) };
  }
  async moverEmpresas(esc, ids) { let movidas = 0; for (const e of this.db.empresas) if (ids.includes(e.id)) { e.escritorio_id = esc; movidas++; } return { movidas, juntadas: 0 }; }
  async retirarEmpresas(esc, ids) { let n = 0; for (const e of this.db.empresas) if (ids.includes(e.id) && e.escritorio_id === esc) { e.escritorio_id = null; n++; } return n; }
  async sairEscritorio(esc) { const s = this._esc(esc); s.membros = s.membros.filter((m) => m.user_id !== 'demo'); for (const e of this.db.empresas) if (e.escritorio_id === esc) e.escritorio_id = null; }
  async removerDoEscritorio(esc, u) { const s = this._esc(esc); s.membros = s.membros.filter((m) => m.user_id !== u); }
  async pessoasEscritorio(esc) {
    const x = (this.db.escritorios || []).find((e) => e.id === esc); const s = this._esc(esc); const dono = x?.owner || 'demo';
    const nomes = { demo: 'Você (demonstração)', outro: 'Arthur (exemplo)' };
    const ac = (u) => Object.entries(s.acessos).filter(([k]) => k.startsWith(u + ':')).map(([k, v]) => ({ depto: k.split(':')[1], ...v }));
    return [{ user_id: dono, nome: nomes[dono] || dono, email: '', dono: true, desde: null, pode_gerar_codigo_empresa: true, pode_convidar: true, empresas: this.db.empresas.filter((e) => e.escritorio_id === esc).length, acessos: ac(dono) },
      ...s.membros.map((m) => ({ ...m, nome: nomes[m.user_id] || m.user_id, email: '', dono: false, desde: null, empresas: 0, acessos: ac(m.user_id) }))];
  }
  async definirPoderes(esc, u, g, c) { const m = this._esc(esc).membros.find((x) => x.user_id === u); if (m) Object.assign(m, { pode_gerar_codigo_empresa: !!g, pode_convidar: !!c }); }
  async definirResponsavel(esc, dep, u) { const d = (this._esc(esc).deptos[dep] ||= { responsavel: null, proposto: null, protege_salarios: false }); d.responsavel = u || null; d.proposto = null; return 'definido'; }
  async responderResponsavel(esc, dep, aceitar) { const d = this._esc(esc).deptos[dep]; if (d && aceitar) d.responsavel = d.proposto; if (d) d.proposto = null; }
  async definirAcesso(esc, u, dep, niv, sal) { this._esc(esc).acessos[`${u}:${dep}`] = { nivel: niv, ver_salarios: !!sal }; }
  async protegerSalarios(esc, ligar) { const d = (this._esc(esc).deptos.dp ||= { responsavel: 'demo', proposto: null, protege_salarios: false }); d.protege_salarios = !!ligar; }
  async meusPoderes(esc) {
    if (!esc) return null; const x = (this.db.escritorios || []).find((e) => e.id === esc); if (!x) return null; const s = this._esc(esc); const dono = (x.owner || 'demo') === 'demo';
    const deptos = Object.fromEntries(Object.entries(s.deptos).map(([k, d]) => [k, { ...d, eu_responsavel: d.responsavel === 'demo', proposto_a_mim: d.proposto === 'demo' }]));
    const niv = (dep) => { const d = s.deptos[dep]; if (dono && !d?.responsavel) return 'editar'; if (d?.responsavel === 'demo') return 'editar'; return s.acessos[`demo:${dep}`]?.nivel || 'editar'; };
    return { dono, compartilhado: s.membros.length > 0, pode_gerar_codigo_empresa: dono, pode_convidar: dono, deptos, niveis: { fiscal: niv('fiscal'), compras: niv('compras'), dp: niv('dp') }, ver_salarios: true };
  }
  // ---- Controle de entradas: no modo demonstração vem com notas de exemplo (fornecedores inventados)
  _arqSeed(eid) {
    this.db.notasArquivo ||= []; this.db._arqSeeded ||= new Set();
    if (this.db._arqSeeded.has(eid)) return; this.db._arqSeeded.add(eid);
    const forn = ['Distribuidora Aurora Ltda', 'Atacado Boa Vista', 'Embalagens Sol Nascente', 'Laticínios Serra Azul', 'Transportes Rio Claro', 'Papelaria Ponto Certo'];
    const hoje = new Date(); let k = 0;
    for (let d = 0; d < 40; d++) {
      const dia = new Date(hoje); dia.setDate(hoje.getDate() - d); if (dia.getDay() === 0) continue;
      const qt = d === 0 ? 3 : (d * 7) % 3 + 1;
      for (let j = 0; j < qt; j++) {
        k++; const ent = new Date(dia); ent.setHours(8 + ((k * 3) % 9), (k * 17) % 60, 0, 0); if (ent > hoje) ent.setTime(hoje.getTime() - k * 60000);
        const em = new Date(ent); em.setDate(em.getDate() - 1 - (k % 6));
        this.db.notasArquivo.push({ id: 'na-' + eid + '-' + k, empresa_id: eid, numero: String(41200 + k * 37 + (k % 5) * 1000), fornecedor: forn[(k * 5) % forn.length], emissao: em.toISOString().slice(0, 10), entrada_em: ent.toISOString(), criado_por: k % 4 ? 'demo' : 'ana-exemplo', criado_nome: k % 4 ? 'Lucas' : 'Ana', criado_em: ent.toISOString(), excluida_em: null });
      }
    }
  }
  async notasArquivo(eid, { ini = null, fim = null, busca = '' } = {}) {
    this._arqSeed(eid);
    const b = String(busca || '').trim().toLowerCase();
    const ids = [].concat(eid); ids.forEach((i) => this._arqSeed(i));
    return this.db.notasArquivo.filter((x) => ids.includes(x.empresa_id) && !x.excluida_em && (!ini || x.entrada_em >= ini) && (!fim || x.entrada_em < fim)
      && (!b || (/^\d+$/.test(b) ? x.numero.includes(b.replace(/^0+/, '')) : x.fornecedor.toLowerCase().includes(b)))).sort((a, c) => c.entrada_em.localeCompare(a.entrada_em));
  }
  async fornecedoresArquivo(eid) { const ids = [].concat(eid); ids.forEach((i) => this._arqSeed(i)); const m = new Map(); for (const r of this.db.notasArquivo) if (ids.includes(r.empresa_id) && !r.excluida_em && r.fornecedor) m.set(r.fornecedor, (m.get(r.fornecedor) || 0) + 1); return [...m].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n); }
  async salvarNotaArquivo(x) {
    this.db.notasArquivo ||= [];
    if (x.id) { const i = this.db.notasArquivo.findIndex((y) => y.id === x.id); this.db.notasArquivo[i] = { ...this.db.notasArquivo[i], ...x, alterado_em: new Date().toISOString() }; return this.db.notasArquivo[i]; }
    const agora = new Date().toISOString(); const n = { ...x, id: 'na-' + Date.now() + Math.random().toString(36).slice(2, 6), criado_por: 'demo', entrada_em: x.entrada_em || agora, criado_em: agora, excluida_em: null }; this.db.notasArquivo.push(n); return n;
  }
  _gestorCompras(eid) {
    const e = this.db.empresas.find((x) => x.id === eid); const esc = e?.escritorio_id; const s = esc ? this._esc(esc) : null;
    if (!s || !s.membros.length) return true; // demonstração: você é o dono da empresa
    const resp = s.deptos.compras?.responsavel; if (resp) return resp === 'demo';
    return ((this.db.escritorios || []).find((x) => x.id === esc)?.owner || 'demo') === 'demo';
  }
  async podeExcluirNotaArquivo(id) { const r = (this.db.notasArquivo || []).find((y) => y.id === id); return !!r && (r.criado_por === 'demo' || this._gestorCompras(r.empresa_id)); }
  async excluirNotaArquivo(id, nome = '') { const r = (this.db.notasArquivo || []).find((y) => y.id === id); if (!r) return; if (!(await this.podeExcluirNotaArquivo(id))) throw new Error(AVISO_EXCLUIR_NOTA); r.excluida_em = new Date().toISOString(); r.excluida_nome = nome; r.excluida_por = 'demo'; }
  // ---- 1.29: Monitoramento (demonstração: certidões, certificados e notas fictícias)
  _monitSeed() {
    if (this.db._monitOk) return; this.db._monitOk = true;
    const d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    const ids = this.db.empresas.map((e) => e.id);
    const tipos = [['federal', 'Receita Federal / PGFN'], ['estadual', 'SEFAZ-PB'], ['municipal', 'Prefeitura'], ['fgts', 'Caixa (FGTS)'], ['trabalhista', 'TST (CNDT)']];
    const venc = { [ids[0]]: [120, 9, 55, -4, 160], [ids[1]]: [150, 70, 25, 21, 170], [ids[2]]: [80, 40, 12, 28, 140], [ids[3]]: [-2, 60, 90, 6, 100] };
    this.db.certidoes ||= [];
    ids.forEach((eid, i) => (venc[eid] || [90, 60, 30, 20, 120]).forEach((v, j) => {
      if (eid === ids[2] && j === 3) return; // uma empresa sem certidão do FGTS: aparece como "falta"
      this.db.certidoes.push({ id: `ct-${i}-${j}`, empresa_id: eid, tipo: tipos[j][0], orgao: tipos[j][1], situacao: 'Negativa', numero: `${(i + 1) * 1000 + j}.${2026}`, emissao: d(v - (j === 3 ? 30 : 180)), validade: d(v), arquivo: '', nome_arquivo: `certidao-${tipos[j][0]}.pdf`, criado_nome: 'Visitante', criado_em: new Date().toISOString() });
    }));
    this.db.certificados ||= [];
    const val = [210, 18, -3, 95];
    ids.forEach((eid, i) => { if (i < val.length && !this.db.certificados.some((c) => c.empresa_id === eid)) { const e = this.db.empresas[i]; this.db.certificados.push({ empresa_id: eid, titular: e.razao, cnpj: e.cnpj, validade: d(val[i]), enviado_em: new Date().toISOString() }); } });
    this.db.capturadas ||= [];
    const forn = [['Distribuidora Aurora Ltda', '12345678000195', 'PE'], ['Atacado Boa Vista', '23456789000110', 'PB'], ['Embalagens Sol Nascente', '34567890000123', 'SP'], ['Laticínios Serra Azul', '45678901000134', 'PB'], ['Indústria Ficticia SA', '56789012000145', 'CE']];
    const agora = new Date(); const comps = [-1, 0].map((n) => { const x = new Date(agora.getFullYear(), agora.getMonth() + n, 1); return x.toISOString().slice(0, 7); });
    ids.slice(0, 3).forEach((eid, i) => comps.forEach((comp, ci) => {
      for (let k = 0; k < 6 + i * 2; k++) {
        const f = forn[(k + i) % forn.length]; const num = String(7100 + i * 300 + ci * 50 + k);
        const exp = new Date(); exp.setDate(exp.getDate() + 30 - ci * 4 - i);
        this.db.capturadas.push({ id: `cm-${i}-${ci}-${k}`, empresa_id: eid, tipo: k % 5 === 4 ? 'cte' : 'nfe', chave: `25${comp.slice(2, 4)}${comp.slice(5, 7)}${f[1]}55001${num.padStart(9, '0')}1${String(k).padStart(8, '0')}${k % 10}`, numero: num, emit_cnpj: f[1], emit_nome: f[0], emit_uf: f[2], dest_cnpj: this.db.empresas[i].cnpj, emissao: `${comp}-${String(3 + k * 3).padStart(2, '0')}`, competencia: comp, valor: Math.round((380 + k * 517.35 + i * 120) * 100) / 100, situacao: 'completa', origem: 'demo', criado_em: new Date(Date.now() - (k + 1) * 36e5).toISOString(), expira_em: exp.toISOString().slice(0, 10), integrado_em: k < 3 ? new Date().toISOString() : null });
      }
    }));
    this.db.fornecedores ||= [{ id: 'fo-1', escritorio_id: null, nome: 'Distribuidora Aurora Ltda', cnpj: '12345678000195', apelidos: ['Distribuidora Aurora Ltda'] }, { id: 'fo-2', escritorio_id: null, nome: 'Atacado Boa Vista', cnpj: '23456789000110', apelidos: ['Atacado Boa Vista'] }];
  }
  async certidoes(ids) { this._monitSeed(); const l = [].concat(ids); return this.db.certidoes.filter((c) => l.includes(c.empresa_id)).sort((a, b) => String(b.validade).localeCompare(String(a.validade))); }
  async salvarCertidao(x) { this._monitSeed(); if (x.id) { const i = this.db.certidoes.findIndex((c) => c.id === x.id); this.db.certidoes[i] = { ...this.db.certidoes[i], ...x }; return this.db.certidoes[i]; } const n = { ...x, id: 'ct-' + Date.now() + Math.random().toString(36).slice(2, 5), criado_em: new Date().toISOString(), criado_nome: 'Visitante' }; this.db.certidoes.push(n); return n; }
  async excluirCertidao(c) { this.db.certidoes = (this.db.certidoes || []).filter((x) => x.id !== c.id); }
  async enviarPdfCertidao(eid, arquivo) { (this.db.pdfsCert ||= {})[eid + '/' + arquivo.name] = arquivo; return eid + '/' + arquivo.name; }
  async linkCertidao(caminho) { const f = this.db.pdfsCert?.[caminho]; if (!f) throw new Error('Modo demonstração: certidão de exemplo, sem arquivo.'); return URL.createObjectURL(f); }
  async fornecedores(esc) { this._monitSeed(); return this.db.fornecedores.filter((f) => (f.escritorio_id || null) === (esc || null)).sort((a, b) => a.nome.localeCompare(b.nome)); }
  async salvarFornecedor(x) {
    this._monitSeed(); const cn = String(x.cnpj || '');
    if (cn && this.db.fornecedores.some((f) => f.id !== x.id && f.cnpj === cn && (f.escritorio_id || null) === (x.escritorio_id || null))) throw new Error('Já existe um fornecedor com este CNPJ no escritório.');
    if (x.id) { const i = this.db.fornecedores.findIndex((f) => f.id === x.id); this.db.fornecedores[i] = { ...this.db.fornecedores[i], ...x }; return this.db.fornecedores[i]; }
    const n = { apelidos: [], ...x, id: 'fo-' + Date.now() + Math.random().toString(36).slice(2, 5) }; this.db.fornecedores.push(n); return n;
  }
  async excluirFornecedor(id) { this.db.fornecedores = (this.db.fornecedores || []).filter((f) => f.id !== id); }
  async integrarCapturadas(eid, comp) { this._monitSeed(); let n = 0; for (const x of this.db.capturadas || []) if (x.empresa_id === eid && x.competencia === comp && !x.integrado_em) { x.integrado_em = new Date().toISOString(); n++; } return n; }
  async sindicatos(eid) { return (this.db.sindicatos ||= []).filter((x) => x.empresa_id === eid); }
  async sindicatosDe(ids) { return (this.db.sindicatos ||= []).filter((x) => ids.includes(x.empresa_id)); }
  async salvarSindicato(x) { this.db.sindicatos ||= []; if (x.id) { const i = this.db.sindicatos.findIndex((y) => y.id === x.id); this.db.sindicatos[i] = { ...this.db.sindicatos[i], ...x }; return this.db.sindicatos[i]; } if (this.db.sindicatos.some((y) => y.empresa_id === x.empresa_id && y.cnpj === x.cnpj)) throw new Error('Este sindicato já está cadastrado nesta empresa.'); const n = { status: 'novo', status_texto: '', achados: [], monitorar: true, ...x, id: 'sd-' + Date.now() + Math.random().toString(36).slice(2, 6), criado_em: new Date().toISOString() }; this.db.sindicatos.push(n); return n; }
  async excluirSindicato(id) { this.db.sindicatos = (this.db.sindicatos || []).filter((x) => x.id !== id); }
  async convencoes(eid) { return (this.db.convencoes ||= []).filter((x) => x.empresa_id === eid).sort((a, b) => String(b.vigencia_ini || '').localeCompare(String(a.vigencia_ini || ''))); }
  async salvarConvencao(x) { this.db.convencoes ||= []; if (x.id) { const i = this.db.convencoes.findIndex((y) => y.id === x.id); this.db.convencoes[i] = { ...this.db.convencoes[i], ...x }; return this.db.convencoes[i]; } const n = { ...x, id: 'cv-' + Date.now() + Math.random().toString(36).slice(2, 6), criado_em: new Date().toISOString() }; this.db.convencoes.push(n); return n; }
  async excluirConvencao(c) { this.db.convencoes = (this.db.convencoes || []).filter((x) => x.id !== c.id); }
  async guardarConvencaoPdf() { return ''; }
  async linkConvencaoPdf() { throw new Error('No modo demonstração o PDF não fica guardado.'); }
  async consultarConvencoes(eid, sid) {
    const l = (await this.sindicatos(eid)).filter((x) => !sid || x.id === sid); const agora = new Date().toISOString();
    for (const x of l) Object.assign(x, { status: 'fora_do_ar', status_texto: 'No modo demonstração a consulta ao Mediador não roda. Confira pelo PDF.', ultima_consulta: agora });
    return { ok: true, resultado: l.map((x) => ({ id: x.id, status: x.status, texto: x.status_texto, achados: [] })) };
  }
  async preench(chave) { return (this.db.preenchimentos ||= []).find((x) => x.chave === chave)?.dados || null; }
  async salvarPreench(chave, empresaId, dados) { const l = (this.db.preenchimentos ||= []); const i = l.findIndex((x) => x.chave === chave); const n = { chave, empresa_id: empresaId || null, dados, atualizado_em: new Date().toISOString() }; if (i >= 0) l[i] = n; else l.push(n); return n; }
  async auditorias(empresaId) { return (this.db.auditorias ||= []).filter((x) => x.empresa_id === empresaId).sort((a, b) => String(b.competencia).localeCompare(a.competencia)); }
  async salvarAuditoria(a) { const n = { ...a, id: 'au-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; (this.db.auditorias ||= []).push(n); return n; }
  async atividades() { return this.db.atividades ||= []; }
  async salvarAtividade(a) { this.db.atividades ||= []; if (a.id) { const i = this.db.atividades.findIndex((x) => x.id === a.id); this.db.atividades[i] = { ...this.db.atividades[i], ...a }; return this.db.atividades[i]; } const n = { ...a, id: 'at-' + Math.random().toString(36).slice(2), owner: 'demo', criado_em: new Date().toISOString() }; this.db.atividades.push(n); return n; }
  async excluirAtividade(id) { this.db.atividades = this.db.atividades.filter((x) => x.id !== id); this.db.feitas = (this.db.feitas || []).filter((f) => f.atividade_id !== id); }
  async feitas(de, ate) { return (this.db.feitas ||= []).filter((f) => f.competencia >= de && f.competencia <= ate); }
  async marcarFeita(f) { const n = { ...f, id: 'fe-' + Math.random().toString(36).slice(2), feito_em: new Date().toISOString() }; (this.db.feitas ||= []).push(n); return n; }
  async desmarcarFeita(id) { this.db.feitas = (this.db.feitas || []).filter((f) => f.id !== id); }
  async travarEdicao() {}
  async liberarEdicao() {}
  async faturas(id, comp) { return this.db.apuracoes.filter((a) => a.empresa_id === id && a.competencia === comp).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))); }
  async apuracao(id) { return this.db.apuracoes.find((a) => a.id === id) || null; }
  async resumos(ids, de, ate) { const l = [].concat(ids); return this.db.apuracoes.filter((a) => l.includes(a.empresa_id) && a.competencia >= de && a.competencia <= ate).map((a) => ({ ...a, modulo: a.dados?.modulo, receita: a.dados?.receita })); }
  async guiasDe(ids) { const l = [].concat(ids); return this.db.guias.filter((g) => l.includes(g.empresa_id)); }
  async regimes(ids) { const l = [].concat(ids); return (this.db.regimes ||= []).filter((r) => l.includes(r.empresa_id)); }
  async salvarRegime(r) {
    this.db.regimes ||= [];
    if (r.id) { const i = this.db.regimes.findIndex((x) => x.id === r.id); this.db.regimes[i] = { ...this.db.regimes[i], ...r }; return this.db.regimes[i]; }
    const n = { ...r, id: 'rg-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; this.db.regimes.push(n); return n;
  }
  async excluirRegime(id) { this.db.regimes = (this.db.regimes || []).filter((x) => x.id !== id); }
  async enviarTermo(empresaId, arquivo) { const c = 'demo/' + Date.now() + '-' + arquivo.name; (this.db.arquivos ||= {})[c] = URL.createObjectURL(arquivo); return c; }
  async linkTermo(c) { return this.db.arquivos?.[c] || ''; }
  async apagarTermo(c) { if (this.db.arquivos) delete this.db.arquivos[c]; }
  async rascunho(id, comp, modulo) { return this.db.apuracoes.find((a) => a.empresa_id === id && a.competencia === comp && a.status === 'rascunho' && a.dados?.modulo === modulo) || null; }
  async excluirApuracao(id) { this.db.apuracoes = this.db.apuracoes.filter((a) => a.id !== id); }
  async apuracoes(id, comp) { return this.db.apuracoes.filter((a) => a.empresa_id === id && a.competencia === comp); }
  async salvarApuracao(a) {
    if (a.id) { const i = this.db.apuracoes.findIndex((x) => x.id === a.id); this.db.apuracoes[i] = { ...this.db.apuracoes[i], ...a }; return { id: a.id }; }
    const n = { ...a, id: 'a-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; this.db.apuracoes.push(n); return { id: n.id };
  }
  async guardarArquivo(eid, mod, comp, bytes) { const k = `${eid}/${mod}`; const m = ((this.db.txts ||= {})[k] ||= {}); m[comp] = bytes; const ks = Object.keys(m).sort().reverse(); for (const x of ks.slice(3)) delete m[x]; return k + '/' + comp; }
  async arquivosGuardados(eid, mod) { return Object.keys(this.db.txts?.[`${eid}/${mod}`] || {}).sort().reverse(); }
  async lerArquivo(eid, mod, comp) { return this.db.txts?.[`${eid}/${mod}`]?.[comp] || null; }
  async salvarPrecos(lista) { const l = (this.db.precos ||= []); for (const p of lista) if (!l.some((x) => x.empresa_id === p.empresa_id && x.chave_nota === p.chave_nota && x.chave_prod === p.chave_prod)) l.push({ ...p, id: 'pr-' + Math.random().toString(36).slice(2) }); }
  async precos(ids, { de } = {}) { const l = [].concat(ids); return (this.db.precos ||= []).filter((p) => l.includes(p.empresa_id) && (!de || p.competencia >= de)).sort((a, b) => String(a.data).localeCompare(String(b.data))); }
  async certificados(ids) { this._monitSeed(); const l = [].concat(ids); return (this.db.certificados ||= []).filter((c) => l.includes(c.empresa_id)); }
  async enviarCertificado(id, bytes, senha) { void bytes; if (!senha) throw new Error('Informe a senha do certificado.'); const e = this.db.empresas.find((x) => x.id === id); const m = { empresa_id: id, titular: e.razao, cnpj: e.cnpj, validade: new Date(Date.now() + 300 * 864e5).toISOString().slice(0, 10), enviado_em: new Date().toISOString() }; this.db.certificados = (this.db.certificados || []).filter((c) => c.empresa_id !== id).concat(m); return m; }
  async removerCertificado(id) { this.db.certificados = (this.db.certificados || []).filter((c) => c.empresa_id !== id); }
  async testarSefazNetlify(id) { void id; const t = (ms) => ({ ok: true, status: 200, ms, tls: 'TLSv1.2', cifra: 'ECDHE-RSA-AES256-SHA384' }); return { ok: true, via: 'netlify', regiao: 'us-east-2', pais: 'US', cidade: 'Columbus', ip: '0.0.0.0', testes: [{ nome: 'NF-e · Distribuição (Ambiente Nacional)', sem: t(150), com: t(210) }, { nome: 'NF-e · Eventos (Ciência da Operação)', sem: t(140), com: t(200) }, { nome: 'CT-e · Distribuição', sem: t(160), com: t(220) }] }; }
  async testarConexao(id) { void id; const t = (ms) => ({ ok: true, status: 200, ms }); return { ok: true, regiao: 'sa-east-1', ip: '0.0.0.0', pais: 'BR', cidade: 'São Paulo', testes: [{ nome: 'NF-e · Distribuição (Ambiente Nacional)', sem: t(120), com: t(180) }, { nome: 'NF-e · Eventos (Ciência da Operação)', sem: t(110), com: t(170) }, { nome: 'CT-e · Distribuição', sem: t(130), com: t(190) }, { nome: 'NFS-e · Ambiente de Dados Nacional', sem: t(90), com: t(140) }] }; }
  async capturar(id, servicos) {
    if (!(this.db.certificados || []).some((c) => c.empresa_id === id)) throw new Error('Cadastre o certificado digital desta empresa (modo demonstração: qualquer arquivo serve).');
    const e = this.db.empresas.find((x) => x.id === id); const l = (this.db.capturadas ||= []); const conta = { nfe: 0, cte: 0, nfse_prest: 0, nfse_tom: 0, canceladas: 0 };
    const comp = new Date().toISOString().slice(0, 7); const hoje = new Date().toISOString().slice(0, 10);
    const novo = (tipo, i, v, nome, uf) => { const ch = `25${comp.slice(2, 4)}${comp.slice(5, 7)}${String(11222333000181 + i).padStart(14, '0')}55001${String(1000 + i).padStart(9, '0')}1${String(i).padStart(8, '0')}${i % 10}`; if (l.some((x) => x.empresa_id === id && x.chave === ch && x.tipo === tipo)) return; l.push({ id: 'dc-' + Math.random().toString(36).slice(2), empresa_id: id, tipo, chave: ch, numero: String(1000 + i), emit_cnpj: String(11222333000181 + i), emit_nome: nome, emit_uf: uf, dest_cnpj: e.cnpj, emissao: hoje, competencia: comp, valor: v, situacao: 'completa', manifestada: true, nao_reconhecida: false, origem: 'sefaz', criado_em: new Date().toISOString(), expira_em: new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10) }); conta[tipo]++; };
    if (servicos.includes('nfe')) { novo('nfe', 1, 1850.4, 'DISTRIBUIDORA EXEMPLO LTDA', 'PE'); novo('nfe', 2, 920, 'INDUSTRIA FICTICIA SA', 'SP'); novo('nfe', 3, 315.9, 'ATACADO MODELO LTDA', 'PB'); }
    if (servicos.includes('cte')) novo('cte', 4, 210, 'TRANSPORTADORA EXEMPLO', 'PE');
    if (servicos.includes('nfse')) { novo('nfse_tom', 5, 1200, 'CONSULTORIA EXEMPLO LTDA', 'PB'); }
    return { ok: true, conta, total: Object.values(conta).reduce((a, b) => a + b, 0), mensagens: ['Modo demonstração: notas fictícias.'] };
  }
  async manifestarNota() { return { ok: true, cStat: '135', xMotivo: 'Evento registrado (demonstração)' }; }
  async capturadas(ids, { competencia } = {}) { this._monitSeed(); const l = [].concat(ids); return (this.db.capturadas || []).filter((n) => l.includes(n.empresa_id) && n.situacao !== 'ignorada' && (!competencia || n.competencia === competencia)); }
  async xmlCapturado() { return null; }
  async descartarCapturadas(id, comp) { this.db.capturadas = (this.db.capturadas || []).filter((n) => !(n.empresa_id === id && n.competencia === comp)); }
  async marcarNaoReconhecida(nid, v) { const n = (this.db.capturadas || []).find((x) => x.id === nid); if (n) n.nao_reconhecida = v; }
  async importarSaidas(id, notas) { const l = (this.db.capturadas ||= []); for (const n of notas) { const { xml, ...m } = n; void xml; if (!l.some((x) => x.empresa_id === id && x.tipo === 'saida' && x.chave === m.chave)) l.push({ ...m, id: 'ds-' + Math.random().toString(36).slice(2), empresa_id: id, tipo: 'saida', origem: 'zip', manifestada: false, nao_reconhecida: false, criado_em: new Date().toISOString(), expira_em: new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10) }); } return notas.length; }
  async reiniciarCaptura() { return { reiniciados: ['nfe', 'cte', 'nfse'], aguardar: {} }; }
  async buscarPorChave(id, chaves) { return { completas: [], resumos: [], fora: [], naoAchou: chaves.map((c) => ({ chave: c, motivo: 'modo demonstração' })), parou: '', restantes: [] }; }
  async capturaEstado() { return []; }
  async capturaConfig(ids) { const l = [].concat(ids); return (this.db.capcfg ||= []).filter((c) => l.includes(c.empresa_id)); }
  async salvarCapturaConfig(id, auto) { const l = (this.db.capcfg ||= []); const c = l.find((x) => x.empresa_id === id); if (c) c.auto = auto; else l.push({ empresa_id: id, auto }); }
  async usoCaptura() { return { notas: (this.db.capturadas || []).length, bytes: 0, banco: 0 }; }
  async avulsos() { return [...(this.db.avulsos || [])].sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))); }
  async salvarAvulso(a) { const l = (this.db.avulsos ||= []); if (a.id) { const i = l.findIndex((x) => x.id === a.id); l[i] = { ...l[i], ...a }; return { id: a.id }; } const r = { ...a, id: 'av-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; l.push(r); return { id: r.id }; }
  async excluirAvulso(id) { this.db.avulsos = (this.db.avulsos || []).filter((x) => x.id !== id); }
  async guardarAvulso(id, nome, bytes) { ((this.db.avfiles ||= {})[id] ||= {})[nome] = bytes; }
  async lerAvulso(id, nome) { return this.db.avfiles?.[id]?.[nome] || null; }
  async nfseDoMes(ids, comp) { return this.db.apuracoes.filter((a) => ids.includes(a.empresa_id) && a.competencia === comp && a.dados?.modulo === 'nfse'); }
  async funcionarios(eid) { return (this.db.funcionarios || []).filter((f) => f.empresa_id === eid).sort((a, b) => a.nome.localeCompare(b.nome)); }
  async funcionariosDe(ids) { return (this.db.funcionarios || []).filter((f) => ids.includes(f.empresa_id)); }
  async salvarFuncionario(f) {
    this.db.funcionarios = this.db.funcionarios || [];
    if (f.id) { const i = this.db.funcionarios.findIndex((x) => x.id === f.id); this.db.funcionarios[i] = { ...this.db.funcionarios[i], ...f }; return this.db.funcionarios[i]; }
    if (f.cpf && this.db.funcionarios.some((x) => x.empresa_id === f.empresa_id && x.cpf === f.cpf)) throw new Error('Já existe um funcionário com este CPF nesta empresa.');
    const n = { ferias: [], dados: {}, situacao: 'ativo', ...f, id: 'f-' + Math.random().toString(36).slice(2) }; this.db.funcionarios.push(n); return n;
  }
  async excluirFuncionario(id) { this.db.funcionarios = (this.db.funcionarios || []).filter((f) => f.id !== id); }
  async modulosFeitos(eid, mod) { return this.db.apuracoes.filter((a) => a.empresa_id === eid && (a.dados?.modulo || a.modulo) === mod).sort((a, b) => String(b.competencia).localeCompare(String(a.competencia))); }
  async meusChamados() { return this.db.chamados; }
  async abrirChamado(c, arquivos = []) { this.db.chamados.unshift({ ...c, anexos: arquivos.map((f) => ({ nome: f.name, caminho: '', tamanho: f.size || 0 })), id: 'c-' + Date.now(), owner: 'demo', email: 'demo@apura.exemplo', status: 'aberto', resposta: '', criado_em: new Date().toISOString() }); }
  async linkAnexo() { throw new Error('No modo demonstração o anexo não fica guardado.'); }
  async adminResumo() { return { usuarios: 3, usuarios_ativos_30d: 2, bloqueados: 0, empresas: 5, apuracoes_mes: 4, chamados_abertos: this.db.chamados.filter((c) => c.status === 'aberto').length, st_conferir: (this.db.tabelaST || []).filter((t) => t.conferir).length }; }
  async adminUsuarios() { return this.db.usuarios; }
  // Financeiro na demonstração: tudo fica só nesta aba
  _fl(k) { return (this.db[k] ||= []); }
  async finContas(emp) { return this._fl('finContas').filter((c) => c.empresa_id === emp); }
  async salvarFinConta(c) { const l = this._fl('finContas'); if (c.id) { Object.assign(l.find((x) => x.id === c.id) || {}, c); return { id: c.id }; } const n = { ...c, id: 'fc-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; l.push(n); return { id: n.id }; }
  async excluirFinConta(id) { this.db.finContas = this._fl('finContas').filter((c) => c.id !== id); }
  async finLancs(emp) { return this._fl('finLancs').filter((c) => c.empresa_id === emp).map((x) => ({ ...x })); }
  async salvarFinLanc(l) { const L = this._fl('finLancs'); if (l.id) { const x = L.find((y) => y.id === l.id); Object.assign(x, l); return { ...x }; } const n = { status: 'aberto', aprovacao: 'livre', juros: 0, multa: 0, desconto: 0, parceiro: '', categoria: '', centro: '', ...l, id: 'fl-' + Math.random().toString(36).slice(2), criado_em: new Date().toISOString() }; L.push(n); return { ...n }; }
  async salvarFinLancs(lista) { const out = []; for (const l of lista) out.push(await this.salvarFinLanc(l)); return out; }
  async excluirFinLanc(id) { this.db.finLancs = this._fl('finLancs').filter((c) => c.id !== id); }
  async finConfig(emp) { return (this.db.finConfig ||= {})[emp] || null; }
  async salvarFinConfig(emp, dados) { (this.db.finConfig ||= {})[emp] = dados; }
  async finUpload(caminho, arquivo) { (this.db.finArquivos ||= {})[caminho] = arquivo; return caminho; }
  async finLink(caminho) { const f = this.db.finArquivos?.[caminho]; if (!f) throw new Error('Arquivo não encontrado nesta demonstração'); return URL.createObjectURL(f); }
  async escalaCriarLink(empresaId, dados) { const codigo = 'DEMO' + Math.random().toString(36).slice(2, 10).toUpperCase(); (this.db.escalaLinks ||= []).unshift({ codigo, empresa_id: empresaId, dados, status: 'aberto', comentario: '', proposta: null, criado_em: new Date().toISOString() }); return { codigo }; }
  async escalaLinks(empresaId) { return (this.db.escalaLinks || []).filter((x) => x.empresa_id === empresaId); }
  async escalaLinkStatus(codigo, status, comentario = '') { const x = (this.db.escalaLinks || []).find((y) => y.codigo === codigo); if (x) Object.assign(x, { status, comentario }); }
  async convidarUsuario(email, nome, modo = 'link') { (this.db.usuarios ||= []).push({ id: 'u-' + Math.random().toString(36).slice(2), email, nome, empresas: 0, criado_em: new Date().toISOString(), ultimo_acesso: null, bloqueado: false }); return { ok: true, modo, tipo: 'convite', link: modo === 'link' ? `${location.origin}/c/DEMO1234` : undefined, email, nome }; }
  async adminBloquear(alvo, b) { const u = this.db.usuarios.find((x) => x.id === alvo); if (u) u.bloqueado = b; }
  async adminExcluir(id) { const u = this.db.usuarios.find((x) => x.id === id); if (u && (u.empresas || u.ultimo_acesso)) throw new Error('Este usuário já tem dados no apura. (empresas, apurações ou escritório). Para não apagar nada por engano, ele não pode ser excluído: use Bloquear.'); this.db.usuarios = this.db.usuarios.filter((x) => x.id !== id); return { ok: true }; }
  async adminChamados() { return this.db.chamados; }
  async adminResponder(id, resposta, status) { const c = this.db.chamados.find((x) => x.id === id); Object.assign(c, { resposta, status, respondido_em: new Date().toISOString() }); }
  async adminSalvarAviso(a) { if (a.id) Object.assign(this.db.avisos.find((x) => x.id === a.id), a); else this.db.avisos.unshift({ ...a, id: 'av-' + Date.now(), criado_em: new Date().toISOString() }); }
  async adminExcluirAviso(id) { this.db.avisos = this.db.avisos.filter((x) => x.id !== id); }
  async adminSalvarParametro(chave, valor) { const l = await this.parametros(); const p = l.find((x) => x.chave === chave); if (p) p.valor = valor; else l.push({ chave, valor }); }
  async adminSalvarST(t) { const i = this.db.tabelaST.findIndex((x) => x.id === t.id); if (i >= 0) this.db.tabelaST[i] = { ...this.db.tabelaST[i], ...t }; else this.db.tabelaST.push({ ...t, id: Date.now() }); }
  async guias(id) { return this.db.guias.filter((g) => g.empresa_id === id); }
  async transferidas(id) { return this.db.transferidas.filter((t) => t.empresa_id === id && t.status === 'pendente'); }
  async salvarTransferida(t) { this.db.transferidas.push({ ...t, id: 't-' + Math.random().toString(36).slice(2), status: 'pendente' }); }
  async marcarTransferida(id, status) { const t = this.db.transferidas.find((x) => x.id === id); if (t) t.status = status; }
  async registrar(empresaId, modulo, acao, detalhe = {}) {
    this.db.historico.unshift({ id: Date.now(), empresa_id: empresaId, modulo, acao, detalhe, criado_em: new Date().toISOString() });
  }
  async historico(id) { return this.db.historico.filter((x) => !id || x.empresa_id === id); }
}
