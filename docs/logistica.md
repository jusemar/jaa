# Logística: endereço, entregadores, saídas, base, zonas, rotas e rastreamento

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

## Endereço e ponto de entrega (Fase 2)

**Duas informações diferentes, nunca equivalentes:** o endereço TEXTUAL diz como o local é conhecido (rua, número, complemento, bairro, cidade/UF, CEP, referência) e é do cliente; a COORDENADA confirmada diz "entregar exatamente aqui". Geocodificação erra número, condomínio tem entrada em outra rua e base cartográfica tem imprecisão — por isso:

- **o mapa NUNCA corrige o texto**: ajustar o pin não faz reverse geocoding nem troca rua, número, bairro ou CEP. Cliente informou "Rua X, 150"? Continua 150, ainda que o mapa ache que ali é o 142;
- **geocodificação ≠ confirmação**: o palpite só serve para ABRIR o mapa perto do lugar provável. Só a ação explícita "Confirmar ponto de entrega" grava `latitude`, `longitude` e `localizacao_confirmada_em`. Abrir o mapa não confirma nada;
- **o pin é ajustável** (marcador fixo no centro e o mapa se move embaixo dele — funciona com uma mão no celular) e continua ajustável depois ("Ajustar ponto no mapa"): nova confirmação substitui o ponto e a data;
- **localização do aparelho é só REFERÊNCIA**, pedida quando o cliente toca no botão, explicada na hora ("apenas para ajudar você a conferir o ponto") e **nunca armazenada**. Ela jamais vira o destino sozinha: pedir para a casa da mãe estando no trabalho é normal, e **estar longe não bloqueia o pedido** (nada de regra rígida de distância).

**Agenda privada** (`enderecos_cliente`): vários endereços por identidade PESSOAL, com apelido ("Casa", "Trabalho"). Endereço nasce **sem ponto**; o banco garante tudo-ou-nada (lat + long + data) e faixas válidas (−90..90 / −180..180), com `numeric(9,6)` ≈ 0,11 m — precisão de navegação urbana **sem PostGIS**. Remoção é lógica (`arquivado_em`), porque pedidos antigos referenciam o endereço.

**Privacidade**: só o dono lista, cadastra, edita, arquiva e confirma (`/enderecos*`, identidade da sessão; endereço alheio é indistinguível de inexistente, 404). **Identidade empresarial não tem agenda de consumidor** (403) e **a empresa nunca acessa a agenda do cliente**: ela vê apenas o snapshot do endereço daquele Pedido.

**Reutilização e invalidação** (regra central em `enderecos/endereco.ts`, usada pela API e pela interface): endereço já confirmado é reutilizado direto nos próximos pedidos — sem mapa de novo. Mudar campo ESTRUTURAL (CEP, logradouro, número, complemento, bairro, cidade, UF) **invalida** a confirmação: as coordenadas são apagadas e a próxima utilização pede nova confirmação. Complemento entra na lista porque "Apto 302" → "Casa 2 dos fundos" pode ser outra entrada física; na dúvida, pedir de novo é melhor que entregar no lugar errado. Apelido é etiqueta pessoal e **não** invalida.

**Snapshot no Pedido** (`destinos_pedido`, 1:1 com o pedido): ao confirmar, o servidor copia do banco o endereço textual completo + a coordenada confirmada. Como nos itens, é histórico: editar o endereço salvo depois **não altera pedido nenhum**. `endereco_id` é referência auxiliar (`SET NULL`), não a fonte. Pedidos anteriores a esta etapa simplesmente não têm destino (`destino: null`) e continuam válidos — nada é inventado para eles.

**Servidor é autoridade**: o cliente envia só `enderecoId`; a API confere sessão → identidade pessoal → endereço é dele → ponto confirmado → monta o snapshot. Sem isso, 404 `ENDERECO_NAO_ENCONTRADO` ou 409 `LOCALIZACAO_NAO_CONFIRMADA`; o navegador nunca envia endereço nem coordenadas do pedido. Criação continua **atômica**: pedido + itens + destino + histórico inicial + card, tudo em uma transação.

**Fronteiras com fornecedores** (o domínio não conhece nenhum): `GeocodificadorEndereco` na API (implementação compatível com Nominatim/OpenStreetMap, ativada só por `GEOCODIFICACAO_URL`; sem ela nada externo é chamado e o mapa abre sem palpite) e `CriarMapaPonto` na Web (implementação Leaflet + tiles OSM, livre e sem chave, com URL configurável). Trocar de fornecedor — ou usar mapa nativo no Mobile — é escrever outra implementação.

**Mobile — mesma etapa, sem sair do pedido** (`apps/mobile/src/features/enderecos`): lista → "Adicionar novo endereço"/editar → formulário (mesmos campos; validação do contrato `criarEnderecoEntradaSchema`, CEP pelo servidor) → "Confirme onde devemos entregar" → o endereço é gravado pelas MESMAS rotas da Web (`POST /empresas/:id/enderecos` e `PATCH /enderecos/:id/empresas/:id`, texto + ponto juntos) e volta selecionado ao carrinho, que fica montado por baixo. O mapa do app (`mapa-ponto.tsx` + `lib/mapa-ponto.ts`) **não usa biblioteca nativa**: desenha os blocos de imagem do serviço de mapas (padrão OSM, `EXPO_PUBLIC_MAPA_TILES_URL`) com `expo-image` e a pessoa arrasta o mapa sob um marcador fixo no centro, com + / −; é a implementação do app para a fronteira de mapa, trocável por mapa nativo sem tocar em regra. "Usar onde estou agora" pede a localização só ao toque (`expo-location`) e nunca a envia. **Pendente**: validar o arraste do mapa em aparelho real (gesto dentro de rolagem) e decidir se o app terá mapa nativo.

**Preparado para o futuro, sem implementar agora**: a coordenada confirmada é a base de navegação do entregador, múltiplas entregas, ordenação/reordenação de rota, ETA e fila do cliente. Nada disso existia nesta etapa; múltiplas entregas, reordenação e fila vieram depois ("Saída de entrega"), e ETA continua fora. Web: etapa "Entregar em" no carrinho (antes do pagamento) e "Ver ponto no mapa" no detalhe do pedido; latitude/longitude cruas não são exibidas para pessoas. **Mobile**: a etapa de endereço do pedido existe (parágrafo acima).

