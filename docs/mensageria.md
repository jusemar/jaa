# Mensageria: mensagens, estados, notificações, push, mídia, presença e lista

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

# 14. Mensageria — Regras Arquiteturais

Mensagens são dado crítico.

A arquitetura deve considerar desde o início:

- identificador único da mensagem;
- identificador gerado pelo cliente para evitar duplicação em reenvios;
- persistência no servidor;
- confirmação de recebimento pelo servidor;
- ordenação consistente;
- paginação por cursor para histórico;
- reconexão;
- idempotência;
- autorização de participação na conversa;
- estados de entrega/leitura;
- tratamento de conexão instável.

## Regra essencial

Evento realtime recebido não substitui persistência.

O servidor é a autoridade final sobre a existência e estado persistido de uma mensagem.

Não confiar somente na memória do processo ou no socket aberto.

## Histórico

Para mensagens, preferir paginação por cursor. Evitar paginação por offset em históricos extensos.

## Idempotência

Repetir uma tentativa de envio após perda de conexão não pode criar várias cópias da mesma mensagem.

## Implementação atual (Fase 1)

Núcleo de mensagens de texto 1:1 entre identidades pessoais:

- modelo `conversas` → `participantes_conversa` (identidades, nunca contas) → `mensagens`;
- conversa direta: exatamente duas identidades; chave canônica única do par (A↔B = B↔A), resistente a criação concorrente; aberta pelo `@usuario` do destino;
- o banco garante que o remetente participa da conversa (FK composta com participantes);
- **enviar é comando HTTP autenticado** (`POST /conversas/:id/mensagens`); o Socket.IO só entrega o evento `mensagem:nova` depois do commit no PostgreSQL. Não há segunda forma de enviar;
- remetente e leitor são sempre a identidade da sessão; quem não participa recebe 404, sem revelar se a conversa existe;
- idempotência: `idCliente` gerado pelo cliente por tentativa, único por remetente; retry devolve a mensagem existente, sem nova cópia nem novo evento;
- histórico por cursor (`antesDe` = id da mensagem mais antiga recebida), em ordem determinística por id;
- texto de 1 a 4000 caracteres, sem conteúdo só com espaços, validado em `@jaa/contratos` e no banco.

## Resposta a uma mensagem (Fase 1)

- `mensagens.mensagem_respondida_id` (nulo = mensagem comum) com **FK composta** `(conversa_id, mensagem_respondida_id) → mensagens(conversa_id, id)`: o banco garante que a original existe e é da **mesma conversa**; CHECK impede responder a si mesma; índice parcial sustenta a FK;
- a referência aponta para a mensagem (qualquer tipo): responder foto, áudio, produto ou pedido no futuro reutiliza a mesma coluna; muda só a prévia, discriminada por `tipo`;
- exclusão é **lógica (tombstone)** (seção "Edição e exclusão"): a linha original permanece, a FK continua válida e a referência passa a indicar `excluida: true` sem conteúdo. Por isso a FK é `NO ACTION`, sem cascata nem `SET NULL`; `NO ACTION` também permite apagar em uma instrução mensagens que se referenciam (limpezas de teste);
- envio: `mensagemRespondidaId` opcional em `POST /conversas/:id/mensagens`, no mesmo fluxo validar → persistir → commit → `mensagem:nova` (sem evento próprio). Inexistente ou de outra conversa (mesmo que o remetente participe dela) → 404 `MENSAGEM_RESPONDIDA_NAO_ENCONTRADA`, sem distinguir os casos. A referência faz parte da tentativa: mesmo `idCliente` com referência diferente/ausente → 409 `ID_CLIENTE_REUTILIZADO`;
- leitura: toda `Mensagem` traz `mensagemRespondida` (null ou `{ id, remetente: { identidadeId, nomeExibicao }, tipo, previaConteudo, conteudoTruncado }`), montada por subconsulta pela PK (sem N+1) no histórico, no envio, em `mensagem:nova` e na lista. Não depende de a original estar na página carregada. Só dados públicos da identidade;
- a prévia é limitada pela API a 300 caracteres (payload previsível; a original não muda); a UI limita a duas linhas e adiciona reticências. "Você" é decidido no cliente comparando identidades;
- lista de conversas mostra só o conteúdo da nova mensagem, sem reproduzir a referência.

## Estados de entrega e leitura (Fase 1)

Ciclo `enviada → entregue → lida`, com significados distintos:

- **enviada**: a API persistiu a mensagem (commit). Falha no banco não gera mensagem nem evento;
- **entregue**: um cliente autenticado da identidade destinatária **confirmou** que recebeu/processou a mensagem. Persistir, `emit()`, socket conectado ou usuário online **não** contam;
- **lida**: o destinatário, com a conversa aberta e visível, confirmou leitura.

Modelagem (fatos que só crescem; nenhum estado gravado na própria mensagem):

