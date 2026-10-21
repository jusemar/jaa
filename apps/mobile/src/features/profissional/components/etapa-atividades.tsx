import { LIMITES_PERFIL_PROFISSIONAL, rotuloAntecedencia, rotuloIntervalo, rotuloPassoHorarios, textoJanelaAgendamento, type AgendaDoDono, type AtividadeDoPerfil, type CatalogoServicos, type ServicoCatalogo } from "@jaa/contratos";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { MenuAcoes } from "@/components/ui/menu-acoes";
import { Cartao, EstadoVazio, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { OPERACOES_DO_PERFIL, adicionarAtividade, removerAtividade, salvarEscolhasAtividade, salvarPermiteAgendamento } from "../lib/api-perfil-profissional";
import {
  ABAS_ATIVIDADE,
  ABA_DO_BLOCO,
  TEXTO_SITUACAO_AGENDAMENTO,
  resumoServicosAtivos,
  situacaoAgendamentoDaAtividade,
  situacaoComAlerta,
  type AbaAtividade,
  DIAS,
  FAIXA_PADRAO,
  alternarId,
  alternarOpcao,
  atividadesParaAdicionar,
  copiarHorariosDoDia,
  destinosDaCopia,
  atributosSemEscolha,
  erroDoDia,
  gradeDosPeriodos,
  gradeTemErro,
  mascararHora,
  motivoConcluirBloqueado,
  orientacaoDoBloco,
  pendenciasDaAtividade,
  periodosDaGrade,
  proximaFaixa,
  resumoEscolhas,
  resumoHorarios,
  servicosDoCatalogo,
  type BlocoPendente,
  type FaixaHorario,
  type GradeSemanal,
  type PendenciasAtividade,
} from "../lib/apresentacao-perfil-profissional";
import { Divisoria, Escolha, GrupoEscolhas, LinhaInterruptor, type Aplicar, type AplicarMutacao, type AtividadeOperavel, type OperacoesAtividade, type PropsEtapa } from "./pecas";
import { ServicosOferecidos } from "./servicos-oferecidos";
import { PesquisaAtividade } from "./pesquisa-atividade";

/**
 * ATIVIDADES do perfil (até 3) — mesmas regras da Web. A atividade é escolhida PESQUISANDO no catálogo
 * oficial (`PesquisaAtividade`); especialidades são opcionais. Atividade com item OBRIGATÓRIO (o Veículo do
 * Entregador) tem a escolha feita ANTES de adicionar; ao editar, "Salvar" só libera com pelo menos uma
 * opção. Perfil antigo sem o item não é alterado sozinho: o cartão avisa o que falta.
 */
export function EtapaAtividades({
  perfil,
  aplicar,
  pendente,
  catalogo,
  aoMudarPendencias,
  revelarPendencia,
  aoRevelar,
  aoAbrirRegrasAgenda,
}: PropsEtapa & {
  catalogo: CatalogoServicos;
  aoMudarPendencias: (pendencias: PendenciasAtividade | null) => void;
  // Contador de pedidos para mostrar ONDE está a alteração não salva (0 = nenhum pedido).
  revelarPendencia: number;
  aoRevelar: (alvo: View) => void;
  // Leva às regras da Agenda (só quando a conta já tem a aba Agenda).
  aoAbrirRegrasAgenda?: (() => void) | undefined;
}) {
  const [aberta, setAberta] = useState<{ id: string; aba: AbaAtividade } | null>(null);
  const [pendencias, setPendencias] = useState<PendenciasAtividade | null>(null);
  const [escolhendo, setEscolhendo] = useState(false);
  const [preparando, setPreparando] = useState<{ servico: ServicoCatalogo; opcoes: string[] } | null>(null);
  const disponiveis = atividadesParaAdicionar(catalogo, perfil.atividades);
  const doCatalogo = new Map(servicosDoCatalogo(catalogo).map((servico) => [servico.id, servico]));
  const cheio = perfil.atividades.length >= LIMITES_PERFIL_PROFISSIONAL.maximoServicos;
  const atividadeAberta = aberta ? perfil.atividades.find((atividade) => atividade.id === aberta.id) : undefined;

  useEffect(() => aoMudarPendencias(atividadeAberta ? pendencias : null), [pendencias, atividadeAberta, aoMudarPendencias]);

  async function adicionar(servico: ServicoCatalogo, opcaoIds: string[] = []) {
    if (atributosSemEscolha(servico, opcaoIds).length > 0) {
      setPreparando({ servico, opcoes: opcaoIds });
      return;
    }
    const atualizado = await aplicar(adicionarAtividade(servico.id, opcaoIds), { sucesso: `${servico.nome} adicionado`, chave: `adicionar-${servico.id}` });
    if (!atualizado) return;
    setPreparando(null);
    setEscolhendo(false);
    // A atividade nova abre direto nos Serviços (o próximo passo natural).
    const nova = atualizado.atividades.find((atividade) => atividade.atividadeId === servico.id);
    if (nova) setAberta({ id: nova.id, aba: "servicos" });
  }

  // Detalhe de UMA atividade: a lista sai da frente (uma coisa de cada vez).
  if (atividadeAberta && aberta) {
    return (
      <EditorAtividade
        key={atividadeAberta.id}
        atividade={atividadeAberta}
        servico={doCatalogo.get(atividadeAberta.atividadeId)}
        perfilAtivo={perfil.ativo}
        agenda={perfil.agenda}
        abaInicial={aberta.aba}
        aplicar={aplicar}
        pendente={pendente}
        aoMudarPendencia={setPendencias}
        revelar={revelarPendencia}
        aoRevelar={aoRevelar}
        aoAbrirRegrasAgenda={aoAbrirRegrasAgenda}
        aoConcluir={() => {
          setPendencias(null);
          setAberta(null);
        }}
      />
    );
  }

  const novaAtividade = <Botao rotulo="Nova atividade" aparencia="secundario" compacto disabled={cheio || pendente !== null} onPress={() => setEscolhendo(true)} />;

  return (
    <Secao titulo="Atividades" descricao="Cada atividade tem seus serviços, seus horários de atendimento e decide se aceita agendamento." acoes={perfil.atividades.length > 0 && !escolhendo ? novaAtividade : undefined}>
      {escolhendo && preparando && (
        <Cartao style={estilos.cartao}>
          <Texto variante="corpoForte">{preparando.servico.nome}</Texto>
          {preparando.servico.atributos
            .filter((atributo) => atributo.obrigatorio)
            .map((atributo) => (
              <GrupoEscolhas key={atributo.id} titulo={atributo.nome} dica="Escolha pelo menos uma opção.">
                {atributo.opcoes.map((opcao) => (
                  <Escolha
                    key={opcao.id}
                    papel={atributo.tipoSelecao === "unica" ? "radio" : "checkbox"}
                    marcada={preparando.opcoes.includes(opcao.id)}
                    rotulo={opcao.nome}
                    aoAlternar={() => setPreparando({ servico: preparando.servico, opcoes: alternarOpcao(preparando.opcoes, opcao.id, atributo) })}
                  />
                ))}
              </GrupoEscolhas>
            ))}
          <View style={estilos.acoes}>
            <Botao
              rotulo={`Adicionar ${preparando.servico.nome}`}
              carregando={pendente === `adicionar-${preparando.servico.id}`}
              textoCarregando="Adicionando…"
              disabled={pendente !== null || atributosSemEscolha(preparando.servico, preparando.opcoes).length > 0}
              onPress={() => void adicionar(preparando.servico, preparando.opcoes)}
            />
            <Botao rotulo="Voltar" aparencia="discreto" disabled={pendente !== null} onPress={() => setPreparando(null)} />
          </View>
        </Cartao>
      )}

      {/* A PESQUISA no catálogo oficial (até 5 sugestões da API), aberta por "Nova atividade". */}
      {escolhendo && !preparando && disponiveis.length > 0 && <PesquisaAtividade catalogo={doCatalogo} pendente={pendente} aoEscolher={(servico) => void adicionar(servico)} aoCancelar={() => setEscolhendo(false)} />}

      {perfil.atividades.length === 0 && !escolhendo && <EstadoVazio titulo="Nenhuma atividade" descricao="Pesquise no catálogo do Jaaa o que você oferece: faxina, unhas, corte, elétrica…" acao={<Botao rotulo="Nova atividade" centralizado onPress={() => setEscolhendo(true)} />} />}

      {perfil.atividades.map((atividade) => (
        <CartaoAtividade key={atividade.id} atividade={atividade} servico={doCatalogo.get(atividade.atividadeId)} perfilAtivo={perfil.ativo} aplicar={aplicar} pendente={pendente} aoAbrir={(aba) => setAberta({ id: atividade.id, aba })} />
      ))}

      {cheio && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Você já tem {LIMITES_PERFIL_PROFISSIONAL.maximoServicos} atividades, o máximo nesta versão. Remova uma (no ⋯ dela) para adicionar outra.
        </Texto>
      )}
    </Secao>
  );
}

