# Identidade, empresas, tipos e capacidades, catálogo, funcionamento, modalidades e pedidos

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

# 7. Identidade, Conta e Empresas — DECISÃO ESTRUTURAL

Não tratar `usuario` e `remetente` como a mesma coisa.

Uma conta humana poderá futuramente:

- conversar como sua identidade pessoal;
- administrar uma ou mais empresas;
- responder em nome de uma empresa quando possuir permissão.

Portanto, o domínio deve distinguir conceitualmente:

```text
Usuário/Conta
    ↓ possui ou pode operar
Identidade
    ↓ participa de
Conversa
    ↓ envia
Mensagem
```

Futuramente:

```text
Organização/Empresa
    ↓ possui
Identidade empresarial
    ↑ operada por
Membros da organização
```

Uma mensagem deve possuir um remetente/identidade claramente determinado. Não construir o sistema supondo que toda mensagem será eternamente enviada apenas por `usuarioId`.

Responsabilidades:

- conta autenticável e sessão: Better Auth (seção 5);
- identidade: domínio Jaa; a tabela de conta do Better Auth não é a identidade pública/social do produto.

Cada conta possui **exatamente uma identidade pessoal** e pode operar identidades empresariais autorizadas, sem misturar conversas pessoais e empresariais (seção 8).

## Empresas e identidade empresarial (Fase 2 — fundação implementada)

Modelagem (evolução do mesmo domínio de identidades, sem sistema paralelo):

```text
conta (users) ─┬─ identidade PESSOAL (identidades.usuario_id)
               └─ membros_empresa (papel) ─→ empresa ─→ identidade EMPRESARIAL (identidades.empresa_id)
```

- `identidades.tipo` = `pessoal | empresarial`, com **exatamente um dono** conforme o tipo (CHECK `identidades_dono_por_tipo`): pessoal → `usuario_id`; empresarial → `empresa_id`, sem conta dona. Uma identidade empresarial por empresa (índice único parcial);
- `empresas` (`id`, `slug`, `status`, datas): o **nome público é o `nome_exibicao` da identidade empresarial** e o @usuario também vive nela, sem cópia na empresa (uma fonte só);
- entregador NÃO entra aqui: é vínculo próprio (`entregadores_empresa`, seção "Entregadores e atribuição"), sem permissão administrativa nenhuma;
- `membros_empresa (empresa_id, usuario_id, papel)`: vínculo **conta ↔ empresa**, nunca identidade pessoal ↔ empresa. Operar uma empresa não expõe à empresa nem a futuros membros as conversas, contatos ou dados da identidade pessoal. Papel hoje só `proprietario`; administrador, atendente, funcionário e entregador entram como novos valores + permissões;
- criação atômica: empresa + identidade empresarial + proprietário numa transação; um **trigger de constraint diferido** recusa no commit empresa sem identidade empresarial ou sem proprietário. Na migration, valores de enum recém-adicionados são comparados como texto (o migrator aplica tudo numa transação).

Identificadores:

- **@usuario** (identidade): mesmo espaço único para pessoas e empresas;
- **slug** (empresa): endereço público da futura `/loja/<slug>`, único, `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–60, com reservados em `@jaa/contratos`. **Nunca autoriza**; as APIs usam ids e vínculos. **A rota `/loja` NÃO existe** (loja pública é etapa futura): o endereço público que funciona é o **Link do Jaa** (`<site>/@usuario`). Desde 2026-11-20 a criação não pede o slug — o servidor o deriva do @usuario (`slugsCandidatosDoNomeUsuario`) e, se outra empresa já tem aquele, usa a variação seguinte (`-2`, `-3`…), inclusive em corrida (índice único `empresas_slug_unico`). Slug enviado por cliente antigo continua valendo como veio (409 `SLUG_INDISPONIVEL` se ocupado). Disponibilidade do @usuario enquanto se digita: `GET /empresas/disponibilidade?nomeUsuario=` (conta logada, 60/min por conta; só orienta — a criação confere de novo).

Autorização centralizada (`features/empresas/lib/autorizacao-empresas.ts`):

- rotas e casos de uso pedem **permissões** (`ver-empresa`, `editar-empresa`, `operar-identidade-empresarial`) resolvidas por uma tabela papel → permissões; nada de `empresa.usuarioId === usuario.id` espalhado;
- "esta conta pode operar esta identidade?" = `autorizarOperacaoIdentidade` (pessoal própria ou empresarial com permissão);
- dono, papel e conta **sempre da sessão**; campos enviados pelo cliente são descartados. Sem acesso ou inexistente → 404 (`EMPRESA_NAO_ENCONTRADA`, `IDENTIDADE_NAO_ENCONTRADA`).

API: `POST /empresas`, `GET /empresas`, `GET /empresas/:id`, `PATCH /empresas/:id` (nome/slug), `GET /identidades/operaveis`, `GET /identidades/operaveis/:identidadeId`.

Web e Mobile: área "Minhas empresas" (nome e @usuario; o "Link da empresa no Jaaa" aparece enquanto se digita, explicado como endereço DIGITAL, não físico; depois de criar: confirmação, link copiável/compartilhável, "Administrar" e próximos passos conforme os recursos — cada um passa a agir como a empresa e abre a área) e seletor **"Agindo como"** (Pessoa / Empresas). A seleção é **preferência de interface** (localStorage por identidade pessoal), só aceita se o id estiver na lista operável do servidor e confirmada via API; não é credencial.

O mensageiro opera por identidade ATUANTE (seção "Conversas com empresa"), então Pessoa↔Pessoa, Pessoa↔Empresa e Empresa↔Pessoa usam o mesmo domínio; Empresa↔Empresa é estruturalmente possível, sem fluxo próprio.

## Tipos de empresa e capacidades (migration `0070`)

**O TIPO sugere; a CAPACIDADE decide.** Ao criar, a pessoa escolhe SEGMENTO (Alimentação, Comércio, Serviços) → TIPO (`tipos_empresa`, 24 semeados com ids ESTÁVEIS — `ID_TIPO_EMPRESA` em `@jaa/contratos`; cada segmento tem "Outro", que exige `empresas.tipo_descricao` de 3–60 caracteres e nunca vira tipo global; sem Farmácia) → "O que você vai usar". O tipo traz capacidades PADRÃO (`tipos_empresa_capacidades`); o que a empresa usa é a lista EFETIVA dela (`capacidades_empresa`, origem `padrao`|`manual`). `termos_busca_tipo_empresa` guarda sinônimos, usados pela busca unificada (seção 14, "Busca unificada"). Capacidade não é palavra de descoberta.

- **capacidades** (`CAPACIDADES_EMPRESA`): `catalogo`, `pedidos`, `opcoes_produto`, `programacao_semanal`, `entrega`, `retirada` (0071), `agenda`, `equipe`. Futuras (estoque, comissão) NÃO existem. Nada de "cardápio" separado de catálogo, "carrinho" separado de pedidos ou "monte seu prato" separado de `programacao_semanal`;
- **dependências** (`DEPENDENCIAS_CAPACIDADE`, conferidas também no COMMIT por trigger de constraint diferido `capacidades_empresa_dependencias`, reescrito na 0071): pedidos → catálogo; opções → catálogo; programação semanal → opções; equipe → agenda; **entrega → pedidos e retirada → pedidos, independentes entre si, e pedidos exige AO MENOS UMA modalidade** (`pedidos` sozinho ganha a entrega; desligar a última modalidade leva os pedidos junto; desligar pedidos leva as modalidades);
- **empresa híbrida**: sem tipo "híbrido" — a pergunta da criação (`PERGUNTA_HIBRIDA`: "também oferece serviços?" / "também vende produtos?") e Perfil → Recursos ligam capacidades além do tipo (ex.: Pet shop + agenda);
- **servidor é a fonte da verdade**: `autorizarEmpresa` responde PERMISSÃO (papel) E CAPACIDADE juntas — `ver/gerenciar-produtos` exigem `catalogo`, `ver/gerenciar-pedidos` `pedidos`, `gerenciar-entregadores` e logística `entrega`; grupos de opções exigem `opcoes_produto` e a programação, `programacao_semanal` (`capacidadeAdicional`). Sem a capacidade = 404 como sem acesso. As rotas `/agenda/...` agindo como empresa exigem `agenda` (`exigirCapacidadeDaIdentidadeAtuante`, 403 `RECURSO_NAO_HABILITADO`); `POST /pedidos` para empresa sem `pedidos` = 409 `RECURSO_NAO_HABILITADO`. Nunca `tipo === "pizzaria"` no código;
- **API**: `GET /tipos-empresa`; `POST /empresas` com `tipoEmpresaId`, `tipoDescricao`, `capacidadesExtras` (opcionais: SEM tipo — cliente antigo, como o APK 0.7.0 — a empresa recebe `CAPACIDADES_SEM_TIPO`); `PUT /empresas/:id/tipo` (trocar NUNCA remove capacidade; acrescenta as padrão do novo tipo); `PUT /empresas/:id/capacidades/:capacidade { ativa }` (ligar traz as dependências; desligar leva o grupo e é recusado com 409 `CAPACIDADE_COM_DEPENDENTES` ou `CAPACIDADE_EM_USO` — produto à venda, pedido em andamento, saída aberta, grupo de opções, grupo com programação ligada, agenda ativa). Desligar nunca apaga dado. `Empresa` traz `tipo`, `tipoDescricao`, `capacidades`; a identidade operável empresarial traz `empresa.capacidades` e `segmento` (só navegação; leitura tolerante `capacidadesDaEmpresaOperavel`);
- **backfill da `0070`**: toda empresa existente (exceto a técnica do Suporte) recebeu as seis capacidades que já tinha (`CAPACIDADES_SEM_TIPO`, sem `equipe`), com tipo NULL — o proprietário escolhe o tipo em Perfil → Recursos sem perder nada;
- **Recursos conforme o tipo** (Perfil → Recursos; `organizarRecursos`, `CAPACIDADES_DO_SEGMENTO`): primeiro o que o segmento usa (Serviços: agenda e equipe; Alimentação: cardápio, pedidos, opções, programação, entrega, retirada; Comércio: produtos, pedidos, opções, entrega, retirada) e o que já está ligado; o resto em "Outros recursos", recolhido. Só apresentação: nada é ligado ou desligado por isso. Textos fora da Alimentação sem comida (`rotuloCapacidade`/`descricaoCapacidade`: "Produtos à venda", "variações e adicionais"…). "Equipe de profissionais" tem chave na tela (deixou de ser "em breve"). Serviços e Equipe mostram "Onde configurar" com atalho para a área;
- **Web e Mobile**: criação em passos (`lib/criacao-empresa.ts`, cópia nos dois apps); áreas da empresa pelas capacidades (Pedidos, Produtos — "Cardápio" em Alimentação via `rotuloDoCatalogo` —, Logística, Agenda); Perfil da empresa ganhou a aba **Recursos** (tipo + liga/desliga); a aba Agenda só com `agenda` e Horários só com `pedidos`; o editor de produto esconde grupos/programação sem a capacidade. `equipe` abre a área **Equipe** (seção 14, "Vínculo profissional ↔ empresa e Agenda da Equipe");
- **pendente**: estoque. Produção/Neon sem a `0070`/`0071`.

## Modalidade do pedido: entrega e retirada (migration `0071`)

**A MODALIDADE é atributo do pedido, gravado na criação e imutável** (`pedidos.modalidade`, enum `modalidade_pedido`, padrão `entrega` — todo pedido anterior é entrega; trigger `pedidos_modalidade_imutavel`). Mudar as capacidades da empresa depois nunca reescreve pedido. Modalidade ≠ status.

- **ENTREGA** (o de sempre): endereço do cliente com ponto confirmado → zona → frete → logística → entregador. **RETIRADA**: o cliente busca na empresa — SEM destino (`destinos_pedido` não tem linha; nada de endereço falso nem o da empresa), SEM zona e frete ZERO (CHECK `pedidos_retirada_sem_frete`; a interface diz "Retirada no local", nunca "frete grátis"), SEM entregador;
- **capacidades** `entrega` e `retirada` são independentes: só entrega, só retirada ou as duas. Os TIPOS não trazem retirada por padrão (ela é escolha explícita na criação — "Como o cliente recebe o pedido?", `modalidades` em `POST /empresas` — ou em Perfil → Recursos), e as empresas anteriores à 0071 não ganharam retirada;
- **servidor decide** (`criarPedido`): o contrato é uma união — `retirada` é objeto ESTRITO sem `enderecoId` (retirada com endereço = 400); sem `modalidade` = `entrega` com endereço (é o que o APK 0.7.0 manda); a modalidade precisa estar em `modalidadesDaEmpresa(capacidades)` AGORA (409 `MODALIDADE_INDISPONIVEL`, com a mesma exceção de retry do horário de funcionamento); frete nunca vem do cliente;
- **retirada fora da logística**: sem destino ela já não entra em zona, saída nem painel de pendências; atribuir entregador é recusado (409 `MODALIDADE_INDISPONIVEL`) e o banco recusa `destinos_pedido`, `atribuicoes_entrega` e `paradas_saida` de pedido de retirada (trigger `pedidos_exigir_modalidade_entrega`);
- **status**: os MESMOS, sem novos; retirada = recebido → em preparação → pronto → **entregue** (sem `saiu_para_entrega`/`em_rota`), e é a EMPRESA que avança "pronto → entregue" ("Marcar como retirado"). Exibição por modalidade em `@jaa/contratos` (`fluxoStatusPedido`, `proximoStatusPedido(status, modalidade)`, `rotuloAcaoAvancar`, `rotuloStatusPedido`, `rotuloStatusPedidoCliente`, `explicacaoStatusPedidoCliente`, timelines com `modalidade`): "Pronto para retirada" e "Retirado";
- **desligar**: a entrega é recusada com pedido de ENTREGA em andamento ou saída aberta (`CAPACIDADE_EM_USO`); a retirada pode sair sozinha (os pedidos de retirada já feitos seguem e a empresa os conclui em Pedidos); a última modalidade leva os pedidos e cai na regra de pedidos em andamento;
- **checkout** (Web e Mobile, `carrinho/lib/modalidade-checkout.ts`, cópia nos dois apps): `GET /publico/empresas/:identidadeId/modalidades` (leve; o catálogo público também traz `modalidades`); uma modalidade = já escolhida; duas = "Como você quer receber?" ANTES de endereço e taxa; retirada pula endereço e taxa (total = subtotal); "Pagamento na retirada". Pedido, resumo do card e lista da empresa trazem `modalidade`; a empresa vê "Retirada no local" na lista e no detalhe, sem atribuição de entregador; o cliente não vê fila/entregador/mapa na retirada;
- **visitante** (regra aprovada em 2026-11-19, só Web): MONTA o carrinho sem conta — adicionar, montagem/complementos, quantidade, remover e ver os valores, com o carrinho de sempre (um por empresa, no navegador, pela identidade da sessão de visitante). A conta é pedida só ao ESCOLHER/CADASTRAR O ENDEREÇO (entrega) ou ao CONFIRMAR (retirada e entrega); nada é criado antes. O servidor continua recusando `POST /pedidos` e `/enderecos` sem conta (`CONTA_NECESSARIA`), com as mesmas validações de preço, disponibilidade, horário e cobertura. Ao criar a conta ou entrar (`TransferenciaCarrinhoVisitante`, `carrinho/lib/carrinho-do-visitante.ts`): conta nova = mesma identidade, o carrinho fica; conta existente = o carrinho vai para a identidade PESSOAL dela, só nessa transição; se a conta já tinha carrinho, a pessoa escolhe qual fica; o do visitante só é apagado depois de gravado; em seguida o carrinho é conferido com o catálogo público (preço, montagem, disponibilidade) e o que mudou é avisado para revisar. Sair da sessão de visitante apaga o carrinho dela. O Mobile não tem visitante;
- **compatibilidade com o APK 0.7.0**: pedido sem `modalidade` = entrega (igual a antes); numa empresa só de retirada ele recebe 409 com mensagem clara; campos novos são ignorados por ele (leitura do pedido/card tolerante). A escolha no app novo é só JavaScript: chega por update OTA, sem APK novo;
- **pendente**: senha/QR de retirada, retirada agendada, consumir no local, mesas/comandas; endereço público da empresa na tela de retirada.

**Uma empresa CRIADA por conta (por enquanto)**: `MAXIMO_EMPRESAS_CRIADAS_POR_CONTA = 1` em `@jaa/contratos`. "Criada" = empresa de que a conta é PROPRIETÁRIA (hoje só a criação torna alguém proprietário; se um dia houver transferência de propriedade, rever). Quem garante é a API: `POST /empresas` confere dentro da transação, com trava por conta (`pg_advisory_xact_lock`), e responde 409 `LIMITE_DE_EMPRESAS_ATINGIDO` ("Você já possui uma empresa criada."); repetir a MESMA criação continua devolvendo a empresa existente (200). Não conta nem impede vínculo com outras empresas (entregador, futuros papéis), e empresas anteriores à regra ficam intactas. Web e Mobile usam `podeCriarEmpresa` só para não oferecer "Criar empresa". O teto é dependência de `criarAplicacao` (padrão = a regra); o apoio dos testes de integração roda sem teto para montar várias empresas do mesmo dono, e `limite-de-empresas.test.ts` usa o valor real.

Pendências: RBAC de membros (convites, remoção, impedir remover o último proprietário) e proteção contra reserva abusiva de slug/@usuario, e cadastro empresarial (CNPJ, endereço, horários) quando necessário.

## Produtos da empresa (Fase 2 — catálogo com administração Web)

**WEB × MOBILE:** a gestão comercial nasceu na Web, que continua sendo a REFERÊNCIA funcional. O **Mobile administra os mesmos produtos** (seção 14, "Administração da empresa no Mobile"), pelas mesmas rotas e contratos — o domínio e a API são independentes da interface, então nada de banco, API ou regra foi reconstruído.

Um único domínio: **PRODUTO DA EMPRESA**. Não existem "produto web", "produto mobile", "produto do chat" nem "produto da loja"; os canais só apresentam o mesmo domínio.

Modelagem (`produtos`):

- sem tabela `catalogos`: o catálogo de uma empresa é o conjunto dos produtos dela. Categorias, seções, ordenação e destaques poderão referenciar `produtos` depois;
- `empresa_id` (FK) é estrutural e **imutável**: não existe nos contratos de edição e o trigger `produtos_empresa_imutavel` recusa trocar de empresa. Transferência, se existir, será fluxo explícito;
- `nome` (1–120, trim), `descricao` (opcional, 1–1000, **null** em vez de vazio), `disponibilidade` `disponivel | indisponivel` (indisponível continua existindo e administrável; futuramente não entra em pedido novo), `criado_em`, `atualizado_em`;
- **dinheiro em centavos inteiros** (`preco_centavos integer`, 1–99.999.999; R$ 39,90 = 3990) no banco, nos contratos (inteiro JSON; fração/string recusadas) e na UI (conversão por texto, sem float). Sem produto gratuito ou "sob consulta" nesta versão;
- sem estoque, SKU, variações ou grade. **Sem exclusão nesta etapa** ("indisponível" cobre a operação); quando o Pedido existir, será exclusão **lógica** (`excluido_em`), nunca DELETE, pois pedidos históricos referenciarão o produto.

API administrativa (conta autorizada; toda operação passa por `autorizarEmpresa` com permissão e busca o produto **escopado pela empresa** — produto de outra empresa = 404):

- `GET|POST /empresas/:empresaId/produtos`, `GET|PATCH /empresas/:empresaId/produtos/:produtoId`, `PATCH .../disponibilidade`;
- permissões `ver-produtos`, `gerenciar-produtos` e `alterar-disponibilidade-produto` (separada, para um futuro atendente mudar disponibilidade sem mexer em preço). Hoje o proprietário tem todas;
- sem acesso e empresa inexistente são indistinguíveis (404); slug não é chave de acesso; `empresaId` no corpo é descartado.

Não públicos: a futura loja `/loja/<slug>`, o app e o chat terão **consulta pública própria** (empresa pública → produtos disponíveis), com contrato só de dados permitidos, sem proprietário, conta, vínculos ou permissões.

Web (técnico): "Minhas empresas" → Abrir → **Produtos** (lista com preço formatado e disponibilidade, novo/editar, marcar disponível/indisponível). **Imagem principal do produto** (uma por produto: enviar, trocar, remover) pela própria tela de edição, só para produto já salvo — regras na seção 23.

## Programação semanal das opções do produto (fundação)

Para um produto como "Monte seu prato" oferecer opções diferentes a cada dia **sem virar sete produtos**. É genérico: vale para qualquer grupo de qualquer produto; o Jaa não conhece "guarnições", "carne" nem "tamanho".

- **opt-in por GRUPO**: `grupos_opcoes_produto.programacao_semanal` (padrão `false`). Desligada, o grupo se comporta como sempre. Ligada, uma opção só é oferecida se estiver **disponível E programada para o dia** em `opcoes_produto_dias` (`opcao_id` + `dia_semana` ISO 1 = segunda … 7 = domingo; a mesma opção em vários dias, nada duplicado). Indisponível continua indisponível. Desligar não apaga os dias (migration `0045`, só acréscimos, sem backfill);
- **não cria obrigatoriedade**: mínimo/máximo continuam sendo a única regra de quantidade. Grupo de mínimo 0 pode ficar sem opção num dia (some do cardápio naquele dia). Grupo de mínimo > 0 que o dia não atende segue a regra genérica que já existia para opções indisponíveis: é omitido e o produto continua vendável sem ele — o gestor que não quer isso programa ao menos o mínimo em todos os dias;
- **regra ÚNICA no servidor**: `opcaoOferecidaNoDia(dia)` (`repositorio-personalizacao.ts`), condição SQL usada pelas três leituras de cliente — detalhe do produto, "tem montagem?" da lista e validação do pedido. Opção de outro dia enviada no pedido (carrinho antigo ou adulteração) é recusada como opção desconhecida (409 `ESCOLHAS_INVALIDAS`);
- **dia operacional**: `diaOperacionalDaEmpresa(instante, fuso)` em `@jaa/contratos` — relógio do SERVIDOR no fuso da EMPRESA (`empresas.fuso_horario`, IANA, padrão `America/Sao_Paulo`), nunca o do navegador. É o único ponto que define "que dia é hoje para a empresa": horários de funcionamento futuros (turno que passa da meia-noite) mudam só ali;
- pedidos já feitos não mudam (escolhas são snapshot);
- **administração** (permissões `ver-produtos`/`gerenciar-produtos`, mesmo escopo empresa → produto → grupo das demais rotas de personalização; tudo devolve a programação completa, `programacaoSemanalGrupoSchema`): `GET|PUT .../grupos-opcoes/:grupoId/programacao` (consulta; liga/desliga) e `PUT .../programacao/dias/:dia` (substitui as opções de UM dia, 1–7, em transação com o grupo travado; opção de outro grupo/empresa = 404 `OPCAO_NAO_ENCONTRADA`, nada é gravado);
- **ativar pela PRIMEIRA vez** preenche os sete dias com todas as opções do grupo (nada some do cardápio). "Primeira vez" = `programacao_semanal_iniciada_em` nulo e nenhum dia gravado (migration `0046`); desligar não apaga, e religar retoma como estava — inclusive dias esvaziados de propósito. **Opção criada depois não entra sozinha em dia nenhum**; apagar a opção remove as associações (cascade);
- **tela do gestor** (Web) — a experiência segue a referência visual aprovada (protótipo Lovable, repositório `jusemar/guarnicoes`, só aparência e fluxo; nada de código, CSS ou dependência dele), com o Design System do Jaa e só Tailwind (sem CSS próprio nem `style` inline). **Editar produto** (`formulario-produto.tsx`): trilha + título + "Prévia"/"Catálogo"; no celular uma coluna de aplicativo (campos sem cartão em volta) com a barra "Cancelar / Salvar produto" presa acima da navegação; a partir de `lg`, formulário e grupos à esquerda e "No cardápio do cliente" à direita, acompanhando o que é digitado. Salvar não sai da edição. **Grupos de opções**: um cartão-resumo por grupo (`ListaDeGrupos`: regra, nº de opções, selo "Semanal", problema — tudo da lista já carregada, sem consulta por grupo) e "Adicionar grupo de opções". **Editor do grupo** (`editor-de-grupo.tsx`, na `Janela`: TELA INTEIRA no celular, diálogo a partir de `sm`), com duas abas: "Opções e regras" (nome, instrução, mínimo/máximo e uma linha por opção — nome, acréscimo, ativa, excluir) fica em RASCUNHO e só **"Salvar grupo"** grava (`lib/rascunho-do-grupo.ts` planeja só o que mudou; a API grava uma coisa por vez, e uma falha no meio diz o que ficou salvo sem duplicar opção); "Programação semanal" mostra um dia por vez — sete posições (`grid-cols-7`, cabe em 320 px), marcações em rascunho e **"Salvar dia"** explícito, "Marcar todas"/"Limpar" e "Copiar para outros dias" (uma gravação por destino, falha parcial informada dia a dia). Sair com alteração pendente pergunta antes; excluir opção/grupo passa por `DialogoConfirmacao`. **Prévia do cardápio** (`previa-do-cliente.tsx`): dados reais + o MESMO `MontagemProduto` do cliente, com seletor de dia (`gruposDoClienteNoDia` repete a regra do servidor); é a única leitura da programação fora do grupo aberto, feita só ao abrir a prévia. O aviso de mínimo (`avisoDeMinimoDoDia`, em `@jaa/contratos`) é só administrativo: nunca altera mínimo/máximo;
- **pendente**: aviso de "cardápio mudou" para carrinho de outro dia e indicação do dia no cardápio do cliente (Web e Mobile), edição do fuso da empresa e cache do catálogo público com o dia na chave. Banco LOCAL na `0046`; produção/Neon não.

## Horário de funcionamento da empresa

QUANDO a empresa **recebe pedidos**. Conceito próprio — não é a disponibilidade do perfil profissional (quando um profissional atende um serviço) nem a programação semanal das opções (QUAIS opções existem em cada dia). Os três só compartilham a infraestrutura neutra de `@jaa/contratos`: dia ISO (1 = segunda … 7 = domingo), "HH:MM", `minutosDoDia` e `horarioLocal`.

- **modelo** (migration `0047`, só acréscimos): `empresas.horario_funcionamento_ativo` (padrão `false`) + `periodos_funcionamento_empresa (empresa_id, dia_semana, inicio, fim)`. Zero ou mais períodos por dia; dia sem período = fechado. **`fim` ≤ `inicio` = fecha no DIA SEGUINTE** (18:00–02:00) e o período pertence ao dia em que abre; fechar à meia-noite é `24:00` (o contrato aceita `00:00` e normaliza). Horas LOCAIS da empresa (`empresas.fuso_horario`);
- **COMPATIBILIDADE**: `ativo = false` significa "não controla horário" → recebe pedidos a qualquer hora, sem selo nenhum no cardápio. É o estado de toda empresa que nunca configurou e de todas as anteriores à migration (nenhuma ficou fechada). Ligado sem período nenhum = sempre fechada. Desligar não apaga os períodos;
- **REGRA ÚNICA**: `calcularFuncionamento(configuracao, instante, fuso)` em `@jaa/contratos` (`empresas/funcionamento.ts`), chamada só no SERVIDOR com o relógio dele. Devolve `controlado`, `abertoAgora`, `fechaAs`, `proximaAbertura { diaSemana, hora, diasAFrente }`, `reabreHoje` e os TEXTOS prontos (`resumo`: "Aberto agora · até 23:00" / "Fechado · abre amanhã às 08:00"; `aviso`: "Esta empresa está fechada agora. Abre novamente hoje às 18:00."). Aberta = período de hoje em andamento OU período de ontem que passou da meia-noite. A próxima abertura é procurada na semana circular (domingo → segunda sem caso especial). **Web e Mobile não comparam horário**: recebem estado e textos;
- **validação** (`periodosFuncionamentoSchema`): até 4 períodos por dia; sobreposição recusada na semana inteira, inclusive quando o período que atravessa a meia-noite invade o dia seguinte (domingo → segunda também). O banco não repete essa checagem: a semana é sempre gravada INTEIRA, numa transação com a empresa travada;
- **API**: `GET|PUT /empresas/:empresaId/funcionamento` (`ver-empresa` / `editar-empresa`; PUT substitui a semana e a chave); `GET /publico/empresas/:identidadeId/funcionamento` (sem sessão, consulta leve); e `funcionamento` (estado + `hoje` + `semana`) acompanha o catálogo público e o detalhe do produto — o MESMO cardápio da conversa e do link `/@usuario`;
- **bloqueio real**: `criarPedido` recalcula no instante da CONFIRMAÇÃO; fechada → 409 `EMPRESA_FECHADA` com o `aviso`, nada é criado (o carrinho do cliente não é tocado). Única exceção: repetir uma tentativa (`idCliente`) que JÁ virou pedido continua devolvendo aquele pedido;
- **não mistura com a programação semanal das opções**: terça às 15h valem as opções de terça, aberta ou fechada; fechada, o pedido não é criado. `diaOperacionalDaEmpresa` continua sendo o dia do calendário local — **pendente de decisão**: se a madrugada de um período iniciado ontem (01:00 de um turno 18:00–02:00) deve usar as opções do dia em que o turno começou;
- **Web**: gestor em Perfil da empresa → "Horários de funcionamento" (`features/empresas/components/horarios-de-funcionamento.tsx`; rascunho + "Salvar horários", dia aberto/fechado, vários períodos, "Copiar para todos os dias"). Cliente: `FuncionamentoDaEmpresa` no topo do cardápio (uma linha + "Horários" abre a semana); `useFuncionamento` reconsulta a cada minuto e quando a aba volta a ficar visível. **Ação indisponível que explica** (`components/ui/acao-indisponivel.ts`): fechada, "adicionar" e "Confirmar pedido" usam `aria-disabled` + aparência apagada — nunca `disabled` — e o toque/Enter mostra o `aviso`;
- **Mobile** (paridade, sem regra nova): `features/catalogo/lib/funcionamento.ts` só apresenta o que o servidor mandou (`estado.resumo`, `estado.aviso`, `semana`, `hoje`); `FuncionamentoDaEmpresa` no topo do cardápio (linha + "Horários"), `useFuncionamento` (a cada minuto e ao voltar ao primeiro plano, `AppState`). Fechada, "adicionar" e "Confirmar pedido" ficam apagados mas tocáveis e explicam com `Alert`; 409 `EMPRESA_FECHADA` mostra a mensagem do servidor e não limpa carrinho nem tentativa;
- **pendente**: edição do fuso da empresa; exceções por data (feriados); cache do catálogo público precisa levar o estado em conta. Banco LOCAL na `0047`; produção/Neon não.

## @usuario

- identificador público da identidade, separado do telefone;
- telefone não deve ser usado como identidade pública;
- normalizado em minúsculas e único;
- 3–30 caracteres;
- nomes institucionais reservados ficam centralizados em `@jaa/contratos`; a lista pode evoluir.

---


## Conversas com empresa e catálogo do cliente (Fase 2)

**Identidade ATUANTE** (sem sistema paralelo de chat empresarial): toda operação do mensageiro acontece em nome de uma identidade — a pessoal da conta ou uma empresarial que ela pode operar.

- o cliente envia só a INTENÇÃO: cabeçalho `x-jaa-identidade` (HTTP) e `auth.identidadeId` (handshake). Ausente = pessoal;
- o servidor resolve com `autenticarIdentidade` → sessão → conta → `autorizarOperacaoIdentidade` (mesma camada de permissões da empresa). Não autorizada → 403 `IDENTIDADE_NAO_AUTORIZADA` no HTTP e recusa no handshake. localStorage, slug, `empresaId` ou `identidadeId` do corpo nunca autorizam;
- **inbox por identidade**: a lista de conversas, o histórico, não lidas, estados, notificações, presença e digitando são consultados para a identidade atuante no servidor (não é filtro visual). Selecionar a empresa não dá acesso às conversas pessoais e vice-versa;
- **PARTICIPAR ≠ OPERAR**: qualquer pessoa pode conversar COM a empresa; só quem tem vínculo pode falar COMO a empresa (hoje, o proprietário);
- conversa direta continua pelo par canônico de IDENTIDADES: Pessoa→Empresa e Empresa→Pessoa resolvem para a mesma conversa. Abrir por @usuario aceita pessoa ou empresa com status ativo;
- para o cliente, quem fala é a identidade (ex.: "Pizzaria BH"); a pessoa que digitou **nunca** é exposta. Auditoria interna: `mensagens.operador_usuario_id`, `editada_por_usuario_id` e `excluida_por_usuario_id` guardam a conta que executou cada ação e jamais são serializadas. Com atendentes, a presença da empresa agrega as conexões de todos os operadores — nada precisa mudar;
- pendências: anti-spam/solicitação de mensagem para conversas com empresas, e revogar acesso de quem está conectado quando um vínculo for removido (hoje o vínculo é checado a cada requisição e a cada nova conexão).

**Catálogo do cliente** (`/publico/...`, sem autenticação; contrato próprio em `catalogo/catalogo-publico.ts`):

- `GET /publico/empresas/:identidadeId/catalogo` e `.../catalogo/produtos/:produtoId`: resolvem a empresa pela **identidade pública** (empresa ativa) e devolvem só produtos **disponíveis**, com id, nome, descrição e preço em centavos. Nunca proprietário, conta, vínculos, permissões, `empresaId` interno ou campos administrativos; nenhum parâmetro transforma a consulta em administrativa;
- mesmo domínio Produto da administração (nada é copiado para "produto do chat"); a futura `/loja/<slug>` reusa a mesma consulta, resolvendo a empresa pelo slug;
- `GET /descoberta/empresas?busca=` é uma descoberta TÉCNICA autenticada e temporária (não é o "Encontrar"); lista só empresas ativas. Pendente antes de abrir ao público: rate limit e cache.

Web: "Agindo como" passou a guiar o mensageiro; na conversa com empresa há **Ver produtos** (lista → detalhe, com a imagem principal do produto quando houver) e, para o cliente, **Adicionar ao carrinho** (seção "Carrinho e Pedido Jaa"). **Mobile**: a autenticação mobile já existe (seção 5), mas as telas do fluxo de cliente (conversar com empresa e ver catálogo) ainda não; contratos e API já são reutilizáveis por ele.

## Carrinho e Pedido Jaa (Fase 2 — criação do pedido na conversa)

Fluxo implementado: cliente → conversa com a empresa → **Ver produtos** → adiciona ao carrinho (com quantidade) → revisa o carrinho → **escolhe o endereço de entrega** (seção "Endereço e ponto de entrega") → informa como vai pagar **na entrega** → confirma → **Pedido Jaa criado** → a empresa recebe o pedido na própria conversa.

**1. Um único domínio de Pedido.** Não existem "pedido do chat", "pedido da loja" nem "pedido do app": tabelas `pedidos` + `itens_pedido` servem a todas as origens. A origem é **atributo** (`origem`, hoje só `conversa`, com `conversa_id` exigido por CHECK), não um sistema paralelo. A loja pública e o feed entrarão como novas origens, sem domínio novo.

**2. Pagamento é NA ENTREGA; o Jaa não processa pagamento.** Nenhum gateway, cobrança, split, carteira ou saldo. O pedido só registra a **instrução** de pagamento combinada entre cliente e empresa.

**3. Formas: DINHEIRO ou CARTÃO na entrega** (`forma_pagamento_entrega`). Nada além disso nesta etapa (sem Pix, sem online). *(2026-11-30: o valor `pix` existe só para a Compra Rápida — ver "Compra Rápida — Retirada no Local"; o pedido da conversa continua só com dinheiro ou cartão, também pelo CHECK `pedidos_pix_so_compra_rapida`.)*

**4. Troco só existe no DINHEIRO.** `troco_para_centavos` é preenchido apenas quando o cliente diz que precisa de troco; a pergunta "Troco para quanto?" só aparece no dinheiro e só depois dessa escolha.

**5. Sem troco quando não é preciso.** Dinheiro sem troco grava `NULL`. Troco **igual** ao total é normalizado para `NULL` (não é troco); troco **menor** que o total é recusado (`PAGAMENTO_INVALIDO`).

**6. CARTÃO nunca tem troco.** O contrato do cartão é `.strict()` (troco no corpo = 400) e o CHECK `pedidos_troco_por_forma` impede a linha no banco.

**7. Nenhuma credencial financeira.** É proibido pedir, trafegar, exibir ou armazenar número, nome impresso, validade, CVV, senha, token ou qualquer dado de cartão. O pagamento é presencial, com a solução da própria empresa.

**8. O servidor é a autoridade do dinheiro.** O cliente envia só `produtoId` + `quantidade`; a API relê preço e disponibilidade no banco, recalcula subtotais e total em **centavos inteiros** e recusa produto indisponível, de outra empresa, inexistente ou repetido (`ITENS_INVALIDOS`). O carrinho do navegador é interface: nunca autoridade comercial. Segunda linha de defesa no banco: CHECK `itens_pedido_subtotal_coerente` (`subtotal = preço × quantidade`) e limites de quantidade/preço/total.

**9. Itens são SNAPSHOT.** `itens_pedido` guarda nome, preço unitário, quantidade e subtotal **no momento do pedido**; mudar o preço do produto depois não altera pedido nenhum. `produto_id` é referência auxiliar (`ON DELETE SET NULL`), não a fonte do valor.

**10. O carrinho é de UMA empresa só.** Produto de outra empresa exige **substituição explícita** confirmada pelo cliente — nunca troca silenciosa. O carrinho é persistido por identidade no navegador (sobrevive a recarregar e navegar) e some ao confirmar o pedido.

Modelagem e garantias:

- `pedidos`: `empresa_id`, `cliente_identidade_id`, `conversa_id` (FK composta `(conversa_id, cliente_identidade_id)` → `participantes_conversa`: o banco exige que o cliente participe da conversa), `status` (`status_pedido` já com `recebido → confirmado → em_preparacao → pronto → saiu_para_entrega → em_rota → entregue`; **default `recebido`**; a evolução e o cancelamento estão em "Operação do pedido"), forma de pagamento, troco, `total_centavos`, `id_cliente`;
- **criação atômica**: pedido + itens + mensagem do card em **uma transação**; ou tudo existe, ou nada existe (evento realtime só depois do commit);
- **idempotência** igual à das mensagens: `id_cliente` único por identidade (`pedidos_id_cliente_por_identidade_unico`). Repetir a mesma tentativa devolve **200** com o mesmo pedido (sem segundo card, sem segundo evento); a mesma chave com conteúdo diferente é **409 `ID_CLIENTE_REUTILIZADO`**;
- **card na conversa sem duplicar dados**: `mensagens.tipo` ganhou `pedido` e a coluna `pedido_id` (CHECK `mensagens_pedido_por_tipo`: tipo `pedido` ⇔ `pedido_id` presente, conteúdo vazio). O card lê o Pedido real (resumo em subconsulta JSON), então realtime, não lidas, notificações e exclusão continuam valendo sem regra nova. Card não é texto: não se edita nem responde;
- **API**: `POST /pedidos` (só identidade **pessoal**; empresarial = 403) e `GET /pedidos/:pedidoId`, visível **apenas** ao cliente dono e a quem opera a empresa do pedido — qualquer outra identidade recebe 404 (não revela existência);
- Web (técnica): "Adicionar" na lista/detalhe do catálogo, painel **Carrinho** (quantidade, remover, total, forma de pagamento, troco), confirmação, **card do pedido** no balão e **Ver pedido**. **Mobile**: nada de carrinho/pedido ainda (a autenticação mobile existe; faltam as telas); contratos e API são reutilizáveis por ele.

## Operação do pedido: empresa conduz, cliente acompanha (Fase 2)

Mesmo domínio Pedido: a EMPRESA opera, o CLIENTE acompanha. Não existe pedido paralelo, nem nesta etapa entregador, GPS, mapa, rota, ETA ou frete — só a evolução operacional do estado.

**Máquina de estados** (`pedidos/status-pedido.ts`, compartilhada por API e clientes; o servidor é quem decide, o cliente usa só para exibir):

```text
recebido → confirmado → em_preparacao → pronto → saiu_para_entrega → em_rota → entregue
                              ↘ (a qualquer momento, pela empresa) cancelado