- `recebimentos_mensagem (mensagem_id, destinatario_identidade_id)` PK, com `conversa_id` e FKs compostas garantindo que a mensagem é daquela conversa e o destinatário participa dela. Uma linha por mensagem × destinatário: vale para 1:1 e grupos. Várias abas/dispositivos confirmam a mesma linha (`ON CONFLICT DO NOTHING`); rastrear por dispositivo no futuro = nova coluna/tabela, sem mudar o contrato;
- `participantes_conversa.lida_ate_mensagem_id`: **marcador de leitura** por (conversa, identidade). Leu todas as mensagens dos outros com id (UUIDv7) ≤ marcador. Avança só por `UPDATE` condicional (`null` ou `<` novo), atômico sob concorrência; sem FK para mensagens para evitar ciclo, validado na mesma instrução;
- **estado derivado na leitura** (`estado-mensagem-sql.ts`): `lida` se todo destinatário tem marcador ≥ id; `entregue` se todo destinatário leu ou confirmou recebimento; senão `enviada`. Igual para remetente e destinatário e nunca regride. Em grupos grandes, se o custo por mensagem pesar, introduzir agregados sem mudar o contrato.

Comandos HTTP (identidade sempre da sessão; nada de `identidadeId`/`destinatarioId` do cliente):

- `POST /mensagens/recebimentos { mensagemIds }` (1–100, podem ser de conversas diferentes): só mensagens recebidas pela identidade (de outra identidade, em conversa de que participa). Tudo ou nada: qualquer id próprio, alheio ou inexistente → 404 `MENSAGEM_NAO_ENCONTRADA` sem gravar. Repetir é idempotente;
- `POST /conversas/:id/leitura { ateMensagemId }`: um marcador cobre qualquer quantidade de mensagens. Não participante → 404 `CONVERSA_NAO_ENCONTRADA`; mensagem que não foi recebida nesta conversa (inclusive a própria) → 404 `MENSAGEM_NAO_ENCONTRADA`. Leitura atrasada/repetida responde o marcador atual.

Realtime (após o commit, para todas as conexões dos participantes): `mensagens:entregues { conversaId, destinatarioIdentidadeId, mensagemIds }` só com recebimentos **novos**; `mensagens:lidas { conversaId, leitorIdentidadeId, ateMensagemId }` só quando o marcador **avança**. `Mensagem.estado` vem no histórico, na resposta do envio (retry devolve o estado atual), em `mensagem:nova` (`enviada`) e na `ultimaMensagem` da lista.

Cliente Web (regra da fase):

- confirma recebimento de tudo que processa (evento `mensagem:nova`, histórico, prévia da lista) em fila única por aba, agrupada e com nova tentativa em falha de rede;
- confirma leitura somente com a conversa selecionada, histórico apresentado e `document.visibilityState === "visible"`;
- reconcilia por id e `estadoMaisAvancado` (`@jaa/contratos`): eventos repetidos, fora de ordem ou anteriores à própria mensagem nunca regridem o estado; reconexão recarrega a página mais recente.

Pendências conhecidas:

- sem sincronização de "mensagens pendentes de entrega": o Web só confirma o que carrega. Após ficar offline, mensagens anteriores à última de cada conversa ficam `enviada` até a conversa ser aberta (a leitura as cobre). O mobile deverá sincronizar pendências e usar o mesmo endpoint de recebimento;
- privacidade de confirmação de leitura (desativar) ainda não existe.

## Edição e exclusão (Fase 1)

- **editar**: `PATCH /conversas/:c/mensagens/:m { conteudo }`, só o autor (identidade da sessão), só texto não excluído; mesmas validações do envio. Atualiza `conteudo` e `editada_em`; nunca cria mensagem nem muda `id`, `criado_em` (horário/ordem), estado ou referência. Mesmo conteúdo = no-op sem evento. Evento `mensagem:atualizada` com a mensagem completa; não conta como não lida nem notifica. Sem histórico de versões. Respostas citando a editada mostram o conteúdo **atual** (prévia lida da original, sem snapshot);
- **excluir para todos**: `DELETE ...?escopo=todos`, só o autor. Tombstone: `excluida_para_todos_em` + `conteudo = ''` apagado **no banco** (CHECK exige vazio), linha preservada para ordem, cursores, recebimentos e respostas. APIs/eventos entregam `excluidaEm`, `conteudo: ""`, sem referência nem `editadaEm`; referências a ela trazem `excluida: true` sem prévia. Não pode ser editada (409 `MENSAGEM_EXCLUIDA`) nem respondida. Emite `mensagem:atualizada`; repetir devolve o tombstone sem evento. Sem prazo para excluir nesta fase;
- **excluir para mim**: `DELETE ...?escopo=mim`, qualquer participante → linha em `mensagens_excluidas_para_identidade (mensagem_id, identidade_id)` (FKs compostas: mensagem da conversa e identidade participante). Some do histórico/lista só dessa identidade, persistente; os demais continuam vendo. Idempotente. Evento `mensagem:excluida-para-mim { conversaId, mensagemId, ultimaMensagem }` só para as conexões dela; quem ocultou não recebe mais atualizações daquela mensagem. Referências em respostas continuam mostrando a original (não é exclusão global);
- códigos: participante não autor → 403 `MENSAGEM_DE_OUTRA_IDENTIDADE`; mensagem inexistente/de outra conversa/oculta para quem pede → 404 `MENSAGEM_NAO_ENCONTRADA`; não participante → 404 `CONVERSA_NAO_ENCONTRADA`;
- idempotência de envio: retry do mesmo `idCliente` depois de o autor editar ou excluir para todos devolve a mensagem atual (conteúdo não é mais comparável), sem recriar;
- sem restauração/lixeira; exclusão física de mensagens não existe nas APIs.

