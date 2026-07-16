# SPEC: CodePulse AI — MVP

> Uma plataforma IA que monitora Pull Requests no Slack, busca contexto no GitLab e entrega análise inteligente para cada desenvolvedor, de forma automática e personalizada.

---

## 🎯 Problema

Quando um desenvolvedor publica um Pull Request em um canal do Slack, a equipe apenas vê o link — ninguém lê de verdade o que mudou, por quê ou qual é o impacto.

**Isso gera:**
- Reviewers gastam 10+ minutos entendendo o contexto antes de revisar
- Mudanças críticas (segurança, performance) passam despercebidas  
- Conhecimento técnico importante morre com o autor
- Onboarding de novos devs é mais lento (ninguém sabe o histórico das decisões)

**Quem sente essa dor:**
- **Desenvolvedores revisores**: perdem tempo entendendo contexto
- **Tech Leads / Engineering Managers**: não têm visibilidade clara sobre arquitetura e decisões técnicas
- **Equipes inteiras**: conhecimento disperso, sem rastreabilidade

---

## 🏁 Resultado Esperado

**Métrica-âncora:** reduzir tempo médio de compreensão de um PR de **10 minutos → 5 minutos**

Saberemos que funcionou quando:
- Um revisor recebe análise de um PR e consegue começar a revisar em < 2 minutos (não 10)
- Tech Leads conseguem consultar histórico de decisões técnicas sem perguntar ao time
- Novos devs entendem por que uma feature foi implementada de certo jeito (changelog + explicação)

---

## 👤 Histórias de Usuário

### Desenvolvedor Revisor

**Como** desenvolvedor revisor  
**Quero** receber um resumo automático quando um PR é publicado no Slack  
**Para** entender rapidamente o contexto e começar a revisar sem perguntar ao autor

**Critérios de Aceite:**
```gherkin
Dado que um novo MR foi publicado em um canal do Slack
Quando o CodePulse AI detecta a URL do merge request
Então o revisor recebe um DM com:
  - Objetivo do PR (1-2 frases)
  - Tecnologias envolvidas
  - Arquivo principais modificados
  - Resumo técnico
E tudo chega em < 30 segundos

Dado que o PR contém um alerta de segurança (ex: SQL Injection)
Quando o resumo é enviado
Então o alerta aparece destacado no topo
E o nível de risco está explícito (🟢 Baixo / 🟡 Médio / 🔴 Alto)

Dado que há falha na busca do PR no GitLab
Quando o CodePulse tenta processar
Então ele tenta novamente em segundo plano
E notifica o revisor apenas se falhar 2 vezes

Dado que o revisor recebe o resumo
Quando clica em "Explicar este trecho" (em um futuro)
Então pode pedir detalhes técnicos sem entrar no Git
```

### Tech Lead / Engineering Manager

**Como** Tech Lead  
**Quero** saber que decisões arquiteturais estão sendo tomadas no meu time  
**Para** manter visibilidade técnica e documentação viva

**Critérios de Aceite:**
```gherkin
Dado que um PR introduz um padrão novo (ex: Observer, Factory, etc.)
Quando o resumo é gerado
Então "Conceitos" aparecem explícitos no resumo

Dado que quero consultar "quais PRs implementaram caching"
Quando uso a busca semântica (Fase 4)
Então encontro histórico completo

Dado que um novo dev entra na equipe
Quando consulta o histórico de PRs por tecnologia
Então entende a evolução do projeto sem perguntar
```

### Desenvolvedor Autor (caso de borda)

**Como** desenvolvedor que publicou um PR  
**Quero** saber que meu PR foi processado com sucesso  
**Para** confiar que a equipe tem contexto completo

**Critérios de Aceite:**
```gherkin
Dado que meu PR foi publicado e processado
Quando quero verificar se foi analisado
Então uma reação ✅ no Slack confirma sucesso

Dado que o PR é muito grande (> 500 linhas de diff)
Quando CodePulse processa
Então gera resumo mesmo assim
E avisa que "grande volume de mudanças"

Dado que o PR não tem descrição no GitLab
Quando CodePulse processa
Então infere objetivo do código
E marca como "Descrição inferred from code"
```

