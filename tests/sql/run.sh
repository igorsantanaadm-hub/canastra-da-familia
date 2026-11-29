#!/usr/bin/env bash
# Valida supabase/schema.sql e as políticas RLS num PostgreSQL local (16+).
# Uso: PGHOST=/var/tmp PGPORT=5499 PGUSER=postgres bash tests/sql/run.sh
set -euo pipefail
cd "$(dirname "$0")"
DB=canastra_rls_test
psql -q -c "drop database if exists $DB" -c "create database $DB"
psql -q -d $DB -c "do \$\$ begin create role anon nologin; exception when duplicate_object then null; end \$\$;" \
               -c "do \$\$ begin create role authenticated nologin; exception when duplicate_object then null; end \$\$;"
grep -v '^create role' supabase_stub.sql | psql -q -d $DB -v ON_ERROR_STOP=1
psql -q -d $DB -v ON_ERROR_STOP=1 -f ../../supabase/schema.sql 2>/dev/null
psql -q -d $DB -v ON_ERROR_STOP=1 -f ../../supabase/schema.sql 2>/dev/null   # idempotente
OUT=$(psql -q -d $DB -At -f rls_test.sql 2>&1) || { echo "$OUT"; echo "FALHOU"; exit 1; }
echo "$OUT" | grep "NOTICE:  OK"
OKS=$(echo "$OUT" | grep -c "NOTICE:  OK" || true)
if echo "$OUT" | grep -qE "FALHA|ERROR" || [ "$OKS" -lt 8 ]; then echo "$OUT"; echo "FALHOU"; exit 1; fi
echo "SQL/RLS: $OKS cenários de segurança OK"

# Fotos (Storage)
psql -q -d $DB -f storage_stub.sql >/dev/null
psql -q -d $DB -v ON_ERROR_STOP=1 -f ../../supabase/fotos.sql 2>/dev/null
psql -q -d $DB -c "truncate auth.users cascade" >/dev/null 2>&1 || true
FOUT=$(psql -q -d $DB -At -f fotos_test.sql 2>&1) || { echo "$FOUT"; echo "FALHOU (fotos)"; exit 1; }
if echo "$FOUT" | grep -qE "FALHA|ERROR"; then echo "$FOUT"; echo "FALHOU (fotos)"; exit 1; fi
echo "Fotos: $(echo "$FOUT" | grep -c 'OK') cenários OK"

# Cadastro próprio com código da família
psql -q -d $DB -v ON_ERROR_STOP=1 -f ../../supabase/cadastro.sql >/dev/null 2>&1
psql -q -d $DB -c "truncate auth.users cascade" >/dev/null 2>&1 || true
COUT=$(psql -q -d $DB -At -f cadastro_test.sql 2>&1) || { echo "$COUT"; echo "FALHOU (cadastro)"; exit 1; }
if echo "$COUT" | grep -qE "FALHA|ERROR"; then echo "$COUT"; echo "FALHOU (cadastro)"; exit 1; fi
echo "Cadastro: $(echo "$COUT" | grep -c 'NOTICE:  OK') cenários OK"
