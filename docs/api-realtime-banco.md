# API, realtime e banco de dados

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

## API

- Node.js;
- TypeScript;
- API dedicada e independente do Next.js;
- HTTP para operações apropriadas;
- conexão realtime para mensageria.

A API é compartilhada por mobile e web.

Execução: `npm run dev -w @jaa/api` (watch, local) e `npm start -w @jaa/api` (processo persistente para hospedagem, sem watch; TypeScript executado por `tsx`, sem etapa de build, porque os pacotes do monorepo são consumidos como código-fonte). Porta em `PORT` (padrão 3333). Healthcheck: `GET /health` → `{ "status": "ok" }`. Migrations nunca rodam na subida da API: são aplicadas explicitamente (`npm run banco:migrar` com a `DATABASE_URL` do alvo; alvo remoto exige também `JAA_CONFIRMAR_BANCO_REMOTO=PRODUCTION`).

DEVELOPMENT é LOCAL: API e PostgreSQL rodam no PC de desenvolvimento e o celular acessa pela mesma rede Wi-Fi (Metro na 8081 e API na 3333, pelo IP do PC na rede). Rotina: `npm run mobile:iniciar` / `mobile:parar` (`apps/mobile/scripts/ambiente-local.sh`; atalhos locais `jaa-mobile` e `jaa-mobile-stop`) detecta os IPs do Windows e do WSL, corrige o encaminhamento de portas só quando mudou (UAC), sobe a API e o Metro sem URL fixa (a API é o host de onde o Metro serviu o app) e grava os registros em `~/.cache/jaa`; não roda migrations, não usa USB/adb. Não existe API nem banco públicos de Development. PRODUÇÃO já está no ar (API em `https://api.jaaa.com.br`, Web em `https://jaaa.com.br`, banco no Neon), totalmente separada do ambiente local; a API aceita `PROXIES_CONFIAVEIS` (número de proxies reversos na frente dela: o Fastify lê o IP real só do trecho confiável de `X-Forwarded-For`, nunca `trustProxy: true`; local não define) e deve rodar em UMA instância enquanto presença/digitando ficarem em memória.

## Realtime

Para a primeira arquitetura de mensageria, preferir uma solução madura baseada em WebSocket com suporte a:

- reconexão;
- acknowledgements;
- rooms/canais;
- autenticação da conexão;
- eventos tipados;
- recuperação após perda temporária da rede.

O transporte realtime deve ficar encapsulado para que a regra de negócio não dependa diretamente da biblioteca escolhida.

A escolha inicial preferencial é **Socket.IO**, desde que validada no momento da instalação.

### Estado atual: conexão autenticada

Socket.IO integrado à API e ao web, **autenticado no handshake pela sessão Better Auth**:

- o servidor valida a sessão e deriva `usuarioId`, `identidadePessoalId` e `sessaoId`; o cliente nunca determina esses IDs;
- a conexão age como UMA identidade: a pessoal, ou a pedida em `auth.identidadeId` **se** a conta puder operá-la (seção 7, "Conversas com empresa"). Trocar de identidade no cliente = reconectar;
- sem sessão válida → `NAO_AUTENTICADO`; sessão válida sem identidade pessoal → `CADASTRO_INCOMPLETO`; identidade pedida não operável → `IDENTIDADE_NAO_AUTORIZADA` (recusa, nunca rebaixa para a pessoal em silêncio);
- cada socket fica associado à sessão específica que o autenticou;
- logout ou revogação da sessão desconecta imediatamente os sockets daquela sessão, sem derrubar outras sessões do mesmo usuário;
- cada reconexão passa novamente pela autenticação;
- o web envia o cookie da sessão Better Auth com `withCredentials`;
- o realtime do Expo deverá enviar a mesma sessão oficial do Better Auth, sem token paralelo.

Salas técnicas definidas somente pelo servidor (o cliente não entra em salas; `realtime/salas.ts`): `sessao:<id>` para encerrar conexões de uma sessão, `identidade:<id>` para entregar eventos a todas as conexões de uma identidade, `presenca:<id>` e `conversa:<id>` para entregar atividade efêmera a conexões **já autorizadas** (seção 14). Salas são só meio de entrega: nunca substituem a autorização de domínio.

Divisão HTTP × Socket.IO:

- dados persistentes e comandos de negócio (enviar, confirmar recebimento, confirmar leitura) → **HTTP autenticado**;
- estado/atividade **efêmera** (presença, digitando) → **Socket.IO**, com acknowledgement e payload validado por Zod; nada disso é persistido.

