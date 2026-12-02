import { LIMITES_ATIVIDADES_AGENDA, nomeAtividadeAgendaSchema, type AgendaDaIdentidade, type AtividadeDaAgenda, type ServicoOferecido } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Alert, BackHandler, LayoutAnimation, Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, EstadoVazio, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { EditorHorarios } from "@/features/profissional/components/etapa-atividades";
import type { PropsAgenda } from "@/features/profissional/components/etapa-agenda";
import { Escolha, LinhaInterruptor } from "@/features/profissional/components/pecas";
import { CampoDuracao } from "@/features/profissional/components/servicos-oferecidos";
import { resumoHorarios } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import {
  RASCUNHO_SERVICO_VAZIO,
  interpretarRascunhoServico,
  moverServico,
  precoArrumado,
  precoEDuracao,
  rascunhoAlterado,
  rascunhoDoServico,
  type ErrosRascunhoServico,
  type RascunhoServico,
} from "@/features/profissional/lib/oferta-profissional";
import { usePreferenciasServicos } from "../hooks/use-preferencias-servicos";
import { algumRecolhido, alternarGrupo, definirTodos, grupoAberto, type EstadoDaPesquisa } from "../lib/preferencias-servicos";
import { OPERACOES_DA_AGENDA, criarAtividade, editarAtividade, removerAtividade } from "../lib/api-agenda";
import {
  MINIMO_PARA_PESQUISA,
  TEXTO_SITUACAO_CATEGORIA,
  cadastrarServico,
  categoriaSugerida,
  chaveDaOrigem,
  destinoDoServico,
  gruposDeServicos,
  mostrarCategorias,
  motivoSemEspaco,
  opcoesDeHorarios,
  periodosDaOrigem,
  situacaoDaCategoria,
  motivoParaNaoCriarGrupo,
  motivoParaNaoRemover,
  nomeDeGrupoRepetido,
  quantosServicos,
  totalDeServicos,
  traduzirErro,
  type OrigemHorarios,
} from "../lib/servicos-da-agenda";

/**
 * SERVIÇOS DA AGENDA no app — as mesmas regras da Web (`lib/servicos-da-agenda.ts`, cópia): o SERVIÇO é o item
 * principal (nome, preço · duração, ativo) e a ATIVIDADE aparece como CATEGORIA, com os horários dela uma vez só.
 * Cadastrar, editar e os horários da categoria abrem NO LUGAR da lista (também dentro do convite de
 * profissional, que já é uma tela por cima) — nada de modal sobre modal.
 */
// Transição discreta ao abrir/recolher — nenhuma quando o aparelho pede menos movimento.
let menosMovimento = false;
void AccessibilityInfo.isReduceMotionEnabled()
  .then((ativo) => {
    menosMovimento = ativo;
  })
  .catch(() => undefined);