## Não lidas (Fase 1)

- **sem contador paralelo**: derivada do marcador `lida_ate_mensagem_id` = mensagens de outras identidades com id acima dele, sem excluídas para todos e sem excluídas para quem conta. Próprias nunca contam; edição não altera;
- lista: subconsulta por linha **da página** (sem N+1), busca por intervalo no índice `(conversa_id, id)` limitada a `LIMITE_CONTAGEM_NAO_LIDAS` (100 = "100 ou mais"; a UI mostra "99+"). O custo não cresce com o histórico;
- realtime: `conversa:nao-lidas { conversaId, naoLidas }` com valor **absoluto** só para as conexões da identidade afetada, recalculado do banco após o commit quando pode mudar (mensagem recebida, leitura, exclusão para todos, exclusão para mim). Recálculos serializados e coalescidos por (identidade, conversa), para que o último valor emitido reflita o último commit;
- Web: badge por conversa (oculto na conversa aberta e visível, que está sendo lida) e total no título da aba; ler usa o mecanismo de leitura existente. Com várias instâncias da API, o atualizador em memória segue válido por instância, mas eventos exigem o adapter compartilhado (seção 22).

## Notificações (Fase 1)

- domínio no servidor (`features/notificacoes`): cada mensagem **criada** gera `notificacao-nova-mensagem` para cada destinatário, **nunca o remetente**. Retry idempotente, edição, exclusão e leitura não notificam. Payload só com dados públicos do autor (`identidadeId`, `nomeExibicao`, `nomeUsuario`), prévia limitada e horário;
- estado persistente = lista + não lidas; a notificação é só aviso (nada persistido);
- entrega atual: realtime `notificacao:nova-mensagem` às conexões do destinatário. O Web exibe aviso in-app (máx. 3, um por conversa, deduplicado por id) **exceto** para a conversa aberta e visível; clicar abre a conversa;
- **identidade sonora do Jaaa (Mobile)**: sete sons originais em `apps/mobile/assets/sons` (LEIA-ME lá), mapeados em `src/lib/sons/identidade-sonora.ts` e tocados por um player único (`tocar-som.ts`, `expo-audio`, volume do PLAYER — o app nunca mexe no volume do aparelho). Som é de EVENTO, uma vez por acontecimento (`avisarUmaVez(nome, id)` / memória por id): 01 mensagem recebida (0,7); 02 novo pedido para a EMPRESA — o card `mensagem:nova` de tipo `pedido`, na mesma memória das mensagens para não tocar dois sons (1,0); 03 nova rota do entregador (1,0); 04 sucesso — pedido confirmado pelo cliente e entrega marcada como entregue (0,6); 07 mensagem enviada, depois do aceite do servidor (0,35). Reservados, sem gatilho: 05 atenção e 06 chamada. A Web mantém o toque sintetizado dela (só mensagem recebida);
- **som**: Web e Mobile tocam um toque curto só em mensagem RECEBIDA (esse mesmo evento), no máximo uma vez por id; enviar, histórico, lista e reconexão não tocam. A regra é única, `deveTocarSomDeMensagem` em `@jaa/contratos`: **silêncio para a conversa que a pessoa está VENDO**, som para qualquer outra conversa ou área. "Vendo" = mensagens daquela conversa na tela E aplicação à vista — Web: conversa aberta sem o cardápio por cima + `document.visibilityState === "visible"` + `document.hasFocus()` (`lib/conversa-em-leitura.ts`); Mobile: tela da conversa em foco + `AppState` ativo. Mensagem silenciada fica lembrada (não toca numa reentrega). No Mobile (`use-som-mensagens.ts`, `expo-audio` + `assets/sons/mensagem-recebida.wav`) o toque também é omitido enquanto uma mensagem de voz toca ou é gravada. Não é push: só com o app aberto e conectado. Não existe som de envio;
- **push de NOVA MENSAGEM no celular — núcleo da API** (`features/push`, migration `0052_dispositivos_push`): outro assinante do MESMO fato `notificacao-nova-mensagem`. `dispositivos_push` = uma linha por INSTALAÇÃO do app, da CONTA da sessão (`usuario_id`, `sessao_id` com cascata: logout leva a linha; sessão vencida não recebe), token Expo único, `invalidado_em` quando o provedor diz `DeviceNotRegistered` (no ticket ou no recibo ~15 min depois). `PUT /dispositivos-push { instalacaoId, token, plataforma }` (conta com cadastro; visitante = `CONTA_NECESSARIA`; a conta nunca vem do corpo; trocar de conta no aparelho TRANSFERE a instalação; mesmo token em outra instalação tira a antiga; **limite de 30 registros por conta a cada 10 min** — `LIMITE_REGISTRO_DISPOSITIVO_PUSH`, 429 `LIMITE_DE_TENTATIVAS_ATINGIDO`, para um cliente com defeito nunca mais martelar a API) e `DELETE /dispositivos-push/:instalacaoId` (só a sessão; só apaga se for desta conta). Quem recebe: identidade destinatária → contas que a operam (pessoal = dona; empresarial = papéis com `operar-identidade-empresarial`) → dispositivos válidos; um push por dispositivo; nunca a CONTA que enviou (`operadorUsuarioId`, inclusive a do visitante). Texto fixo e seguro ("Nova mensagem" / "Você recebeu uma nova mensagem."), sem conteúdo nem autor; `data` versionado `{ v: 1, evento: "nova-mensagem", identidadeId, conversaId }` e canal Android `mensagens` (`@jaa/contratos`, `notificacoes/push.ts`). Roda depois do commit: falha do provedor só é registrada, nunca desfaz a mensagem. Deduplicação e recibos em memória (uma instância da API). Entrega escolhida por `PUSH_ENTREGA` (`desativado` padrão = nenhuma chamada externa; `expo` = Expo Push Service por HTTP; `EXPO_ACCESS_TOKEN` opcional, só com "Enhanced Push Security"). Produção: `0052` aplicada e API publicada com `PUSH_ENTREGA` ausente (= desativado). Também assina `notificacao-jaa` (avisos de AGENDAMENTO e lembretes, com o mesmo texto do sino) — variante ADITIVA do `data`: `{ v: 1, evento: "agendamento", identidadeId, agendamentoId, papel }`. **Compatibilidade**: o `data` de mensagem é EXATAMENTE o formato que o APK 0.7.0 conhece; variante nova entra com outro `evento` (o app antigo ignora o toque) e mudar o formato de uma existente exige subir `v`. **Som por categoria** (`preferencias_push`, `GET|PATCH /preferencias-push`): preferência da CONTA (mensagens / agendamentos, padrão ligado), vale em todos os aparelhos dela; o servidor escolhe o canal Android com som (`mensagens`, `agendamentos` — os ids com som são os originais) ou o "sem som" (`mensagens_sem_som`, `agendamentos_sem_som`): som de canal já criado não muda, por isso são canais distintos. Produção: `PUSH_ENTREGA=expo` ligado depois da validação do APK 0.7.0 (versionCode 4). **Pendente**: push Web (service worker) e horário de silêncio.
- **push no APP (Android, a partir da versão 0.7.0 — módulo NATIVO, nunca por update para 0.6.0)** (`apps/mobile/src/features/push`): `expo-notifications` + plugin no `app.config.ts` (ícone de status `jaaa-icone-notificacao.png`, cor da marca). **Firebase**: projeto `jaaa-push`, com os apps `com.jaa.app` e `com.jaa.app.dev`; o `google-services.json` de cada variante sai de `src/lib/firebase-da-variante.ts` — no EAS, da variável de ARQUIVO `GOOGLE_SERVICES_JSON` (production); localmente, do arquivo da raiz só para development; arquivo de outro pacote é erro de build. A chave FCM V1 (conta de serviço `firebase-adminsdk-fbsvc@jaaa-push`) fica SÓ nas credenciais do EAS, associada aos dois pacotes. `google-services.json` e `*firebase-adminsdk*.json` são ignorados pelo Git (e, por isso, pelo upload do EAS). **Fluxo**: o canal "Mensagens" (id `mensagens`, importância alta, som padrão) é criado ao entrar; a permissão NUNCA é pedida na abertura — cartão "Ativar avisos no celular" em Conversas ("Agora não" encerra) e seção "Avisos no celular" no Perfil; negar não quebra nada. Com permissão: `getExpoPushTokenAsync({ projectId })` (do `extra.eas`) → `PUT /dispositivos-push` com `instalacaoId` = UUID local no `expo-secure-store` (`jaa.push.instalacao`, sem identificador do aparelho; troca de conta reaproveita a instalação), de novo ao voltar ao app e quando o sistema renova o token; o token nunca vai a log. **Sem loop** (`lib/registrador-push.ts`, um registrador por conta): pedir o token ao sistema TAMBÉM dispara o evento "token novo" — o ouvinte usa o token DO EVENTO e nunca pede outro (no versionCode 3 isso virou ~1.200 PUT/min e travou as demais chamadas do app); só há PUT quando conta, instalação ou token mudaram, e um registro por vez. Sair da conta faz `DELETE /dispositivos-push/:instalacaoId` ANTES do sign-out (3 s no máximo; falha só registrada — o servidor corta pela sessão). **Canais**: o app cria os QUATRO canais ao entrar (`prepararCanais`, `canaisAndroid`) e nunca recria/sobrescreve um existente — o ajuste do Android prevalece; Perfil → "Avisos no celular" tem o som por categoria e avisa quando o Android bloqueou/silenciou o canal. Toque em push de agendamento abre o agendamento (`ModalAgendamento`). **Primeiro plano** (`apresentacaoEmPrimeiroPlano`, correção de 2026-12-11): a conexão realtime age como UMA identidade (a ativa), então só o push DELA (com o realtime conectado) fica sem banner e sem som — o realtime e o som do Jaaa já avisaram. O push de OUTRA identidade que a conta opera (outra empresa, o Suporte, ou a pessoal agindo como empresa) não passou pelo realtime deste aparelho: aparece com banner e som do canal (antes ficava mudo — a primeira mensagem de uma conversa nova para outro perfil não avisava; as seguintes "funcionavam" porque a pessoa já tinha trocado para aquele perfil). Sem realtime conectado no momento, o push também aparece. Nunca dois avisos do mesmo fato: o realtime só entrega à identidade ativa, e o push dela fica mudo; **segundo plano/fechado**: o Android mostra a notificação do canal, e o som in-app (`use-som-mensagens.ts`) NÃO toca fora do primeiro plano, para nunca haver dois sons. **Toque**: `destinoDoToque` só abre identidade que o servidor diz que a conta opera; troca de identidade confirmada pela API (`selecionar` devolve se trocou); a conversa é achada na lista da identidade (o payload não leva o outro participante) — sem ela, abre Conversas; toque com o app fechado é guardado até haver sessão (entrada primeiro, se preciso).

