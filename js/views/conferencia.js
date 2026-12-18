// apura. — conferência na importação: o arquivo é mesmo desta empresa? (CNPJ e Inscrição Estadual)
import { h, fmtCNPJ, janelaFechavel } from '../ui.js';

const dig = (s) => String(s || '').replace(/\D/g, '');
export const fmtIE = (ie) => { const d = dig(ie); return d.length === 9 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d)/, '$1.$2.$3-$4') : d; };
const nomeEmp = (e) => `${e.razao}${e.estabelecimento ? ' · ' + e.estabelecimento : ''}`;

// itens: [{ tipo: 'cnpj'|'ie', valor, oque }]  → devolve 'continuar' | 'cancelar' | 'trocou'
export function conferirEmpresa({ S, emp, itens, abrir }) {
  if (!dig(emp.cnpj)) return Promise.resolve('continuar'); // sem CNPJ (ferramenta rápida sem identificação): não há com o que comparar
  const prob = itens.filter((x) => x.valor && (x.tipo === 'cnpj' ? dig(x.valor) !== emp.cnpj : dig(emp.ie) && dig(x.valor) !== dig(emp.ie)));
  if (!prob.length) return Promise.resolve('continuar');
  // a qual empresa cadastrada o arquivo pertence?
  const alvo = (x) => (S.todasEmpresas || S.empresas || []).find((e) => e.id !== emp.id && (x.tipo === 'cnpj' ? e.cnpj === dig(x.valor) : dig(e.ie) === dig(x.valor)));
  const sugestao = prob.map(alvo).find(Boolean);
  return new Promise((res) => {
    const fechar = (v) => { ov.remove(); res(v); };
    const linhas = prob.map((x) => {
      const mesmoGrupo = x.tipo === 'cnpj' && dig(x.valor).slice(0, 8) === emp.cnpj.slice(0, 8);
      return h('li', null, `${x.oque}: ${x.tipo === 'cnpj' ? 'CNPJ ' + fmtCNPJ(x.valor) : 'IE ' + fmtIE(x.valor)}`,
        mesmoGrupo ? h('span', { class: 'muted' }, ` — outro estabelecimento do grupo (final ${dig(x.valor).slice(8, 12)}-${dig(x.valor).slice(12)})`) : null);
    });
    const ov = h('div', { class: 'overlay' }, h('div', { class: 'modal', role: 'alertdialog', 'aria-modal': 'true' },
      h('h3', { style: { color: 'var(--red)' } }, 'A empresa não é a mesma'),
      h('p', null, `A empresa aberta é ${nomeEmp(emp)} (CNPJ ${fmtCNPJ(emp.cnpj)}${emp.ie ? ', IE ' + fmtIE(emp.ie) : ''}). O que você importou é de outra:`),
      h('ul', { class: 'lista', style: { margin: '8px 0' } }, ...linhas.slice(0, 8), prob.length > 8 ? h('li', null, `e mais ${prob.length - 8}…`) : null),
      sugestao ? h('p', null, 'Parece ser de: ', h('b', null, nomeEmp(sugestao))) : null,
      h('div', { class: 'acts', style: { flexWrap: 'wrap' } },
        h('button', { class: 'btn ghost', onclick: () => fechar('cancelar') }, 'Não importar'),
        h('button', { class: 'btn ghost', onclick: () => fechar('continuar') }, 'Continuar mesmo assim'),
        sugestao ? h('button', { class: 'btn primary', onclick: () => { destino = sugestao.id; fechar('trocou'); setTimeout(() => abrir?.(sugestao.id), 0); } }, `Levar para ${sugestao.estabelecimento || 'essa empresa'}`) : null)));
    document.body.appendChild(janelaFechavel(ov, () => fechar('cancelar'), { fora: false }));
  });
}
export function avisoSemIE(emp) {
  return !dig(emp.ie) ? 'Cadastre a Inscrição Estadual em Cadastro › Perfil da empresa para o sistema conferir se o extrato da SEFAZ é desta empresa.' : '';
}

// importação guardada para continuar na empresa certa
// a importação fica presa à empresa de destino: só continua quando essa empresa for aberta
let pendente = null; let destino = null;
export const guardarImportacao = (modulo, dados) => { pendente = destino ? { modulo, dados, destino } : null; destino = null; };
export const retomarImportacao = (modulo, empId) => { if (pendente?.modulo !== modulo || pendente.destino !== empId) return null; const d = pendente.dados; pendente = null; return d; };
