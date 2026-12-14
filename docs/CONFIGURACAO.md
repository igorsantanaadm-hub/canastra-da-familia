# Configuração do Supabase (passo a passo)

> Nada disto foi configurado automaticamente: os passos abaixo precisam ser feitos por você,
> com a sua conta. Tudo cabe no **plano gratuito** do Supabase.
> Os nomes dos menus podem mudar um pouco com o tempo; procure pelo item equivalente.

## 1. Criar o projeto

1. Acesse <https://supabase.com> e entre (pode usar a conta do GitHub).
2. **New project** → nome `canastra-da-familia`, crie uma senha forte para o banco
   (guarde-a; o app não usa) e escolha a região **South America (São Paulo)**.
3. Aguarde o projeto ficar pronto.

> No plano gratuito, projetos sem uso por cerca de uma semana são **pausados**. O workflow
> `.github/workflows/keepalive.yml` evita isso consultando o banco 2× por semana (função
> `public.ping`, criada pelo `schema.sql`). Se mesmo assim pausar, entre no painel e clique em
> *Restore*: os dados não se perdem, e as partidas registradas no aparelho continuam na fila.

## 2. Criar as tabelas e as regras de segurança

1. Menu **SQL Editor** → **New query**.
2. Copie **todo** o conteúdo de [`supabase/schema.sql`](../supabase/schema.sql), cole e clique **Run**.
3. Deve aparecer *Success*. Confira em **Table Editor**: `participants` (com os 8 familiares),
   `profiles`, `matches`, `audit_log`, `sync_conflicts`.

O script pode ser executado de novo sem apagar dados (ex.: após uma atualização do app).

## 2b. Ativar as fotos de perfil

No **SQL Editor**, em uma nova consulta, cole e execute o conteúdo de
[`supabase/fotos.sql`](../supabase/fotos.sql). Isso cria o armazenamento público `fotos`
e as regras: o admin envia a foto de qualquer participante; cada familiar, só a própria
(no app: **Família → Conta → Sua foto**).

## 3. Configurar a autenticação

Em **Authentication**:

1. **Desativar cadastro público** — em *Sign In / Providers* (ou *Settings*), desligue
   **"Allow new users to sign up"**. Assim só o administrador cria contas.
   Mantenha o provedor **Email** ativo.
2. **URL do site** — em *URL Configuration*:
   * **Site URL**: o endereço do app publicado, ex. `https://SEU-USUARIO.github.io/canastra-da-familia/`
   * **Redirect URLs**: adicione o mesmo endereço (e `http://localhost:8080/` se for testar no computador).
   Isso faz os links de convite e de recuperação de senha abrirem o app.
3. **E-mails (importante)** — o serviço de e-mail embutido do Supabase é só para testes:
   envia pouquíssimas mensagens por hora e, nos projetos novos, **apenas para endereços da
   equipe do projeto**. Para que os familiares recebam convite e recuperação de senha,
   configure um SMTP gratuito em *Authentication → Emails → SMTP Settings*, por exemplo:
   * **Brevo** (300 e-mails/dia grátis) ou **Resend** (3.000/mês grátis), ou
   * Gmail com "senha de app".
   Sem SMTP o app funciona normalmente; só a recuperação de senha por e-mail fica limitada
   (o administrador pode redefinir a senha pelo painel — veja a seção 7).
4. (Opcional) Em *Emails → Templates*, traduza os textos de **Invite user** e **Reset password**.

## 4. Ligar o app ao projeto

1. Em **Project Settings → API Keys** (ou *Data API*) copie:
   * **Project URL** — algo como `https://abcdefghijkl.supabase.co`
   * a chave **pública**: `anon` *public* (formato `eyJ...`) ou **Publishable key** (`sb_publishable_...`).
2. Edite [`app/js/config.js`](../app/js/config.js):

```js
export const CONFIG = {
  SUPABASE_URL: 'https://abcdefghijkl.supabase.co',
  SUPABASE_ANON_KEY: 'cole-aqui-a-chave-publica',
};
```

> ⚠️ **Nunca** use a chave `service_role` / `secret` (`sb_secret_...`). Ela dá acesso total
> ao banco e o site é público. Se isso acontecer por engano, o app se recusa a abrir e avisa;
> gere uma nova chave no Supabase imediatamente.