```

- **um passo por vez**: salto (recebido → entregue) e regressão (em_rota → em_preparacao) são recusados com 409 `TRANSICAO_PEDIDO_INVALIDA`;
- **pronto → saiu_para_entrega exige entregador atribuído e ativo** (409 `ENTREGADOR_NAO_ATRIBUIDO`; ver "Entregadores e atribuição");
- **dois terminais**: `entregue` (fim normal) e `cancelado` — nenhum dos dois avança, retrocede ou cancela de novo;
- **CANCELADO é da empresa**, enquanto o pedido não terminou, e **exige motivo curto** (3–200 caracteres; sugestões na interface + texto livre), gravado em `pedidos.motivo_cancelamento` (CHECK: motivo ⇔ cancelado) e no histórico. O cliente ainda **não** cancela sozinho: solicitação de cancelamento será outra regra;
- a interface mostra **só a próxima ação válida** (Confirmar pedido → Iniciar preparação → Marcar como pronto → Saiu para entrega → Marcar em rota → Marcar como entregue), nunca sete botões de status; cancelar exige confirmação explícita com motivo.

**Histórico append-only** (`historico_status_pedido`): `pedidos.status` é o estado ATUAL; a tabela guarda o que aconteceu (status, `ocorrido_em`, motivo quando cancelado). O evento `recebido` é gravado **na mesma transação da criação** do pedido (migration 0011 fez o backfill dos pedidos anteriores), e cada mudança grava status + histórico **numa transação só** — atual e histórico nunca divergem. Índice único `(pedido_id, status)`: o fluxo não repete etapa. Nada de evento futuro adiantado: a timeline exibida deriva as etapas futuras da máquina de estados só para visualização.

**Concorrência**: a empresa envia o `statusAtual` que estava vendo e o UPDATE só se aplica se o banco ainda estiver nesse status (`where id = … and status = …`). Dois operadores simultâneos → um vence, o outro recebe 409 e recarrega. Nunca se produz histórico impossível.

**PEDIDO NÃO É CONVERSA PARA A EMPRESA.** O card do pedido (mensagem `tipo: pedido`) existe só na conversa de QUEM PEDIU: `visivelPara` esconde o card de toda identidade que não seja o remetente (histórico, lista de conversas, última mensagem) e `naoLidasSql` não o conta. `criarPedido` publica `mensagem-criada` só para o cliente — a empresa não recebe `mensagem:nova`, notificação nem não lida, e uma conversa que só tem o card não aparece na lista dela. A conversa direta continua existindo: mensagem real (ou "Conversar com <cliente>" na tela do pedido) funciona como sempre. A empresa recebe **`pedido:novo { pedidoId }`** (`EVENTO_PEDIDO_NOVO`, canal `eventosPedidos`, só para a identidade empresarial, após o commit), que alimenta: a lista de Pedidos (relê a página atual; também ao reconectar), o **contador do item Pedidos** e o som de novo pedido (Web `PADRAO_SOM_NOVO_PEDIDO`; Mobile som 02), uma vez por pedido. **Contador de Pedidos** (`use-pedidos-aguardando.ts`, Web): pedidos RECEBIDOS aguardando a empresa = `total` do filtro "Recebidos" — derivado do servidor como as não lidas, sem contador paralelo nem migration; sobe com pedido novo e desce quando a empresa age (preparar/cancelar), não por apenas abrir a lista; relido em `pedido:novo`, `pedido:status-atualizado` e reconexão, nunca por tempo. **Quem pede vira contato da EMPRESA** (`garantirContato` em `criar-pedido.ts`): agenda da identidade EMPRESARIAL, nunca da pessoal de quem opera; depois do commit, fora da transação do pedido, idempotente, sem alterar apelido/favorito. Contato ≠ conversa: ele pode estar na agenda sem aparecer em Conversas.

**Pedido do cliente DENTRO da conversa (Web e Mobile)**: a mensagem de pedido não é balão nem card com botão — ela É o acompanhamento, na largura da conversa (`pedido-na-conversa.tsx` em cada app; regras do app em `lib/pedido-na-conversa.ts`). Não existe mais "Acompanhar pedido", painel, modal, rota ou `DetalhePedido` do cliente. **Ativo** (não terminal) = sempre aberto: nº e data/hora, status em destaque + frase (`EXPLICACAO_STATUS_PEDIDO_CLIENTE`), linha do tempo em trilho (`montarTimelineAcompanhamento`: a mesma de `montarTimelinePedido`, e sem histórico deriva as etapas do status SEM horário), resumo (itens, subtotal, taxa, total, pagamento), "Itens do pedido" que abrem/fecham no lugar, endereço com "Ponto de entrega confirmado" e a seção **Entrega** (`AcompanhamentoDoPedido emCartao`: fila, entregador com "Conversar" e o mapa de DOIS pontos só quando a entrega dele é a atual e há posição — Leaflet na Web, Mapbox nativo no app; antes disso a seção não ocupa espaço). **Entregue/Cancelado** = linha compacta ("Pedido #19 · Entregue · 2 itens · R$ … · data") com "Ver detalhes" que abre ali mesmo e "Recolher"; ao finalizar, recolhe sozinho. Dados: o resumo vem da própria mensagem, mantido em tempo real por `pedido:status-atualizado`; horários, endereço e motivo são relidos de `GET /pedidos/:id` quando o status muda. Visual: superfície NEUTRA (`superficie-suave`) com cartões brancos; o verde fica para status, linha do tempo, ícones e confirmações. O componente mede a PRÓPRIA largura — Web por `@container` (duas colunas internas a partir de 34rem de componente), app por `onLayout` (a partir de 560 px; abaixo de 320 px o respiro diminui) — nunca a janela, e nunca coluna nova do aplicativo. **Web (refinado)**: superfície BRANCA com cartões de borda discreta (sem placa colorida); coluna esquerda = Acompanhamento + Entrega (avatar de iniciais, nome, @usuario, "Conversar" no cabeçalho da seção, situação na fila e o mapa só com posição real; antes de haver entrega, uma linha informativa), coluna direita = Resumo + Itens + Endereço; as colunas são pilhas alinhadas pelo topo, com altura natural (nada esticado nem com altura fixa). No app, em duas colunas, o endereço ainda fica na coluna da linha do tempo. A gestão da empresa (`DetalhePedido`, timeline compacta ✓ ● ○) não mudou.

**Atribuição MANUAL = fluxo automático para quem entrega.** Atribuir à mão um pedido PRONTO fora de saída (Pedidos → Atribuir entregador) cria a SAÍDA de um pedido pelo mesmo caso de uso da montagem manual (`criarSaidaAutorizada`), e toda saída manual (montada, atribuída ou transferida) respeita a `liberacao_automatica` da empresa (`liberarSaidaManualSeAutomatico`): com ela ligada (padrão) já nasce `liberada_retirada`, que é o estado em que o app mostra "Sair para entrega"/"Recusar rota". Antes, a atribuição solta chegava ao entregador sem ação nenhuma. Liberar de novo uma saída já liberada é idempotente. Trocar o entregador de uma rota que só tem aquele pedido é troca direta (sem a confirmação de transferência, que continua valendo para rotas com outros pedidos). Pedido sem ponto confirmado ou que já saiu para entrega segue pela atribuição simples. **Acompanhamento do cliente**: `entregador` é `identidadeVisivelSchema` (com `fotoUrl` pela regra de privacidade de foto, observador = cliente do pedido); o mapa só existe com a entrega dele sendo a atual e posição recente, e no lugar dele vai a frase de `avisoNoLugarDoMapa`. **Rastreamento no app**: precisão ALTA e distância mínima zero (com "equilibrada" + 30 m o aparelho parado/dentro de prédio não enviava posição nenhuma e o cliente nunca via o mapa); a política `decidirEnvioDePosicao` continua limitando as requisições; a primeira posição sai ao iniciar; rota em andamento religa o rastreamento ao abrir o app (sem diálogo) e o id da saída rastreada fica no armazenamento seguro. A frase "Pedido #N enviado para a empresa" e o painel lateral que a exibia saíram da conversa da Web.

**Auditoria**: `historico_status_pedido.operador_usuario_id` guarda a CONTA que executou pela empresa (null quando o evento nasceu do cliente, na criação). Como em mensagens, **jamais é serializado**: para o cliente quem opera é a EMPRESA, nunca uma pessoa.

**Autorização** (central, `autorizarEmpresa`, com as permissões novas `ver-pedidos` e `gerenciar-pedidos`): empresa nenhuma lista, abre, altera ou cancela pedido de outra; sem acesso e inexistente são 404. O CLIENTE só lê o próprio pedido (`GET /pedidos/:id`, com histórico): qualquer tentativa de definir status, confirmar, cancelar ou usar as rotas da empresa é 404, inclusive mandando `x-jaa-identidade` da empresa.

**API** (intenção operacional, nunca `PATCH { status: qualquerCoisa }`): `GET /empresas/:empresaId/pedidos?filtro&antesDe&limite` (mais recentes primeiro, cursor por id UUIDv7, limite padrão 20 e máximo 50; a resposta traz `total` = quantos pedidos o FILTRO tem ao todo, para "1–10 de 36" e "Página 1 de 4"; o filtro "Em entrega" agrupa `saiu_para_entrega` + `em_rota` só na interface), `GET /empresas/:empresaId/pedidos/:pedidoId`, `POST …/avancar` e `POST …/cancelar`.

**Realtime**: `pedido:status-atualizado` (após o commit) vai só para o cliente dono e a identidade da empresa — nunca broadcast, nunca para terceiros. **Não é mensagem**: não cria mensagem, não reordena a conversa e **não incrementa não lidas**; o MESMO card da conversa passa a mostrar o novo status. Detalhe e timeline são relidos da API (o evento avisa, o banco é a verdade).

Web (técnica): agindo como a empresa surge a área **Pedidos**, em DUAS telas, uma de cada vez (`area-pedidos-empresa.tsx`): a LISTA (filtros por status, legenda da entrega, 10 pedidos por página — `lib/paginacao-pedidos.ts` guarda filtro + cursores das páginas percorridas — com "X–Y de Z pedidos" e Anterior/Próxima) e, ao "Abrir" (botão ou toque no item), a TELA EXCLUSIVA do pedido ("← Voltar para pedidos" + `DetalhePedido` com timeline, entrega e a próxima ação). O pedido substitui a lista — nunca detalhe abaixo dela, modal ou drawer — e voltar devolve a mesma página, o mesmo filtro e a mesma altura da lista; o cliente abre **Ver pedido** no card e vê a timeline (concluídas ✓, atual ●, futuras ○) e, se cancelado, o motivo. **Mobile**: a empresa conduz os pedidos na aba Pedidos, com as mesmas duas telas, rotas e eventos (seção "Administração da empresa no Mobile").

### Recursos comerciais na conversa: a capacidade decide (2026-11-30)

- **Causa do defeito corrigido**: a conversa (Web e app) tratava QUALQUER empresa como loja (`outraEhLoja` = "é empresarial e não é o Suporte"). O catálogo público também não conferia a capacidade `catalogo`. Por isso uma barbearia só de serviços mostrava cardápio, pesquisa de produtos e carrinho vazio.
- **Regra única** (`recursosDaEmpresaParaCliente`, `@jaa/contratos`), lida por Web, app e servidor:
  - o catálogo só aparece com a capacidade `catalogo`;
  - carrinho e pedido só aparecem com `pedidos`;
  - apresentação do catálogo: "cardapio" (ícone de loja, "Ver cardápio") na Alimentação e em empresa ANTIGA sem tipo; "produtos" (sacola, "Ver produtos") nos outros segmentos.
- **Endpoint** `GET /publico/empresas/:identidadeId/recursos` → `{ segmento, catalogo, pedidos, apresentacao }`.
  - É endpoint próprio porque a identidade pública é `.strict()` no APK em uso.
  - Antes da resposta chegar, nada comercial aparece.
- **Servidor**:
  - `/publico/empresas/:id/catalogo` e o produto do catálogo respondem 404 `RECURSO_NAO_HABILITADO` sem `catalogo`;
  - `temCardapio` da identidade pública também exige a capacidade;
  - a criação do pedido já conferia `pedidos`.

## Compra Rápida — Retirada no Local (migration `0082`)

**Aprovada em 2026-11-30.** Venda no balcão: o cliente abre o endereço do balcão (`/@usuario/balcao`, direto ou pelo QR Code), escolhe as quantidades, toca **Pagar com Pix**, recebe o **número do pedido** e o Pix direto da empresa, paga e diz o número no balcão. Sem carrinho, endereço, frete, conversa ou cadastro. As exceções abaixo são EXCLUSIVAS dela; o pedido da conversa, a retirada comum e o delivery não mudam.

- **Mesmo domínio Pedido**: `pedidos.origem = compra_rapida`, `modalidade = retirada`, `forma_pagamento_na_entrega = pix`, `conversa_id` nulo (CHECK `pedidos_compra_rapida_coerente`); itens, snapshot, número por empresa, histórico e idempotência (`id_cliente`) são os de sempre. Sem conversa não há card; quem pede NÃO vira contato da empresa (o cliente pode ser visitante).
- **Capacidade `compra_rapida` — nunca tipo de empresa** (correção de 2026-12-02: os dois tipos "Compra rápida" de Alimentação e Comércio foram retirados antes de chegar a qualquer banco compartilhado; nenhum tipo traz a capacidade, então ela nasce **desligada**). É um **canal de pedidos próprio, independente da retirada tradicional**: exige `pedidos` (→ `catalogo`), e `pedidos` exige ao menos um canal — `entrega`, `retirada` ou `compra_rapida` (`CANAIS_PEDIDO` em `@jaa/contratos`; trigger `capacidades_empresa_dependencias` reescrito na 0082). A empresa pode vender SÓ pela Compra Rápida (então a conversa não oferece carrinho: `recursosDaEmpresaParaCliente.pedidos` exige uma modalidade da conversa) ou combiná-la com delivery e retirada. Desligar a retirada com ela ligada é livre; desligar o último canal leva `pedidos` junto; desligá-la não afeta pedidos já feitos. **Perfil → Recursos**: principal em Alimentação e Comércio (`CAPACIDADES_DO_SEGMENTO`); em Serviços, opcional em "Outros recursos" e só para empresa com catálogo (`organizarRecursos`). O enum `capacidade_empresa` ganha o valor por `ADD VALUE ... BEFORE 'agenda'` (sem semente que o use na mesma transação).
- **Produtos**: `produtos.compra_rapida` (padrão `false`: nenhum produto entra sozinho; escolha da empresa, produto a produto, no mesmo cadastro). Vendável = marcado + disponível + **sem montagem** (nenhum grupo de opções, obrigatório ou opcional: comprar é só a quantidade). Regra aplicada na marcação, na página e de novo na criação; produto que ganha um grupo depois de marcado some da página. `PUT /empresas/:empresaId/produtos/:produtoId/compra-rapida { ativa }` exige a capacidade (404 sem ela) e recusa produto com montagem (409 `PRODUTO_COM_MONTAGEM`). Índice parcial `produtos_compra_rapida_idx`.
- **Página pública**: `GET /publico/empresas/:identidadeId/compra-rapida` (contrato `.strict()`: empresa com foto pela privacidade de desconhecido, funcionamento, produtos com `categoriaId` e `categorias` — só as que têm produto oferecido, na ordem do cardápio; sem categoria vai por último). 404 `COMPRA_RAPIDA_INDISPONIVEL` sem a capacidade, sem Pix direto ou sem produto.
- **Endereços (correção de 2026-12-02)**: `/@usuario` é SEMPRE a página tradicional (conversa e cardápio) — nunca é tomada pela Compra Rápida. A Compra Rápida vive em **`/@usuario/balcao`** (`app/[identificador]/balcao`, `features/compra-rapida`); o QR Code do balcão aponta só para lá. Sem a capacidade (ou sem chave), só o `/balcao` fica indisponível ("não está disponível agora", com link para a página da empresa).
- **Layout** (paleta própria em `.tema-balcao`, escopo só da página): celular = cabeçalho compacto, faixa "Escolha, pague e retire no balcão.", abas de categoria (ativa em verde, contador do que já foi escolhido), categoria de 1 produto = imagem horizontal em destaque, de vários = grade de 2 colunas com − e +, trocar de aba mantém a seleção, total e "Pagar com Pix" presos ao pé. Tablet deitado (≥ 1024 px) = grade à esquerda (2–3 colunas, só ela rola) e painel permanente "Seu pedido" à direita (aumentar, diminuir, remover, total e "Pagar com Pix" grande). Nada começa selecionado; abrir a página não cria nada no servidor.
- **Autoatendimento em tablet** (`/@usuario/balcao?modo=autoatendimento`, endereço em Perfil → Recursos): botão "Tela cheia", sem "Seus pedidos aqui", pagamento com QR grande ("aponte a câmera do seu celular") e "Novo atendimento". **Isolamento entre clientes**: cada atendimento usa uma sessão de VISITANTE nova — ao abrir, em "Novo atendimento" e no recomeço por inatividade a sessão anterior é encerrada (`signOut`; o visitante NÃO é apagado, `disableDeleteAnonymousUser`), então o próximo cliente não vê, não reaproveita nem altera o pedido anterior (leitura de outra identidade = 404) e a empresa continua com o pedido. O modo ignora `?pedido=` na URL. Com conta real conectada no aparelho a compra é recusada (pede navegador sem conta), para nunca deslogar nem comprar em nome de alguém. **Inatividade**: escolhendo, aviso aos 60 s e recomeço aos 80 s; na tela do Pix, aviso aos 180 s e recomeço aos 210 s; só conta enquanto há atendimento em curso, por relógio local (sem consulta ao servidor, para não acordar o banco). Recomeçar NUNCA cancela pedido.
- **Disponibilidade por dia da semana**: existe só para OPÇÕES de produto (`opcoes_produto_dias`, capacidade `programacao_semanal`); produto com grupos de opções fica fora da Compra Rápida, então hoje não há regra por dia para produtos dela. Lacuna registrada, não implementada.
- **Visitante pode comprar SÓ aqui**: `POST /pedidos/compra-rapida`, `GET /pedidos/compra-rapida?empresaIdentidadeId=` e `GET /pedidos/compra-rapida/:pedidoId` têm `permitirVisitante`; `POST /pedidos` continua `CONTA_NECESSARIA`. A sessão de visitante nasce só no toque em "Pagar com Pix" (`POST /visitantes { compraRapidaEmpresaIdentidadeId }`): com a empresa disponível, o limite é por IP E empresa (120/h), porque no balcão muita gente compra pela mesma rede; sem isso vale o geral (10/h por IP). Identidade pessoal só (agindo como empresa = 403). Leitura só do próprio pedido (outra identidade = 404).
- **Anti-abuso**: 20 criações/h por identidade (`consumirLimiteDeUso`) e no máximo 3 pedidos AGUARDANDO PAGAMENTO criados na última hora pela mesma identidade (`LIMITE_DE_PEDIDOS_ATINGIDO`); o pedido abandonado deixa de contar depois da janela.
- **Visitante × pedidos**: expirar não apaga identidade que tem pedido (fica "encerrada", como autora de histórico); entrar numa conta EXISTENTE move os pedidos para a identidade pessoal dela (`transferirPedidos` em `vincular-visitante.ts`); conta nova mantém a mesma identidade.
- **Pagamento é situação FINANCEIRA, separada do status**: `pagamento_confirmado_em` + `pagamento_confirmado_por_usuario_id` (auditoria, nunca serializada ao cliente). `POST /empresas/:empresaId/pedidos/:pedidoId/confirmar-pagamento` (`gerenciar-pedidos`; idempotente; só pedido da Compra Rápida em aberto). O banco impede desfazer ou trocar a confirmação e confirmar pedido encerrado (trigger `pedidos_pagamento_confirmado_imutavel`). A empresa confirma só depois de ver o Pix na conta dela; o Jaa não vê extrato nem presume TxId no extrato.
- **Fluxo**: `recebido` → `entregue` (`fluxoStatusPedido/proximoStatusPedido(..., origem)`), sem preparação nem "pronto". Situação exibida: Aguardando pagamento → Pagamento confirmado → Produto entregue (ou Pedido cancelado). Entregar exige o pagamento confirmado: 409 `PAGAMENTO_NAO_CONFIRMADO` e CHECK `pedidos_compra_rapida_entregue_pago`. Cancelar segue a regra de sempre (empresa, com motivo; sugestões próprias como "Pagamento não identificado"), preservando o histórico; cancelado depois de pago aparece como tal.
- **Tela do pedido** (cliente): número em destaque (`formatarNumeroCompraRapida`: "#0042"), situação, total, QR Code e Pix Copia e Cola, resumo e "Após realizar o pagamento, informe o número do pedido no balcão." Sem comprovante e sem mostrar a tela. Atualiza por `pedido:status-atualizado` (o resumo ganhou `origem` e `pagamentoConfirmadoEm`, opcionais) e relê ao reconectar ou voltar à aba — sem consulta por tempo. "Seus pedidos aqui" lista os da sessão nesta empresa.
- **Painel da empresa** (Web): mesma área Pedidos; selo "⚡ Compra rápida", número "#0042", situação do pagamento; ações "Confirmar pagamento" (com confirmação explícita) e depois "Entregar pedido". A lista só traz esses pedidos com `?compraRapida=sim` (a Web manda): o APK em uso não conhece a origem nem `pix`.
- **QR Codes (não confundir)**: o PERMANENTE do balcão aponta para `/@usuario/balcao` e fica em Perfil → Recursos (ver, baixar PNG/SVG, copiar link), gerado no navegador (`toqr`); o do PIX é por pedido, desenhado no navegador a partir do Copia e Cola gerado no servidor (`cobrancas_pix`).
- **Pix direto — Pix Estático / BR Code (migration `0083`, 2026-12-02)**. Uma estrutura só, atrás da fronteira `PixDireto` (`features/pedidos/lib/pix-direto.ts`), implementada em `features/pix/` (`criarPixDireto`): sem gateway, API bancária, intermediário ou taxa do Jaaa; o dinheiro cai direto na conta da empresa e a confirmação é sempre MANUAL.
  - **Cadastro** (Perfil → Recursos → "Recebimento por Pix", visível com a capacidade ligada): tipo de chave (CPF, CNPJ — inclusive alfanumérico —, celular, e-mail, aleatória), chave, nome do recebedor (até 25) e cidade (até 15), sugeridos pelo nome e cidade da empresa. `GET|PUT|DELETE /empresas/:empresaId/recebimento-pix`, permissões `ver-recebimento-pix`/`gerenciar-recebimento-pix` (só o proprietário; sem capacidade associada). Normalização no servidor (`normalizarChavePix` em `@jaa/contratos`, formato do DICT); alterar tem limite de 10/h por conta e empresa; quem alterou fica em `atualizado_por_usuario_id`. **Formato válido ≠ chave existente ou da empresa**: o Jaaa não consulta o DICT; o banco do pagador mostra o nome do DICT (o nome do QR é ignorado por ele). Recomendado à empresa: um Pix de teste antes de abrir.
  - **Gerador próprio** (`features/pix/lib/br-code.ts`), conforme o Manual de Padrões para Iniciação do Pix (BCB v2.10.0, seção 2.6): IDs 00, 01=`12` (não pagar duas vezes), 26 {GUI `br.gov.bcb.pix`, chave, infoAdicional "Pedido 0042" se couber nos 99}, 52, 53=986, 54 (valor exato, de centavos sem ponto flutuante), 58, 59, 60, 62 {05 TxId}, 63 CRC16 (CCITT-FALSE). Testado com os vetores oficiais do manual (`1D3D` e `2875`). A biblioteca `gustavonpco/pix-br-code` foi avaliada e recusada (TxId dentro do campo 26, sem `***`, sem validação de limites, sem manutenção).
  - **TxId** = `JAAA` + número do pedido em 6 dígitos + os 8 últimos caracteres do id da empresa (`JAAA0000429F3C21AB`, 18 caracteres): o número só é único dentro da empresa, e duas empresas podem receber na MESMA chave Pix — sem o trecho da empresa o pedido 42 de ambas teria o mesmo TxId (corrigido em 2026-12-02; cobrança já emitida mantém o TxId com que nasceu). Único por empresa (`cobrancas_pix_txid_por_empresa_unico`). **Não presumir que o banco mostre o TxId no extrato**: a empresa confere valor, horário e o número dito no balcão.
  - **Cobrança congelada**: na primeira leitura do pedido aguardando pagamento, o código é montado e gravado em `cobrancas_pix` (uma linha por pedido, `on conflict do nothing`). Trocar ou remover a chave depois NÃO muda o Pix de pedido já emitido; a chave nova vale para os próximos. Pedido confirmado, entregue ou cancelado não mostra mais Pix. Repetir a mesma tentativa (`id_cliente`) devolve o mesmo pedido e o mesmo código.
  - **Liberação**: `COMPRA_RAPIDA_PIX=direto` liga o Pix direto (local: `apps/api/.env`); o padrão `indisponivel` mantém a Compra Rápida FECHADA — é o estado de produção até a aprovação do proprietário. A antiga prévia sem cobrança (`previa-local`) foi retirada.
  - **Limitações do Pix Estático** (por natureza, sem API bancária): o Jaaa não sabe se o Pix foi pago — nada é confirmado automaticamente; o mesmo código pode ser pago mais de uma vez por quem o tiver (o ID 01=`12` só orienta o app do pagador); pagamento feito DEPOIS do cancelamento ou em duplicidade cai na conta da empresa e a devolução é dela, pelo próprio banco — o Jaaa não devolve nem movimenta dinheiro; o valor vai no código, mas um app pode permitir alterar; nome do recebedor exibido é o do DICT.
- **Pendente**: Mobile (o app mostra o recurso em Recursos, mas não lista esses pedidos, não marca produtos, não cadastra a chave Pix nem mostra o QR Code do balcão; administrar pela Web); histórico geral "Meus pedidos" fora da página da empresa; tratamento de pedido abandonado (hoje a empresa cancela); revisão dos produtos com montagem só opcional (hoje ficam fora); investigação do teste intermitente de agendamento (`agenda-empresarial-api.test.ts` nº 31, só na suíte completa); validação com banco real (pagamento de teste) antes da liberação. Migrations `0082` e `0083`: aplicadas no banco LOCAL de desenvolvimento; no Neon, só com ensaio prévio e autorização.