## Entregadores e atribuição das entregas (Fase 2)

**Entregador é um VÍNCULO de uma pessoa com uma empresa** (`entregadores_empresa`), não um login paralelo e **não um administrador**. Dentro do vínculo há duas coisas diferentes: o **STATUS** (profissional, administrado pela empresa) e a **DISPONIBILIDADE** (operacional, decidida pelo entregador) — ver "Disponibilidade" abaixo. A conta continua sendo uma pessoa comum do Jaa (mesma identidade pessoal, mesmas conversas) que também entrega; o vínculo é por empresa, então a mesma pessoa pode entregar para várias — nada de "usuario.entregador = true".

**Permissões separadas**: OPERAR A EMPRESA (`membros_empresa` + permissões, agora com `gerenciar-entregadores`) é uma coisa; EXECUTAR ENTREGA é outra. Entregador não acessa produtos, preços, catálogo administrativo, pedidos da empresa, conversas, outros entregadores nem configurações — todas essas rotas respondem 404 para ele. Quem opera a empresa, por sua vez, não é cadastrado como entregador dela (409).

**Convite e consentimento**: a empresa convida pelo **@usuario público** (nunca busca por telefone; a empresa só vê nome e @usuario). O vínculo nasce `convidado` e só a própria pessoa aceita (vira `ativo`) ou recusa (`inativo`). A empresa liga/desliga (`ativo`/`inativo`), mas não "aceita" por ninguém. Reconvidar reutiliza o mesmo vínculo, preservando o histórico dele.

**Atribuição** (`atribuicoes_entrega`): a empresa atribui ao pedido um entregador dela que esteja **ATIVO E DISPONÍVEL**. Só quando o pedido está **pronto**, **saiu_para_entrega** ou **em_rota** — antes disso não há o que atribuir, e terminal (entregue/cancelado) não aceita. **PRONTO → SAIU_PARA_ENTREGA exige entregador atribuído e ativo**, validado no servidor (409 `ENTREGADOR_NAO_ATRIBUIDO`); a interface só ajuda.

**Reatribuição e histórico append-only**: a linha sem `encerrado_em` é a atribuição ATUAL (índice único parcial: nunca dois entregadores atuais); reatribuir encerra a anterior e abre outra **na mesma transação**, inclusive com o pedido já em rota (imprevisto acontece). O histórico responde "14:30 Paulo, 14:45 Carlos, por qual operador", e **nunca é apagado** — mas **a autorização olha só a atribuição atual**: quem perdeu o pedido perde o acesso na hora. Concorrência: a empresa manda o entregador que via na tela; se mudou, 409 `ATRIBUICAO_CONFLITANTE` em vez de histórico incoerente.

**Revogação imediata**: desativar o vínculo encerra na hora as atribuições em aberto daquela pessoa (motivo "Entregador desativado"), e o pedido volta a não ter entregador — sem entregador não sai para entrega. Cancelar ou entregar o pedido também encerra a atribuição; o histórico permanece.

**O que o entregador vê** (`GET /entregas` e `/entregas/:pedidoId`, só o que está atribuído a ele AGORA): empresa, destino **snapshot** com o ponto que o CLIENTE confirmou (o entregador **nunca geocodifica de novo**), nome público do cliente, itens e como receber na entrega (dinheiro com "Troco para R$ X", ou cartão). Nada além disso: sem telefone do cliente, sem outros endereços, sem outras conversas, sem outros pedidos, sem histórico do cliente. Um entregador pode ter **várias entregas ativas ao mesmo tempo** (a rota com várias paradas vem depois). Entregue e cancelado saem da lista ativa.

**Máquina de estados continua única**: o entregador não confirma, prepara, marca pronto nem cancela. As ações próprias dele acontecem pela SAÍDA (seção "Saída de entrega": recusar, iniciar, reordenar, recalcular rota e concluir a próxima parada) e movem o pedido pela mesma máquina de estados, com os mesmos efeitos.

**Realtime** (`entrega:atualizada`, após o commit, só para as conexões do entregador envolvido — nunca broadcast): atribuição, mudança de status, reatribuição, cancelamento e revogação chegam sem F5; `entrega: null` significa "saiu da sua lista" e a tela remove o que ele não pode mais ver. O cliente não recebe nada disso: **trocas internas de entregador não são exibidas para ele** nesta etapa.

Web (técnica): agindo como a empresa há **Entregadores** (convidar por @usuario, ativar/desativar) e, no detalhe do pedido pronto, **Atribuir/Trocar entregador** com o histórico; a pessoa com vínculo vê **Minhas entregas**, separada da administração, com "Abrir no mapa" usando o ponto do pedido. **Mobile**: o entregador será principalmente móvel — contratos, API e autorização já são independentes do Next.js. A aba "Entregas" do app (`apps/mobile/src/features/entregas`) faz a MESMA operação da área "Minhas entregas" da Web, pelas mesmas rotas e eventos (`use-minhas-entregas.ts` escuta `saida:atualizada`, `entrega:atualizada`, `entregador:situacao` e o de vínculo; relê ao reconectar e ao voltar ao primeiro plano, sem consulta periódica): convites, disponibilidade por empresa, situação na base e na fila, presença na base com a localização do aparelho só com o app aberto (`use-presenca-na-base.ts`), rota liberada (SAIR PARA ENTREGA / Recusar rota, com confirmação), rota na rua (paradas, "Marcar como entregue" só na primeira, alterar ordem, recalcular rota), distância/tempo do trajeto quando há percurso real, itens, "Navegar" (abre o app de mapas do aparelho no ponto snapshot) e as conversas diretas de sempre com a empresa e com o cliente. O **mapa da rota** é Mapbox NATIVO (`@rnmapbox/maps`, plugin no `app.config.ts`), em tela própria (`tela-mapa-da-rota.tsx`): base, paradas numeradas (a próxima em destaque), a posição do próprio aparelho e o TRAÇADO REAL — a geometria que a API guardou na saída (`lib/mapa-rota.ts`, mesma condição da Web: provedor mapbox, percurso real, ordem atual; sem isso nenhuma linha). O app nunca calcula rota. O SDK é carregado sob proteção (`lib/mapbox-nativo.ts`): binário sem ele, ou sem `EXPO_PUBLIC_MAPBOX_TOKEN` (token PÚBLICO pk., em `apps/mobile/.env.local`), mostra um aviso no lugar do mapa. O mapa de ENDEREÇO do cliente continua com os blocos de imagem — não foi migrado. A tela é compacta: uma linha de estado por empresa com interruptor (`estadoEmUmaLinha`), localização em uma linha com "Ativar", ação principal única por rota, próxima parada em destaque, ações em pílulas (`acao-compacta.tsx`) e "Recusar rota" discreto. **Som de nova rota** (`use-aviso-nova-rota.ts` no layout das abas + `lib/aviso-nova-rota.ts`): um chamado de ~3 s (`assets/sons/nova-rota.wav`, volume máximo do player do app, sem mexer no volume do aparelho) que toca uma vez quando uma rota passa a ser do entregador, deduplicado pelo id da saída enquanto ela é dele; a primeira leitura depois de abrir o app só forma a memória. Só com o app ABERTO e agindo como pessoa — não é push. Pendente: itens com personalizações no contrato do entregador (hoje nome × quantidade, como na Web), presença na base com o app em segundo plano e validação de tudo isso em aparelho real.

