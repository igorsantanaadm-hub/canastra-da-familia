# Publicação no GitHub Pages (gratuito)

O site publicado é somente a pasta `app/`. Ele não tem etapa de build: basta servir os arquivos.

> O GitHub Pages gratuito exige repositório **público**. O código do app pode ser público sem
> problema (a chave do Supabase em `config.js` é a pública; os dados são protegidos pelo RLS).

## Opção recomendada: repositório próprio do app

1. No GitHub, crie um repositório **público** chamado `canastra-da-familia` (vazio).
2. Copie para a **raiz** dele o conteúdo da pasta `canastra/` deste repositório
   (`app/`, `docs/`, `supabase/`, `tests/`, `.github/`, `package.json`, `package-lock.json`,
   `README.md`, `.gitignore`).
   O arquivo `.github/workflows/pages.yml` já está pronto para essa estrutura.
3. Edite `app/js/config.js` com a URL e a chave pública do Supabase ([CONFIGURACAO.md](CONFIGURACAO.md), passo 4) e faça *commit*.
4. No repositório: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. Faça um *push* na branch `main` (ou rode o workflow manualmente em **Actions**).
   O workflow roda os testes e publica a pasta `app/`.
6. O endereço aparece em **Settings → Pages**, por exemplo:
   `https://SEU-USUARIO.github.io/canastra-da-familia/`
7. Volte ao Supabase (*Authentication → URL Configuration*) e cadastre esse endereço como
   **Site URL** e em **Redirect URLs**.

## Opção alternativa: neste mesmo repositório (`tradingbot`)

O workflow `.github/workflows/canastra-pages.yml` publica `canastra/app` quando houver *push*
na `main` com alterações em `canastra/`. Requer o repositório público e
*Settings → Pages → Source: GitHub Actions*. O endereço será
`https://SEU-USUARIO.github.io/tradingbot/`. Antes de tornar o repositório público, confira se
nenhum arquivo dele contém segredos (os tokens do bot já ficam em *GitHub Secrets*).

## Publicar uma nova versão

1. Altere os arquivos em `app/`.
2. Em `app/sw.js`, aumente `VERSION` (ex.: `v1.0.1`). Isso faz os aparelhos baixarem a
   nova versão; o app mostra **"Nova versão disponível — Atualizar"**.
3. Se criou um arquivo novo em `app/`, inclua-o na lista `ASSETS` do `sw.js`
   (o teste `npm test` acusa se esquecer).
4. *Commit* e *push* na `main`.

## Testar localmente

```bash
cd canastra
npm run serve          # http://localhost:8080
```

(Para login local, inclua `http://localhost:8080/` nas Redirect URLs do Supabase.)

## Outras hospedagens gratuitas compatíveis

Netlify, Cloudflare Pages ou Vercel também servem: publique a pasta `app/` como site estático
(sem comando de build). HTTPS é obrigatório para o Service Worker — todas oferecem.
