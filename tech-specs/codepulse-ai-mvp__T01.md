# Tech Spec: T01 — Infraestrutura base (Slack + GitLab OAuth + Job Queue)

**Referência:** [`plans/codepulse-ai-mvp.md#T01`](../plans/codepulse-ai-mvp.md#T01)  
**Task:** T01  
**Escopo:** Configurar infraestrutura inicial: autenticação OAuth (Slack + GitLab), job queue assincronamente, banco de dados, logging e tratamento de erros.

---

## 🎯 Escopo

### Histórias/Comportamentos cobertos
- Setup: autenticação com Slack e GitLab via OAuth2
- Job Queue: processamento assincronamente com BullMQ
- Persistência: PostgreSQL com migrações
- Logging: estruturado com Pino
- Error Handling: erros customizados e observáveis

### Critérios de Aceite (da SPEC)
```gherkin
Dado que a aplicação inicia
Quando tenta autenticar com Slack
Então consegue fazer OAuth sem acesso admin
E tokens são armazenados com segurança

Dado que um job é adicionado à fila
Quando falha na primeira tentativa
Então tenta novamente (máximo 2 vezes, com backoff)

Dado que há erro na aplicação
Quando ocorre
Então é logado estruturadamente (não expõe dados sensíveis)
```

---

## 🏗️ Arquitetura

### Estrutura de Diretórios

```
codepulse-ai/
├── src/
│   ├── config/
│   │   ├── env.ts           # validação e carregamento de env vars
│   │   ├── database.ts      # conexão PostgreSQL
│   │   └── redis.ts         # cliente Redis + BullMQ
│   ├── lib/
│   │   ├── crypto.ts        # encriptação de tokens (node:crypto + argon2)
│   │   ├── logger.ts        # Pino logger configurado
│   │   └── errors.ts        # classes de erro customizadas
│   ├── services/
│   │   ├── AuthService.ts   # OAuth2 com Slack/GitLab
│   │   ├── SlackService.ts  # client Slack (para DMs, reactions)
│   │   └── GitLabService.ts # client GitLab (para buscar MRs)
│   ├── queues/
│   │   ├── pr-analysis.ts   # worker: processa um PR
│   │   └── slack-notify.ts  # worker: envia DM
│   ├── middleware/
│   │   ├── errorHandler.ts  # catch-all de erros
│   │   └── auth.ts          # validar JWT do usuário
│   ├── types/
│   │   └── index.ts         # tipos TypeScript globais
│   └── main.ts              # entry point Fastify
├── tests/
│   ├── unit/
│   │   ├── AuthService.test.ts
│   │   ├── crypto.test.ts
│   │   └── errors.test.ts
│   ├── integration/
│   │   ├── oauth-flow.test.ts     # fluxo OAuth completo com mocks
│   │   └── queue-retry.test.ts    # retry automático da fila
│   └── fixtures/
│       ├── slack-responses.ts
│       └── gitlab-responses.ts
├── migrations/
│   └── 001_initial_schema.sql
├── .env.example
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── README.md
```

### Decisões de Design

**Fonte: convenções definidas nesta sessão**

1. **Backend: Node.js + Fastify** (rápido, TypeScript, minimalista)
   - Fastify como web framework
   - TypeScript para type safety
   - Requisição/resposta JSON

2. **Job Queue: BullMQ + Redis** (mencionado no PRD)
   - Redis como storage
   - 2 filas: `pr-analysis`, `slack-notify`
   - Retry: máximo 2 tentativas, backoff exponencial (1s, 5s)
   - Visibilidade: eventos de progresso (started, completed, failed)

3. **Database: PostgreSQL** (robusto, suporta JSON, migrações)
   - Connection pool: pg + node-postgres
   - Migrações com script SQL (sem ORM no MVP)
   - Schema: users, oauth_tokens, pr_cache (para histórico)

4. **Encriptação de Tokens: node:crypto + argon2**
   - AES-256-GCM para storage (node:crypto nativo)
   - argon2 para hashing de tokens em comparações
   - Chave de encriptação: via env var `ENCRYPTION_KEY` (gerado na primeira execução)

5. **Logging: Pino**
   - JSON estruturado
   - Níveis: debug, info, warn, error
   - Mascaramento automático de tokens (via custom formatter)

6. **Autenticação Interna: JWT**
   - Stateless, sem sessions
   - Payload: `{ user_id, provider, iat, exp }`
   - Validado em middleware antes de acessar protegido

---

## 📋 Contratos

### OAuth2 Flows

#### Slack OAuth

**Request:**
```
GET /auth/slack/callback?code=xoxb-...&state=...
```

**Response (200):**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user_id": "U123456",
  "workspace_id": "T987654"
}
```

**Response (400 - Invalid Code):**
```json
{
  "error": "INVALID_OAUTH_CODE",
  "message": "Slack OAuth code expired or invalid"
}
```

#### GitLab OAuth

**Request:**
```
GET /auth/gitlab/callback?code=abc123&state=...
```

**Response (200):**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user_id": "G654321",
  "username": "felipe.rodolfo"
}
```