function animarTroca() {
  if (!menosMovimento) LayoutAnimation.configureNext(LayoutAnimation.create(180, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
}

type Formulario = { tipo: "novo"; atividadeId: string | null } | { tipo: "editar"; servicoId: string } | null;

export function ServicosDaAgenda({
  agenda,
  aplicar,
  pendente,
  erroAcao = null,
  recemAtivada = false,
  chavePreferencias = null,
}: PropsAgenda & {
  erroAcao?: string | null;
  recemAtivada?: boolean;
  // Onde guardar quais grupos estão recolhidos (por conta e identidade atuante); null = só nesta visita.
  chavePreferencias?: string | null;
}) {
  const [pesquisa, setPesquisa] = useState("");
  const { preferencias, prontas, guardar } = usePreferenciasServicos(chavePreferencias, agenda.atividades.map((atividade) => atividade.id));
  const [recolhidosNaPesquisa, setRecolhidosNaPesquisa] = useState<EstadoDaPesquisa>([]);
  const pesquisando = pesquisa.trim() !== "";
  const aberto = (grupoId: string) => grupoAberto(grupoId, preferencias, pesquisando, recolhidosNaPesquisa);
  const alternar = (grupoId: string) => {
    animarTroca();
    if (pesquisando) setRecolhidosNaPesquisa((atual) => (atual.includes(grupoId) ? atual.filter((id) => id !== grupoId) : [...atual, grupoId]));
    else guardar(alternarGrupo(preferencias, grupoId));
  };
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [paginaCategoria, setPaginaCategoria] = useState<string | null>(null);
  const [gerenciandoGrupos, setGerenciandoGrupos] = useState(false);
  const agrupar = mostrarCategorias(agenda);
  const total = totalDeServicos(agenda);
  const todos = (recolher: boolean, visiveis: string[]) => {
    animarTroca();
    if (pesquisando) setRecolhidosNaPesquisa(recolher ? visiveis : []);
    else guardar(definirTodos(preferencias, agenda.atividades.map((atividade) => atividade.id), recolher));
  };

  const emEdicao = formulario?.tipo === "editar" ? linhaDoServico(agenda, formulario.servicoId) : null;
  const formularioAberto = formulario?.tipo === "novo" || emEdicao !== null;
  const categoria = paginaCategoria ? (agenda.atividades.find((atividade) => atividade.id === paginaCategoria) ?? null) : null;
  const novo = (atividadeId: string | null = null) => setFormulario({ tipo: "novo", atividadeId });

  // UM contêiner, com o formulário sempre no mesmo lugar: abrir os horários a partir dele não perde o rascunho.
  const elementoFormulario = formularioAberto ? (
    <FormularioServico
      key={emEdicao ? emEdicao.servico.id : `novo-${formulario?.tipo === "novo" ? (formulario.atividadeId ?? "") : ""}`}
      agenda={agenda}
      aplicar={aplicar}
      pendente={pendente}
      erroAcao={erroAcao}
      linha={emEdicao}
      atividadeInicial={formulario?.tipo === "novo" ? formulario.atividadeId : null}
      oculto={categoria !== null}
      aoConfigurarHorarios={setPaginaCategoria}
      aoFechar={() => setFormulario(null)}
    />
  ) : null;

  const grupos = gruposDeServicos(agenda, pesquisa);
  return (
    <View style={estilos.coluna}>
      {categoria ? (
        <ConfiguracaoCategoria key={categoria.id} atividade={categoria} agrupar={agrupar} aplicar={aplicar} pendente={pendente} aoFechar={() => setPaginaCategoria(null)} />
      ) : formularioAberto ? null : gerenciandoGrupos ? (
        <GerenciarGrupos
          agenda={agenda}
          aplicar={aplicar}
          pendente={pendente}
          aoFechar={() => setGerenciandoGrupos(false)}
          aoConfigurarHorarios={(atividadeId) => {
            setGerenciandoGrupos(false);
            setPaginaCategoria(atividadeId);
          }}
        />
      ) : (
        <>
          <View style={estilos.cabecalhoSecao}>
            <View style={estilos.flex}>
              <Texto variante="subtitulo">Serviços oferecidos</Texto>
              <Texto variante="pequeno" cor="conteudoSuave">
                O que os clientes podem agendar, com preço e duração.
              </Texto>
            </View>
            {/* Sem nenhum serviço, a ação fica no estado vazio — nunca dois botões iguais. */}
            {total > 0 && <Botao rotulo="+ Novo" compacto disabled={pendente !== null} accessibilityLabel="Novo serviço" onPress={() => novo()} />}
          </View>
          {/* Grupos são opcionais: ação secundária, logo abaixo do título. */}
          <Botao rotulo="Gerenciar grupos" aparencia="secundario" compacto disabled={pendente !== null} onPress={() => setGerenciandoGrupos(true)} />
          {total === 0 ? (
            <EstadoVazio
              titulo={recemAtivada ? "Sua Agenda está pronta" : "Nenhum serviço cadastrado"}
              descricao="Cadastre o que você oferece com nome, preço e duração. Os clientes agendam dentro dos horários de atendimento."
              acao={<Botao rotulo="Novo serviço" centralizado onPress={() => novo()} />}
            />
          ) : (
            <>
              {total >= MINIMO_PARA_PESQUISA && (
                <TextInput
                  accessibilityLabel="Pesquisar serviço"
                  placeholder="Pesquisar serviço"
                  placeholderTextColor="#A2AAAB"
                  value={pesquisa}
                  onChangeText={(valor) => {
                    setPesquisa(valor);
                    // Limpou: volta a preferência (o que se abriu/recolheu na pesquisa é esquecido).
                    if (valor.trim() === "") setRecolhidosNaPesquisa([]);
                  }}
                  style={estilos.pesquisa}
                />
              )}
              {agrupar && (
                <View style={estilos.acoesTodos}>
                  <Botao rotulo="Expandir todos" aparencia="discreto" compacto disabled={!algumRecolhido(grupos.map((grupo) => grupo.atividade.id), aberto)} onPress={() => todos(false, grupos.map((grupo) => grupo.atividade.id))} />
                  <Botao rotulo="Recolher todos" aparencia="discreto" compacto disabled={grupos.every((grupo) => !aberto(grupo.atividade.id))} onPress={() => todos(true, grupos.map((grupo) => grupo.atividade.id))} />
                </View>
              )}
              {/* Até ler as preferências guardadas (instantes), a lista espera: nada de abrir e logo fechar. */}
              {prontas && (
              <View style={estilos.lista}>
                {grupos.map((grupo) => {
                  const id = grupo.atividade.id;
                  const vazio = grupo.atividade.servicosOferecidos.length === 0;
                  const estaAberto = !agrupar || aberto(id);
                  return (
                    <View key={id}>
                      {agrupar && (
                        <RotuloCategoria
                          atividade={grupo.atividade}
                          aberto={estaAberto}
                          desabilitado={pendente !== null}
                          aoAlternar={() => alternar(id)}
                          aoNovo={() => novo(id)}
                          aoHorarios={() => setPaginaCategoria(id)}
                        />
                      )}
                      {estaAberto &&
                        grupo.linhas.map((linha) => (
                          <LinhaDoServico key={linha.servico.id} servico={linha.servico} atividade={linha.atividade} aplicar={aplicar} pendente={pendente} aoEditar={() => setFormulario({ tipo: "editar", servicoId: linha.servico.id })} />
                        ))}
                      {agrupar && estaAberto && vazio && (
                        <View style={estilos.linhaVazia}>
                          <Botao rotulo="+ Adicionar o primeiro serviço" aparencia="discreto" compacto disabled={pendente !== null} accessibilityLabel={`Adicionar o primeiro serviço ao grupo ${grupo.atividade.nome}`} onPress={() => novo(id)} />
                        </View>
                      )}
                    </View>
                  );
                })}
                {grupos.length === 0 && (
                  <Texto cor="conteudoSuave" style={estilos.semResultado}>
                    Nenhum serviço encontrado para “{pesquisa.trim()}”.
                  </Texto>
                )}
              </View>
              )}
            </>
          )}
          {agenda.atividades.length > 0 && prontas && (
            <SecaoHorarios
              agenda={agenda}
              agrupar={agrupar}
              aoConfigurar={setPaginaCategoria}
              recolhida={preferencias.horariosRecolhidos}
              aoAlternar={() => {
                animarTroca();
                guardar({ ...preferencias, horariosRecolhidos: !preferencias.horariosRecolhidos });
              }}
            />
          )}
        </>
      )}
      {elementoFormulario}
    </View>
  );
}

/** Cabeçalho da tela própria (formulário, horários): voltar + título; o voltar do Android faz o mesmo. */
function CabecalhoTela({ titulo, subtitulo, aoVoltar }: { titulo: string; subtitulo?: string | undefined; aoVoltar: () => void }) {
  useEffect(() => {
    const assinatura = BackHandler.addEventListener("hardwareBackPress", () => {
      aoVoltar();
      return true;
    });
    return () => assinatura.remove();
  }, [aoVoltar]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Voltar aos serviços" onPress={aoVoltar} style={estilos.voltar}>
      <Icone nome="voltar" tamanho={20} cor="conteudo" />
      <View style={estilos.flex}>
        <Texto variante="subtitulo" numberOfLines={1}>
          {titulo}
        </Texto>
        {subtitulo && (
          <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
            {subtitulo}
          </Texto>
        )}
      </View>
    </Pressable>
  );
}

function linhaDoServico(agenda: AgendaDaIdentidade, servicoId: string): { servico: ServicoOferecido; atividade: AtividadeDaAgenda; indice: number } | null {
  for (const atividade of agenda.atividades) {
    const indice = atividade.servicosOferecidos.findIndex((servico) => servico.id === servicoId);
    const servico = atividade.servicosOferecidos[indice];
    if (servico) return { servico, atividade, indice };
  }
  return null;
}

const textoHorarios = (atividade: AtividadeDaAgenda) => (atividade.periodos.length === 0 ? "Sem horários definidos" : resumoHorarios(atividade.periodos).join("; "));

function RotuloCategoria({
  atividade,
  aberto,
  desabilitado,
  aoAlternar,
  aoNovo,
  aoHorarios,
}: {
  atividade: AtividadeDaAgenda;
  aberto: boolean;
  desabilitado: boolean;
  aoAlternar: () => void;
  aoNovo: () => void;
  aoHorarios: () => void;
}) {
  const vazio = atividade.servicosOferecidos.length === 0;
  return (
    <View style={estilos.rotuloCategoria}>
      {/* O cabeçalho alterna; as ações ao lado são toques próprios (não alternam o grupo). */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: aberto }}
        accessibilityLabel={`${atividade.nome}, ${vazio ? "vazio" : quantosServicos(atividade.servicosOferecidos.length)}`}
        accessibilityHint={aberto ? "Recolher grupo" : "Expandir grupo"}
        onPress={aoAlternar}
        style={({ pressed }) => [estilos.flex, estilos.alternarGrupo, pressed && estilos.pressionado]}
      >
        <View style={aberto ? undefined : estilos.setaRecolhida}>
          <Icone nome="expandir" tamanho={18} cor="conteudoSuave" />
        </View>
        <View style={[estilos.flex, estilos.linhaNome]}>
          <Texto variante="corpoForte">{atividade.nome}</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {vazio ? "Vazio" : quantosServicos(atividade.servicosOferecidos.length)}
          </Texto>
          {atividade.origem === "catalogo" && <Selo rotulo="Perfil profissional" />}
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Configurar horários de ${atividade.nome}`} hitSlop={4} onPress={aoHorarios} style={estilos.botaoIcone}>
        <Icone nome="calendario" tamanho={18} />
      </Pressable>
      {/* Vazio: o "adicionar" fica no corpo do grupo, uma vez só (o espaço fica, para alinhar). */}
      {vazio ? (
        <View style={estilos.botaoIcone} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`Adicionar serviço ao grupo ${atividade.nome}`} disabled={desabilitado} hitSlop={4} onPress={aoNovo} style={estilos.botaoIcone}>
          <Icone nome="mais" tamanho={18} />
        </Pressable>
      )}
    </View>
  );
}

/** Horários numa seção própria (uma linha por categoria), nunca como linha da lista de serviços. */
function SecaoHorarios({
  agenda,
  agrupar,
  aoConfigurar,
  recolhida,
  aoAlternar,
}: {
  agenda: AgendaDaIdentidade;
  agrupar: boolean;
  aoConfigurar: (atividadeId: string) => void;
  recolhida: boolean;
  aoAlternar: () => void;
}) {
  return (
    <View style={estilos.secaoHorarios}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !recolhida }}
        accessibilityHint={recolhida ? "Mostrar horários" : "Ocultar horários"}
        onPress={aoAlternar}
        style={({ pressed }) => [estilos.alternarGrupo, pressed && estilos.pressionado]}
      >
        <View style={recolhida ? estilos.setaRecolhida : undefined}>
          <Icone nome="expandir" tamanho={18} cor="conteudoSuave" />
        </View>
        <Texto variante="subtitulo">Horários de atendimento</Texto>
      </Pressable>
      {!recolhida && (
      <View style={estilos.lista}>
        {agenda.atividades.map((atividade, indice) => {
          const situacao = situacaoDaCategoria(atividade);
          return (
            <View key={atividade.id} style={[estilos.linhaHorario, indice > 0 && estilos.divisoria]}>
              <View style={estilos.flex}>
                {agrupar && (
                  <View style={estilos.linhaNome}>
                    <Texto variante="corpoForte">{atividade.nome}</Texto>
                    {atividade.origem === "catalogo" && <Selo rotulo="Perfil profissional" />}
                  </View>
                )}
                <Texto variante="pequeno">{textoHorarios(atividade)}</Texto>
                <Texto variante="pequeno" cor={situacao === "recebendo" ? "marcaForte" : "aviso"}>
                  {TEXTO_SITUACAO_CATEGORIA[situacao]}
                </Texto>
              </View>
              <Botao rotulo="Configurar" aparencia="secundario" compacto accessibilityLabel={`Configurar horários e agendamento${agrupar ? ` de ${atividade.nome}` : ""}`} onPress={() => aoConfigurar(atividade.id)} />
            </View>
          );
        })}
      </View>
      )}
    </View>
  );
}

function LinhaDoServico({ servico, atividade, aplicar, pendente, aoEditar }: Omit<PropsAgenda, "agenda"> & { servico: ServicoOferecido; atividade: AtividadeDaAgenda; aoEditar: () => void }) {
  return (
    <View style={[estilos.linha, !servico.ativo && estilos.linhaInativa]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${servico.nome}`} onPress={aoEditar} style={estilos.flex}>
        <Texto variante="corpoMedio" cor={servico.ativo ? "conteudo" : "conteudoSuave"}>
          {servico.nome}
        </Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          {precoEDuracao(servico)}
          {servico.ativo ? "" : " · Inativo"}
        </Texto>
      </Pressable>
      <Switch
        accessibilityLabel={`${servico.nome}: ${servico.ativo ? "ativo" : "inativo"}`}
        value={servico.ativo}
        disabled={pendente !== null}
        onValueChange={(ativo) => void aplicar(OPERACOES_DA_AGENDA.editarServico(atividade.id, servico.id, { ativo }), { sucesso: ativo ? "Serviço ativado" : "Serviço desativado", chave: `servico-${servico.id}-ativo` })}
        trackColor={{ true: Cores.marca, false: Cores.borda }}
        thumbColor={Cores.superficie}
      />
      <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${servico.nome}`} hitSlop={4} onPress={aoEditar} style={estilos.botaoIcone}>
        <Icone nome="lapis" tamanho={18} />
      </Pressable>
    </View>
  );
}

/* ---------- Cadastro e edição ---------- */

const NOVA_CATEGORIA = "__nova";

function rotuloOrigem(origem: OrigemHorarios): string {
  if (origem.tipo === "copiar") return `Iguais aos de ${origem.atividade.nome}`;
  if (origem.tipo === "padrao") return "Segunda a sexta, 08:00–18:00";
  return "Definir depois (ninguém agenda até lá)";
}

function FormularioServico({
  agenda,
  aplicar,
  pendente,
  erroAcao,
  linha,
  atividadeInicial,
  oculto,
  aoConfigurarHorarios,
  aoFechar,
}: PropsAgenda & {
  erroAcao: string | null;
  linha: { servico: ServicoOferecido; atividade: AtividadeDaAgenda; indice: number } | null;
  atividadeInicial: string | null;
  // Enquanto a tela de horários está aberta: nada na tela, mas o rascunho continua aqui.
  oculto: boolean;
  aoConfigurarHorarios: (atividadeId: string) => void;
  aoFechar: () => void;
}) {
  const servico = linha?.servico ?? null;
  const [rascunho, setRascunho] = useState<RascunhoServico>(servico ? rascunhoDoServico(servico) : RASCUNHO_SERVICO_VAZIO);
  const [ativo, setAtivo] = useState(servico?.ativo ?? true);
  const [erros, setErros] = useState<ErrosRascunhoServico>({});
  const sugerida = atividadeInicial ?? agenda.atividades.find((atividade) => atividade.nome === categoriaSugerida(agenda))?.id ?? NOVA_CATEGORIA;
  const [categoria, setCategoria] = useState(sugerida);
  const [nomeCategoria, setNomeCategoria] = useState("");
  const opcoes = opcoesDeHorarios(agenda);
  const [origem, setOrigem] = useState(chaveDaOrigem(opcoes[0] ?? { tipo: "padrao" }));
  const [permitir, setPermitir] = useState(true);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const chave = servico ? `servico-${servico.id}-salvar` : "servico-novo";

  const escolhida = agenda.atividades.find((atividade) => atividade.id === categoria);
  const destino = servico && linha ? ({ tipo: "existente", atividade: linha.atividade } as const) : escolhida ? ({ tipo: "existente", atividade: escolhida } as const) : destinoDoServico(agenda, nomeCategoria);
  const semEspaco = servico ? null : motivoSemEspaco(agenda, destino);
  const alterado = rascunhoAlterado(rascunho, servico) || (servico !== null && ativo !== servico.ativo);
  const campo = (nome: keyof RascunhoServico) => (valor: string) => setRascunho({ ...rascunho, [nome]: valor });
  const escolhaHorarios = opcoes.find((opcao) => chaveDaOrigem(opcao) === origem);

  async function salvar() {
    setTentouSalvar(true);
    const lido = interpretarRascunhoServico(rascunho);
    setErros(lido.ok ? {} : lido.erros);
    if (!lido.ok || semEspaco) return;
    if (servico && linha) {
      if (await aplicar(OPERACOES_DA_AGENDA.editarServico(linha.atividade.id, servico.id, { ...lido.entrada, ativo }), { sucesso: "Serviço salvo", chave })) aoFechar();
      return;
    }
    const requisicao = cadastrarServico(
      { criarAtividade, editarAtividade, removerAtividade, salvarHorarios: OPERACOES_DA_AGENDA.salvarHorarios, adicionarServico: OPERACOES_DA_AGENDA.adicionarServico },
      { agenda, destino, servico: lido.entrada, periodos: periodosDaOrigem(escolhaHorarios ?? { tipo: "depois" }), permitirAgendamento: permitir },
    );
    if (await aplicar(requisicao, { sucesso: "Serviço adicionado", chave })) aoFechar();
  }

  function cancelar() {
    if (!alterado) return aoFechar();
    Alert.alert("Descartar alterações?", "O que você digitou não foi salvo.", [
      { text: "Continuar editando", style: "cancel" },
      { text: "Descartar", style: "destructive", onPress: aoFechar },
    ]);
  }

  function excluir() {
    if (!servico || !linha) return;
    Alert.alert(`Excluir ${servico.nome}?`, "O serviço some da agenda. Com agendamentos, propostas de profissionais ou fila de espera ele não pode ser excluído: desative-o.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: () =>
          void aplicar(OPERACOES_DA_AGENDA.excluirServico(linha.atividade.id, servico.id), { sucesso: "Serviço excluído", chave: `servico-${servico.id}-excluir` }).then((nova) => {
            if (nova) aoFechar();
            else setTentouSalvar(true);
          }),
      },
    ]);
  }

  function mover(passo: 1 | -1) {
    if (!linha) return;
    const ids = moverServico(
      linha.atividade.servicosOferecidos.map((item) => item.id),
      linha.indice,
      passo,
    );
    if (ids) void aplicar(OPERACOES_DA_AGENDA.ordenarServicos(linha.atividade.id, ids), { sucesso: "Ordem salva", chave: `ordem-${linha.atividade.id}` });
  }

  if (oculto) return null;
  return (
    <View style={estilos.formulario}>
      <CabecalhoTela titulo={servico ? "Editar serviço" : "Novo serviço"} subtitulo={servico?.nome} aoVoltar={cancelar} />
      <CampoTexto rotulo="Nome do serviço" placeholder="Ex.: Corte" maxLength={60} value={rascunho.nome} onChangeText={campo("nome")} erro={erros.nome ?? null} />
      <CampoTexto
        rotulo="Preço (R$)"
        placeholder="0,00"
        keyboardType="decimal-pad"
        value={rascunho.preco}
        onChangeText={campo("preco")}
        onBlur={() => setRascunho({ ...rascunho, preco: precoArrumado(rascunho.preco) })}
        erro={erros.preco ?? null}
      />
      <CampoDuracao
        quantidade={rascunho.duracao}
        unidade={rascunho.unidadeDuracao}
        erro={erros.duracao ?? null}
        aoMudarQuantidade={campo("duracao")}
        aoMudarUnidade={(unidadeDuracao) => setRascunho({ ...rascunho, unidadeDuracao })}
      />
      {servico && <LinhaInterruptor rotulo="Serviço ativo" descricao="Inativo, fica guardado e sai do que os clientes veem." ligado={ativo} aoMudar={setAtivo} />}

      {!servico && agenda.atividades.length > 0 && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Grupo" style={estilos.grupo}>
          <Texto variante="corpoMedio">Grupo (opcional)</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            Serviços do mesmo grupo têm os mesmos horários de atendimento.
          </Texto>
          {agenda.atividades.map((atividade) => (
            <Escolha key={atividade.id} papel="radio" marcada={categoria === atividade.id} rotulo={atividade.nome} aoAlternar={() => setCategoria(atividade.id)} />
          ))}
          <Escolha papel="radio" marcada={categoria === NOVA_CATEGORIA} rotulo="Novo grupo" aoAlternar={() => setCategoria(NOVA_CATEGORIA)} />
        </View>
      )}
      {!servico && categoria === NOVA_CATEGORIA && (
        <CampoTexto
          rotulo={agenda.atividades.length > 0 ? "Nome do novo grupo" : "Grupo (opcional)"}
          placeholder="Ex.: Cabelo"
          {...(agenda.atividades.length > 0 ? {} : { dica: "Sem grupo, o serviço entra em “Serviços”." })}
          maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
          value={nomeCategoria}
          onChangeText={setNomeCategoria}
          erro={tentouSalvar && nomeCategoria.trim() !== "" && !nomeAtividadeAgendaSchema.safeParse(nomeCategoria).success ? "Nome de grupo inválido." : null}
        />
      )}
      <CampoTexto rotulo="Descrição (opcional)" multiline maxLength={300} value={rascunho.descricao} onChangeText={campo("descricao")} erro={erros.descricao ?? null} style={estilos.descricao} />

      {destino.tipo === "existente" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Horários de atendimento: ${TEXTO_SITUACAO_CATEGORIA[situacaoDaCategoria(destino.atividade)]}. Configurar`}
          onPress={() => aoConfigurarHorarios(destino.atividade.id)}
          style={[estilos.resumoHorarios, situacaoDaCategoria(destino.atividade) !== "recebendo" && estilos.resumoAlerta]}
        >
          <View style={estilos.flex}>
            <Texto variante="corpoMedio">Horários de atendimento</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              {textoHorarios(destino.atividade)}
            </Texto>
            <Texto variante="pequeno" cor={situacaoDaCategoria(destino.atividade) === "recebendo" ? "marcaForte" : "aviso"}>
              {TEXTO_SITUACAO_CATEGORIA[situacaoDaCategoria(destino.atividade)]}
            </Texto>
          </View>
          <Texto variante="corpoMedio" cor="marcaForte">
            Configurar ›
          </Texto>
        </Pressable>
      ) : (
        <View accessibilityRole="radiogroup" accessibilityLabel="Horários de atendimento" style={estilos.grupo}>
          <Texto variante="corpoMedio">Horários de atendimento</Texto>
          {opcoes.map((opcao) => (
            <Escolha key={chaveDaOrigem(opcao)} papel="radio" marcada={origem === chaveDaOrigem(opcao)} rotulo={rotuloOrigem(opcao)} aoAlternar={() => setOrigem(chaveDaOrigem(opcao))} />
          ))}
          {escolhaHorarios?.tipo === "copiar" && (
            <Texto variante="pequeno" cor="conteudoSuave">
              {textoHorarios(escolhaHorarios.atividade)}
            </Texto>
          )}
          <LinhaInterruptor rotulo="Clientes podem agendar" descricao="Pelo Jaaa, dentro desses horários. Dá para mudar depois em “Horários”." ligado={permitir} aoMudar={setPermitir} />
        </View>
      )}

      {semEspaco && <Aviso tom="atencao">{semEspaco}</Aviso>}
      {tentouSalvar && erroAcao && pendente === null && <Aviso tom="erro">{erroAcao}</Aviso>}

      <View style={estilos.acoes}>
        <Botao rotulo={servico ? "Salvar" : "Adicionar serviço"} carregando={pendente === chave} textoCarregando="Salvando…" disabled={pendente !== null || (servico !== null && !alterado)} onPress={() => void salvar()} />
        <Botao rotulo="Cancelar" aparencia="discreto" disabled={pendente === chave} onPress={cancelar} />
      </View>
      {linha && linha.atividade.servicosOferecidos.length > 1 && (
        <View style={estilos.acoes}>
          <Texto variante="pequeno" cor="conteudoSuave">
            Posição na lista:
          </Texto>
          <Botao rotulo="Subir" aparencia="secundario" compacto disabled={pendente !== null || linha.indice === 0} onPress={() => mover(-1)} />
          <Botao rotulo="Descer" aparencia="secundario" compacto disabled={pendente !== null || linha.indice === linha.atividade.servicosOferecidos.length - 1} onPress={() => mover(1)} />
        </View>
      )}
      {servico && <Botao rotulo="Excluir serviço" aparencia="discreto" compacto disabled={pendente !== null} onPress={excluir} />}
    </View>
  );
}

