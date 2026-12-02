# CLAUDE.md — Regras do Projeto Jaa

Fonte de verdade arquitetural e operacional do Jaa. Em conflito com código antigo, docs secundárias ou padrões genéricos, **este arquivo prevalece**. O detalhe de cada domínio fica em `docs/` (consulta sob demanda, mapa no fim): **antes de alterar um domínio, leia o documento dele**. Referências "seção N do CLAUDE.md" no código apontam para o original arquivado em `docs/arquivo/CLAUDE-completo-2026-11-18.md` (tabela de seções em `docs/README.md`).

## 1. Produto e fase

Plataforma de comunicação em tempo real: **o núcleo é a comunicação**, não um marketplace com chat anexado. Prioridade: confiabilidade da comunicação primeiro, evolução sem reescrita depois.

- Implementados: Fase 1 (mensageria) e, da Fase 2, empresas/identidade empresarial, catálogo, conversa Pessoa↔Empresa, carrinho e Pedido Jaa, operação do pedido, endereços, entregadores, saídas, base/fila, zonas/despacho, motor de rotas (Mapbox), rastreamento na saída, programação semanal das opções, horário de funcionamento, Motor Profissional (Blocos 1–3), Agenda, push, visitante e as Fases A–F: tipos e capacidades de empresa, retirada, vínculo profissional ↔ empresa (Agenda da Equipe), gestão de atendimentos, comissões/financeiro e Busca Unificada.
- **Compra Rápida** (0082, aprovada em 2026-11-30): venda no balcão pelo link público `/@usuario` (QR Code), sempre retirada, Pix direto (sem gateway; a empresa confirma à mão), pedido de visitante e fluxo recebido → entregue. Exceções SÓ dela: o pedido da conversa não muda. Fechada ao público até o Pix direto ser integrado. Ver `docs/empresas-catalogo-pedidos.md`.
- **Continuam proibidos até início explícito**: variações/estoque, múltiplas imagens por produto, pagamento dentro do Jaa (fora o Pix direto da Compra Rápida, pagamento é **na entrega**: dinheiro com troco ou cartão; nunca pedir/guardar dado de cartão), ETA do cliente, frete, loja pública funcional (além da Compra Rápida), avaliação de pedido, RBAC completo, "Encontrar" definitivo, Oportunidades, desenho de área do profissional no mapa, integração profissional ↔ entregadores, feed/posts, IA.
- Uma etapa só é implementada quando explicitamente iniciada. Não criar código, tabelas ou abstrações "para o futuro".

## 2. Arquitetura

- **Monorepo** (npm workspaces): `apps/mobile` (React Native + Expo), `apps/web` (Next.js), `apps/api` (Node + Fastify + Socket.IO), `packages/banco` (Drizzle), `packages/contratos` (Zod, DTOs, eventos). Pacote novo só com necessidade real.
- **Regra de ouro**: Mobile e Web **nunca** acessam o PostgreSQL. Tudo passa pela API, fronteira de segurança única compartilhada pelos dois.
- **Conta ≠ identidade**: conta (Better Auth, `users`) possui UMA identidade pessoal e pode operar identidades empresariais por `membros_empresa` + permissões. Mensagens, pedidos e agenda pertencem a **identidades**, nunca a `usuarioId`. Operar empresa nunca expõe dados pessoais.
- **Identidade atuante**: o cliente só envia a intenção (`x-jaa-identidade` / `auth.identidadeId`); o servidor autoriza (`autorizarOperacaoIdentidade`). Inbox, não lidas, presença são por identidade no servidor.
- **Multiempresa** em banco compartilhado: dado empresarial carrega `empresa_id` e todo acesso valida o escopo no servidor. Slug nunca autoriza.
- **Domínio único de Pedido** (origem e modalidade entrega/retirada são atributos; modalidade imutável); **um único app mobile**; a Web é a referência da administração empresarial.
- **O tipo de empresa sugere; a CAPACIDADE decide**: `autorizarEmpresa` exige permissão E capacidade (sem ela = 404). Financeiro é controle de obrigações em centavos/pontos-base, nunca movimento de dinheiro. Vínculo profissional ↔ empresa liga identidade pessoal a empresa, sem conta nova. Busca: um provedor por domínio, só PostgreSQL (pg_trgm/PostGIS), sem IA.
- **Compatibilidade com o APK em uso**: campos novos opcionais e ignoráveis; mudar formato existente exige versão nova.
- Realtime encapsulado: comandos e dados persistentes por **HTTP**; Socket.IO só entrega eventos **após o commit** e atividade efêmera; salas só pelo servidor.