**Response (400):**
```json
{
  "error": "INVALID_OAUTH_CODE",
  "message": "GitLab OAuth code expired or invalid"
}
```

### Internal API (não é público, mas define contrato interno)

#### Health Check
```
GET /health

Response (200):
{
  "status": "ok",
  "database": "connected",
  "redis": "connected"
}

Response (503):
{
  "status": "degraded",
  "database": "connected",
  "redis": "disconnected"
}
```

#### Queue Job (interno, apenas pela aplicação)

**Enqueue PR Analysis:**
```typescript
// src/services/QueueService.ts
async enqueuePRAnalysis(payload: {
  mr_url: string;
  user_id: string;
  slack_channel_id: string;
  retry_count?: number;
}): Promise<Job>
```

**Job Status Events:**
```typescript
// BullMQ events listener
queue.on('completed', (job) => {
  logger.info({ job_id: job.id, status: 'completed' });
});

queue.on('failed', (job, err) => {
  logger.warn({ job_id: job.id, attempt: job.attemptsMade, error: err.message });
  // retry automático via BullMQ settings
});
```

---

## 🗄️ Modelo de Dados

### PostgreSQL Schema

```sql
-- users table
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slack_user_id VARCHAR(20) UNIQUE,
  gitlab_user_id INTEGER UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- oauth_tokens table
CREATE TABLE oauth_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider VARCHAR(20) NOT NULL, -- 'slack' | 'gitlab'
  access_token TEXT NOT NULL, -- encriptado em storage
  refresh_token TEXT, -- encriptado, nullable
  expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, provider)
);

-- pr_cache table (para histórico — usado por T09, mas iniciamos schema aqui)
CREATE TABLE pr_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mr_url VARCHAR(512) NOT NULL,
  mr_id INTEGER,
  analysis_result JSONB, -- resumo + alertas (será preenchido por T04)
  processed_at TIMESTAMP DEFAULT NOW()
);

-- índices
CREATE INDEX idx_users_slack_id ON users(slack_user_id);
CREATE INDEX idx_users_gitlab_id ON users(gitlab_user_id);
CREATE INDEX idx_oauth_tokens_user_id ON oauth_tokens(user_id);
CREATE INDEX idx_pr_cache_user_id ON pr_cache(user_id);
CREATE INDEX idx_pr_cache_processed_at ON pr_cache(processed_at DESC);
```

### Token Storage (ao encriptar)

**Em memória (durante processamento):**
```typescript
interface OAuthToken {
  user_id: string;
  provider: 'slack' | 'gitlab';
  access_token: string;        // decriptado
  refresh_token?: string;       // decriptado
  expires_at?: Date;
  created_at: Date;
  updated_at: Date;
}
```

**Em banco (encriptado):**
```sql
INSERT INTO oauth_tokens (user_id, provider, access_token, refresh_token, expires_at)
VALUES (?, ?, encrypt(?, 'aes-256-gcm'), encrypt(?, 'aes-256-gcm'), ?);
```