### Disponibilidade operacional (por empresa)

**ATIVO ≠ DISPONÍVEL.** `status = ativo` diz que existe vínculo profissional válido ("esta pessoa entrega para nós"); `disponivel` diz que **ela está aceitando novas entregas desta empresa agora**. São decisões de donos diferentes: o vínculo é da empresa, a disponibilidade é de quem entrega.

- **é por empresa**, dentro do vínculo — nunca algo global como `usuario.disponivel`. Paulo pode estar disponível na Pizzaria A e indisponível na B, ou **disponível nas duas ao mesmo tempo**: o Jaa não escolhe por ele;
- **só o próprio entregador muda a sua** (`PATCH /entregas/vinculos/:id`, escopado pela conta da sessão). A empresa não tem rota para isso — tentar (empresa, outro entregador, estranho) é 404;
- **começa INDISPONÍVEL**: aceitar o convite cria o vínculo ativo, mas ninguém passa a receber entrega sem escolher ficar disponível. Vínculos anteriores à migration também começaram indisponíveis;
- **convite pendente e vínculo inativo não escolhem disponibilidade**; desativar o vínculo derruba a disponibilidade (o CHECK do banco exige `disponivel ⇒ ativo`), e reativar **não** a devolve — ele escolhe de novo;
- **NOVA atribuição e reatribuição exigem ATIVO + DISPONÍVEL**, conferido **dentro da transação** com a linha travada: a tela velha do gestor não burla nada, e a recusa (409 `ENTREGADOR_INDISPONIVEL`) **não mexe no entregador atual** do pedido. O seletor da interface já mostra só quem pode receber;
- **ficar indisponível ≠ perder o que já é seu**: as entregas já atribuídas continuam com ele, acessíveis e concluíveis — nada é cancelado, devolvido nem apagado. Só param as NOVAS atribuições. (Desativar o vínculo, por ser decisão administrativa, continua revogando as entregas em aberto — seção acima.);
- **privacidade entre empresas**: a Pizzaria A só sabe se Paulo está disponível *para ela*. Não descobre a disponibilidade dele em B, nem quantas entregas ele tem lá, nem quais empresas ele atende. O evento realtime `entregador:disponibilidade` vai **apenas** para a identidade da empresa daquele vínculo (nunca broadcast), e o gestor vê "Paulo está disponível para entregas." sem F5 — sem push real, que é etapa futura;
- **só dois estados**: disponível e indisponível. Nada de "ocupado", "em rota" ou "lotado" — capacidade e carga entram junto com rotas.

Web: a pessoa vê **"Empresas em que trabalho"** (uma linha por empresa, com 🟢/⚪ e o botão inverso) dentro da sua área; a empresa vê, por entregador, **Vínculo** e **Disponibilidade** separados.

Sequência das paradas, fila do cliente e reordenação estão implementadas na seção "Saída de entrega"; motor de rotas e rastreamento, nas seções "Motor de rotas real" e "Rastreamento durante a saída". **Continuam fora**: ETA e push.

## Saída de entrega (Fase 2)

**SaídaEntrega agrupa VÁRIOS pedidos de UMA empresa para UM entregador** (`saidas_entrega` + `paradas_saida`): é a operação real de sair com 5 pedidos, e a base da sequência e da fila. Uma saída **nunca mistura empresas** — se a mesma pessoa também leva pedidos de outra, aquilo é outra saída, invisível para esta. Uma empresa não sabe que ele tem saída em outra, quantas entregas são nem para onde.

**Duas máquinas de estado, sem concorrência**: o PEDIDO continua com a sua (recebido → … → entregue/cancelado) e a SAÍDA tem a dela (`statusSaidaSchema`: `em_formacao → aguardando_entregador → preparada → liberada_retirada → em_andamento → concluida`; os dois primeiros são da automação, seção "Zonas e despacho automático"). Iniciar a saída não é atalho: cada pedido PRONTO avança para `saiu_para_entrega` **pela máquina existente**, com histórico e realtime; `entregue` avança pedido a pedido.

**LIBERAÇÃO PARA RETIRADA**: a saída `preparada` (com entregador) vira `liberada_retirada` quando a empresa libera (`POST /empresas/:id/saidas/:saidaId/liberar`, permissão `gerenciar-logistica`; `.../fechar` é alias temporário) ou pela regra automática (`configuracoes_despacho.liberacao_automatica`, padrão ligada). Liberada ainda sem entregador, a saída guarda `liberada_em` e nasce `liberada_retirada` quando o despacho a atribuir.