/** O que o agendamento desta atividade significa agora, numa linha (alerta quando ninguém consegue marcar). */
function LinhaSituacao({ atividade, perfilAtivo }: { atividade: AtividadeDoPerfil; perfilAtivo: boolean }) {
  const situacao = situacaoAgendamentoDaAtividade(atividade, perfilAtivo);
  const alerta = situacaoComAlerta(situacao);
  return (
    <View style={estilos.situacao}>
      {alerta ? <Icone nome="informacao" tamanho={14} cor="aviso" /> : situacao === "ligado" ? <Icone nome="check" tamanho={14} cor="marca" /> : null}
      <Texto variante="pequeno" cor={alerta ? "aviso" : "conteudoSuave"} style={estilos.flex}>
        {TEXTO_SITUACAO_AGENDAMENTO[situacao]}
      </Texto>
    </View>
  );
}

function IconeDaAtividade() {
  return (
    <View style={estilos.iconeAtividade}>
      <Icone nome="maleta" tamanho={24} cor="marca" />
    </View>
  );
}

function CartaoAtividade({
  atividade,
  servico,
  perfilAtivo,
  aplicar,
  pendente,
  aoAbrir,
}: {
  atividade: AtividadeDoPerfil;
  servico: ServicoCatalogo | undefined;
  perfilAtivo: boolean;
  aplicar: Aplicar;
  pendente: string | null;
  aoAbrir: (aba: AbaAtividade) => void;
}) {
  const escolhas = resumoEscolhas(atividade, servico);
  const horarios = resumoHorarios(atividade.periodos);
  // Perfil gravado antes de o item ser obrigatório: nada muda sozinho, a tela só avisa o que falta.
  const faltando = atributosSemEscolha(servico, atividade.opcaoIds);
  return (
    <Cartao style={estilos.cartaoLista}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Abrir ${atividade.nome}`} onPress={() => aoAbrir("servicos")} style={({ pressed }) => [estilos.topoCartao, pressed && estilos.apagado]}>
        <IconeDaAtividade />
        <View style={estilos.flex}>
          <Texto variante="subtitulo">{atividade.nome}</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {resumoServicosAtivos(atividade.servicosOferecidos)}
            {escolhas.length > 0 && ` · ${escolhas.join(", ")}`}
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
            {atividade.periodos.length === 0 ? "Sem horários de atendimento" : horarios[0]}
            {horarios.length > 1 && ` +${horarios.length - 1}`}
          </Texto>
        </View>
        <Icone nome="seta" tamanho={18} cor="conteudoSuave" />
      </Pressable>
      {faltando.map((atributo) => (
        <Selo key={atributo.id} rotulo={`Falta escolher: ${atributo.nome}`} tom="atencao" />
      ))}
      <View style={estilos.caixaAgendamento}>
        <LinhaInterruptor
          rotulo="Aceita agendamento"
          ligado={atividade.permiteAgendamento}
          desabilitado={pendente !== null}
          aoMudar={(ligado) =>
            void aplicar(salvarPermiteAgendamento(atividade.id, ligado), { sucesso: ligado ? `Agendamento ligado para ${atividade.nome}` : `Agendamento desligado para ${atividade.nome}`, chave: `agendamento-${atividade.id}` })
          }
        />
        <LinhaSituacao atividade={atividade} perfilAtivo={perfilAtivo} />
      </View>
      <View style={estilos.atalhos}>
        <View style={estilos.flex}>
          <Botao rotulo="Serviços" aparencia="secundario" compacto onPress={() => aoAbrir("servicos")} />
        </View>
        <View style={estilos.flex}>
          <Botao rotulo="Horários" aparencia="secundario" compacto onPress={() => aoAbrir("horarios")} />
        </View>
      </View>
    </Cartao>
  );
}

const mesmoConjunto = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * A PÁGINA de uma atividade (a mesma da Web): voltar, cabeçalho com "⋯ Remover", o cartão do
 * agendamento e as abas Serviços · Horários · Detalhes. Cada parte tem a SUA persistência — "Voltar"
 * não salva nada e fica bloqueado com alteração não salva. As abas ficam montadas (só a escolhida
 * aparece), então trocar de aba nunca perde um rascunho.
 */
function EditorAtividade({
  atividade,
  servico,
  perfilAtivo,
  agenda,
  abaInicial,
  aplicar,
  pendente,
  aoMudarPendencia,
  revelar,
  aoRevelar,
  aoAbrirRegrasAgenda,
  aoConcluir,
}: {
  atividade: AtividadeDoPerfil;
  servico: ServicoCatalogo | undefined;
  perfilAtivo: boolean;
  agenda: AgendaDoDono;
  abaInicial: AbaAtividade;
  aplicar: Aplicar;
  pendente: string | null;
  aoMudarPendencia: (pendencias: PendenciasAtividade | null) => void;
  revelar: number;
  aoRevelar: (alvo: View) => void;
  aoAbrirRegrasAgenda: (() => void) | undefined;
  aoConcluir: () => void;
}) {
  const [abaEscolhida, setAba] = useState<AbaAtividade>(abaInicial);
  const [especialidades, setEspecialidades] = useState(atividade.especialidadeIds);
  const [opcoes, setOpcoes] = useState(atividade.opcaoIds);
  const [horariosAlterados, setHorariosAlterados] = useState(false);
  const [servicosAlterados, setServicosAlterados] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);
  const escolhasAlteradas = !mesmoConjunto(especialidades, atividade.especialidadeIds) || !mesmoConjunto(opcoes, atividade.opcaoIds);
  const faltando = atributosSemEscolha(servico, opcoes);
  const temEscolhas = Boolean(servico && (servico.especialidades.length > 0 || servico.atributos.length > 0));
  const pendencias = useMemo(
    () => pendenciasDaAtividade(atividade.nome, { escolhas: escolhasAlteradas, servicos: servicosAlterados, horarios: horariosAlterados }),
    [atividade.nome, escolhasAlteradas, servicosAlterados, horariosAlterados],
  );
  const haPendencia = pendencias !== null;
  const chaveEscolhas = `escolhas-${atividade.id}`;
  // Depois de um "Continuar" barrado: o PRIMEIRO bloco pendente fica destacado até ser salvo ou descartado.
  const destacado: BlocoPendente | null = revelar > 0 ? (pendencias?.blocos[0] ?? null) : null;
  // O bloco destacado pode estar noutra aba: ela fica à frente enquanto o destaque durar.
  const aba = destacado ? ABA_DO_BLOCO[destacado] : abaEscolhida;
  const refOrientacao = useRef<View>(null);

  useEffect(() => aoMudarPendencia(pendencias), [pendencias, aoMudarPendencia]);
  // A cada pedido, leva até a orientação do bloco (efeito só de rolagem/foco; nada de estado).
  useEffect(() => {
    if (revelar === 0) return;
    const quadro = requestAnimationFrame(() => {
      if (refOrientacao.current) aoRevelar(refOrientacao.current);
    });
    return () => cancelAnimationFrame(quadro);
  }, [revelar, aoRevelar]);

  const bloco = (id: BlocoPendente, conteudo: ReactNode) => (
    <View style={[estilos.parte, destacado === id && estilos.parteDestacada]}>
      {conteudo}
      {destacado === id && (
        <View ref={refOrientacao} accessible accessibilityRole="alert" style={estilos.orientacao}>
          <Icone nome="informacao" tamanho={16} cor="aviso" />
          <Texto variante="corpoMedio" cor="aviso" style={estilos.flex}>
            {orientacaoDoBloco(id)}
          </Texto>
        </View>
      )}
    </View>
  );
  const painel = (id: AbaAtividade) => [estilos.painel, aba !== id && estilos.escondido];

  return (
    <View style={estilos.pagina}>
      <Pressable accessibilityRole="button" accessibilityLabel="Voltar às atividades" accessibilityState={{ disabled: haPendencia || pendente !== null }} disabled={haPendencia || pendente !== null} onPress={aoConcluir} style={({ pressed }) => [estilos.voltar, (pressed || haPendencia) && estilos.apagado]}>
        <Icone nome="voltar" tamanho={18} cor="conteudoSuave" />
        <Texto cor="conteudoSuave">Atividades</Texto>
      </Pressable>
      {pendencias && (
        <Texto variante="pequeno" cor="aviso">
          {motivoConcluirBloqueado(pendencias)}
        </Texto>
      )}

      <View style={estilos.titulo}>
        <IconeDaAtividade />
        <View style={estilos.flex}>
          <Texto variante="titulo" accessibilityRole="header">
            {atividade.nome}
          </Texto>
          {faltando.length > 0 && <Selo rotulo={`Falta escolher: ${faltando.map((atributo) => atributo.nome).join(", ")}`} tom="atencao" />}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Mais ações de ${atividade.nome}`} hitSlop={6} disabled={pendente !== null} onPress={() => setMenuAberto(true)} style={estilos.botaoIcone}>
          <Icone nome="maisAcoes" tamanho={22} cor="conteudoSuave" />
        </Pressable>
      </View>
      <MenuAcoes titulo={atividade.nome} aberto={menuAberto} aoFechar={() => setMenuAberto(false)} acoes={[{ rotulo: "Remover atividade", perigosa: true, icone: "lixeira", executar: () => setConfirmandoRemocao(true) }]} />

      {confirmandoRemocao && (
        <Cartao style={estilos.cartao} accessibilityLabel={`Remover ${atividade.nome}`}>
          <Texto variante="corpoForte">Remover {atividade.nome}?</Texto>
          <Texto cor="conteudoSuave">Saem juntos os serviços e os horários desta atividade, e você deixa de aparecer na busca por ela.</Texto>
          <View style={estilos.acoes}>
            <Botao
              rotulo={`Remover ${atividade.nome}`}
              aparencia="perigo"
              carregando={pendente === `remover-${atividade.id}`}
              textoCarregando="Removendo…"
              disabled={pendente !== null}
              onPress={() => void aplicar(removerAtividade(atividade.id), { sucesso: `${atividade.nome} removido`, chave: `remover-${atividade.id}` })}
            />
            <Botao rotulo="Cancelar" aparencia="discreto" onPress={() => setConfirmandoRemocao(false)} />
          </View>
        </Cartao>
      )}

      {/* "Permitir agendamento" NO CONTEXTO das regras que limitam o cliente. */}
      <Cartao style={estilos.cartao}>
        <LinhaInterruptor
          rotulo="Permitir agendamento"
          descricao="Clientes podem marcar horário nesta atividade pelo Jaaa, dentro dos horários de atendimento dela."
          ligado={atividade.permiteAgendamento}
          desabilitado={pendente !== null}
          aoMudar={(ligado) => void aplicar(salvarPermiteAgendamento(atividade.id, ligado), { sucesso: ligado ? "Agendamento ativado" : "Agendamento desativado", chave: `agendamento-${atividade.id}` })}
        />
        <LinhaSituacao atividade={atividade} perfilAtivo={perfilAtivo} />
        {atividade.permiteAgendamento && (
          <>
            <Divisoria />
            <Texto variante="pequeno" cor="conteudoSuave">
              Clientes marcam para {textoJanelaAgendamento(agenda.janelaMaximaDias)} · início {rotuloPassoHorarios(agenda.passoHorariosMinutos).toLowerCase()} · intervalo: {rotuloIntervalo(agenda.intervaloMinutos).toLowerCase()} · antecedência:{" "}
              {rotuloAntecedencia(agenda.antecedenciaMinimaMinutos).toLowerCase()}.
            </Texto>
            {aoAbrirRegrasAgenda && <Botao rotulo="Regras da agenda" aparencia="discreto" compacto onPress={aoAbrirRegrasAgenda} />}
          </>
        )}
      </Cartao>

      <View accessibilityRole="tablist" style={estilos.abas}>
        {ABAS_ATIVIDADE.map((item) => (
          <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: aba === item.id }} onPress={() => setAba(item.id)} style={[estilos.aba, aba === item.id && estilos.abaAtual]}>
            <Texto variante={aba === item.id ? "corpoForte" : "corpoMedio"} cor={aba === item.id ? "conteudo" : "conteudoSuave"}>
              {item.rotulo}
            </Texto>
          </Pressable>
        ))}
      </View>

      {/* Hierarquia da atividade: serviços oferecidos (do profissional) · horários · especialidades (catálogo). */}
      <View style={painel("servicos")}>{bloco("servicos", <ServicosOferecidos atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DO_PERFIL} pendente={pendente} aoMudarPendencia={setServicosAlterados} />)}</View>

      <View style={painel("horarios")}>
        {bloco("horarios", <EditorHorarios key={JSON.stringify(atividade.periodos)} atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DO_PERFIL} pendente={pendente} aoMudarPendencia={setHorariosAlterados} sempreEditando />)}
      </View>

      <View style={painel("detalhes")}>
        {temEscolhas && servico ? (
          bloco(
            "escolhas",
            <>
              <Texto cor="conteudoSuave">Do catálogo do Jaaa: ajudam clientes a encontrar você pelo que você faz de verdade.</Texto>
              {servico.especialidades.length > 0 && (
                <GrupoEscolhas titulo="Especialidades" dica="Opcional: marque só as que você atende.">
                  {servico.especialidades.map((especialidade) => (
                    <Escolha key={especialidade.id} papel="checkbox" marcada={especialidades.includes(especialidade.id)} rotulo={especialidade.nome} aoAlternar={() => setEspecialidades((atual) => alternarId(atual, especialidade.id))} />
                  ))}
                </GrupoEscolhas>
              )}
              {servico.atributos.map((atributo) => (
                <GrupoEscolhas key={atributo.id} titulo={atributo.nome} dica={atributo.obrigatorio ? "Escolha pelo menos uma opção." : undefined}>
                  {atributo.opcoes.map((opcao) => (
                    <Escolha
                      key={opcao.id}
                      papel={atributo.tipoSelecao === "unica" ? "radio" : "checkbox"}
                      marcada={opcoes.includes(opcao.id)}
                      rotulo={opcao.nome}
                      aoAlternar={() => setOpcoes((atual) => alternarOpcao(atual, opcao.id, atributo))}
                    />
                  ))}
                </GrupoEscolhas>
              ))}
              {faltando.length > 0 && (
                <Texto cor="aviso" accessibilityLiveRegion="polite">
                  Escolha pelo menos uma opção em {faltando.map((atributo) => atributo.nome).join(", ")} para salvar. Sem isso você não aparece em buscas por essa opção.
                </Texto>
              )}
              {escolhasAlteradas && (
                <View style={estilos.acoes}>
                  <Botao
                    rotulo="Salvar"
                    carregando={pendente === chaveEscolhas}
                    textoCarregando="Salvando…"
                    disabled={pendente !== null || faltando.length > 0}
                    onPress={() => void aplicar(salvarEscolhasAtividade(atividade.id, { especialidadeIds: especialidades, opcaoIds: opcoes }), { sucesso: "Atividade salva", chave: chaveEscolhas })}
                  />
                  <Botao
                    rotulo="Descartar"
                    aparencia="discreto"
                    disabled={pendente !== null}
                    onPress={() => {
                      setEspecialidades(atividade.especialidadeIds);
                      setOpcoes(atividade.opcaoIds);
                    }}
                  />
                </View>
              )}
            </>,
          )
        ) : (
          <Texto cor="conteudoSuave">Esta atividade não tem especialidades nem opções no catálogo do Jaaa.</Texto>
        )}
      </View>
    </View>
  );
}

