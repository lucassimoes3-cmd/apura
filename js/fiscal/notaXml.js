// apura. — lê o XML de uma nota emitida (NF-e ou NFS-e nacional) para a Área do Cliente:
// número, emissão, para quem foi, valor e o conteúdo (produtos ou serviço) — usado em "Enviar nota" e em "Copiar Nota:"
const dig = (s) => String(s || '').replace(/\D/g, '');
const num = (s) => { const n = Number(String(s || '').trim()); return Number.isFinite(n) ? n : 0; };

export function lerXmlNota(texto) {
  const doc = new DOMParser().parseFromString(String(texto || ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('O arquivo não é um XML válido.');
  const all = (el, tag) => [...(el?.getElementsByTagNameNS?.('*', tag) || [])];
  const one = (el, tag) => all(el, tag)[0] || null;
  const g = (el, tag) => (one(el, tag)?.textContent || '').trim();
  const endereco = (e) => (e ? [[g(e, 'xLgr'), g(e, 'nro')].filter(Boolean).join(', '), g(e, 'xBairro'), [g(e, 'xMun'), g(e, 'UF')].filter(Boolean).join('/'), g(e, 'CEP') ? 'CEP ' + g(e, 'CEP') : ''].filter(Boolean).join(' · ') : '');
  // NF-e (modelo 55/65)
  const inf = one(doc, 'infNFe');
  if (inf) {
    const ide = one(inf, 'ide'); const dest = one(inf, 'dest'); const tot = one(inf, 'ICMSTot');
    const itens = all(inf, 'det').map((d) => { const p = one(d, 'prod'); return { d: g(p, 'xProd'), q: num(g(p, 'qCom')) || 1, u: (g(p, 'uCom') || 'UN').toUpperCase().slice(0, 6), v: num(g(p, 'vUnCom')), ncm: g(p, 'NCM') }; });
    return {
      tipo: 'nfe', num: String(Number(g(ide, 'nNF')) || g(ide, 'nNF')), serie: g(ide, 'serie'), emissao: (g(ide, 'dhEmi') || g(ide, 'dEmi')).slice(0, 10), chave: dig(inf.getAttribute('Id')),
      natureza: g(ide, 'natOp'), total: num(g(tot, 'vNF')), emit: dig(g(one(inf, 'emit'), 'CNPJ') || g(one(inf, 'emit'), 'CPF')),
      dest: { doc: dig(g(dest, 'CNPJ') || g(dest, 'CPF')), nome: g(dest, 'xNome'), ie: dig(g(dest, 'IE')), end: endereco(one(dest, 'enderDest')), email: g(dest, 'email'), fone: dig(g(one(dest, 'enderDest'), 'fone')) },
      itens,
    };
  }
  // NFS-e nacional (padrão do Emissor Nacional)
  const nf = one(doc, 'infNFSe');
  if (nf) {
    const dps = one(nf, 'infDPS') || nf; const toma = one(dps, 'toma');
    const vServ = num(g(one(dps, 'vServPrest'), 'vServ')) || num(g(nf, 'vLiq'));
    return {
      tipo: 'nfse', num: g(nf, 'nNFSe'), emissao: (g(dps, 'dhEmi') || g(nf, 'dhProc')).slice(0, 10), chave: dig(nf.getAttribute('Id')), competencia: g(dps, 'dCompet'),
      total: vServ, servico: g(dps, 'xDescServ'), emit: dig(g(one(nf, 'emit'), 'CNPJ') || g(one(dps, 'prest'), 'CNPJ') || g(one(dps, 'prest'), 'CPF')), local: g(nf, 'xLocPrestacao') || g(nf, 'xLocIncid'),
      dest: { doc: dig(g(toma, 'CNPJ') || g(toma, 'CPF')), nome: g(toma, 'xNome'), ie: '', end: endereco(one(toma, 'end')), email: g(toma, 'email'), fone: dig(g(toma, 'fone')) },
    };
  }
  throw new Error('Não reconheci este XML como NF-e ou NFS-e.');
}
// texto curto da nota para listas: "Nº 1.284 · Hotel Mar Azul · R$ 2.400,00 · 12/11"
export function linhaNota(it) {
  const d = it.dados || {}; const nf = d.nf || {};
  const numero = nf.num ? 'Nº ' + Number(nf.num).toLocaleString('pt-BR') : '';
  const quem = d.dest?.nome || d.tomador?.nome || d.ref?.quem || nf.dest?.nome || '';
  const total = d.total ?? nf.total;
  const data = (nf.emissao || it.criado_em || '').slice(0, 10).split('-').reverse().slice(0, 2).join('/');
  return { numero, quem, valor: total != null && total !== '' ? 'R$ ' + Number(total).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '', data, tipo: (d.acao === 'cancelar' ? 'Cancelamento' : d.tipo === 'nfse' ? 'NFS-e' : 'NF-e') + (d.teste ? ' · teste, sem valor fiscal' : '') };
}
