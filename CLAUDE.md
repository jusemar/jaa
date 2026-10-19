CLAUDE.md — Regras Oficiais do Projeto Jaa
Este arquivo contém as regras arquiteturais, operacionais e de produto que um agente precisa conhecer antes de alterar o Jaa.
Ele é deliberadamente curto: não é changelog, inventário de endpoints, documentação de cada tela nem cópia da implementação.
O código, contratos, migrations e testes são a fonte de verdade dos detalhes de implementação atuais.
Em conflito entre uma sugestão genérica e uma regra explícita deste arquivo, este arquivo prevalece.

1. Produto e direção
O Jaa/Jaaa é uma plataforma de comunicação em tempo real cujo núcleo é o mensageiro. Comércio, logística, perfis profissionais e conteúdo social evoluem sobre o mesmo núcleo; o produto não deve virar um marketplace com chat anexado.
Marca exibida ao usuário: Jaaa. Nomes internos existentes (jaa, pacotes, rotas, ids, schemes e pastas) não devem ser renomeados apenas por branding.
Estado atual, em alto nível
Já existem, em diferentes níveis de maturidade:
- autenticação e perfil pessoal;
- identidades pessoais e empresariais;
- conversas e mensagens em tempo real;
- texto, resposta, edição, exclusão, imagem e áudio;
- estados de envio/entrega/leitura, não lidas, presença e digitando;
- empresas, produtos, catálogo e personalização;
- carrinho, pedidos, endereços e acompanhamento;
- entregadores, saídas, fila, zonas, despacho, rotas e rastreamento;
- Perfil Profissional e sua fundação de busca geográfica/textual;
- Web e Mobile consumindo a mesma API e os mesmos contratos;
- link público pessoal/empresarial /<@usuario> na Web, com conversa de visitante sem conta (seção 10).
Ainda não considerar como concluídos/abertos sem pedido explícito:
- feed/posts/curtidas/comentários e recomendação social;
- pagamentos online dentro do Jaa;
- push validado em aparelho e na variante de produção (a infraestrutura Android existe: ver abaixo);
- ETA completo do cliente;
- criptografia ponta a ponta;
- RBAC empresarial completo;
- infraestrutura distribuída de realtime/presença para múltiplas instâncias;
- qualquer nova grande frente não solicitada.
Regra: não use descrições históricas de “Fase 1” para proibir recursos que já existem. Antes de uma tarefa, inspecione o código real e identifique o domínio afetado.
2. Ambiente e segurança operacional
Desenvolvimento padrão
O desenvolvimento corrente deve usar:
- localhost;
- PostgreSQL local;
- API local;
- Web local;
- Mobile em ambiente de desenvolvimento apontando para a API local.
Não usar Neon, produção, Vercel, EAS, Cloudflare/R2 de produção ou serviços externos de produção durante desenvolvimento local, salvo solicitação explícita.
Nunca executar deploy, publicar update, criar build de produção, aplicar migration remota, alterar DNS, variáveis de produção, buckets, credenciais ou dados reais sem pedido explícito.
Produção existente
Produção existe e é separada do desenvolvimento:
- Web: https://jaaa.com.br;
- API: https://api.jaaa.com.br;
- PostgreSQL: Neon;
- APK Android distribuído pelo site;
- R2 para armazenamento conforme as fronteiras já existentes.
Conhecer isso não autoriza tocar nisso.
Banco em testes
Testes que escrevem no banco devem usar o mecanismo de banco local descartável já existente. Nunca apontar testes para o banco normal de desenvolvimento ou para produção.
3. Arquitetura oficial
Monorepo com:
jaa/
├── apps/
│   ├── mobile/      # React Native + Expo
│   ├── web/         # Next.js
│   └── api/         # API dedicada + realtime
├── packages/
│   ├── banco/       # Drizzle + schema + migrations
│   ├── contratos/   # Zod + DTOs + eventos compartilhados
│   └── ...
└── CLAUDE.md
Princípios:
- TypeScript estrito;
- organização por domínio/feature;
- API central como fronteira de segurança;
- PostgreSQL como fonte de verdade persistente;
- contratos compartilhados entre API, Web e Mobile;
- realtime encapsulado;
- YAGNI: criar abstrações somente quando houver caso real;
- modularidade sem microsserviços prematuros.
Regra de ouro
Mobile ─┐
        ├──> API ───> PostgreSQL
