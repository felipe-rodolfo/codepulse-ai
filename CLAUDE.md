# CodePulse AI — Instruções para Claude Code

## 📋 Convenções do Projeto

### Git Commits
- **Sem Co-Authored-By**: Nunca adicionar linha `Co-Authored-By` ao final de mensagens de commit
- **Formato**: Use [Conventional Commits](https://www.conventionalcommits.org/)
  - `feat(scope): descrição` para features
  - `fix(scope): descrição` para correções
  - `chore(scope): descrição` para manutenção
  - `test(scope): descrição` para testes
  - `docs(scope): descrição` para documentação

### Versionamento
- **Gitflow**: Use gitflow para versionamento
  - Branch principal: `develop` (padrão de trabalho)
  - Release tags: `v0.x.x` semantic versioning
  - Sem force push sem autorização explícita

### Stack
- **Backend**: Node.js + Fastify + TypeScript (strict)
- **Database**: PostgreSQL
- **Queue**: Redis + BullMQ
- **Logging**: Pino (JSON estruturado)
- **Testing**: Vitest + nock
- **Security**: AES-256-GCM (tokens), Argon2 (hashing)

### Estrutura de Diretórios
```
src/
├── config/       # env vars, database, redis
├── lib/          # utilities (crypto, logger, errors)
├── services/     # OAuth, Slack, GitLab clients
├── middleware/   # auth, error handling
├── queues/       # job workers
├── types/        # TypeScript types
└── main.ts       # Fastify entry point

tests/
├── unit/         # isolated tests
├── integration/  # with real DB/Redis
└── fixtures/     # mock data
```

### Segurança
- **Secrets**: Nunca commit .env com valores reais
- **Logs**: Pino mascara tokens automaticamente
- **Tokens**: Armazenar encriptados em BD
- **Env vars**: Validar com Zod na startup

## 👤 Responsáveis

- **Felipe Rodolfo** — Product Owner / Tech Lead
  - Email: felipewebdeveloper@gmail.com
  - GitHub: felipe-rodolfo

## 📌 Status Atual

- **T01**: ✅ COMPLETO (Infraestrutura base)
- **T02**: ⏳ Próxima (Endpoints de análise)
- **Main branch**: Não existe remota ainda (usar develop)

---

**Última atualização**: 2026-07-15