A chave pública pode ficar no código: sem login válido ela não lê nada (RLS).

## 5. Criar o administrador (Igor)

1. **Authentication → Users → Add user → Create new user**
   * e-mail do Igor, uma senha (mínimo 8 caracteres) e marque **Auto Confirm User**.
2. **SQL Editor** → execute (troque o e-mail):

```sql
update public.profiles
   set role = 'admin',
       active = true,
       participant_id = (select id from public.participants where name = 'Igor')
 where email = 'email-do-igor@exemplo.com';
```

3. Abra o app e entre com esse e-mail e senha.

## 6. Cadastro próprio dos familiares (código da família)

1. **SQL Editor** → execute o conteúdo de [`supabase/cadastro.sql`](../supabase/cadastro.sql).
2. **Authentication → Sign In / Providers**:
   * **ligue** "Allow new users to sign up";
   * em **Email**, desligue **"Confirm email"** (o e-mail embutido do Supabase não entrega
     para familiares sem SMTP próprio; o código da família já protege o acesso).
3. No app, como admin: **Família → Contas → Código da família** → defina um código
   (mín. 6 caracteres) e envie só no grupo da família.
4. Cada familiar: abre o app → **Criar minha conta** → e-mail e senha → digita o código →
   toca no próprio nome (ou "Não estou na lista") → pronto.

Sem o código, a conta criada não acessa nada. Após 5 códigos errados, a conta fica 1 hora
bloqueada para novas tentativas. Para desativar alguém: **Família → Contas → ✏️ → Conta ativa**.

## 6b. Criar contas manualmente (alternativa)

Escolha **uma** das formas:

### Forma A — pelo painel do Supabase (não exige nada extra)

1. **Authentication → Users → Add user**:
   * *Create new user* (defina senha provisória e marque **Auto Confirm User**), **ou**
   * *Send invitation* (a pessoa recebe um e-mail e cria a própria senha — requer SMTP, seção 3).
2. No app, como admin: **Família → Contas**. A nova conta aparece como *Inativa* /
   *Sem participante vinculado*. Toque em ✏️, escolha o participante, permissão **Familiar**,
   marque **Conta ativa** e salve.

### Forma B — direto pelo app (Edge Function `admin-users`)

Publique a função uma única vez:

* **Pelo painel**: *Edge Functions → Deploy a new function → Via Editor*, nome
  **`admin-users`**, cole o conteúdo de
  [`supabase/functions/admin-users/index.ts`](../supabase/functions/admin-users/index.ts) e publique.
* **Ou pela linha de comando**: instale a Supabase CLI e, na raiz do repositório:
  `supabase login`, `supabase link --project-ref SEU_REF`, `supabase functions deploy admin-users`.

Depois, no app: **Família → Contas → Criar conta para familiar** (e-mail, participante,
permissão e convite por e-mail ou senha provisória).

A função usa a chave `service_role` **dentro do Supabase** (variável automática
`SUPABASE_SERVICE_ROLE_KEY`) e só atende administradores ativos.
Se ao usar aparecer erro 401 "Invalid JWT", abra as configurações da função e desligue
**Verify JWT** — a própria função confere o login e o papel de admin.

## 7. Operações do dia a dia (admin)

| Tarefa | Onde |
|---|---|
| Novo participante / editar / desativar / foto | App → Família → Pessoas |
| Ativar, desativar ou vincular conta | App → Família → Contas |
| Redefinir senha de alguém | Painel Supabase → Authentication → Users → ⋯ → *Send password recovery* (requer SMTP) ou exclua e recrie a conta |
| Corrigir / excluir partida | App → Partidas → abrir partida → Corrigir / Excluir |
| Conflitos de sincronização | App → Família → Contas (topo da tela) |
| Backup / restauração | App → Família → Dados |
| Backup automático semanal (completo) | [BACKUP.md](BACKUP.md) |

## 8. Conferir a segurança

* *Authentication*: cadastro público **desligado**.
* *Table Editor*: todas as tabelas com o selo **RLS enabled**.
* `app/js/config.js` contém apenas a URL e a chave **pública**.