---

## 🧩 Comportamentos Esperados

### 1. Monitoramento Slack + Detecção MR

**O que permite:** a aplicação escuta mensagens do Slack e identifica automaticamente links de Merge Requests  
**Por que importa:** tudo é acionado de forma reativa, sem ação manual do usuário  

**Critérios de Aceite:**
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
E tenta novamente (retry automático)
```

### 2. Busca de Contexto no GitLab

**O que permite:** acesso aos metadados completos do PR (título, descrição, commits, diff, arquivos)  
**Por que importa:** alimenta toda análise IA que vem depois  

**Critérios de Aceite:**
```gherkin
Dado que CodePulse obtém um MR do GitLab
Então coleta:
  - Título e descrição
  - Autor e data
  - Branch origem e destino
  - Lista de commits
  - Diff completo
  - Arquivos modificados

Dado que há 200 commits no PR
Quando busca no GitLab
Então obtém todos (sem paginação truncada)

Dado que CodePulse não tem acesso (permissão)
Quando tenta buscar
Então notifica o usuário
E sugere configurar token de acesso
```

### 3. Resumo Inteligente (IA)

**O que permite:** gerar resumo estruturado de objetivo, tecnologias, conceitos, arquivos principais e impacto  
**Por que importa:** resolver a dor central: entender rapidamente do que se trata o PR  

**Critérios de Aceite:**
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

Dado que o PR toca em autenticação
Quando gera resumo
Então marca como potencialmente crítico
E sugere revisão extra
```

### 4. Alertas de Risco (IA)

**O que permite:** detectar automaticamente problemas comuns (N+1, SQL Injection, code duplicado, etc.)  
**Por que importa:** reviewers não deixam passar riscos despercebidos  

**Critérios de Aceite:**
```gherkin
Dado que CodePulse analisa o diff
Quando detecta padrão perigoso (N+1, XSS, etc.)
Então cria alerta com:
  - Tipo do risco (Performance, Segurança, Arquitetura, etc.)
  - Nível (🟢 Baixo / 🟡 Médio / 🔴 Alto)
  - Localização no código
  - Sugestão de fix

Dado que há 3+ linhas idênticas em files diferentes
Quando analisa
Então alerta: "código duplicado"

Dado que há migration que faz DROP COLUMN
Quando analisa
Então alerta: "🔴 Alto - Risco de perda de dados"
```

### 5. Sugestão de Casos de Teste

**O que permite:** gerar lista de cenários de teste baseado nas mudanças  
**Por que importa:** diminui trabalho manual e garante cobertura  

**Critérios de Aceite:**
```gherkin
Dado que PR modifica paginação
Quando CodePulse sugere testes
Então inclui:
  - Testar primeira página
  - Testar última página
  - Testar filtro vazio
  - Testar página inválida
  - Testar cache expirado

Dado que teste já é óbvio
Quando sugere
Então não repete (evita ruído)
```

### 6. Geração de Changelog

**O que permite:** estruturar mudanças em categorias (Features, Fixes, Performance, Refactor)  
**Por que importa:** documenta evolução de forma consistente  

**Critérios de Aceite:**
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

Dado que PR é tiny
Quando gera changelog
Então pode ter apenas 1 categoria
```

### 7. Entrega de Resultado

**O que permite:** enviar análise completa para o usuário via DM Slack  
**Por que importa:** é where the value lands — sem notificação, ninguém vê  

**Critérios de Aceite:**
```gherkin
Dado que análise está pronta
Quando CodePulse envia DM
Então aparece:
  - Um thread organizado
  - Resumo no primeiro post
  - Alertas destacados
  - Changelog e sugestões em seções
  - Link para dashboard (Fase 2)

Dado que autor publicou o PR
Quando resumo é enviado
Então uma reação ✅ confirma no Slack

