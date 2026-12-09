# Central de Pagamentos (multiprovedores)

Aprovada em **2026-12-08**. Regra curta no `CLAUDE.md` (seção 1); aqui fica o detalhe. Cada etapa só começa com autorização explícita do proprietário (tabela "Etapas").

## Objetivo e modelo de negócio

Empresas (e, no futuro, outros recebedores) escolhem **por quais instituições recebem**. O Jaaa é plataforma de integração e não depende de uma instituição só.

- O dinheiro cai **direto na conta do recebedor**, no modelo autorizado por cada provedor.
- O Jaaa **não** recebe valores para repassar, **não** custodia recursos, **não** cobra comissão automática, **não** faz split, **não** abre conta digital e **não** exige BaaS.
- O Jaaa não contrata serviço pago, não aceita tarifa e não assume compromisso financeiro sem autorização do proprietário.
- O requisito principal é **gerar a cobrança e obter a confirmação automática pelo provedor** (webhook + consulta), quando o provedor suportar.
- `financeiro` (obrigações entre empresa e profissional, `equipe-atendimentos-financeiro.md`) é **outro domínio**: controle em centavos, sem movimento de dinheiro. Não misturar com pagamentos.

## Decisões aprovadas (2026-12-08)

1. **Recebedor**: começa por **empresas**. A Central não pode depender dos domínios consumidores e não pode ter limitação que impeça, no futuro, profissionais autônomos, agendamentos e outros serviços. Por isso o recebedor é um tipo próprio do módulo (`RecebedorPagamento`), hoje só `{ tipo: "empresa" }`.
2. **Primeiro provedor externo**: **Mercado Pago**, primeiro só na **Compra Rápida e no Autoatendimento**. Pedido pela conversa, agendamentos e outros fluxos: avaliação posterior.
3. **Pix direto preservado integralmente** (BR Code, chave da empresa, confirmação MANUAL). Ele continua uma alternativa independente dos demais provedores. A confirmação manual não vira automática sem integração bancária autorizada.
4. **Vencimento**: a cobrança Pix do Mercado Pago nasce com **30 minutos** de validade (sujeito à validação técnica da API). O vencimento da COBRANÇA é separado do cancelamento do PEDIDO: cobrança vencida **não cancela** o pedido. Uma nova cobrança pode ser gerada com segurança: no máximo uma cobrança ativa por pedido, sem cobranças simultâneas nem pagamento duplicado.
5. **API do Mercado Pago**: a mais moderna com **compatibilidade comprovada** com OAuth para vários estabelecimentos. Nada é presumido: a escolha entre Orders API e Payments API vem de documentação oficial E de teste específico, antes da E4.
6. **Webhooks**: validar que notificações de pagamentos feitos com tokens OAuth de **estabelecimentos diferentes** chegam e são associadas à empresa e à cobrança certas. A confirmação automática é segura, idempotente e resistente a duplicatas, a notificações fora de ordem e a **reinício da API**. Uma notificação registrada nunca se perde se o servidor reiniciar antes de processá-la, porque fica gravada no banco antes do processamento. Confirmação financeira **nunca** depende só de evento em memória.
7. **Visibilidade**: a Central mostra **só provedores implementados, testados e liberados**. Nada de "Em breve", cartão desabilitado, botão sem função ou lista fixa na interface. Hoje: só o **Pix direto**, nas condições de disponibilidade que já existiam.
8. **Comercial**: pendências comerciais (requisitos de plataforma do Mercado Pago, homologação) não impedem o desenvolvimento da estrutura, mas precisam estar resolvidas antes de liberar o Mercado Pago em produção.
9. **Sem comissão, split ou conta digital** nesta fase.

## Arquitetura

**Monólito modular** dentro da API atual: sem microsserviço, servidor ou banco separado. O módulo é extraível no futuro porque só conversa com o resto por contratos.

```
 Web (Perfil → Recursos → "Central de Pagamentos")
        │ HTTP — contratos @jaa/contratos (pagamentos/)
        ▼
 API ─ features/pagamentos ── registro de provedores (montado no servidor)
        │                      ├─ provedores/pix-direto ─► features/pix (intacto)
        │                      └─ provedores/mercado-pago ─► OAuth do Mercado Pago (E3)
        └─ features/pedidos consome SÓ contratos/interfaces injetadas em aplicacao.ts (E5)
```

