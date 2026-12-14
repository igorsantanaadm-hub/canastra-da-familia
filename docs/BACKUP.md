# Backup automático (completo)

Todo domingo o workflow [`backup.yml`](../.github/workflows/backup.yml) copia **tudo** do
Supabase para o repositório **privado** `canastra-backup`:

| Pasta | Conteúdo |
|---|---|
| `banco/papeis.sql` | papéis (roles) do banco |
| `banco/estrutura.sql` | tabelas, funções, regras de segurança |
| `banco/dados.sql` | todos os dados: participantes, partidas, contas (login), código da família, auditoria |
| `fotos/` | fotos de perfil |

O workflow roda no repositório público (minutos do Actions gratuitos), mas o conteúdo vai
direto para o privado: **nunca** é salvo no público nem aparece nos logs. Cada backup é um
commit; o histórico do repositório privado guarda todas as versões anteriores.

> Este arquivo também é copiado para o repositório de backup como `LEIAME.md`.

## Configuração (uma vez)

1. **Repositório privado:** no GitHub, *New repository* → nome `canastra-backup`,
   marque **Private**, não adicione README. Crie.
2. **Chave de implantação** (permite ao workflow escrever *somente* nesse repositório):
   em `canastra-backup` → *Settings* → *Deploy keys* → *Add deploy key*.
   Título `backup`, cole a chave **pública** (`ssh-ed25519 …`) e marque
   **Allow write access**.
3. **Conexão do banco:** no Supabase, botão **Connect** → *Connection string* → **Session pooler**
   (não use "Direct connection": não funciona na rede do GitHub). Copie a URI e troque
   `[YOUR-PASSWORD]` pela senha do banco. Se a senha tiver símbolos como `@ : / ? #`,
   é mais simples redefini-la só com letras e números em *Project Settings* → *Database*
   (o app não usa essa senha).
4. **Secrets** no repositório **público** `canastra-da-familia` → *Settings* →
   *Secrets and variables* → *Actions* → *New repository secret*:
   - `SUPABASE_DB_URL`: a URI do passo 3;
   - `BACKUP_DEPLOY_KEY`: a chave **privada** inteira (de `-----BEGIN` até `END…-----`).
5. Em *Actions* → **Backup do banco** → *Run workflow* para testar. Deve ficar verde e
   aparecer um commit em `canastra-backup`.

Nunca coloque a URI do banco ou a chave privada em arquivos do repositório público.

## Restaurar

Precisa do `psql` (vem com o PostgreSQL) e da URI do projeto de destino (passo 3).

**Em um projeto novo** (o antigo foi perdido):

1. Crie o projeto no Supabase e pegue a URI do *Session pooler*.
2. Baixe o repositório de backup (ou a versão desejada do histórico) e, na pasta dele:

   ```bash
   psql --single-transaction --variable ON_ERROR_STOP=1 \
     --file banco/papeis.sql --file banco/estrutura.sql \
     --command 'SET session_replication_role = replica' \
     --file banco/dados.sql \
     --dbname "URI_DO_PROJETO_NOVO"
   ```

   (`session_replication_role = replica` evita que gatilhos alterem os dados durante a carga.)
3. Fotos: crie o bucket executando [`supabase/fotos.sql`](../supabase/fotos.sql) e envie a
   pasta `fotos/` para o bucket `fotos` mantendo as subpastas. Como o endereço do projeto
   muda, as fotos aparecem depois que cada uma for reenviada pelo app, ou após trocar o
   endereço antigo pelo novo na coluna `photo_url` de `participants`.
4. Atualize `app/js/config.js` (e `keepalive.yml`/`backup.yml`) com a URL e a chave
   pública do projeto novo e publique (veja [PUBLICACAO.md](PUBLICACAO.md)).

**No mesmo projeto** (dados apagados por engano): prefira restaurar só o necessário
(por exemplo, as linhas de `matches` de `dados.sql`). Carregar `dados.sql` inteiro por cima
de dados existentes dá erro de duplicidade.
