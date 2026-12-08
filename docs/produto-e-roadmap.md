# Produto, fase, roadmap, multitenancy e decisões em aberto

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

# 1. Objetivo do Jaa

O Jaa é uma plataforma de comunicação em tempo real que começa como um **mensageiro** e evoluirá para comunicação + comércio + conteúdo social.

O produto deve permitir, no futuro:

- pessoas conversarem com outras pessoas;
- pessoas conversarem com empresas;
- empresas conversarem com pessoas;
- uma mesma conta operar uma identidade pessoal e também identidades empresariais autorizadas;
- empresas possuírem catálogo e receberem pedidos dentro da conversa;
- empresas possuírem uma loja pública Web, servida pela mesma plataforma e compartilhável por link;
- pedidos serem criados por catálogo, conversa natural ou combinação dos dois;
- acompanhamento de pedidos e entregas dentro da conversa;
- rastreamento de entregadores em tempo real;
- feed de publicações de pessoas e empresas.

O Jaa **não deve nascer como marketplace com um chat anexado**. O núcleo do produto é a comunicação.

---

# 2. Fase Atual do Projeto — REGRA CRÍTICA

## Estado atual

A Fase 1 (Mensageria) tem o núcleo implementado (seção 14). A **Fase 2 — Comércio** tem implementadas: **EMPRESAS + IDENTIDADE EMPRESARIAL** (seções 7 e 8), **CATÁLOGO/PRODUTOS com administração Web** (seção 7, "Produtos da empresa"), **CONVERSA Pessoa ↔ Empresa + catálogo para o cliente** (seção 7, "Conversas com empresa"), **CARRINHO + CRIAÇÃO DO PEDIDO JAA na conversa** (seção 7, "Carrinho e Pedido Jaa"), **GESTÃO DO PEDIDO PELA EMPRESA + ACOMPANHAMENTO PELO CLIENTE** (seção 7, "Operação do pedido"), **ENDEREÇOS DO CLIENTE + PONTO DE ENTREGA CONFIRMADO** (seção 7, "Endereço e ponto de entrega") **ENTREGADORES DA EMPRESA + ATRIBUIÇÃO DAS ENTREGAS** (seção 7, "Entregadores e atribuição") **SAÍDA DE ENTREGA com sequência sugerida e reordenação** (seção 7, "Saída de entrega"), **BASE DA EMPRESA + PRESENÇA + FILA AUTOMÁTICA** (seção 7, "Base, presença e fila automática") **ZONAS + FORMAÇÃO AUTOMÁTICA DE SAÍDAS + DESPACHO PELO PRIMEIRO APTO DA FILA** (seção 7, "Zonas e despacho automático") e **MOTOR DE ROTAS REAL com Mapbox como primeiro provedor** (seção 7, "Motor de rotas real").

**Lista resumida** (movida do CLAUDE.md em 2026-12-01, sem alteração): Fase 1 (mensageria) e, da Fase 2, empresas/identidade empresarial, catálogo, conversa Pessoa↔Empresa, carrinho e Pedido Jaa, operação do pedido, endereços, entregadores, saídas, base/fila, zonas/despacho, motor de rotas (Mapbox), rastreamento na saída, programação semanal das opções, horário de funcionamento, Motor Profissional (Blocos 1–3), Agenda, push, visitante e as Fases A–F: tipos e capacidades de empresa, retirada, vínculo profissional ↔ empresa (Agenda da Equipe), gestão de atendimentos, comissões/financeiro e Busca Unificada.

Também já existe **RASTREAMENTO DO ENTREGADOR DURANTE A SAÍDA EM ANDAMENTO** (seção 7, "Rastreamento durante a saída"), com as limitações registradas lá.

Também existem a **PROGRAMAÇÃO SEMANAL DAS OPÇÕES** do produto e o **HORÁRIO DE FUNCIONAMENTO DA EMPRESA** (seção 7, com esses nomes): conceitos separados, que funcionam juntos.