## Imagens no chat (API, Web e Mobile)

**Contratos, API, interface WEB e MOBILE implementados.** Vídeo e documento não existem; áudio é a seção seguinte ("Mensagens de voz").

- **Mobile** (`apps/mobile/src/features/conversas`): o clipe abre Galeria/Câmera (`expo-image-picker`, uma imagem, sem recorte; permissão de câmera só ao escolher Câmera), a imagem é normalizada no aparelho para JPEG de até 1600 px (`expo-image-manipulator`) e vai pela MESMA rota, com as mesmas regras da Web copiadas em `lib/imagem-conversa.ts` e `lib/urls-imagens.ts` (os apps não importam código um do outro): prévia + legenda, uma tentativa com idCliente fixo, balão pendente com Reenviar/Descartar, URLs privadas só em memória (`expo-image` com `cachePolicy="memory"`), foto ampliada em Modal (Voltar fecha). **Multipart no Mobile sai por `XMLHttpRequest`** (`buscarMultipart` em `src/lib/api.ts`): o `fetch` global do Expo não aceita arquivo local `{ uri, name, type }` no FormData ("Unsupported FormDataPart implementation"); vale também para a foto do perfil. Formatadores de horário (`Intl.DateTimeFormat`) são criados a cada uso, nunca no carregamento do módulo (guardariam o fuso antigo do aparelho);