**Ações do ENTREGADOR na própria saída** (identidade pessoal da sessão, só o entregador ATUAL; saída alheia = 404): `GET /entregas/saidas` e `/entregas/saidas/:id`; **recusar** (`POST .../recusar`, só em `liberada_retirada`: volta para `aguardando_entregador`, registra em `recusas_saida`, encerra as atribuições e o despacho tenta o próximo da fila); **iniciar** (`POST .../iniciar`, só em `liberada_retirada` → `em_andamento`); **reordenar** (abaixo); **recalcular rota** (seção "Motor de rotas real"); **concluir a próxima parada** (`POST .../paradas/:pedidoId/concluir`, só com a saída `em_andamento` e só a PRIMEIRA parada ativa; o pedido vai de `saiu_para_entrega`/`em_rota` para `entregue` pela máquina de estados). Não existe ação de "finalizar saída": ela se conclui sozinha (abaixo).

**Quem monta é a EMPRESA** (permissão `gerenciar-entregadores`), escolhendo pedidos elegíveis — desta empresa, **PRONTOS**, com destino confirmado e fora de qualquer saída ativa — e um entregador **ATIVO + DISPONÍVEL**. É tudo ou nada: se um pedido não pode entrar, nada é montado. A criação grava, **numa transação**, saída + paradas + a atribuição de cada pedido — a **atribuição continua sendo a fonte única** de "quem é o entregador atual"; a saída só agrupa e ordena. Índice único parcial garante **um pedido em no máximo uma saída ativa** (dois gestores disputando: um vence).

**A sequência do Jaa é SUGESTÃO, não ordem.** Com o motor de rotas configurado, ela vem de roteamento real a partir da base da empresa (seção 7, "Motor de rotas real"); sem provedor, continua a **aproximação local determinística** (vizinho mais próximo em linha reta), que devolve **só a ordem** — nada de distância, duração ou ETA, porque linha reta não é distância rodoviária. Em qualquer dos casos a interface diz "Sequência sugerida pelo Jaa" e **nunca** "melhor rota" ou "mais rápida".

**O ENTREGADOR reordena a própria sequência** (quem conhece a região é quem está na rua): só o entregador ATUAL da saída, e a nova ordem precisa conter **exatamente as paradas ativas, uma vez cada**. A reordenação é **versionada** (`versao_sequencia`): salvar com versão antiga devolve 409 `SEQUENCIA_DESATUALIZADA` e **nada é sobrescrito**. As paradas encerradas não são tocadas. A empresa **acompanha** a sequência (e vê a mudança sem F5), mas não reordena.

**Paradas e conclusão**: pedido entregue ou cancelado **encerra a parada** (sai da sequência ativa, continua no histórico com o motivo); quando não resta parada ativa, a **saída se conclui sozinha** (e a última posição rastreada dela é apagada).

**RETORNO À BASE** existe só como regra de PLANEJAMENTO: `exige_retorno_base` da saída (padrão da empresa em `configuracoes_despacho`, ou informado na montagem manual) faz a volta à base entrar na otimização, na distância/duração e no traçado (`rota.comRetorno`). **Não existe ação "cheguei à base"** e a saída não espera o retorno para concluir; voltar à fila acontece pela presença na base (seção "Base, presença e fila automática").

Pedido dentro de saída ativa **não é reatribuído individualmente** (409 `SAIDA_EM_ANDAMENTO`) — senão o pedido diria Carlos e a saída, Paulo; **transferir uma saída inteira para outro entregador é pendência**. Ficar indisponível depois **não desfaz** a saída recebida: só impede saídas e atribuições novas.

**"Atual/próxima" é posição operacional, não localização**: a primeira parada ativa da sequência. Ela não depende de GPS; a posição do entregador, quando existe, vem do rastreamento (seção "Rastreamento durante a saída") e é exibida com a idade da leitura, nunca como certeza.

**FILA DO CLIENTE (derivada, nunca a rota)**: o dono do pedido recebe apenas `situacao` + `entregasAntes` (`GET /pedidos/:id/fila` e evento `pedido:fila`). Ele **nunca** recebe a saída, a sequência, os endereços, os nomes ou os ids dos outros pedidos. Reordenar muda a fila de todos automaticamente, porque ela é derivada. **"Indo até você"** só quando a saída está **em andamento** e o pedido é a **primeira parada ativa** — é sequência, não GPS; antes da saída sair, o cliente vê "separado para a entrega".

**Realtime escopado**: `saida:atualizada` vai só para a identidade da EMPRESA e a do ENTREGADOR daquela saída; `pedido:fila`, só para o cliente daquele pedido. Nunca broadcast, e o cliente jamais recebe a saída completa.

**Auditoria**: a saída guarda quem a montou (conta, nunca serializada), quando, o entregador, a sequência inicial, início e conclusão; as paradas guardam encerramento e motivo. Reordenar **não apaga histórico** — muda posições.

## Base, presença e fila automática (Fase 2)

**TRÊS conceitos distintos, que nunca se confundem** (`estadoOperacional()` em `@jaa/contratos`): **VÍNCULO** (`status`: a empresa autoriza aquela pessoa), **DISPONIBILIDADE DECLARADA** (`disponivel`: ele aceita entregas DAQUELA empresa) e **PRESENÇA NA BASE** (`na_base`: a localização confirma que ele está lá). Daí os estados derivados **Indisponível**, **Disponível fora da base**, **Disponível na base** e **Com pendência operacional**; **só ATIVO + ACEITANDO + NA BASE + APTO** participa da fila.

**PONTO OPERACIONAL da empresa** (`bases_empresa`, 1:1 com a empresa): endereço **textual** + `latitude/longitude` confirmadas explicitamente no mapa + `raio_metros` configurável (padrão 150, entre 30 e 2000). Valem as **mesmas regras do endereço do cliente**: o mapa **não corrige** o texto digitado, a coordenada só passa a valer por **ação explícita** e mudar campo **estrutural** derruba a confirmação (mesma função `alteracaoInvalidaLocalizacao`). O **raio é a área da base** (detectar quem chegou) e **não** é região de entrega, taxa ou limite de atendimento. Sem ponto confirmado não há presença: a leitura é recusada com `BASE_NAO_CONFIGURADA`.

