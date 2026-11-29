# Canastra da Família ♠

Aplicativo web instalável (PWA) para registrar as partidas de canastra da família:
placar, histórico, rankings, estatísticas e confrontos — funcionando **mesmo sem internet**.

*Desenvolvido por Igor Santana.*

## O que o app faz

- **Partidas de duplas (2×2) ou trios (3×3)**, com participantes escolhidos livremente.
- **Placar** com campos grandes, botão "somar pontos" e salvamento automático.
- **Encerramentos**: vitória normal (meta padrão de 3.000 pontos), encerramento extraordinário
  (vencedor pelo placar ou empate), desistência (a outra equipe vence; placar preservado) e empate.
- **Ranking individual** (vitórias, derrotas, empates, vitórias normais e por desistência,
  encerramentos extraordinários, % de vitórias, aproveitamento, pontos, média, maior pontuação, sequências).
- **Ranking de duplas e trios** (a ordem dos nomes não importa) e **confrontos diretos**.
- **Histórico** com filtros (período, participante, dupla/trio, vencedor, situação) e detalhes.
- **Administração**: participantes, contas, correção/exclusão de partidas com **auditoria**.
- **Offline**: o app abre sem internet, as partidas ficam no aparelho e são enviadas
  automaticamente quando a conexão volta — sem duplicar e sem sobrescrever alterações de outras pessoas.
- **Exportação** em CSV, relatórios para PDF, backup e restauração (admin).
- Tema claro/escuro, avatares com iniciais (fotos opcionais), português do Brasil, fuso de São Paulo.

## Tecnologias (todas gratuitas)

| Parte | Tecnologia |
|---|---|
| Interface | HTML5, CSS3 e JavaScript puro (módulos ES), sem etapa de build |
| Backend / banco | Supabase (PostgreSQL + Auth + RLS), plano gratuito |
| Offline | Service Worker + IndexedDB + fila de sincronização |
| Hospedagem | GitHub Pages |

## Estrutura

```
.
├── app/                      ← site publicado (raiz do GitHub Pages)
│   ├── index.html
│   ├── manifest.webmanifest  ← instalação (PWA)
│   ├── sw.js                 ← Service Worker (cache offline)
│   ├── css/app.css           ← identidade visual (verde-mesa, preto, dourado)
│   ├── icons/                ← ícones do app (SVG + PNG + maskable + Apple)
│   ├── vendor/supabase.js    ← biblioteca oficial do Supabase (cópia local p/ offline)
│   └── js/
│       ├── config.js         ← URL e chave pública do Supabase  ← EDITAR
│       ├── app.js            ← inicialização, rotas e estrutura
│       ├── auth.js           ← login, sessão offline, recuperação de senha
│       ├── store.js          ← estado do app e orquestração da sincronização
│       ├── sync.js           ← fila offline (envio idempotente + conflitos)
│       ├── db.js             ← IndexedDB
│       ├── remote.js         ← acesso ao Supabase
│       ├── rules.js          ← regras de negócio das partidas
│       ├── stats.js          ← rankings e estatísticas
│       ├── export.js         ← CSV, PDF, backup e restauração
│       ├── format.js, ui.js, components.js, theme.js
│       └── views/            ← telas (início, nova partida, placar, partidas, ranking...)
├── supabase/
│   ├── schema.sql            ← tabelas, gatilhos, auditoria e políticas RLS
│   └── functions/admin-users ← Edge Function opcional para criar contas pelo app
├── docs/                     ← guias (arquitetura, configuração, publicação, celulares)
└── tests/                    ← testes automáticos (unidade, navegador e SQL/RLS)
```

## Começando

1. **Configurar o Supabase** → [`docs/CONFIGURACAO.md`](docs/CONFIGURACAO.md)
2. **Publicar no GitHub Pages** → [`docs/PUBLICACAO.md`](docs/PUBLICACAO.md)
3. **Instalar nos celulares** → [`docs/MANUAL-CELULAR.md`](docs/MANUAL-CELULAR.md)
4. Detalhes técnicos e regras → [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md)

Para testar no computador (na raiz do repositório): `npm run serve` e abra `http://localhost:8080`.

## Testes

```bash
npm install          # apenas para os testes (o app em si não tem dependências)
npm test             # regras, estatísticas, fila offline, lista de cache e chaves
npm run test:e2e     # navegador real com Supabase simulado, inclusive offline (requer Playwright instalado)
npm run test:sql     # schema + RLS num PostgreSQL local (veja tests/sql/run.sh)
```
