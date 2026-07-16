# Plano: CodePulse AI — MVP

> SPEC de referência: [`specs/codepulse-ai-mvp.md`](../specs/codepulse-ai-mvp.md)  
> Este plano quebra a SPEC em **tasks independentes**, cada uma pronta para virar uma Tech Spec dedicada.  
> Aqui **não** há stack, schema, arquitetura ou estimativa — apenas comportamento e sequência.

---

## 🎯 Resumo do escopo

- **Resultado-âncora**: Reduzir tempo de compreensão de um PR de 10min → 5min
- **MVP deste plano**: T01 → T02 + T03 → T04 → T06 + T05 (paralelo)  
  Cobre: monitoramento Slack, busca GitLab, análise IA (resumo + alertas), entrega em DM, sugestão de testes
- **Fases posteriores**: Changelog (Fase 2), Histórico com dashboard (Fase 3+)

---

## 🗺️ Mapa de tasks

| # | Task | Cobre (SPEC) | Depende de | Fase | Status |
|---|------|--------------|------------|------|--------|
| **T01** | Infraestrutura base (Slack + GitLab OAuth + Job Queue) | Setup, autenticação | — | MVP | pendente |
| **T02** | Detector de URLs de MR no Slack | Comportamento 1 (Monitoramento Slack) | T01 | MVP | pendente |
| **T03** | GitLab API Client (buscar MR completo) | Comportamento 2 (Busca contexto) | T01 | MVP | pendente |
| **T04** | Análise Inteligente com IA (Resumo + Alertas) | Comportamento 3 + 4 (Resumo + Alertas) | T03 | MVP | pendente |
| **T05** | Sugestão de Casos de Teste | Comportamento 5 (Sugestão de testes) | T03 | MVP | pendente |
| **T06** | Entrega via DM Slack | Comportamento 7 (Entrega de resultado) | T04 | MVP | pendente |
| **T07** | Geração de Changelog | Comportamento 6 (Changelog) | T03 | Fase 2 | pendente |
| **T08** | Histórico de PRs + Persistência | Histórias 2 + 3 (visibilidade, documentação) | T03 | Fase 3+ | pendente |

**Ordem de execução sugerida:**  
`T01` → `T02 + T03` (paralelo) → `T04` → `T06 + T05` (paralelo)

---

## 📋 Detalhamento por task

### T01 — Infraestrutura base (Slack + GitLab OAuth + Job Queue)

- **Comportamento entregue:** Aplicação pode se autenticar com Slack e GitLab, e processar tarefas assincronamente
- **Histórias/comportamentos cobertos na SPEC:** Setup, autenticação, processamento assincronamente
- **Critérios de aceite:**
  - A aplicação consegue fazer OAuth com Slack (sem ser admin)
  - A aplicação consegue fazer OAuth com GitLab (sem ser admin)
  - Tokens são armazenados com segurança (encriptados)
  - Sistema de fila de jobs está operacional (processamento assincronamente)
  - Retry automático funciona para falhas transitórias (até 2 tentativas)
- **Depende de:** —
- **Premissas pendentes que podem bloquear:**
  - [ ] Acesso OAuth configurado no Slack (app credentials, scopes)
  - [ ] Acesso OAuth configurado no GitLab (app credentials, scopes)
  - [ ] Decidir banco de dados para armazenar histórico + tokens (será usado por T03, T04)
- **Tech Spec:** pendente
- **Notas de negociação:** Job queue é crítica pra manter análise < 60s sem travar o Slack listener

---

### T02 — Detector de URLs de MR no Slack

- **Comportamento entregue:** Quando um dev publica uma mensagem com link de MR no Slack, a aplicação detecta em < 5s
- **Histórias/comportamentos cobertos na SPEC:** Comportamento 1 (Monitoramento Slack + Detecção MR)
- **Critérios de aceite:**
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
- **Depende de:** T01 (autenticação Slack, job queue)
- **Premissas pendentes:** —
- **Tech Spec:** pendente
- **Notas de negociação:** Precisa escutar eventos do Slack sem acesso admin (usar webhooks públicos ou Socket Mode)

---

### T03 — GitLab API Client (buscar MR completo)

