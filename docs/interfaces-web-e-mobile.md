# Interfaces Web e Mobile: visitante, Link do Jaa, paridade, UI e formulários

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

## Visitante sem conta (API e Web)

Quem abre o Link do Jaa (ou escolhe alguém na Home) sem conta entra DIRETO na conversa como VISITANTE (`apps/api/src/features/visitantes`):

- conta TEMPORÁRIA do Better Auth (plugin oficial `anonymous`, sessão normal), nunca token/sessão paralela; nasce só por `POST /visitantes` (rota pública do plugin desligada). Falha ao abrir (limite por IP, servidor, rede) aparece como falha, com "Tentar novamente" — não manda para a tela de entrar;
- a identidade do visitante é PESSOAL, marcada em `identidades_visitantes`; não conta como "a identidade pessoal da conta", não é contatável pelo @usuario técnico (`visitante_…`, prefixo reservado) e não aparece em busca;
- negar por padrão: só rotas com `permitirVisitante` (conversas, mensagens, bloqueios, leitura de perfil, busca e realtime); o resto responde `CONTA_NECESSARIA` e a interface pede "Criar conta / Entrar". No máximo 5 conversas NOVAS por visitante;
- conversão: entrar/criar conta com a sessão de visitante leva a conversa junto (gancho `after` do Better Auth, numa transação) — conta nova = a MESMA identidade muda de dona; conta existente = conversas transferidas e unidas, nunca duplicadas;
- expiração: 24 h sem atividade (relógio do banco); a limpeza preserva conversa com mensagens (histórico de quem tem conta). O visitante pode SAIR (logout com confirmação) e volta à Home;
- só na Web; o Mobile não cria visitantes.

## Link do Jaa, visitante e perfil público (Web)

- **Link do Jaa** = `https://<site>/@usuario` (rota `apps/web/src/app/[identificador]`, que só aceita "@" + @usuario válido; o resto é 404). O @usuario já é único entre pessoas e empresas e **não tem rota que o altere** — se um dia puder mudar, será preciso guardar os antigos para não quebrar links. Nenhum id interno na URL e nenhuma tabela nova. O dono copia o link em Perfil ("Link do Jaa"). App Links/deep link nativo **não existem**;
- **resolução pública**: `GET /publico/identidades/:nomeUsuario` (sem sessão; `identidadePublicaSchema`, `.strict()`), com a MESMA regra de quem pode receber conversa (`buscarIdentidadeContatavelPorNomeUsuario`: pessoa ou empresa ativa); inexistente/fora do formato = mesmo 404. Quem olha é um desconhecido: foto e frase de status só com visibilidade "todos" (`podeVer` sem contato nem exceção); `sobre` só de EMPRESA; `temCardapio` = empresa com produto disponível. Pendente antes de divulgar em escala: rate limit e cache (como no catálogo público);
- **visitante (sem conta)** vê a identidade, a ENTRADA de sempre já na página (sem botão intermediário: `FluxoAutenticacao` com `moldura`) e, se houver, o cardápio — o mesmo `CatalogoDaEmpresa` e a mesma consulta pública, só para olhar. Tentar adicionar produto NESTA página (sem sessão nenhuma) traz a entrada à vista com o foco no campo. A página rola inteira: nenhuma barra fixa nem altura fixa. Já com a SESSÃO de visitante (o AppJaa), o carrinho funciona: o visitante monta o pedido e a conta é pedida só no endereço ou na confirmação; ao entrar, o carrinho vai junto (regra em `empresas-catalogo-pedidos.md`, 2026-11-19);
- **retorno ao destino**: o destino é só `{ nomeUsuario, abrirCardapio }` na memória da página; o endereço `/@usuario` não muda durante o login. Não existe parâmetro de "voltar para" — logo não há open redirect. Depois de entrar/cadastrar (ou já autenticado), o `AppJaa` abre a conversa direta de sempre (`POST /conversas/diretas`, sem duplicar) e, se a empresa tem cardápio, com ele à mostra;
- **perfil público** (Web): tocar no nome/foto do cabeçalho da conversa abre `PerfilDaIdentidade` numa `Folha` adaptativa (`components/ui/folha.tsx`: sobe de baixo até `md`, painel lateral direito a partir de `md`; desenhada no `<body>` por portal — um `fixed` dentro da coluna da conversa ficava preso e cortado). Usa `GET /identidades/:id/perfil` (já existente): foto em destaque, nome, @usuario, frase de status ("Recado"), "Sobre" e o Link do Jaa (clicável + copiar). Privacidade aplicada no servidor: foto por `visibilidadeFoto`, frase por `visibilidadeStatus` (padrão "contatos"); `sobre` e `cidade` não têm controle de privacidade e vão a qualquer conta autenticada. No Mobile essa tela ainda não existe.