**Quem decide presença é o SERVIDOR.** O aparelho envia só o que MEDIU (`latitude`, `longitude`, `precisaoMetros?`, `medidaEm`) em `POST /entregas/vinculos/:id/localizacao`; **não existe "estouNaBase" enviado pelo cliente**. A API valida o vínculo (filtrado pelo `usuarioId` da sessão: ninguém envia localização por outra pessoa), descarta leitura **velha** (> 2 min), **futura** (> 60 s) ou **imprecisa** (> 200 m, ou incerteza maior que o próprio raio) com `LOCALIZACAO_IMPRECISA`, e só então calcula a distância até o ponto da base.

**Estabilização (histerese)**: são precisas **2 leituras consecutivas** dentro do raio para entrar e **2 além de 1,3× o raio** para sair. Uma única leitura ligeiramente fora **não** remove ninguém — oscilação de GPS perto da borda não pode tirar alguém da fila.

**PRESENÇA SÓ VALE COM CONFIRMAÇÃO RECENTE.** `na_base` é o que a última leitura concluiu; ele só VALE enquanto houver leitura aceita há no máximo `PRESENCA_VALIDADE_MAXIMA_MS` (3 min: os clientes enviam a cada 30 s com a tela aberta, ~1 por minuto numa aba em segundo plano; é a validade de uma leitura mais uma de folga). "Não sei onde está" nunca é "na base". A definição é ÚNICA e fica no banco (`presencaAtual` em `repositorio-fila.ts`, relógio do PostgreSQL): toda leitura (painel da empresa, situação do entregador, fila, posição) usa o estado EFETIVO, a transação que mexe na fila não deixa ninguém entrar ou ficar por um estado antigo, e o despacho só escolhe quem tem presença atual. A rotina periódica da API (`rotina-despacho.ts`, ~15 s) GRAVA a expiração (`expirarPresencasEPublicar`): tira da fila, registra o motivo "Presença sem confirmação recente" e avisa a empresa e cada entregador da fila (a posição anda). Vínculo e disponibilidade declarada não mudam; ao confirmar de novo (duas leituras), a pessoa entra no FIM da fila. **Presença em segundo plano (Mobile)**: para o entregador não perder o lugar ao bloquear a tela, o app tem uma SEGUNDA tarefa de localização (`lib/presenca-segundo-plano.ts` + regras puras em `lib/presenca-base.ts`), sobre a mesma infraestrutura do rastreamento (expo-location + expo-task-manager + serviço em primeiro plano, com as permissões já declaradas): uma leitura por minuto (cabem duas perdidas dentro dos 3 min), distância mínima zero (ele está parado), precisão alta (o servidor recusa incerteza maior que o raio). Liga só enquanto ele ACEITA entregas de alguma empresa e concedeu "permitir o tempo todo" (pedido por toque); desliga ao ficar indisponível em todas, sair da conta, começar uma entrega (`iniciarRastreamento` a pausa antes — nunca as duas tarefas juntas; `pararRastreamento` a retoma) ou quando o servidor responde que não há mais o que confirmar. Os vínculos a confirmar ficam no armazenamento seguro do aparelho (nenhuma coordenada é guardada). Sem a permissão, vale só com o app aberto e a tela diz isso. O rastreamento da saída em andamento é outro fluxo e não é afetado.

**PRIVACIDADE — a localização serve SOMENTE para presença.** Nenhuma coordenada de entregador é persistida (só `na_base`, o horário da última leitura e o contador da histerese) nem trafega no realtime. A empresa recebe **"Na base"/"Fora da base"**, nunca posição, mapa, trajeto ou histórico de percurso; o cliente **não** recebe nada disso. (Isto vale para a PRESENÇA; o rastreamento durante a saída em andamento é outro fluxo, com regras próprias — seção "Rastreamento durante a saída". ETA continua não implementado.)

**FILA AUTOMÁTICA por empresa**, ordenada pelo **momento de entrada** (`filaEntrouEm` = `now()` do banco, desempate por id): entra sozinho quem fica elegível, **sem o gestor confirmar chegada**, sem drag-and-drop e sem reordenação manual. Sai ao **receber/iniciar uma saída**, parar de aceitar, ter o vínculo inativado, sair da base ou ficar inapto. Concluir a saída **não obriga retorno nem desliga "aceitando"**; quem volta à base entra no **FINAL** da fila (a posição anterior não volta). A invariante é do BANCO (CHECK `entregadores_empresa_fila_exige_presenca`), então toda mudança operacional passa por **uma transação única** que muda o campo, reavalia a fila e grava o **histórico mínimo** (`historico_fila_entregador`: entrada, saída e motivo — sem localização).

**APTO PARA NOVA SAÍDA** (`apto_para_saida`) já existe como conceito e entra no estado derivado, mas **não há caixa financeiro**: nenhuma regra hoje torna alguém inapto. Cenário futuro previsto: entregador com muito **dinheiro de troco/recebimento** em mãos pode precisar acertar com a empresa antes de sair de novo — quando existir, será uma regra do domínio financeiro alimentando este mesmo campo, sem mudar fila nem presença.

**Painel da empresa**: o servidor devolve três grupos — `fila`, `foraDaBase` e `indisponiveis`; este último reúne TODOS os demais, inclusive quem está com rota (reservada ou na rua). A tela (`fila-apresentacao.tsx`) separa "Com rota" (Rota atribuída / Em entrega) de "Não aceitando entregas", para um entregador com rota não parecer fora do ar. A regra de fila e despacho não mudou.

**Rotas e realtime**: `GET|POST /empresas/:id/base`, `POST /empresas/:id/base/localizacao` (permissões `ver-empresa`/`editar-empresa`), `GET /empresas/:id/operacao` (`gerenciar-entregadores`), `POST /entregas/vinculos/:id/localizacao` e `GET /entregas/situacao` (do próprio entregador). O evento `fila:atualizada` leva o painel só à identidade da EMPRESA; `entregador:situacao` leva a situação própria só à identidade do ENTREGADOR — nunca broadcast, e uma empresa não descobre a operação da outra (404 para quem não opera). Estar na base de uma empresa **não** coloca ninguém na fila de outra.

