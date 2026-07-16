# Tech Spec: T04 — Análise Inteligente com IA (Resumo + Alertas)

**Referência:** [`plans/codepulse-ai-mvp.md#T04`](../plans/codepulse-ai-mvp.md#T04)  
**Task:** T04  
**Escopo:** Implementar análise inteligente com Claude para gerar resumos estruturados e detectar alertas de risco automaticamente.

---

## 🎯 Escopo

### Histórias/Comportamentos cobertos
- Resumo Inteligente: gerar resumo estruturado (objetivo, tecnologias, conceitos, impacto, tempo de revisão)
- Alertas de Risco: detectar automaticamente problemas (padrões performance, segurança, arquitetura)
- Análise Rápida: manter tempo total < 30s (suportar MVP < 60s)

### Critérios de Aceite (da SPEC)
```gherkin
Dado que CodePulse processou um PR
Quando a IA gera o resumo
Então inclui obrigatoriamente:
  - Objetivo (1-2 frases)
  - Tecnologias detectadas (Laravel, PostgreSQL, Redis, etc.)
  - Conceitos (Repository Pattern, Pagination, Caching)
  - Arquivos principais (3-5 top files)
  - Resumo técnico (2-3 frases do que mudou)
  - Impacto (Baixo / Médio / Alto)
  - Tempo estimado de revisão (5-30 min)

Dado que o PR é muito simples (ex: typo fix)
Quando gera resumo
Então "Impacto: Baixo" e "Tempo: < 5 min"

Dado que CodePulse analisa o diff
Quando detecta padrão perigoso (N+1, XSS, etc.)
Então cria alerta com:
  - Tipo do risco (Performance, Segurança, Arquitetura, etc.)
  - Nível (🟢 Baixo / 🟡 Médio / 🔴 Alto)
  - Localização no código (arquivo + linha)
  - Sugestão de fix
```

---

## 🏗️ Arquitetura

### Contexto de T01-T03 (já implementados)

T04 herda de T01-T03:
- **Fastify server**, **BullMQ** com fila `pr-analysis`
- **PostgreSQL**, **Pino logger**, **error classes**
- **Job context de T03** (MR data: commits, diff, files)

### Componentes de T04

```
src/
├── services/
│   ├── ClaudeAnalysisService.ts    # integração com Claude API
│   ├── PatternDetectionService.ts  # padrões regex (N+1, etc.)
│   └── AnalysisFormatter.ts        # formata saída em JSON estruturado
├── handlers/
│   └── prAnalysisWorker.ts         # continuation de T03 worker
├── lib/
│   ├── prompts/
│   │   └── analysis.prompt.ts      # template de prompt unificado
│   └── patterns/
│       ├── performance-patterns.ts # regex para N+1, loops
│       └── security-patterns.ts    # regex para SQL Injection, XSS
└── types/
    └── analysis.types.ts           # tipos de análise

tests/
├── unit/
│   ├── pattern-detection.test.ts
│   └── analysis-formatter.test.ts
└── integration/
    ├── claude-analysis.test.ts
    └── analysis-worker.test.ts
```

### Decisões de Design

**Fonte: decisões nesta sessão + Tech Specs T01-T03**

1. **LLM Provider: Claude 3.5 Sonnet** (official Anthropic API)
   - Alternativa descartada: OpenAI GPT-4 (mais caro, análise de código menos forte)
   - Claude é superior em análise de código e raciocínio
   - SDK: `@anthropic-ai/sdk`

2. **Budget: < $100/mês** → ~20K tokens por análise
   - Estratégia: prompt compacto, output estruturado (JSON curto)
   - Estimativa: 30-50 MRs/dia suportados
   - Monitorar: log custo por análise em produção

3. **Estratégia de Prompts: Unificada**
   - Um único prompt que gera resumo + alertas
   - Benefício: contexto compartilhado, mais rápido (1 chamada vs 2)
   - Custo: ~15K-20K tokens por análise

4. **Truncagem de Diff: Sample 20%** (primeiros + últimos chunks)
   - Se diff > 50K tokens: pega primeiros 10K + últimos 10K
   - Mantém contexto de início e fim, economia de tokens
   - Fallback: se ainda > limite, falha gracefully (sem análise)

5. **Padrões Regex: Performance Priority**
   - Ordem: Performance > Segurança > Arquitetura
   - Implementar regex para:
     - N+1: detectar loops que fazem queries
     - Loops aninhados: `for (...) { for (...) }`
     - Consultas repetidas: mesma query em múltiplos lugares
   - LLM detecta padrões sofisticados; regex detecta óbvios (mais rápido)

6. **Temperatura Claude: 0.7** (equilibrado)
   - Determinístico o suficiente pra reprodutibilidade
   - Criativo o suficiente pra análise natural
   - Evita alucinações (temp=0.0), mantém flexibilidade

7. **Cache: Conservador (sem cache)**
   - Sempre reanalisa, mesmo MR duplicado
   - Razão: quer dados frescos, sempre
   - Trade-off: +custo, -performance (aceitável para MVP)

---

## 📋 Contratos

### Claude API Request

**Model:** `claude-3-5-sonnet-20241022` (latest)

**Request Structure:**
```typescript
const message = await client.messages.create({
  model: "claude-3-5-sonnet-20241022",
  max_tokens: 1024,
  temperature: 0.7,
  system: SYSTEM_PROMPT,  // defines analysis structure
  messages: [
    {
      role: "user",
      content: `Analyze this MR:\n\n${prContext}`
    }
  ]
});
```

### System Prompt Template

```
You are a code review expert analyzing GitLab Merge Requests.
For each MR, provide:

1. SUMMARY:
   - objective: 1-2 sentence description of what changed
   - technologies: list of tech stack involved
   - concepts: design patterns, architectural decisions
   - main_files: 3-5 most important files changed
   - technical_summary: 2-3 sentences of what changed

2. IMPACT ASSESSMENT:
   - impact_level: "low" | "medium" | "high"
   - review_time_minutes: 5-30

3. ALERTS:
   - Array of risks found
   - Each alert: { type, level, file, line, description, suggestion }

Return ONLY valid JSON, no markdown.
```

### Claude API Response (200)

```json
{
  "summary": {
    "objective": "Add pagination to customer list endpoint",
    "technologies": ["Laravel", "PostgreSQL", "Redis"],
    "concepts": ["Repository Pattern", "Pagination", "Caching"],
    "main_files": [
      "app/Http/Controllers/CustomerController.php",
      "app/Repositories/CustomerRepository.php",
      "app/Services/CustomerService.php"
    ],
    "technical_summary": "Implemented cursor-based pagination using Laravel's built-in paginator. Added Redis caching for frequently accessed pages. Refactored query logic into repository pattern."
  },
  "impact": {
    "level": "medium",
    "review_time_minutes": 15
  },
  "alerts": [
    {
      "type": "performance",
      "level": "high",
      "file": "app/Repositories/CustomerRepository.php",
      "line": 45,
      "description": "N+1 query detected: loop loading customer details without eager loading",
      "suggestion": "Use eager loading: with('addresses', 'orders')"
    },
    {
      "type": "architecture",
      "level": "low",
      "file": "app/Services/CustomerService.php",
      "line": 78,
      "description": "Method is 150 lines; consider breaking into smaller methods",
      "suggestion": "Extract pagination logic to separate method"
    }
  ]
}
```

### Error Responses (via logger + DLQ/Retry)

**Rate Limit (429):**
```json
{
  "error": {
    "type": "rate_limit_error",
    "message": "Rate limit exceeded"
  }
}
```
Action: BullMQ retry automático

**Context Length Exceeded:**
```
Logger error: "Diff too large even after sampling"
Fallback: return basic analysis without LLM
Impact: job succeeds but analysis may be incomplete
```

**Authentication Failed (401):**
```
Logger error: "Invalid Claude API key"
DLQ: job falha permanentemente
Action: operacional — verificar chave
```

---

## 🗄️ Modelo de Dados

### Analysis Result (stored after T04)

```typescript
interface AnalysisResult {
  mr_url: string;
  analyzed_at: ISO8601;
  
  summary: {
    objective: string;
    technologies: string[];
    concepts: string[];
    main_files: string[];
    technical_summary: string;
  };
  
  impact: {
    level: "low" | "medium" | "high";
    review_time_minutes: number;
  };
  
  alerts: Array<{
    type: "performance" | "security" | "architecture" | "database" | "api";
    level: "low" | "medium" | "high";  // 🟢 🟡 🔴
    file: string;
    line?: number;
    description: string;
    suggestion: string;
  }>;
  
  metadata: {
    tokens_used: number;
    claude_model: string;
    generation_time_ms: number;
    sampled_diff: boolean;  // true if diff was truncated
  };
}
```

### Diff Sampling Logic

```typescript
function sampleDiff(fullDiff: string, maxTokens: number = 15000): string {
  const estimatedTokens = fullDiff.length / 4;  // rough estimate
  
  if (estimatedTokens <= maxTokens) {
    return fullDiff;
  }
  
  // Sample strategy: first 20% + last 20%
  const lines = fullDiff.split('\n');
  const chunkSize = Math.floor(lines.length * 0.2);
  
  const firstChunk = lines.slice(0, chunkSize).join('\n');
  const lastChunk = lines.slice(-chunkSize).join('\n');
  const separator = '\n... (diff truncated) ...\n';
  
  return firstChunk + separator + lastChunk;
}
```

### PR Cache Storage (after analysis)

```sql
INSERT INTO pr_cache (
  user_id,
  mr_url,
  mr_id,
  analysis_result,
  processed_at
) VALUES (
  $1,
  $2,
  $3,
  $4,    -- jsonb of AnalysisResult
  NOW()
);
```

---

## 🧪 Plano de Testes

### Unit Tests

**1. Pattern Detection** (`tests/unit/pattern-detection.test.ts`)
- ✅ Detect N+1 pattern: loop + query inside
  ```php
  foreach ($users as $user) {
    $posts = Post::where('user_id', $user->id)->get();
  }
  ```
- ✅ Detect nested loops: `for { for { for } }`
- ✅ Detect repeated queries: same SQL in multiple places
- ✅ No false positives: proper eager loading doesn't trigger
- ✅ Language agnostic: detects in PHP, Python, JavaScript

**2. Diff Sampling** (`tests/unit/diff-sampling.test.ts`)
- ✅ Diff < 50K tokens: returned as-is
- ✅ Diff > 50K tokens: sampled (first + last 20%)
- ✅ Sampling preserves critical changes (start + end)
- ✅ Fallback: diff > 100K tokens logged as warning

**3. Analysis Formatter** (`tests/unit/analysis-formatter.test.ts`)
- ✅ Parse Claude JSON response correctly
- ✅ Validate required fields present
- ✅ Handle missing optional fields (graceful)
- ✅ Sanitize alert descriptions (no XSS)

### Integration Tests

**1. Claude Analysis Flow** (`tests/integration/claude-analysis.test.ts`)
- Setup: mock Claude API com nock
- ✅ Send MR context to Claude
- ✅ Receive structured analysis (JSON)
- ✅ Validate response schema
- ✅ Tokens tracked correctly

**2. Pattern Detection + LLM Hybrid** (`tests/integration/hybrid-analysis.test.ts`)
- ✅ Regex finds N+1 → added to alerts
- ✅ LLM finds additional context
- ✅ Alerts merged without duplication
- ✅ Priority ordering: Performance > Security > Arch

**3. Full Worker Flow** (`tests/integration/analysis-worker.test.ts`)
- Setup: BullMQ + PostgreSQL + mock Claude
- ✅ Job from T03 → T04 worker processes → saves to pr_cache
- ✅ Analysis result has all required fields
- ✅ Timeout > 30s → graceful fallback
- ✅ Rate limit (429) → retry automático

**4. Large Diff Handling** (`tests/integration/large-diff.test.ts`)
- ✅ Diff > 50K tokens: sampled + analyzed
- ✅ Analysis quality remains good (sampled still captures intent)
- ✅ Metadata flag `sampled_diff: true` set

**5. Budget Simulation** (`tests/integration/token-budget.test.ts`)
- Simular 50 MRs típicas
- Verificar que tokens totais < budget mensal
- Log custo por análise

---

## ⚠️ Riscos e Mitigação

| Risco | Severity | Mitigação |
|-------|----------|-----------|
| **Claude API rate limit (RPM)** | Médio | BullMQ fila ordenada; retry respeitando rate limit |
| **Custo acima do budget** | Médio | Monitor tokens por análise; fallback se > limite |
| **Alucinação do Claude** (análise incorreta) | Médio | Validação de JSON; padrões regex como verificação |
| **Timeout Claude > 30s** | Médio | Timeout configurado; fallback: análise sem IA |
| **Diff muito grande crash** | Baixo | Sampling + truncagem previne OOM |
| **Prompts não reproduzível** | Baixo | Temperatura 0.7; versionar prompt sistemático |
| **Segurança: API key em logs** | Alto | Pino mascarar ANTHROPIC_API_KEY |

---

## 🔄 Sequência de Implementação

### Fase 1: Setup Claude
1. **Instalar SDK**
   - `npm install @anthropic-ai/sdk`

2. **Configurar API Key**
   - Env var: `ANTHROPIC_API_KEY`
   - Validar na startup

3. **Claude Client Initialization** (`src/services/ClaudeAnalysisService.ts`)
   - Criar client com API key
   - Configurar model, temperature, max_tokens
   - Error handling para rate limit

### Fase 2: Prompts
4. **System Prompt Template** (`src/lib/prompts/analysis.prompt.ts`)
   - Definir estrutura JSON esperada
   - Instruções de análise claras
   - Exemplos (few-shot) opcional

5. **Unified Analysis Prompt**
   - Unificar resumo + alertas em um prompt
   - Testar com MRs reais (pequenos)
   - Ajustar temperature/tokens conforme necessário

### Fase 3: Pattern Detection
6. **Performance Patterns** (`src/lib/patterns/performance-patterns.ts`)
   - Regex para N+1 queries
   - Regex para loops aninhados
   - Regex para consultas repetidas

7. **Pattern Matcher Service**
   - Executar padrões contra diff
   - Retornar lista de matches com file + linha

### Fase 4: Analysis Pipeline
8. **Diff Sampling** (`src/services/AnalysisFormatter.ts`)
   - Implementar sampling lógica
   - Token estimation
   - Fallback em diff gigante

9. **Analysis Formatter**
   - Parse resposta Claude
   - Validar schema
   - Merge com padrões regex
   - Ordenar alertas por prioridade

### Fase 5: Worker Integration
10. **Continuation de T03 Worker** (`src/handlers/prAnalysisWorker.ts`)
    - Receber job com MR data (de T03)
    - Chamar ClaudeAnalysisService
    - Chamar PatternDetectionService
    - Unificar resultados
    - Armazenar em pr_cache

### Fase 6: Testes
11. **Unit tests** (pattern detection, sampling, formatter)
12. **Integration tests** (Claude mock, full flow, error scenarios)
13. **Budget test** (simular 50 MRs, verificar custo)
14. **Coverage mínimo: 80%**

### Fase 7: Deploy Readiness
15. **Logging**
    - Log tokens por análise (custo tracking)
    - Mascarar API key
    - Warn em excesso de budget

16. **Health Check**
    - Claude API connectivity test
    - Rate limit monitoring

---

## 🔗 Dependências

### Dependências de T01-T03 (já existem)
- ✅ Fastify, BullMQ, PostgreSQL, Pino
- ✅ oauth_tokens (tokens GitLab)
- ✅ pr_cache (histórico)

### Dependências Novas
- **@anthropic-ai/sdk** — official Claude API client
- **@types/node** — TypeScript types (já deve existir de T01)

### Env Vars Necessários
```bash
# New
ANTHROPIC_API_KEY=sk-ant-...

# Existing (from T01)
DATABASE_URL=...
REDIS_URL=...
```

### Sem Aumento de Dependências Pesadas
- Não adiciona framework ORM novo
- Não adiciona job queue novo
- SDK Anthropic é leve (~50KB)

---

## ✅ Pronto para codar?

- [x] Toda decisão técnica cita fonte (decisões nesta sessão, Tech Specs T01-T03)
- [x] Contratos (Claude request/response, output schema) definidos
- [x] Modelo de dados (AnalysisResult) estruturado
- [x] Plano de testes cobre unit + integration + budget
- [x] Cobertura cruzada: cada critério tem >= 1 teste
- [x] Trade-offs explícitos (unificado vs paralelo, regex vs LLM-only)
- [x] Riscos listados com mitigação
- [x] Sequência executável
- [x] Nenhuma lib nova sem justificativa (@anthropic-ai/sdk é essencial)
- [x] Arquivo está em `tech-specs/codepulse-ai-mvp__T04.md`

---

**Resumo:**
- **Arquitetura:** Claude 3.5 Sonnet API + padrões regex hybrid
- **Libs novas:** @anthropic-ai/sdk (essencial)
- **Testes:** 3 unit + 4 integration + budget test
- **Budget:** < $100/mês (~20K tokens/análise)
- **Performance:** Puxado para rápido (sampling, prompt compacto)
- **Padrões:** Performance priority (N+1, loops, consultas repetidas)
- **Temperature:** 0.7 (equilibrado)

---

**Próximo passo sugerido:** Tech Spec de T05 (Sugestão de Casos de Teste) — pode rodar em paralelo com T04.
