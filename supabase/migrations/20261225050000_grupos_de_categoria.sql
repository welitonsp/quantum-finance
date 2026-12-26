-- Grupo de uma categoria criada pela pessoa (Casa, Comida e bebida, Saúde e bem-estar...).
-- O lançamento continua guardando só o nome da categoria; o grupo serve para organizar
-- as listas e somar os relatórios. Sem grupo (null), o app usa o do catálogo pelo nome
-- e, por fim, "Outros". As chaves válidas ficam no app (src/shared/data/categoryCatalog.ts).
-- Coluna nova numa tabela que já existe: segue as permissões da tabela, nada novo para anon.
alter table public.categories
  add column if not exists group_key text
  constraint categories_group_key_format check (group_key is null or group_key ~ '^[a-z_]{1,30}$');
