# Autenticação: OTP, senha, PIN, biometria, conta e segurança

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

## Autenticação

Adotado: **Better Auth**, integrado à API dedicada. O Mobile usa o suporte oficial do Better Auth para Expo (plugin `expo()` na API; `expoClient` com sessão no `expo-secure-store` no app, scheme confiável em `trustedOrigins`), com a mesma conta e sessão do Web.

Não duplicar sistemas de autenticação entre web e mobile.

Fluxos existentes:

- **celular + OTP**: cadastro e entrada (`/api/auth/phone-number/send-otp` e `/verify`, com `signUpOnVerification`);
- **e-mail + OTP**: cadastro e entrada pelo plugin `emailOTP`, quando ligado (seção "Conta por telefone OU por e-mail");
- **identificador + senha** (opcional): `emailAndPassword` do Better Auth habilitado com as rotas de e-mail desativadas (o e-mail da conta é técnico e opaco). `POST /autenticacao/entrar` aceita celular, e-mail **ou** @usuario (identidade pessoal) + senha, descobre a conta e delega ao Better Auth (pelo telefone; pelo e-mail real quando a conta não tem telefone); identificador inexistente, conta sem senha e senha errada têm a mesma resposta (`CREDENCIAIS_INVALIDAS`). `GET|POST /conta/senha` informa/define a primeira senha (depois do cadastro por OTP) ou troca a atual, exigindo a senha atual. Conta sem senha continua entrando por OTP;
- pendência: **recuperação de senha por OTP** não está funcional — o hook normaliza o telefone de `/phone-number/request-password-reset`, mas `sendPasswordResetOTP` não está configurado e nenhum cliente tem esse fluxo;
- Better Auth é responsável por conta, sessão, senha (hash) e OTP (geração, expiração, tentativas e validação);
- **todo OTP vale 5 minutos** (`OTP_EXPIRA_EM_SEGUNDOS = 300`, `expiresIn` do plugin de telefone), contados do PEDIDO — o tempo de entrega do SMS consome essa janela; 3 tentativas por código; pedir outro código invalida o anterior. É o padrão também para o futuro OTP por e-mail; o entregador nunca controla a expiração;
- a entrega do OTP fica atrás de `EntregadorOtp`: trocar o mecanismo de entrega não pode exigir reescrever a autenticação;
- entregadores, escolhidos por `OTP_ENTREGA` (seleção sempre explícita):
  - `desenvolvimento`: mostra o código no terminal da API; proibido em produção (o ambiente nem sobe);
  - `comtele`: **SMS real pela Comtele** — provedor de SMS decidido. Só ENTREGA o código que o Better Auth gerou (os recursos de token/OTP da Comtele não são usados). API do Painel Novo: `POST https://api.comtele.com.br/messages/sms/send`, cabeçalho `x-api-key`, número como 55 + DDD + número sem "+" (`entregador-otp-comtele.ts`). Exige `COMTELE_API_KEY` (segredo de servidor) e `COMTELE_ROTA` (id da rota contratada na conta); sem elas a API não sobe. Texto fixo, sem acentos e em um único SMS (`mensagemSmsOtp`). Timeout de 8 s; erro HTTP, recusa (`hasError`), resposta sem confirmação, rede e timeout viram `ErroEntregaOtp` — o pedido de código falha, nunca finge sucesso — e a mensagem do erro não contém chave, código nem telefone. Os testes usam sempre uma Comtele falsa: nenhum SMS real;
- limitação conhecida: o código é gravado antes do envio, então depois de uma falha de entrega o intervalo de 1 minuto por telefone ainda vale para pedir de novo.

### Conta por telefone OU por e-mail (OTP por e-mail com Resend)