**Pagamento continua na entrega** (DINHEIRO/CARTÃO). No carrinho, **Pix online** e **Cartão online** aparecem apenas como lembrete visual **desabilitado ("Em breve")**, como as mídias do chat: sem gateway, cobrança, QR, token, webhook ou dado bancário (seção 32).

## Zonas e despacho automático (Fase 2)

**ZONA DE ENTREGA é um POLÍGONO da EMPRESA** (`zonas_entrega`: vértices em `jsonb`, sem PostGIS), desenhado no mapa tocando nos cantos — não é bairro, CEP nem raio, e **nunca é compartilhada entre empresas**. O servidor valida geometria (polígono simples, sem laço nem área nula) e **recusa sobreposição entre zonas ATIVAS** (`ZONAS_SOBREPOSTAS`, dizendo qual conflita), porque área comum tornaria a classificação ambígua; zonas **vizinhas que só dividem a divisa são permitidas**. Zona desativada continua no histórico e para de classificar. As mesmas funções puras (`pontoDentroDaZona`, `zonasSobrepoem`, `classificarPonto`) valem no servidor e na interface, e a BORDA conta como dentro — a classificação é determinística, sem depender de arredondamento.

**O CLIENTE NÃO ESCOLHE ZONA.** Quando o pedido fica **PRONTO**, o servidor o classifica pelo **PONTO SNAPSHOT do destino** (o que o cliente confirmou naquele pedido): editar o endereço salvo depois não reclassifica nada. Ponto que não cai em zona nenhuma **não é encaixado à força**: vira **pendência explícita** ("Pedido fora das zonas configuradas") para o gestor tratar à mão. **Sem zona ativa, a automação fica inteira desligada** e a montagem manual segue como antes — é assim que a empresa opta por entrar na automação.

**Configuração por EMPRESA** (`configuracoes_despacho`): **máximo de pedidos por saída** (padrão 5, entre 1 e 15) e **tempo máximo de formação** (padrão 15 min, entre 1 e 180), além de **permitir combinar zonas**. Nada disso é regra universal do Jaa: 5 e 15 são só padrões.

**SAÍDA EM FORMAÇÃO** é o novo primeiro estado da saída (`em_formacao → aguardando_entregador → preparada → liberada_retirada → em_andamento → concluida`; a saída montada à mão continua nascendo **preparada**). Só a saída EM FORMAÇÃO aceita pedido, e existe **no máximo uma por zona** (índice único parcial): o próximo pedido da zona entra na que já está aberta. Ela **fecha quando ocorrer primeiro** a quantidade máxima **OU** o tempo máximo — nunca as duas condições juntas. O relógio começa no PRIMEIRO pedido e o **prazo é persistido** (`prazo_formacao_em`).

**REGRA ABSOLUTA**: depois de FECHADA — e muito mais depois de INICIADA — a saída **nunca** recebe pedido novo, nem da mesma zona, nem "no caminho", nem segundos depois. O pedido seguinte abre a próxima formação. Entrar em formação **não avança o status do pedido**: ele continua PRONTO até o início real da saída, que segue usando a máquina de estados existente.

**COMBINAÇÃO CONTROLADA**: vencido o prazo com capacidade sobrando e "combinar" ligado, a saída pode absorver pedidos de outra formação da MESMA empresa cuja zona o gestor marcou como **compatível** (`compatibilidades_zona`, par normalizado e simétrico). É decisão EXPLÍCITA, não inferência: **sem motor rodoviário o Jaa não afirma que duas zonas ficam no caminho uma da outra** e a interface nunca diz "melhor rota", "mais rápida" ou ETA. A escolha entre candidatas é determinística (**pedido mais antigo primeiro**, desempate pelo id), o **limite de capacidade continua valendo** e o excedente permanece na formação de origem.

**DESPACHO pelo PRIMEIRO APTO DA FILA**: a fila automática da base (seção "Base, presença e fila automática") é a autoridade — entra na conta só quem está **ATIVO + ACEITANDO + NA BASE + APTO** e sem saída em aberto. **Ninguém fora da base é escolhido.** A atribuição acontece numa transação com **trava por empresa** (`pg_advisory_xact_lock`), então duas saídas fechando ao mesmo tempo nunca ficam com a mesma pessoa; a atribuição da saída continua gravando `atribuicoes_entrega` (fonte única de "quem está com o pedido") e o entregador sai da fila. **Sem ninguém elegível a saída fica "aguardando entregador"** — nada é cancelado, nenhum pedido volta atrás — e quando alguém entra na fila o despacho acontece **na hora**, priorizando a saída cujo **pedido espera há mais tempo** (desempate estável), para nenhuma zona ficar sempre atrás.

**ATRIBUIR ≠ INICIAR**: a saída atribuída fica reservada para aquela pessoa; "Iniciar saída" continua sendo o evento operacional explícito — feito pelo ENTREGADOR, depois da liberação para retirada — que avança cada pedido para `saiu_para_entrega`.

**O TEMPO É DO SERVIDOR**: o prazo vive no banco e uma **rotina periódica da API** (`rotina-despacho.ts`, ~15 s) processa o que venceu; a reconciliação também roda em pontos naturais (pedido ficando pronto, entregador entrando na fila, gestor abrindo o painel). Nada depende de navegador aberto, `setTimeout` na tela ou F5 — e **reiniciar a API não perde vencimento**. Não foi preciso introduzir fila, worker ou agendador externo (seção 22).

**Gestor no controle**: ele continua montando saída à mão, pode **fechar antecipadamente** uma formação e vê tudo agrupado (em formação / aguardando entregador / atribuídas / em andamento) com as pendências fora de zona. A intervenção nunca fura capacidade, empresa, máquina de estados nem saída já iniciada.

