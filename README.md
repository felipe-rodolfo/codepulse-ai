# CodePulse AI

CodePulse AI — Integração Slack + GitLab para análise de PRs/MRs com fila de jobs assincronamente.

## Visão Geral

Aplicação backend Node.js + Fastify que:
- Autentica usuários via OAuth2 (Slack + GitLab)
- Processa análises de PRs/MRs em fila assincronamente (BullMQ)
- Persiste dados em PostgreSQL
- Registra eventos estruturadamente (Pino)
- Trata erros e expõe apenas mensagens seguras ao cliente

## Stack

- **Runtime:** Node.js 18+
- **Framework:** Fastify
- **Linguagem:** TypeScript
- **Database:** PostgreSQL
- **Job Queue:** BullMQ + Redis
- **Logging:** Pino
- **Segurança:** AES-256-GCM (tokens) + Argon2 (hashing) + JWT (auth)
- **Testes:** Vitest + nock (mocks HTTP)

## Pré-requisitos

- Node.js 18+
- PostgreSQL 12+
- Redis 6+

### Setup Local

#### 1. PostgreSQL

```bash
# macOS (com Homebrew)
brew install postgresql
brew services start postgresql

# Linux (Ubuntu/Debian)
sudo apt-get install postgresql
sudo systemctl start postgresql

# Criar banco de dados
createdb codepulse_ai
createdb codepulse_ai_test

# Verificar conexão
psql -U postgres -d codepulse_ai -c "SELECT 1"
```

#### 2. Redis

```bash
# macOS (com Homebrew)
brew install redis
brew services start redis

# Linux (Ubuntu/Debian)
sudo apt-get install redis-server
sudo systemctl start redis-server

# Verificar conexão
redis-cli ping
# Deve retornar: PONG
```

#### 3. Slack App Credentials

**3a. OAuth (para autenticação de usuários)**

1. Acesse https://api.slack.com/apps
2. Clique em "Create New App"
3. Escolha "From scratch"
4. Nome da app: "CodePulse"
5. Workspace: selecione seu workspace
6. Em "OAuth & Permissions":
   - **Redirect URLs:** Adicione `http://localhost:3000/auth/slack/callback`
   - **Scopes:** Adicione `chat:read`, `chat:write`, `users:read`
7. Copie o **Client ID** e **Client Secret** para `.env` como `SLACK_CLIENT_ID` e `SLACK_CLIENT_SECRET`

**3b. Bot Token (para Socket Mode - T02)**

1. Na mesma app, em "OAuth & Permissions":
   - Verifique se os scopes incluem: `chat:read`, `chat:write`, `app_mentions:read`
   - Copie o **Bot User OAuth Token** (começa com `xoxb-`) para `.env` como `SLACK_BOT_TOKEN`

**3c. Socket Mode (para event listener - T02)**

1. Na mesma app, em "Socket Mode":
   - Clique em "Enable Socket Mode"
   - Copie o **App-Level Token** (começa com `xapp-`) para `.env` como `SLACK_APP_TOKEN`

**3d. Signing Secret (para validação de eventos - T02)**

1. Na mesma app, em "Basic Information":
   - Localize "App Credentials" → "Signing Secret"
   - Copie o valor para `.env` como `SLACK_SIGNING_SECRET`

**3e. Configurar monitored channels**

Após iniciar a aplicação, você precisa inserir manualmente os canais que deseja monitorar no banco:

```sql
INSERT INTO monitored_channels (slack_workspace_id, slack_channel_id, user_id, enabled)
VALUES ('T0000000000', 'C1234567890', 'USER_UUID_HERE', true);
```

Ou via API (implementado em T02+)

#### 4. GitLab App Credentials

1. Acesse sua instância GitLab (self-hosted ou gitlab.com)
2. Vá para `/admin/applications` (ou `/admin/applications` se self-hosted)
3. Clique em "New application"
4. Preencha:
   - **Name:** CodePulse
   - **Redirect URI:** `http://localhost:3000/auth/gitlab/callback`
   - **Scopes:** `api`, `read_repository`
5. Clique em "Save application"
6. Copie o **Application ID** e **Secret**

#### 5. Projeto CodePulse

