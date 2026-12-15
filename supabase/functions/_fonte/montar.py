# monta as Edge Functions (um arquivo só cada, para colar no painel do Supabase)
import re, pathlib
F = pathlib.Path(__file__).parent
base = (F/'base.js').read_text()
sefaz = re.sub(r'^export ', '', (F/'sefaz.js').read_text(), flags=re.M)
chave = re.search(r"SUPABASE_ANON_KEY = '([^']+)'", pathlib.Path('/tmp/zc/apura/js/config.js').read_text()).group(1)
for nome, tpl in [('apura-certificado', 'certificado.tpl.ts'), ('apura-captura', 'captura.tpl.ts')]:
    t = (F/tpl).read_text().replace('// @@BASE@@', base.replace('@@CHAVE_PUBLICA@@', chave)).replace('// @@SEFAZ@@', sefaz)
    d = F.parent/nome; d.mkdir(exist_ok=True); (d/'index.ts').write_text(t)
    print(nome, len(t))