/**
 * Horários DESTA atividade. Fechado: poucas linhas ("Seg–Sex · 08:00–18:00"). Em edição: um bloco por
 * dia, com a hora digitada como HH:MM (o fim aceita 24:00). Salvar só aparece quando há alteração. O
 * mesmo no Perfil Profissional e na Agenda: `operacoes` diz por qual porta gravar.
 */
export function EditorHorarios<R>({
  atividade,
  aplicar,
  operacoes,
  pendente,
  aoMudarPendencia,
  sempreEditando = false,
}: {
  atividade: AtividadeOperavel;
  aplicar: AplicarMutacao<R>;
  operacoes: OperacoesAtividade<R>;
  pendente: string | null;
  aoMudarPendencia: (pendente: boolean) => void;
  // Na aba Horários da atividade a grade já abre editável (é a página dela).
  sempreEditando?: boolean;
}) {
  const [editandoEscolhido, setEditando] = useState(false);
  const editando = sempreEditando || editandoEscolhido;
  const [grade, setGrade] = useState<GradeSemanal>(() => gradeDosPeriodos(atividade.periodos));
  const alterado = JSON.stringify(periodosDaGrade(grade)) !== JSON.stringify(periodosDaGrade(gradeDosPeriodos(atividade.periodos)));
  const chave = `horarios-${atividade.id}`;
  // "Copiar horários": de qual dia e para quais (null = fechado). Só muda o rascunho.
  const [copiando, setCopiando] = useState<{ origem: number; destinos: number[] } | null>(null);
  const aplicarCopia = () => {
    if (!copiando) return;
    setGrade((atual) => copiarHorariosDoDia(atual, copiando.origem, copiando.destinos));
    setCopiando(null);
  };

  useEffect(() => aoMudarPendencia(alterado), [alterado, aoMudarPendencia]);

  const mudarDia = (dia: number, faixas: FaixaHorario[]) => setGrade((atual) => ({ ...atual, [dia]: faixas }));

  async function salvar() {
    if (await aplicar(operacoes.salvarHorarios(atividade.id, { periodos: periodosDaGrade(grade) }), { sucesso: "Horários salvos", chave })) setEditando(false);
  }

  if (!editando) {
    return (
      <View style={estilos.bloco}>
        <Texto variante="corpoForte">Horários de atendimento</Texto>
        {resumoHorarios(atividade.periodos).map((linha) => (
          <Texto key={linha} cor="conteudoSuave">
            {linha}
          </Texto>
        ))}
        <Botao rotulo="Editar horários" aparencia="secundario" compacto disabled={pendente !== null} onPress={() => setEditando(true)} />
      </View>
    );
  }

  return (
    <View style={estilos.bloco}>
      <View style={estilos.tituloHorarios}>
        <Texto variante="corpoForte" style={estilos.flex}>
          Horários de atendimento
        </Texto>
        {!copiando && <Botao rotulo="Copiar horários" aparencia="secundario" compacto onPress={() => setCopiando({ origem: origemSugerida(grade), destinos: [] })} />}
      </View>
      {copiando && <CopiarHorarios grade={grade} copiando={copiando} aoMudar={setCopiando} aoCancelar={() => setCopiando(null)} aoAplicar={aplicarCopia} />}
      {DIAS.map(({ dia, rotulo }) => {
        const faixas = grade[dia] ?? [];
        const erro = erroDoDia(dia, faixas);
        const proxima = proximaFaixa(faixas);
        return (
          <View key={dia} style={estilos.dia}>
            <View style={estilos.cabecalhoDia}>
              <Switch value={faixas.length > 0} onValueChange={(ligado) => mudarDia(dia, ligado ? [FAIXA_PADRAO] : [])} trackColor={{ true: Cores.marca, false: Cores.borda }} thumbColor={Cores.superficie} accessibilityLabel={`Atende ${rotulo}`} />
              <Texto variante="corpoMedio" style={estilos.flex}>
                {rotulo}
              </Texto>
              {faixas.length === 0 && <Texto cor="conteudoSuave">Fechado</Texto>}
              {faixas.length > 0 && proxima && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Adicionar horário em ${rotulo}`} hitSlop={6} onPress={() => mudarDia(dia, [...faixas, proxima])} style={estilos.botaoIcone}>
                  <Icone nome="mais" tamanho={20} cor="marca" />
                </Pressable>
              )}
            </View>
            {faixas.map((faixa, indice) => (
              <View key={indice} style={estilos.faixa}>
                <CampoHora rotulo={`${rotulo}, início do horário ${indice + 1}`} valor={faixa.inicio} comErro={erro !== null} aoMudar={(inicio) => mudarDia(dia, faixas.map((item, i) => (i === indice ? { ...item, inicio } : item)))} />
                <Texto cor="conteudoSuave">–</Texto>
                <CampoHora rotulo={`${rotulo}, fim do horário ${indice + 1}`} valor={faixa.fim} comErro={erro !== null} aoMudar={(fim) => mudarDia(dia, faixas.map((item, i) => (i === indice ? { ...item, fim } : item)))} />
                <Pressable accessibilityRole="button" accessibilityLabel={`Remover horário ${indice + 1} de ${rotulo}`} hitSlop={6} onPress={() => mudarDia(dia, faixas.filter((_, i) => i !== indice))} style={estilos.botaoIcone}>
                  <Icone nome="lixeira" tamanho={18} />
                </Pressable>
              </View>
            ))}
            {erro && (
              <Texto variante="pequeno" cor="perigo" accessibilityRole="alert">
                {erro}
              </Texto>
            )}
          </View>
        );
      })}
      <Texto variante="pequeno" cor="conteudoSuave">
        Digite a hora como 08:00. Vai até a meia-noite? Termine em 24:00 e continue no dia seguinte.
      </Texto>
      {alterado ? (
        <View style={estilos.acoes}>
          <Botao rotulo="Salvar horários" carregando={pendente === chave} textoCarregando="Salvando…" disabled={pendente !== null || gradeTemErro(grade)} onPress={() => void salvar()} />
          <Botao
            rotulo="Descartar"
            aparencia="discreto"
            disabled={pendente !== null}
            onPress={() => {
              setGrade(gradeDosPeriodos(atividade.periodos));
              setCopiando(null);
              setEditando(false);
            }}
          />
        </View>
      ) : (
        <View style={estilos.acoes}>
          <View style={estilos.salvo}>
            <Icone nome="check" tamanho={16} cor="marca" />
            <Texto cor="marca">Horários salvos</Texto>
          </View>
          {!sempreEditando && <Botao rotulo="Fechar" aparencia="discreto" compacto onPress={() => setEditando(false)} />}
        </View>
      )}
    </View>
  );
}

// Dia sugerido como origem: o primeiro que já tem horário (copiar de um dia aberto é o caso comum).
function origemSugerida(grade: GradeSemanal): number {
  return DIAS.find(({ dia }) => (grade[dia] ?? []).length > 0)?.dia ?? 1;
}

/**
 * A ação ÚNICA de copiar: escolhe o dia de origem, marca os destinos e aplica — todos os períodos da
 * origem vão para cada destino (origem fechada fecha os destinos). Só mexe no rascunho; gravar
 * continua sendo "Salvar horários".
 */
function CopiarHorarios({
  grade,
  copiando,
  aoMudar,
  aoCancelar,
  aoAplicar,
}: {
  grade: GradeSemanal;
  copiando: { origem: number; destinos: number[] };
  aoMudar: (copiando: { origem: number; destinos: number[] }) => void;
  aoCancelar: () => void;
  aoAplicar: () => void;
}) {
  const { origem, destinos } = copiando;
  const faixas = grade[origem] ?? [];
  // Só copia um dia válido (o erro dele iria junto).
  const erroOrigem = erroDoDia(origem, faixas);
  const rotuloDia = (dia: number) => DIAS.find((item) => item.dia === dia)?.rotulo ?? "";
  return (
    <View style={estilos.copia} accessibilityLabel="Copiar horários">
      <GrupoEscolhas titulo="Copiar de" dica={faixas.length === 0 ? "Fechado" : faixas.map((faixa) => `${faixa.inicio}–${faixa.fim}`).join(", ")}>
        {DIAS.map(({ dia, rotulo }) => (
          <Escolha key={dia} papel="radio" marcada={origem === dia} rotulo={rotulo} aoAlternar={() => aoMudar({ origem: dia, destinos: [] })} />
        ))}
      </GrupoEscolhas>
      <GrupoEscolhas titulo="Para">
        {destinosDaCopia(origem).todos.map((destino) => (
          <Escolha
            key={destino}
            papel="checkbox"
            marcada={destinos.includes(destino)}
            rotulo={rotuloDia(destino)}
            aoAlternar={() => aoMudar({ origem, destinos: destinos.includes(destino) ? destinos.filter((item) => item !== destino) : [...destinos, destino] })}
          />
        ))}
      </GrupoEscolhas>
      {erroOrigem && (
        <Texto variante="pequeno" cor="perigo" accessibilityRole="alert">
          Corrija {rotuloDia(origem).toLowerCase()} antes de copiar: {erroOrigem.toLowerCase()}.
        </Texto>
      )}
      <View style={estilos.acoes}>
        <Botao rotulo="Dias úteis" aparencia="discreto" compacto onPress={() => aoMudar({ origem, destinos: destinosDaCopia(copiando.origem).diasUteis })} />
        <Botao rotulo="Todos os outros" aparencia="discreto" compacto onPress={() => aoMudar({ origem, destinos: destinosDaCopia(copiando.origem).todos })} />
      </View>
      <View style={estilos.acoes}>
        <Botao rotulo="Aplicar" compacto disabled={destinos.length === 0 || erroOrigem !== null} onPress={aoAplicar} />
        <Botao rotulo="Cancelar" aparencia="discreto" compacto onPress={aoCancelar} />
      </View>
    </View>
  );
}

function CampoHora({ rotulo, valor, comErro, aoMudar }: { rotulo: string; valor: string; comErro: boolean; aoMudar: (valor: string) => void }) {
  return (
    <TextInput
      accessibilityLabel={rotulo}
      value={valor}
      keyboardType="number-pad"
      maxLength={5}
      placeholder="00:00"
      placeholderTextColor="#A2AAAB"
      onChangeText={(texto) => aoMudar(mascararHora(texto))}
      style={[estilos.hora, comErro && estilos.horaComErro]}
    />
  );
}

const estilos = StyleSheet.create({
  pagina: { gap: Espaco.quatro },
  voltar: { alignItems: "center", alignSelf: "flex-start", flexDirection: "row", gap: Espaco.um, minHeight: ALTURA_TOQUE },
  iconeAtividade: { alignItems: "center", backgroundColor: Cores.marcaSuave, borderRadius: Raio.bloco, height: 48, justifyContent: "center", width: 48 },
  cartaoLista: { gap: Espaco.tres, padding: Espaco.cinco },
  topoCartao: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.tres },
  caixaAgendamento: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.um, padding: Espaco.tres },
  atalhos: { flexDirection: "row", gap: Espaco.dois },
  situacao: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.um },
  abas: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, flexDirection: "row", gap: Espaco.um, padding: Espaco.um },
  aba: { alignItems: "center", borderRadius: Raio.compacto, flex: 1, justifyContent: "center", minHeight: ALTURA_TOQUE },
  abaAtual: { backgroundColor: Cores.superficie },
  painel: { gap: Espaco.tres },
  escondido: { display: "none" },
  apagado: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  titulo: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  tituloHorarios: { alignItems: "center", alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  acoes: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  bloco: { alignItems: "flex-start", gap: Espaco.dois },
  dia: { alignSelf: "stretch", borderTopColor: Cores.borda, borderTopWidth: StyleSheet.hairlineWidth, gap: Espaco.dois, paddingVertical: Espaco.dois },
  cabecalhoDia: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE },
  faixa: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  hora: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, color: Cores.conteudo, fontSize: 16, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, textAlign: "center", width: 84 },
  horaComErro: { borderColor: Cores.perigo },
  salvo: { alignItems: "center", flexDirection: "row", gap: Espaco.um },
  copia: { alignSelf: "stretch", backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.dois, padding: Espaco.tres },
  // Bloco com alteração não salva depois de um "Continuar" barrado: borda e fundo de aviso (não só cor de texto).
  parte: { gap: Espaco.tres },
  parteDestacada: { backgroundColor: Cores.ouroSuave, borderColor: Cores.aviso, borderRadius: Raio.compacto, borderWidth: 2, gap: Espaco.dois, margin: -Espaco.dois, padding: Espaco.dois },
  orientacao: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.dois },
});
