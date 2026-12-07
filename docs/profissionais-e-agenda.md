# Motor Profissional, Agenda e Suporte oficial

> Documento de consulta SOB DEMANDA (não é carregado automaticamente). Texto extraído sem alterações do CLAUDE.md da Fase F (backup integral em `docs/arquivo/CLAUDE-fase-f-2026-11-18.md`; versão anterior em `docs/arquivo/CLAUDE-completo-2026-11-18.md`); os números de seção são os do original, citados em comentários do código. Em conflito, valem o `CLAUDE.md` da raiz e as contradições resolvidas em `docs/README.md`.

## Motor Profissional (Camada 1) — decisões aprovadas

**Implementado**: a fundação (Bloco 1 — seção 5, "Requisitos do banco") e a camada de DADOS (Bloco 2, migration `0032`, `apps/api/src/features/profissionais`, contratos em `@jaa/contratos` `profissionais/`) e a configuração pelo próprio profissional (Bloco 3, abaixo). Decisões técnicas do Bloco 2 que não podem ser desfeitas sem motivo:

- taxonomia em tabelas (`categorias_profissionais` → `servicos_profissionais` → `especialidades_servico` / `atributos_servico` → `opcoes_atributo`); especialidade e opção carregam `servico_id` e toda escolha do perfil usa **FK composta com o serviço** — escolha de outro serviço é impossível no banco. `termos_busca_servico` é o dicionário da busca (termo → serviço, opcionalmente especialidade/opção), com `termo_normalizado` gerado por `jaa_normalizar` + GIN de trigramas; a busca procura nele, nunca entre profissionais;
- **atributo OBRIGATÓRIO** (`atributos_servico.obrigatorio`, migration `0048`; hoje só o Veículo do Entregador, dado do catálogo): a atividade só é ADICIONADA ou SALVA com pelo menos uma opção dele (400 `ESCOLHAS_INVALIDAS`, "Escolha pelo menos uma opção em Veículo."). A busca com opção ("Entregador · Moto") continua exigindo a opção marcada. Perfis gravados antes sem a opção não são alterados nem viram "incompleto": a tela do perfil (Web) avisa "Falta escolher: Veículo" e o dono completa ao editar; na Web, a escolha é feita ANTES de adicionar a atividade. Banco LOCAL na `0048`; produção/Neon não;
- perfil só de identidade PESSOAL por FK composta `(identidade_id, identidade_tipo)` → `identidades(id, tipo)`; limites da versão (3 serviços, 5 áreas ATIVAS, 50 km) em `LIMITES_PERFIL_PROFISSIONAL` (contratos), aplicados em transação com o perfil travado — nunca colunas fixas;
- base profissional própria (`bases_profissionais`, mesmas regras do endereço do cliente, `codigo_ibge` do CEP como dado auxiliar); ÁREA de raio é medida a partir da BASE; área de município referencia `municipios` por código IBGE e o ponto é resolvido pela malha vigente (`malhas_municipio`, versionada por edição);
- MALHA MUNICIPAL OFICIAL do IBGE fica armazenada LOCALMENTE no PostGIS (hoje: MG, edição 2025, 853 municípios). Importação reproduzível por UF/edição: `npm run ibge:importar-malha -- --uf MG [--edicao 2025]` (ZIP oficial do geoftp em cache fora do repositório, `~/.cache/jaa`; conversão com a imagem oficial do GDAL em container descartável; transação idempotente; só host local salvo `--permitir-remoto`). Pertencimento municipal é SEMPRE `ST_Covers` na malha local — nunca IBGE, ViaCEP ou Mapbox em runtime. Com malha cobrindo o ponto, a GEOMETRIA é a autoridade; código IBGE informado só vale se nenhuma malha cobrir o ponto. Teste com dados reais: `npm run test:malha-oficial -w @jaa/api` (fora do `npm test` por depender de Docker e do arquivo oficial);
- horários: `periodos_atendimento` (serviço do perfil, dia ISO 1=segunda…7=domingo, início < fim, fim até 24:00, fim exclusivo) com TRIGGER contra sobreposição no mesmo serviço/dia (migration `0033`; sem `btree_gist`). São horas LOCAIS: o instante é convertido pelo `perfis_profissionais.fuso_horario` (IANA, padrão `America/Sao_Paulo`) — nunca comparar em UTC. O matching aceita um instante ("agora") ou um horário semanal ("terça 15:00");
- área tem abrangência EXPLÍCITA (`todos_os_servicos` ou vínculos em `areas_atuacao_servicos`): remover o último serviço vinculado não a transforma em área geral;
- matching (`repositorio-matching.ts`) é UMA consulta com três caminhos indexados (raio pela GiST da base com teto constante, polígono pela GiST da área, município por B-tree) e devolve dado INTERNO; o que sai para terceiros passa por `paraResultadosPublicos` / `profissionalEncontradoSchema` (`.strict()`, distância só quando a cobertura veio de raio e arredondada por `distanciaPublicaMetros`);
- Bloco 3 (dono): rotas `/profissional/*` (`rotas-perfil-profissional.ts`) agem SEMPRE sobre o perfil da identidade PESSOAL da sessão (empresa = 403; id de atividade/área de outro perfil = 404) e cada mutação devolve `perfilProfissionalDoDonoSchema` (PRIVADO: inclui base e coordenada — nunca usar na busca pública). Situação: `inativo` (pausado) / `incompleto` (ativo com pendência) / `ativo`. Na interface, "serviço do perfil" = ATIVIDADE PROFISSIONAL (sem renomear banco/código). Catálogo inicial (Entregador, Mototáxi, Cabeleireiro) é DADO de produto semeado pela migration `0035` (IDs fixos, idempotente) — fixtures de teste usam slug `teste-*`. Municípios da tela vêm de `GET /profissional/municipios` (catálogo local). Telas novas com ponto no mapa usam `criarMapaPontoPreferido` (Mapbox com `NEXT_PUBLIC_MAPBOX_TOKEN`; sem token, a implementação Leaflet existente);
- migration gerada pelo drizzle-kit com FK composta: ele cria as FKs ANTES dos índices únicos que elas referenciam — mova os índices para antes das FKs (feito na `0018` e na `0032`) antes de aplicar.