- **Web** (`apps/web/src/features/conversas`): o clipe abre o seletor (uma imagem, JPEG/PNG/WebP até 8 MB, conferência prévia; sem compressão no navegador), com prévia local e o campo de texto como legenda. Enviar cria UMA mensagem de imagem pelo multipart compartilhado (`enviarMultipart` em `src/lib/api.ts`, campos na ordem do contrato e arquivo por último, sem `Content-Type` manual). A foto aparece na hora como balão PENDENTE (prévia local); a tentativa guarda idCliente, arquivo, legenda e resposta, e "Reenviar" repete a MESMA tentativa (rede, 5xx e 429 mantêm; recusa definitiva descarta). Balão com espaço reservado pela proporção do anexo, legenda abaixo, lightbox (X, Esc, clique no fundo; rolagem travada e restaurada). URLs privadas só em MEMÓRIA por conversa aberta (`lib/urls-imagens.ts` + `hooks/use-urls-imagens.ts`): pedidas em lote de até 100, reaproveitadas enquanto válidas (margem de 1 min), renovadas uma vez quando a imagem falha, esquecidas quando a mensagem é excluída. Lista de conversas e resposta mostram "Foto" (ou a legenda, na resposta); object URLs locais são sempre revogadas (`lib/urls-locais.ts`);

