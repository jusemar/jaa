# Arquitetura geral, organização do código, segurança, qualidade, Git e trabalho da IA (texto completo)

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

# 4. Arquitetura Geral

Modelo oficial:

- **Monorepo**;
- **Feature-based por domínio**;
- clientes desacoplados do banco;
- API central como fronteira de segurança;
- contratos compartilhados;
- PostgreSQL como fonte de verdade persistente;
- realtime como parte central da arquitetura de mensageria;
- separação entre identidade da conta e identidade que participa de uma conversa.

Estrutura de alto nível:

```text
jaa/
├── apps/
│   ├── mobile/                 # React Native + Expo
│   ├── web/                    # Next.js
│   └── api/                    # API + realtime
│
├── packages/
│   ├── banco/                  # Drizzle, tabelas, relações e migrations
│   ├── contratos/              # Zod, DTOs e eventos compartilhados
│   └── configuracoes/          # configurações TypeScript compartilhadas quando necessário
│
├── CLAUDE.md                   # única fonte de verdade
├── package.json
└── ...
```

Não criar pacotes apenas para preencher essa estrutura. Pacotes devem surgir quando houver necessidade real.

## Aplicativo mobile ÚNICO — DECISÃO ESTRUTURAL

Existe **um único aplicativo mobile: o Jaa** (`apps/mobile`). Não existirão aplicativos separados como "Jaa Cliente", "Jaa Entregador", "Jaa Profissional" ou "Jaa Empresa", nem arquiteturas mobile separadas por "aplicativo".

- o app libera funcionalidades conforme **identidade, permissões e capacidades** decididas pelo servidor;
- a **identidade pessoal** é uma só e acumula capacidades: pessoa comum (conversas, contatos, pedidos, acompanhamento, perfil) + capacidade de **entregador** (vínculo com empresa, seção 7) + **Perfil Profissional** (seção 14). Nenhuma delas é outra conta, outro login ou outro aplicativo;
- a **identidade empresarial** continua SEPARADA da pessoal (seções 7 e 8); recursos empresariais poderão futuramente ser operados dentro do mesmo app Jaa, sem misturar inbox nem dados;
- o **Web** continua especialmente importante para atendimento e administração das empresas.

---

# 5. Stack Oficial

## Linguagem

- TypeScript em modo estrito.

Evitar `any`. Quando o tipo for realmente desconhecido, usar `unknown` e fazer narrowing/validação.


## Web

- Next.js;
- React;
- TypeScript.

O web atenderá usuários pessoais e, principalmente no futuro, operações empresariais em desktop e lojas públicas das empresas.

Antes de implementar ou alterar código específico do Next.js, consultar quando necessário a documentação versionada do pacote instalado em `node_modules/next/dist/docs/`, especialmente em caso de dúvida sobre APIs, convenções ou comportamento da versão atual. A geração automática de `AGENTS.md`/`CLAUDE.md` pelo Next.js fica desativada (`agentRules: false`) para manter este arquivo como única fonte de regras.


## Validação

- Zod;
- toda entrada externa deve ser validada no servidor;
- schemas que fazem parte do contrato cliente-servidor devem viver em `packages/contratos`.

## Estado de servidor no cliente

- TanStack Query para operações HTTP/cache quando fizer sentido;
- eventos realtime não devem ser forçados artificialmente ao modelo de requisição HTTP;
- o estado exibido deve ser reconciliado corretamente entre resposta HTTP, cache local e eventos realtime.

## Gerenciamento do monorepo

Começar simples:

- npm workspaces.

Adicionar Turborepo ou ferramenta semelhante somente quando houver ganho concreto em cache, pipelines ou execução coordenada.

---

# 6. Regra de Ouro: Mobile e Web NÃO acessam o banco

É proibido:

```text
mobile → PostgreSQL
web    → PostgreSQL
```

O fluxo correto é:

```text
Mobile ─┐
        ├──> API ───> PostgreSQL
Web ────┘      │
               └──> Realtime
```

Somente código confiável do servidor pode acessar o banco.

Exceções só podem existir para infraestrutura explicitamente aprovada e com modelo de segurança equivalente.

---


# 9. Arquitetura por Domínio

Cada domínio deve possuir um lugar claro.

Exemplos da fase inicial:

```text
autenticacao
usuarios
identidades
contatos
conversas
mensagens
notificacoes
bloqueios
```

Domínios já existentes da Fase 2: `empresas`, `catalogo`, `produtos` e `pedidos` (criação do pedido na conversa).

