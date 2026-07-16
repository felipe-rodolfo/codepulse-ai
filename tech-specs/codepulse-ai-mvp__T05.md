# Tech Spec: T05 — Sugestão de Casos de Teste

**Referência:** [`plans/codepulse-ai-mvp.md#T05`](../plans/codepulse-ai-mvp.md#T05)  
**Task:** T05  
**Escopo:** Gerar sugestões de casos de teste contextualizado baseado nas mudanças do MR, usando análise de T04.

---

## 🎯 Escopo

### Histórias/Comportamentos cobertos
- Sugestão de Casos de Teste: gerar cenários de teste recomendados baseado nas mudanças
- Deduplicação: evitar sugestões óbvias/redundantes
- Priorização: ranking por importância

### Critérios de Aceite (da SPEC)
```gherkin
Dado que PR modifica paginação
Quando CodePulse sugere testes
Então inclui:
  - Testar primeira página
  - Testar última página
  - Testar filtro vazio
  - Testar página inválida
  - Testar cache expirado

Dado que teste já é óbvio (ex: "teste adicionar usuário" em task de adicionar usuário)
Quando sugere
Então não repete (evita ruído)

Dado que PR é tiny (1-2 linhas, ex: typo)
Quando sugere
Então lista mínima de testes (ou vazio)
```

---

## 🏗️ Arquitetura

### Contexto de T01-T04 (já implementados)

T05 herda de T01-T04:
- **Fastify server**, **BullMQ** com fila `pr-analysis`
- **PostgreSQL**, **Pino logger**, **error classes**
- **Job context de T03** (MR data: commits, diff, files)
- **Analysis result de T04** (resumo, alertas, impact level)

### Componentes de T05

```
src/
├── services/
│   └── TestSuggestionService.ts    # gera sugestões de teste via Claude
├── handlers/
│   └── prAnalysisWorker.ts         # continuation após T04
├── lib/
│   ├── prompts/
│   │   └── test-suggestion.prompt.ts # prompt para geração de testes
│   └── test-deduplicator.ts        # remove sugestões óbvias
└── types/
    └── test-suggestion.types.ts    # tipos de sugestão

tests/
├── unit/
│   └── test-deduplicator.test.ts
└── integration/
    └── test-suggestion-service.test.ts
```

### Decisões de Design

**Fonte: decisões nesta sessão + Tech Specs T01-T04**

1. **Estratégia de Teste: LLM Contextualizado** (Claude)
   - Alternativa descartada: só padrões/keywords (menos contextualizado)
   - Claude usa resultado de T04 (análise, alertas) para sugestões melhores
   - Reutiliza contexto já processado

2. **Integração: Reutilizar Análise T04**
   - T05 recebe resultado de T04 (resumo, alertas, impact)
   - Não refaz análise do diff
   - Apenas gera testes baseado em análise já feita
   - Economia de tokens Claude: ~50%

3. **Prompt Separado: Segunda Chamada Claude**
   - T04: resumo + alertas
   - T05: testes (separado, mais focado)
   - Benefício: cada prompt é otimizado
   - Tradeoff: +custo (~2K tokens extras), +tempo

4. **Timeout: < 20 segundos**
   - T04 + T05 correm em paralelo
   - Max: T04(15s) + T05(15s) = 30s max, ideal < 20s cada
   - Mantém MVP < 60s total

5. **Formato: JSON Estruturado**
   ```json
   [
     {
       "test_case": "Test pagination first page boundary",
       "priority": "high",
       "why_important": "Boundary conditions often fail; ensures offset=0 works"
     }
   ]
   ```
   - Razão: melhor para processamento + exibe bem em Slack

6. **Limite: Máximo 5 Testes**
   - MVP: 5 é suficiente, evita spam
   - Escala com tamanho de PR: tiny (0-2), medium (3-5), large (5)

7. **Deduplicação: Remover Óbvios**
   - Padrões óbvios: "test add X", "test delete X", "test create X"
   - Regex + string similarity para detectar
   - Foco em edge cases e casos de risco

---

## 📋 Contratos

### Claude API Request (T05 Prompt)

**Model:** `claude-3-5-sonnet-20241022` (same as T04)

**Input Context** (from T04 + T03):
```typescript
interface TestSuggestionInput {
  mr_summary: {
    objective: string;
    technologies: string[];
    concepts: string[];
    main_files: string[];
  };
  mr_analysis: {
    impact_level: "low" | "medium" | "high";
    alerts: Array<{
      type: string;
      level: string;
      description: string;
    }>;
  };
  pr_diff_excerpt: string;  // sampled diff from T03
}
```

**System Prompt Template:**
```
You are a QA expert generating test cases for code reviews.

Based on the MR summary and detected issues, suggest 5 test cases.
Focus on:
- Edge cases and boundary conditions
- Areas flagged by static analysis
- Technology-specific concerns

Each test case should:
- Be specific and actionable
- Explain why it matters
- Avoid obvious tests (don't suggest "test adding a user" for an add user feature)

Return ONLY valid JSON array, no markdown.
```

**Example Request:**
```json
{
  "objective": "Add pagination to customer list endpoint",
  "technologies": ["Laravel", "PostgreSQL"],
  "concepts": ["Pagination", "Repository Pattern"],
  "impact_level": "medium",
  "alerts": [
    {
      "type": "performance",
      "level": "high",
      "description": "N+1 query detected in loop"
    }
  ]
}
```

### Claude API Response (200)

```json
[
  {
    "test_case": "Test pagination boundary: first page with offset=0",
    "priority": "high",
    "why_important": "Ensures pagination starts correctly; offset bugs are common"
  },
  {
    "test_case": "Test pagination boundary: last page (cursor at end)",
    "priority": "high",
    "why_important": "Edge case where remaining items < per_page"
  },
  {
    "test_case": "Test empty filter result (no matches)",
    "priority": "medium",
    "why_important": "Ensure pagination handles zero results gracefully"
  },
  {
    "test_case": "Test concurrent updates during pagination",
    "priority": "medium",
    "why_important": "N+1 risk detected; verify consistency under load"
  },
  {
    "test_case": "Test cache invalidation after insert",
    "priority": "low",
    "why_important": "If cached, ensure new items are visible on next query"
  }
]
```

### Error Responses

**Rate Limit (429):**
```
Logger warn: "Claude rate limited in T05, retrying"
Action: BullMQ retry automático
```

**Timeout (> 20s):**
```
Logger warn: "Test suggestion timeout, returning empty list"
Fallback: return [] (testes não gerados, mas análise T04 ainda funciona)
```

**Invalid JSON Response:**
```
Logger error: "Claude returned invalid JSON for tests"
Fallback: return [] (safe fallback)
```

---

## 🗄️ Modelo de Dados

### Test Suggestion Result

```typescript
interface TestSuggestion {
  test_case: string;
  priority: "low" | "medium" | "high";
  why_important: string;
}

interface TestSuggestionResult {
  suggestions: TestSuggestion[];
  count: number;
  generated_at: ISO8601;
  metadata: {
    tokens_used: number;
    generation_time_ms: number;
  };
}
```

### Complete Job Output (after T05)

```typescript
interface PRAnalysisComplete {
  mr_url: string;
  
  // From T04
  summary: { /* ... */ };
  impact: { /* ... */ };
  alerts: [ /* ... */ ];
  
  // From T05
  test_suggestions: TestSuggestion[];
  
  // Ready for T06 (DM)
  ready_to_send: true;
}
```

### Database: pr_cache Update

```sql
UPDATE pr_cache
SET analysis_result = jsonb_set(
  analysis_result,
  '{test_suggestions}',
  $1::jsonb
)
WHERE mr_url = $2;
```

---

## 🧪 Plano de Testes

### Unit Tests

**1. Test Deduplicator** (`tests/unit/test-deduplicator.test.ts`)
- ✅ Remove óbvio: "test add user" em feature de add user
- ✅ Remove duplicado: mesma sugestão 2x → 1x
- ✅ Mantém específico: "test pagination boundary: first page" ≠ óbvio
- ✅ Language agnostic: remove padrões em qualquer idioma

**2. Priority Ranking** (`tests/unit/priority-ranking.test.ts`)
- ✅ High: testes que cobrem alertas detectados
- ✅ Medium: edge cases normais
- ✅ Low: casos raros/nice-to-have
- ✅ Reorder by priority após geração

### Integration Tests

**1. Test Suggestion Flow** (`tests/integration/test-suggestion-service.test.ts`)
- Setup: mock Claude API com nock
- ✅ Receber análise de T04
- ✅ Chamar Claude com contexto correto
- ✅ Parse resposta JSON
- ✅ Deduplica óbvios
- ✅ Ranking por prioridade
- ✅ Retorna máximo 5 testes

**2. Parallel Execution** (`tests/integration/parallel-execution.test.ts`)
- ✅ T04 e T05 rodam em paralelo
- ✅ Timeout T05 não bloqueia T04
- ✅ Fallback vazio pra T05 não quebra entrega T06

**3. Error Scenarios** (`tests/integration/error-handling.test.ts`)
- ✅ Timeout Claude > 20s → return []
- ✅ Rate limit (429) → retry automático
- ✅ Invalid JSON → return []
- ✅ Job continua mesmo com erro T05

**4. Different PR Types** (`tests/integration/different-pr-types.test.ts`)
- ✅ Tiny PR (typo): 0-2 testes
- ✅ Medium PR (feature): 3-5 testes
- ✅ Large PR (refactor): 5 testes (máximo)

---

## ⚠️ Riscos e Mitigação

| Risco | Severity | Mitigação |
|-------|----------|-----------|
| **Claude rate limit em T05** | Médio | BullMQ retry; fallback [] |
| **Timeout Claude > 20s** | Médio | Fallback []; não bloqueia T04 |
| **Sugestões óbvias não detectadas** | Baixo | Regex patterns + manual tuning |
| **JSON inválido de Claude** | Baixo | Try/catch + fallback [] |
| **Muito contexto → tokens extras** | Médio | Reutilizar T04 reduz token overhead |
| **Paralelo T04+T05: race condition** | Baixo | BullMQ workers independentes, sem state sharing |

---

## 🔄 Sequência de Implementação

### Fase 1: Setup
1. **Reuse Claude Client**
   - Usar mesmo client de T04 (já configurado)
   - Apenas adicionar prompt novo

2. **Test Suggestion Prompt** (`src/lib/prompts/test-suggestion.prompt.ts`)
   - Template pra gerar testes
   - Instruções claras pra evitar óbvios
   - Exemplos (few-shot) opcional

### Fase 2: Service
3. **Test Suggestion Service** (`src/services/TestSuggestionService.ts`)
   - Receber análise de T04
   - Construir input pra Claude
   - Chamar Claude com timeout 20s
   - Parse resposta JSON

4. **Deduplicator** (`src/lib/test-deduplicator.ts`)
   - Regex patterns para óbvios
   - String similarity (edit distance) pra duplicados
   - Ranking por prioridade

### Fase 3: Worker Integration
5. **Continuation de prAnalysisWorker**
   - Após T04 completa, iniciar T05 em paralelo
   - Não aguardar T05 pra T06 começar (T06 pode rodar com ou sem testes)
   - Armazenar resultado em pr_cache após T05

### Fase 4: Error Handling
6. **Timeout Handling**
   - Timeout 20s → return []
   - Log warning (informar user que testes não foram gerados)

7. **Fallbacks**
   - Rate limit → retry automático via BullMQ
   - Invalid JSON → return []

### Fase 5: Testes
8. **Unit tests** (deduplicator, priority ranking)
9. **Integration tests** (Claude mock, parallel flow, error scenarios)
10. **Coverage mínimo: 80%**

---

## 🔗 Dependências

### Dependências de T01-T04 (já existem)
- ✅ Claude client (@anthropic-ai/sdk)
- ✅ Fastify, BullMQ, PostgreSQL, Pino

### Dependências Novas
- **string-similarity** — para detectar duplicados por edit distance (opcional, pode fazer com regex)
- Alternativa: implementar comparação simples com regex

### Sem Novas Env Vars
- Reutiliza `ANTHROPIC_API_KEY` de T04

---

## ✅ Pronto para codar?

- [x] Toda decisão técnica cita fonte (decisões nesta sessão, Tech Specs T01-T04)
- [x] Contratos (Claude request/response) definidos
- [x] Modelo de dados (TestSuggestion, output structure) pronto
- [x] Plano de testes cobre unit + integration + error scenarios
- [x] Cobertura cruzada: cada critério tem >= 1 teste
- [x] Trade-offs explícitos (reutilizar T04 análise, prompt separado)
- [x] Riscos listados com mitigação
- [x] Sequência executável
- [x] Sem libs pesadas (string-similarity é opcional/light)
- [x] Arquivo está em `tech-specs/codepulse-ai-mvp__T05.md`

---

**Resumo:**
- **Arquitetura:** Claude API (prompt separado) + deduplicator
- **Reutiliza:** análise de T04 (economia de tokens ~50%)
- **Paralelo:** T05 roda junto com T04 (não bloqueia)
- **Libs novas:** string-similarity (opcional, lightweight)
- **Testes:** 2 unit + 4 integration
- **Timeout:** < 20s (fallback [])
- **Limite:** máximo 5 testes por PR
- **Dedup:** remove óbvios via regex + string similarity

---

**Próximo passo sugerido:** Tech Spec de T06 (Entrega via DM Slack) — depende de T04 + T05.