- **Envio**: `POST /conversas/:conversaId/mensagens/imagem`, multipart, identidade ATUANTE (pessoa ou empresa operada). ORDEM DOS CAMPOS (`ORDEM_CAMPOS_ENVIO_IMAGEM`): `idCliente`, `legenda?`, `mensagemRespondidaId?`, `arquivo` POR ÚLTIMO — a API lê as partes na ordem (`abrirArquivoComCampos`, iterador de `parts()`) e para no arquivo; campo depois do arquivo não existe para ela. Ordem do caso de uso (`enviar-mensagem-imagem.ts`): participação → idempotência (retry do mesmo `idCliente` devolve a existente SEM ler o arquivo) → limite (30 / 10 min por conta) → resposta → bloqueio → pipeline `imagem-conversa` (bytes, EXIF fora, 1600 px, WebP) → PUT no bucket privado (chave `imagem-conversa/<conversaId>/<uuid>.webp`, do servidor) → transação (trava do par + bloqueio + mensagem + anexo) → `mensagem:nova` após o commit. Qualquer falha depois do PUT, ou tentativa concorrente perdedora, remove o arquivo novo;
- **Mensagem**: `tipo: "imagem"`, `conteudo` = legenda ("" sem legenda), `anexo: { id, tipo: "imagem", largura, altura } | null` (null em texto, pedido e tombstone). NUNCA chave, bucket ou URL em mensagem, histórico, evento ou notificação. Imagem não é editável (`MENSAGEM_NAO_EDITAVEL`);
- **Leitura**: `POST /conversas/:conversaId/imagens/urls { mensagemIds (1–100) }` → `{ imagens: [{ mensagemId, url, expiraEm }] }`, URL GET assinada de 20 min gerada na hora (nunca gravada). Só volta o que a identidade atuante vê (desta conversa, imagem, anexo ativo, não excluída para todos, não oculta/limpa para ela); o resto simplesmente não aparece;
- **Prévias**: resposta a imagem = legenda, senão `PREVIA_IMAGEM` ("Foto"); notificação = sempre "Foto";
- **Exclusão**: "para todos" (autor) marca tombstone + `anexos_mensagem.removido_em` na MESMA transação e apaga o arquivo DEPOIS do commit (falha → log só com a chave, órfão para varredura; nada é revertido). "Para mim" não toca no arquivo;

Modelo de banco (migration `0043_mensagens_com_anexo`):

- `tipo_mensagem` ganhou `imagem`; em imagem, `conteudo` é LEGENDA opcional (vazia, ou as regras do texto). Texto, pedido e tombstone não mudaram (`mensagens_conteudo_texto_valido` reescrita);
- `anexos_mensagem` (`tipo_anexo` = só `imagem`): `chave` do objeto privado (nunca URL; única, 1–300), `tipo_conteudo` (imagem = `image/webp`), `tamanho_bytes` (bigint > 0), `largura`/`altura` (> 0, para reservar o balão), `removido_em`. FK composta `(conversa_id, mensagem_id) → mensagens(conversa_id, id)` com RESTRICT (mensagem não se apaga; exclusão é tombstone). UM anexo por mensagem (índice único `anexos_mensagem_um_por_mensagem`, removível para álbum no futuro);
- coerência conferida no COMMIT por triggers de constraint diferidos que existem SÓ na migration (padrão da `0007`): imagem tem exatamente um anexo de imagem; anexo só em mensagem do mesmo tipo; anexo não pode estar removido enquanto a mensagem é visível. Tombstone pode manter o anexo ativo (limpeza depois) ou removido; a linha e a chave nunca são apagadas;
- testes que apagam mensagens precisam apagar antes os anexos (RESTRICT);
- banco LOCAL de desenvolvimento já está na `0043`; produção/Neon ainda não.

## Mensagens de voz — áudio assíncrono (API, Web e Mobile)

**Só mensagem de áudio gravada e enviada.** Chamada de voz/vídeo, WebRTC, transcrição, forma de onda, envio de arquivo de áudio arbitrário e múltiplos áudios por mensagem **não existem**.