Continuam proibidos até serem explicitamente iniciados: categorias/variações/estoque, **múltiplas** imagens por produto (a imagem principal já existe, seção 23), pagamento dentro do Jaa, **ETA do cliente, push real e frete**, loja pública funcional, avaliação de pedido, RBAC completo de funcionários e "Encontrar" definitivo. A lista "NÃO implementar ainda" abaixo segue valendo para eles.

**MOTOR PROFISSIONAL (Camada 1) — fundação de infraestrutura e de DADOS implementadas** (Bloco 1: PostGIS + busca textual, seção 5 "Banco"; Bloco 2: taxonomia, Perfil Profissional, base, áreas, matching e busca de serviços no domínio/banco — seção 14 "Motor Profissional"). Bloco 3: API e tela do PRÓPRIO profissional (Perfil → Perfil profissional). A **AGENDA** (serviços oferecidos, disponibilidade, agendamentos, card na conversa, lembretes e central de notificações) está implementada para pessoas e empresas (seção 14, "Agenda e agendamentos"). **TIPOS DE EMPRESA + CAPACIDADES** também (seção 7, "Tipos de empresa e capacidades"), e o **VÍNCULO PROFISSIONAL ↔ EMPRESA com Agenda da Equipe** (seção 14, "Vínculo profissional ↔ empresa e Agenda da Equipe"). A **GESTÃO OPERACIONAL DOS ATENDIMENTOS** e as **COMISSÕES E CONTROLE FINANCEIRO ENTRE EMPRESA E PROFISSIONAL** também (seção 14, com esses nomes). Oportunidades, desenho de área no mapa e a integração com entregadores **continuam proibidos até cada bloco ser explicitamente iniciado**; as decisões de produto já aprovadas para eles estão registradas na seção 14.

## FASE 1: MENSAGERIA

Neste momento implementar somente o necessário para um mensageiro funcional.

Escopo inicial:

- autenticação;
- perfil pessoal;
- identidade pessoal;
- localizar/adicionar pessoas;
- iniciar conversa individual;
- lista de conversas;
- envio e recebimento de mensagens de texto;
- mensagens em tempo real;
- estados da mensagem quando aplicável: enviada, entregue e lida;
- reconexão;
- paginação/histórico de mensagens;
- notificações essenciais;
- bloqueio e proteções básicas contra abuso.

Critério principal de sucesso da primeira fase:

> Duas contas, em dispositivos diferentes, devem conseguir conversar de forma natural, confiável e em tempo real pelo Jaa.

## NÃO implementar ainda

Enquanto a fase atual for Mensageria, é proibido antecipar implementação de:

- catálogo;
- loja pública e domínio personalizado;
- carrinho;
- pedidos;
- pagamentos;
- logística;
- rastreamento;
- feed;
- posts;
- curtidas;
- comentários;
- sistema de recomendação;
- IA para interpretar pedidos.

A arquitetura deve **permitir a evolução**, mas não devemos criar código, tabelas ou abstrações sem necessidade atual apenas porque serão úteis no futuro.

Exceção: decisões estruturais fundamentais que evitam uma futura quebra de arquitetura, especialmente o conceito de identidade/remetente, podem existir desde o início.

---

# 3. Roadmap Arquitetural

A evolução prevista é:

1. Mensageria;
2. Empresas e identidades empresariais;
3. Catálogo e pedidos na loja pública e dentro da conversa;
4. Pagamentos;
5. Entregas e rastreamento;
6. Feed e publicações;
7. Recursos inteligentes/IA.

Uma etapa só deve ser implementada quando for explicitamente iniciada.

## Decisões de produto aprovadas para fases futuras

Registradas para orientar a arquitetura; **não implementar antes da etapa correspondente**.

### Domínio único de Pedido

O Jaa terá **um único domínio de Pedido**. Um Pedido Jaa poderá ter como origem:

- Chat;
- Loja pública;
- Catálogo;
- Feed/post com produto ou oferta vinculada.

Independentemente da origem, **não existirão sistemas de pedido separados**. Todas as origens convergem para o mesmo domínio (a origem é um atributo do pedido, não um sistema próprio):

```text
ORIGEM → PEDIDO JAA → ACOMPANHAMENTO EM TEMPO REAL
```