Domínios futuros poderão incluir:

```text
pagamentos
entregas
localizacao
publicacoes
profissionais      # Perfil Profissional, serviços, áreas de atuação (seção 14, "Motor Profissional")
territorio         # municípios IBGE e suas malhas
oportunidades
```

Esses domínios futuros não devem ser implementados antes da sua etapa.

---

# 10. Estrutura das Aplicações Cliente

Em `apps/mobile` e `apps/web`, organizar funcionalidades por domínio sempre que a complexidade justificar.

Exemplo:

```text
src/
├── features/
│   └── mensagens/
│       ├── components/
│       ├── hooks/
│       ├── lib/
│       ├── types/
│       └── constants/
│
├── components/
│   └── ui/
│
├── lib/
└── ...
```

Regra prática:

- até poucos arquivos simples: evitar criar hierarquia artificial;
- quando o domínio crescer: agrupar por responsabilidade/assunto;
- não criar pastas vazias por antecipação.

## Componentes

Componentes são UI.

É proibido colocar em componentes:

- acesso direto ao banco;
- autorização sensível;
- regra de negócio central;
- segredos;
- decisões que devam ser impostas pelo servidor.

---

# 11. Estrutura da API

A API também deve ser organizada por domínio.

Exemplo conceitual:

```text
apps/api/src/
├── features/
│   └── mensagens/
│       ├── rotas/
│       ├── eventos/
│       ├── casos-de-uso/
│       ├── repositorios/
│       ├── lib/
│       └── types/
│
├── plugins/
├── lib/
└── servidor.ts
```

Responsabilidades:

- `rotas/` → entrada HTTP;
- `eventos/` → entrada/saída realtime;
- `casos-de-uso/` → coordenação de operações do domínio;
- `repositorios/` → persistência/acesso aos dados daquele domínio;
- `lib/` → regras puras e utilitários específicos;
- `types/` → tipos internos não pertencentes ao contrato público.

Não criar `services/` genérico como depósito de lógica sem responsabilidade definida.

Handlers HTTP e handlers realtime devem ser finos: validar, autorizar, chamar o caso de uso e devolver resultado.

---

# 12. Contratos Compartilhados

`packages/contratos` representa a linguagem compartilhada entre API, mobile e web.

Pode conter:

- schemas Zod;
- payloads HTTP;
- respostas públicas;
- enums públicos;
- eventos realtime;
- payloads de eventos;
- tipos inferidos dos schemas.

Exemplo:

```text
packages/contratos/src/
├── autenticacao/
├── usuarios/
├── conversas/
└── mensagens/
```

Não colocar em `contratos`:

- código de banco;
- segredos;
- implementação de servidor;
- componentes React;
- regra de autorização;
- lógica que permita ao cliente decidir algo que pertence ao servidor.

Sempre que possível, definir o schema Zod como fonte e inferir o tipo TypeScript dele, evitando duplicação manual.

## Imports de `@jaa/contratos`

O pacote é consumido como código-fonte TypeScript, sem etapa de build (`exports` aponta para `src/index.ts`).

- imports relativos internos usam extensão `.ts` explícita (ex.: `./erros.ts`);
- o próprio pacote e seus consumidores (API e web) usam `allowImportingTsExtensions` com `noEmit`;
- motivo: é a forma resolvida por tsx (API), Turbopack (web) e `tsc`; imports `.js` apontando para arquivos `.ts` não são resolvidos pelo Turbopack.

---


# 20. Segurança

Regras obrigatórias:

- nunca confiar no frontend;
- autenticação não substitui autorização;
- validar autorização em operações sensíveis;
- validar payloads externos;
- limitar abuso/rate limit em endpoints críticos;
- proteger conexão realtime;
- validar participação antes de permitir ler/enviar mensagens;
- não expor segredos em variáveis públicas;
- não registrar senha, token, cookie de sessão ou segredo em logs;
- não devolver dados pessoais sem necessidade;
- bloquear acesso entre organizações quando a fase empresarial existir;
- armazenar tokens sensíveis de mobile em mecanismo seguro apropriado;
- revisar uploads antes de habilitá-los.

Contatos não são regra de autorização.

Uma pessoa poderá iniciar conversa com alguém que ainda não está nos seus contatos, conforme as regras de privacidade/anti-spam definidas pelo produto.

---

# 21. Proteção Contra Spam e Abuso

Como o Jaa permitirá comunicação entre pessoas e empresas, a arquitetura deve permitir futuramente:

