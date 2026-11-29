# Arquitetura e regras de negócio

## Visão geral

```
 Celular / computador (PWA)                              Supabase (gratuito)
┌──────────────────────────────────────┐        ┌───────────────────────────────┐
│ Telas (js/views)                     │        │ Auth (e-mail + senha)         │
│   │                                  │        │                               │
│ store.js ── estado em memória        │ HTTPS  │ PostgreSQL                    │
│   │   ├─ db.js → IndexedDB ◄─────────┼────────┤  participants, profiles,      │
│   │   │   (espelho + fila)           │  RLS   │  matches, audit_log,          │
│   │   └─ sync.js → remote.js ────────┼───────►│  sync_conflicts               │
│ sw.js → Cache Storage (arquivos)     │        │ Edge Function admin-users     │
└──────────────────────────────────────┘        └───────────────────────────────┘
```

* **Sempre local primeiro**: toda partida é gravada no IndexedDB do aparelho e depois enviada.
  Funciona igual online e offline.
* O Supabase só é acessado com a **chave pública (anon)**; quem decide o que cada pessoa pode
  ler/alterar são as **políticas RLS** do banco. A chave `service_role` só existe dentro da
  Edge Function (servidor do Supabase), nunca no site.

## Banco de dados

| Tabela | Conteúdo | Relacionamentos |
|---|---|---|
| `participants` | jogadores (nome, foto opcional, ativo) | — |
| `profiles` | uma linha por conta do Auth: papel (`admin`/`familiar`), ativo, participante vinculado | `id` → `auth.users`, `participant_id` → `participants` (1:1) |
| `matches` | partidas: modalidade, `team_a`/`team_b` (listas de ids), pontos, meta, situação, resultado, motivo, datas, quem registrou/alterou, `version` | ids das equipes → `participants` (validado por gatilho) |
| `audit_log` | toda inclusão/alteração em partidas, participantes e perfis (antes/depois, quem, quando) | — |
| `sync_conflicts` | conflitos de edição detectados pelos aparelhos, para o admin | `match_id` → partida |

Pontos-chave:

* `matches.id` é um **UUID gerado no aparelho**. Reenviar a mesma partida nunca cria outra.
* `matches.version` aumenta a cada alteração (gatilho). Atualizações enviam a versão em que
  se basearam; se o servidor tiver outra versão, nada é sobrescrito (**conflito**).
* Exclusão é **lógica** (`deleted = true` + motivo): nada some do banco e tudo fica auditado.
  Não existe permissão de `DELETE` físico.
* `created_by`, `created_by_name`, `updated_by`, `updated_by_name`, `updated_at` e `version`
  são preenchidos pelo servidor (o aparelho não consegue falsificar).
* Uma restrição `CHECK` garante a coerência do resultado (a mesma regra existe em `js/rules.js`).

## Regras das partidas

| Situação | Quando | Vencedor | Conta como |
|---|---|---|---|
| **Vitória normal** | alguma equipe atingiu a meta (padrão 3.000) e o placar não está empatado | maior pontuação | vitória normal / derrota |
| **Encerramento extraordinário** | antes da meta, com confirmação e motivo opcional | maior pontuação | vitória / derrota (marcada como extraordinária) |
| **Empate** | pontuações iguais (encerramento extraordinário) | — | empate (nem vitória nem derrota) |
| **Desistência** | a qualquer momento; informa a equipe desistente e motivo | a outra equipe | vitória **por desistência** (separada das normais) |

* Duplas = 2 × 2, trios = 3 × 3; ninguém pode estar nas duas equipes; participantes
  desativados não aparecem em novas partidas, mas o histórico deles é preservado.
* O placar fica salvo durante a partida (situação "em andamento").
* Quem iniciou a partida pode atualizá-la e encerrá-la; depois de finalizada, só o admin corrige.

## Estatísticas (somente partidas finalizadas e não excluídas)

* **% de vitórias** = V ÷ (V + D + E) × 100
* **Aproveitamento** = (V + E × 0,5) ÷ partidas × 100
* **Pontuação acumulada / média / maior**: pontos da equipe do participante em cada partida.
* **Sequência de vitórias**: atual e máxima, em ordem cronológica (empate ou derrota zera).
* Vitórias por desistência e encerramentos extraordinários aparecem separados.
* Duplas/trios: a composição é identificada independentemente da ordem dos nomes.
* "Melhor dupla/trio" considera equipes com pelo menos 3 partidas.

## Permissões (RLS)

| Ação | Familiar | Admin | Conta inativa / sem login |
|---|---|---|---|
| Ver participantes, partidas, rankings | ✅ | ✅ | ❌ |
| Registrar partida | ✅ (como ele mesmo) | ✅ | ❌ |
| Alterar partida em andamento | só as que iniciou | ✅ | ❌ |
| Corrigir/excluir partida finalizada | ❌ | ✅ | ❌ |
| Gerenciar participantes e contas | ❌ | ✅ | ❌ |
| Ver auditoria e conflitos | ❌ | ✅ | ❌ |
| Restaurar backup | ❌ | ✅ | ❌ |

Proteções extras: não é possível remover o último administrador ativo; cadastros públicos
ficam desativados no Supabase; o app recusa iniciar se encontrar uma chave secreta em `config.js`.

## Funcionamento offline e sincronização

1. Na primeira visita online, o Service Worker guarda todos os arquivos do app e o IndexedDB
   recebe participantes e partidas.
2. Sem internet, o app abre normalmente usando a **sessão já estabelecida** (não é possível
   fazer um login novo nem recuperar senha offline).
3. Cada alteração vai para a **fila** (`queue`) no IndexedDB. O indicador mostra
   *Offline · N aguardando*.
4. Ao reconectar (evento `online`, ao voltar para o app e a cada 20 s), a fila é enviada:
   * partida nova → `INSERT`; se o servidor responder "já existe" (resposta anterior perdida),
     o app confere o conteúdo e segue sem duplicar;
   * alteração → `UPDATE ... WHERE version = <versão base>`.
5. O item só sai da fila **depois** que o servidor confirma.
6. Se outra pessoa alterou a mesma partida antes, o item vira **Conflito**: a versão local fica
   guardada, nada é sobrescrito, o conflito é registrado em `sync_conflicts` e aparece para o
   admin (Família → Contas) e na tela *Sincronização*, com as opções "Manter minha versão"
   (admin) ou "Descartar minha versão".
7. Em seguida o app baixa as partidas novas/alteradas por outros familiares.

Indicadores: **Sincronizado**, **Sincronizando…**, **Aguardando sincronização (N)**,
**Offline**, **Offline · N aguardando**, **Erro de sincronização**.
