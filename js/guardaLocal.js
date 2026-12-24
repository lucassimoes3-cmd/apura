// apura. — arquivos grandes guardados só neste computador (IndexedDB do navegador), nunca no servidor.
// Uso: o SPED Contribuições do Domínio fica no PC até a competência ser concluída, para não precisar anexar de novo.
const BANCO = 'apura-local'; const LOJA = 'arquivos';
function abrir() {
  return new Promise((ok, falha) => {
    if (typeof indexedDB === 'undefined') { falha(new Error('sem IndexedDB')); return; }
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(LOJA); };
    r.onsuccess = () => ok(r.result); r.onerror = () => falha(r.error);
  });
}
async function op(modo, f) {
  const db = await abrir();
  return new Promise((ok, falha) => { const tx = db.transaction(LOJA, modo); const req = f(tx.objectStore(LOJA)); tx.oncomplete = () => { ok(req?.result); db.close(); }; tx.onerror = () => { falha(tx.error); db.close(); }; });
}
export const chaveLocal = (...p) => p.join('|');
// guarda o arquivo (com nome e data) — devolve false se o navegador recusar (sem espaço, aba anônima…)
export async function guardarLocal(chave, file) {
  try { await op('readwrite', (s) => s.put({ nome: file.name, tipo: file.type || 'text/plain', em: new Date().toISOString(), blob: file }, chave)); return true; } catch { return false; }
}
export async function lerLocal(chave) {
  try { const x = await op('readonly', (s) => s.get(chave)); return x?.blob ? { arquivo: new File([x.blob], x.nome, { type: x.tipo }), em: x.em } : null; } catch { return null; }
}
export async function apagarLocal(chave) { try { await op('readwrite', (s) => s.delete(chave)); } catch { /* */ } }
