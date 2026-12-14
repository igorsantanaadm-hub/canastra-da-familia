# Publicação no GitHub Pages (gratuito)

O site publicado é somente a pasta `app/`. Ele não tem etapa de build: basta servir os arquivos.

> O GitHub Pages gratuito exige repositório **público**. O código do app pode ser público sem
> problema (a chave do Supabase em `config.js` é a pública; os dados são protegidos pelo RLS).

## Passo a passo

1. **Renomeie o repositório** (recomendado): GitHub → *Settings → General → Repository name* →
   `canastra-da-familia` → *Rename*. O GitHub redireciona o nome antigo automaticamente.
2. Deixe o repositório **público**: *Settings → General → Danger Zone → Change visibility*.
3. Edite `app/js/config.js` com a URL e a chave pública do Supabase
   ([CONFIGURACAO.md](CONFIGURACAO.md), passo 4) e faça *commit* na `main`.
4. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. A cada *push* na `main` o workflow `.github/workflows/pages.yml` roda os testes e publica
   a pasta `app/` (também dá para rodar manualmente em **Actions**).
6. O endereço aparece em **Settings → Pages**, por exemplo:
   `https://SEU-USUARIO.github.io/canastra-da-familia/`
7. No Supabase (*Authentication → URL Configuration*), cadastre esse endereço como
   **Site URL** e em **Redirect URLs**.

## Publicar uma nova versão

1. Altere os arquivos em `app/`.
2. Não precisa mexer em `VERSION` no `app/sw.js`: a publicação troca automaticamente
   pelo código do commit. Isso faz os aparelhos baixarem a nova versão; o app mostra
   **"Nova versão disponível — Atualizar"**.
3. Se criou um arquivo novo em `app/`, inclua-o na lista `ASSETS` do `sw.js`
   (o teste `npm test` acusa se esquecer).
4. *Commit* e *push* na `main`.

## Testar localmente

```bash
npm run serve          # http://localhost:8080
```

(Para login local, inclua `http://localhost:8080/` nas Redirect URLs do Supabase.)

## Outras hospedagens gratuitas compatíveis

Netlify, Cloudflare Pages ou Vercel também servem: publique a pasta `app/` como site estático
(sem comando de build). HTTPS é obrigatório para o Service Worker — todas oferecem.