**A conta do Jaa nasce do canal que a pessoa escolher: celular (SMS) ou e-mail.** Nenhum dos dois é obrigatório para quem escolheu o outro; os dois podem depois pertencer à MESMA conta. Em ambos, o **Better Auth gera, expira (300 s, 6 dígitos, 3 tentativas) e valida** — plugins oficiais `phoneNumber` e `emailOTP` — e o provedor só entrega. Nenhuma tabela nova nem migration: `users.phone_number` já era opcional.

- **`users.email`** (obrigatório e único no Better Auth): conta que nasce por E-MAIL guarda o endereço REAL, já verificado, e não tem telefone nem e-mail técnico; conta que nasce pelo CELULAR guarda o endereço TÉCNICO opaco (`.invalid`, `derivarEmailTecnico`) até a pessoa confirmar um e-mail real, que então o substitui. O técnico nunca é exibido, nunca recebe mensagem, não serve de identificador e não sai pelas rotas do Jaa (`GET /conta/email` → `{ email | null, disponivel }`). Regra única de e-mail em `lib/email.ts` (`normalizarEmail`), aplicada no hook `before` antes de o plugin ver o corpo;
- **entrar/cadastrar por e-mail** (o MESMO pedido): `POST /api/auth/email-otp/send-verification-otp { email, type: "sign-in" }` envia o código para QUALQUER e-mail válido, com conta ou sem; `POST /api/auth/sign-in/email-otp { email, otp }` entra na conta daquele e-mail ou, se não existir, cria a conta (nome técnico; o nome público vive na identidade). Só `email` e `otp` são aceitos do cliente. Depois é o caminho de sempre: identidade pessoal (`cadastroCompleto`);
- **vincular o segundo identificador — nunca nasce outra conta, nunca há união automática**:
  - conta do celular ganha e-mail: `POST /api/auth/email-otp/request-email-change { newEmail }` + `/email-otp/change-email { newEmail, otp }` (pessoa autenticada; o código vai ao endereço novo);
  - conta do e-mail ganha celular: as rotas de sempre (`/phone-number/send-otp` + `/phone-number/verify`) com a sessão dela — o hook força o fluxo oficial `updatePhoneNumber` quando a conta autenticada ainda NÃO tem telefone, então o número entra nela em vez de criar conta;
  - identificador que já é de OUTRA conta nunca é tomado: o celular é recusado (`PHONE_NUMBER_EXIST`) e o e-mail responde como se o código tivesse sido enviado, sem enviar código (o dono recebe um aviso). Prova de posse de UM identificador nunca dá acesso à conta de outro;
