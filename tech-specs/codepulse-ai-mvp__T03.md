# Tech Spec: T03 — GitLab API Client (buscar MR completo)

**Referência:** [`plans/codepulse-ai-mvp.md#T03`](../plans/codepulse-ai-mvp.md#T03)  
**Task:** T03  
**Escopo:** Implementar GitLab API client que busca metadados completos de um Merge Request, incluindo commits, diff e arquivos modificados.

---

## 🎯 Escopo

### Histórias/Comportamentos cobertos
- Busca de Contexto: acesso aos metadados completos do MR (título, descrição, commits, diff, arquivos)
- Paginação: suportar MRs com 200+ commits sem truncagem
- Tratamento de erro: 401 (re-autenticação), 404 (não existe), 429 (rate limit)

### Critérios de Aceite (da SPEC)
```gherkin
Dado que CodePulse obtém um MR do GitLab
Então coleta:
  - Título e descrição
  - Autor e data
  - Branch origem e destino
  - Lista de commits (completa, sem paginação truncada)
  - Diff completo
  - Arquivos modificados

Dado que há 200 commits no PR
Quando busca no GitLab
Então obtém todos (sem paginação truncada)

Dado que CodePulse não tem acesso (permissão)
Quando tenta buscar
Então registra erro
E coloca em fila pra retry
E notifica o usuário via DM: "Preciso de token GitLab"
```

---

## 🏗️ Arquitetura

### Contexto de T01 + T02 (já implementados)

T03 herda de T01 + T02:
- **Fastify server**, **BullMQ** com fila `pr-analysis`
- **PostgreSQL**, **Pino logger**, **error classes**
- **oauth_tokens table** com tokens GitLab do usuário
- **Job payload** de T02 (mr_url, user_id, etc.)

### Componentes de T03

```
src/
├── services/
│   └── GitLabService.ts         # client GitLab (fetch MR completo)
├── handlers/
│   └── prAnalysisWorker.ts      # BullMQ worker que processa job
├── lib/
│   └── gitlab-url-parser.ts     # extrai project + iid da URL
└── types/
    └── gitlab.types.ts          # tipos do MR

tests/
├── unit/
│   ├── gitlab-url-parser.test.ts
│   └── pagination.test.ts
└── integration/
    └── gitlab-client.test.ts
```

### Decisões de Design

**Fonte: decisões nesta sessão + Tech Spec T01 + T02**

1. **GitLab Client Library: @gitbeaker/node** (official)
   - Alternativa descartada: raw axios (reinventar wheel, mais código de erro)
   - @gitbeaker: tipos TypeScript, retry nativo, handle de edge cases
   - Uso: inicializar com token, fazer requests

2. **Token Refresh: Avisar User pra Re-autenticar**
   - Alternativa descartada: refresh token automático (requer outro endpoint, complexo)
   - Estratégia: detectar 401 → log warning → enfileirar DM pra user configurar novo token
   - Simplicidade: MVP não precisa de refresh automático

3. **Persistência: Após Análise (T04)**
   - Alternativa descartada: armazenar em T03 (duplica lógica)
   - T03 foca em busca e unificação de dados
   - T04 armazena em `pr_cache` após análise

4. **Tamanho de Diff: Sem Limite (confiar em < 10MB)**
   - Alternativa descartada: streaming/chunking (complexo, MVP não precisa)
   - Pragmatismo: em produção, se houver diff > 10MB, será descoberto rápido

5. **Paginação: Fetch Tudo Sem Limite**
   - GitLab API: `per_page=100` default
   - Loop: while `link.next`, fetch até tudo estar coletado
   - Commits: até 200+ suportados

6. **Timeout: 30 segundos**
   - Aplicável a cada request individual (MR info, commits, diff, files)
   - Total job pode levar até 120s (4 requests × 30s), mas ideal < 60s

7. **Rate Limit: Use Header Retry-After**
   - GitLab 429 response inclui `Retry-After` header
   - BullMQ retry usa esse valor; sen não tiver, exponencial padrão

---

## 📋 Contratos

### GitLab API Requests

**GET /projects/:id/merge_requests/:iid**
```bash
Authorization: Bearer <token>
Timeout: 30s
```

**Response (200):**
```json
{
  "id": 1,
  "iid": 1,
  "title": "Add new feature",
  "description": "Description of the feature",
  "author": {
    "id": 1,
    "username": "john_doe",
    "name": "John Doe"
  },
  "source_branch": "feature-branch",
  "target_branch": "main",
  "created_at": "2026-07-15T12:00:00Z",
  "updated_at": "2026-07-15T13:00:00Z"
}
```

**GET /projects/:id/merge_requests/:iid/commits**
```bash
per_page=100
Paginated response (link header)
```

**Response (200):**
```json
[
  {
    "id": "abc123",
    "short_id": "abc123",
    "title": "Commit message",
    "message": "Full commit message\n\nBody",
    "author_name": "John Doe",
    "authored_date": "2026-07-15T10:00:00Z"
  }
]
```

**GET /projects/:id/merge_requests/:iid/changes**
```bash
No pagination needed (GitLab returns full diff)
```

**Response (200):**
```json
{
  "changes": [
    {
      "old_path": "file1.js",
      "new_path": "file1.js",
      "new_file": false,
      "renamed_file": false,
      "deleted_file": false,
      "diff": "---a/file1.js\n+++b/file1.js\n@@ -1,3 +1,4 @@\n..."
    }
  ]
}
```

**GET /projects/:id/repository/tree**
```bash
per_page=100
Only fetch if needed; can be deferred
```

---

### BullMQ Job (incoming from T02)

**Queue:** `pr-analysis`

**Payload** (from T02):
```typescript
interface PRAnalysisJob {
  mr_url: string;
  slack_event_ts: string;
  slack_channel_id: string;
  slack_user_id: string;
  notified_user_id: string;  // UUID
  detected_at: ISO8601;
}
```

**Job Context** (T03 worker adds):
```typescript
interface PRAnalysisContext extends PRAnalysisJob {
  // T03 outputs (passed to T04)
  mr_data: {
    title: string;
    description: string;
    author_name: string;
    author_id: number;
    created_at: ISO8601;
    updated_at: ISO8601;
    source_branch: string;
    target_branch: string;
  };
  commits: Array<{
    id: string;
    title: string;
    message: string;
    author_name: string;
    authored_date: ISO8601;
  }>;
  changes: Array<{
    old_path: string;
    new_path: string;
    diff: string;
    deleted_file: boolean;
    new_file: boolean;
    renamed_file: boolean;
  }>;
  files_modified: string[];  // list of all file paths
  diff_stats: {
    total_commits: number;
    total_files_changed: number;
    total_additions: number;
    total_deletions: number;
  };
}
```

### Error Responses (via logger + DLQ)

**401 Unauthorized:**
```
Logger error: "GitLab token invalid or expired"
Action: Enqueue job "slack-notify" with message: "Preciso que vocês configure seu token GitLab novamente"
DLQ: job não segue adiante (não retry automático)
```

**404 Not Found:**
```
Logger warn: "MR not found or project doesn't exist"
Action: Enqueue job "slack-notify" with message: "MR não encontrado no GitLab"
DLQ: job falha, não retry
```

**429 Too Many Requests:**
```
Header: Retry-After: 60
Logger warn: "Rate limited by GitLab, retrying in 60s"
Action: BullMQ retry automático (respeitando Retry-After)
```

**Timeout (> 30s):**
```
Logger error: "GitLab request timeout after 30s"
Action: BullMQ retry automático (exponencial backoff)
Max attempts: 2 (como configurado em T01)
```

---

## 🗄️ Modelo de Dados

### In-Memory Token Cache (otimização)

```typescript
// src/lib/token-cache.ts
interface CachedToken {
  user_id: string;           // UUID
  token: string;             // decriptado em memória
  expires_at: Date;
  cached_at: Date;
}

// Cache simples em memória
const TOKEN_CACHE = new Map<string, CachedToken>();
const CACHE_TTL = 5 * 60 * 1000;  // 5 min

async function getCachedToken(user_id: string): Promise<string> {
  const cached = TOKEN_CACHE.get(user_id);
  if (cached && cached.cached_at.getTime() + CACHE_TTL > Date.now()) {
    return cached.token;
  }
  
  // Fetch from database
  const token = await getTokenFromDB(user_id);
  TOKEN_CACHE.set(user_id, { user_id, token, expires_at: new Date(), cached_at: new Date() });
  return token;
}
```

### MR Data Structure (before storage in pr_cache by T04)

```typescript
interface MRData {
  mr_url: string;
  project_path: string;
  mr_iid: number;
  title: string;
  description: string;
  author_name: string;
  author_id: number;
  source_branch: string;
  target_branch: string;
  created_at: ISO8601;
  updated_at: ISO8601;
  commits_count: number;
  files_changed: number;
  additions: number;
  deletions: number;
  diff_full_text: string;  // complete diff, pode ser grande
  files_list: string[];    // ["src/file1.ts", "tests/file2.test.ts"]
}
```

---

## 🧪 Plano de Testes

### Unit Tests

**1. URL Parser** (`tests/unit/gitlab-url-parser.test.ts`)
- ✅ Parse URL: `https://gitlab.com/team/project/-/merge_requests/42`
  → `{ project_path: 'team/project', mr_iid: 42 }`
- ✅ Parse self-hosted: `https://gitlab.mycompany.com/group/subgroup/project/-/merge_requests/100`
- ✅ Rejeita URL inválida

**2. Pagination Logic** (`tests/unit/pagination.test.ts`)
- ✅ Simula 3 páginas de commits → fetch todas
- ✅ Link header parsing correto
- ✅ Para quando link.next é undefined
- ✅ Respeita per_page=100

**3. Data Unification** (`tests/unit/mr-data-unifier.test.ts`)
- ✅ Combina MR info + commits + diff + files em estrutura única
- ✅ Calcula diff stats (additions, deletions, total commits)
- ✅ Extrai lista de arquivos do diff

### Integration Tests

**1. GitLab Client Full Flow** (`tests/integration/gitlab-client.test.ts`)
- Setup: mock GitLab API com nock
- ✅ Fetch MR válido completo
- ✅ Paginação de commits (simular 3 páginas)
- ✅ Diff completo incluído
- ✅ Timeout após 30s (simular lentidão)
- ✅ 401 Unauthorized → notifica user
- ✅ 404 Not Found → job falha (DLQ)
- ✅ 429 Rate Limit → BullMQ retry respeitando Retry-After header

**2. Token Management** (`tests/integration/token-cache.test.ts`)
- ✅ Busca token do banco
- ✅ Cache em memória por 5min
- ✅ Refresh automático após TTL expirar

**3. Job Worker Integration** (`tests/integration/pr-analysis-worker.test.ts`)
- Setup: BullMQ + Redis + PostgreSQL testdb + mock GitLab
- ✅ Job enfileirado de T02 → worker executa → output estruturado
- ✅ Output passa para T04 (próximo worker na cadeia)
- ✅ Retry automático em 429

**4. Large PR Handling** (`tests/integration/large-pr.test.ts`)
- ✅ MR com 200+ commits (simular paginação)
- ✅ Diff grande (> 5MB)
- ✅ Muitos arquivos modificados (> 100)

---

## ⚠️ Riscos e Mitigação

| Risco | Severity | Mitigação |
|-------|----------|-----------|
| **Diff muito grande (> 100MB)** | Alto | Timeout de 30s pega; job falha, DLQ. Monitorar em produção. |
| **Token expirado durante requisição** | Médio | Refresh token automático em T01 (decisão: avisar user). Operacional. |
| **GitLab 429 rate limit** | Médio | BullMQ retry respeitando Retry-After; eventual backoff exponencial |
| **Token não tem acesso ao MR** | Médio | 401 → notifica user pra re-autenticar |
| **MR não existe ou foi deletado** | Baixo | 404 → job falha, DLQ (não retry) |
| **Paginação link header ausente** | Baixo | Handle gracefully (assume uma página) |
| **Self-hosted GitLab com domínio diferente** | Baixo | URL parser deve suportar; testes cobrem |

---

## 🔄 Sequência de Implementação

### Fase 1: Setup GitLab Client
1. **Instalar dependências**
   - `npm install @gitbeaker/rest @types/node`
   - Verificar versão com T01

2. **GitLab URL Parser** (`src/lib/gitlab-url-parser.ts`)
   - Regex para URL parsing
   - Extrair project_path + iid
   - Unit tests

3. **GitLab Service Base** (`src/services/GitLabService.ts`)
   - Inicializar @gitbeaker client
   - Método para buscar MR info
   - Timeout de 30s

### Fase 2: Fetch Data
4. **Fetch MR Metadata**
   - `GET /projects/:id/merge_requests/:iid`
   - Extrair título, descrição, author, branches

5. **Fetch Commits (com paginação)**
   - `GET /projects/:id/merge_requests/:iid/commits?per_page=100`
   - Loop até ter tudo

6. **Fetch Diff**
   - `GET /projects/:id/merge_requests/:iid/changes`
   - Armazenar diff completo

7. **Extract File List**
   - Parse changes → extrair arquivo paths
   - Calcular stats (additions, deletions)

### Fase 3: Token Management
8. **Token Cache** (`src/lib/token-cache.ts`)
   - Buscar de oauth_tokens (criptografado)
   - Cache em memória por 5min
   - Passthrough a GitLabService

### Fase 4: BullMQ Worker
9. **PR Analysis Worker** (`src/handlers/prAnalysisWorker.ts`)
   - Registrar worker na fila `pr-analysis`
   - Receber job de T02
   - Chamar GitLabService.fetchMR()
   - Retornar dados estruturados (passa pra T04)
   - Error handling (401, 404, 429, timeout)

### Fase 5: Error Handling
10. **Error Cases**
    - 401 → enqueue slack-notify job
    - 404 → falha permanente (DLQ)
    - 429 → retry automático (BullMQ)
    - Timeout → retry automático

### Fase 6: Testes
11. **Unit tests** (URL parser, pagination, data unification)
12. **Integration tests** (GitLab mock, worker flow, error scenarios)
13. **Coverage mínimo: 80%**

---

## 🔗 Dependências

### Dependências de T01 (já existem)
- ✅ Fastify, BullMQ, PostgreSQL client, Pino

### Dependências Novas
- **@gitbeaker/rest** — official GitLab API client
- **@gitbeaker/requester-utils** — utilities (incluído)

### Env Vars (já em T01)
```bash
# De T01
GITLAB_CLIENT_ID=...
GITLAB_CLIENT_SECRET=...
GITLAB_REDIRECT_URI=...
DATABASE_URL=...
```

### Sem Novas Env Vars
GitLab token já obtido via OAuth em T01

---

## ✅ Pronto para codar?

- [x] Toda decisão técnica cita fonte (Tech Spec T01, T02, decisões nesta sessão)
- [x] Contratos (GitLab API requests, BullMQ job context) definidos
- [x] Modelo de dados (MRData structure, token cache) pronto
- [x] Plano de testes cobre unit + integration + error scenarios
- [x] Cobertura cruzada: cada critério de aceite tem >= 1 teste
- [x] Trade-offs explícitos (@gitbeaker vs raw axios, refresh token strategy)
- [x] Riscos listados com mitigação
- [x] Sequência executável
- [x] Nenhuma lib nova sem justificativa (@gitbeaker é essencial)
- [x] Arquivo está em `tech-specs/codepulse-ai-mvp__T03.md`

---

**Resumo:**
- **Arquitetura:** @gitbeaker/rest client + BullMQ worker + PostgreSQL token cache
- **Libs novas:** @gitbeaker/rest (essencial para GitLab integration)
- **Testes:** 3 unit + 4 integration
- **Paginação:** sem limite (fetch tudo até 200+ commits)
- **Timeout:** 30s por request, 120s max por job
- **Herança:** T01 (error handling, logging, job queue)

---

**Próximo passo sugerido:** Tech Spec de T04 (Análise Inteligente com IA) — depende de T03.