- **Registro de provedores** (`features/pagamentos/registro-provedores.ts`): a lista do que EXISTE vem do servidor. Provedor sem adaptador não está no registro e fica invisível. A liberação de cada provedor (global e por recebedor) é decidida pelo próprio adaptador, no servidor.
- **Três perguntas separadas** (E3):
  1. **disponível no sistema**: o provedor está no registro e disponível para o recebedor (decidido pelo adaptador);
  2. **configurado**: a empresa ligou a conta dela (`conexao.situacao`: `nao_configurada` | `configurada` | `expirada`);
  3. **ativo**: a empresa quer usá-lo agora (`ativo`, tabela `ativacoes_provedor_pagamento`; sem linha = ativo).
  Além disso, `liberadoParaUso` continua sendo a liberação gradual do Jaaa. Um provedor disponível e ainda não configurado aparece com a ação de configurar ou conectar.
- **Interface do adaptador** (`features/pagamentos/provedores/provedor.ts`): identidade (id, nome, descrição), **capacidades explícitas**, tipo de conexão, disponibilidade e situação da conexão para um recebedor. Operações de cobrança, consulta, webhook, cancelamento e estorno entram na interface **quando a etapa que as usa for autorizada** (E3+), declaradas por capacidade; nem todo provedor suporta todas.
- **Tipos de conexão** (contrato): `chave_pix` e `oauth` (E3). A Web conhece TIPOS de conexão, não provedores: um provedor novo com tipo já conhecido entra sem mudar a interface da Central. Um tipo novo traz o seu painel de detalhes.
- **Pedidos não conhece provedores**. Na E5, pedidos pede "uma cobrança para este pedido" e recebe "pagamento confirmado" por interfaces injetadas no ponto de montagem (`aplicacao.ts`), sem import direto entre os domínios.
- **Infraestrutura**: nenhuma nova (sem fila, sem Redis). Notificações ficam registradas no PostgreSQL; a conciliação segue as rotinas sob demanda (`api-realtime-banco.md`, "Rotinas periódicas e o banco dormindo") para não manter o Neon acordado, sem abrir mão da confiabilidade.

## Estrutura

```
packages/contratos/src/pagamentos/   contratos públicos (Zod) do módulo
apps/api/src/features/pagamentos/
  provedores/provedor.ts             interface do adaptador
  provedores/pix-direto/             adaptador fino sobre features/pix (que não muda) + ativação
  provedores/mercado-pago/           cliente OAuth (HTTP) e adaptador (E3)
  lib/cifragem.ts  lib/oauth.ts      AES-256-GCM dos tokens; state/PKCE
  registro-provedores.ts             o que existe
  casos-de-uso/  repositorios/  rotas/
apps/web/src/features/pagamentos/    Central (componentes isolados) + cliente HTTP
```

**Persistência**: o Pix direto continua com as tabelas dele (`recebimentos_pix_empresa`, `alteracoes_recebimento_pix`, `cobrancas_pix`). A migration **0086_central_de_pagamentos** (E3, só acrescenta) cria as do módulo, todas usadas já nesta etapa:
- `ativacoes_provedor_pagamento` (empresa, provedor) → `ativo`. Sem linha = ativo, então nada muda para quem nunca mexeu;
- `conexoes_provedor_pagamento` (empresa, provedor): conta externa, tokens **cifrados**, escopo, `modo_teste`, `expira_em`;
- `autorizacoes_oauth_pagamento`: hash do `state`, `code_verifier` cifrado, empresa, provedor, conta, `expira_em` (10 min), `usado_em` (uso único);
- `eventos_provedor_pagamento`: rastro de ativado, desativado, conectado, reconectado e desconectado (quem e quando, sem segredo).
Ficam para a E4, com o primeiro uso: cobranças (no máximo uma ativa por pedido, id externo único por provedor) e notificações recebidas (gravadas antes do processamento, com id do evento único).

## Contratos e rotas (E1)

- `GET /empresas/:empresaId/pagamentos/provedores` → `CentralPagamentos` (`@jaa/contratos`, `.strict()`): os provedores **disponíveis para esta empresa**, cada um com:
  - id, nome e descrição;
  - capacidades;
  - tipo de conexão;
  - `liberadoParaUso`: se já pode ser usado nas vendas;
  - `ativo` e `aviso` (uma frase curta decidida no servidor, ou null);
  - `conexao`: situação (`nao_configurada` | `configurada` | `expirada`), quando foi atualizada e `modoTeste` (credencial de teste do provedor; null quando não se aplica).
