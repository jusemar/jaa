# Home pública do Jaaa

Abra `http://localhost:3334/` com `npm run dev -w web`. Uma sessão válida mantém o aplicativo existente na home; sair da conta na home devolve a landing pública; contas incompletas seguem no cadastro. `/entrar` e `/cadastro` reutilizam o fluxo de autenticação existente. As rotas de links públicos continuam intactas.

A página e seus textos são pré-renderizados. O aplicativo autenticado é carregado separadamente. Os componentes de conversas usam os horários locais do navegador e entram após a hidratação, com espaço reservado para evitar diferenças de fuso.

## Começar a conversar (entrada real de visitante)

"Com quem você quer falar?" (`comecar-conversa.tsx`, no hero) NÃO é demonstração: as sugestões são perfis reais (consulta pública `/publico/identidades/:usuario`, sem sessão; lista em `NEXT_PUBLIC_JAA_SUGESTOES_HOME`), e a pesquisa é a mesma do mensageiro (`/busca`, pessoas e empresas). A sessão de visitante só nasce quando a pessoa pesquisa (2+ caracteres) ou escolhe alguém (`garantirSessaoDeVisitante`, que reaproveita a que existir). Escolher passa o destino para `EntradaPublica`, que troca a landing pelo MESMO `FluxoAutenticacao` do Link do Jaa (`/@usuario`) — sem nova página e sem login. Falha ao abrir a sessão aparece como falha, com "Tentar novamente". Os atalhos ("Ou comece por um destes") agrupam as sugestões por intenção a partir do dado público (`agruparPorIntencao`); "Precisa de um serviço?" é só texto, porque profissionais ainda exigem conta (o perfil público não diz o serviço e `/profissionais/busca` recusa visitante).

Sair (visitante): o mesmo `signOut` do Better Auth da conta, com confirmação antes; na Home volta à landing, fora dela vai para `/`.

## Demonstrações

A landing reutiliza `ListaConversas`, `BalaoMensagem`, `Cardapio`, `DetalheProdutoCatalogo` (incluindo `MontagemProduto`), `TimelinePedido`, `EntregadorDaEntrega` e `AvisoDaEntrega` e `SequenciaDaSaida`. Dados de demonstração são locais, sinalizados como exemplos, e não acionam APIs de mensagens, pedidos ou logística. O mapa SVG ilustra a sequência da rota; não é um mapa operacional nem screenshot. Na segunda rodada, os prints reais orientam cabeçalhos de conversa, cardápio/montagem, acompanhamento e zonas. Nenhum screenshot, nome, endereço, conversa ou foto de pessoa dos prints foi copiado para a página; o avatar usa as iniciais oficiais quando não há foto demonstrativa autorizada.

Logo: `/jaaa-logo-login.png`, já disponível na Web. Símbolo: `/landing/jaaa-simbolo.webp`, cópia otimizada do asset oficial `apps/mobile/assets/images/jaaa-icone.png`, sem alteração do original.

## Download

O botão "Baixar aplicativo" usa `NEXT_PUBLIC_APP_DOWNLOAD_URL` e o navegador baixa o APK DIRETO desse endereço — o armazenamento público de arquivos (Cloudflare R2). Nenhum byte passa pela Web: não existe rota, função nem arquivo em `public` para o APK. Sem URL HTTPS válida, a página informa "Download em breve", sem link.

O arquivo salvo se chama `jaaa.apk` porque o próprio armazenamento o entrega assim (`Content-Disposition`, gravado junto com o objeto) e o endereço termina em `jaaa.apk`. Um link para outro domínio ignora o atributo `download`, então não é a página que decide o nome.

Publicar ou trocar o APK: `npm run app:publicar-apk -w @jaa/api -- <arquivo.apk>` (script do servidor, com as credenciais dele). O endereço é fixo e o objeto é gravado com `Cache-Control: no-cache`: trocar o arquivo não exige mudar a variável nem publicar a Web de novo.

## Movimento e acessibilidade

CSS e IntersectionObserver realizam entradas progressivas, revelação da rota e deslocamento curto do marcador. `use-narrativa.ts` percorre recebido → preparação → aguardando coleta → saída/fila → sua vez, uma única vez ao entrar no viewport. Pausa fora da tela, cancela timers ao desmontar, e a escolha manual de fila/sua vez encerra a reprodução automática. "Rever etapas" permite repetir. Movimento reduzido exibe o estado final sem reprodução automática. As demos têm botões de seleção de estado e interações reais de catálogo. `prefers-reduced-motion` desliga animações. O conteúdo continua legível sem JavaScript, com âncoras, headings e link para pular ao conteúdo.

## Validação local

- `npm run test -w web`
- `npm exec -w web tsc -- --noEmit`
- `npm run lint -w web`
- `npm run build -w web` (ou `npm run build -w web -- --webpack` quando o sandbox impedir o subprocesso do Turbopack).

A validação de sessão em navegador utiliza respostas locais simuladas: não cria contas nem envia OTP. Nenhuma publicação, commit, push ou mudança de API, banco ou Mobile é necessária.

## Páginas comerciais de soluções

A Compra Rápida em `/compra-rapida` é a primeira página do catálogo. A seção **Empresas** da Home usa `solucoes/catalogo.ts` para oferecer acesso direto às soluções publicadas. Ao incluir novas páginas, registre título, descrição, rota e categoria no catálogo. Use **Vendas e autoatendimento**, **Alimentação e entregas** e **Agendamento e serviços** para agrupar entradas publicadas quando houver volume para uma página de catálogo em `/solucoes`. O menu principal mantém a entrada Empresas. Publique apenas categorias que tenham conteúdo e rotas que existam.

Para cada solução, apresente o produto e o problema específico do empresário. Conforme o segmento, combine demonstração visual, comparação da operação, benefícios operacionais e financeiros, condições de gratuidade, simuladores com premissas explícitas, jornada de configuração, FAQ e chamadas para cadastro. Cada página pode ter sua própria estrutura. Demonstrações usam dados fictícios e não emitem cobranças. A disponibilidade comercial precisa acompanhar as condições de liberação e configuração do produto.

Cada página pública tem um H1, título e descrição próprios, URL canônica em `jaaa.com.br` e imagem de compartilhamento com texto alternativo. O sitemap consome as rotas do catálogo. Valide o HTML público, as imagens, os links internos, a navegação por teclado, a preferência por movimento reduzido e o layout em desktop e celular.

A Web de produção é publicada pelo Git em `main`, com deploy automático do projeto `jaaa` na Vercel. Antes do push, compare os commits com a `main` remota e confira o conteúdo da entrega. Depois do deploy, valide o domínio oficial e o sitemap.