```bash
# Clone ou navegue até o repositório
cd codepulse-ai

# Instale dependências
npm install

# Gere a chave de encriptação (para .env)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
# Copie a saída

# Crie o arquivo .env
cp .env.example .env

# Edite .env com suas credenciais
vim .env
```

`.env` deve ter:
```bash
NODE_ENV=development
LOG_LEVEL=debug
PORT=3000

DATABASE_URL=postgresql://postgres:password@localhost:5432/codepulse_ai
REDIS_URL=redis://localhost:6379

ENCRYPTION_KEY=<saída do comando acima>

# Slack OAuth (T01)
SLACK_CLIENT_ID=<seu client id>
SLACK_CLIENT_SECRET=<seu client secret>
SLACK_REDIRECT_URI=http://localhost:3000/auth/slack/callback

# Slack Socket Mode (T02)
SLACK_BOT_TOKEN=xoxb-<seu bot token>
SLACK_APP_TOKEN=xapp-<seu app-level token>
SLACK_SIGNING_SECRET=<seu signing secret>

GITLAB_CLIENT_ID=<seu app id>
GITLAB_CLIENT_SECRET=<seu secret>
GITLAB_REDIRECT_URI=http://localhost:3000/auth/gitlab/callback

JWT_SECRET=<qualquer string aleatória longa>
JWT_EXPIRY=7d
```

#### 6. Migre o banco de dados

```bash
# Execute as migrações
npm run migrate
# Ou manualmente:
psql -U postgres -d codepulse_ai -f migrations/001_initial_schema.sql
psql -U postgres -d codepulse_ai -f migrations/002_monitored_channels.sql
```

## Executar

### Desenvolvimento

```bash
# Inicia o servidor com hot-reload (via ts-node)
npm run dev

# Servidor rodando em http://localhost:3000
```

Endpoints disponíveis:
- `GET /health` — Status da aplicação
- `GET /auth/slack/callback?code=...` — OAuth Slack
- `GET /auth/gitlab/callback?code=...` — OAuth GitLab
- `GET /api/me` — Retorna dados do usuário autenticado (requer JWT)

### Produção

```bash
# Build TypeScript
npm run build

# Inicia o servidor
npm start
```

## Testes

### Rodar todos os testes

```bash
npm test
```

### Rodar com coverage

```bash
npm run test:coverage
```

### Rodar um arquivo específico

```bash
npm test -- tests/unit/crypto.test.ts
```

### Testes unitários

- `tests/unit/crypto.test.ts` — Encriptação/decriptação de tokens
- `tests/unit/errors.test.ts` — Classes de erro customizadas
- `tests/unit/config.env.test.ts` — Validação de variáveis de ambiente
- `tests/unit/urlParser.test.ts` — Parser de URLs GitLab MR (T02)
- `tests/unit/slack-verification.test.ts` — Validação de assinatura Slack (T02)
- `tests/unit/deduplication.test.ts` — Lógica de deduplicação (T02)

### Testes de integração

- `tests/integration/oauth-slack.test.ts` — Fluxo completo OAuth Slack com mocks
- `tests/integration/oauth-gitlab.test.ts` — Fluxo completo OAuth GitLab
- `tests/integration/queue-retry.test.ts` — Retry automático em fila
- `tests/integration/database-migrations.test.ts` — Migrações e schema
- `tests/integration/slack-event-listener.test.ts` — Listener de eventos Slack (T02)
- `tests/integration/monitored-channels.test.ts` — Carregamento de canais monitorados (T02)
- `tests/integration/e2e-slack-to-queue.test.ts` — E2E: Slack → BullMQ (T02)

**Cobertura mínima esperada:** 80% (aplicação crítica)

## Arquitetura

### Estrutura de Diretórios