- solicitação de mensagem;
- bloquear usuário/identidade;
- denunciar;
- limites de envio;
- controles para mensagens comerciais não solicitadas;
- moderação.

Não usar "estar salvo nos contatos" como única proteção contra abuso.

---

# 22. Performance e Escalabilidade

Aplicar escalabilidade com pragmatismo.

Obrigatório quando aplicável:

- paginação;
- índices;
- evitar N+1;
- consultas selecionando apenas campos necessários;
- não carregar histórico inteiro de chat;
- evitar payloads realtime gigantes;
- evitar estado global sem necessidade;
- medir antes de otimizações complexas.

Não introduzir microsserviços, filas, Redis, Kubernetes ou sharding apenas porque o sistema poderá crescer.

Começar com arquitetura modular que permita extrair infraestrutura quando houver necessidade real.

Ao escalar realtime horizontalmente, introduzir o mecanismo de coordenação/adapter necessário sem alterar as regras de domínio.

---


# 24. Observabilidade

A API deve evoluir com:

- logs estruturados;
- IDs de correlação quando necessário;
- registro de erros;
- métricas importantes;
- monitoramento do realtime.

Logs devem ajudar investigação sem expor conteúdo sensível desnecessariamente.

Nunca usar conteúdo privado de conversa como log comum de depuração em produção.

---

# 25. Testes

Toda alteração relevante deve possuir validação proporcional ao risco.

Preferir:

- testes unitários para regras puras;
- testes de integração para banco/API;
- testes de contrato para payloads importantes;
- testes de realtime para envio, confirmação e reconexão;
- testes E2E para fluxos críticos.

Antes de concluir uma tarefa, executar os comandos existentes aplicáveis:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

Somente executar scripts que realmente existam no projeto.

Testes que gravam no banco: `npm test` da API e de `@jaa/banco` já rodam no banco descartável; nunca usar o banco normal de desenvolvimento (seção 5, "Requisitos do banco").

Para mudanças restritas a um workspace, preferir validar o workspace afetado quando isso for suficiente.

Não afirmar que algo foi testado se não foi executado.

## Contas de teste no ambiente local (2026-12-08)

Regra curta no `CLAUDE.md` (seção 9). Vale **só para contas fictícias no banco LOCAL** de desenvolvimento: nunca em produção (Neon) e nunca para alterar a senha de um usuário real.

- **Senha padrão `123456`** para todo usuário de teste (o mínimo do Jaaa é 6, `SENHA_TAMANHO_MINIMO`). Defina pelo fluxo do próprio app, não escrevendo no banco: com a sessão da conta, `POST /conta/senha { "senha": "123456" }`. Isso só define a PRIMEIRA senha; para trocar, o app exige a atual.
- **API local sem envios reais**: suba com `NODE_ENV=development OTP_ENTREGA=desenvolvimento OTP_EMAIL_ENTREGA=desenvolvimento PUSH_ENTREGA=desativado` (é o que `npm run mobile:iniciar` faz). O `apps/api/.env` local pode apontar para SMS/e-mail reais. Com OTP de desenvolvimento, o código sai no log da API (`[SOMENTE DESENVOLVIMENTO]`).
  - Antes de mandar um pedido de código, confira quem atende a porta 3333: um `tsx watch` esquecido reinicia a API sozinho, com o `.env` padrão.
- Use números de celular fictícios e nomes que deixem claro que é teste.
- **Ao concluir a tarefa**, informar de cada conta criada:
  - nome, @usuário, telefone, e-mail (se houver) e senha `123456`;
  - empresa vinculada, perfil e permissões;
  - finalidade e caminho na interface para testar.

---

# 26. Qualidade do Código

O código deve ser:

- simples;
- legível;
- tipado;
- modular;
- testável;
- fácil de substituir;
- sem duplicação desnecessária.

## Comentários

Não comentar cada linha.

Comentários devem explicar principalmente:

- por que uma decisão não óbvia existe;
- regra de negócio importante;
- limitação externa;
- cuidado de segurança;
- workaround temporário.

Preferir nomes claros a comentários que apenas repetem o código.

## Tamanho

Não existe limite rígido universal de linhas por arquivo.

Quando um arquivo acumular responsabilidades diferentes, dividir por responsabilidade real.

Evitar arquivos gigantes, mas também evitar fragmentação artificial.

---

# 27. Dependências

Antes de adicionar biblioteca:

1. verificar se o projeto já possui solução equivalente;
2. avaliar manutenção e maturidade;
3. preferir biblioteca consolidada;
4. evitar dependência para tarefa trivial;
5. confirmar compatibilidade com versões atuais do projeto.

