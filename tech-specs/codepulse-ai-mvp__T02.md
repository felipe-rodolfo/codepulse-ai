# Tech Spec: T02 — Detector de URLs de MR no Slack

**Referência:** [`plans/codepulse-ai-mvp.md#T02`](../plans/codepulse-ai-mvp.md#T02)  
**Task:** T02  
**Escopo:** Implementar listener de eventos Slack que detecta URLs de Merge Requests em canais específicos e enfileira análise.

---

## 🎯 Escopo

### Histórias/Comportamentos cobertos
- Monitoramento Slack: detectar URLs de MR em tempo real
- Detecção de MR: extrair URL e enfileirar para análise
- Tolerância a falhas: retry automático via BullMQ (já configurado em T01)

### Critérios de Aceite (da SPEC)
```gherkin
Dado que um dev publica uma mensagem com URL: https://gitlab.../merge_requests/123
Quando a mensagem chega ao canal
Então CodePulse detecta em < 5 segundos

Dado que a mensagem contém "WIP" ou "draft"
Quando CodePulse detecta
Então processa mesmo assim (não filtra por status)

Dado que a URL não é válida ou o projeto não existe
Quando CodePulse tenta buscar
Então registra o erro
E coloca na fila pra retry automático
```

---

## 🏗️ Arquitetura

### Contexto de T01 (já implementado)

T02 herda de T01:
- **Fastify server** rodando em `src/main.ts`
- **BullMQ configurado** com filas `pr-analysis` e `slack-notify`
- **PostgreSQL** com tabelas de users, oauth_tokens, pr_cache
- **Pino logger** com mascaramento de tokens
- **Error classes** customizadas (AppError, etc.)

### Componentes de T02

```
src/
├── services/
│   └── SlackEventListener.ts    # listener de eventos via Socket Mode
├── handlers/
│   └── slackEventHandler.ts     # processa eventos de message
├── lib/
│   └── urlParser.ts             # extrai project + mr_id da URL
├── config/
│   └── slack-channels.ts        # loader de configuração de canais
└── middleware/
    └── slack-verification.ts    # valida assinatura de eventos Slack

tests/
├── unit/
│   ├── urlParser.test.ts
│   └── slack-verification.test.ts
└── integration/
    └── slack-event-listener.test.ts
```

### Decisões de Design

**Fonte: decisões nesta sessão + Tech Spec T01**

1. **Slack Connection: Socket Mode** (recomendado sem acesso admin)
   - Alternativa descartada: Webhooks públicos (requer URL pública e reinicialização em cada mudança de IP)
   - Socket Mode: persistent WebSocket, melhor para development e private deployments
   - Uso de `@slack/bolt` (framework oficial)

2. **Configuração de Canais: Banco de Dados**
   - Tabela: `monitored_channels` (workspace_id, channel_id, user_id para notificações)
   - Editável via API (não prevista nesta task, mas estrutura pronta)
   - Carregado em cache na inicialização (reload a cada 5min ou via evento)

3. **Deduplicação: Por Dia**
   - Query: verificar se `mr_url` já foi processado hoje (by date cutoff)
   - Lógica: se já existe em `pr_cache` com `processed_at` >= hoje 00:00, ignora
   - Benefício: permite reposting amanhã, evita ruído

4. **Validação de URL: Mínima**
   - Regex: confirmar padrão `https://gitlab.com/.../merge_requests/\d+`
   - Não valida acesso ou existência (delegado a T03)
   - Rápido: < 1ms, garante entrada no < 5s

5. **Fila Prioridade: Alta**
   - Job enfileirado com `priority: 1` (BullMQ: 1 = máxima)
   - Garante processamento rápido mesmo com outros jobs na fila

---

## 📋 Contratos

### Slack Events (incoming)

**Event Type: `message`**
```json
{
  "type": "event_callback",
  "event": {
    "type": "message",
    "channel": "C1234567890",
    "user": "U987654321",
    "text": "Check this MR: https://gitlab.com/myteam/myproject/-/merge_requests/42",
    "ts": "1234567890.123456"
  },
  "verification_token": "..."
}
```

### Job Enqueue (outgoing to BullMQ)

**Queue:** `pr-analysis`

**Payload:**
```typescript
interface PRAnalysisJob {
  mr_url: string;                  // "https://gitlab.com/..."
  slack_event_ts: string;          // "1234567890.123456" (para feedback)
  slack_channel_id: string;        // "C1234567890"
  slack_user_id: string;           // "U987654321" (autor do MR no Slack)
  notified_user_id: string;        // UUID da app (quem recebe DM)
  detected_at: ISO8601;            // timestamp de detecção
  retry_count?: number;            // gerenciado por BullMQ
}
```

**Exemplo:**
```json
{
  "mr_url": "https://gitlab.com/myteam/myproject/-/merge_requests/42",
  "slack_event_ts": "1234567890.123456",
  "slack_channel_id": "C1234567890",
  "slack_user_id": "U987654321",
  "notified_user_id": "550e8400-e29b-41d4-a716-446655440000",
  "detected_at": "2026-07-15T18:30:45.123Z"
}
```

### Error Responses (interno, via logger + DLQ)

**Rate Limit (429):**
```
Logger warning: "Slack rate limited, retry in 60s"
→ BullMQ retry automático
```

**Invalid Event:**
```
Logger error: "Invalid Slack event signature"
→ Evento descartado, não enfileirado
```

**URL Parse Error:**
```
Logger debug: "Could not parse GitLab URL from message"
→ Evento ignorado silenciosamente (esperado, mensagens genéricas)
```

---

## 🗄️ Modelo de Dados

### PostgreSQL Schema (adição a T01)

```sql
-- monitored_channels table
CREATE TABLE monitored_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slack_workspace_id VARCHAR(20) NOT NULL,
  slack_channel_id VARCHAR(20) NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(slack_workspace_id, slack_channel_id, user_id)
);

-- índices
CREATE INDEX idx_monitored_channels_workspace ON monitored_channels(slack_workspace_id);
CREATE INDEX idx_monitored_channels_enabled ON monitored_channels(enabled) WHERE enabled = TRUE;
```

### In-Memory Config Cache

```typescript
// src/config/slack-channels.ts
interface MonitoredChannel {
  workspace_id: string;
  channel_id: string;
  user_id: string;  // UUID da app user
}

// Carregado no startup
const MONITORED_CHANNELS: MonitoredChannel[] = [];

async function loadMonitoredChannels(): Promise<void> {
  const channels = await db.query(
    'SELECT slack_workspace_id, slack_channel_id, user_id FROM monitored_channels WHERE enabled = TRUE'
  );
  MONITORED_CHANNELS.splice(0, Infinity, ...channels);
}

// Reload a cada 5 minutos ou via webhook (não implementado em T02)
setInterval(loadMonitoredChannels, 5 * 60 * 1000);
```

### Deduplication Check Query

```sql
-- Verificar se MR já foi processado hoje
SELECT COUNT(*) > 0 as already_processed
FROM pr_cache
WHERE user_id = $1
  AND mr_url = $2
  AND DATE(processed_at) = CURRENT_DATE;
```

---

## 🧪 Plano de Testes

### Unit Tests

**1. URL Parser** (`tests/unit/urlParser.test.ts`)
- ✅ Parse URL válida: `https://gitlab.com/team/project/-/merge_requests/123`
  → extrai `{ project_path: 'team/project', mr_id: 123 }`
- ✅ Parse URL com sub-grupos: `https://gitlab.com/group/subgroup/project/-/merge_requests/456`
- ✅ Rejeita URL inválida: `https://github.com/owner/repo/pull/123`
- ✅ Rejeita URL malformada: `https://gitlab.com/merge_requests/abc`
- ✅ Suporta GitLab self-hosted: `https://gitlab.mycompany.com/...`

**2. Slack Verification** (`tests/unit/slack-verification.test.ts`)
- ✅ Valida assinatura correta
- ✅ Rejeita assinatura inválida (tampering)
- ✅ Rejeita nonce repetido (replay attack)

**3. Deduplication Logic** (`tests/unit/deduplication.test.ts`)
- ✅ Permite MR novo (não existe em cache)
- ✅ Bloqueia MR postado hoje
- ✅ Permite MR postado ontem (mesmo dia cutoff passou)
- ✅ Permite MR diferente do mesmo projeto

### Integration Tests

**1. Slack Event Listener** (`tests/integration/slack-event-listener.test.ts`)
- Setup: mock Slack Events API com nock, PostgreSQL testdb
- ✅ Evento de message válida → job enfileirado em BullMQ
- ✅ Job contém todos os campos obrigatórios
- ✅ Evento de message sem URL → ignorado
- ✅ Evento de channel não monitorado → ignorado
- ✅ Evento duplicado no mesmo dia → ignorado
- ✅ Evento de message `WIP` ou `draft` → processado normalmente
- ✅ Rate limit Slack (429) → retry automático via BullMQ
- ✅ Assinatura inválida → evento rejeitado (log error)

**2. Config Loader** (`tests/integration/monitored-channels.test.ts`)
- ✅ Carrega canais do banco no startup
- ✅ Reload automático a cada 5min
- ✅ Respeita flag `enabled` (filtra disabled)

**3. E2E Smoke Test** (`tests/integration/e2e-slack-to-queue.test.ts`)
- Setup: Slack mock + PostgreSQL + Redis (BullMQ)
- ✅ Dev publica MR → listener detecta → job enfileirado → T03 aguarda processar
- ✅ Deduplica corretamente
- ✅ Feedback visual: nenhuma reação no Slack ainda (responsabilidade de T06)

---

## ⚠️ Riscos e Mitigação

| Risco | Severity | Mitigação |
|-------|----------|-----------|
| **Mensagens grandes (> 4KB)** | Baixo | Slack limita a 4KB; BullMQ queue suporta até 100MB |
| **Rate limit Slack** | Médio | BullMQ retry automático; log monitora frequência |
| **Socket Mode desconecta** | Médio | Reconexão automática via `@slack/bolt`; health check monitora |
| **Deduplicação falha (race condition)** | Médio | Query com LOCK ou UNIQUE constraint em pr_cache (usar transação) |
| **Canais config obsoleta** | Baixo | Reload a cada 5min; eventual consistency aceitável |
| **URL válida mas projeto não existe** | Baixo | T03 valida; erro logged, retry em T03 (não bloqueia aqui) |

---

## 🔄 Sequência de Implementação

### Fase 1: Setup Slack
1. **Instalar dependências**
   - `npm install @slack/bolt`
   - Verificar versão com T01 (node_modules)

2. **Configurar Socket Mode**
   - Env var: `SLACK_BOT_TOKEN` (xoxb-...)
   - Env var: `SLACK_APP_TOKEN` (xapp-...)
   - Inicializar `@slack/bolt` App em `src/main.ts`

3. **Listeners básicos**
   - `app.message()` → handler que recebe eventos
   - Log cada evento recebido (debug level)

### Fase 2: Parser e Validação
4. **URL Parser** (`src/lib/urlParser.ts`)
   - Regex para detectar GitLab URLs
   - Extrair project + mr_id
   - Unit tests

5. **Slack Verification** (`src/middleware/slack-verification.ts`)
   - Validar assinatura de eventos
   - Proteger contra replay attacks (nonce check)

### Fase 3: Deduplication
6. **Config Loader** (`src/config/slack-channels.ts`)
   - Query monitored_channels
   - Cache em memória
   - Reload task a cada 5min

7. **Deduplication Check**
   - Query `pr_cache` por MR+hoje
   - Skip se já processado

### Fase 4: Enqueue to BullMQ
8. **Job Enqueuer** (`src/handlers/slackEventHandler.ts`)
   - Criar payload correto
   - Enfileirar em fila `pr-analysis` com priority=1
   - Log sucesso + timestamp

### Fase 5: Testes
9. **Unit tests** (urlParser, verification, dedup logic)
10. **Integration tests** (Slack event flow, config loader)
11. **E2E test** (message → job na fila)

### Fase 6: Integração com T01
12. **Inicializar Slack listener ao startup**
    - Chamar `loadMonitoredChannels()` no `main.ts`
    - Iniciar Socket Mode connection
    - Health check: incluir status Slack

---

## 🔗 Dependências

### Dependências de T01 (já existem)
- ✅ Fastify
- ✅ BullMQ + Redis
- ✅ PostgreSQL client
- ✅ Pino logger

### Dependências Novas
- **@slack/bolt** — framework oficial Slack (versão latest)
- **@slack/web-api** — incluído em @slack/bolt

### Env Vars Necessários
```bash
SLACK_BOT_TOKEN=xoxb-...
SLACK_APP_TOKEN=xapp-...
SLACK_SIGNING_SECRET=...      # para verificação de assinatura
```

---

## ✅ Pronto para codar?

- [x] Toda decisão técnica cita fonte (Tech Spec T01, decisões nesta sessão)
- [x] Contratos (Slack event, BullMQ job) estão definidos
- [x] Modelo de dados (monitored_channels) está pronto
- [x] Plano de testes cobre unit + integration + E2E smoke
- [x] Cobertura cruzada: cada critério de aceite tem >= 1 teste
- [x] Trade-offs explícitos (Socket Mode vs Webhooks)
- [x] Riscos listados com mitigação
- [x] Sequência executável (dev consegue seguir)
- [x] Nenhuma lib nova sem justificativa (@ slack/bolt é essencial)
- [x] Arquivo está em `tech-specs/codepulse-ai-mvp__T02.md`

---

**Resumo:**
- **Arquitetura:** Slack Socket Mode via @slack/bolt + BullMQ job enqueue
- **Libs novas:** @slack/bolt (essencial para Slack integration)
- **Testes:** 3 unit + 3 integration + 1 E2E smoke
- **Riscos:** 6 sinalizados, todos com mitigação
- **Herança de T01:** Fastify, BullMQ, PostgreSQL, Pino, error handling

---

**Próximo passo sugerido:** Tech Spec de T03 (GitLab API Client) — pode rodar em paralelo com T02.