```
src/
├── config/
│   ├── env.ts                   # Validação de env vars (zod)
│   ├── database.ts              # Pool PostgreSQL
│   ├── redis.ts                 # Client Redis + BullMQ queues
│   └── slack-channels.ts        # Loader de canais monitorados (T02)
├── lib/
│   ├── crypto.ts                # AES-256-GCM + Argon2
│   ├── logger.ts                # Pino com mascaramento automático de tokens
│   ├── errors.ts                # Classes de erro customizadas
│   └── urlParser.ts             # Parser de URLs GitLab MR (T02)
├── services/
│   ├── AuthService.ts           # OAuth2 (Slack + GitLab)
│   ├── SlackEventListener.ts    # Socket Mode listener (T02)
│   ├── SlackService.ts          # Client Slack (future)
│   └── GitLabService.ts         # Client GitLab (future)
├── handlers/
│   └── slackEventHandler.ts     # Handler de eventos Slack (T02)
├── queues/
│   ├── pr-analysis.ts           # Worker: análise de PR (future)
│   └── slack-notify.ts          # Worker: notificação Slack (future)
├── middleware/
│   ├── errorHandler.ts          # Catch-all de erros
│   ├── auth.ts                  # Validação de JWT
│   └── slack-verification.ts    # Validação de assinatura Slack (T02)
├── types/
│   └── index.ts                 # Tipos TypeScript globais
└── main.ts                      # Entry point Fastify
```

### OAuth Flow

#### Slack

```
1. Usuário clica em "Connect Slack"
2. Redireciona para: https://slack.com/oauth/v2/authorize?client_id=...&redirect_uri=...
3. Após autorizar, Slack redireciona para: /auth/slack/callback?code=...
4. Backend troca `code` por `access_token` via POST a https://slack.com/api/oauth.v2.access
5. Token é encriptado (AES-256-GCM) e armazenado no PostgreSQL
6. JWT é gerado e retornado ao cliente
```

#### GitLab

Mesmo fluxo, mas com GitLab OAuth endpoints.

### Job Queue

BullMQ com Redis:
- **2 filas:** `pr-analysis`, `slack-notify`
- **Retry:** máx 3 tentativas, backoff exponencial (1s, 5s, 25s)
- **Persistência:** Red is como storage principal
- **Eventos:** completed, failed, delayed, active

### Segurança

- **Tokens:** Encriptados em storage (AES-256-GCM com chave em env)
- **Passwords/Secrets:** Nunca logados (Pino mascara automaticamente)
- **JWT:** Stateless, expira em 7 dias por padrão
- **Env vars:** Validadas obrigatoriamente no startup
- **Errors:** Mensagens genéricas ao cliente, detalhes internos apenas em logs

## Logs

Logs estruturados em JSON via Pino:

```bash
# Ver logs em tempo real
npm run dev 2>&1 | jq '.'

# Filtrar por nível
npm run dev 2>&1 | jq 'select(.level >= 30)'  # warn + error apenas

# Filtrar por campo
npm run dev 2>&1 | jq 'select(.msg | contains("OAuth"))'
```

Níveis: `debug` (10), `info` (20), `warn` (30), `error` (40)

## Status de Implementação

### Completado
- **T01:** Infraestrutura base (Fastify, BullMQ, PostgreSQL, OAuth, JWT)

### Em Progresso
- **T02:** Event listener Slack via Socket Mode + detecção de URLs MR

### Próximos Passos
- **T03:** Análise de código e alertas de segurança
- **T04:** Notificações em tempo real via Slack
- **...** (ver `plans/codepulse-ai-mvp.md`)

## Troubleshooting

### "could not connect to server"

```bash
# Verificar se PostgreSQL está rodando
psql -U postgres -c "SELECT 1"

# Se não:
brew services start postgresql  # macOS
sudo systemctl start postgresql  # Linux
```

### "Redis connection timeout"

```bash
# Verificar se Redis está rodando
redis-cli ping

# Se não:
brew services start redis  # macOS
sudo systemctl start redis-server  # Linux
```

### "Database schema not found"

```bash
# Rodar migrações
npm run migrate

# Ou manualmente:
psql -U postgres -d codepulse_ai -f migrations/001_initial_schema.sql
```

### "Test database connection refused"

Certifique-se de que:
1. PostgreSQL está rodando
2. Banco `codepulse_ai_test` foi criado
3. Variável `DATABASE_URL` em `.env` aponta para localhost

```bash
createdb codepulse_ai_test
```

## Contribuindo

1. Crie uma branch a partir de `develop`
2. Implementação com testes
3. Coverage mínimo 80%
4. Commit significativo (git log deve ser claro)
5. Abra um PR para `develop`

## Licença

MIT
