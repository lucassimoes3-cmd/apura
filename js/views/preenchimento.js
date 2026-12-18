// apura. — Preenchimento para geração de declarações (dados do contador e dados de EFD de cada empresa)
// Preenche uma vez; serve para o SPED Fiscal e o SPED Contribuições. O botão "Importar dados de preenchimento"
// lê um SPED antigo (TXT) ou, para a empresa, o Cartão CNPJ (PDF). Quem nunca teve SPED preenche à mão.
import { h, toast, fmtCNPJ, soDigitos, janelaFechavel } from '../ui.js';
import { textoDoPdf } from '../fiscal/leitura.js';
import { lerCartaoCnpj } from '../fiscal/documentos.js';
import { bytesParaTexto } from '../fiscal/sped.js';

const CONTADOR = [
  ['nome', 'Nome do contador', 'Nome completo', true], ['cpf', 'CPF', '000.000.000-00', true], ['crc', 'CRC', 'UF-000000/O-0', true],
  ['cnpj', 'CNPJ do escritório', ''], ['email', 'E-mail', 'nome@escritorio.com.br', true], ['fone', 'Telefone', '(00) 0000-0000'],
  ['cep', 'CEP', '00000-000', true], ['end', 'Endereço', 'Rua, avenida…', true], ['num', 'Número', 'S/N'], ['compl', 'Complemento', ''],
  ['bairro', 'Bairro', '', true], ['cod_mun', 'Código do município (IBGE)', '7 dígitos', true],
];
const EMPRESA = [
  ['fantasia', 'Nome fantasia', ''], ['im', 'Inscrição municipal', ''], ['suframa', 'SUFRAMA', 'só se tiver'],
  ['cep', 'CEP', '00000-000', true], ['end', 'Endereço', 'Rua, avenida…', true], ['num', 'Número', 'S/N'], ['compl', 'Complemento', ''],
  ['bairro', 'Bairro', '', true], ['cod_mun', 'Código do município (IBGE)', '7 dígitos', true], ['fone', 'Telefone', '(00) 0000-0000'], ['email', 'E-mail', ''],
];
// opções da EFD (a primeira é a mais usada; a sugestão inicial depende do cadastro da empresa)
const PERFIL = [['A', 'Perfil A'], ['B', 'Perfil B'], ['C', 'Perfil C']];
const ATIV_FISCAL = [['1', 'Outros (comércio, serviços…)'], ['0', 'Industrial ou equiparado']];
const INCID = [['2', 'Cumulativo (Lucro Presumido)'], ['1', 'Não cumulativo (Lucro Real)'], ['3', 'Cumulativo e não cumulativo']];
const ATIV_CONTRIB = [['2', 'Comércio'], ['1', 'Prestação de serviços'], ['0', 'Industrial ou equiparado'], ['9', 'Atividade preponderante: outras']];
const NAT_PJ = [['00', 'Sociedade empresária em geral'], ['01', 'Sociedade cooperativa'], ['04', 'Sociedade em conta de participação'], ['05', 'Optante do Simples (Contribuições)']];

export function sugestaoEmpresa(e) {
  const ind = (e.tipos || []).includes('industria');
  const real = /real/i.test(e.regime || '');
  const serv = (e.tipos || []).length === 1 && e.tipos[0] === 'servicos';
  return { perfil: 'A', ind_ativ: ind ? '0' : '1', incidencia: real ? '1' : '2', ativ_contrib: ind ? '0' : serv ? '1' : '2', nat_pj: '00' };
}
export const faltando = (campos, d) => campos.filter(([k, , , obr]) => obr && !String(d?.[k] || '').trim()).map(([, rot]) => rot);