- `PUT …/pagamentos/provedores/:provedor/ativacao {ativo}` → `{provedor, ativo}`. Ativar exige o provedor configurado (409 `PROVEDOR_PAGAMENTO_NAO_CONFIGURADO`); desativar sempre pode. Nunca apaga configuração.
- `POST …/pagamentos/provedores/:provedor/conexao` → `{urlAutorizacao}` (só provedor `oauth` disponível) e `DELETE …/conexao` (apaga os tokens).
- `GET /pagamentos/oauth/:provedor/retorno?code&state` (o `redirect_uri`): sem sessão, autorizado pelo `state`. Responde uma página simples (`no-store`, `no-referrer`).
- Permissão `gerenciar-pagamentos` (só do proprietário) para ativar, conectar e desconectar. Limite de 30 alterações por hora por conta e empresa. Provedor desconhecido responde 404.
- Permissão `ver-pagamentos`, só do proprietário, sem capacidade associada: a disponibilidade de cada provedor é decidida pelo adaptador. Sem acesso responde 404 (`autorizarEmpresa`).
- Configurar, trocar ou remover a chave do Pix direto continua nas rotas que já existiam (`/empresas/:empresaId/recebimento-pix`, permissões `ver-`/`gerenciar-recebimento-pix`, limite de 10/h). A Central não duplica essas regras.

## Pix direto dentro da Central (E1/E2)

- **Disponível para a empresa**: com a capacidade `compra_rapida` ligada (a mesma condição em que a antiga seção "Recebimento via Pix" aparecia).
- **Configurado**: chave Pix cadastrada.
- **Liberado para uso**: `PixDireto.liberadoPara`, a liberação gradual por `COMPRA_RAPIDA_PIX`/`COMPRA_RAPIDA_PIX_EMPRESAS`, inalterada.
- Capacidades declaradas: `pix`, `qr_code`, `copia_e_cola`, `confirmacao_manual`.
- `features/pix`, a interface `PixDireto`, o BR Code, o TxId, a cobrança congelada e a confirmação manual **não mudam**.
- **Desativar** (E3): `comAtivacaoDaCentral` envolve a fronteira `PixDireto` em `aplicacao.ts`, e `empresaRecebe` passa a ser falso com o Pix direto desativado. A Compra Rápida fecha ao público e recusa pedido novo, como sem chave. A chave continua salva, e reativar volta tudo. `cobranca` não muda: pedido já feito mantém o Pix congelado.

## Interface Web (E2, refinada na E3/E5)

- `features/pagamentos/components/central-de-pagamentos.tsx`, em Perfil → Recursos (o QR Code do balcão continua logo abaixo). Lê `GET …/pagamentos/provedores`; lista vazia = a seção não existe. Relê quando a aba volta a ficar visível (a conexão OAuth termina noutra aba).
- **Cartão compacto, igual para todos os provedores** (`lib/estado-do-provedor.ts`, testada). Três coisas distintas:
  - **configuração**: selo "Configurado"/"Não configurado", "Conectado"/"Não conectado", "Expirado", "Autorização desfeita" (+ "Teste");
  - **ativação**: só o interruptor (sem selo "Ativo" repetindo o que ele mostra), e só com o provedor configurado; desativar pede confirmação;
  - **disponibilidade**: decidida no servidor (provedor não disponível nem chega à tela; nada de "Em breve").
  Uma linha só: o `aviso` do servidor quando há algo a fazer ou saber, senão a descrição curta. Ação principal ("Configurar", "Conectar", "Reconectar") e **"Gerenciar"**.
- **"Gerenciar" (recolhido por padrão)**: a lista de recursos e o painel do tipo de conexão (`PAINEL_POR_TIPO`, `Record` exaustivo sobre `TipoConexaoPagamento`): `chave_pix` → `RecebimentoPixDaEmpresa`; `oauth` → dados da conexão, Reconectar e Desconectar.
- Pedidos (gestão): a forma mostra o provedor que COBROU (`provedorPagamento`: "Pix direto" ou "Pix · Mercado Pago"; sem cobrança, "Pix"). Financeiro e operacional separados: selo verde "Pago" (com check) ou "Aguardando pagamento"; ao lado, "Aguardando retirada" / "Pedido concluído" / cancelado. Pagar nunca conclui: "Concluir" continua. Pedido com `confirmacaoAutomatica` não tem "Confirmar pagamento" (nem na lista nem no detalhe); mostra "confirma sozinho".
- Compra Rápida e Autoatendimento (cliente): produtos, quantidades, total e **"Pagar"** — nenhuma escolha de provedor nem nome de instituição. Escolha de MEIO de pagamento só quando existir mais de um meio implementado (hoje só Pix: nenhuma pergunta). Confirmado (no servidor): tela de sucesso — círculo verde com check (animação curta, desligada com movimento reduzido), "Pagamento confirmado!", número, valor pago e "Informe o número do pedido no balcão para retirar."; sem QR Code nem "copiar"; nunca diz quem confirmou.
- Mobile: só o rótulo da forma na gestão de pedidos passa o `provedorPagamento` (chega no próximo update OTA; o APK em uso ignora o campo e continua mostrando "Pix direto"). O app não abre a Compra Rápida pública.