**Decriptação na aplicação:**
```typescript
const decrypted = crypto.decrypt(encrypted_token, ENCRYPTION_KEY);
```

### Environment Variables

```bash
# Server
NODE_ENV=production
LOG_LEVEL=info
PORT=3000

# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/codepulse_ai

# Redis
REDIS_URL=redis://localhost:6379

# Encryption (gerada na primeira execução ou fornecida)
ENCRYPTION_KEY=<base64-encoded-256-bit-key>

# OAuth
SLACK_CLIENT_ID=xoxb-...
SLACK_CLIENT_SECRET=...
SLACK_REDIRECT_URI=http://localhost:3000/auth/slack/callback

GITLAB_CLIENT_ID=...
GITLAB_CLIENT_SECRET=...
GITLAB_REDIRECT_URI=http://localhost:3000/auth/gitlab/callback

# JWT
JWT_SECRET=<random-secret>
JWT_EXPIRY=7d
```

---

## 🧪 Plano de Testes

### Unit Tests

**1. Crypto Module** (`tests/unit/crypto.test.ts`)
- ✅ Encriptar/decriptar token com sucesso
- ✅ Detectar token corrompido (GCM tag inválida)
- ✅ Gerar chave aleatória de encriptação
- ✅ Hash de token com argon2 é determinístico

**2. Error Classes** (`tests/unit/errors.test.ts`)
- ✅ AppError externaliza mensagem segura, mantém detalhes internos
- ✅ OAuthError tem status 401 e mensagem genérica ao cliente
- ✅ ValidationError lista campos inválidos
- ✅ Logging não exponha access_token em error stack

**3. Env Validation** (`tests/unit/config.env.test.ts`)
- ✅ Carrega variáveis obrigatórias
- ✅ Falha se DATABASE_URL não fornecido
- ✅ Parse correto de LOG_LEVEL (enum)

### Integration Tests

**1. OAuth Flow (Slack)** (`tests/integration/oauth-slack.test.ts`)
- Setup: mock de `oauth.slack.com` com nock
- ✅ Usuário inicia OAuth → recebe código
- ✅ Aplicação troca código por token com sucesso
- ✅ Token é armazenado encriptado no PostgreSQL
- ✅ Retry automático se Slack falha (1ª vez)
- ✅ Erro genérico ao cliente se falha 2ª vez

**2. OAuth Flow (GitLab)** (`tests/integration/oauth-gitlab.test.ts`)
- Setup: mock de `gitlab.com` com nock
- ✅ Mesmo fluxo que Slack
- ✅ Suporta refresh token automático

**3. Queue + Retry** (`tests/integration/queue-retry.test.ts`)
- Setup: Redis local, BullMQ configurado
- ✅ Job enfileirado com sucesso
- ✅ Worker processa e marca completed
- ✅ Job falha → retry automático (1ª vez silencioso)
- ✅ Job falha 2ª vez → logado como error, DLQ (dead-letter queue)

**4. Database Migrations** (`tests/integration/database-migrations.test.ts`)
- ✅ Migração inicial cria todas as tabelas
- ✅ Índices estão presentes
- ✅ Constraints FK/UNIQUE funcionam

### Test Setup

**Framework:** Vitest + Testing Library  
**Mocks HTTP:** nock  
**Database:** PostgreSQL testdb (spun up em beforeAll, teardown em afterAll)  
**Redis:** Redis testdb (ou testcontainers se preferir isolamento)

---

## ⚠️ Riscos e Mitigação

| Risco | Severity | Mitigação |
|-------|----------|-----------|
| **Vazamento de tokens** em logs | Alto | Mascara tokens em Pino formatter; nunca loga `access_token` |
| **Chave de encriptação perdida** | Alto | Armazenar em env var segura; rotação de chaves será task futura |
| **Rate limit Slack/GitLab** | Médio | BullMQ retry handle transient failures; implementar backoff exponencial |
| **Redis indisponível** | Médio | Health check monitora; fila fica persistida no Redis, recover ao reconnect |
| **Database connection pool esgotado** | Médio | Configurar pool size adequado; adicionar retry logic em migrations |
| **Tokens expirados durante processamento** | Médio | Refresh token automático antes de chamar API externa |