O acompanhamento deverá permitir a evolução de estados como:

```text
PEDIDO RECEBIDO → CONFIRMADO → EM PREPARAÇÃO → PRONTO → SAIU PARA ENTREGA → EM ROTA → ENTREGUE
```

Esse fluxo já está implementado (seção 7, "Operação do pedido"), com o desvio terminal **CANCELADO**. Pedidos poderão surgir da conversa ou da loja pública, sempre no mesmo domínio.

Quando a modalidade logística permitir, o acompanhamento poderá incluir a localização do entregador no mapa em tempo real e a previsão de chegada (seção 16).

### Pagamento na primeira versão: na entrega

Na primeira versão **não haverá pagamento dentro do Jaa**. O pagamento acontece **na entrega**, conforme a operação da empresa. Portanto, não implementar Stripe, Pix, cartão online, checkout financeiro, carteira, dados bancários ou qualquer transação financeira até nova decisão de produto.

Ao criar o pedido (etapa futura), o cliente informa a **forma pretendida de pagamento na entrega**, como instrução do pedido:

- **DINHEIRO**: pode informar **"troco para"** (ex.: total R$ 9,00, troco para R$ 10,00) para a empresa/entregador levar troco. O valor usa a mesma representação monetária segura (centavos inteiros);
- **CARTÃO**: registra apenas "Pagamento na entrega: Cartão". **Nunca** pedir número, validade, CVV, senha, token ou qualquer credencial financeira; o pagamento é presencial, com a solução da própria empresa/entregador.

Isso já está modelado e implementado na criação do pedido (seção 7, "Carrinho e Pedido Jaa").

---


# 8. Multitenancy

O Jaa utilizará um modelo híbrido.

## Global

Usuários pessoais pertencem à plataforma Jaa e não a um tenant empresarial.

## Empresas

Empresas/organizações funcionarão como tenants lógicos.

Conta autenticável, identidade pessoal, empresa e permissões empresariais são conceitos separados. Uma mesma conta poderá futuramente operar uma ou mais empresas quando possuir autorização, sem transformar a identidade pessoal em identidade empresarial. Pertencer à equipe de uma empresa nunca concede acesso às conversas ou aos dados pessoais do proprietário.

Cada empresa será uma unidade de isolamento comercial. Quando esse domínio for implementado, dados empresariais deverão carregar uma referência interna confiável à empresa correspondente, conceitualmente `empresaId`/`empresa_id` quando aplicável. Isso inclui, no futuro, produtos, categorias, pedidos, configurações comerciais, identidade visual, logística própria, catálogo, funcionários, permissões empresariais e demais dados privados da operação.

Toda consulta ou mutação empresarial deverá validar o escopo da empresa no servidor. Nunca confiar apenas em um `empresaId` enviado pelo cliente: o servidor deve confirmar que a conta/identidade autenticada possui autorização para operar aquela empresa.

## Banco compartilhado

A arquitetura inicial será multiempresa em PostgreSQL compartilhado. O isolamento deverá existir no domínio, banco, repositórios, casos de uso e autorização, permitindo que a evolução do núcleo beneficie todas as empresas.

Não criar:

- um banco por empresa;
- uma aplicação por empresa;
- duplicação de tabelas por empresa.

Autorização obrigatória e índices adequados fazem parte do isolamento. Não antecipar Row Level Security nem outra estratégia específica apenas por esta decisão; a estratégia concreta será definida quando o domínio empresarial for implementado.

## Loja pública por empresa

Cada empresa poderá futuramente possuir uma loja pública dentro da mesma aplicação Web do Jaa. O formato inicial aprovado é:

```text
jaa.com.br/loja/<slug-da-empresa>
```

Exemplo: `jaa.com.br/loja/pizzaria-oasis`.

O slug identifica publicamente a loja, mas não substitui o identificador interno da empresa e nunca deve ser usado sozinho como mecanismo de autorização. A mesma aplicação Web deverá resolver o slug, localizar a empresa e renderizar o catálogo, as configurações e a identidade visual correspondentes. Não haverá site, base de código, aplicação ou catálogo separado para cada empresa.