Eventos servidor → cliente: `mensagem:nova`, `mensagem:atualizada`, `mensagem:excluida-para-mim`, `mensagens:entregues`, `mensagens:lidas`, `conversa:nao-lidas`, `notificacao:nova-mensagem` (todos sempre após o commit), `presenca:atualizada` e `digitando:atualizado`. Cliente → servidor: `conversa:observar`, `conversa:deixar-de-observar`, `digitando:informar`. Contratos em `@jaa/contratos` (`realtime/eventos.ts`, `realtime/atividade-conversa.ts`).

Pendências do realtime:

- tratar a expiração natural da sessão com socket aberto quando surgirem eventos sensíveis;
- múltiplas instâncias da API exigirão adapter compartilhado do Socket.IO **e** coordenação distribuída de presença e digitando: os registros atuais são em memória de uma instância (interfaces `RegistroPresenca`/`RegistroDigitando` permitem trocar a implementação sem mudar handlers) (seção 22);
- avaliar rate limit/proteção específica do handshake conforme a escala;
- validar o envio da sessão no Socket.IO do React Native/Expo quando o realtime mobile for implementado.

### Rotinas periódicas e o banco dormindo (Neon)

O Neon (plano Free) suspende o compute depois de 5 min SEM consulta (`suspend_timeout_seconds = 0` = padrão do plano, 300 s; no Free não dá para mudar) e a cota é medida em CU-horas de compute ACORDADO (100/mês = 400 h a 0,25 CU). Até 25/11/2026 as rotinas da API consultavam o banco a cada 15 s (despacho) e 60 s (lembretes) mesmo sem ninguém usando o Jaaa: o compute nunca suspendia e a cota acabou no dia 17.

Regra (`lib/rotina-sob-demanda.ts`): **nenhuma rotina periódica consulta o banco sem motivo**. Uma volta só roda se houve requisição HTTP desde o início da volta anterior (atividade registrada no `onRequest` e no `onSend`, fora `/health`, `/saude` e `OPTIONS`; `onSend` e não `onResponse`, porque com o cliente desistindo no meio — rede móvel — o handler termina e commita mas o `onResponse` não dispara; o Socket.IO não conta: presença e "digitando" vivem em memória e nenhum evento de socket cria trabalho para as rotinas) ou se chegou o próximo vencimento que a própria volta leu do banco:

| Rotina | Intervalo | Sem atividade, volta quando |
|---|---|---|
| despacho (`rotina-despacho.ts`) | 15 s | há alguém `na_base` (presença vence pelo relógio) → 15 s; senão no menor `prazo_formacao_em` de saída `em_formacao`; senão só com novo comando |
| lembretes (`rotina-lembretes.ts`) | 60 s | no próximo `inicio − minutos` de lembrete futuro (`proximoMomentoDeLembrete`); sem nenhum, só com novo comando |
| visitantes (`rotina-visitantes.ts`) | 60 s | no vencimento mais próximo (24 h sem atividade, ou conta anônima órfã) |
| retenção da central (`rotina-retencao-notificacoes.ts`) | 10 min (só confere o prazo; **não reage a atividade**, `reageAAtividade: false`) | na subida e uma vez a cada 24 h (a gravação já mantém 20 por destinatário; a lista já esconde o vencido) |

A volta disparada por atividade cai no tique SEGUINTE: rotina com intervalo longo acordaria o banco de novo depois do último uso (medido: visitantes e retenção a 10 min reabriam conexões 10 min depois do último uso, com o Neon já podendo dormir após 5). Por isso toda rotina que reage a atividade tem intervalo ≤ 60 s, e a que não precisa reagir declara `reageAAtividade: false`.

Falha numa volta (`ehBancoInalcancavel` em `lib/erro-seguro.ts` decide): banco INALCANÇÁVEL (rede, banco fora, Neon sem cota, conexão derrubada) → tenta no intervalo normal, porque nada roda no banco e é o que faz um lembrete vencido durante a queda sair logo que ele volta, dentro da tolerância (¼ da antecedência: 15 min no de 60); o log registra só a 1ª, 2ª, 4ª, 8ª… falha seguida. Consulta com ERRO e o banco respondendo (bug) → com atividade, intervalo normal; sem atividade, espera 1, 2, 4… intervalos (teto `ESPERA_MAXIMA_APOS_FALHA_MS`, 15 min), para um erro persistente não manter o Neon acordado. Erros de rotina e respostas 5xx vão ao log por `descreverErroSeguro` (`lib/erro-seguro.ts`): a mensagem de falha do Drizzle traz o SQL e os PARÂMETROS (telefone, nome, token de sessão), então só a causa do driver é registrada; o cliente recebe `500 "Erro interno."` (`setErrorHandler` em `aplicacao.ts`; 4xx inalterados). Com o banco fora, `/health` segue 200 (a hospedagem não reinicia a API à toa) e a API sobe mesmo sem banco.