## Perfil e Conta no Mobile (paridade com a Web)

A aba Perfil do app (`tela-perfil.tsx`) tem os mesmos recursos da área de Perfil da Web, pelas MESMAS rotas e contratos — nenhuma regra nova, nenhuma autorização no cliente:

- **link público** (`features/perfil`: `lib/link-publico.ts`, `components/link-publico.tsx`): é o Link do Jaa da PRÓPRIA identidade (`<site>/@usuario`, pessoa ou empresa), sem outro padrão de URL. O endereço do site vem de `EXPO_PUBLIC_JAA_SITE_URL` (público); em desenvolvimento local, sem ela, usa o host do Metro na porta 3334; sem endereço conhecido o app mostra só o @usuario (não inventa link). "Compartilhar" usa a folha do sistema (`Share`) — não há biblioteca de área de transferência;
- **Perfil profissional** (`features/profissional`): abre DENTRO de Perfil (estado da tela, sem rota nova; o Voltar do Android retorna ao Perfil). Quatro etapas como na Web — Base (CEP pelo servidor, endereço, ponto confirmado no MESMO `MapaPonto` de blocos OSM do endereço de entrega, aberto no palpite do servidor), Atividades (escolhas, veículo obrigatório do Entregador ANTES de adicionar e ao salvar, horários digitados como HH:MM, agendamento, remover), Área (raio por − / + de 0,5 km, município pela busca do servidor, área desenhada marcando cantos no mapa) e Resumo (oportunidades de outras regiões, ativar/pausar). As regras de tela são a cópia de `apresentacao-perfil-profissional.ts` da Web (os apps não importam código um do outro; mudou lá, muda aqui). `MapaPonto` ganhou dois opcionais (`zoomInicial`, `sobreposicao`) que o endereço de entrega não usa;
- **senha** (`formulario-senha.tsx`): `GET|POST /conta/senha` (Better Auth), criar a primeira ou trocar informando a atual;
- **Minhas empresas** (`features/empresas`): listar, criar (slug sugerido pelo nome) e abrir (sempre relido do servidor), com o atalho "Agir como esta empresa" só para identidade que o servidor devolveu como operável. Pedidos, produtos, logística e horários de funcionamento também são administrados no app (seção "Administração da empresa no Mobile");
- tudo é JavaScript sobre módulos que o binário atual já tem — **não exige novo Development Build**. Pendente: validar em aparelho real (arraste do mapa dentro da rolagem, desenho de área, teclado nos campos de hora) e definir `EXPO_PUBLIC_JAA_SITE_URL` quando o site tiver endereço público.

## Administração da empresa no Mobile (paridade com a Web)

Agindo como EMPRESA, o app tem as mesmas cinco áreas da Web — **Conversas · Pedidos · Produtos · Logística · Perfil** (`apps/mobile/src/app/(abas)`; agindo como pessoa continuam Conversas · Contatos · Entregas · Perfil). A Web é a referência funcional: o app usa as MESMAS rotas, contratos e eventos, nenhuma regra nova e nenhuma autorização no cliente. As regras puras de tela são CÓPIA das da Web (os apps não importam código um do outro; mudou lá, muda aqui). Tudo é JavaScript sobre módulos que o binário já tem.