/* ---------- Grupo: só horários e agendamento (nome e remoção ficam em "Gerenciar grupos") ---------- */

function ConfiguracaoCategoria({ atividade, agrupar, aplicar, pendente, aoFechar }: Omit<PropsAgenda, "agenda"> & { atividade: AtividadeDaAgenda; agrupar: boolean; aoFechar: () => void }) {
  const [horariosPendentes, setHorariosPendentes] = useState(false);
  const aoMudarHorarios = useCallback((valor: boolean) => setHorariosPendentes(valor), []);
  const quantos = atividade.servicosOferecidos.length;

  function concluir() {
    if (!horariosPendentes) return aoFechar();
    Alert.alert("Sair sem salvar?", "As alterações nos horários ainda não foram salvas.", [
      { text: "Continuar editando", style: "cancel" },
      { text: "Descartar", style: "destructive", onPress: aoFechar },
    ]);
  }

  return (
    <View style={estilos.formulario}>
      <CabecalhoTela titulo="Horários e agendamento" subtitulo={agrupar ? `Grupo ${atividade.nome}` : "Valem para todos os seus serviços"} aoVoltar={concluir} />
      {atividade.origem === "catalogo" && <Selo rotulo="Perfil profissional" />}
      <LinhaInterruptor
        rotulo="Clientes podem agendar"
        descricao={quantos === 1 ? "Vale para o serviço deste grupo." : `Vale para os ${quantos} serviços deste grupo.`}
        ligado={atividade.permiteAgendamento}
        desabilitado={pendente !== null}
        aoMudar={(ligado) => void aplicar(editarAtividade(atividade.id, { permiteAgendamento: ligado }), { sucesso: ligado ? "Agendamento ativado" : "Agendamento desativado", chave: `agendamento-${atividade.id}` })}
      />
      <Texto variante="pequeno" cor="conteudoSuave">
        {agrupar ? "Os horários valem para todos os serviços deste grupo." : "Os horários valem para todos os seus serviços."}
      </Texto>
      <EditorHorarios key={JSON.stringify(atividade.periodos)} atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DA_AGENDA} pendente={pendente} aoMudarPendencia={aoMudarHorarios} sempreEditando />
      <Botao rotulo="Concluir" aparencia="secundario" onPress={concluir} />
    </View>
  );
}