- **senha**: `POST /autenticacao/entrar` aceita celular, e-mail ou @usuario. Conta com telefone segue por `/sign-in/phone-number`; conta SEM telefone é conferida pela chamada interna `signInEmail` (a rota pública `/sign-in/email` continua desligada), com limite próprio de 10/min por IP. Uma única resposta (`CREDENCIAIS_INVALIDAS`) para identificador inexistente, conta sem senha e senha errada;
- **sem enumeração**: o pedido de código responde igual com conta ou sem conta, com o provedor no ar (200) ou fora (503 `FALHA_AO_ENVIAR_CODIGO`) — porque sempre há um envio real: o código, ou, ao cadastrar um endereço que já é de outra conta, um AVISO ao dono pelo mesmo canal (`avisarEnderecoJaCadastrado`). O plugin `emailOTP` engole o erro do envio; o Jaa marca a requisição e o hook `after` devolve o 503. Os limites valem para qualquer endereço;
- **limites do e-mail**: 3 pedidos/min por IP em cada rota do plugin; por DESTINATÁRIO, 1 por minuto e 5 por hora; por IP, 20 por hora (`consumirLimiteDeUso`, chaves com hash — a tabela de limites não guarda e-mails nem IPs em claro). Limite diário por telefone (SMS) continua pendente;
- **desligadas** (`disabledPaths`): verificação avulsa de e-mail e recuperação de senha por e-mail do plugin; `send-verification-otp` só aceita `type: "sign-in"`;
- **entregadores** (`EntregadorOtpEmail`, escolhido por `OTP_EMAIL_ENTREGA`, OPCIONAL): ausente/`desativado` = o plugin nem é registrado e as rotas não existem (só telefone); `desenvolvimento` = código no terminal, proibido em produção; `resend` = **e-mail real pelo Resend** (`POST https://api.resend.com/emails`, `Authorization: Bearer`, `{ from, to, subject, text, html }`, sucesso = `{ id }`), sem SDK, exige `RESEND_API_KEY` (segredo de servidor) e `RESEND_REMETENTE` (remetente de domínio VERIFICADO no Resend); sem elas a API não sobe. Timeout de 8 s; erro HTTP, resposta sem `id`, rede e timeout viram `ErroEntregaOtp`, com mensagem sem chave, código nem destinatário;
- **clientes**: `GET /autenticacao/metodos` → `{ telefone, email }` (público, `metodosDeEntradaSchema`) diz quais canais existem; Web (`fluxo-autenticacao.tsx`) e Mobile (`fluxo-login.tsx`) oferecem "Continuar com telefone / com e-mail" só com o que o servidor confirmar, pelos clientes oficiais (`phoneNumberClient`, `emailOTPClient`). Mensagens de erro genéricas, iguais nos dois (`mensagens-erro.ts` / `mensagens-codigo.ts`): nada de fornecedor, status técnico ou existência de conta;
- **pendente**: telas de Perfil para cadastrar o e-mail (conta do celular) e o celular (conta do e-mail) — a API já existe; recuperação de senha; domínio do remetente verificado no Resend e primeiro envio real. Recursos que dependem de telefone (ex.: achar contato pelo número) simplesmente não encontram a conta que não tem um.

### PIN do dispositivo autorizado (API, Web e Mobile)

**PIN de 6 números para entrar de novo em um DISPOSITIVO JÁ AUTORIZADO, sem código novo.** Não é senha da conta: só vale junto com a credencial que aquele dispositivo guarda. Dispositivo novo, ou navegador que perdeu a credencial, entra pelo código (SMS ou e-mail). No Android autorizado a **biometria** vem antes do PIN (seção seguinte); a Web usa só o PIN.