**Permissões e realtime**: `ver-logistica` e `gerenciar-logistica` (separadas de `gerenciar-entregadores`) autorizam zonas e configuração; empresa sem acesso recebe 404, e entregador e cliente **não têm nenhuma rota aqui**. O evento `despacho:atualizado` vai só para a identidade da EMPRESA; `saida:atualizada` continua indo para empresa e entregador daquela saída (sem entregador ainda, só para a empresa), e o cliente segue recebendo apenas `pedido:fila` com a posição do próprio pedido.

## Motor de rotas real (Fase 2)

**MotorDeRotasJaa é a fronteira**: o domínio (saída, pedidos, zonas, base) fala em **origem, paradas, sequência, percurso e estado do cálculo**; nenhum endpoint, parâmetro ou formato de fornecedor aparece fora da implementação do provedor. Mapbox é o PRIMEIRO provedor — trocar por outro é escrever outra implementação de `ProvedorRoteamento`, sem tocar em pedido, saída ou zona.

**Duas operações separadas, de propósito**: OTIMIZAR ("em que ordem visitar?") e PERCURSO ("qual o caminho real NESTA ordem?"). Elas não são a mesma coisa e nunca são chamadas juntas por engano.

**ORIGEM = base confirmada da EMPRESA**, nunca a localização do navegador ou do usuário. Única exceção: no "recalcular rota" pedido pelo entregador com a saída `em_andamento`, o percurso parte da **última posição rastreada** se ela tiver no máximo 60 s e precisão informada de até 50 m (`origemDoRecalculo`); senão, da base. `rota.origem` guarda a base histórica e `rota.inicio`, de onde partiu o cálculo atual. A origem é **snapshot na saída** (`saidas_entrega.origem_latitude/longitude`): mudar a base depois não reescreve uma saída já planejada, em andamento ou histórica. **PARADAS = pontos snapshot dos pedidos** — nada é geocodificado de novo e o texto do endereço nunca muda.

**Limitação REAL do Mapbox, tratada e documentada** (`provedor-mapbox.ts`): a Optimization API v1 só resolve "destino final livre" com viagem CIRCULAR; com `roundtrip=false` ela exige um destino escolhido, e no Jaa o entregador, por padrão, **não volta à empresa** (quando a saída exige retorno, a volta à base entra no cálculo — seção "Saída de entrega"). Estratégia: pedir a ORDEM com `roundtrip=true&source=first&destination=any`, **descartar a volta** e calcular o percurso **ABERTO** dessa ordem na Directions API. O Jaa não finge que o Mapbox otimizou uma rota aberta — por isso a interface diz "sequência sugerida" e "percurso calculado pelas ruas", nunca "melhor rota" ou "rota mais rápida".

**Capacidade do fornecedor é limite do motor**: Optimization aceita 12 coordenadas (origem + 11 paradas) e Directions 25 (origem + 24). Acima disso o motor **nem chama**: nenhum pedido é truncado, nenhuma parada some e a saída fica em fallback com o motivo `capacidade_excedida`.

**A ordem do ENTREGADOR prevalece**: quando ele reordena, o motor só **recalcula o percurso** daquela ordem — nunca reotimiza, o que desfaria a escolha de quem está na rua. A reotimização só acontece quando o PRÓPRIO entregador pede **"recalcular rota"** (`POST /entregas/saidas/:id/recalcular-rota { versaoSequencia }`, em `preparada`, `liberada_retirada` ou `em_andamento` e com pelo menos 2 paradas ativas): o Jaa escolhe de novo a ordem das paradas ativas e **substitui** a sequência atual, inclusive a manual, com a versão conferida antes de chamar o provedor e de novo ao gravar. O versionamento/conflito da sequência continua igual, e `rota.versaoSequencia` diz para qual ordem o percurso vale (reordenou → o percurso envelhece e a tela avisa em vez de desenhar traçado errado).

**Fallback: o provedor não é ponto único de falha.** Timeout, erro HTTP, resposta inválida, capacidade excedida, token ausente ou base sem ponto confirmado → a operação **continua** com a aproximação local determinística, o estado vira `aproximacao_local` e o motivo fica registrado. Em fallback **não existem distância, duração nem geometria**: o Jaa não inventa número nem desenha linha reta fingindo ser rua (CHECK no banco garante isso).

**Custo sob controle**: o provedor é chamado só em **momentos operacionais** — ao **planejar a saída** (fechamento automático ou criação manual), ao **recalcular o percurso** depois da reordenação do entregador e quando o entregador toca em **"recalcular rota"**. Posição de GPS chegando **nunca** chama o provedor. Ler a saída, listar, renderizar tela, dar F5 ou receber evento de realtime **nunca** chama rota. Cada chamada (ou recusa) vira uma linha em `consumos_roteamento` (empresa, saída, provedor, operação, resultado, nº de paradas, duração) — observabilidade para responder "quanto a Empresa X consumiu no período?", sem faturamento nesta etapa.

**Segurança e multiempresa** continuam valendo: o token do provedor é **segredo de servidor** (`MAPBOX_TOKEN`), nunca vai ao Web/Mobile e não aparece em log; rota, percurso e consumo são escopados por empresa; o **cliente não recebe rota, geometria nem nada das outras paradas** (para ele segue existindo só a fila derivada); o **entregador mantém** acesso à própria saída e sequência.

**Mapa**: os mapas de ROTA (entregador e Logística → Operação, na Web; "Minhas entregas", no app) são **Mapbox** e desenham a MESMA geometria que a API guardou na saída — só quando existe percurso real ATUAL do provedor mapbox (o traçado de um fornecedor não vai sobre o mapa de outro). Em fallback nenhuma linha é desenhada. Web: `mapa-percurso-mapbox.tsx` (token público `NEXT_PUBLIC_MAPBOX_TOKEN`); o antigo componente Leaflet da Operação saiu. Mapas de ponto (endereço, base, zonas) seguem com a implementação que já tinham.