Web ────┘      │
               └──> Realtime
Web e Mobile nunca acessam PostgreSQL diretamente.
Somente código confiável de servidor acessa banco, segredos e autorização sensível.
4. Stack e convenções
Web
- Next.js;
- React;
- TypeScript;
- Tailwind CSS;
- TanStack Query quando apropriado.
Antes de alterar comportamento específico do Next.js, confira a versão instalada e, quando necessário, a documentação versionada presente no próprio pacote em node_modules/next/dist/docs/.
Não adicionar outro sistema de styling por conveniência. Para UI nova/alterada, permanecer no padrão Tailwind existente; não introduzir CSS Modules, styled-components ou CSS paralelo sem necessidade técnica explícita.
Mobile
- React Native;
- Expo;
- TypeScript;
- aplicativo único para pessoa, entregador, profissional e operação empresarial.
Não criar aplicativos separados por papel. Capacidades são liberadas pelo servidor e pelas identidades/permissões.
Mudança JS/TS compatível pode seguir o mecanismo OTA existente; mudança nativa exige novo binário. Não mexer em distribuição durante tarefa local.
API
- Node.js;
- TypeScript;
- API dedicada, independente do Next.js;
- HTTP para comandos e leitura persistente;
- Socket.IO para atividade/eventos realtime conforme arquitetura existente.
Handlers devem ser finos: validar → autenticar/autorizar → chamar caso de uso → responder.
Banco
- PostgreSQL 18+;
- Drizzle ORM;
- migrations versionadas;
- PostGIS 3.6, pg_trgm e unaccent já fazem parte dos requisitos do domínio profissional/geográfico.
No código próprio, preferir português claro. Banco em snake_case.
Validação
- Zod para entradas externas e contratos;
- contrato público compartilhado em @jaa/contratos;
- servidor sempre revalida;
- nunca confiar em tipo vindo apenas do cliente.
Evitar any; usar unknown + narrowing quando necessário.
5. Conta, identidade e autorização
Nunca tratar conta, identidade e remetente como sinônimos.
Conta
  ↓ pode operar
Identidade
  ↓ participa de
Conversa
  ↓ envia