// lê um SPED (Fiscal ou Contribuições) e devolve { contador, empresa, cnpj }
export function lerPreenchimentoSped(texto) {
  const L = texto.split(/\r?\n/).map((l) => l.split('|'));
  const z = L.find((r) => r[1] === '0000'); if (!z) throw new Error('Não é um arquivo SPED (falta o registro 0000).');
  const fiscal = /^\d{8}$/.test(z[4] || '');   // EFD ICMS/IPI: |0000|COD_VER|COD_FIN|DT_INI|DT_FIN|NOME|CNPJ|...
  const empresa = {}; let cnpj = '';
  if (fiscal) { cnpj = z[7] || ''; Object.assign(empresa, { cod_mun: z[11] || '', im: z[12] || '', suframa: z[13] || '', perfil: z[14] || '', ind_ativ: z[15] || '' }); }
  else { cnpj = z[9] || ''; Object.assign(empresa, { cod_mun: z[11] || '', suframa: z[12] || '', nat_pj: z[13] || '', ativ_contrib: z[14] || '' });
    const r110 = L.find((r) => r[1] === '0110'); if (r110) empresa.incidencia = r110[2] || ''; }
  const r5 = L.find((r) => r[1] === '0005');
  if (r5) Object.assign(empresa, { fantasia: r5[2] || '', cep: r5[3] || '', end: r5[4] || '', num: r5[5] || '', compl: r5[6] || '', bairro: r5[7] || '', fone: r5[8] || '', email: r5[10] || '' });
  const r100 = L.find((r) => r[1] === '0100');
  const contador = r100 ? { nome: r100[2] || '', cpf: r100[3] || '', crc: r100[4] || '', cnpj: r100[5] || '', cep: r100[6] || '', end: r100[7] || '', num: r100[8] || '', compl: r100[9] || '', bairro: r100[10] || '', fone: r100[11] || '', email: r100[13] || '', cod_mun: r100[14] || '' } : null;
  for (const o of [empresa, contador]) if (o) for (const k of Object.keys(o)) if (!String(o[k]).trim()) delete o[k];
  return { contador, empresa, cnpj: soDigitos(cnpj) };
}