- **Pedidos** (`features/pedidos`: `tela-pedidos-empresa.tsx`, `detalhe-pedido-empresa.tsx`): lista com filtros e 10 por página, tela do pedido por cima da lista (voltar devolve a mesma posição), próxima ação, cancelar com motivo, atribuir/trocar entregador (com a confirmação de transferência) e contador de pedidos aguardando na aba;
- **Produtos** (`features/produtos`): lista com busca, filtro por categoria e paginação; criar/editar (o botão de salvar segue o rascunho real, `rascunho-do-produto.ts`); disponibilidade; imagem principal; categorias; grupos de opções em rascunho; programação semanal por dia; prévia com o `MontagemProduto` do cliente;
- **Logística** (`features/logistica`), com as três subáreas da Web: Operação (rotas, montar saída manual, liberar para retirada, sequência, última posição e mapa da rota), Entregadores (convite por @usuario, ativar/desativar, base com CEP/raio/ponto no mapa, fila) e Zonas e automação (zonas, taxa, compatibilidades, desenho da área, configuração do despacho, pendências fora de zona) — na Web, desde 2026-12-09, Zonas e automação ficam em Configurações → Entrega;
- **Perfil da empresa**: abas Perfil · Privacidade · Horários (`features/empresas/components/horarios-de-funcionamento.tsx`);
- **mapas**: os mapas novos usam o Mapbox NATIVO já instalado (`@rnmapbox/maps`, pela ligação protegida `features/entregas/lib/mapbox-nativo.ts`) — mapa da rota na visão da empresa (`TelaMapaDaRota` com `empresa`), ponto da base (`MapaPontoMapbox`; sem SDK/token, o mapa de blocos) e desenho de zona (`mapa-da-zona.tsx`: tocar cria ponto, arrastar ajusta, tocar no ponto e "Excluir ponto" remove — o equivalente de toque do duplo clique da Web; a regra do desenho é `editor-vertices-zona.ts`, a mesma da Web). O mapa de endereço do cliente e o desenho de área do Perfil profissional continuam com os blocos de imagem;
- **pendente**: validação da Logística em aparelho real.

## Entrada, links no chat e demais regras de interface (Web)