**Trecho e PREVISÃO para o cliente da vez.** O acompanhamento do cliente (`acompanhamentoPedidoSchema.rota`) leva, só quando a entrega dele é a atual e há posição recente, o TRECHO da rota real já guardada na saída que vai do entregador até o destino dele (`trechoAteODestino`, em `@jaa/contratos`, chamado só no servidor; nenhuma chamada nova ao provedor): geometria recortada (o que ficou para trás e as próximas entregas ficam de fora; teto de 240 pontos), distância do trecho e **previsão** = a mesma fração da duração calculada pelo provedor. Só com percurso real da ordem atual e com entregador e destino sobre o traçado; fora disso `rota: null` e o mapa mostra só os dois pontos — nenhuma linha reta nem número inventado. A tela escreve "Previsão" (não é horário prometido) e "Distância". O mapa do cliente é **Mapbox** na Web (`mapa-entrega-cliente.tsx`; era o último em Leaflet/OSM) e Mapbox nativo no app, com a moto do entregador, o destino e a linha do trecho; o mapa de CONFIRMAÇÃO DE ENDEREÇO continua como estava.

**Duração ≠ ETA.** A duração é do TRAJETO, sempre rotulada assim: não inclui preparo, espera na porta nem a fila de entregas. O ETA do cliente (GPS + rota restante + paradas anteriores) é etapa futura e não existe hoje; o rastreamento durante a saída já existe (seção abaixo), mas não produz ETA.

## Rastreamento durante a saída (Fase 2)

**Só DENTRO da operação**: o servidor aceita posição apenas do entregador ATUAL de uma saída **`em_andamento`** (`POST /entregas/saidas/:saidaId/posicao`, identidade pessoal da sessão; a empresa vem da saída, nunca do cliente). Saída alheia = 404; saída não iniciada ou encerrada = 409 `SAIDA_NAO_ESTA_EM_ANDAMENTO` (sinal para o aparelho parar); leitura velha, futura ou imprecisa = 409 `LOCALIZACAO_IMPRECISA`; leitura mais antiga que a atual = 202 `{ aplicada: false }`. O aparelho envia só o que MEDIU (`enviarPosicaoEntradaSchema`), nunca "estou entregando".

**Política compartilhada** (`POLITICA_RASTREAMENTO` + `decidirEnvioDePosicao` em `@jaa/contratos`, iguais no aparelho e no servidor): uma atualização útil a cada 10–20 s, descarta leitura com precisão pior que 100 m, ignora deslocamento menor que 30 m, envia "sinal de vida" no intervalo máximo e mantém no aparelho uma fila offline de no máximo 5 posições.

**Posição ATUAL, não trilha**: `posicoes_saida` guarda **uma linha por saída** (a última válida, com `capturada_em` do aparelho e `recebida_em` do servidor); não há histórico de percurso. Quando a saída se conclui, a posição é apagada.

**Quem recebe** (evento `entrega:posicao`, após gravar): a EMPRESA daquela saída e o próprio ENTREGADOR. Reconexão: `GET /entregas/saidas/:id/posicao`, `GET /empresas/:id/saidas/:saidaId/posicao` e `GET /empresas/:id/posicoes` (só saídas em andamento). O CLIENTE recebe, em `GET /pedidos/:id/acompanhamento` e no evento `pedido:acompanhamento`, a fila derivada, a identidade pública do entregador atual e **a posição dele somente quando a entrega do cliente é a parada atual** — nunca rota, destinos ou dados das outras paradas. A interface mostra a idade da posição (`rotuloUltimaPosicao`) e o Web desenha, para o cliente, só dois pontos: entregador e destino dele.

**Mobile** (`apps/mobile/src/features/entregas`): `expo-location` + `expo-task-manager`, com background (foreground service no Android, indicador azul no iOS) quando a pessoa concede "sempre", e coleta em primeiro plano quando só concede "durante o uso"; a interface mostra a situação real (`SituacaoRastreamento`). Liga só com saída em andamento e para quando ela termina ou quando o servidor responde 409/404.

**Permissões Android do rastreamento** (`app.config.ts`): além das de localização e do serviço em primeiro plano, **`RECEIVE_BOOT_COMPLETED` é obrigatória** — o expo-task-manager agenda um job PERSISTENTE (`setPersisted(true)`) e, sem ela, o app FECHA ao ligar a localização em segundo plano; a biblioteca não a declara. `POST_NOTIFICATIONS` (Android 13+) mostra o aviso "Entrega em andamento". Binário anterior à correção é detectado (`binarioSuportaSegundoPlano`) e fica só com o app aberto, em vez de fechar. Mudança de permissão/plugin = novo Development Build.

**Pendências conhecidas**:

- o estado local do rastreamento no Mobile (saída rastreada, última posição enviada e fila offline) fica **em memória**: se o sistema encerrar o processo, a tarefa de background perde a saída e **deixa de enviar posições sem avisar**. Precisa de persistência;
- background exige development build (o Expo Go não representa o comportamento real) e ainda não foi validado em aparelho real;
- a situação `degradado` existe no contrato, mas o Mobile ainda não a produz;
- sem ETA, sem push e sem histórico de percurso (decisões mantidas).


# 16. Rastreamento de Entregador — DECISÃO FUTURA IMPORTANTE

Embora não pertença à Fase 1, o Jaa terá rastreamento de entregador em tempo real como recurso crítico da logística.

A aplicação principal continuará em React Native + Expo.

Quando a etapa de logística for iniciada, será permitido e esperado utilizar código nativo quando isso melhorar confiabilidade:

- Kotlin no Android;
- Swift no iOS;
- integração pelo Expo Modules API ou mecanismo nativo adequado e suportado na época.

O rastreamento deverá ser tratado como infraestrutura crítica e considerar:

- localização em segundo plano;
- tela apagada;
- economia de bateria;
- permissões do sistema;
- perda de internet;
- buffer e reenvio;
- frequência adaptativa;
- precisão;
- consumo de bateria;
- suavização de posições no mapa;
- detecção de localização antiga;
- segurança;
- privacidade;
- início e fim explícitos do período de rastreamento.

Nunca rastrear continuamente uma pessoa fora do contexto autorizado de entrega ativa.

Estado atual: a primeira versão existe em JavaScript com `expo-location`/`expo-task-manager`, sem código nativo próprio (seção 7, "Rastreamento durante a saída", com as pendências). Módulo nativo (Kotlin/Swift) só entra se a validação em aparelho real mostrar necessidade.

---