- **plugin do Better Auth** (`pin/plugin-pin-dispositivo.ts`, rotas `/api/auth/pin/*`): a sessão depois do PIN é a oficial (`createSession` + `setSessionCookie`) — mesmo cookie na Web, mesma sessão no app, mesma conferência de origem. Nada de sessão manual;
- **tabela `dispositivos_autorizados`** (migration `0049`, só acréscimo): uma linha = UMA conta em UM dispositivo (`usuario_id`, `credencial_hash`, `pin_hash`, `tentativas_erradas`, `bloqueado_ate`, `criado_em`, `ultimo_uso_em`, `revogado_em`). Uma conta pode ter vários dispositivos; revogar é preencher `revogado_em`. Banco LOCAL de desenvolvimento só recebe a `0049` com `npm run banco:migrar`; produção/Neon não;
- **nada em claro**: a credencial são 256 bits aleatórios e o banco guarda só o SHA-256 dela; o `pin_hash` é o hash forte do Better Auth (scrypt) de `HMAC(BETTER_AUTH_SECRET, credencial + PIN)` — sem a credencial em claro (que só o dispositivo tem) e sem o segredo do servidor, o banco vazado não permite testar os 1.000.000 de PINs. Sem variável de ambiente nova; trocar `BETTER_AUTH_SECRET` invalida os PINs (a pessoa recria pelo código);
- **onde fica a credencial**: NAVEGADOR = cookie `HttpOnly`, `SameSite=Lax`, `Secure` com HTTPS, restrito a `/api/auth/pin`, validade de 1 ano renovada a cada entrada — o JavaScript nunca a lê e nada vai para localStorage/sessionStorage; APLICATIVO = devolvida UMA vez ao criar o PIN e guardada no `expo-secure-store`, numa chave PRÓPRIA (separada do cookie de sessão), enviada no corpo ao entrar. Quem decide o modo é o servidor, pelo cabeçalho `Origin` (http(s) = navegador; scheme do app = aplicativo); no navegador, credencial mandada pelo corpo é ignorada;
- **criar** (`POST /pin/criar { pin, confirmacao }`): exige sessão que acabou de ser aberta por CÓDIGO — um marcador por sessão (`verifications`, `pin-codigo-comprovado:<sessão>`) vale 10 minutos depois de `/phone-number/verify` ou `/sign-in/email-otp`. Sessão aberta por senha, ou antiga, recebe 403 `CODIGO_NECESSARIO`: sessão roubada não planta dispositivo. Criar de novo no mesmo dispositivo revoga o anterior. É opcional ("Agora não");
- **entrar** (`POST /pin/entrar { pin }` + credencial): a conta vem SÓ da credencial — o cliente nunca manda usuário, e-mail ou telefone. PIN certo sem a credencial daquele dispositivo não entra. Uma única resposta (401 `PIN_NAO_ACEITO`) para PIN errado, sem credencial, credencial desconhecida, autorização revogada e conta removida; `POST /pin/situacao` → `{ autorizado }` só responde sobre a credencial apresentada; `POST /pin/remover` revoga (e apaga o cookie);
- **tentativas** (`politica-pin.ts`; erros SEGUIDOS por dispositivo, um acerto zera; linha travada na transação): 1º e 2º erro → tenta de novo; 3º → bloqueio de 1 minuto; 4º → bloqueio de 5 minutos; 5º → a autorização é REVOGADA. Durante o bloqueio nem o PIN certo é conferido (429 `PIN_BLOQUEADO`), sem contar tentativa. Por IP: 5 tentativas de entrada por minuto. Nunca há bloqueio permanente: "Usar SMS ou e-mail" volta ao código, e depois dele a pessoa cria outro PIN;
- **sair da conta** encerra a sessão do Better Auth como sempre e **PRESERVA** a autorização do dispositivo (é o que permite entrar com o PIN na vez seguinte). Quem não quer mais PIN naquele dispositivo usa "Não usar mais PIN neste dispositivo" na tela do PIN (`/pin/remover`);
- **clientes**: dispositivo autorizado e sem sessão → a primeira tela é "Entrar com PIN", com "Usar SMS ou e-mail" e a remoção à vista; depois de entrar com o código → "Criar PIN" (dois campos, só números) ou "Agora não". Web: `lib/api-pin.ts` + `fluxo-autenticacao.tsx`; Mobile: `lib/pin-dispositivo.ts` + `fluxo-login.tsx`;
- **pendente**: lista/gestão de dispositivos e aviso de novo dispositivo; revogar dispositivos ao trocar senha ou por evento de segurança; recusar PINs óbvios (000000, 123456).

### Biometria no Android (só no aplicativo; a Web não tem)

**Ordem de entrada no Android autorizado: 1. BIOMETRIA → 2. PIN → 3. SMS ou e-mail.** As alternativas ficam sempre à vista, e o código (que custa SMS/e-mail) só é pedido quando a PESSOA escolhe — falha de biometria leva ao PIN, nunca a um envio.