/* ---------- Gerenciar grupos (as atividades da agenda): ver, criar, renomear e remover o vazio ---------- */

type EdicaoGrupo = { tipo: "criar" } | { tipo: "renomear"; atividadeId: string } | null;

function GerenciarGrupos({ agenda, aplicar, pendente, aoFechar, aoConfigurarHorarios }: PropsAgenda & { aoFechar: () => void; aoConfigurarHorarios: (atividadeId: string) => void }) {
  const [edicao, setEdicao] = useState<EdicaoGrupo>(null);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [criadoId, setCriadoId] = useState<string | null>(null);
  const semEspaco = motivoParaNaoCriarGrupo(agenda);
  const original = edicao?.tipo === "renomear" ? (agenda.atividades.find((atividade) => atividade.id === edicao.atividadeId)?.nome ?? "") : "";
  const digitado = edicao !== null && nome.trim() !== original;

  function abrir(nova: EdicaoGrupo, inicial = "") {
    setEdicao(nova);
    setNome(inicial);
    setErro(null);
  }

  async function salvar() {
    if (!edicao) return;
    const lido = nomeAtividadeAgendaSchema.safeParse(nome);
    if (!lido.success) return setErro(lido.error.issues[0]?.message.replace("à atividade", "ao grupo") ?? "Nome inválido.");
    if (nomeDeGrupoRepetido(agenda, lido.data, edicao.tipo === "renomear" ? edicao.atividadeId : null)) return setErro("Já existe um grupo com esse nome.");
    if (edicao.tipo === "renomear") {
      if (await aplicar(editarAtividade(edicao.atividadeId, { nome: lido.data }).then(traduzirErro), { sucesso: "Grupo renomeado", chave: "grupo-salvar" })) abrir(null);
      return;
    }
    const antes = new Set(agenda.atividades.map((atividade) => atividade.id));
    const nova = await aplicar(criarAtividade(lido.data).then(traduzirErro), { sucesso: "Grupo criado", chave: "grupo-salvar" });
    if (nova) {
      setCriadoId(nova.atividades.find((atividade) => !antes.has(atividade.id))?.id ?? null);
      abrir(null);
    }
  }

  function remover(atividade: AtividadeDaAgenda) {
    Alert.alert(`Remover o grupo ${atividade.nome}?`, "O grupo está vazio. Os horários dele também deixam de existir.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Remover grupo", style: "destructive", onPress: () => void aplicar(removerAtividade(atividade.id).then(traduzirErro), { sucesso: "Grupo removido", chave: `grupo-remover-${atividade.id}` }) },
    ]);
  }

  function voltar() {
    if (!digitado) return aoFechar();
    Alert.alert("Descartar o nome digitado?", "O grupo ainda não foi salvo.", [
      { text: "Continuar editando", style: "cancel" },
      { text: "Descartar", style: "destructive", onPress: aoFechar },
    ]);
  }

  const campo = (
    <View style={estilos.grupo}>
      <CampoTexto
        rotulo="Nome do grupo"
        autoFocus
        maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
        value={nome}
        erro={erro}
        onChangeText={(valor) => {
          setNome(valor);
          setErro(null);
        }}
        onSubmitEditing={() => void salvar()}
      />
      {edicao?.tipo === "criar" && (
        <Texto variante="pequeno" cor="conteudoSuave">
          O grupo começa sem horários e com o agendamento desligado. Depois, configure em “Horários”.
        </Texto>
      )}
      <View style={estilos.acoes}>
        <Botao rotulo={edicao?.tipo === "renomear" ? "Salvar" : "Criar grupo"} compacto carregando={pendente === "grupo-salvar"} disabled={pendente !== null} onPress={() => void salvar()} />
        <Botao rotulo="Cancelar" aparencia="discreto" compacto onPress={() => abrir(null)} />
      </View>
    </View>
  );

  return (
    <View style={estilos.formulario}>
      <CabecalhoTela titulo="Gerenciar grupos" subtitulo="Cada grupo tem os próprios horários" aoVoltar={voltar} />
      <View style={estilos.lista}>
        {agenda.atividades.map((atividade, indice) => {
          const livre = atividade.origem === "livre";
          const n = atividade.servicosOferecidos.length;
          if (edicao?.tipo === "renomear" && edicao.atividadeId === atividade.id) {
            return (
              <View key={atividade.id} style={[estilos.linhaGrupo, indice > 0 && estilos.divisoria]}>
                {campo}
              </View>
            );
          }
          return (
            <View key={atividade.id} style={[estilos.linhaHorario, indice > 0 && estilos.divisoria]}>
              <View style={estilos.flex}>
                <View style={estilos.linhaNome}>
                  <Texto variante="corpoForte">{atividade.nome}</Texto>
                  {!livre && <Selo rotulo="Perfil profissional" />}
                </View>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {quantosServicos(n)}
                  {atividade.periodos.length === 0 ? " · sem horários" : !atividade.permiteAgendamento ? " · agendamento desligado" : ""}
                </Texto>
              </View>
              {criadoId === atividade.id && <Botao rotulo="Horários" aparencia="discreto" compacto onPress={() => aoConfigurarHorarios(atividade.id)} />}
              {livre && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Renomear ${atividade.nome}`} disabled={pendente !== null} hitSlop={4} onPress={() => abrir({ tipo: "renomear", atividadeId: atividade.id }, atividade.nome)} style={estilos.botaoIcone}>
                  <Icone nome="lapis" tamanho={18} />
                </Pressable>
              )}
              {motivoParaNaoRemover(atividade) === null && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Remover ${atividade.nome}`} disabled={pendente !== null} hitSlop={4} onPress={() => remover(atividade)} style={estilos.botaoIcone}>
                  <Icone nome="lixeira" tamanho={18} />
                </Pressable>
              )}
            </View>
          );
        })}
        {edicao?.tipo === "criar" && <View style={[estilos.linhaGrupo, agenda.atividades.length > 0 && estilos.divisoria]}>{campo}</View>}
      </View>
      {edicao?.tipo !== "criar" && (semEspaco ? <Texto cor="conteudoSuave">{semEspaco}</Texto> : <Botao rotulo="+ Novo grupo" aparencia="secundario" disabled={pendente !== null} onPress={() => abrir({ tipo: "criar" })} />)}
      <Texto variante="pequeno" cor="conteudoSuave">
        Só grupos sem serviços podem ser removidos: nenhum serviço é apagado junto com o grupo.
      </Texto>
    </View>
  );
}