Vale porque a API roda em UMA instância e todo trabalho dessas rotinas nasce de um comando HTTP dela; com várias instâncias, rever. Toda rotina nova segue o mesmo padrão. O pool (`@jaa/banco`, `conexao.ts`) fecha conexão ociosa em 30 s, desiste de conectar em 15 s (o padrão do `pg` era esperar para sempre) e ignora erro de conexão ociosa (antes, o banco encerrando uma conexão parada derrubava o processo). Clientes: polling de tela (30 s) só com a tela à vista, Web e Mobile.

Teste prolongado (fora da suíte padrão): `npm run test:prolongado -w @jaa/api` (`JAA_PROLONGADO_MINUTOS`, padrão 10) — carga de conexões/mensagens/reconexões medindo heap depois de GC, e depois inatividade exigindo o pool vazio.

### Proteções contra produção no PC

- A API com `NODE_ENV` diferente de `production` **não sobe** com `DATABASE_URL` em host remoto (`exigirBancoLocalForaDeProducao`); exceção consciente: `JAA_PERMITIR_BANCO_REMOTO=1` na linha de comando. Na Railway a guarda não se aplica.
- `drizzle-kit` com comando que conecta (`migrate`, `push`, `studio`...) em host remoto exige `JAA_CONFIRMAR_BANCO_REMOTO=PRODUCTION` na linha de comando (`packages/banco/drizzle.config.ts`). `generate` e `check` não conectam e não pedem.
- Testes: só no banco descartável (abaixo). Os scripts `test*` da API carregam o `.env` local, que pode ter SMS/e-mail/push/R2/Mapbox REAIS; `testes/apoio/isolar-provedores-externos.ts` (primeiro `--import`) remove essas chaves e põe `OTP_ENTREGA=desenvolvimento` antes de qualquer teste. Teste real consciente: `JAA_TESTE_PROVEDORES_REAIS=1` na linha de comando.

## Banco

- PostgreSQL;
- Drizzle ORM;
- migrations versionadas.

Desenvolvimento deve preferir PostgreSQL local e isolado de produção.

Produção: **Neon, região São Paulo** (decidido com o Motor Profissional). Nenhuma migration de produção é aplicada sem ensaio prévio (ex.: branch do Neon).

### Requisitos do banco (local e produção)

- **PostgreSQL 18+** (uuidv7, seção 13) **+ PostGIS 3.6 + pg_trgm + unaccent**. As extensões nascem **somente por migration** (`0031_extensoes_geoespaciais_e_busca`), nunca pela imagem Docker nem por comando manual — local e produção precisam ter exatamente as mesmas;
- local: imagem `postgis/postgis:18-3.6` (mesma base Debian/PostgreSQL da oficial), com o script de inicialização da imagem desligado no `docker-compose.yml` (ele instalaria topology/tiger/fuzzystrmatch, que produção não terá);
- **PostGIS NÃO substitui o Mapbox**: PostGIS faz raio, distância geográfica, cobertura e filtros espaciais indexados; Mapbox segue com mapa, geocodificação e ROTAS pelas ruas (Directions/Optimization só para poucos destinos já escolhidos, nunca para matching em massa). "Até 5 km" é distância geográfica, não de rota;
- matching geográfico é SEMPRE filtrado no banco com índice — proibido carregar todos os candidatos no Node e calcular distância um a um;
- **ponto** = `geometry(point,4326)` MEDIDO como `geography` (ST_DWithin/ST_Distance em metros), com índice GiST na expressão `(ponto::geography)`. Coluna `geography` não é usada porque o drizzle-kit gera DDL inválido para ela. **Área** (polígono desenhado, município) = `geometry(multipolygon,4326)` + `ST_Covers` (BORDA conta como dentro, igual às zonas) + GiST + `ST_IsValid`. Tipos e funções em `@jaa/banco/geoespacial`; coordenadas sempre por parâmetro, nunca WKT vindo do cliente;
- **busca textual determinística**: `jaa_normalizar(text)` (minúsculas, sem acento, espaços colapsados) é IMMUTABLE para caber em índice/coluna gerada; trigramas via GIN `jaa_normalizar(...) gin_trgm_ops`. Se as regras do `unaccent` mudarem numa atualização, reindexar. Sem motor de busca externo;
- as funcionalidades geográficas existentes (endereços, zonas em `jsonb` com `pontoDentroDaZona`, frete, despacho, rotas) **não migram** para PostGIS sem decisão explícita;
- testes que escrevem no banco rodam em **banco descartável** (`scripts/com-banco-teste.ts`), que só aceita PostgreSQL local e é apagado ao final: o `npm test` da API e o de `@jaa/banco` já são **isolados por padrão** (`test:isolado` é apenas alias). Testes **nunca** usam o banco normal de desenvolvimento: todo teste de banco importa primeiro o guarda (`testes/apoio/exigir-banco-de-teste.ts` na API), que recusa qualquer alvo fora do banco descartável.