Não duplicar bibliotecas com a mesma finalidade sem justificativa.

Não atualizar dependências importantes de forma ampla durante uma tarefa não relacionada.

---

# 28. Variáveis de Ambiente

- manter `.env.example` atualizado;
- nunca versionar segredos;
- separar variáveis públicas e privadas;
- mobile e web nunca recebem credenciais de banco;
- segredos de servidor ficam somente no ambiente de servidor.

Não criar nomes reais de credenciais fictícias em documentação que possam ser confundidos com segredo válido.

---

# 29. Git e Alterações Existentes

## Gatilhos de publicação do monorepo

O repositório `jusemar/jaa` usa a branch `main` para publicar a Web na Vercel e a API no Railway. Os deploys automáticos respeitam dependências e caminhos distintos.

**Railway.** O serviço `api` em `jaaa-producao` parte da raiz do monorepo, usa Railpack e inicia com `npm start -w @jaa/api`. Em **Settings → Build → Watch Paths**, os padrões são relativos à raiz do repositório.

```gitignore
/apps/api/**
/apps/*/package.json
/packages/**
/package.json
/package-lock.json
/npm-shrinkwrap.json
/.npmrc
/tsconfig*.json
/.nvmrc
/.node-version
/.tool-versions
/.mise.toml
/mise.toml
/Dockerfile*
/.dockerignore
/docker-compose*
/compose*.yaml
/compose*.yml
/Procfile
/railpack.*
/railway.*
/nixpacks.*
/.github/workflows/**
/scripts/**
```

