# monta as Edge Functions (um arquivo só cada, para colar no painel do Supabase)
import re, pathlib
F = pathlib.Path(__file__).parent
base = (F/'base.js').read_text()
sefaz = re.sub(r'^export ', '', (F/'sefaz.js').read_text(), flags=re.M)
cfg = next((c for c in [pathlib.Path('/tmp/zc/apura/js/config.js'), F.parents[2]/'js'/'config.js', pathlib.Path('/home/claude/repo-apura/js/config.js')] if c.exists()), None)
chave = re.search(r"SUPABASE_ANON_KEY = '([^']+)'", cfg.read_text()).group(1)
nfse = re.sub(r'^export ', '', (F/'nfse.js').read_text(), flags=re.M)
for nome, tpl in [('apura-certificado', 'certificado.tpl.ts'), ('apura-captura', 'captura.tpl.ts'), ('apura-nfse', 'nfse.tpl.ts')]:
    t = (F/tpl).read_text().replace('// @@BASE@@', base.replace('@@CHAVE_PUBLICA@@', chave)).replace('// @@SEFAZ@@', sefaz).replace('// @@NFSE@@', nfse)
    d = F.parent/nome; d.mkdir(exist_ok=True); (d/'index.ts').write_text(t)
    print(nome, len(t))