- **Modelo** (migration `0044_mensagens_de_audio`): `tipo_mensagem` e `tipo_anexo` ganharam `audio`; mensagem `audio` tem `conteudo` sempre vazio (sem legenda) e exatamente UM anexo `audio`. Em `anexos_mensagem`, `largura`/`altura` viraram opcionais e existe `duracao_ms`; a CHECK `anexos_mensagem_metadados_por_tipo` exige dimensões só na imagem e duração só no áudio (com `is not null` explícito: CHECK que dá NULL é aceita), e `anexos_mensagem_audio_formato` limita o `tipo_conteudo`. Os triggers diferidos da `0043` passaram a cobrir os dois tipos (`mensagens_audio_exige_anexo`; os tipos não se misturam). Banco LOCAL de desenvolvimento na `0044`; produção/Neon ainda não;
- **Formatos**: só os que os clientes gravam — `audio/webm` (Opus; MediaRecorder de Chrome/Edge/Firefox) e `audio/mp4` (AAC; Safari e o app, `.m4a`). O servidor decide pelos BYTES (`lib/armazenamento/validar-audio.ts`: cabeçalho EBML com DocType webm; caixa `ftyp` do MP4), exige que o MIME declarado concorde e guarda o ORIGINAL — sem ffmpeg e sem reencodar;
- **Limites** (`@jaa/contratos`): 10 minutos (`DURACAO_MAXIMA_AUDIO_MS`), mínimo 0,5 s, 10 MB (`TAMANHO_MAXIMO_AUDIO_BYTES`, aplicado só nesta rota). **Duração**: no MP4 vem do próprio arquivo (`moov/mvhd`) e ignora o cliente; no WebM do MediaRecorder o cabeçalho não traz duração, então vale `duracaoMs` do cliente, conferida contra os limites e contra o tamanho (taxa de bits plausível). Limitação aceita: um cliente adulterado pode declarar duração errada de um WebM dentro dessa faixa (afeta só o tempo exibido);
- **Envio**: `POST /conversas/:conversaId/mensagens/audio`, multipart na ordem `idCliente`, `mensagemRespondidaId?`, `duracaoMs`, `arquivo` POR ÚLTIMO (`ORDEM_CAMPOS_ENVIO_AUDIO`). Mesma sequência da imagem (`enviar-mensagem-audio.ts`): participação → idempotência (retry não lê o arquivo) → limite (40 / 10 min por conta, chave própria) → resposta → bloqueio → validar → PUT no bucket privado (`audio-conversa/<conversaId>/<uuid>.webm|m4a`) → transação → `mensagem:nova`. Falha depois do PUT e tentativa concorrente perdedora removem o arquivo novo;
- **Mensagem**: `tipo: "audio"`, `anexo: { id, tipo: "audio", duracaoMs }` (o anexo virou união discriminada por `tipo`). Nunca chave, MIME, bucket ou URL. Não é editável; responde e é respondida; prévia sempre `PREVIA_AUDIO` ("Áudio") em resposta, notificação e lista;
- **Leitura**: `POST /conversas/:conversaId/audios/urls` → `{ audios: [{ mensagemId, url, expiraEm }] }`, mesma regra e mesmo código das imagens (`gerarUrlsAnexos(tipo)`); cada rota só entrega o seu tipo. Exclusão já era por anexo: "para todos" marca tombstone + `removido_em` e apaga o arquivo depois do commit;
- **Web**: microfone no lugar do "enviar" quando o campo está vazio; `getUserMedia` + `MediaRecorder` (`lib/gravador-audio.ts`, Opus a 32 kbps); gravar → parar → OUVIR a prévia → enviar ou descartar (parar não envia); para sozinho em 10 min. Um modo de compositor por vez (`modoDoCompositor`). Player próprio (`player-audio.tsx`): tocar/pausar, barra com busca, tempo e 1x/1,5x/2x, um áudio por vez, duração vinda do anexo. Balão pendente com Reenviar/Descartar e o mesmo `idCliente`;
- **Mobile**: `expo-audio` (SDK 57), carregado SOB DEMANDA e protegido (`lib/audio-nativo.ts`) — build sem o módulo nativo avisa "atualize o app" em vez de quebrar a conversa. Grava MP4/AAC mono a 64 kbps; permissão do microfone só ao tocar no botão; sair do app ou da conversa durante a gravação CANCELA (nada grava em segundo plano; `enableBackgroundRecording: false`). Mesmo fluxo e mesmas regras da Web. **Exige Development Build com o `expo-audio`**. Três cuidados que não podem ser desfeitos: (1) as opções de gravação vão ACHATADAS para o gravador nativo (`opcoesDeGravacaoNativas`) — com `android: {...}` aninhado o Android ignora container/codificador e grava 3GPP/AMR-NB, que a API agora recusa e os navegadores não tocam; (2) no FIM da faixa o player PAUSA antes de voltar ao início (`lib/controle-reproducao.ts`) — só `seekTo(0)` faz o ExoPlayer recomeçar sozinho; fim normal não é erro e não renova URL; (3) `RECORD_AUDIO` é declarada no `app.config.ts` e NENHUM plugin pode ter `microphonePermission: false` (o do `expo-image-picker` removia a permissão do manifesto gerado);
- **pendências**: varredura de órfãos também para áudios; validação de duração do WebM no servidor; indicador "ouvido"; reprodução do WebM/Opus no Safari/iOS antigo não verificada.


## Presença e digitando (Fase 1)

Atividade efêmera, sem tabela, migration ou histórico.