- **entrada/cadastro**: textos e exemplos em `features/autenticacao/lib/textos-entrada.ts`. Primeira tela separa "Entrar" (celular ou @usuario + senha) de "Novo no Jaa?" (criar conta com o celular); o código serve para criar a conta E para entrar sem senha — não existe redefinição de senha, e os textos não a prometem. **Placeholders são sempre modelos fictícios** (`(00) 00000-0000`, `@seunome`), nunca dado de conta. O aviso "Sem conexão" só aparece quando a conexão era esperada (com sessão);
- **campos de senha** (`components/ui/campo-senha.tsx`, `CampoSenha`; 2026-12-02): todo campo de SENHA da Web (entrar, criar conta, definir/trocar senha no Perfil) tem o olho à direita — começa oculto, alterna o `type` do MESMO input (valor, `name` e `autoComplete` intactos para gerenciadores de senha), `type="button"` (nunca envia o formulário), rótulo fixo "Mostrar senha" + `aria-pressed` e ícone que muda (`IconeOlho` / `IconeOlhoRiscado`). O PIN de 6 dígitos continua sem o olho;
- **conversa com Compra Rápida** (Modelo 1, 2026-12-08): com a Compra Rápida aberta ao público, a conversa com a empresa abre direto no cardápio dela (`PaginaCompraRapida integrado`), alternando com as mensagens só pelo ícone do cabeçalho; sem bloco "Aberto para compras" nem abas sob o cabeçalho. Detalhe em `empresas-catalogo-pedidos.md`.
- **confirmações** (`components/ui/confirmacao.tsx`, `DialogoConfirmacao`): desenhadas no `<body>` por portal, como a `Folha`. Um `position: fixed` dentro de elemento com `transform`/`translate` fica preso a ele — o "⋯" da lista de conversas é centralizado com translate, e a confirmação de "Apagar conversa" nascia espremida em 32 px, ilegível, sem dar para confirmar. O erro da ação aparece dentro do diálogo, inteiro e com quebra de linha;
- **Pesquisar no Jaaa** (Web): o campo (`pesquisa-jaa.tsx`) fica na coluna lateral e os resultados tomam a área central (`features/busca`; seção 14, "Busca unificada");
- **Salvar perfil** (Web e Mobile): `perfilFoiAlterado` em `@jaa/contratos` — desabilitado sem alteração, ao desfazer, enquanto salva e depois do sucesso;
- **links em mensagens** (Web): `segmentarMensagem` divide o texto em trechos e `TextoComLinks` os renderiza como nós do React (nunca HTML cru). Só http/https; externo abre em nova aba com `noopener noreferrer nofollow`; Link do Jaa do próprio site abre a conversa sem recarregar. **Copiar** no menu da mensagem existe quando há texto ou legenda. No Mobile não há linkificação nem "Copiar" ainda;
- **lista administrativa de Produtos** (Web, `lista-produtos.tsx` + `area-produtos.tsx`), mobile-first, conforme a referência visual aprovada: cabeçalho "Produtos" com duas ações só de ícone (Categorias e "+" Novo produto); busca + filtro "Todas" numa linha, sem botão (categoria filtra ao escolher, busca depois de 350 ms); um cartão por produto — imagem à esquerda, nome em cima, descrição logo abaixo (até 2 linhas), categoria discreta com ícone, preço MENOR no canto direito, à esquerda dos três pontos VERTICAIS (`MenuMais vertical`: Editar, Marcar indisponível / Tornar disponível). Tocar no cartão abre a edição; não há botão nem texto de ação no item. "Disponível" é o normal e NÃO tem selo — só o indisponível ganha um selo discreto e o item esmaecido. Paginação ‹ 1 / 2 › só com mais de uma página. A partir de `lg`, duas colunas;
- **Configurações da empresa** (Web, 2026-12-09; `features/empresas/components/configuracoes-da-empresa.tsx`, regras em `lib/configuracoes.ts`): agindo como EMPRESA, a área de id `perfil` (o `#perfil` de sempre) chama-se "Configurações" (ícone de engrenagem; "Config." na barra/coluna de ícones, nome completo no leitor de tela). Grupos por finalidade, cada seção só com a capacidade que lhe dá sentido: **Empresa** (Dados da empresa, Privacidade, Horário de funcionamento — com Pedidos), **Funcionamento** (Recursos — só a ativação; Entrega — zonas, taxas e automação, que saíram da Logística; Agenda — ativar/desativar; Central de Pagamentos — com Compra Rápida), **Personalização** (Aparência — layout; QR Code e autoatendimento) e **Administração** (Equipe — atalho para o menu Equipe). Desktop/tablet (md+): título, empresa atual discreta, menu interno à esquerda, só a seção escolhida à direita; celular: lista com ícone, nome e descrição, e cada seção numa página com Voltar. A seção fica guardada na aba (por empresa) e trocar respeita a saída protegida. Operação diária (Conversas, Pedidos, Produtos, Logística — Operação e Entregadores —, Agenda, Equipe) continua nos menus de sempre. O Perfil da PESSOA não mudou. Mobile: ainda com as abas antigas (Perfil · Privacidade · Horários);
- **topo no celular** (`app-jaa.tsx`): só o seletor de identidade — sem ícone de marca e sem a frase "Você responde como…" (que continua para leitor de tela); "Sair da conta" fica no fim do menu da identidade (`rodapeDoMenu`);
- **cardápio do cliente** (Web; o mesmo componente na conversa e no link `/@usuario`): o topo é UMA barra — aberto/fechado com "Horários" (semana só ao toque), busca e categorias; não há faixa "Cardápio de <empresa>" (o nome fica no rótulo acessível) nem a palavra "Disponível" (produto indisponível nunca chega ao cliente: a consulta pública só devolve disponíveis). Fechar é um X discreto na primeira linha da barra. Produtos numa superfície só, com divisórias. O respiro lateral segue a largura da COLUNA do cardápio (`@container`): abaixo de 32rem, 1 px de folga com área segura; acima, respiro normal e largura máxima de leitura;
- **faixas horizontais do cardápio** (`FaixaRolavel`): a borda esmaece (máscara) só do lado em que há conteúdo escondido. A faixa é `relative` de propósito: sem isso os controles escondidos das opções alargavam a página inteira;
- a legenda visual "Agindo como" saiu do seletor de identidade (o rótulo acessível continua); o menu do seletor abre conforme ONDE ele está — a variante completa (barra do topo, abaixo de `md`) abre para BAIXO, a compacta (rodapé da coluna de navegação, a partir de `md`) abre para CIMA — e tem altura limitada à área visível, com rolagem própria.