- **a biometria é só local**: quem confere digital/rosto é o Android. O Jaaa nunca recebe, guarda ou envia dado biométrico, e **o PIN nunca é guardado no aparelho** (nem cifrado) — a biometria não "digita o PIN";
- **o que ela protege**: um SEGUNDO segredo aleatório (256 bits) por dispositivo, entregue pelo servidor uma única vez na ativação. O servidor guarda só o SHA-256 (`dispositivos_autorizados.biometria_hash`, migration `0050`, só acréscimo); o aparelho o guarda no `expo-secure-store` com `requireAuthentication` — cifrado por uma chave do Android Keystore que EXIGE a biometria forte do sistema (BiometricPrompt com CryptoObject) a cada leitura. Não é uma checagem "sim/não" na frente de um valor aberto, por isso **não se usa `expo-local-authentication`** e nenhum módulo nativo foi acrescentado (a permissão `USE_BIOMETRIC` já vem do `androidx.biometric` que o secure-store traz);
- **vínculo**: conta → dispositivo autorizado → segredo da biometria. Entrar (`POST /api/auth/pin/biometria/entrar { credencial, segredo }`) exige a credencial do dispositivo E o segredo; o cliente nunca indica a conta. Resposta única (401 `BIOMETRIA_NAO_ACEITA`) para segredo errado, de outro aparelho, biometria não ativada, dispositivo revogado ou conta removida. A sessão é a normal do Better Auth. No NAVEGADOR as rotas `/pin/biometria/*` respondem 404;
- **ativar** (`POST /pin/biometria/ativar { credencial }`): só com sessão, num dispositivo já autorizado (com PIN) da própria conta, e só por ação explícita ("Ativar biometria" / "Agora não"). O aparelho precisa ter biometria forte e alguma cadastrada (`SecureStore.canUseBiometricAuthentication()`). O segredo é gravado SOB a biometria — é aí que o Android pede a digital/rosto; se a pessoa cancelar, o servidor é avisado (`/pin/biometria/desativar`) e nada fica ativado. Ativar de novo troca o segredo;
- **independente do PIN**: a biometria não conta nem zera tentativas de PIN e funciona mesmo com o PIN em bloqueio temporário; o PIN funciona sem biometria. `POST /pin/situacao` → `{ autorizado, biometria }`;
- **cai junto com o dispositivo**: revogar a autorização (remover o PIN, 5 erros seguidos de PIN, recriar o PIN) inutiliza a biometria — no servidor, porque só autorização ativa entra; no aparelho, porque `removerPin`/`criarPin` apagam o segredo;
- **sair da conta** preserva a autorização, o PIN e a biometria do aparelho: a próxima entrada já é por biometria;
- **quando as biometrias do Android mudam** (digital nova cadastrada, todas removidas): o Keystore invalida a chave e a leitura do segredo devolve vazio. O app trata como "biometria desativada": apaga o que sobrou no aparelho, avisa o servidor, mostra o PIN e, depois de entrar com ele, oferece ativar de novo. Cancelar ou não ser reconhecida mantém a biometria ativa (dá para tentar de novo); bloqueio do sistema por tentativas leva ao PIN;
- **código**: regras puras e testáveis em `apps/mobile/src/features/autenticacao/lib/biometria.ts`, ligação com o Android/API em `biometria-dispositivo.ts`, telas em `fluxo-login.tsx` (etapas `biometria` e `ativarBiometria`); servidor no mesmo plugin do PIN. Textos genéricos ("Entrar com biometria"), sem supor digital ou rosto;
- **pendente**: iOS não foi tratado; tela de Perfil para ativar/desativar a biometria fora do momento da entrada. Produção/Neon ainda sem a `0049`/`0050`.

### Várias contas no mesmo aparelho (Mobile)

**Um aparelho pode ter autorizações independentes para contas diferentes; nada é compartilhado, sobrescrito ou revogado entre elas.** No servidor isso já era verdade (cada credencial pertence a UMA conta; recriar o PIN só revoga a anterior da MESMA conta; ativar biometria exige o dispositivo da própria conta). No aparelho, as chaves são por conta (`apps/mobile/src/features/autenticacao/lib/cofre-dispositivo.ts`):