---

## 🔄 Sequência de Implementação

### Fase 1: Setup Base
1. **Criar projeto Node.js + Fastify**
   - `npm init`, `package.json` com dependências base
   - Fastify + TypeScript configurado
   - Estrutura de diretórios

2. **Configurar variáveis de ambiente**
   - `.env.example` com todas as vars
   - Validação em `src/config/env.ts`

3. **Conectar PostgreSQL**
   - Client `pg` instalado
   - Pool de conexões configurado
   - Health check route implementada

4. **Conectar Redis + BullMQ**
   - Client Redis
   - BullMQ com filas `pr-analysis`, `slack-notify`
   - Listeners básicos (completed, failed)

### Fase 2: Autenticação
5. **Implementar crypto module**
   - Encriptação AES-256-GCM com node:crypto
   - Hash com argon2
   - Testes unitários

6. **OAuth2 com Slack**
   - Endpoint `/auth/slack/callback`
   - Trocar código por token
   - Armazenar encriptado em oauth_tokens
   - Criar usuário se novo

7. **OAuth2 com GitLab**
   - Igual ao Slack, endpoint `/auth/gitlab/callback`

### Fase 3: Logging + Error Handling
8. **Pino logger**
   - Configurar níveis
   - Formatter customizado (mask tokens)
   - Integrar em todos os serviços

9. **Error classes customizadas**
   - `AppError`, `OAuthError`, `ValidationError`
   - Middleware de catch-all

### Fase 4: Testes
10. **Unit tests** (crypto, errors, config)
11. **Integration tests** (OAuth flows, queue, database)
12. **Coverage mínimo: 80% de aplicação crítica**

### Fase 5: Deploy Readiness
13. **Migrations SQL** (criar arquivo 001_initial_schema.sql)
14. **Health check completo** (database, redis)
15. **Documentation** (README, setup local)

---

## 🔗 Dependências Externas

- [ ] **Slack App Credentials** (CLIENT_ID, CLIENT_SECRET) — deve ser criado em https://api.slack.com/apps
- [ ] **GitLab App Credentials** (CLIENT_ID, CLIENT_SECRET) — deve ser criado em https://gitlab.com/admin/applications
- [ ] **PostgreSQL Database** — provisionar (local ou cloud)
- [ ] **Redis Instance** — provisionar (local ou cloud)

---

## ✅ Pronto para codar?

- [x] Toda decisão técnica cita fonte (convenções definidas, PRD, padrões Node.js)
- [x] Contratos OAuth e API estão com forma final
- [x] Modelo de dados (schema PostgreSQL) definido
- [x] Plano de testes cobre unit + integration
- [x] Trade-offs explícitos (JWT vs Sessions, node:crypto vs bcrypt, etc.)
- [x] Riscos listados com mitigação
- [x] Sequência executável (um dev consegue seguir sem perguntar)
- [x] Nenhuma lib nova além do necessário (node:crypto nativo, argon2 justificado)
- [x] Arquivo está em `tech-specs/codepulse-ai-mvp__T01.md`

---

**Resumo:**
- **Arquitetura:** Fastify + PostgreSQL + Redis/BullMQ + Pino + JWT
- **Libs novas:** argon2 (hashing), nock (testes), vitest
- **Testes:** 8 unit tests + 4 integration tests, coverage 80%+
- **Riscos:** 6 sinalizados, todos com mitigação
- **Fontes:** Convenções definidas nesta sessão + PRD + padrões Node.js

---

**Próximo passo sugerido:** `/code tech-specs/codepulse-ai-mvp__T01.md` para validar a Tech Spec e gerar plano de execução.
