# Documentação do Jaa (consulta sob demanda)

Estes documentos **não são carregados automaticamente**. As regras permanentes ficam no `CLAUDE.md` da raiz; aqui fica o detalhe de cada domínio, extraído **sem alteração de texto** do CLAUDE.md da Fase F (reorganização de 2026-11-18, regenerada na integração `integration/fase-f-docs`). Leia o documento do domínio antes de alterá-lo.

- Backups integrais, não editar: `arquivo/CLAUDE-fase-f-2026-11-18.md` (251.731 caracteres, versão com as Fases A–F, fonte dos documentos atuais) e `arquivo/CLAUDE-completo-2026-11-18.md` (221.337 caracteres, versão publicada com a Agenda 5D, sem as Fases A–F).
- Quando um documento daqui conflitar com o `CLAUDE.md` da raiz, vale a raiz e a lista de contradições abaixo.
- Ao registrar uma decisão nova: regra permanente e curta no `CLAUDE.md`; detalhe no documento do domínio.

## Mapa das seções do CLAUDE.md original

Comentários no código citam "seção N do CLAUDE.md"; elas estão aqui:

| Seção original | Documento |
| --- | --- |
| 1. Objetivo · 2. Fase atual · 3. Roadmap | `produto-e-roadmap.md` |
| 4. Arquitetura geral · 5. Linguagem e Web | `engenharia.md` |
| 5. Mobile e "Ambientes e distribuição" | `mobile-ambientes-e-distribuicao.md` |
| 5. API, Realtime, Banco | `api-realtime-banco.md` |
| 5. Autenticação (OTP, e-mail, PIN, biometria, várias contas, perfil/conta, telefone, SMS comercial) | `autenticacao.md` |
| 5. Validação, estado no cliente, monorepo · 6. Regra de ouro | `engenharia.md` |
| 7. Identidade, empresas, tipos e capacidades (0070), modalidade/retirada (0071), produtos, programação semanal, funcionamento, @usuario | `empresas-catalogo-pedidos.md` |
| 8. Multitenancy, loja pública, WhatsApp, domínio próprio | `produto-e-roadmap.md` |
| 9–12. Domínios, estrutura dos apps, API, contratos | `engenharia.md` |
| 13. Banco de dados | `api-realtime-banco.md` |
| 14. Mensageria (Fase 1, notificações, push, imagens, áudio, presença, lista) | `mensageria.md` |
| 14. Conversas com empresa, carrinho/pedido, operação do pedido | `empresas-catalogo-pedidos.md` |
| 14. Endereço, Meus endereços e endereço principal (0077), entregadores, saída, base/fila, zonas, rotas, rastreamento | `logistica.md` |
| 14. Motor Profissional, Agenda, Suporte oficial | `profissionais-e-agenda.md` |
| 14. Vínculo profissional ↔ empresa e Agenda da Equipe (0072), gestão operacional dos atendimentos (0073), comissões e financeiro (0074/0075) | `equipe-atendimentos-financeiro.md` |
| 14. Busca unificada (0076) | `busca-unificada.md` |
| 14. Visitante, Link do Jaa, Perfil/Admin no Mobile, interface Web | `interfaces-web-e-mobile.md` |
| 15. Offline e reconexão | `mensageria.md` |
| 16. Rastreamento (decisão futura) | `logistica.md` |
| 17–19. UI, novas interfaces, formulários | `interfaces-web-e-mobile.md` |
| 20–22. Segurança, spam, performance | `engenharia.md` |
| 23. Uploads e mídia | `midia-e-uploads.md` |
| 24–31. Observabilidade, testes, qualidade, dependências, env, Git, IA, proibições | `engenharia.md` |
| 32. Decisões em aberto | `produto-e-roadmap.md` |
| 33–34. Atualização do arquivo, regra final | `engenharia.md` |

## Contradições encontradas no original (resolvidas pela decisão mais recente)

O texto dos documentos foi mantido como estava; estas são as leituras válidas:

1. **Fase atual** — a seção 2 ("FASE 1", lista "NÃO implementar ainda" com catálogo, carrinho, pedidos, logística, rastreamento) e o último item da seção 31 estão superados pelo "Estado atual" da própria seção 2: a Fase 2 (comércio, logística, rastreamento, profissionais, agenda) e as Fases A–F estão implementadas. Continua proibido só o que o `CLAUDE.md` da raiz lista.
2. **Som de envio** — "Notificações" diz "Não existe som de envio", mas a identidade sonora do Mobile tem o som 07 (mensagem enviada). Vale: o **Mobile** toca o 07 após o aceite do servidor; a **Web** não tem som de envio.
3. **Mobile e pedidos** — "Conversas com empresa" e "Carrinho e Pedido Jaa" dizem que o Mobile ainda não tem telas de cliente/carrinho/pedido; seções posteriores (endereço "sem sair do pedido", horário de funcionamento com "Confirmar pedido", pedido dentro da conversa "Web e Mobile", administração da empresa no Mobile) mostram que existem.
4. **Primeira tela da Web** — "Entrada, links no chat…" descreve "Entrar" / "Novo no Jaa?"; vale a seção mais recente "Entrada na Web": Usuário, Senha, [Entrar], "ou", [Entrar com código], [Criar conta].
5. **Push** — a seção 32 lista o provedor de push como em aberto, mas o push via Expo Push Service + FCM está implementado e ligado em produção (`PUSH_ENTREGA=expo`). Push Web continua pendente.
6. **Realtime no Mobile** — a pendência "validar o envio da sessão no Socket.IO do React Native" está superada: o app já consome eventos realtime autenticados.
7. **Mapas** — a seção 32 cita Leaflet + OSM na Web; os mapas de rota e o do acompanhamento do cliente já são Mapbox. Leaflet/OSM seguem nos mapas de ponto (endereço, base, zonas) sem token Mapbox.
8. **Categorias de produto** — o "Estado atual" lista "categorias/variações/estoque" como proibidos, mas categorias de produto existem (filtro e tela de Categorias na Web e no Mobile). Continuam proibidos variações e estoque.
9. **Comissão como capacidade** — "Tipos de empresa e capacidades" diz "Futuras (estoque, comissão) NÃO existem". Vale: comissão não é uma CAPACIDADE de empresa; o domínio de comissões/financeiro existe (Fase E) sem capacidade associada.
10. **Pagamento dentro do Jaa** — o "Estado atual" e a seção 3 ("Pagamento na primeira versão: na entrega") proíbem pagamento dentro do Jaa. Vale: o Pix direto da Compra Rápida (0083) e a **Central de Pagamentos** aprovada em 2026-12-08 (`pagamentos.md`, documento criado depois da reorganização) são as exceções; fora deles, o pagamento continua na entrega.

## Migrations ainda não aplicadas em produção

Segundo os próprios documentos: `0070`–`0076` (Fases A–F) e `0077` (endereço principal) não estão no Neon; aplicar só com ensaio prévio e autorização (`api-realtime-banco.md`). `0082` (Compra Rápida) e `0083` (Pix direto) também não.