O resto abaixo é decisão aprovada para os próximos blocos; **não implementar antes do bloco correspondente ser iniciado**.

**Sem IA.** Cadastro, busca, filtros, geografia e matching são determinísticos e funcionam integralmente sem IA. A IA (Camada 2, futura) só traduz linguagem natural em filtros estruturados que alimentam o MESMO motor; nenhum código pode depender de LLM.

**Perfil Profissional = capacidade da identidade PESSOAL** (1:1), nunca conta ou login separado.

- até **3 serviços** por perfil na primeira versão (1, 2 ou 3; limite futuramente administrável). Uma pessoa não tem "uma profissão": João pode ser Eletricista + Pintor + Entrega;
- **SERVIÇO** (o que oferece) ≠ **ESPECIALIDADE** (em que parte dele atua: "chuveiro", "pós-obra") ≠ **ATRIBUTO** (característica/filtro: "moto", "leva material próprio"). Especialidades e atributos pertencem **ao serviço cadastrado pelo profissional**, nunca ao perfil inteiro;
- taxonomia (categorias → serviços → especialidades/atributos → opções, com sinônimos pesquisáveis) vive em TABELAS e vem da API: **proibido array de profissões/atributos no frontend**. Motoboy (Entrega + Moto) e mototáxi (Transporte de passageiros + Moto) são serviços DIFERENTES.

**Área de atuação**: até **5 áreas ATIVAS** por perfil (desativadas continuam salvas, podem ser reativadas se houver vaga e não contam no limite), cada uma com **UMA** modalidade — RAIO a partir da base (máx. **50 km**), POLÍGONO desenhado ou REGIÃO (município pelo código IBGE, nunca pelo texto do nome). A cobertura é a **UNIÃO** das áreas ativas. Limites da V1, futuramente administráveis.

**Localização e privacidade**: ativar o perfil exige endereço/base, permissão de localização e área. Localização atual válida do aparelho pode ser usada para proximidade; sem ela, vale base + área. Área ampla sem distância confiável → "Atende sua região", **nunca distância inventada**. Base e coordenadas exatas são dado PRIVADO de matching: nenhuma API pública as devolve (no máximo distância arredondada, cidade/região).