## 3. Ambientes: local × produção

- **Development é LOCAL**: API (porta 3333) + PostgreSQL no PC, celular pela Wi-Fi (`npm run mobile:iniciar` / `mobile:parar`). Não existe API nem banco públicos de Development.
- **Produção**: API `https://api.jaaa.com.br`, Web `https://jaaa.com.br`, banco **Neon (São Paulo)**. Totalmente separada do local. API roda em UMA instância (presença/digitando em memória).
- **Migrations nunca rodam na subida da API**: aplicadas explicitamente (`npm run banco:migrar` com a `DATABASE_URL` do alvo). Nenhuma migration de produção sem ensaio prévio (branch do Neon) e sem autorização.
- **Mobile tem só dois ambientes** (`APP_VARIANT`): `development` (Jaa Dev, `com.jaa.app.dev`) e `production` (Jaa, `com.jaa.app`); nada de preview/staging. Mudança JS/TS = update OTA explícito; mudança nativa (biblioteca, permissão, plugin, SDK) = subir `version` + build novo. Detalhes, comandos e APK: `docs/mobile-ambientes-e-distribuicao.md`.

## 4. Stack e padrões

- TypeScript estrito; sem `any` (use `unknown` + narrowing); sem cast inseguro para esconder erro.
- Zod em `@jaa/contratos` como fonte dos contratos; tipos inferidos. Toda entrada externa é validada no servidor. Contratos não têm código de banco, segredo, regra de autorização nem decisão do servidor.
- `@jaa/contratos` é consumido como código-fonte: imports relativos internos com extensão `.ts`.
- Better Auth para conta/sessão/OTP/senha (Web e Expo, mesma sessão); sem segundo sistema de autenticação. Telefone: só celular brasileiro, normalizado para E.164 pelo servidor.
- TanStack Query quando fizer sentido; reconciliar HTTP, cache e eventos realtime.
- Next.js: em dúvida, ver `node_modules/next/dist/docs/`.
- Dependência nova só sem equivalente no projeto e madura/compatível; sem atualizações amplas fora da tarefa.

## 5. Organização do código

- Feature-based por domínio em todos os apps (`src/features/<dominio>/...`); sem pastas vazias nem hierarquia artificial.
- API: `rotas/` (entrada HTTP fina: validar, autorizar, chamar caso de uso), `eventos/`, `casos-de-uso/`, `repositorios/`, `lib/` (regras puras), `types/`. Proibido `services/` genérico.
- Componentes são UI: sem banco, autorização sensível, regra central ou segredo.
- Web e Mobile não importam código um do outro: regras puras de tela são cópias (mudou lá, muda aqui). Regras compartilhadas de verdade vão para `@jaa/contratos`.
- Nomes em **português claro** no código (`enviarMensagem`, `identidadeId`, `criadoEm`); banco em `snake_case`. Exceções: nomes de frameworks/APIs externas e as tabelas do Better Auth (geradas pela CLI, não renomear).
- Marca exibida é **Jaaa**; pastas, pacotes, rotas, tabelas, schemes e comandos continuam "jaa".
- Comentários explicam o porquê, não repetem o código.

## 6. Segurança e privacidade

- Nunca confiar no cliente; autenticação não substitui autorização. Dono, conta, papel e identidade vêm **da sessão**; ids no corpo não autorizam.
- Sem acesso e inexistente são indistinguíveis (404); não revelar existência de contas.
- Segredos só no servidor; variáveis públicas (`NEXT_PUBLIC_*`, `EXPO_PUBLIC_*`) nunca levam segredo. Nunca logar senha, token, cookie, código OTP ou conteúdo de conversa. Manter `.env.example` atualizado; nunca versionar segredos (`google-services.json`, chaves Firebase e `*.apk` são ignorados).
- Tokens no mobile só no `expo-secure-store`. PIN e biometria: nada em claro, biometria nunca sai do aparelho.
- **Visitante** (conta anônima do Better Auth, só Web): negar por padrão; só rotas com `permitirVisitante`; o resto responde `CONTA_NECESSARIA`.
- Dados públicos só pelos contratos `/publico/*` (`.strict()`), sem proprietário, conta ou dados internos. Foto/status seguem a privacidade decidida no servidor.
- Localização: só no contexto autorizado (presença na base, saída em andamento); nunca rastrear fora disso, nunca devolver coordenadas privadas.
- Uploads: tipo decidido pelos bytes, limite de tamanho e de envios por conta, EXIF removido; banco guarda a CHAVE, nunca a URL; arquivos privados só por URL assinada.
- Rate limit em endpoints críticos.

