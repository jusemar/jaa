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
        │                      └─ provedores/<externo>   ─► API do provedor (E3+)
        └─ features/pedidos consome SÓ contratos/interfaces injetadas em aplicacao.ts (E5)
```

- **Registro de provedores** (`features/pagamentos/registro-provedores.ts`): a lista do que EXISTE vem do servidor. Provedor sem adaptador não está no registro e fica invisível. A liberação de cada provedor (global e por recebedor) é decidida pelo próprio adaptador, no servidor.
- **Disponibilidade global × ativação individual**: o provedor estar no registro e disponível para o recebedor é uma pergunta; a empresa ter conectado ou configurado é outra (`situacao` da conexão). Um provedor disponível e ainda não configurado aparece com a ação de configurar.
- **Interface do adaptador** (`features/pagamentos/provedores/provedor.ts`): identidade (id, nome, descrição), **capacidades explícitas**, tipo de conexão, disponibilidade e situação da conexão para um recebedor. Operações de cobrança, consulta, webhook, cancelamento e estorno entram na interface **quando a etapa que as usa for autorizada** (E3+), declaradas por capacidade; nem todo provedor suporta todas.
- **Tipos de conexão** (contrato): hoje só `chave_pix`. A Web conhece TIPOS de conexão, não provedores: um provedor novo com tipo já conhecido entra sem mudar a interface da Central. Um tipo novo (ex.: OAuth na E3) traz o seu componente de configuração.
- **Pedidos não conhece provedores**. Na E5, pedidos pede "uma cobrança para este pedido" e recebe "pagamento confirmado" por interfaces injetadas no ponto de montagem (`aplicacao.ts`), sem import direto entre os domínios.
- **Infraestrutura**: nenhuma nova (sem fila, sem Redis). Notificações ficam registradas no PostgreSQL; a conciliação segue as rotinas sob demanda (`api-realtime-banco.md`, "Rotinas periódicas e o banco dormindo") para não manter o Neon acordado, sem abrir mão da confiabilidade.

## Estrutura

```
packages/contratos/src/pagamentos/   contratos públicos (Zod) do módulo
apps/api/src/features/pagamentos/
  provedores/provedor.ts             interface do adaptador
  provedores/pix-direto/             adaptador fino sobre features/pix (que não muda)
  registro-provedores.ts             o que existe
  casos-de-uso/  repositorios/  rotas/