**Disponibilidade = HORÁRIOS DE ATENDIMENTO de cada serviço do perfil.** Todo serviço do perfil tem uma grade semanal (zero ou mais períodos por dia, ex.: 08:00–12:00 + 14:00–18:00), criada com o padrão **segunda a sexta 08:00–18:00** (sábado e domingo sem período) e alterável pelo profissional; 24 h é só configurar 00:00–24:00, sem opção especial. Um mesmo profissional pode atender como Eletricista e não como Entregador no mesmo instante. **Não existe** classificação de serviço "imediato" nem booleano "disponível agora" (decisões anteriores substituídas). Horário é regra independente da geografia no matching. **Agenda é OPCIONAL por serviço** (`permite_agendamento`, padrão NÃO, decisão do profissional — nunca do tipo de profissão) e usa ESTA MESMA grade como base para reservas futuras; permitir agendamento não cria reserva. Reservas, duração, bloqueios e calendário passaram a existir com a Agenda (seção "Agenda e agendamentos").

**Solicitação normal ≠ Oportunidade (não misturar as regras)**:

- SOLICITAÇÃO NORMAL (alguém procura/pede um serviço) respeita a área de atuação do profissional;
- OPORTUNIDADE é enviada por uma empresa a profissionais compatíveis: estruturado só o necessário para distribuir (serviço/atributos + raio/área da oportunidade) + **uma mensagem de texto** do gestor com os detalhes (valor, horário, local). Ela usa a área DA OPORTUNIDADE e pode alcançar quem está fora da área normal **somente se o profissional escolheu receber** ("Oportunidades de outras regiões — Quero receber / Não quero receber"). Vale para qualquer serviço.

**Entregador fixo — fluxo existente preservado.** Vínculo com empresa, disponibilidade por empresa, base, fila e despacho automático (seção 7) **não são reescritos** pelo Motor Profissional. Enquanto atua de forma exclusiva para as empresas vinculadas, o entregador fixo **não recebe corridas gerais** do Jaa; o PROFISSIONAL LIVRE é outro modo, que recebe solicitações gerais conforme serviço, disponibilidade e área. A área profissional só poderá entrar no despacho como **condição adicional**, em bloco próprio.

**Interface**: configurações com frases curtas e naturais ("Oportunidades de outras regiões"), nunca jargão técnico ("polígono de atuação").

**Gestor da Plataforma** (futuro) administrará taxonomia, limites (serviços, áreas, raio), regras e moderação: por isso esses valores não podem virar hardcode arquitetural.

## Agenda e agendamentos (API, Web e Mobile)

**AGENDA = capacidade de receber agendamentos de UMA identidade** (pessoal ou empresarial; `agendas`, uma por identidade por enquanto — tudo referencia a AGENDA, nunca a identidade direto, então várias agendas por identidade é só tirar o índice único). Não é o Perfil Profissional: o perfil é vitrine/busca; a agenda funciona sem ele (atividade LIVRE, `0069`). A agenda da EMPRESA é dela, nunca a pessoal de quem opera.

