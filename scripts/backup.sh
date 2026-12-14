#!/usr/bin/env bash
# Backup completo do Supabase para o repositório PRIVADO de backup.
# Executado pelo workflow .github/workflows/backup.yml (veja docs/BACKUP.md).
#
# Variáveis: DB_URL (secret), SUPABASE_URL, DEST (pasta clonada do repositório de backup).
# Atenção: os logs de workflow deste repositório são PÚBLICOS. Nada aqui pode imprimir
# dados do banco; tudo é gravado direto em arquivo dentro de $DEST.
set -euo pipefail

: "${DB_URL:?faltando DB_URL}" "${SUPABASE_URL:?faltando SUPABASE_URL}" "${DEST:?faltando DEST}"

# 1) Banco: papéis, estrutura e dados (inclui contas em auth.users e metadados das fotos).
mkdir -p "$DEST/banco"
supabase db dump --db-url "$DB_URL" --role-only -f "$DEST/banco/papeis.sql"
supabase db dump --db-url "$DB_URL" -f "$DEST/banco/estrutura.sql"
supabase db dump --db-url "$DB_URL" --data-only --use-copy -f "$DEST/banco/dados.sql"

# Conferência mínima: os arquivos existem e os dados contêm as tabelas do app.
for f in papeis estrutura dados; do
  [ -s "$DEST/banco/$f.sql" ] || { echo "::error::banco/$f.sql ficou vazio"; exit 1; }
done
for t in public.participants public.matches public.profiles auth.users; do
  esquema=${t%%.*} tabela=${t#*.}
  grep -qE "\"?$esquema\"?\.\"?$tabela\"? " "$DEST/banco/dados.sql" \
    || { echo "::error::tabela $t não apareceu em dados.sql"; exit 1; }
done

# 2) Fotos de perfil (bucket público "fotos"): espelho completo dos arquivos.
rm -rf "$DEST/fotos"
mkdir -p "$DEST/fotos"
lista=$(mktemp)
psql "$DB_URL" -At -v ON_ERROR_STOP=1 \
  -c "select name from storage.objects where bucket_id = 'fotos' order by name" > "$lista"
n=0
while IFS= read -r nome; do
  [ -n "$nome" ] || continue
  # Só caminhos simples (ex.: <id>/<data>.jpg): nada de "..", barra inicial ou caracteres estranhos.
  if [[ ! "$nome" =~ ^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ || "$nome" == *..* ]]; then
    echo "::warning::foto com nome inesperado ignorada"; continue
  fi
  mkdir -p "$DEST/fotos/$(dirname "$nome")"
  curl -fsS --retry 3 -o "$DEST/fotos/$nome" "$SUPABASE_URL/storage/v1/object/public/fotos/$nome"
  n=$((n + 1))
done < "$lista"
rm -f "$lista"

echo "Backup gerado: $(du -sh "$DEST/banco" | cut -f1) de banco, $n foto(s)."