Mensagem
Regras:
- Better Auth é responsável por conta, sessão, senha e OTP;
- o domínio Jaa é responsável pela identidade pública/social;
- cada conta humana possui uma identidade pessoal;
- uma conta pode operar identidades empresariais autorizadas;
- identidade pessoal e empresarial permanecem isoladas;
- empresa/funcionário nunca ganha acesso às conversas pessoais do proprietário por associação;
- cliente nunca escolhe sua autorização mandando usuarioId, empresaId, identidadeId, papel ou dono no payload;
- o servidor deriva conta e permissões da sessão;
- recurso inexistente e recurso não autorizado devem evitar vazamento de existência quando o padrão atual do domínio assim determina.
Autenticação
O sistema atual usa Better Auth com fluxos já implementados de:
- telefone + OTP;
- e-mail + OTP quando habilitado;
- identificador + senha;
- PIN de dispositivo autorizado;
- biometria no Android como proteção local do segredo do dispositivo.
Não criar segundo sistema de sessão/token/login para resolver uma feature.
Segredos do Mobile ficam em armazenamento seguro apropriado; nunca em armazenamento inseguro.
Telefone nesta fase segue a regra brasileira existente. Não internacionalizar sem decisão explícita.
6. Mensageria — invariantes
Mensagens são dado crítico.
Persistência
- mensagem só existe como enviada depois de persistida/commitada;
- evento realtime não substitui persistência;
- Socket.IO não é segunda fonte de verdade;
- reconexão não pode duplicar mensagens;
- envio deve preservar idempotência por tentativa do cliente;
- histórico usa paginação por cursor, não carrega tudo;
- remetente é uma identidade participante autorizada.
Conversas
- participantes são identidades, não contas;
- conversa direta entre duas identidades deve ser canônica: A↔B é a mesma conversa que B↔A;
- pessoa↔pessoa, pessoa↔empresa e empresa↔pessoa reutilizam o mesmo domínio;
- “participar da conversa” e “poder operar uma identidade” são permissões diferentes;
- contatos não são mecanismo de autorização.
HTTP x Realtime
Persistência/comandos de negócio permanecem via HTTP autenticado.
Realtime serve para entrega de eventos e atividade efêmera, incluindo conforme implementação atual:
- novas/atualizadas mensagens;
- entrega/leitura;
- não lidas;
- notificações in-app;
- presença;
- digitando;
- eventos de pedido/logística.
Sempre emitir eventos persistentes depois do commit.
Entrega e leitura
Manter o significado:
enviada → entregue → lida
- enviada = persistida;
- entregue = cliente destinatário confirmou processamento/recebimento;
- lida = destinatário confirmou leitura com a conversa efetivamente visível.
Estados não regridem.
Edição/exclusão
Respeitar a arquitetura atual:
- edição altera a mensagem existente, não cria outra;
- exclusão para todos usa tombstone;
- exclusão para mim é por identidade;
- referências/respostas não podem quebrar integridade da conversa.
Mídia
Texto, imagem e áudio reutilizam o mesmo domínio de mensagem. Não criar “chat de mídia” paralelo.
Arquivos grandes não ficam no PostgreSQL. Banco guarda metadados/chaves; storage fica atrás das interfaces do servidor.
7. Empresas, catálogo e pedidos
Multitenancy
- usuários pessoais são globais na plataforma;
- empresas são tenants lógicos no mesmo PostgreSQL;
- nenhuma aplicação/banco/tabela duplicada por empresa;
- toda consulta empresarial deve ser escopada e autorizada no servidor.
Empresa
Uma empresa possui identidade empresarial própria. A conta opera a empresa por vínculo/permissão; isso não transforma a identidade pessoal em empresarial.
@usuario é identificador público de identidade. Slug identifica endereço público empresarial, nunca autorização.
Produto e catálogo
Existe um único domínio de produto da empresa. Web, Mobile, conversa e futura loja pública devem apresentar o mesmo domínio, não duplicá-lo.
Dinheiro continua representado por centavos inteiros nas regras comerciais.
Programação semanal, horários da empresa, opções do produto e disponibilidade são conceitos separados; reutilize as regras existentes em vez de recalcular no cliente.
Pedido
Existe um único domínio de Pedido, independentemente da origem:
origem → Pedido Jaa → acompanhamento
Não criar “pedido do chat”, “pedido do mobile” ou “pedido da loja” como domínios diferentes.
Regras centrais:
- servidor recalcula valores e disponibilidade;
- itens do pedido são snapshot histórico;
- criação deve preservar atomicidade e idempotência;
- pagamento atual é na entrega, sem gateway;
- dinheiro/cartão na entrega seguem as regras existentes;
- nunca trafegar credenciais de cartão;
- empresa opera o pedido; cliente acompanha;
- máquina de estados e histórico existentes são autoridade.
Antes de alterar pedido, leia o caso de uso, contratos, schema e testes atuais. Não replique regras na UI.
8. Endereço, logística e rastreamento
Endereço
Endereço textual e ponto confirmado são informações diferentes.
- mapa não “corrige” silenciosamente o endereço digitado;
- geocodificação é sugestão, não confirmação;
- coordenada de entrega só vale após ação explícita do usuário;
- pedido guarda snapshot do destino;
- empresa vê o destino do pedido, não a agenda privada inteira do cliente.
Entregador
Entregador é uma capacidade/vínculo da identidade pessoal com uma empresa, não outra conta e não outro aplicativo.
Separar:
- vínculo/status administrativo;
- disponibilidade operacional;
- presença na base;
- aptidão para receber nova saída.
Empresa operar alguém e alguém executar entrega são permissões diferentes.
Saída de entrega
Uma saída agrupa pedidos de uma empresa para um entregador e possui sua própria máquina de estados.
Não misturar a máquina do pedido com a máquina da saída.
A sequência do Jaa é sugestão operacional. O entregador pode reordenar conforme as regras/versionamento existentes.
Rotas
O domínio usa uma fronteira de motor de rotas. Mapbox é implementação, não regra de negócio.
- domínio não deve conhecer payload do fornecedor;
- base e destinos são snapshots;
- GPS não dispara cálculo de rota a cada posição;
- fallback não deve inventar distância/duração/geometria;
- cliente nunca recebe dados de outras paradas.
Rastreamento
Rastreamento só pode existir durante contexto autorizado de entrega.
- posição atual ≠ histórico de percurso;
- validar idade, precisão e autorização;
- não rastrear continuamente pessoa fora de entrega autorizada;
- privacidade e escopo de eventos são obrigatórios.
9. Perfil Profissional
Perfil Profissional é uma capacidade da identidade pessoal, não outra conta.
Fundação atual usa:
- PostgreSQL/PostGIS;
- taxonomia em tabelas;
- busca textual determinística;
- áreas de atuação;
- base geográfica;
- horários;
- matching no banco.
Princípios:
- não hardcodar catálogo de profissões no frontend;
- geografia/matching em massa deve ser filtrada/indexada no banco;
- coordenada/base exata não deve vazar pela API pública;
- serviço, especialidade e atributo são conceitos diferentes;
- IA futura pode traduzir linguagem natural para filtros, mas o motor determinístico não pode depender de LLM.
Busca pública, oportunidades, agenda e expansões só devem ser alteradas quando a tarefa explicitamente tocar nelas.
10. Link público e acesso externo
O Link do Jaa existente é:
https://<site>/@usuario
- usa @usuario, não id interno;
- pode representar pessoa ou empresa contatável;
- resolução pública devolve somente dados permitidos;
- catálogo empresarial público reutiliza o mesmo domínio comercial.
Visitante sem conta (implementado: API + Web; detalhes em apps/api/src/features/visitantes)
Quem abre o Link do Jaa sem conta entra DIRETO na conversa com aquela identidade como VISITANTE (sessão aberta de forma transparente, sem cartão/botão intermediário). Invariantes:
- é conta TEMPORÁRIA do Better Auth (plugin oficial `anonymous`, sessão normal), nunca token/sessão paralela; nasce só por `POST /visitantes` (rota pública do plugin desligada);
- a identidade do visitante é PESSOAL (o tipo continua fechado) marcada em `identidades_visitantes`; com a marca ela não conta como "a identidade pessoal da conta", não é contatável pelo @usuario técnico (`visitante_…`, prefixo reservado) e não aparece em busca;
- negar por padrão: rotas só aceitam visitante com `permitirVisitante` (conversas, mensagens, bloqueios, leitura de perfil e realtime). Todo o resto (pedido, endereço, empresa, perfil profissional, contatos, perfil próprio...) responde `CONTA_NECESSARIA`;
- mesma mensageria e mesma conversa: nada de chat paralelo; no máximo 5 conversas NOVAS por visitante (a 6ª exige conta; as existentes continuam funcionando);
- conversão: entrar/criar conta com a sessão visitante no cookie leva a conversa junto (gancho `after` do Better Auth, numa transação). Conta nova = a MESMA identidade muda de dona (mesmo id) e só falta escolher nome/@usuario; conta existente = conversas transferidas, unidas à conversa que já existia com a mesma pessoa (nunca duplicadas);
- expiração: 24 h sem atividade (relógio do banco; cada uso aceito renova). Sessão vencida já não vale. A limpeza apaga o que é só do visitante; conversa com mensagens é histórico também de quem tem conta e é PRESERVADA (a identidade fica só como autora, sem sessão).
- interface: visitante utiliza o mesmo shell/navegação principal da identidade pessoal (AppJaa); diferenças são definidas por capacidades, e ações persistentes continuam exigindo conta (o servidor decide; a UI mostra o recurso e pede "Criar conta / Entrar").
Visitante existe só na Web (o link abre no navegador); o Mobile não cria visitantes.
Push no celular (apps/api/src/features/push)
- API → Expo Push Service → FCM; nunca FCM direto na API. Desligado por padrão (PUSH_ENTREGA).
- o dispositivo é da CONTA (instalação + sessão), nunca da identidade selecionada; quem recebe é resolvido no servidor: identidade destinatária → contas que podem operá-la → dispositivos válidos;
- push é assinante dos avisos que já existem (nova mensagem, avisos do Jaaa); não recria regra, não leva conteúdo de mensagem e nunca desfaz o fato;
- som é preferência da CONTA por categoria (mensagens/agendamentos, padrão ligado); o servidor escolhe o canal Android com som ou o "sem som" (canais distintos, porque som de canal criado não muda); o app nunca recria/sobrescreve canal existente, e o ajuste do Android prevalece;
- a chave da conta de serviço do Firebase fica só no EAS; google-services.json só do pacote da variante, fora do Git.
11. Uploads e armazenamento
Storage deve ficar atrás de interfaces do servidor.
Princípios obrigatórios:
- nunca guardar arquivo grande no PostgreSQL;
- banco guarda chave/metadados, não credencial;
- validar autorização antes de processamento caro;
- validar bytes/tipo/tamanho;
- remover EXIF quando aplicável;
- cliente nunca recebe credencial do storage;
- conteúdo privado usa acesso privado/assinado conforme arquitetura existente;
- falha de limpeza de objeto não pode deixar banco apontando para arquivo inexistente;
- prever limpeza de órfãos quando necessário.
Não acoplar domínio diretamente ao Cloudflare R2.
12. UI/UX e paridade Web/Mobile
Web e Mobile devem oferecer experiência coerente e consumir as mesmas regras de servidor, mas não precisam compartilhar componentes React.
Web
- Tailwind e design system atual;
- acessibilidade;
- tokens semânticos;
- componentes existentes antes de criar novos;
- evitar hex avulso quando há token;
- não colocar regra crítica de negócio em componente.
Mobile
- usar padrões React Native;
- não forçar componente Web dentro do app;
- app único com UI adaptada ao contexto;
- quando uma função existe na Web e deve ter paridade no Mobile, reutilizar API/contratos e adaptar a experiência, não omitir silenciosamente nem reconstruir backend.
Interfaces novas
Antes de uma interface complexa:
1. entender fluxo;
2. identificar estados e ações;
3. localizar API/domínio já existentes;
4. desenhar/adaptar a UI;
5. integrar sem duplicar regra.
Toda tela relevante deve considerar loading, vazio, erro, responsividade/tamanhos diferentes e acessibilidade.
13. Banco, migrations e contratos
Migrations
- schema versionado por Drizzle;
- migrations aplicadas nunca devem ser reescritas silenciosamente;
- mudança estrutural nova = nova migration;
- constraints importantes pertencem também ao banco quando aplicável;
- migrations de produção somente com autorização explícita e ensaio apropriado.
IDs
Respeitar os formatos existentes do Better Auth e das entidades Jaa. Mensagens usam UUIDv7 do PostgreSQL conforme arquitetura atual.
Contratos
packages/contratos pode conter:
- Zod;
- DTOs;
- payloads HTTP;
- respostas públicas;
- enums;
- eventos realtime;
- tipos inferidos.
Não colocar ali:
- banco;
- segredo;
- implementação de servidor;
- autorização sensível;
- componente React.
Preferir schema como fonte de tipo.
14. Segurança, privacidade e abuso
Obrigatório:
- nunca confiar no frontend;
- autenticação não substitui autorização;
- validar payload externo;
- autorizar participação e escopo no servidor;
- não expor segredo, cookie, senha, token ou credencial;
- não logar conteúdo privado de conversa como depuração comum;
- evitar enumeração de contas/recursos quando o domínio exigir resposta indistinguível;
- aplicar rate limit/proteção nos pontos críticos;
- impedir acesso entre empresas;
- preservar isolamento pessoal ↔ empresarial;
- uploads devem ser tratados como entrada hostil;
- localização exige minimização, contexto e autorização.
O produto deve permitir evoluir proteção contra spam, bloqueio, denúncia e solicitações de mensagem. Não usar “está nos contatos” como única defesa.
15. Performance e escalabilidade
Aplicar pragmatismo.
Quando aplicável:
- paginação;
- índices guiados por consultas reais;
- evitar N+1;
- selecionar somente campos necessários;
- não carregar histórico completo;
- limitar payloads realtime;
- evitar polling quando já existe evento adequado;
- medir antes de otimização complexa.
Não introduzir Redis, filas externas, microsserviços, Kubernetes, sharding ou motor de busca externo apenas por crescimento hipotético.
A arquitetura pode permitir extração futura sem implementar a infraestrutura antes da necessidade.
Enquanto presença/digitando dependerem de memória de processo e realtime não tiver coordenação distribuída, respeitar as limitações de instância existentes.
16. Dependências e qualidade
Antes de adicionar dependência:
1. procurar solução já existente no projeto;
2. validar compatibilidade com versões instaladas;
3. avaliar manutenção/maturidade;
4. evitar pacote para tarefa trivial;
5. não duplicar biblioteca de mesma finalidade.
Não fazer upgrade amplo de dependências durante tarefa não relacionada.
Código deve ser simples, legível, tipado, modular e testável.
Comentários devem explicar por quê, limitações externas, segurança ou workaround; não repetir a linha de código.
Dividir arquivos quando acumularem responsabilidades diferentes, sem fragmentação artificial.
17. Testes e validação
Alteração relevante exige validação proporcional ao risco.
Preferir:
- unitário para regra pura;
- integração para banco/API;
- contrato para payload;
- testes realtime para fluxos realtime;
- E2E/navegador para fluxo crítico de interface.
Antes de concluir, executar somente scripts que realmente existirem e forem aplicáveis, normalmente:
npm run typecheck
npm run lint
npm run test
npm run build
Para alteração restrita, validar o workspace afetado quando suficiente.
Nunca afirmar que testou algo que não executou.
18. Git e preservação do trabalho
Antes de alteração relevante:
- conferir estado do Git;
- preservar alterações do usuário e trabalho paralelo;
- não sobrescrever arquivos não relacionados;
- não usar git reset --hard, limpeza destrutiva ou equivalente sem autorização;
- não fazer commit/push/merge/rebase/troca de branch salvo quando solicitado ou necessário e autorizado.
Ao final, informar arquivos criados/alterados e testes executados.
19. Modo de trabalho do agente
Antes de codificar:
1. ler este arquivo;
2. inspecionar a estrutura real;
3. localizar implementações, contratos, migrations e testes relacionados;
4. identificar o domínio responsável;
5. verificar se já existe solução reutilizável;
6. só então propor/implementar.
O agente pode autonomamente:
- ler arquivos;
- pesquisar documentação técnica;
- executar lint/typecheck/test/build;
- investigar logs;
- validar interface local;
- corrigir problemas diretamente causados pela tarefa.
Deve parar/pedir autorização antes de:
- apagar dados reais;
- tocar produção;
- migration destrutiva/remota;
- alterar credencial real;
- efetuar cobrança/pagamento;
- publicar/deployar;
- escolher sozinho entre decisões de negócio materialmente diferentes.
Para mudanças grandes, primeiro registrar brevemente objetivo, abordagem e áreas afetadas; depois executar sem interromper com confirmações técnicas repetitivas.
20. Proibições absolutas
É proibido:
- Web/Mobile → banco diretamente;
- segredo no cliente;
- autorização decidida pelo cliente;
- regra crítica enterrada em componente visual;
- domínio duplicado para Web/Mobile/chat;
- any por conveniência;
- cast inseguro para esconder erro;
- abstração genérica sem caso real;
- arquitetura futura inteira antecipada;
- microsserviço/banco por empresa sem necessidade;
- acoplar negócio à biblioteca realtime ou ao provedor de mapa/storage;
- considerar UI/socket como prova de persistência;
- perder idempotência em retry;
- modificar migration já aplicada como se nunca tivesse existido;
- alteração destrutiva sem autorização;
- dependência desnecessária;
- misturar conversas pessoais e empresariais;
- implementar feature grande não solicitada só porque aparece no roadmap.
21. Pendências e decisões não fechadas
Não inventar decisão para assunto realmente em aberto.
Entre os temas que ainda exigem decisão específica quando se tornarem necessários estão:
- hospedagem final/escala horizontal da API;
- push na produção (Firebase do com.jaa.app) e iOS/APNs;
- infraestrutura distribuída de realtime/presença;
- política/contrato definitivo de provedores de mapas/rotas em escala;
- filas/Redis caso surja necessidade comprovada;
- pagamentos online futuros;
- E2EE;
- RBAC empresarial completo;
- demais expansões sociais/feed.
Quando uma pendência for necessária para a tarefa, compare opções contra os requisitos atuais antes de adicionar tecnologia.
22. Como manter este CLAUDE.md pequeno
Este arquivo deve registrar somente:
- invariantes arquiteturais;
- decisões de produto que evitam implementação incompatível;
- fronteiras de segurança;
- stack e ambientes;
- estado de alto nível;
- proibições e modo de trabalho.
Não adicionar aqui:
- lista completa de endpoints;
- nomes de todos os componentes/hooks;
- descrição pixel a pixel de telas;
- histórico de bugs corrigidos;
- passos de uma implementação passada;
- detalhes de uma migration já expressos no schema;
- changelog;
- comandos raramente usados;
- inventário de arquivos;
- justificativas longas já preservadas em testes/código/documentação técnica.
Quando um detalhe técnico for necessário, o agente deve encontrá-lo no código correspondente.
Se uma decisão precisar de documentação extensa, criar/atualizar documento específico em docs/ e deixar aqui somente a regra e a referência conceitual.
Ao concluir uma feature, atualizar este arquivo somente se uma invariante, fronteira ou estado de alto nível tiver mudado.
23. Regra final
Antes de qualquer implementação, responder internamente:
1. Qual domínio é responsável?
2. Já existe implementação que deve ser reutilizada?
3. A regra pertence ao cliente ou ao servidor?
4. Web e Mobile continuam usando o mesmo contrato?
5. A autorização continua sendo decidida no servidor?
6. Estou criando um segundo domínio sem necessidade?
7. Estou tocando produção sem autorização?
8. Estou documentando uma invariante ou apenas despejando detalhes no CLAUDE.md?
9. A solução é simples de entender, testar e substituir?
Prioridade:
comunicação confiável primeiro; evolução sem duplicar domínios e sem reescrita desnecessária.