## Mercado Pago — conexão OAuth (E3)

- Fluxo (inalterado): `state` e `code_verifier` de 32 bytes; hash do state + verifier cifrado por 10 min; URL com `client_id`, `response_type=code`, `platform_id=mp`, `state`, `redirect_uri`, `code_challenge`, `code_challenge_method=S256`; retorno consome o state numa instrução (uso único, prazo, mesmo provedor), confere de novo permissão e disponibilidade; troca em `POST /oauth/token` com `code_verifier` e `test_token` (= `MERCADO_PAGO_AMBIENTE=teste`); tokens gravados cifrados com `user_id` e vencimento. Reconectar limpa `revogada_em`.
- **Renovação** (`casos-de-uso/acesso-mercado-pago.ts`): 7 dias antes de vencer, ou quando a API recusa o token (401). Feita com a linha da conexão **travada (`for update`)** e relida depois da trava: chamadas simultâneas renovam UMA vez e nunca gastam o mesmo refresh token duas vezes. **Rotação**: o refresh token novo substitui o antigo. A renovação nunca troca a conta (`user_id` diferente = descartada). Falha transitória: segue com o token atual enquanto vale.
- **Revogação**: `invalid_grant` na renovação, ou o webhook `mp-connect` com `application.deauthorized` (revoga todas as conexões daquela conta) → `revogada_em`; a Central mostra "Autorização desfeita" e "Reconectar"; nada mais é cobrado por ela. Não há endpoint de revogação: desconectar apaga só os tokens do Jaaa.
- Conexão de um ambiente (teste × produção) nunca é usada no outro: aparece "Expirado" e não cobra.

## Mercado Pago — cobrança Pix, webhook e conciliação (E4)