- **tudo no `expo-secure-store`**, nada em AsyncStorage. Por conta: `jaa.pin.credencial.<conta>` (SEGREDO: credencial do dispositivo), `jaa.biometria.segredo.<conta>` (SEGREDO, protegido pela biometria do sistema), `jaa.biometria.ativa.<conta>` e `jaa.biometria.oferta-recusada.<conta>` (marcas sem segredo, para não abrir o aviso de biometria só para saber o estado). Uma por aparelho: `jaa.dispositivo.conta-ativa` (ponteiro, sem segredo: qual conta entrou por último). `<conta>` = id da identidade pessoal — só NOMEIA chaves, nunca vai nas chamadas e não autoriza nada: quem decide de quem é cada credencial é o servidor;
- **sem seletor de contas**: a tela de entrada oferece PIN/biometria SÓ da conta ativa. Para trocar de conta a pessoa usa "Usar SMS ou e-mail" (ou a senha); ao entrar, a conta ativa passa a ser a nova (`concluirEntrada` → `usarContaNoAparelho`) e o que é da anterior continua guardado, intacto. Voltar à anterior é entrar com o código dela — e o PIN/biometria que ela já tinha voltam a ser oferecidos;
- conta ativa SEM PIN neste aparelho → a entrada é pelo código, mesmo que outra conta tenha PIN aqui (a troca é sempre explícita);
- "Não usar mais PIN neste aparelho", revogação pelo servidor e recriar o PIN afetam só a conta ativa;
- as chaves únicas da primeira versão (antes desta regra) são apagadas na primeira abertura e a autorização delas é revogada no servidor: quem as tinha cria o PIN de novo;
- **Web**: continua com UM cookie de dispositivo por navegador — a última conta que criar PIN ali fica com ele (a autorização da anterior não é revogada, só deixa de ser apresentada).

### E-mail da conta no Perfil (Mobile)

Perfil → Conta mostra **E-mail** (`formulario-email.tsx`, no app e na Web): o endereço REAL da conta ou "Nenhum e-mail cadastrado" — o técnico do cadastro por celular nunca aparece (o servidor não o devolve em `GET /conta/email`, e `emailVisivel` é a segunda barreira no app). **Cadastrar e alterar usam o mesmo fluxo verificado**: a pessoa informa o endereço novo, o código (6 dígitos, 5 minutos, limites de sempre) vai para ESSE endereço (`/api/auth/email-otp/request-email-change`) e só a confirmação (`/email-otp/change-email`) grava. Endereço que já é de outra conta tem a mesma resposta do pedido e nunca recebe código: a tela diz "Se o endereço puder ser usado, enviamos um código…". Na Web o cartão fica em Perfil → Conta, antes da senha (`apps/web/src/features/perfil/components/formulario-email.tsx`), com as mesmas regras de tela (`lib/email-da-conta.ts`, cópia da do app). O SMS não participa deste fluxo: a posse do endereço novo é provada pelo código enviado a ELE.

### Perfil por áreas e Conta e segurança (Web e Mobile)