- **o que se vende**: `servicos_oferecidos` (nome livre, preço em centavos, duração, ativo) dentro de uma ATIVIDADE da agenda (`servicos_perfil`), com FK composta — nunca serviço de outra agenda; `palavras_chave_perfil` + `nome_normalizado` com trigramas alimentam a busca por serviço/palavra-chave;
- **regras da agenda** (`configuracoes_agenda`, `bloqueios_agenda`; opções em `@jaa/contratos` `profissionais/agenda.ts`): antecedência mínima, janela de agendamento, intervalo entre atendimentos, passo dos horários, prazo para o cliente alterar e bloqueios; a grade é a de horários da atividade, nas horas LOCAIS do fuso da agenda;
- **agendamento** (`agendamentos`): nasce `confirmado`; `cancelado`, `concluido` e `nao_compareceu` por transições definidas em `@jaa/contratos`. SNAPSHOT do que foi contratado (serviço, atividade, preço, duração, fuso, prazo de alteração); FKs RESTRICT (o histórico não some); `id_cliente` = tentativa (repetir não duplica). **Conflito é do BANCO**: o trigger `agendamentos_sem_conflito` trava a agenda e recusa horários que se cruzam (contando o intervalo), inclusive em confirmações simultâneas. `historico_agendamento` é só acréscimo (trigger recusa alteração), com quem fez (identidade + papel) e, no reagendamento, horário de antes e de depois;
- **na conversa**: o agendamento vira um CARD (mensagem `tipo` agendamento) na conversa entre cliente e agenda, enviado por quem marcou; mesma mensageria, sem chat paralelo;
- **avisos**: central de notificações (`notificacoes`: os 20 mais recentes por destinatário, até 30 dias — `rotina-retencao-notificacoes.ts`) e lembretes para o cliente 24 h e 1 h antes (`rotina-lembretes.ts`, uma vez por ocorrência, o momento vive no banco); os mesmos avisos seguem para o push (seção "Notificações");
- **autorização**: cada identidade só vê e alcança a SUA agenda e os SEUS agendamentos; a da empresa exige operar a identidade empresarial; ids no corpo não escolhem o dono;
- **interface**: área Agenda (Web e app, pela capacidade `agenda` da identidade atuante), agenda pública e "Agendar" (inclusive pelo Link do Jaa de quem tem serviço agendável), card na conversa;
- **aba Serviços** (2026-11-25; antes "Atividades", id interno `atividades`): o SERVIÇO é o item principal (lista gerencial nome · preço · duração · situação, pesquisa a partir de 6, ordenação, "Novo serviço" num MODAL compacto na Web — tela cheia no celular — e no lugar da lista no app). Horários e agendamento de uma categoria abrem numa PÁGINA ampla dentro da Agenda (Web; tela própria no app), com rascunho e um "Salvar" que grava pelas mesmas rotas; com alteração não salva, voltar, Esc, trocar de área/identidade (`lib/saida-protegida.ts`), fechar a folha do convite e fechar a aba pedem confirmação. Os horários ficam numa seção própria, uma linha por categoria, fora da tabela de serviços). A ATIVIDADE (`servicos_perfil`) aparece como CATEGORIA — não é só agrupamento: guarda os horários semanais, o "Permitir agendamento" e, se do catálogo, a profissão do Perfil Profissional; por isso os horários aparecem UMA vez, na categoria, e mudar horário/agendamento vale para todos os serviços dela. Com uma categoria só, não há agrupamento visível. "Novo serviço" numa categoria nova (vazia = "Serviços") orquestra as rotas de sempre — criar atividade → horários (copiados de outra categoria, seg–sex 08–18 ou depois) → agendamento → serviço — e remove a atividade recém-criada se um passo falhar (`features/agenda/lib/servicos-da-agenda.ts`, cópia Web/app). Nada mudou no banco nem nos contratos;
- **grupos de serviços** (2026-11-27): na tela o "grupo" É a atividade da agenda (sem estrutura paralela; horários e agendamento são dele). "Gerenciar grupos" (ação secundária ao lado de "Novo serviço"; modal na Web, tela própria no app) lista os grupos com a quantidade de serviços, CRIA pela rota de sempre (`POST /agenda/atividades`: nasce SEM horários e com agendamento DESLIGADO — dito na tela), RENOMEIA o livre e REMOVE só o grupo livre e VAZIO (no banco, remover a atividade levaria os serviços junto, em cascata). Grupo do Perfil Profissional: só leitura. Nome e remoção saíram da página de Horários e agendamento. **Mover serviço de grupo NÃO existe**: exigiria rota nova e, entre grupo do perfil e grupo livre, quebraria a FK `agendamentos_servico_do_perfil_fk` (serviço + perfil) — pendente de decisão;
- **grupos recolhíveis** (2026-11-27): com mais de um grupo, cada um abre/fecha pelo cabeçalho (seta, `aria-expanded`; relógio e "+" não alternam), com "Expandir todos"/"Recolher todos" junto da pesquisa; o painel "Horários de atendimento" também recolhe. A preferência (grupos RECOLHIDOS + painel) é só de tela, no aparelho (Web `localStorage`, app `SecureStore`), por conta (identidade pessoal) + identidade atuante (`lib/preferencias-servicos.ts`, cópia Web/app); a pesquisa abre os grupos com resultado sem gravar nada e, ao limpar, volta a preferência. Sem tabela, rota ou migration;
- **excluir serviço** em uso: além de agendamentos, proposta de vínculo (`servicos_proposta_vinculo_servico_fk`) e fila de espera também recusam (RESTRICT); antes isso virava 500, agora é 409 com os códigos já existentes (`SERVICO_COM_AGENDAMENTOS` / `ATIVIDADE_COM_AGENDAMENTOS`, compatíveis com o APK) e mensagem própria. O caminho continua sendo desativar;
- A agenda da EMPRESA exige a capacidade `agenda` (seção 7, "Tipos de empresa e capacidades"); a equipe (profissionais vinculados) está na seção seguinte.