# 17. UI e Design System

Mobile e web devem possuir experiência coerente, mas não precisam compartilhar os mesmos componentes React.

## Web

Toda nova estilização web deve utilizar Tailwind CSS. É proibido criar CSS específico de página ou componente, inclusive CSS Modules, ou usar estilos inline para estilização convencional. Registre tokens, temas e animações na infraestrutura global do Tailwind. Bibliotecas de animação são permitidas com justificativa técnica, inclusive para produzir transformações dinâmicas necessárias. O `landing.css` existente é dívida técnica.

Preferir:

- componentes maduros;
- acessibilidade;
- shadcn/ui quando adequado;
- **uma superfície só**: as áreas de trabalho (Produtos, Pedidos, Logística, Perfil) usam a MESMA superfície do painel de Conversas (`bg-superficie`, no contêiner `data-area-de-trabalho` de `app-jaa.tsx`), com `border-borda` para separar e `bg-superficie-suave` para o que é secundário. `bg-fundo` fica para as telas fora do aplicativo (entrada, página do visitante); o papel de parede quente é só da conversa. Cor nova = token, nunca hex avulso;
- wrappers próprios em vez de alterar diretamente componentes de biblioteca.

## Mobile

Usar componentes e padrões apropriados ao React Native.

Não forçar componentes web dentro do mobile.

A biblioteca de styling mobile será definida/validada quando o aplicativo for inicializado. Não adicionar uma dependência apenas para imitar a estrutura web.

## Compartilhamento visual

Compartilhar quando fizer sentido:

- tokens;
- nomes semânticos;
- regras de marca;
- espaçamentos conceituais;
- tipografia;
- comportamento.

Evitar abstração prematura para compartilhar UI entre DOM e React Native.

## UX

Interfaces devem:

- funcionar bem em diferentes tamanhos de tela;
- possuir estados de carregamento, vazio e erro;
- fornecer feedback claro;
- respeitar acessibilidade;
- priorizar desempenho;
- evitar animações que prejudiquem fluidez.

---

# 18. Regra para Novas Interfaces

Quando uma funcionalidade visual complexa for iniciada:

1. entender o fluxo do usuário;
2. definir estados e ações;
3. criar a interface/fluxo;
4. validar experiência;
5. integrar a regra real/API/banco.

Isso não significa usar mocks onde dados reais já existem ou duplicar backend pronto.

Não criar migrations e estruturas extensas antes de entender o fluxo funcional quando a decisão de produto ainda estiver aberta.

---

# 19. Formulários

Quando houver formulários complexos:

- preferir React Hook Form quando adequado;
- Zod para schema/validação;
- validar novamente no servidor.

Não usar `useState` para reproduzir manualmente um sistema completo de formulários sem necessidade.

Formulários simples podem permanecer simples.

---
