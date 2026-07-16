# Tech Spec: T06 — Entrega via DM Slack

**Referência:** [`plans/codepulse-ai-mvp.md#T06`](../plans/codepulse-ai-mvp.md#T06)  
**Task:** T06  
**Escopo:** Formatar análise completa (T04 + T05) e entregá-la ao usuário via DM Slack com reação de confirmação.

---

## 🎯 Escopo

### Histórias/Comportamentos cobertos
- Entrega via DM: enviar análise formatada ao revisor
- Confirmação Visual: marcar reação ✅ no Slack (na mensagem original)
- Error Handling: retry + notificação em falha

### Critérios de Aceite (da SPEC)
```gherkin
Dado que análise está pronta (T04 + T05 concluíram)
Quando CodePulse envia DM
Então aparece:
  - Um thread organizado no Slack
  - Resumo no primeiro post
  - Alertas destacados (com emojis 🟢 🟡 🔴)
  - Sugestão de testes em seção
  - Link para dashboard (Fase 2)

Dado que autor publicou o PR
Quando resumo é enviado
Então uma reação ✅ confirma sucesso no Slack (na msg original)

Dado que falha na entrega (DM)
Quando tenta enviar
Então registra erro
E tenta novamente (retry automático)
E notifica o usuário apenas se falhar 2 vezes
```

---

## 🏗️ Arquitetura

### Contexto de T01-T05 (já implementados)

T06 herda de T01-T05:
- **Fastify server**, **BullMQ** com fila `pr-analysis`
- **PostgreSQL**, **Pino logger**, **error classes**
- **SlackService** (já existe de T02) para enviar DMs
- **Job context de T03** (MR data, Slack event info)
- **Analysis result de T04** (resumo, alertas)
- **Test suggestions de T05** (lista de testes)

### Componentes de T06

```
src/
├── services/
│   └── SlackMessageFormatter.ts    # formata análise em texto Slack
├── handlers/
│   └── prAnalysisWorker.ts         # continuation final após T04+T05
└── lib/
    └── message-templates/
        ├── analysis.template.ts    # template de mensagem
        └── error.template.ts       # template de erro

tests/
├── unit/
│   └── slack-message-formatter.test.ts
└── integration/
    └── delivery-worker.test.ts
```

### Decisões de Design

**Fonte: decisões nesta sessão + Tech Specs T01-T05**

1. **Estrutura: Única Mensagem DM** (não replies/thread)
   - Alternativa descartada: thread com múltiplas replies (mais modular, mas spam)
   - Uma mensagem colapsada em thread (mais limpo, melhor UX)
   - Benefício: tudo em um lugar, fácil copiar/compartilhar

2. **Mobile-Friendly: 80 Caracteres por Linha**
   - Padrão de legibilidade em mobile
   - Sem tabelas ASCII, sem Unicode pesado
   - Quebras de linha estratégicas
   - Listas com • e -

3. **Emojis de Risco: 🔴 🟡 🟢**
   - 🔴 Alto
   - 🟡 Médio
   - 🟢 Baixo
   - Combina cor + símbolo (acessível)

4. **Link para Dashboard: Sempre Incluir**
   - Mesmo na Fase 1 (MVP)
   - URL: `https://codepulse.app/dashboard?mr_url=...` (exemplo)
   - CTA: "Ver análise completa no dashboard"

5. **Falha: Notificar via DM**
   - Após 2 falhas, enviar DM de erro ao user
   - Mensagem: "Não consegui processar MR #123. Tente novamente mais tarde."
   - Operacional: issue pode ser rate limit, network, etc.

6. **Reação ✅: No Slack Original**
   - Adicionar reação ✅ na mensagem original (Slack listener)
   - Usa timestamp de T02
   - Confirma visualmente que análise foi feita

7. **Testes Vazios: Mensagem Explícita**
   - Se array vazio: "Sem testes sugeridos para este PR (mudanças muito simples)"
   - Educativo, não confunde user

---

## 📋 Contratos

### Slack API: Send DM

**Method:** `client.conversations.open` + `chat.postMessage`

**Request (open conversation):**
```typescript
const conv = await client.conversations.open({
  users: notified_user_id  // Slack user ID from T02
});
const channel_id = conv.channel.id;
```

**Request (send message):**
```typescript
const message = await client.chat.postMessage({
  channel: channel_id,
  text: formattedMessage,  // fallback text
  blocks: [
    // optional: rich formatting via Block Kit
  ]
});
```

**Response (200):**
```json
{
  "ok": true,
  "channel": "D12345678",
  "ts": "1234567890.123456",
  "message": { /* ... */ }
}
```

### Slack API: Add Reaction

**Request:**
```typescript
await client.reactions.add({
  channel: slack_channel_id,    // from T02
  timestamp: slack_event_ts,    // from T02
  name: 'white_check_mark'
});
```

**Response (200):**
```json
{
  "ok": true
}
```

### Message Format (Text-Only, Mobile-Friendly)

```
🔍 CodePulse PR Analysis

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 SUMMARY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Project: myteam/myproject
Author: @john.doe
MR: Add pagination to customer list

🎯 Objective
Add pagination using cursor-based approach with Redis
caching for improved performance.

🛠️ Technologies
• Laravel (backend)
• PostgreSQL (database)
• Redis (caching)

💡 Concepts
• Repository Pattern
• Pagination
• Cache Aside

📁 Main Files
• app/Http/Controllers/CustomerController.php
• app/Repositories/CustomerRepository.php
• app/Services/CacheService.php

📊 Impact Assessment
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Level: MEDIUM
Estimated Review Time: 15 minutes

⚠️ ALERTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

🔴 HIGH - Performance
N+1 query detected in pagination loop
File: app/Repositories/CustomerRepository.php:45
Fix: Use eager loading with ->with('addresses')

🟡 MEDIUM - Architecture
Method CustomerService::fetchPaginated is 150 lines
Consider breaking into smaller methods

🟢 LOW - API
Cache header not set on response
Minor optimization for browser caching

🧪 SUGGESTED TESTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Test pagination boundary: first page (offset=0)
• Test pagination boundary: last page (cursor at end)
• Test empty filter result (no matches)
• Test concurrent updates during pagination
• Test cache invalidation after insert

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📊 View full analysis: https://codepulse.app/dashboard?mr_url=...
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### Error Message (if delivery fails 2x)

```
❌ CodePulse - Analysis Failed

Sorry, I couldn't analyze MR #123:
Add pagination to customer list

Error: Failed to fetch repository after 2 retries.
This usually means:
• GitLab API is temporarily unavailable
• Your token needs re-authentication
• The project is private and access was revoked

Please try again in a few minutes, or manually check the
MR details in GitLab.

Need help? https://codepulse.app/help
```

---

## 🗄️ Modelo de Dados

### Message Formatter Input

```typescript
interface DLMessageInput {
  // From T02 (Slack event)
  slack_user_id: string;
  slack_channel_id: string;
  slack_event_ts: string;
  
  // From T03 (MR context)
  mr_url: string;
  mr_title: string;
  mr_author: string;
  mr_project: string;
  
  // From T04 (Analysis)
  summary: {
    objective: string;
    technologies: string[];
    concepts: string[];
    main_files: string[];
  };
  impact: {
    level: "low" | "medium" | "high";
    review_time_minutes: number;
  };
  alerts: Array<{
    type: string;
    level: "low" | "medium" | "high";
    file: string;
    line?: number;
    description: string;
    suggestion: string;
  }>;
  
  // From T05 (Test Suggestions)
  test_suggestions: Array<{
    test_case: string;
    priority: string;
    why_important: string;
  }>;
  
  // Dashboard link
  dashboard_url: string;  // constructed from mr_url
}
```

### Formatted Output

```typescript
interface FormattedMessage {
  text: string;           // plain text version (fallback)
  ts_original?: string;   // timestamp para react com ✅
  channel_id?: string;    // where to send DM
}
```

---

## 🧪 Plano de Testes

### Unit Tests

**1. Slack Message Formatter** (`tests/unit/slack-message-formatter.test.ts`)
- ✅ Format summary section (objetivo, tecnologias, conceitos)
- ✅ Format alerts com emojis corretos (🔴 🟡 🟢)
- ✅ Format test suggestions (list de 0-5 itens)
- ✅ Mobile-friendly: linhas < 80 caracteres
- ✅ Handle empty tests: incluir mensagem "Sem testes..."
- ✅ Handle missing optional fields (graceful)
- ✅ Escape special characters (evita Slack rendering issues)

**2. Dashboard URL Construction** (`tests/unit/dashboard-url.test.ts`)
- ✅ Construir URL com MR info
- ✅ Encode URL parameters corretamente
- ✅ Formato: `https://codepulse.app/dashboard?mr_url=...`

### Integration Tests

**1. Full Delivery Flow** (`tests/integration/delivery-worker.test.ts`)
- Setup: mock Slack API com nock, PostgreSQL
- ✅ Receber job com análise completa
- ✅ Formatar mensagem
- ✅ Enviar DM via Slack
- ✅ Adicionar reação ✅ no Slack
- ✅ Armazenar result em pr_cache
- ✅ Log success (tempo, tokens, custo)

**2. Error Handling + Retry** (`tests/integration/error-handling.test.ts`)
- ✅ DM falha 1ª vez (429) → retry
- ✅ DM falha 2ª vez → enviar error message
- ✅ Reação falha → log warn (não bloqueia entrega)
- ✅ Malformed analysis → fallback graceful

**3. Different Scenarios** (`tests/integration/scenarios.test.ts`)
- ✅ Low impact PR: "Review time: < 5 min"
- ✅ High impact PR: "Review time: 30 min"
- ✅ Sem alertas: section não aparece
- ✅ Sem testes: "Sem testes sugeridos para este PR"
- ✅ Muitos alertas (> 5): truncar + "...and X more"

**4. Slack API Edge Cases** (`tests/integration/slack-api.test.ts`)
- ✅ Conversation.open falha (user não existe)
- ✅ Chat.postMessage timeout
- ✅ Reactions.add falha (message deleted)

---

## ⚠️ Riscos e Mitigação

| Risco | Severity | Mitigação |
|-------|----------|-----------|
| **Slack DM falha (user não existe)** | Médio | conversations.open retorna erro; catch + log |
| **Message muito grande (> 4000 caracteres)** | Baixo | Truncar alerts se necessário, sempre manter resumo |
| **Slack rate limit** | Médio | BullMQ retry; backoff exponencial |
| **Reação ✅ falha (msg foi deletada)** | Baixo | Log warn; não bloqueia DM |
| **Rendering issues em mobile** | Baixo | Testar em mobile; evitar Unicode pesado |
| **Special characters quebram formatting** | Baixo | Escape corretamente antes de enviar |

---

## 🔄 Sequência de Implementação

### Fase 1: Setup
1. **SlackService Enhancement**
   - Reutilizar SlackService de T02
   - Adicionar métodos: openDM(), sendDM(), addReaction()
   - Error handling pra cada método

### Fase 2: Message Formatting
2. **Slack Message Formatter** (`src/services/SlackMessageFormatter.ts`)
   - Template base (header, sections, footer)
   - Format summary section
   - Format alerts com emojis
   - Format test suggestions
   - Handle empty fields

3. **Mobile-Friendly Formatting**
   - Quebras de linha estratégicas
   - Máximo 80 caracteres por linha
   - Sem tabelas ASCII, sem Unicode pesado
   - Emojis como separadores

4. **Message Templates** (`src/lib/message-templates/`)
   - analysis.template.ts (mensagem de sucesso)
   - error.template.ts (mensagem de erro)

### Fase 3: Delivery Worker
5. **Continuation de prAnalysisWorker** (final)
   - Receber resultado unificado de T04 + T05
   - Chamar SlackMessageFormatter
   - Enviar DM via SlackService.sendDM()
   - Adicionar reação ✅
   - Armazenar em pr_cache com timestamp

### Fase 4: Error Handling
6. **Retry Logic**
   - 1ª falha: silent retry (BullMQ automático)
   - 2ª falha: enviar error DM ao user
   - Log todas as tentativas

7. **Dashboard Link**
   - Construir URL dinâmica: `/dashboard?mr_url=...`
   - Incluir em cada mensagem

### Fase 5: Testes
8. **Unit tests** (formatter, URL construction)
9. **Integration tests** (full flow, error scenarios)
10. **E2E test** (MR → Slack original → DM enviado)
11. **Coverage mínimo: 80%**

### Fase 6: Polish
12. **Message Quality Check**
    - Render em mobile (testar width)
    - Verify emojis render correctly
    - Verify links são clicáveis

13. **Logging**
    - Log timestamp de entrega
    - Log custo total (T02-T06)
    - Log tempo total (detecção → entrega)

---

## 🔗 Dependências

### Dependências de T01-T05 (já existem)
- ✅ Fastify, BullMQ, PostgreSQL, Pino
- ✅ @slack/bolt (já existe de T02)

### Dependências Novas
- Nenhuma! Reutiliza tudo de T02 (@slack/bolt)

### Env Vars (já em T02)
```bash
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
```

---

## ✅ Pronto para codar?

- [x] Toda decisão técnica cita fonte (decisões nesta sessão, Tech Specs T01-T05)
- [x] Contratos (Slack API requests/responses) definidos
- [x] Modelo de dados (message input, formatted output) estruturado
- [x] Plano de testes cobre unit + integration + E2E scenarios
- [x] Cobertura cruzada: cada critério tem >= 1 teste
- [x] Trade-offs explícitos (única mensagem vs replies thread)
- [x] Riscos listados com mitigação
- [x] Sequência executável (um dev consegue seguir)
- [x] Sem libs novas (reutiliza @slack/bolt)
- [x] Arquivo está em `tech-specs/codepulse-ai-mvp__T06.md`

---

**Resumo:**
- **Arquitetura:** SlackMessageFormatter + SlackService (reutiliza T02)
- **Libs novas:** nenhuma!
- **Testes:** 2 unit + 4 integration + E2E
- **Estrutura:** única mensagem DM (não replies/thread)
- **Mobile:** 80 chars/linha, sem Unicode pesado
- **Emojis:** 🔴 🟡 🟢 para riscos
- **Reação:** ✅ na mensagem original do Slack
- **Falha:** notificar user com DM de erro (após 2 retries)

---

**Próximo passo sugerido:** Você finalizou todas as 6 tasks do MVP! 🎉

Resumo do MVP completo:
- **T01:** Infraestrutura (Fastify + PostgreSQL + BullMQ + OAuth)
- **T02:** Detector de URLs (Slack listener + enqueue jobs)
- **T03:** GitLab API Client (buscar MR completo + paginação)
- **T04:** Análise IA (Claude + padrões regex)
- **T05:** Sugestão de Testes (Claude contextualizado)
- **T06:** Entrega via DM (formatter + Slack API + reação ✅)

**Fluxo completo:** Slack event → URL detect → GitLab fetch → IA análise → sugestões → DM + reação ✅