**Suporte oficial** (`identidades_oficiais`, `0061`): identidade EMPRESARIAL marcada com papel oficial (`suporte`), sem comércio nem vitrine; criada só por script controlado (`apps/api/scripts/criar-identidade-suporte.ts`), nunca por migration ou rota — sem o script, nada aparece. Visitante conversa com o Suporte como com qualquer perfil, dentro do teto de conversas do visitante (2026-12-07; antes recebia `CONTA_NECESSARIA`); o push do Suporte segue o mesmo texto fixo de qualquer mensagem.

**Perfis de atendimento de plataformas parceiras** (2026-12-03: `@suporte_vincis`, `@suporte_netviu`, `@suporte_nooo`; "." não cabe no formato do @usuario, então "_"): NÃO são oficiais — a marca é só do Suporte do Jaaa. São empresas COMUNS (empresa + identidade empresarial + `membros_empresa` proprietário), sem capacidades (só conversa), criadas pelo script idempotente `apps/api/scripts/provisionar-perfis-atendimento.ts --operador=<@usuario>` (local livre; banco remoto só com `--producao` + digitar `PRODUCTION`), caso de uso `provisionar-empresa-de-atendimento.ts`. Não passam pelo teto de criação, mas contam nele depois (são empresas de que a conta é proprietária). Logo: pelo envio de foto de sempre (`POST /perfil/foto` atuando como a empresa).

### Contratar um serviço: fluxo único do cliente na conversa (2026-11-30)

- **Onde abre**: o "Agendar" da conversa (Web e app), agindo como pessoa, abre o fluxo NO CENTRO da conversa, como o catálogo.
  - Não há mais a pergunta "Marcar horário com a empresa" × "Agendar com a equipe", nem painéis em sequência.
  - Só se pergunta quando as intenções são diferentes: contratar o outro × pôr o outro na minha agenda.
- **Etapas**, que aparecem conforme as escolhas:
  - serviço, em cards com ícone, duração, preço (ou "A partir de" o menor) e indicador;
  - "Com quem deseja agendar?": carrossel numa linha, com "Qualquer profissional" primeiro quando há mais de uma opção e seleção automática quando há uma só;
  - faixa horizontal de dias da janela, com os dias sem horário desabilitados;
  - horários reais;
  - resumo e "Confirmar agendamento".
- **Dados** (regras de tela em `features/agendar/lib/contratar-servico.ts`, cópia Web/app): as rotas públicas de sempre, juntas pelo `servicoId`.
  - A agenda própria do prestador vira a opção "Empresa"; cada oferta da equipe vira um profissional.
  - "Qualquer profissional" une dias e horários das opções; cada horário já diz quem atende e o preço (o menor) antes de confirmar.
- **Confirmação** pelas rotas existentes, que revalidam disponibilidade e preço, com `idCliente` contra duplicar:
  - `POST /agendamentos` para a agenda própria;
  - `POST /agendamentos/equipe` para a equipe; "Qualquer profissional" manda `aceitaOutroProfissional`.
- **Conflito**: horário que ficou indisponível relê os horários do MESMO dia, mantendo serviço, profissional e dia.
- **Preservado**: fila de espera de hoje, "Pode ser com outro profissional", observação, registro na conversa e avisos.
- **Fora deste fluxo**: a busca e o perfil continuam abrindo os fluxos anteriores, e a recepção da empresa continua no `FluxoAgendarEquipe`.
- **Carrossel na Web**: arrastar com o mouse (cursor grab/grabbing); arraste de mais de 6 px nunca seleciona; setas só de apoio; teclado (setas) e pesquisa por nome acima de 6 opções. No app, o deslizar nativo.

#### Refinamento visual (2026-11-30, 2ª etapa)