apps/web/src/features/pagamentos/    Central (componentes isolados) + cliente HTTP
```

**Persistência**: na E1 o módulo **não cria tabelas**. O Pix direto continua com as dele (`recebimentos_pix_empresa`, `alteracoes_recebimento_pix`, `cobrancas_pix`), e a lista de provedores vem do servidor. As tabelas do módulo nascem com o primeiro uso (E3/E4), com o formato decidido depois de escolher a API do provedor e com a numeração da migration verificada na hora (decisão de 2026-12-08: nada de tabela "para o futuro"). Previstas, sujeitas à revisão nessa etapa:
- conexões por recebedor e provedor, com credenciais cifradas;
- autorizações OAuth pendentes, com `state` e PKCE;
- cobranças, com no máximo uma ativa por pedido e id externo único por provedor;
- notificações recebidas, gravadas antes do processamento, com id do evento único.

## Contratos e rotas (E1)

- `GET /empresas/:empresaId/pagamentos/provedores` → `CentralPagamentos` (`@jaa/contratos`, `.strict()`): os provedores **disponíveis para esta empresa**, cada um com:
  - id, nome e descrição;
  - capacidades;
  - tipo de conexão;
  - `liberadoParaUso`: se já pode ser usado nas vendas;
  - `conexao`: situação (`nao_configurada` | `configurada`) e quando foi atualizada.
- Permissão `ver-pagamentos`, só do proprietário, sem capacidade associada: a disponibilidade de cada provedor é decidida pelo adaptador. Sem acesso responde 404 (`autorizarEmpresa`).
- Configurar, trocar ou remover a chave do Pix direto continua nas rotas que já existiam (`/empresas/:empresaId/recebimento-pix`, permissões `ver-`/`gerenciar-recebimento-pix`, limite de 10/h). A Central não duplica essas regras.

## Pix direto dentro da Central (E1/E2)

- **Disponível para a empresa**: com a capacidade `compra_rapida` ligada (a mesma condição em que a antiga seção "Recebimento via Pix" aparecia).
- **Configurado**: chave Pix cadastrada.
- **Liberado para uso**: `PixDireto.liberadoPara`, a liberação gradual por `COMPRA_RAPIDA_PIX`/`COMPRA_RAPIDA_PIX_EMPRESAS`, inalterada.
- Capacidades declaradas: `pix`, `qr_code`, `copia_e_cola`, `confirmacao_manual`.
- `features/pix`, a interface `PixDireto`, o BR Code, o TxId, a cobrança congelada e a confirmação manual **não mudam**.

## Interface Web (E2)

- `features/pagamentos/components/central-de-pagamentos.tsx`, em Perfil → Recursos, no lugar da antiga seção "Recebimento via Pix" (o QR Code do balcão continua logo abaixo).
- Lê `GET …/pagamentos/provedores`. Enquanto carrega e quando a lista vem vazia, não mostra nada: sem provedor disponível, a seção não existe. Remonta quando as capacidades da empresa mudam.
- Cada provedor vira um cartão com: nome, selo da situação ("Configurado"/"Não configurado"), "Aguardando liberação" quando `liberadoParaUso` é falso, descrição, os recursos (rótulos de `ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO`) e o componente de configuração do **tipo de conexão**.
- `CONFIGURACAO_POR_TIPO`: um `Record` exaustivo sobre `TipoConexaoPagamento`. Hoje `chave_pix` → `RecebimentoPixDaEmpresa` (o mesmo formulário do Pix direto, que ganhou só o callback opcional `aoMudar` para a Central reler a situação depois de salvar ou remover).
- Mobile: sem mudança (a Web é a referência da administração).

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
| E3 | Conexão OAuth com o Mercado Pago (ambiente de teste) | Aguarda autorização |
| E4 | Cobrança Pix do Mercado Pago, webhook durável e conciliação (teste) | Aguarda autorização |
| E5 | Compra Rápida e Autoatendimento escolhendo o provedor; confirmação automática | Aguarda autorização |
| E6 | Produção (comercial resolvido, credenciais, liberação gradual) | Aguarda autorização |

## Mercado Pago — fatos da documentação oficial (lida em 2026-12-08)

Confirmado nas páginas `mercadopago.com.br/developers/pt/...`. Validar de novo na E3/E4, porque a doc muda.

- **OAuth**:
  - autorização em `auth.mercadopago.com/authorization` (`client_id`, `response_type=code`, `platform_id`, `state`, `redirect_uri` fixo);
  - PKCE suportado, e pode ser exigido pela aplicação;
  - código válido por 10 minutos, de uso único;
  - `access_token` válido por 180 dias;
  - renovação com `refresh_token` exige o escopo `offline_access`, e o refresh_token é trocado a cada renovação (há uma página contraditória).
- **Desvinculação**: revogar apaga os tokens; o tópico de webhook `mp-connect` avisa vinculação e desvinculação.
- **Pix pela Payments API** (`/v1/payments`, marcada como *legacy*):
  - `payment_method_id=pix`;
  - `X-Idempotency-Key` obrigatório;
  - validade de 30 minutos a 30 dias (padrão 24 h);
  - resposta com `qr_code`, `qr_code_base64` e `ticket_url`;
  - o vendedor precisa ter **chave Pix cadastrada no Mercado Pago**.
- **Orders API** (`/v1/orders`): recomendada para integrações novas. Pix em `transactions.payments[]`, com `external_reference` obrigatório. **Uso com token OAuth de vendedor: NÃO confirmado na doc** (o guia de marketplace só descreve `/v1/payments`).
- **Webhooks**:
  - configurados por aplicação (URLs de teste e de produção) ou por pagamento (`notification_url`);
  - resposta 200/201 em até 22 segundos, com nova tentativa a cada 15 minutos;
  - assinatura em `x-signature` (`ts`, `v1`) + `x-request-id`. Manifesto e algoritmo exatos **a confirmar** na implementação;
  - **NÃO confirmado**: se pagamentos feitos com o token de um vendedor notificam o webhook da aplicação.
- **Status**:
  - `approved`, `pending`, `in_process`, `rejected`, `cancelled`;
  - Pix vencido fica `cancelled`/`expired`;
  - estorno concluído fica `refunded`.
- **Estorno**: `POST /v1/payments/{id}/refunds` (total ou parcial, idempotente), até 180 dias depois da aprovação. Cancelamento só com o pagamento `pending`/`in_process`.
- **Testes**: credenciais e contas de teste existem; a aprovação de Pix em teste só está documentada na Orders API.
- **Produção**: credenciais de produção, HTTPS, chave Pix do vendedor e "medição de qualidade" com pagamento real. Requisitos de **plataforma/parceiro** (`platform_id`, homologação): **NÃO confirmados**, porque a página de parceiros respondeu 403.

## Pendências

- **Comercial**: requisitos de plataforma do Mercado Pago e condições de uso em produção. Resolver antes da E6.
- **Técnica (E3/E4)**:
  - Orders × Payments com OAuth de vendedor;
  - recebimento de webhook de vendedores conectados;
  - manifesto exato da assinatura;
  - simulação de Pix aprovado no ambiente de teste.