- **Comportamento entregue:** Ao receber URL de um MR, a aplicação busca metadados completos (título, descrição, commits, diff, arquivos)
- **Histórias/comportamentos cobertos na SPEC:** Comportamento 2 (Busca de Contexto no GitLab)
- **Critérios de aceite:**
  ```gherkin
  Dado que CodePulse obtém um MR do GitLab
  Então coleta:
    - Título e descrição
    - Autor e data
    - Branch origem e destino
    - Lista de commits (completa, sem truncagem)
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
- **Depende de:** T01 (autenticação GitLab, banco de dados)
- **Premissas pendentes:**
  - [ ] Documentação da GitLab API (já deve existir, mas confirmar endpoints de MR, diff, commits)
- **Tech Spec:** pendente
- **Notas de negociação:** Diff completo é crítico pra análise IA; precisa lidar com PRs grandes (> 500 linhas)

---

### T04 — Análise Inteligente com IA (Resumo + Alertas)

- **Comportamento entregue:** A aplicação recebe diff + metadados de um MR e gera: resumo estruturado + alertas de risco automáticos
- **Histórias/comportamentos cobertos na SPEC:** Comportamento 3 (Resumo Inteligente) + Comportamento 4 (Alertas de Risco)
- **Critérios de aceite:**
  ```gherkin
  Dado que CodePulse processou um PR
  Quando a IA gera o resumo
  Então inclui obrigatoriamente:
    - Objetivo (1-2 frases)
    - Tecnologias detectadas
    - Conceitos (Repository Pattern, Pagination, Caching, etc.)
    - Arquivos principais (3-5 top files)
    - Resumo técnico (2-3 frases do que mudou)
    - Impacto (Baixo / Médio / Alto)
    - Tempo estimado de revisão (5-30 min)
  
  Dado que CodePulse analisa o diff
  Quando detecta padrão perigoso (N+1, XSS, SQL Injection, etc.)
  Então cria alerta com:
    - Tipo do risco (Performance, Segurança, Arquitetura, etc.)
    - Nível (🟢 Baixo / 🟡 Médio / 🔴 Alto)
    - Localização no código (arquivo + linha)
    - Sugestão de fix
  
  Dado que há 3+ linhas idênticas em files diferentes
  Quando analisa
  Então alerta: "código duplicado"
  
  Dado que há migration que faz DROP COLUMN
  Quando analisa
  Então alerta: "🔴 Alto - Risco de perda de dados"
  ```
- **Depende de:** T03 (dados do MR disponíveis)
- **Premissas pendentes:**
  - [ ] Integração com LLM (OpenAI, Claude, etc.) — será decidido em Tech Spec
  - [ ] Modelo de classificação de riscos
- **Tech Spec:** pendente
- **Notas de negociação:** Resumo + Alertas saem juntos pra entregar valor máximo em < 60s. Alertas precisam ser específicos, não genéricos.

---

### T05 — Sugestão de Casos de Teste

- **Comportamento entregue:** A aplicação gera lista de cenários de teste recomendados baseado nas mudanças do PR
- **Histórias/comportamentos cobertos na SPEC:** Comportamento 5 (Sugestão de Casos de Teste)
- **Critérios de aceite:**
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
- **Depende de:** T03 (dados do PR disponíveis), pode rodar em paralelo com T04
- **Premissas pendentes:** —
- **Tech Spec:** pendente
- **Notas de negociação:** Sugestão de testes chega junto com resumo + alertas em T06 (paralelo, não sequencial)

---

### T06 — Entrega via DM Slack

- **Comportamento entregue:** Quando análise está pronta, a aplicação envia DM estruturado ao revisor com resumo, alertas, sugestão de testes, e marca sucesso com reação ✅
- **Histórias/comportamentos cobertos na SPEC:** Comportamento 7 (Entrega de Resultado); Histórias de Revisor + Autor
- **Critérios de aceite:**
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
- **Depende de:** T04 (análise pronta)
- **Premissas pendentes:** —
- **Tech Spec:** pendente
- **Notas de negociação:** Formatação do DM é crítica — deve ser mobile-friendly, sem imagens (text-only, copy-pasteable)

---

### T07 — Geração de Changelog

- **Comportamento entregue:** A aplicação estrutura mudanças do PR em categorias (Features, Fixes, Performance, Refactor)
- **Histórias/comportamentos cobertos na SPEC:** Comportamento 6 (Geração de Changelog)
- **Critérios de aceite:**
  ```gherkin
  Dado que PR adiciona filtro e corrige bug
  Quando gera changelog
  Então formata como:
    ## Features
    - Adicionado filtro por cidade
    
    ## Fixes
    - Corrigido problema de autenticação
    
    ## Performance
    - Cache Redis implementado
    
    ## Refactor
    - Repository Pattern
  
  Dado que PR é tiny (ex: typo)
  Quando gera changelog
  Então pode ter apenas 1 categoria ou vazio
  ```
- **Depende de:** T03 (dados do PR), T04 (análise IA para categorização)
- **Premissas pendentes:** —
- **Tech Spec:** pendente
- **Notas de negociação:** Changelog é Fase 2 — não entra no MVP, mas já foi priorizado para sprint seguinte

---

### T08 — Histórico de PRs + Persistência

- **Comportamento entregue:** Todos os PRs processados ficam armazenados com metadados e análise, permitindo busca posterior
- **Histórias/comportamentos cobertos na SPEC:** Histórias de Tech Lead (visibilidade de decisões arquiteturais); Histórias de aprendizado de equipe
- **Critérios de aceite:**
  ```gherkin
  Dado que um PR foi processado e analisado
  Quando armazenado
  Então fica persistido com:
    - URL do MR
    - Resumo gerado
    - Alertas
    - Sugestão de testes
    - Timestamp
    - Autor
    - Tecnologias detectadas
    - Conceitos detectados
  
  Dado que Tech Lead quer revisar histórico
  Quando acessa (via dashboard — Fase 2)
  Então consegue filtrar por:
    - Projeto
    - Autor
    - Tecnologia
    - Conceito
    - Data
  ```
- **Depende de:** T03 (dados do PR), T04 (análise)
- **Premissas pendentes:**
  - [ ] Modelo de dados para PR, análise, metadados
- **Tech Spec:** pendente
- **Notas de negociação:** Histórico é Fase 3+ — adiado propositalmente, pois não afeta o resultado-âncora do MVP (reduzir tempo de compreensão). Será crítico para fase 2 (dashboard).

---

## 🔗 Dependências externas

Itens de fora do repo que podem bloquear uma ou mais tasks:

- [ ] **Acesso OAuth Slack** (app credentials, scopes para event listener) — bloqueia T02
- [ ] **Acesso OAuth GitLab** (app credentials, scopes para ler MRs) — bloqueia T03
- [ ] **Documentação da GitLab API** (endpoints, rate limits, pagination) — bloqueia T03 (baixo risco — já documentada)
- [ ] **Integração com LLM** (OpenAI, Claude, etc. — escolha de provider e model) — bloqueia T04 (será decidido em Tech Spec)

---

## 🚫 Fora deste plano

Itens da SPEC **conscientemente adiados** para fase 2+:

- **Geração de Changelog (T07)** — motivo: não crítica pro resultado-âncora (reduzir compreensão). Fase 2 (próximo sprint).
- **Histórico + Persistência (T08)** — motivo: suporta visibilidade de Tech Leads, mas pode funcionar com consultas ad-hoc. Dashboard + filtros complexos vêm em Fase 3+.
- **Dashboard com Métricas** — motivo: é Fase 2 do roadmap (depende de T08 estar pronto).
- **Pesquisa Semântica / RAG** — motivo: é Fase 4 (complexo, baixa ROI inicial).
- **Explicação de código (click-to-explain)** — motivo: é Fase 3+ (nice-to-have, não afeta métrica-âncora).
- **Integração com CI/CD** — motivo: fora de escopo (foco é análise de diff, não orquestração de pipeline).
- **Suporte a múltiplas plataformas (GitHub, Azure)** — motivo: scope creep (Slack + GitLab primeiro).

---

## ✅ Pronto para Tech Spec?

- [x] Toda task cita pelo menos uma história/comportamento da SPEC
- [x] Toda task cabe em uma Tech Spec (nenhuma "mega-task")
- [x] Dependências estão explícitas e sem ciclo
- [x] MVP identificado e fecha o resultado-âncora (reduzir compreensão de 10→5 min)
- [x] Zero detalhes técnicos de implementação (stack, schema, endpoint, infra)
- [x] Fora de Escopo da SPEC respeitado
- [x] Dependências externas bloqueadoras listadas (OAuth configs, LLM integration)

---

**Resumo final:**
- **6 tasks no MVP** (T01-T06): fecha resultado-âncora  
- **2 tarefas adiadas** (T07-T08): Fase 2+  
- **2 bloqueadores principais**: OAuth Slack/GitLab (resolver antes de começar)  
- **Próximo passo sugerido**: `/tech-spec plans/codepulse-ai-mvp.md#T01` para detalhar a primeira task.