- **Cabeçalho**: o da própria conversa, sem segunda barra. Durante o agendamento ele mostra o segmento como subtítulo e o botão "Conversar" (só o ícone no celular estreito); o campo de mensagens some e volta ao retornar.
- **Colunas**: com a ÁREA a partir de 46rem (`@container`, não a janela), duas colunas.
  - À esquerda, serviços com pesquisa (a partir de 6) e rolagem própria.
  - À direita, profissionais, dia, horários e o resumo preso ao pé da coluna.
  - Com menos espaço, uma coluna em sequência.
- **Profissionais**:
  - a própria empresa nunca é card: a agenda dela entra na disponibilidade de "Qualquer profissional" (que começa escolhido);
  - sem profissional vinculado para o serviço, a seção some;
  - a distinção empresa × vinculado continua na confirmação (agenda própria × equipe).
- **Dias**:
  - o rótulo mostra os meses À VISTA ("Novembro – Dezembro 2026");
  - setas pulam para o início do mês anterior ou seguinte;
  - horários em Manhã/Tarde/Noite (só os períodos com horário): o primeiro e o do horário escolhido abrem sozinhos, os outros expandem.
- **Fila de espera**: aparece só quando HOJE não tem horário livre para o serviço e a fila aceita o serviço.
  - O texto diz o que a fila faz: o cliente recebe um aviso quando for CHAMADO.
  - A fila NÃO avisa quando um horário é liberado, e a API não distingue "lotado" de "fechado" — por isso o texto não diz "todos os horários estão ocupados".

#### Ajustes finais (2026-12-01)

- **Fila de espera**: só aparece com HOJE escolhido.
  - Hoje sem horário livre continua tocável na faixa (borda tracejada) quando a fila aceita o serviço, e a fila ocupa o lugar dos horários.
  - Escolher outro dia a esconde na hora.
  - Nada a agendar em hoje sem horário.
- **Mês**:
  - o rótulo destaca o mês e o ano da data ESCOLHIDA (sem escolha, o do primeiro dia à vista);
  - na faixa, cada mês novo começa com a marca dele ("JAN");
  - setas pulam de mês.
- **Cards e resumo**:
  - "Qualquer profissional" só com ícone, nome, preço ("A partir de") e seleção;
  - resumo compacto, como rodapé da coluna, fora da área que rola: não cobre horários.
- **Tokens**:
  - área: `superficie`;
  - selecionado: `selecionado-fundo` + `selecionado-borda` (o par oficial do cardápio e do carrinho);
  - dia e horário escolhidos: `marca-forte` com `marca-conteudo`;
  - blocos informativos e marcas de mês: `superficie-suave`.

### Card inteligente de agendamento na conversa (2026-12-01)

- **O que mostra**: o card mostra o compromisso inteiro sem abrir outra tela.
  - Cabeçalho: situação e contraparte da conversa.
  - Corpo: serviço; data com dia da semana; hora "10h15" e duração por extenso; valor.
  - O modelo é ÚNICO para Web e app: `modeloCardAgendamento` e `detalhesDoCardAgendamento` (`@jaa/contratos`).
- **Valor, nunca presumido**:
  - "Pagamento registrado" só com `cobranca.situacao = "pago"` (conclusão com o pagamento registrado);
  - "Total do atendimento" e "A pagar" vêm do servidor;
  - senão, "Valor do serviço".
  - Cancelado: data e hora riscadas, sem ação.
- **"Mais detalhes"** expande NO card.
  - Lê `GET /agendamentos/:id` pelo lado de quem vê: só leitura, nada muda.
  - Cliente vê empresa e profissional. Profissional vê cliente e empresa. Empresa vê cliente e profissional. Cliente e profissional veem também a observação.
  - A contraparte (já no cabeçalho) não se repete; nunca comissão ou remuneração.
- **"Abrir agendamento"** abre ESTE agendamento pelo id, não o histórico.
- **A mensagem não mudou**: nenhum campo novo (`.strict()` no APK em uso) e o mesmo card republicado pelo servidor.

### Financeiro do profissional (2026-12-01)

- Em Empresas → Financeiro, o profissional vê quatro indicadores (Concluídos, Ganhos apurados, A receber, Já recebido), sem "Comissão".
- Só apresentação (`indicadoresDoPainel`): totais, extrato e PDF não mudam.
- No app, quatro indicadores ficam dois por linha.
- A empresa continua com "Comissão".
