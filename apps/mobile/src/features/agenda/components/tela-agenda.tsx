import { capacidadesDaEmpresaOperavel, dataLocalDoInstante, somarDias, type AgendaDaIdentidade, type AgendaDoDia, type ResumoMesAgenda } from "@jaa/contratos";
import { AgendaUnificada } from "@/features/equipe/components/telas-equipe";
import { FluxoAgendarEquipe } from "@/features/equipe/components/fluxo-agendar-equipe";
import { useAgendaAtualizada } from "../hooks/use-agenda-atualizada";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, EstadoVazio } from "@/components/ui/superficies";
import { Tela } from "@/components/ui/tela";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { Detalhe } from "@/features/agendamentos/components/area-agendamentos";
import { FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { mascararHora } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import { useAgendaDaIdentidade } from "../hooks/use-agenda-da-identidade";
import { adicionarBloqueio, ativarAgenda, buscarAgendaDoDia, buscarResumoDoMes, removerBloqueio } from "../lib/api-agenda";
import { chavePreferenciasServicos } from "../lib/preferencias-servicos";
import { ServicosDaAgenda } from "./servicos-da-agenda";
import { ListaAgenda } from "./lista-agenda";
import { ModalAgendamento } from "@/features/agendamentos/components/agendamento-na-conversa";
import { FilaDeEspera, FluxoEncaixe, FluxoImprevisto } from "@/features/atendimentos/components/ferramentas-do-dia";
import { AbasAgenda, LinhaAgendamento, TituloAgenda, VazioAgenda, estilosAgenda } from "./visual-agenda";
import { ConfiguracaoAgenda, RetornoDaAcao, type ConfiguracaoDaAgenda } from "./configuracao-agenda";
import { arrumarDia, mesDe, mesVizinho, textoBloqueio, tituloDoDia, type BloqueioDoDia } from "../lib/apresentacao-agenda";
import { CartaoAvisosNoCelular } from "@/features/push/components/avisos-no-celular";

type Modo = "dia" | "proximos" | "mes" | "anteriores";

// Visões da operação: o dia, os próximos, o mês e o histórico (anteriores) — como na Web.
const MODOS: readonly (readonly [Modo, string])[] = [
  ["dia", "Dia"],
  ["proximos", "Próximos"],
  ["mes", "Mês"],
  ["anteriores", "Histórico"],
];

export type SecaoAgenda = "agenda" | "fila" | "atividades" | ConfiguracaoDaAgenda;

// Navegação INTERNA da aba: a operação (Agenda), o que ela oferece (Serviços; id interno "atividades") e a configuração (como na Web).
export const SECOES_AGENDA: readonly { id: SecaoAgenda; rotulo: string }[] = [
  { id: "agenda", rotulo: "Agenda" },
  { id: "fila", rotulo: "Fila" },
  { id: "atividades", rotulo: "Serviços" },
  { id: "regras", rotulo: "Regras" },
  { id: "bloqueios", rotulo: "Bloqueios" },
  { id: "lembretes", rotulo: "Lembretes" },
];

/**
 * AGENDA no app — a agenda da identidade PESSOAL (com ou sem Perfil Profissional: uma só, pelas rotas
 * `/agenda/...`), a mesma da Web:
 * - Agenda: a operação, pensada para leitura rápida e toque: abre em HOJE, com os atendimentos em ordem
 *   e os bloqueios no meio deles. Tocar num atendimento abre o detalhe (histórico e as ações que o
 *   servidor permite) no próprio cartão;
 * - Serviços: o que a agenda oferece, com o serviço como item principal e a atividade como categoria (com os horários dela);
 * - Regras, Bloqueios e Lembretes: como a agenda recebe reservas (`ConfiguracaoAgenda`).
 * Desativada, tudo continua acessível (histórico, próximos, configuração) com o aviso e "Reativar Agenda".
 */
export function TelaAgenda({ secaoInicial = "agenda", recemAtivada = false }: { secaoInicial?: SecaoAgenda | undefined; recemAtivada?: boolean }) {
  const { ativa, pessoal } = useIdentidadeAtiva();
  const { agenda, erroCarga, retorno, pendente, aplicar, adotar } = useAgendaDaIdentidade();
  const [secao, setSecao] = useState<SecaoAgenda>(secaoInicial);
  const [modo, setModo] = useState<Modo>("dia");
  const [data, setData] = useState<string | null>(null);
  // "+ Agendar": o dono agenda um cliente (combinou direto com ele). Depois, o dia é relido.
  const [agendando, setAgendando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [encaixando, setEncaixando] = useState(false);
  const [imprevisto, setImprevisto] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  /*
   * Empresa com EQUIPE: a Agenda é UNIFICADA (os atendimentos dos profissionais pela empresa, por profissional, e os
   * diretos da agenda dela); a fila e o "Agendar cliente" são os da empresa (como na Web).
   */
  const equipe = ativa?.tipo === "empresarial" && capacidadesDaEmpresaOperavel(ativa.empresa).includes("equipe") ? { empresaId: ativa.empresa.id, empresaIdentidadeId: ativa.identidadeId } : null;
  const agendarCliente = equipe && agendando && (
    <FluxoAgendarEquipe
      empresaIdentidadeId={equipe.empresaIdentidadeId}
      quem={{ quem: "empresa", empresaId: equipe.empresaId }}
      euIdentidadeId={equipe.empresaIdentidadeId}
      aoFechar={() => {
        setAgendando(false);
        setVersao((atual) => atual + 1);
      }}
    />
  );

  if (agenda === undefined)
    return <Tela>{erroCarga ? <Aviso tom="erro">{erroCarga}</Aviso> : <Carregando texto="Carregando a agenda…" />}</Tela>;
  if (agenda === null && equipe) {
    // Empresa com equipe que ainda não ativou a agenda própria: os atendimentos da equipe continuam aqui.
    return (
      <Tela>
        <TituloAgenda>Agenda</TituloAgenda>
        <Texto cor="conteudoSuave">Gerencie os atendimentos da sua empresa.</Texto>
        <Botao rotulo="+ Agendar cliente" onPress={() => setAgendando(true)} />
        <AgendaUnificada key={versao} empresaId={equipe.empresaId} empresaIdentidadeId={equipe.empresaIdentidadeId} />
        <Aviso>Serviços, regras, bloqueios e lembretes da empresa aparecem aqui depois de ativar a Agenda.</Aviso>
        <Botao rotulo="Ativar Agenda" aparencia="secundario" carregando={pendente === "agenda-ativar"} onPress={() => void aplicar(ativarAgenda(), { sucesso: "Agenda ativada", chave: "agenda-ativar" })} />
        {agendarCliente}
      </Tela>
    );
  }
  if (agenda === null) {
    // Sem agenda (ex.: endereço antigo): o mesmo convite do Perfil, sem desvio.
    return (
      <Tela>
        <TituloAgenda>Agenda</TituloAgenda>
        <RetornoDaAcao retorno={retorno} />
        <EstadoVazio
          titulo="Agenda"
          descricao="Organize seus horários e receba agendamentos diretamente pelo Jaaa."
          acao={
            <Botao
              rotulo="Ativar Agenda"
              centralizado
              carregando={pendente === "agenda-ativar"}
              onPress={() => void aplicar(ativarAgenda(), { sucesso: "Agenda ativada", chave: "agenda-ativar" }).then((nova) => nova && setSecao("atividades"))}
            />
          }
        />
      </Tela>
    );
  }

  const props = { agenda, aplicar, pendente };
  return (
    <Tela>
      <View style={estilos.cabecalho}>
        <View style={estilos.flex}>
          <TituloAgenda>Agenda</TituloAgenda>
          <Texto cor="conteudoSuave">{equipe ? "Gerencie os atendimentos da sua empresa." : "Seus atendimentos, o que você oferece e como recebe reservas."}</Texto>
        </View>
      </View>
      {/* Com equipe: Encaixar e Imprevisto ficam na agenda unificada; aqui, só "Agendar cliente". */}
      {equipe && agenda.ativa ? (
        <View style={estilos.acoes}>
          <Botao rotulo="+ Agendar cliente" onPress={() => setAgendando(true)} />
        </View>
      ) : agenda.ativa ? (
        <View style={estilos.acoes}>
          <Botao rotulo="+ Agendar" onPress={() => setAgendando(true)} />
          <Botao rotulo="Encaixar" aparencia="secundario" onPress={() => setEncaixando(true)} />
          <Botao rotulo="Imprevisto" aparencia="discreto" onPress={() => setImprevisto(true)} />
        </View>
      ) : (
        <Cartao style={estilos.cartao} accessibilityRole="summary">
          <Texto variante="corpoForte">Agenda desativada</Texto>
          <Texto cor="conteudoSuave">Novos agendamentos não estão disponíveis.</Texto>
          <Botao
            rotulo="Reativar Agenda"
            aparencia="secundario"
            compacto
            carregando={pendente === "agenda-ativar"}
            disabled={pendente !== null}
            onPress={() => void aplicar(ativarAgenda(), { sucesso: "Agenda reativada", chave: "agenda-ativar" })}
          />
        </Cartao>
      )}
      <AbasAgenda rotulo="Seções da Agenda" opcoes={SECOES_AGENDA.map((item) => [item.id, item.rotulo] as const)} valor={secao} aoMudar={setSecao} />
      {secao !== "agenda" && <RetornoDaAcao retorno={retorno} />}
      {/* A fila é UMA por agenda: com equipe, a da empresa (profissional específico ou qualquer um). */}
      {secao === "fila" &&
        (equipe ? (
          <FilaDeEspera porta="equipe" empresaIdentidadeId={equipe.empresaIdentidadeId} euIdentidadeId={equipe.empresaIdentidadeId} aoAtender={() => setVersao((atual) => atual + 1)} />
        ) : (
          <FilaDeEspera porta="agenda" empresaIdentidadeId={null} euIdentidadeId={agenda.identidadeId} aoAtender={() => setVersao((atual) => atual + 1)} />
        ))}
      {encaixando && <FluxoEncaixe porta="agenda" empresaIdentidadeId={null} euIdentidadeId={agenda.identidadeId} aoFechar={() => setEncaixando(false)} aoCriar={() => setVersao((atual) => atual + 1)} />}
      {imprevisto && (
        <FluxoImprevisto
          porta="agenda"
          hoje={dataLocalDoInstante(new Date(), agenda.fusoHorario)}
          profissionais={[]}
          aoFechar={() => {
            setImprevisto(false);
            setVersao((atual) => atual + 1);
          }}
          aoAbrirAgendamento={(id) => {
            setImprevisto(false);
            setAberto(id);
          }}
        />
      )}
      {aberto && <ModalAgendamento papel="profissional" agendamentoId={aberto} aoFechar={() => setAberto(null)} />}
      {secao === "atividades" && (
        <ServicosDaAgenda
          {...props}
          erroAcao={retorno?.tom === "erro" ? retorno.texto : null}
          recemAtivada={recemAtivada}
          chavePreferencias={pessoal ? chavePreferenciasServicos(pessoal.identidadeId, agenda.identidadeId) : null}
        />
      )}
      {secao !== "agenda" && secao !== "fila" && secao !== "atividades" && <ConfiguracaoAgenda parte={secao} {...props} aoIrParaAtividades={() => setSecao("atividades")} />}
      {/* Quem tem agenda quer saber de agendamentos com o app fechado: o lugar certo para oferecer. */}
      <CartaoAvisosNoCelular />
      {agendarCliente}
      {agendando && ativa && !equipe && (
        <FluxoAgendar
          profissional={{ identidadeId: ativa.identidadeId, nomeExibicao: ativa.nomeExibicao, nomeUsuario: ativa.nomeUsuario }}
          cliente="escolher"
          aoAgendar={() => setVersao((atual) => atual + 1)}
          aoFechar={() => setAgendando(false)}
        />
      )}

      {secao === "agenda" && agenda.atividades.length === 0 && (
        <EstadoVazio
          titulo="Cadastre seu primeiro serviço"
          descricao="Informe nome, preço e duração. Os clientes agendam nos horários que você definir."
          acao={<Botao rotulo="Cadastrar serviço" centralizado onPress={() => setSecao("atividades")} />}
        />
      )}
      {secao === "agenda" && equipe && <AgendaUnificada key={versao} empresaId={equipe.empresaId} empresaIdentidadeId={equipe.empresaIdentidadeId} />}
      {secao === "agenda" && !equipe && <AbasAgenda rotulo="Como ver a agenda" opcoes={MODOS} valor={modo} aoMudar={setModo} />}

      {secao === "agenda" && !equipe && modo === "dia" && <VisaoDoDia key={versao} data={data} aoMudarData={setData} aoVerProximos={() => setModo("proximos")} aoMudarAgenda={adotar} />}
      {secao === "agenda" && !equipe && modo === "proximos" && <ListaAgenda key="proximos" situacao="proximos" />}
      {secao === "agenda" && !equipe && modo === "anteriores" && <ListaAgenda key="anteriores" situacao="anteriores" />}
      {secao === "agenda" && !equipe && modo === "mes" && (
        <VisaoDoMes
          dataInicial={data}
          aoAbrirDia={(dia) => {
            setData(dia);
            setModo("dia");
          }}
        />
      )}
    </Tela>
  );
}

function VisaoDoDia({
  data,
  aoMudarData,
  aoVerProximos,
  aoMudarAgenda,
}: {
  data: string | null;
  aoMudarData: (data: string) => void;
  aoVerProximos: () => void;
  // Bloqueio feito/removido aqui: a seção Bloqueios (mesma agenda) já mostra o novo estado.
  aoMudarAgenda: (agenda: AgendaDaIdentidade | null) => void;
}) {
  const [agenda, setAgenda] = useState<AgendaDoDia | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [bloqueando, setBloqueando] = useState(false);

  const carregar = useCallback(async () => {
    const resposta = await buscarAgendaDoDia(data ?? undefined);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setErro(null);
    setAgenda(resposta.dados);
  }, [data]);

  // Ao voltar para a aba (ex.: depois de configurar), o dia é relido.
  useFocusEffect(
    useCallback(() => {
      void Promise.resolve().then(carregar);
    }, [carregar]),
  );
  // A empresa (ou outra tela) mudou um atendimento desta agenda: o dia acompanha sem puxar para atualizar.
  useAgendaAtualizada(() => void carregar());

  function remover(bloqueio: BloqueioDoDia) {
    Alert.alert("Remover bloqueio?", textoBloqueio(bloqueio), [
      { text: "Voltar", style: "cancel" },
      {
        text: "Remover",
        style: "destructive",
        onPress: () =>
          void removerBloqueio(bloqueio.id).then((resposta) => {
            if (!resposta.ok) return Alert.alert("Não foi possível remover", resposta.mensagem);
            aoMudarAgenda(resposta.dados.agenda);
            void carregar();
          }),
      },
    ]);
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!agenda || (data && agenda.data !== data)) return <ActivityIndicator color={Cores.marca} />;

  const { diaInteiro, itens } = arrumarDia(agenda);
  const ehHoje = agenda.data === agenda.hoje;
  const titulo = tituloDoDia(agenda.data, agenda.hoje);

  return (
    <View style={estilos.bloco}>
      <View style={estilos.navegacaoDia}>
        <Pressable accessibilityRole="button" accessibilityLabel="Dia anterior" onPress={() => aoMudarData(somarDias(agenda.data, -1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="voltar" tamanho={22} cor="conteudo" />
        </Pressable>
        <Texto variante="subtitulo" style={estilos.tituloDia}>
          {titulo.charAt(0).toUpperCase() + titulo.slice(1)}
        </Texto>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo dia" onPress={() => aoMudarData(somarDias(agenda.data, 1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="seta" tamanho={22} cor="conteudo" />
        </Pressable>
      </View>
      <View style={estilos.acoes}>
        {!ehHoje && <Botao rotulo="Voltar para hoje" aparencia="discreto" compacto onPress={() => aoMudarData(agenda.hoje)} />}
        {!bloqueando && <Botao rotulo="Bloquear horário" aparencia="secundario" compacto onPress={() => setBloqueando(true)} />}
      </View>

      {bloqueando && (
        <FormularioBloqueio
          data={agenda.data}
          aoFechar={() => setBloqueando(false)}
          aoBloquear={(nova) => {
            aoMudarAgenda(nova);
            void carregar();
          }}
        />
      )}

      {diaInteiro.map((bloqueio) => (
        <Pressable key={bloqueio.id} accessibilityRole="button" accessibilityLabel={`Bloqueado: ${textoBloqueio(bloqueio)}. Tocar para remover.`} onPress={() => remover(bloqueio)} style={estilosAgenda.bloqueioDia}>
          <Texto variante="corpoMedio" cor="perigo" style={estilos.flex}>
            Bloqueado: {textoBloqueio(bloqueio)}
          </Texto>
          <Icone nome="lixeira" tamanho={18} cor="perigo" />
        </Pressable>
      ))}

      {agenda.agendamentos.length === 0 && diaInteiro.length === 0 && (
        <VazioAgenda
          titulo={ehHoje ? "Nenhum atendimento hoje" : "Nenhum atendimento neste dia"}
          texto="Quando um cliente marcar, o horário aparece aqui."
          // O dia seguinte já está na seta "›" logo acima: aqui, só o caminho para o que vem.
          acao={<Botao rotulo="Ver próximos atendimentos" aparencia="secundario" compacto onPress={aoVerProximos} />}
        />
      )}

      {itens.map((item) =>
        item.tipo === "agendamento" ? (
          <LinhaAgendamento key={item.agendamento.id} agendamento={item.agendamento} aberto={abertoId === item.agendamento.id} aoTocar={() => setAbertoId(abertoId === item.agendamento.id ? null : item.agendamento.id)}>
            <Detalhe papel="profissional" agendamentoId={item.agendamento.id} aoMudar={() => void carregar()} />
          </LinhaAgendamento>
        ) : (
          <Pressable key={item.bloqueio.id} accessibilityRole="button" accessibilityLabel={`Bloqueado: ${textoBloqueio(item.bloqueio)}, ${item.bloqueio.horaInicio} a ${item.bloqueio.horaFim}. Tocar para remover.`} onPress={() => remover(item.bloqueio)} style={estilosAgenda.bloqueioDia}>
            <View style={estilos.hora}>
              <Texto variante="corpoForte" cor="perigo">
                {item.bloqueio.horaInicio}
              </Texto>
              <Texto variante="mini" cor="conteudoSuave">
                até {item.bloqueio.horaFim}
              </Texto>
            </View>
            <Texto variante="corpoMedio" cor="perigo" style={estilos.flex}>
              Bloqueado · {textoBloqueio(item.bloqueio)}
            </Texto>
            <Icone nome="lixeira" tamanho={18} cor="perigo" />
          </Pressable>
        ),
      )}
    </View>
  );
}

/** Bloqueio rápido NESTE dia (dia inteiro ou um horário). Férias e períodos longos: Configurar agenda. */
function FormularioBloqueio({ data, aoFechar, aoBloquear }: { data: string; aoFechar: () => void; aoBloquear: (agenda: AgendaDaIdentidade | null) => void }) {
  const [diaInteiro, setDiaInteiro] = useState(false);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function bloquear() {
    if (!diaInteiro && (inicio.length !== 5 || fim.length !== 5)) return setErro("Informe o início e o fim do horário (HH:MM).");
    setEnviando(true);
    const resposta = await adicionarBloqueio({ dataInicio: data, ...(diaInteiro ? {} : { horaInicio: inicio, horaFim: fim }), ...(motivo.trim() ? { motivo } : {}) });
    setEnviando(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoBloquear(resposta.dados.agenda);
    aoFechar();
  }

  return (
    <Cartao style={estilos.cartao}>
      <View style={estilos.acoes} accessibilityRole="radiogroup" accessibilityLabel="O que bloquear">
        {(
          [
            [false, "Só um horário"],
            [true, "Dia inteiro"],
          ] as const
        ).map(([valor, rotulo]) => (
          <Pressable key={rotulo} accessibilityRole="radio" accessibilityState={{ checked: diaInteiro === valor }} onPress={() => setDiaInteiro(valor)} style={[estilos.modo, diaInteiro === valor && estilos.modoAtual]}>
            <Texto variante="corpoMedio" cor={diaInteiro === valor ? "marca" : "conteudoSuave"}>
              {rotulo}
            </Texto>
          </Pressable>
        ))}
      </View>
      {!diaInteiro && (
        <View style={estilos.dupla}>
          <View style={estilos.flex}>
            <CampoTexto rotulo="Das" placeholder="14:00" keyboardType="number-pad" maxLength={5} value={inicio} onChangeText={(texto) => setInicio(mascararHora(texto))} />
          </View>
          <View style={estilos.flex}>
            <CampoTexto rotulo="Até" placeholder="16:00" keyboardType="number-pad" maxLength={5} value={fim} onChangeText={(texto) => setFim(mascararHora(texto))} />
          </View>
        </View>
      )}
      <CampoTexto rotulo="Motivo (opcional, só você vê)" placeholder="Ex.: compromisso" maxLength={80} value={motivo} onChangeText={setMotivo} />
      {erro && (
        <Texto variante="pequeno" cor="perigo" accessibilityRole="alert">
          {erro}
        </Texto>
      )}
      <View style={estilos.acoes}>
        <Botao rotulo="Bloquear" carregando={enviando} textoCarregando="Salvando…" disabled={enviando} onPress={() => void bloquear()} />
        <Botao rotulo="Cancelar" aparencia="discreto" disabled={enviando} onPress={aoFechar} />
      </View>
    </Cartao>
  );
}

function VisaoDoMes({ dataInicial, aoAbrirDia }: { dataInicial: string | null; aoAbrirDia: (data: string) => void }) {
  const [mes, setMes] = useState<string | null>(dataInicial ? mesDe(dataInicial) : null);
  const [resumo, setResumo] = useState<ResumoMesAgenda | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      // Sem mês escolhido: o mês de HOJE no fuso do profissional (o servidor sabe qual é).
      let alvo = mes;
      if (!alvo) {
        const hoje = await buscarAgendaDoDia();
        if (!hoje.ok) {
          if (ativo) setErro(hoje.mensagem);
          return;
        }
        alvo = mesDe(hoje.dados.hoje);
      }
      const resposta = await buscarResumoDoMes(alvo);
      if (!ativo) return;
      if (resposta.ok) {
        setErro(null);
        setResumo(resposta.dados);
        if (!mes) setMes(alvo);
      } else setErro(resposta.mensagem);
    })();
    return () => {
      ativo = false;
    };
  }, [mes]);

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!resumo || (mes && resumo.mes !== mes)) return <ActivityIndicator color={Cores.marca} />;
  const porDia = new Map(resumo.dias.map((dia) => [dia.data, dia]));
  const [ano, numero] = [Number(resumo.mes.slice(0, 4)), Number(resumo.mes.slice(5, 7))];

  return (
    <View style={estilos.bloco}>
      <View style={estilos.navegacaoDia}>
        <Pressable accessibilityRole="button" accessibilityLabel="Mês anterior" onPress={() => setMes(mesVizinho(resumo.mes, -1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="voltar" tamanho={22} cor="conteudo" />
        </Pressable>
        <Texto variante="subtitulo" style={estilos.tituloDia}>
          {rotuloMes({ ano, mes: numero })}
        </Texto>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo mês" onPress={() => setMes(mesVizinho(resumo.mes, 1))} hitSlop={6} style={estilos.botaoIcone}>
          <Icone nome="seta" tamanho={22} cor="conteudo" />
        </Pressable>
      </View>
      <View style={estilos.semana}>
        {["D", "S", "T", "Q", "Q", "S", "S"].map((letra, posicao) => (
          <Texto key={posicao} variante="pequeno" cor="conteudoSuave" style={estilos.celulaCabecalho}>
            {letra}
          </Texto>
        ))}
      </View>
      {semanasDoMes({ ano, mes: numero }).map((semana, linha) => (
        <View key={linha} style={estilos.semana}>
          {semana.map((data, posicao) => {
            if (!data) return <View key={posicao} style={estilos.celula} />;
            const dia = porDia.get(data);
            const quantos = dia?.agendamentos ?? 0;
            const bloqueado = dia?.bloqueio === "dia";
            return (
              <Pressable
                key={data}
                accessibilityRole="button"
                accessibilityLabel={`${Number(data.slice(8, 10))}${quantos > 0 ? `, ${quantos} ${quantos === 1 ? "atendimento" : "atendimentos"}` : ""}${bloqueado ? ", bloqueado" : dia?.bloqueio === "parcial" ? ", com bloqueio" : ""}`}
                onPress={() => aoAbrirDia(data)}
                style={[estilos.celula, estilos.diaMes, data === resumo.hoje && estilos.hoje, bloqueado && estilos.diaBloqueado]}
              >
                <Texto variante={quantos > 0 ? "corpoForte" : "corpo"} cor={bloqueado ? "conteudoSuave" : "conteudo"} style={bloqueado ? estilos.riscado : undefined}>
                  {Number(data.slice(8, 10))}
                </Texto>
                {quantos > 0 ? (
                  <View style={estilos.contagem}>
                    <Texto variante="miniForte" cor="marcaConteudo">
                      {quantos}
                    </Texto>
                  </View>
                ) : dia?.bloqueio === "parcial" ? (
                  <View style={estilos.pontoBloqueio} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <Texto variante="pequeno" cor="conteudoSuave">
        Número = atendimentos marcados. Riscado = dia bloqueado; ponto = bloqueio de horário. Toque num dia para ver.
      </Texto>
    </View>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cabecalho: { flexDirection: "row", gap: Espaco.dois },
  modos: { flexDirection: "row", gap: Espaco.dois },
  // Seções da aba (Agenda · Regras · Bloqueios · Lembretes): sublinhado, para não competir com os modos Dia/Próximos/Mês.
  secoes: { borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth },
  secao: { borderBottomColor: "transparent", borderBottomWidth: 2, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  secaoAtual: { borderBottomColor: Cores.marca },
  modo: { alignItems: "center", borderColor: Cores.borda, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.quatro },
  modoAtual: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  bloco: { gap: Espaco.tres },
  navegacaoDia: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  tituloDia: { flex: 1, textAlign: "center" },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  acoes: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  faixaBloqueio: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.aviso, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  cartao: { gap: Espaco.tres, padding: Espaco.tres },
  apagado: { opacity: 0.6 },
  linhaAgendamento: { alignItems: "center", flexDirection: "row", gap: Espaco.tres },
  hora: { width: 56 },
  linhaBloqueio: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderStyle: "dashed", borderWidth: 1, flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE, padding: Espaco.tres },
  dupla: { flexDirection: "row", gap: Espaco.tres },
  semana: { flexDirection: "row" },
  celulaCabecalho: { flex: 1, textAlign: "center" },
  celula: { flex: 1 },
  diaMes: { alignItems: "center", borderColor: "transparent", borderRadius: Raio.compacto, borderWidth: 1, gap: 2, justifyContent: "center", minHeight: 52 },
  hoje: { borderColor: Cores.marca },
  diaBloqueado: { backgroundColor: Cores.superficie },
  riscado: { textDecorationLine: "line-through" },
  contagem: { alignItems: "center", backgroundColor: Cores.marca, borderRadius: 999, minWidth: 18, paddingHorizontal: 4 },
  pontoBloqueio: { backgroundColor: Cores.aviso, borderRadius: 3, height: 6, width: 6 },
});