- **Presença pertence à identidade** (não à conta, sessão ou socket): online enquanto houver ≥ 1 conexão realtime autenticada dela em qualquer aba/dispositivo. Fechar uma de várias conexões não muda nada; a última conexão encerrada vira offline só após **tolerância de 5 s**, e reconectar dentro dela não gera evento (reload/reconexão não "piscam"). Estados exibidos: somente "online agora"/"Off-line" (sem "visto por último"; "Sem conexão" fica reservado a falha de rede);
- **disponibilidade para ATENDIMENTO (identidade empresarial, 2026-12-11)** — conceito separado da conexão (`features/presenca/lib/disponibilidade-atendimento.ts` e `presenca-exibida.ts`): o "online" que os outros veem de uma EMPRESA é a conexão OU a disponibilidade para atendimento = dentro do horário de funcionamento dela (`calcularFuncionamento`; controle desligado ou sem períodos = 24 h, todos os dias) E alguém autorizado a operá-la alcançável por push agora (aparelho válido de conta com papel que opera a identidade — a MESMA consulta de quem recebe o push, `buscarAlvosPush`). Assim quem opera várias empresas aparece disponível em todas ao mesmo tempo, sem depender da identidade selecionada, da tela, do app em primeiro plano ou da tela bloqueada, e sem conexão artificial. Fora do horário (ou sem ninguém alcançável) vale só a conexão real. Pessoas não mudam: presença de pessoa continua sendo só a conexão. A configuração é lida do banco ao `conversa:observar` (junto da autorização) e fica em memória enquanto houver quem observe; a virada do horário é reavaliada a cada minuto SÓ em memória (nenhuma consulta periódica ao banco) e anunciada em `presenca:atualizada` apenas quando o valor exibido muda (a conexão cair no horário não gera "offline"). Horário salvo ou aparelho que saiu da conta valem na próxima observação. Contrato inalterado (`online: boolean`), compatível com o APK em uso;
- **sem broadcast global**: o cliente envia `conversa:observar { conversaId }` para a conversa aberta; o servidor confere no banco que a identidade do handshake participa dela, inscreve a conexão em `conversa:<id>` e `presenca:<outros>` e responde a presença atual. Não participante/inexistente → `CONVERSA_NAO_ENCONTRADA`. Máximo de 10 conversas observadas por conexão. Cada (re)conexão observa de novo; `conversa:deixar-de-observar` ou a queda encerram a entrega;
- **digitando**: `digitando:informar { conversaId, digitando }` só é aceito de conexão que já observa a conversa; a identidade vem do handshake. Repassado a quem observa a conversa, exceto as conexões da própria identidade. Agregado por (conversa, identidade): para quando a última conexão para;
- **controle de volume e estado preso**: o cliente avisa ao começar, renova no máximo a cada 2,5 s e para após 3 s sem tecla, ao apagar, enviar ou sair. O servidor absorve renovações com menos de 2 s, encerra por validade de 6 s sem renovação, na queda da conexão, ao deixar de observar e ao persistir mensagem do remetente (antes de `mensagem:nova`). O receptor descarta "digitando" não renovado em 8 s e limpa ao receber mensagem do outro ou perder a conexão;
- limitação conhecida: a autorização por participação permite observar a presença de quem se abriu conversa pelo `@usuario`; privacidade de presença, bloqueio e solicitação de mensagem refinarão essa regra quando existirem.

UI técnica da conversa (Web): cabeçalho só com nome, `@usuario` e Online/Offline/"digitando..." (sem prévia nem horário da última mensagem, que pertencem à lista). Cada balão mostra o horário do **seu** `criadoEm` persistido no canto inferior direito (data junto quando não é do dia) e, nas mensagens próprias, ✓/✓✓ do estado ao lado do horário.

## Lista de conversas (Fase 1)

- `GET /conversas?antesDe&limite`: somente conversas da identidade **da sessão**; nenhum parâmetro escolhe outra identidade;
- item = conversa + dados públicos da outra identidade (`identidadeId`, `nomeExibicao`, `nomeUsuario`) + última mensagem (com `estado`); nunca telefone, e-mail, conta ou sessão;
- atividade = última mensagem **visível para a identidade** (excluídas "para mim" são puladas; tombstone conta e aparece como "Mensagem excluída"); ordem e cursor = id (UUIDv7) da última mensagem, único entre conversas, logo determinístico mesmo com horários iguais; conversa sem mensagens visíveis não aparece;
- cada item traz `naoLidas` (seção "Não lidas");
- limite padrão 20, máximo 50;
- consulta única sem N+1 e **sem dado duplicado em `conversas`**: índice `participantes_conversa (identidade_id, conversa_id)` + busca `LATERAL ... LIMIT 1` no índice `(conversa_id, id)` de mensagens; só as linhas da página leem conteúdo e identidades. O custo cresce com o número de conversas da identidade (≈14 ms para 5.000 conversas localmente), não com o de mensagens;
- se identidades com dezenas de milhares de conversas (ex.: empresariais) exigirem, introduzir estado por participante (ex.: última atividade em `participantes_conversa`) mantido na mesma transação do envio, sem mudar o contrato;
- realtime: reutiliza `mensagem:nova`, sem evento novo. O cliente reconcilia por id da conversa, nunca regride para mensagem mais antiga; conversa ainda não carregada ou (re)conexão → recarrega a 1ª página.

---

# 15. Offline e Reconexão

Aplicativo de mensagens deve assumir que a internet falhará.

A implementação deverá evoluir para:

- reconectar automaticamente;
- identificar mensagens pendentes;
- reenviar com idempotência;
- sincronizar eventos perdidos;
- exibir corretamente estados locais;
- evitar duplicação após reconexão.

Não considerar "funciona no Wi-Fi estável do desenvolvedor" como suficiente para concluir a mensageria.

---