`/packages/**` cobre os pacotes compartilhados, incluindo `@jaa/banco`, suas migrations e `@jaa/contratos`. Os manifests de workspace e o lockfile entram porque a instalação parte da raiz. Alterações de código, imagens e copy em `apps/web` não acionam a API quando o push só contém caminhos fora dessa lista. A publicação por Git não aplica migrations. O procedimento de migrations continua separado. [Watch Paths do Railway](https://docs.railway.com/builds/build-configuration#configure-watch-paths)

**Vercel.** O projeto `jaaa` usa `apps/web` como Root Directory, inclui fontes externas à pasta para resolver os pacotes compartilhados e mantém habilitado o filtro nativo de projetos não afetados. Mudanças em `apps/web`, nas dependências da Web ou em arquivos globais considerados relevantes pela Vercel podem acionar seu deploy. [Monorepos na Vercel](https://vercel.com/docs/monorepos#skipping-unaffected-projects)

Ao adicionar um pacote, script de publicação ou arquivo de configuração fora dos caminhos monitorados, revise os gatilhos antes de depender do deploy automático. Para uma entrega só de Web, confira o diff em relação à `main` remota e compare o deploy ativo da API antes e depois do push. Verifique também `https://api.jaaa.com.br/health` e o deploy de produção na Vercel.


Agentes devem:

- verificar o estado do Git antes de alterações relevantes;
- preservar alterações não relacionadas do usuário;
- nunca executar `git reset --hard`, limpeza destrutiva ou equivalente sem autorização;
- não sobrescrever trabalho paralelo;
- não incluir arquivos não relacionados em uma alteração;
- informar ao final os arquivos alterados/criados.

Commit, push, merge, rebase ou mudança de branch só devem ocorrer quando fizerem parte da tarefa solicitada ou estiverem explicitamente autorizados.

---

# 30. Regras de Trabalho da IA / Codex

Antes de codificar:

1. ler `CLAUDE.md`;
2. identificar a fase atual;
3. inspecionar a estrutura real do projeto;
4. verificar implementações existentes relacionadas;
5. respeitar contratos e padrões já adotados.

## Autonomia

A IA pode, sem pedir autorização a cada passo:

- ler arquivos;
- pesquisar referências técnicas;
- executar lint;
- executar typecheck;
- executar testes;
- executar build;
- investigar logs;
- corrigir erros diretamente relacionados à tarefa;
- usar navegador/headless para validar interface quando disponível.

## Deve pedir autorização ou parar antes de:

- apagar dados reais;
- executar migration destrutiva em produção;
- mexer em credenciais reais;
- efetuar pagamento/cobrança;
- publicar/deployar em produção sem solicitação;
- escolher entre decisões de negócio materialmente diferentes sem definição do usuário.

## Alterações grandes

Antes de alteração grande, explicar brevemente:

- objetivo;
- abordagem;
- partes afetadas.

Depois executar sem interromper o usuário com confirmações técnicas repetitivas.

## Ao finalizar

Informar:

- o que foi feito;
- arquivos criados/alterados;
- testes executados;
- resultado dos testes;
- pendências reais, se existirem.

---

# 31. Proibições Absolutas

É proibido:

- acessar PostgreSQL diretamente pelo mobile;
- acessar PostgreSQL diretamente pelo frontend web;
- colocar segredo no cliente;
- confiar no cliente para autorização;
- misturar regra crítica de negócio em componente visual;
- criar domínio duplicado em locais diferentes;
- usar `any` por conveniência;
- criar arquitetura futura inteira antecipadamente;
- criar microsserviços sem necessidade;
- criar um banco por empresa;
- acoplar regra de negócio à biblioteca de realtime;
- considerar mensagem enviada apenas porque apareceu na UI;
- perder idempotência em reenvios;
- esconder erro de TypeScript com cast inseguro sem justificativa;
- modificar migration aplicada em produção como se nunca tivesse existido;
- fazer mudança destrutiva sem autorização;
- inventar abstrações genéricas sem caso de uso real;
- adicionar dependências desnecessárias;
- tratar contatos como autorização para conversar;
- permitir que funcionário empresarial veja conversa pessoal do proprietário;
- implementar catálogo, pedidos, feed ou rastreamento durante a fase atual apenas por estarem no roadmap.

---


# 33. Atualização deste Arquivo

`CLAUDE.md` é um documento vivo, mas não pode ser alterado silenciosamente para justificar uma implementação.

Mudanças arquiteturais relevantes devem:

1. possuir motivo concreto;
2. considerar impacto em mobile, web e API;
3. evitar quebrar código existente sem necessidade;
4. ser registradas neste arquivo quando aprovadas.

Código deve seguir o `CLAUDE.md`, e não o contrário.

---

# 34. Regra Final

Antes de qualquer implementação, pergunte internamente:

1. Isso pertence à fase atual?
2. Qual domínio é responsável?
3. Essa lógica pertence ao cliente ou ao servidor?
4. Mobile e web poderão consumir o mesmo contrato?
5. Existe risco de acoplamento que dificultará empresas, pedidos ou realtime depois?
6. Estou resolvendo uma necessidade real ou criando arquitetura prematuramente?
7. A solução continua simples de entender e testar?

A prioridade do Jaa é:

> **confiabilidade da comunicação primeiro, evolução sem reescrita desnecessária depois.**

Na fase atual:

> **faça o mensageiro funcionar muito bem antes de transformá-lo em plataforma de comércio e rede social.**

## Diretório único de desenvolvimento (2026-12-02)

Decisão do proprietário: o **único** diretório de desenvolvimento do Jaaa é `/home/junior/jaa`.

- **Proibido sem autorização expressa do proprietário**: pastas paralelas de desenvolvimento, clones, worktrees e branches temporárias. "Necessidade técnica" não basta: é preciso o pedido ou a autorização dele.
- **Permitido**: usar sessões diferentes do Claude Code para separar assuntos e tarefas — todas trabalhando no mesmo diretório. Antes de alterar, conferir se outra sessão está mexendo nos mesmos arquivos e não fazer operações concorrentes.
- **Origem**: a Compra Rápida foi desenvolvida numa worktree paralela (`/home/junior/jaa-compra-rapida`, branch `feature/compra-rapida`) sem aprovação; foi consolidada, integrada ao principal e removida em 2026-12-02.

## Recursos temporários: não acumular (2026-12-01)

Decisão do proprietário, valendo para todas as tarefas (complementada pela seção anterior):

- **Não criar** branches ou worktrees novas sem autorização expressa do proprietário (ver "Diretório único"). Desenvolver no diretório principal.
- **Ao integrar e validar** uma tarefa, levantar o que ficou temporário (branches, worktrees, bancos, arquivos usados só em testes) e remover o que deixou de ser necessário.
- **Branch**: só depois de comprovar que todas as alterações dela estão no destino (`git branch --merged` / `git branch -d`); nunca exclusão forçada (`-D`).
- **Worktree**: nunca excluir uma que tenha alterações não consolidadas.
- **Banco, arquivo ou ambiente**: não excluir sem confirmar a finalidade e que não guarda dados necessários.
- **Preservar** branches permanentes (ex.: `main`, `release/*`) e tudo o que o projeto precisa para funcionar.
- **Banco descartável dos testes** (`com-banco-teste`) é criado e apagado pelo próprio script: não conta como acúmulo.