export async function viewPreenchimento({ S, cabecalho }) {
  const store = S.store;
  let aba = 'contador';
  let contador = (await store.preench('contador').catch(() => null)) || {};
  const corpo = h('div');
  const escolher = (accept, aoLer) => { const i = h('input', { type: 'file', accept, style: { display: 'none' }, onchange: async () => { const f = i.files[0]; if (f) try { await aoLer(f); } catch (e) { toast(e.message); } } }); document.body.append(i); i.click(); setTimeout(() => i.remove(), 60000); };
  const campos = (defs, d) => h('div', { class: 'pgrid' }, ...defs.map(([k, rot, ph, obr]) => h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot, obr ? null : h('span', { class: 'muted' }, ' · opcional')),
    h('input', { class: 'input', value: d[k] || '', placeholder: ph || '', oninput: (e) => { d[k] = e.target.value; } }))));
  const seletor = (rot, opts, d, k) => h('div', { class: 'field' }, h('label', { class: 'lbl' }, rot),
    h('select', { class: 'input', onchange: (e) => { d[k] = e.target.value; } }, ...opts.map(([v, t]) => h('option', { value: v, selected: String(d[k] ?? opts[0][0]) === v }, t))));

  function telaContador() {
    const d = { ...contador };
    const falta = faltando(CONTADOR, contador);
    return h('div', { class: 'card' },
      h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Contador'), h('div', { class: 'small muted' }, 'Vale para todas as empresas (registro 0100).')),
        h('button', { class: 'btn ghost sm', onclick: () => escolher('.txt', async (f) => {
          const r = lerPreenchimentoSped(bytesParaTexto(new Uint8Array(await f.arrayBuffer())));
          if (!r.contador) throw new Error('Este SPED não tem o registro 0100 (contador).');
          contador = { ...contador, ...r.contador }; desenha(); toast('Dados do contador importados. Confira e salve.');
        }) }, 'Importar dados de preenchimento')),
      falta.length ? h('div', { class: 'msg warn slim' }, 'Falta: ' + falta.join(', ')) : h('div', { class: 'msg ok slim' }, 'Completo.'),
      campos(CONTADOR, d),
      h('div', { class: 'acts-end' }, h('button', { class: 'btn primary', onclick: async () => {
        try { await store.salvarPreench('contador', null, d); contador = d; toast('Contador salvo.'); desenha(); } catch (e) { toast(e.message); }
      } }, 'Salvar')));
  }

  async function editarEmpresa(e) {
    const salvo = (await store.preench('empresa:' + e.id).catch(() => null)) || {};
    const d = { ...sugestaoEmpresa(e), ...salvo };
    const corpoM = h('div');
    const desenhaM = () => corpoM.replaceChildren(
      h('div', { class: 'small muted', style: { marginBottom: '10px' } }, `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''} · CNPJ ${fmtCNPJ(e.cnpj)}${e.ie ? ' · IE ' + e.ie : ''} · ${e.uf || ''} · ${e.regime || ''}`),
      h('div', { class: 'pgrid' }, seletor('Perfil da EFD ICMS/IPI', PERFIL, d, 'perfil'), seletor('Atividade (EFD ICMS/IPI)', ATIV_FISCAL, d, 'ind_ativ'),
        seletor('Incidência PIS/COFINS', INCID, d, 'incidencia'), seletor('Atividade (Contribuições)', ATIV_CONTRIB, d, 'ativ_contrib'), seletor('Natureza da pessoa jurídica', NAT_PJ, d, 'nat_pj')),
      h('div', { class: 'lbl', style: { margin: '14px 0 4px' } }, 'Endereço e contato (registro 0005)'), campos(EMPRESA, d));
    desenhaM();
    const imp = h('button', { class: 'btn ghost sm', onclick: () => escolher('.txt,.pdf', async (f) => {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (/\.pdf$/i.test(f.name)) {
        const c = lerCartaoCnpj(await textoDoPdf(bytes));
        if (c.cnpj && c.cnpj !== soDigitos(e.cnpj)) throw new Error('O Cartão CNPJ é de outra empresa (' + fmtCNPJ(c.cnpj) + ').');
        const en = c.endereco || {};
        Object.assign(d, Object.fromEntries(Object.entries({ fantasia: c.fantasia, cep: en.cep, end: en.logradouro, num: en.numero, compl: en.complemento, bairro: en.bairro, email: en.email, fone: en.telefone }).filter(([, v]) => v)));
        toast('Dados do Cartão CNPJ importados. O código do município (IBGE) não consta no cartão: informe-o manualmente.');
      } else {
        const r = lerPreenchimentoSped(bytesParaTexto(bytes));
        if (r.cnpj && r.cnpj !== soDigitos(e.cnpj)) throw new Error('Este SPED é de outro CNPJ (' + fmtCNPJ(r.cnpj) + ').');
        Object.assign(d, r.empresa);
        if (r.contador && !contador.nome) { contador = r.contador; await store.salvarPreench('contador', null, contador).catch(() => {}); }
        toast('Dados do SPED importados. Confira e salve.');
      }
      desenhaM();
    }) }, 'Importar dados de preenchimento');
    const ov = h('div', { class: 'overlay' }); const fechar = () => ov.remove();
    ov.append(h('div', { class: 'modal lg' },
      h('div', { class: 'mh' }, h('h3', null, 'Dados de EFD da empresa'), h('div', { style: { marginLeft: 'auto', marginRight: '8px' } }, imp), h('button', { class: 'x', onclick: fechar }, '×')),
      h('div', { style: { maxHeight: '64vh', overflow: 'auto', paddingRight: '4px' } }, corpoM),
      h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: fechar }, 'Fechar'), h('button', { class: 'btn primary', onclick: async () => {
        try { await store.salvarPreench('empresa:' + e.id, e.id, d); fechar(); toast('Dados da empresa salvos.'); desenha(); } catch (err) { toast(err.message); }
      } }, 'Salvar'))));
    document.body.append(janelaFechavel(ov, fechar));
  }

  async function telaEmpresas() {
    const emps = (S.todasEmpresas || S.empresas || []).slice().sort((a, b) => (a.razao || '').localeCompare(b.razao || '') || String(a.cnpj).localeCompare(b.cnpj));
    const linhas = await Promise.all(emps.map(async (e) => {
      const d = await store.preench('empresa:' + e.id).catch(() => null);
      const falta = d ? faltando(EMPRESA, d) : ['tudo'];
      return h('div', { class: 'prow', onclick: () => editarEmpresa(e) },
        h('div', { class: 'cn' }, h('b', null, e.estabelecimento && !/matriz/i.test(e.estabelecimento) ? `${e.razao} · ${e.estabelecimento}` : e.razao), h('small', null, `CNPJ ${fmtCNPJ(e.cnpj)} · ${e.regime || ''}`)),
        h('span', { class: 'pill ' + (!d ? 'gray' : falta.length ? 'amber' : 'green') }, !d ? 'Não preenchido' : falta.length ? `Falta ${falta.length} campo${falta.length > 1 ? 's' : ''}` : 'Completo'));
    }));
    return h('div', { class: 'card' }, h('div', { class: 'chead' }, h('div', null, h('h3', null, 'Empresas'), h('div', { class: 'small muted' }, 'Perfil, atividade, incidência e endereço da EFD (registros 0000, 0005 e 0110). Clique para preencher.'))),
      emps.length ? h('div', { class: 'clist' }, ...linhas) : h('div', { class: 'small muted' }, 'Nenhuma empresa cadastrada.'));
  }

  async function desenha() {
    const seg = h('div', { class: 'seg', style: { marginBottom: '14px' } }, ...[['contador', 'Contador'], ['empresas', 'Empresas']].map(([k, t]) => h('button', { class: aba === k ? 'on' : '', onclick: () => { aba = k; desenha(); } }, t)));
    corpo.replaceChildren(seg, aba === 'contador' ? telaContador() : await telaEmpresas());
  }
  await desenha();
  return h('div', null, cabecalho('Preenchimento para geração de declarações', 'Dados usados no SPED Fiscal e no SPED Contribuições. Preencha uma vez.'), corpo);
}