## 7. Mensageria (dado crítico)

- Enviar é comando HTTP autenticado; o evento realtime não substitui persistência — o servidor é a autoridade.
- Idempotência por `idCliente` (retry nunca duplica); IDs de mensagem UUIDv7 do PostgreSQL (PostgreSQL 18+); histórico por cursor, nunca offset.
- Estados enviada → entregue → lida derivados de fatos que só crescem; nunca regridem. Exclusão é lógica (tombstone).
- Assumir rede instável: reconexão, reenvio idempotente, reconciliação. "Funciona no Wi-Fi do desenvolvedor" não basta.

## 8. Banco

- PostgreSQL 18+ + PostGIS 3.6 + pg_trgm + unaccent; extensões só por migration. Drizzle define o schema; migrations versionadas; constraints e índices reais no banco.
- Nunca editar migration já aplicada em ambiente compartilhado; nada destrutivo em produção sem autorização.
- **O `when` do `drizzle/meta/_journal.json` decide o que é aplicado**: migration com `when` menor que a última aplicada é pulada em silêncio. Ao trazer migrations de outra branch, renumerar e dar `when` crescente.
- drizzle-kit com FK composta cria FKs antes dos índices únicos que elas usam: reordenar antes de aplicar.
- Matching geográfico sempre filtrado no banco com índice. Dinheiro em centavos inteiros.

## 9. Testes e validação

- Validação proporcional ao risco. Antes de concluir, rodar os scripts existentes aplicáveis: `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` (ou só o workspace afetado, quando suficiente).
- Testes de banco rodam **só no banco descartável** (`npm test` da API e de `@jaa/banco` já são isolados); nunca no banco de desenvolvimento. Testes nunca enviam SMS/e-mail/push reais.
- Nunca afirmar que algo foi testado sem ter executado.

## 10. Git, publicação e trabalho existente

- Verificar o estado do Git antes de alterar; preservar alterações não relacionadas; nunca `git reset --hard`, limpeza destrutiva, `git add .` ou `git add -A`.
- Commit, push, merge, rebase ou troca de branch só quando fizer parte da tarefa ou for autorizado. Branch própria se estiver na principal.
- Deploy, update OTA ou build de **production**, alterações no Neon/Railway/Vercel e publicação do APK só com pedido explícito (os scripts de production exigem digitar `PRODUCTION` / `PUBLICAR`).
- Não rodar formatador automático em massa (não há config de prettier). Não usar `rm` com variável que possa estar vazia.

## 11. Trabalho da IA

- Antes de codificar: ler o documento do domínio em `docs/` e o código existente.
- Pode sem pedir: ler, pesquisar, rodar lint/typecheck/testes/build, investigar logs, validar UI.
- Pare e peça antes de: apagar dados reais, migration destrutiva em produção, mexer em credenciais reais, cobrança, deploy em produção, escolher entre decisões de negócio materialmente diferentes (não inventar decisões em aberto — ver `docs/produto-e-roadmap.md`, seção 32).
- Alteração grande: explicar antes objetivo, abordagem e partes afetadas.
- Ao finalizar: o que foi feito, arquivos alterados, testes executados e resultado, pendências reais.

## 12. Proibições absolutas

Além do já dito: domínio duplicado; arquitetura futura antecipada; microsserviços, filas, Redis ou sharding sem necessidade; banco por empresa; regra acoplada à biblioteca de realtime; mensagem "enviada" só porque apareceu na UI; contatos como autorização; funcionário vendo conversa pessoal do proprietário.

## 13. Documentação sob demanda (`docs/`)

`produto-e-roadmap.md` · `engenharia.md` (texto completo das regras gerais) · `mobile-ambientes-e-distribuicao.md` · `api-realtime-banco.md` · `autenticacao.md` · `empresas-catalogo-pedidos.md` (tipos, capacidades, retirada) · `mensageria.md` · `logistica.md` · `profissionais-e-agenda.md` · `equipe-atendimentos-financeiro.md` · `busca-unificada.md` · `interfaces-web-e-mobile.md` · `midia-e-uploads.md`. Índice, mapa das seções e contradições: `docs/README.md`.

## 14. Atualização deste arquivo

Documento vivo, mas nunca alterado silenciosamente para justificar uma implementação. Mudança arquitetural aprovada: registrar a regra permanente aqui (curta) e o detalhe no documento do domínio. Código segue o `CLAUDE.md`, não o contrário. Manter este arquivo abaixo de 12.000 caracteres.