- **Orders API** (`/v1/orders`, a Payments API está em descontinuação). Cliente: `provedores/mercado-pago/cliente-orders-mercado-pago.ts`. Sempre com o **access token da empresa** (OAuth); nunca credencial da conta principal.
- **Criar** (`casos-de-uso/cobranca-mercado-pago.ts`): reserva a linha em `cobrancas_provedor_pagamento` (`criando`) → o **id da linha é ao mesmo tempo `X-Idempotency-Key` e `external_reference`** → `POST /v1/orders` com `type: "online"`, `processing_mode: "automatic"`, `total_amount` e `amount` em texto ("15.00"), `payer.email` = o e-mail VERDADEIRO do comprador (abaixo), pagamento `{ id: "pix", type: "bank_transfer" }`, `expiration_time: "PT1H"` → guarda id da order, Copia e Cola (`transactions.payments[0].payment_method.qr_code`) e prazo. Repetição (rede, duas abas) usa a MESMA chave: nunca duas orders. 4xx definitivo = nada existe lá → reserva `falhou` (`recusada_na_criacao`). Rede/5xx/429 → fica `criando` e a próxima leitura repete com a mesma chave.
- **E-mail do comprador** (`payer.email`, "Obrigatório" na página oficial do Pix da Orders API; decisão do proprietário em 2026-12-09): sempre o verdadeiro, nunca um endereço pessoal, fictício ou genérico da plataforma. Ordem: o e-mail **verificado** da conta (`emailVerdadeiroDaConta`: os técnicos `.invalid` do cadastro por telefone e do visitante não valem) → o informado na compra (`criarCompraRapidaEntrada.emailPagador`) → o guardado na cobrança anterior do mesmo pedido (Pix refeito após expirar). Sem nenhum, com o Mercado Pago escolhido pelo servidor, `POST /pedidos/compra-rapida` responde **422 `EMAIL_PAGADOR_NECESSARIO` antes de criar o pedido** e a tela mostra o campo "Seu e-mail" (sem nomear o provedor). A falta de e-mail não rebaixa a compra para o Pix direto. O Pix direto nunca pede e-mail. O informado não altera o cadastro da conta. Guardado só **cifrado** (`cobrancas_provedor_pagamento.email_pagador_cifrado`), apagado quando a cobrança é paga, estornada ou recusada; nunca em log.
- **No máximo uma cobrança EM ABERTO por pedido** (índice único parcial em `criando`/`pendente`).
- **Confirmar**: SÓ consultando `GET /v1/orders/{id}` com o token da empresa (nunca pelo conteúdo do webhook nem pelo retorno do navegador). Antes de aceitar, confere: id, `external_reference` = a cobrança, valor = o do pedido, moeda `BRL` (se vier), conta recebedora (se vier) e a conexão atual ser a MESMA conta e ambiente da cobrança. Divergência nunca confirma (fica `divergencia_*` e log).
- **Estados reais da Orders API** (`lib/situacao-order-mercado-pago.ts`): `processed/accredited` = paga (único "pago"); `created`, `processing`, `action_required/*` = pendente; `canceled|failed / expired` = expirada; `canceled` = cancelada; `failed` = falhou; `refunded`, `charged_back`, `processed/refunded` = estornada. Combinação desconhecida = pendente + log (nunca vira pago). **Transições só avançam** (atualização condicional `where situacao = lida`); pago tardio de cobrança encerrada é aceito.
- **Pagamento excedente**: pago com o pedido cancelado, concluído ou já pago por outra cobrança → `paga` + `pagamento_excedente` + log, para a empresa devolver. Nunca ignorado, nunca estornado sozinho.
- **Webhook** `POST /pagamentos/webhooks/mercado_pago` (`casos-de-uso/notificacoes-mercado-pago.ts`): sem sessão; assinatura `x-signature` (`ts`, `v1`) + `x-request-id`, manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`, HMAC-SHA256 hex com `MERCADO_PAGO_WEBHOOK_SECRET`, comparação em tempo constante, `ts` com tolerância de 1 h; `data.id` aceito como veio e em minúsculas (a caixa não está documentada). Sem segredo ou assinatura inválida = 401 e nada gravado. Aviso do outro ambiente (`live_mode`) = 200 e ignorado. Válido: grava só identificadores em `notificacoes_provedor_pagamento` (chave `tipo:acao:recurso`; repetição reabre a linha — reprocessar é inofensivo) → 200 → processa logo depois da resposta. Falha: nova tentativa em 1, 2, 4… min (teto 6 h, até 12 tentativas).
- **Conciliação sob demanda** (`lib/rotina-pagamentos.ts`, padrão `rotina-sob-demanda`, 20 s, só com atividade HTTP ou notificação a retentar — o Neon continua dormindo): notificações pendentes (inclusive as gravadas antes de uma queda: retomadas na subida), cobranças em aberto criadas há < 2 h consultadas no máximo a cada 20 s (rede de segurança se o webhook não vier) e recuperação de cobrança `paga` cujo pedido não registrou a confirmação. Também: `POST /empresas/:empresaId/pagamentos/conciliar` (permissão `gerenciar-pedidos`, empresa liberada, 6/min) e a leitura do pedido pelo cliente, que concilia a cobrança vencida antes de decidir.

## Compra Rápida e Autoatendimento com a Central (E5)

- `casos-de-uso/recebimento-compra-rapida.ts` implementa a MESMA fronteira `PixDireto` (sem mudar o domínio de pedidos): as rotas da Compra Rápida e dos visitantes recebem a composição; as do Pix direto (`recebimento-pix`) continuam só com o Pix direto.
- **Aberta com QUALQUER provedor pronto**: Pix direto (chave, liberação gradual, ativo) OU Mercado Pago (liberado, conectado neste ambiente, ativo, cobranças novas ligadas). Desativar um não fecha a Compra Rápida se o outro estiver pronto. Nenhum pronto: fechada (nenhum pedido sem como pagar).
- **O servidor escolhe o provedor** (`escolherProvedor`, ordem `ORDEM_PREFERENCIA`): primeiro um AUTOMÁTICO pronto (hoje o Mercado Pago; um novo entra no início da lista sem mexer na tela); o Pix direto só sem automático pronto e se ele estiver configurado, liberado e ATIVO. `criarCompraRapidaEntrada.provedorPagamento` é aceito e IGNORADO (abas antigas).
- **Um provedor por pedido**: a primeira cobrança decide. Pix direto emitido (`cobrancas_pix`) nunca vira Mercado Pago; cobrança do Mercado Pago em aberto nunca vira Pix direto. Troca só com a anterior comprovadamente encerrada (expirada/cancelada no provedor, ou recusada na criação).
- **Confirmação automática**: `confirmarPagamentoAutomatico` (pedidos) usa o mesmo UPDATE da manual, sem operador (`pagamento_confirmado_por_usuario_id` nulo), e publica `pedido-status-atualizado` ao cliente e à identidade da empresa logo após o commit (realtime existente).
- **Confirmação manual recusada** (409) quando o pedido tem cobrança viva do Mercado Pago — no próprio UPDATE (`not exists`). Pix direto continua manual.
- **Provedor visível à gestão**: `pedido.provedorPagamento` / `pedidoDaEmpresa.provedorPagamento` (opcionais), derivados das cobranças na leitura (`provedorQueCobrou`: `cobrancas_pix` → Pix direto; senão a última cobrança de provedor que existiu, recusada na criação não conta). Nada gravado no pedido (`forma_pagamento_na_entrega` continua `pix`): pedidos antigos passam a aparecer certos sem migration nem correção de dados.
- Contratos (campos novos opcionais): `criarCompraRapidaEntrada.provedorPagamento` (ignorado)/`emailPagador`, `pedido.provedorPagamento`, `pedidoDaEmpresa.provedorPagamento`, `NOME_PROVEDOR_PAGAMENTO`, `rotuloPagamento(forma, modalidade, provedor?)` (`compraRapidaPublica.formasPagamento` removido), erro `EMAIL_PAGADOR_NECESSARIO`, `cobrancaPix.confirmacaoAutomatica`/`expiraEm`, `pedido.confirmacaoAutomatica`, `pedidoDaEmpresa.confirmacaoAutomatica`, capacidade `confirmacao_automatica`, situação `revogada`.

## Cancelamento pelo cliente (2026-12-09)

O cliente cancela sozinho só o pedido que AGUARDA pagamento. A fronteira `PixDireto` ganhou `encerrarCobranca` (`recebimento-compra-rapida.ts` → `encerrarCobrancaMercadoPago`): consulta a order (paga → confirma o pedido e o cancelamento é recusado), cancela a pendente com `POST /v1/orders/{id}/cancel` (chave de idempotência `cancelar-<cobrança>`; o Mercado Pago só cancela `action_required`) e aplica a resposta pela mesma conciliação. Reserva `criando`, conta trocada ou falha = `aguarde` (nada é cancelado). O pedido só é cancelado com nenhuma cobrança `criando/pendente/paga` (UPDATE condicional). Pagamento que chegue depois disso continua sendo EXCEDENTE registrado. Pedido PAGO não tem cancelamento pelo cliente: estorno exige fluxo próprio (pendência, ver abaixo).

## Cancelamento pela empresa e pagamento excedente (2026-12-09)

- **Empresa cancela Compra Rápida ainda NÃO paga**: o mesmo caminho seguro do cliente, dentro de `executarAlteracaoStatusPedido` (o único caminho de transição). `encerrarCobranca` consulta o estado real e encerra a order no provedor ANTES; paga nesse meio tempo → o pedido é CONFIRMADO, não cancelado, e a empresa recebe 409 `PAGAMENTO_JA_CONFIRMADO` com o aviso; falha ou dúvida → 503 `CANCELAMENTO_INDISPONIVEL`, nada muda. O UPDATE (`alterarStatusPedido`, `exigirSemPagamentoNemCobrancaViva`) confere de novo no banco: sem pagamento confirmado e sem cobrança `criando/pendente/paga`. Pedido JÁ pago continua cancelável pela empresa como antes (devolução manual). APK antigo recebe o código novo como erro genérico; nada é cancelado.
- **Pagamento excedente visível à gestão**: `pagamentosExcedentes` (provedor, valor, `recebidoEm`), só no detalhe, na lista e nas respostas das rotas da EMPRESA (`serializarPedido(..., { paraEmpresa: true })`); o cliente nunca recebe. Web: alerta destacado no detalhe ("Pagamento recebido depois do cancelamento: devolução pendente", com valor, provedor e `orientacaoDevolucaoExcedente`) e selo "Devolver R$ X" na lista. O pedido continua cancelado e "não pago"; o Jaaa não faz nem registra devolução e nunca a mostra como feita. Pix direto: sem registro confiável de recebimento num pedido cancelado (a confirmação é manual e recusada no cancelado), então não gera excedente; a orientação de devolução manual existe para quando houver. O app mobile não lista Compra Rápida, então não mostra.

## Liberação (E6; liberação geral disponível por configuração desde 2026-12-09, ainda não ligada)

| Variável | Papel |
|---|---|
| `MERCADO_PAGO_CLIENT_ID`, `MERCADO_PAGO_CLIENT_SECRET`, `MERCADO_PAGO_REDIRECT_URI` | Aplicação. Sem elas (+ `PAGAMENTOS_CHAVE_CIFRAGEM` + `MERCADO_PAGO_AMBIENTE`) o Mercado Pago não existe |
| `MERCADO_PAGO_AMBIENTE` | `teste` só fora de produção; `producao` só com `NODE_ENV=production` (a API não sobe misturando) |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Assinatura secreta; sem ela todo webhook = 401 (a conciliação ainda confirma) |
| `MERCADO_PAGO_LIBERACAO` | `lista` (padrão) = só `MERCADO_PAGO_EMPRESAS`; `todas` = toda empresa com Compra Rápida vê o Mercado Pago (não conectado = "Conectar"), conecta a PRÓPRIA conta por OAuth e decide se ativa. Regra única: `mercadoPagoLiberadoPara` |
| `MERCADO_PAGO_EMPRESAS` | Com `lista`: ids liberados. **Vazio = nenhuma**. Fora da liberação: invisível na Central e recusado (conectar, ativar, conciliar, cobrar), também por chamada direta |
| `MERCADO_PAGO_EMPRESAS_BLOQUEADAS` | Restrição por empresa que vale SEMPRE (vence `todas` e a lista) |
| `MERCADO_PAGO_NOVAS_COBRANCAS` | `suspensas` (padrão) ou `ativas`. Suspensas: nenhuma cobrança nova; as já criadas seguem acompanhadas (webhook e conciliação) |

Em produção também exige `REDIRECT_URI` HTTPS. O log da subida diz só a situação (ambiente, quantas empresas, interruptores), nunca ids nem segredos.

**Rollback** (do mais leve ao mais forte): (1) `MERCADO_PAGO_NOVAS_COBRANCAS=suspensas` → as lojas voltam a depender só do Pix direto, pagamentos em curso continuam confirmando; (2) pôr a empresa em `MERCADO_PAGO_EMPRESAS_BLOQUEADAS` (ou, com `lista`, tirá-la de `MERCADO_PAGO_EMPRESAS`); voltar `MERCADO_PAGO_LIBERACAO=lista` fecha para todas fora da lista → some da Central; cobranças em aberto dela ainda são processadas por webhook/rotina; (3) apagar as variáveis da aplicação → o Mercado Pago deixa de existir (webhooks param de ser aceitos: só depois de não haver cobrança em aberto); (4) voltar o código ao commit anterior: a migration 0087 só acrescenta (tabelas novas, valores de enum, coluna nula) e pode ficar no banco.

## Segurança (regras do módulo)

- **Cada cobrança usa a credencial da própria empresa.** Nunca uma conta única recebendo por todas.
- **Credenciais**: tokens cifrados no banco (AES-256-GCM, chave só no servidor, com versão), nunca em log, resposta ou mensagem de erro.
- **OAuth**: `state` aleatório de uso único, guardado só como hash, com prazo curto e preso à empresa e ao usuário; PKCE S256; `redirect_uri` fixo.
- **Webhook**:
  1. validar a assinatura de cada provedor;
  2. gravar antes de responder;
  3. id do evento único (duplicata ignorada);
  4. a verdade vem da **consulta à API do provedor** com o token da empresa: referência, valor, moeda `BRL`, recebedor e status;
  5. confirmar com atualização condicional (idempotente); o estado só avança.
- **Nunca considerar pago** por comprovante, retorno de tela ou informação do frontend.
- **Pagamento em duplicidade ou depois do cancelamento**: registrado e mostrado à empresa para devolver (sem estorno automático na primeira entrega).
- **Cartão** (etapa posterior): só pelo componente seguro do provedor; o Jaaa nunca recebe número, CVV ou validade.
- **Falha de um provedor** afeta só o adaptador dele: o Pix direto e o resto do Jaaa continuam.

## Etapas

| Etapa | Conteúdo | Situação |
|---|---|---|
| E0 | Documentação e registro das decisões | Concluída (2026-12-08) |
| E1 | Fundação: contratos, registro de provedores, adaptador do Pix direto, permissão e rota da Central | Concluída (2026-12-08), sem migration |
| E2 | Central na Web, só com o Pix direto | Concluída (2026-12-08) |
| E3 | Conexão OAuth (renovação com trava e rotação, revogação) + Central compacta e ativar/desativar | Implementada localmente (2026-12-08), migration 0086 (+ `revogada_em` na 0087); sem teste com o Mercado Pago real |
| E4 | Cobrança Pix pela Orders API, webhook durável com assinatura, conciliação sob demanda | Implementada localmente (2026-12-08), migration 0087; só testes simulados |
| E5 | Compra Rápida/Autoatendimento com qualquer provedor pronto, escolha do cliente, confirmação automática | Implementada localmente (2026-12-08) |
| E6 | Produção controlada (credenciais de produção, empresa escolhida pelo proprietário, teste de R$ 1,00) | Preparada (liberação controlada, interruptor, rollback); aguarda autorização |

## Mercado Pago — fatos da documentação oficial (lida em 2026-12-08)

Confirmado nas páginas `mercadopago.com.br/developers/pt/...` (Orders: integração Pix, notificações, notificações opcionais, status da order, criar/cancelar/estornar order; OAuth: renovação).

- **OAuth**: autorização em `auth.mercadopago.com/authorization`; PKCE suportado (exigido quando habilitado na aplicação); código de uso único (10 min); `access_token` de 180 dias; renovação `grant_type=refresh_token` exige `offline_access` e **troca o refresh token** a cada renovação; erros `invalid_grant` (revogado/vencido), `invalid_client`.
- **`mp-connect`** ("Vinculação de aplicações"): ações `application.authorized` / `application.deauthorized`, com `user_id`.
- **Orders/Pix**: `POST /v1/orders` (201), `X-Idempotency-Key` obrigatório (1–128), `type: "online"`, valores em texto, `total_amount` = soma dos pagamentos, `external_reference` até 64, `payment_method {id: "pix", type: "bank_transfer"}`, `expiration_time` ISO 8601 de 30 min a 30 dias (padrão 24 h; o exemplo da doc contradiz o limite). Copia e Cola em `transactions.payments[0].payment_method.qr_code` (também `qr_code_base64`, `ticket_url`). `GET /v1/orders/{id}`; cancelar `POST /v1/orders/{id}/cancel` (só `created`/`action_required`); estornar `POST /v1/orders/{id}/refund`.
- **Status da order**: `processed/accredited` = creditado; `action_required/waiting_payment|waiting_transfer` = aguardando; `canceled/expired` e `failed/expired`; `refunded`; `charged_back`. Qual dos "expired" o Pix usa não está dito.
- **Webhook**: painel → aplicação → Webhooks → Teste/Produção, URL HTTPS, evento **"Order (Mercado Pago)"**; resposta 200/201 em até 22 s, novo envio a cada 15 min; payload `type: "order"`, `action` (`order.processed`…), `data.id`, `user_id`, `live_mode`. Assinatura: "Assinatura secreta" (não expira; "Redefinir"), manifesto acima, HMAC-SHA256 hex; tolerância do `ts` não documentada.
- **Teste**: em sandbox, `payer.first_name: "APRO"` faz a order Pix ser aprovada sozinha.
- **NÃO documentado** (validar no teste real controlado): (a) Orders API com **token OAuth de vendedor**; (b) se os webhooks de orders criadas com o token do vendedor chegam ao webhook da aplicação; (c) a caixa de `data.id` no manifesto; (d) se o Mercado Pago aceita qualquer e-mail verdadeiro do comprador (há o erro `property_value` para "domínio ou conteúdo não permitido"); (e) se a resposta da order traz moeda e conta recebedora (o código confere só quando vêm); (f) requisitos de plataforma/parceiro (`platform_id`, homologação).

## Pendências

- **Cancelamento de pedido PAGO** (proposta para aprovação): "Pedir cancelamento" pelo cliente vira uma SOLICITAÇÃO para o balcão (sem tocar no dinheiro); o gestor aprova e, no Mercado Pago, o estorno total sai por `POST /v1/orders/{id}/refund` com idempotência, conciliado pelo mesmo webhook (`estornada`); no Pix direto o estorno é manual e só registrado. Exige estado novo de solicitação (migration) e decisão de produto: prazo, quem aprova, pedido já preparado.

- **Validação real (bloqueia a liberação)**: itens (a)–(e) acima, no teste controlado de R$ 1,00. Se a Orders API não aceitar o token de vendedor, a E4 precisa de outro caminho (decisão a tomar; nada implementado "para o caso").
- **OAuth local impossível**: o Mercado Pago recusa `http://localhost` como retorno e não há túnel; a conexão real só acontece com a API de produção (`https://api.jaaa.com.br`), com `MERCADO_PAGO_AMBIENTE=producao`. O sandbox (credenciais de teste) exige um retorno HTTPS público.
- **Comercial**: condições de uso do Mercado Pago como plataforma; tarifa por Pix cobrada da empresa (definida pelo Mercado Pago na conta dela).
- **Ainda não feito**: cancelar a order no Mercado Pago quando o pedido é cancelado (a cobrança expira em 1 h; pago depois vira excedente); estorno pela Central; tela que liste pagamentos excedentes à empresa (hoje: banco + log).