const estilos = StyleSheet.create({
  coluna: { gap: Espaco.tres },
  flex: { flex: 1, minWidth: 0 },
  voltar: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  acoesTodos: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.um, justifyContent: "flex-end" },
  alternarGrupo: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  pressionado: { opacity: 0.6 },
  // A mesma seta para baixo, girada: recolhido aponta para o lado.
  setaRecolhida: { transform: [{ rotate: "-90deg" }] },
  cabecalhoSecao: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.dois },
  rotuloCategoria: { alignItems: "center", backgroundColor: Cores.superficieSuave, borderTopColor: Cores.borda, borderTopWidth: 1, flexDirection: "row", paddingLeft: Espaco.dois },
  secaoHorarios: { gap: Espaco.dois, marginTop: Espaco.tres },
  linhaGrupo: { padding: Espaco.tres },
  linhaHorario: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, padding: Espaco.tres },
  divisoria: { borderTopColor: Cores.borda, borderTopWidth: 1 },
  resumoHorarios: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, padding: Espaco.tres },
  resumoAlerta: { backgroundColor: "#FBF6E8", borderColor: "#DBCDA6" },
  pesquisa: {
    backgroundColor: Cores.superficie,
    borderColor: Cores.borda,
    borderRadius: Raio.compacto,
    borderWidth: 1,
    color: Cores.conteudo,
    fontSize: 16,
    minHeight: ALTURA_TOQUE,
    paddingHorizontal: Espaco.tres,
  },
  lista: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, overflow: "hidden" },
  cabecalho: { alignItems: "center", backgroundColor: Cores.superficieSuave, flexDirection: "row", gap: Espaco.dois, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  linhaNome: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  linha: { alignItems: "center", borderTopColor: Cores.borda, borderTopWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: 56, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  linhaInativa: { backgroundColor: Cores.superficieSuave },
  linhaVazia: { alignItems: "center", borderTopColor: Cores.borda, borderTopWidth: 1, flexDirection: "row", gap: Espaco.dois, padding: Espaco.tres },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  semResultado: { padding: Espaco.quatro, textAlign: "center" },
  formulario: { gap: Espaco.tres },
  grupo: { gap: Espaco.dois },
  descricao: { minHeight: 88, paddingVertical: Espaco.dois, textAlignVertical: "top" },
  acoes: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
});