- **Perfil Web organizado por ÁREAS (abas)** — só uma aparece por vez (`area-perfil.tsx`, `abasDoPerfil`): pessoa = Perfil (foto, dados, Link do Jaaa, status) · Privacidade · Conta e segurança · Perfil profissional · Minhas empresas; empresa = Perfil · Privacidade · Horários. "Minhas empresas" e "Horários" são montados pela navegação (`app-jaa.tsx`) e entregues como abas. Nenhuma funcionalidade saiu; mudou só onde cada uma fica;
- **Conta e segurança** (`conta-e-seguranca.tsx` na Web; seção de mesmo nome no app): **Telefone, E-mail e Senha** (na Web também a situação do PIN do navegador, só com "Remover PIN"). Cada dado é uma linha/cartão COMPACTO — valor atual + UMA ação; o formulário só existe depois do toque e some ao salvar ou cancelar (a senha mostra "••••••••"). Nunca aparecem e-mail técnico, ids ou formato interno;
- **telefone da conta** (`GET /conta/telefone` → `{ telefone | null }`, formatado como a pessoa lê): cadastrar e alterar usam `POST /conta/telefone/codigo { telefone }` e `POST /conta/telefone { telefone, codigo }`. A rota do Jaa só confere e delega ao Better Auth (`/phone-number/send-otp` e `/phone-number/verify` com `updatePhoneNumber`): **o SMS vai para o número NOVO e só a confirmação grava**; o e-mail não participa. Antes de qualquer SMS o servidor recusa número inválido (400), igual ao atual (409 `TELEFONE_IGUAL`) e **número de outra conta (409 `TELEFONE_EM_USO`, "Este número já está vinculado a outra conta.") — sem enviar SMS** e sem revelar nada dessa outra conta. Unicidade em três camadas: essa conferência, a do Better Auth ao gravar e o índice único `users.phone_number`; quem perde uma corrida recebe o mesmo 409, nunca erro técnico. Limites: os do envio de código (por IP e 1/min por número) + 10 pedidos/hora por conta. No app essas duas chamadas vão pelo `$fetch` do cliente do Better Auth (o plugin do Expo identifica o app);
- **novo e-mail** = código no próprio e-mail novo; **novo telefone** = código no próprio telefone novo;
- **privacidade ≠ conta**: "Deixar que me encontrem pelo meu celular" continua em Privacidade e é independente do telefone da conta — trocar o telefone não lê nem altera essa preferência.

### Entrada na Web — mesma lógica do aplicativo, sem biometria

Web e Android compartilham a lógica de **senha / código (SMS ou e-mail) / PIN**; a biometria é só do Android. Primeira tela da Web (`fluxo-autenticacao.tsx`, textos em `textos-entrada.ts`): Usuário, Senha, [Entrar], "ou", [Entrar com código], [Criar conta] — um cartão, sem título nem frase. As duas ações secundárias abrem a etapa `canal` (SMS/Celular, E-mail, Voltar; pulada quando o servidor só tem o celular; a página `/cadastro` começa nela) e seguem pelos mesmos fluxos de código. PIN: navegador autorizado começa em "Entrar com PIN" com "Usar SMS ou e-mail" sempre à vista; **criar o PIN só é oferecido logo depois de entrar com o CÓDIGO e só se o navegador ainda não tiver um** — entrar com senha nunca oferece (e o servidor recusaria).

### Autenticação — arquitetura aprovada para as próximas etapas (NÃO implementada)

Registrada para não tomar decisão incompatível; cada item só entra quando a etapa for iniciada:

- primeiro acesso, verificação e recuperação: a pessoa escolhe receber o OTP por **SMS ou e-mail** (primeiro acesso e entrada já implementados — seção acima; recuperação ainda não);
- dispositivo/navegador **autorizado**: PIN de 6 dígitos — implementado na Web e no Mobile (seção acima); no Android, biometria como entrada principal e PIN como alternativa (a biometria nunca é enviada nem guardada no servidor) — implementada (seção "Biometria no Android");
- novo dispositivo, navegador sem autorização, recuperação ou evento de segurança exigem OTP de novo;
- objetivo: o OTP deixa de ser necessário no acesso cotidiano, reduzindo o custo de SMS.

### Telefone — somente celulares brasileiros nesta fase

- usuário informa somente DDD + celular, ex.: `(31) 98765-4321`;
- usuário não precisa digitar nem visualizar `+55`; não existe seletor de país/DDI;
- o servidor normaliza para E.164 com +55, ex.: `+5531987654321`;
- somente celulares brasileiros válidos são aceitos;
- internacionalização de telefone não deve ser implementada sem nova decisão de produto.

### Antes de ativar SMS comercial

Revisão obrigatória de:

- rate limiting considerando CGNAT;
- limite diário por telefone;
- proteção contra SMS pumping;
- monitoramento de custos e abuso;
- `trustProxy` conforme a infraestrutura real.