# 13. Banco de Dados

Estrutura preferencial:

```text
packages/banco/
├── src/
│   ├── conexao.ts
│   ├── schema.ts
│   └── tabelas/
│       └── <dominio>/
│           ├── <tabela>.ts
│           └── relacoes.ts
│
├── drizzle/
└── drizzle.config.ts
```

## Regras

- Drizzle é a definição versionada do schema;
- relações devem ser declaradas quando aplicável;
- chaves estrangeiras explícitas;
- constraints importantes devem existir no banco, não apenas na interface;
- índices devem refletir consultas reais;
- migrations devem ser versionadas;
- alterações estruturais não devem ser feitas manualmente em produção;
- migrations nunca devem ser editadas silenciosamente depois de aplicadas em ambiente compartilhado;
- nunca executar alteração destrutiva em produção sem autorização explícita;
- **o `when` do journal (`drizzle/meta/_journal.json`) decide o que é aplicado**: o migrador só aplica migration com `when` MAIOR que o da última aplicada no banco — uma migration "nova" com `when` antigo é PULADA em silêncio. Ao trazer migrations de outra branch, renumerar depois da última de produção E dar `when` novo, crescente e posterior ao dela (foi o caso da Agenda: as antigas `0052`–`0060` viraram `0053`–`0061`, a antiga `0061_dispositivos_push` — idêntica à `0052` de produção — foi descartada, e `0053`–`0069` ganharam `when` posteriores ao da `0052`).

## Nomenclatura

No código próprio do Jaa, preferir português claro.

Exemplos:

- `buscarConversas`;
- `enviarMensagem`;
- `identidadeId`;
- `conversaId`;
- `criadoEm`;
- `atualizadoEm`.

No banco, usar `snake_case`.

Exemplos:

- `usuarios`;
- `identidades`;
- `conversas`;
- `participantes_conversa`;
- `mensagens`;
- `criado_em`;
- `atualizado_em`.

São exceções válidas:

- nomes exigidos por frameworks;
- APIs externas;
- protocolos;
- bibliotecas;
- formatos padronizados;
- integrações de terceiros.

Não traduzir nomes oficiais de APIs/bibliotecas de maneira artificial.

## Tabelas do Better Auth

As tabelas pertencentes ao Better Auth (`users`, `sessions`, `accounts`, `verifications`, `rate_limits`) são exceção às convenções próprias do Jaa quando necessário para manter compatibilidade oficial com a biblioteca. Por isso a conta autenticável fica em `users`, e não em uma tabela `usuarios` própria.

- são geradas pela CLI oficial (`npm run autenticacao:gerar-schema -w @jaa/api`) e aplicadas por migration versionada;
- não renomear nem modificar manualmente essas estruturas apenas para adequá-las às convenções internas do Jaa;
- tabelas próprias do Jaa continuam seguindo normalmente as convenções deste arquivo.

## IDs

- IDs internos do Better Auth permanecem no formato gerado e esperado pela biblioteca;
- entidades próprias do Jaa (ex.: `identidades`, `conversas`) usam `uuid` gerado pelo banco;
- mensagens usam **UUIDv7 gerado pelo PostgreSQL** (`uuidv7()`): identidade global e também chave de ordenação e de paginação por cursor, com o relógio do banco como autoridade (nunca o do cliente). Consequência: **PostgreSQL 18+ é requisito**, inclusive em produção.

---