A URL poderá ser aberta no navegador sem o aplicativo Jaa instalado e compartilhada por WhatsApp, Instagram, Google, redes sociais, QR Code e outros canais. A política sobre quais ações comerciais exigirão conta ou login será definida quando essa etapa for implementada.

## WhatsApp como canal de aquisição

O Jaa não dependerá de a empresa abandonar o WhatsApp. A empresa poderá manter seu atendimento atual e compartilhar, inclusive em resposta automática, o link público da loja:

```text
WhatsApp → link público /loja/<slug> → loja Web Jaa → catálogo/pedido
```

O link público funcionará como porta de entrada externa para o ecossistema Jaa.

## Mesmo domínio comercial na Web e no Chat

A loja Web e o chat Jaa deverão futuramente consumir o mesmo domínio comercial, sem duplicar catálogo ou pedido:

```text
WhatsApp/Instagram/Google → URL pública → Loja Jaa ─┐
                                                     ├─→ mesmo Catálogo/Pedido
Chat Jaa → Empresa → Ver loja/produtos ─────────────┘
```

Pedidos iniciados por linguagem natural dentro da conversa poderão existir posteriormente, mas não devem ser implementados agora. A visão futura permanece:

```text
POST → INTERESSE → CHAT → PRODUTO → PEDIDO → PAGAMENTO
```

## Domínio próprio futuro

A arquitetura deverá permitir que uma empresa utilize futuramente domínio próprio, como `pizzariaoasis.com.br`, resolvendo para a mesma empresa, catálogo e infraestrutura do Jaa. Isso não deverá duplicar banco, aplicação ou catálogo. Domínios personalizados não devem ser implementados agora.

---


# 32. Decisões que NÃO estão fechadas ainda

Não inventar decisão para os itens abaixo. Eles serão definidos quando necessários:

- ~~provedor de PostgreSQL em produção~~ — decidido: Neon, região São Paulo (seção 5, "Banco");
- hospedagem final da API;
- ~~storage de arquivos privados~~ — decidido: Cloudflare R2, bucket `jaa-privado` com leitura por URL assinada (seção 23); o modelo de anexos de mensagem ainda será definido na etapa de mídia;
- push notification provider/configuração final;
- **plano/contrato comercial do provedor de rotas em produção** (Mapbox é o primeiro provedor implementado, com token opcional e fallback local; falta decidir limites, custo e os termos para exibir o traçado sobre mapas de outro fornecedor), e a compatibilidade manual entre zonas ainda não é enriquecida por análise real de percurso;
- provedor de mapas/geocodificação para PRODUÇÃO (hoje: Leaflet + tiles OSM na Web e geocodificação opcional compatível com Nominatim, ambos livres e sem chave; a política de uso do OSM não cobre volume de produção, então o serviço definitivo será escolhido quando houver escala — sem inventar credenciais);
- infraestrutura de filas;
- Redis;
- mecanismo de busca (decidido para toda a busca unificada: PostgreSQL com pg_trgm + unaccent, seção 14; motor externo só com nova decisão);
- ~~pagamentos online futuros~~ — decidido em 2026-12-08: **Central de Pagamentos** multiprovedores (`pagamentos.md`), com o dinheiro direto na conta do recebedor, Pix direto preservado e o Mercado Pago como primeiro provedor externo, por etapas autorizadas; fora dela, o pagamento continua na entrega (seção 3);
- biblioteca de styling mobile;
- infraestrutura final de rastreamento;
- estratégia de criptografia ponta a ponta, caso seja adotada;
- ~~cadastro (primeiro acesso) verificado só por e-mail~~ — decidido: a conta pode nascer por celular OU por e-mail (seção 5, "Conta por telefone OU por e-mail");
- ~~provedor de SMS comercial para entrega de OTP~~ — decidido: Comtele (seção 5, "Autenticação"); continuam em aberto a rota/plano contratado para produção e a revisão anti-abuso da seção 5 ("Antes de ativar SMS comercial").

Quando uma dessas decisões se tornar necessária, comparar opções de acordo com os requisitos reais do Jaa antes de adicionar tecnologia.

---