Dado que falha na entrega
Quando tenta DM
Então registra erro
E tenta novamente (retry automático)
```

---

## ✨ Experiência

### Jornada Principal (Fluxo Feliz)

1. **Dev publica MR no Slack** → link aparece no canal
2. **CodePulse detecta** (< 5s) → extrai URL do GitLab
3. **Busca contexto** → título, descrição, diff, commits
4. **Processa com IA** → gera resumo, alertas, testes, changelog (< 30s)
5. **Envia DM ao revisor** → thread organizada com toda análise
6. **Reação ✅ no Slack** → confirma sucesso

**Tempo total**: < 60 segundos de detecção até notificação

### Estados da Interface

- **Processando**: thread no Slack com "🕐 Analisando PR..." (enquanto aguarda)
- **Sucesso**: DM com resumo completo + reação ✅ no Slack
- **Falha (retry)**: silencioso em 1ª tentativa, notifica em 2ª falha ("Não consegui processar MR #123, tente novamente")
- **Erro de permissão**: DM: "Preciso de token GitLab. Configure em: [link]"

### Princípios Inegociáveis

1. **Transparência**: dev sempre sabe o status do PR (sucesso ou falha)
2. **Rapidez**: resumo chega em < 60s (não faz dev esperar)
3. **Zero ruído**: se falha, tenta silenciosamente antes de avisar
4. **Contexto claro**: nenhuma análise vaga ("melhore isso") — seja específico
5. **Ação óbvia**: um revisor lê o resumo e logo sabe por onde começar

### Acessibilidade Mínima

- Resumo deve ser legível em mobile (DM no Slack)
- Nenhum conteúdo é imagem pura (copy-pasteable)
- Alertas usam cores + símbolos + texto (não só cor)
- Links são sempre clicáveis

---

## 🧭 Premissas e Restrições de Negócio

### Restrições Conhecidas

- **Sem acesso admin**: apenas OAuth público no Slack e GitLab (não há webhooks privados)
- **Retry automático**: falhas transitórias são retentadas sem avisar (ideal 2 tentativas)
- **Sem armazenamento de tokens do user**: cada usuário autoriza seu próprio acesso (segurança)

### Regras Não Negociáveis

- Nunca armazenar dados sensíveis de PRs sem encriptação (compliance)
- Análise deve ser realtime (< 60s) para valer como automática
- Devs precisam confiar que erros serão retentados, não deixados pendurados

---

## 🚫 Fora de Escopo (MVP)

### Fase 2 (Dashboard + Métricas)
- Visualização de PRs em dashboard
- Gráficos de PRs por semana / projeto / tech
- Ranking de projetos mais ativos

### Fase 3+ (Inteligência Avançada)
- Explicação de código (click-to-explain)
- Pesquisa semântica (RAG) de PRs históricos
- Recomendação de revisores baseada em expertise
- Áreas de interesse personalizadas

### Não faz parte (complexidade alta, baixo ROI)
- Integração com ferramentas de CI/CD (GitHub Actions, GitLab CI) — foco é análise de diff
- Modificação automática de PRs ou merge automático — muito risco
- Suporte a múltiplas plataformas além Slack/GitLab (GitHub, Azure Repos) — scope creep

---

## ✅ Pronto para virar plano?

- [x] Problema descrito com persona concreta e dor observável
- [x] Métrica-âncora definida (10min → 5min)
- [x] Histórias de usuário têm critérios Gherkin testáveis
- [x] Estados de erro e retry mapeados
- [x] Fora de escopo explícito (Fases 2-4 bem definidas)
- [x] Zero menções a stack, framework ou schema
- [x] Um engenheiro consegue começar a Tech Spec sem perguntar "o que é isso?"

---

**Resumo:**
- **Problema**: reviewers gastam 10+ min entendendo contexto de um PR
- **Métrica**: reduzir para 5 minutos
- **Solução**: IA que resume automaticamente PR em DM, com alertas de risco
- **Público**: devs revisores + tech leads (documentação)
- **MVP**: resumo + alertas + changelog + sugestão de testes
- **Próximo**: dashboard (Fase 2) + pesquisa semântica (Fase 4)

**Próximo passo sugerido:** `/plan specs/codepulse-ai-mvp.md` para quebrar em tasks.
