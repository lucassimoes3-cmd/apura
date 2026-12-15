-- apura. — banco v3 (rode depois do schema_v2.sql). Pode rodar mais de uma vez.
-- 1) CNAE no cadastro da empresa (entra no texto da revisão de fatura)
alter table public.empresas add column if not exists cnae text not null default '';

-- 2) Motivos e modelos de justificativa da revisão (editáveis na Área Mestre)
insert into public.parametros (chave, valor, descricao) values
('revisao', '{"motivos":["Mercadoria destinada a industrialização – insumo","Mercadoria para uso e consumo","Ativo imobilizado","Erro no cálculo do imposto","Mercadoria não sujeita à antecipação"],"modelos":[{"id":"A","nome":"Insumo industrial (art. 106)","texto":"Solicitamos a exclusão da cobrança, pois as mercadorias adquiridas destinam-se à utilização como insumos no processo industrial da empresa, enquadrada no CNAE {cnae}, sujeita ao regime normal de apuração do ICMS, não se enquadrando na antecipação prevista no art. 106, inciso I, alínea g, do RICMS/PB."},{"id":"B","nome":"Ingredientes (Portaria 10/2017)","texto":"Solicitamos a exclusão da cobrança, pois as mercadorias são utilizadas como ingredientes na composição dos produtos comercializados, sem revenda individualizada, conforme art. 1º, II, e art. 3º do Anexo III da Portaria nº 00010/2017/GSER."},{"id":"C","nome":"Erro no cálculo","texto":"Solicitamos a revisão do valor cobrado, pois o cálculo correto do imposto, considerando a base de cálculo e as alíquotas aplicáveis à operação, resulta em ICMS de {devido}, conforme planilha anexa."}]}', 'Motivos e modelos de justificativa da revisão de fatura')
on conflict (chave) do nothing;
