import { AVISO_ENCAIXE_COM_RISCO, formatarDuracaoMinutos, rotuloData, somarDias, type AnaliseEncaixe, type Agendamento, type EntradaFila, type MinhaEntradaFila } from "@jaa/contratos";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, AppState, Modal, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, EstadoVazio } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { buscarAgenda } from "@/features/agenda/lib/api-agenda";
import { EscolherCliente } from "@/features/agendar/components/escolher-cliente";
import { IdentificarCliente, type ClienteExternoEscolhido } from "@/features/agendar/components/identificar-cliente";
import type { ClienteDoAgendar } from "@/features/agendar/lib/fluxo-agendar";
import { buscarEquipePublica } from "@/features/equipe/lib/api-equipe";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { gerarIdCliente } from "@/lib/id-cliente";
import { adicionarNaFila, analisarEncaixe, atenderDaFila, chamarProximo, minhasFilas, painelDaFila, pularDaFila, registrarEncaixe, registrarImprevisto, sairDaFila, trocarMinhaFila, trocarNaFila, type Porta } from "../lib/api-atendimentos";
import { ROTULO_SITUACAO_FILA_ESPERA, horaValida } from "../lib/apresentacao-atendimento";

/** O que pode ser marcado na hora: as ofertas vigentes da empresa, ou os serviços da própria agenda. */
type OpcaoDoDia = { id: string; servicoId: string; nome: string; profissional: string | null; vinculoId: string | null; precoCentavos: number; duracaoMinutos: number };

async function carregarOpcoes(empresaIdentidadeId: string | null): Promise<OpcaoDoDia[]> {
  if (empresaIdentidadeId) {
    const resposta = await buscarEquipePublica(empresaIdentidadeId);
    if (!resposta.ok) return [];
    return resposta.dados.servicos.flatMap((servico) =>
      servico.ofertas.map((oferta) => ({ id: oferta.id, servicoId: oferta.servicoId, nome: oferta.nome, profissional: oferta.profissional.nomeExibicao, vinculoId: oferta.vinculoId, precoCentavos: oferta.precoCentavos, duracaoMinutos: oferta.duracaoMinutos })),
    );
  }
  const resposta = await buscarAgenda();
  if (!resposta.ok) return [];
  return (resposta.dados.agenda?.atividades ?? []).flatMap((atividade) =>
    atividade.servicosOferecidos.filter((servico) => servico.ativo).map((servico) => ({ id: servico.id, servicoId: servico.id, nome: servico.nome, profissional: null, vinculoId: null, precoCentavos: servico.precoCentavos, duracaoMinutos: servico.duracaoMinutos })),
  );
}

function useOpcoesDoDia(empresaIdentidadeId: string | null) {
  const [opcoes, setOpcoes] = useState<OpcaoDoDia[] | null>(null);
  useEffect(() => {
    let ativo = true;
    void carregarOpcoes(empresaIdentidadeId).then((lista) => {
      if (ativo) setOpcoes(lista);
    });
    return () => {
      ativo = false;
    };
  }, [empresaIdentidadeId]);
  return opcoes;
}

function FolhaCheia({ titulo, aoFechar, aoVoltar, children }: { titulo: string; aoFechar: () => void; aoVoltar?: (() => void) | null | undefined; children: ReactNode }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" onRequestClose={aoVoltar ?? aoFechar} statusBarTranslucent>
      <View style={[estilos.folha, { paddingTop: top, paddingBottom: bottom }]}>
        <View style={estilos.topo}>
          {aoVoltar && (
            <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={aoVoltar} hitSlop={6} style={estilos.botaoTopo}>
              <Icone nome="voltar" tamanho={20} />
            </Pressable>
          )}
          <Texto variante="subtitulo" style={estilos.flex}>
            {titulo}
          </Texto>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} hitSlop={6} style={estilos.botaoTopo}>
            <Icone nome="fechar" tamanho={20} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={estilos.corpo} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

function ListaDeOpcoes({ opcoes, aoEscolher }: { opcoes: OpcaoDoDia[] | null; aoEscolher: (opcao: OpcaoDoDia) => void }) {
  if (!opcoes) return <Carregando />;
  if (opcoes.length === 0) return <Texto cor="conteudoSuave">Nenhum serviço disponível.</Texto>;
  return (
    <View style={estilos.coluna}>
      {opcoes.map((opcao) => (
        <Pressable key={opcao.id} accessibilityRole="button" onPress={() => aoEscolher(opcao)} style={estilos.opcao}>
          <Texto style={estilos.flex}>
            {opcao.nome}
            {opcao.profissional ? ` com ${opcao.profissional}` : ""}
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {formatarPrecoCentavos(opcao.precoCentavos)} · {formatarDuracaoMinutos(opcao.duracaoMinutos)}
          </Texto>
        </Pressable>
      ))}
    </View>
  );
}

/** ENCAIXAR agora (a mesma regra da Web): cliente → serviço → o Jaaa diz se cabe; quem administra decide o risco. */
export function FluxoEncaixe({ porta, empresaIdentidadeId, euIdentidadeId, aoFechar, aoCriar }: { porta: Porta; empresaIdentidadeId: string | null; euIdentidadeId: string; aoFechar: () => void; aoCriar: () => void }) {
  const opcoes = useOpcoesDoDia(empresaIdentidadeId);
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(null);
  // Cliente SEM conta (só nome e telefone): quem chegou sem hora marcada nem sempre tem Jaaa.
  const [clienteExterno, setClienteExterno] = useState<ClienteExternoEscolhido | null>(null);
  const [opcao, setOpcao] = useState<OpcaoDoDia | null>(null);
  const [analise, setAnalise] = useState<AnaliseEncaixe | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [idCliente] = useState(gerarIdCliente);

  useEffect(() => {
    if (!opcao) return;
    let ativo = true;
    void analisarEncaixe(porta, opcao.id).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setAnalise(resposta.dados);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [porta, opcao]);

  async function confirmar(aceitarRisco: boolean) {
    if (!cliente || !opcao) return;
    setOcupado(true);
    setErro(null);
    const quem = clienteExterno ? { clienteExterno: { nome: clienteExterno.nome, ...(clienteExterno.telefone ? { telefone: clienteExterno.telefone } : {}) } } : { clienteIdentidadeId: cliente.identidadeId };
    const resposta = await registrarEncaixe(porta, { idCliente, ...quem, servicoId: opcao.id, ...(aceitarRisco ? { aceitarRisco } : {}) });
    setOcupado(false);
    if (resposta.ok) {
      aoCriar();
      return aoFechar();
    }
    setErro(resposta.mensagem);
    const nova = await analisarEncaixe(porta, opcao.id);
    if (nova.ok) setAnalise(nova.dados);
  }

  const voltar = opcao
    ? () => {
        setOpcao(null);
        setAnalise(null);
        setErro(null);
      }
    : cliente
      ? () => setCliente(null)
      : null;

  return (
    <FolhaCheia titulo="Encaixar agora" aoFechar={aoFechar} aoVoltar={voltar}>
      {!cliente && (
        <IdentificarCliente
          euIdentidadeId={euIdentidadeId}
          aoEscolher={(escolhido, externo) => {
            setCliente(escolhido);
            setClienteExterno(externo);
          }}
        />
      )}
      {cliente && !opcao && (
        <>
          <Texto>Para {cliente.nomeExibicao}</Texto>
          <ListaDeOpcoes opcoes={opcoes} aoEscolher={setOpcao} />
        </>
      )}
      {cliente && opcao && (
        <>
          <Texto>
            {opcao.nome}
            {opcao.profissional ? ` com ${opcao.profissional}` : ""} para {cliente.nomeExibicao}
            {analise ? ` · ${analise.hora}` : ""}
          </Texto>
          {!analise && !erro && <Carregando />}
          {analise?.situacao === "seguro" && <Texto cor="conteudoSuave">Cabe sem atrasar ninguém.</Texto>}
          {analise?.situacao === "risco" && (
            <Aviso tom="atencao">
              {AVISO_ENCAIXE_COM_RISCO}
              {analise.proximoCompromisso ? ` Próximo às ${analise.proximoCompromisso}.` : ""}
            </Aviso>
          )}
          {analise?.situacao === "conflito" && <Aviso tom="erro">Ocupado agora. Coloque na fila ou escolha outro profissional.</Aviso>}
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {analise && analise.situacao !== "conflito" && <Botao rotulo={analise.situacao === "risco" ? "Encaixar mesmo assim" : "Confirmar encaixe"} carregando={ocupado} onPress={() => void confirmar(analise.situacao === "risco")} />}
        </>
      )}
    </FolhaCheia>
  );
}

/** FILA DE ESPERA de quem administra: chamar o próximo, pular, atender e pôr alguém que chegou. */
export function FilaDeEspera({ porta, empresaIdentidadeId, euIdentidadeId, aoAtender }: { porta: Porta; empresaIdentidadeId: string | null; euIdentidadeId: string; aoAtender: () => void }) {
  const [itens, setItens] = useState<EntradaFila[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const [atendendo, setAtendendo] = useState<EntradaFila | null>(null);
  const opcoes = useOpcoesDoDia(empresaIdentidadeId);

  const buscar = useCallback(() => painelDaFila(porta), [porta]);

  useEffect(() => {
    let ativo = true;
    const ler = () =>
      void buscar().then((resposta) => {
        if (!ativo) return;
        if (resposta.ok) {
          setItens(resposta.dados.itens);
          setErro(null);
        } else setErro(resposta.mensagem);
      });
    ler();
    // A fila muda por quem está fora desta tela: relida enquanto ela está aberta E à vista (como na Web).
    const relogio = setInterval(() => {
      if (AppState.currentState === "active") ler();
    }, 30_000);
    return () => {
      ativo = false;
      clearInterval(relogio);
    };
  }, [buscar]);

  async function aplicar(promessa: ReturnType<typeof painelDaFila>) {
    setOcupado(true);
    const resposta = await promessa;
    setOcupado(false);
    if (!resposta.ok) return Alert.alert("Fila de espera", resposta.mensagem);
    setItens(resposta.dados.itens);
  }

  return (
    <View style={estilos.coluna}>
      <View style={estilos.linha}>
        <Botao rotulo="Chamar próximo" compacto disabled={ocupado} onPress={() => void aplicar(chamarProximo(porta))} />
        <Botao rotulo="Colocar na fila" aparencia="secundario" compacto onPress={() => setAdicionando(true)} />
      </View>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!itens && !erro && <Carregando />}
      {itens?.length === 0 && <EstadoVazio titulo="Ninguém esperando" descricao="Quem entrar na fila aparece aqui, na ordem de chegada." />}
      {itens?.map((item) => (
        <View key={item.id} style={estilos.entrada}>
          <Texto variante="corpoForte">
            {item.posicao}. {item.cliente.nomeExibicao}
          </Texto>
          <Texto cor="conteudoSuave">
            {item.servico.nome} · {item.profissionalDesejado ? `com ${item.profissionalDesejado.nomeExibicao}` : "qualquer profissional"}
            {item.situacao === "chamado" ? ` · ${ROTULO_SITUACAO_FILA_ESPERA.chamado}` : ""}
          </Texto>
          <View style={estilos.linha}>
            <Botao rotulo="Atender" aparencia="secundario" compacto disabled={ocupado} onPress={() => setAtendendo(item)} />
            <Botao rotulo="Pular" aparencia="discreto" compacto disabled={ocupado} onPress={() => void aplicar(pularDaFila(porta, item.id))} />
          </View>
        </View>
      ))}
      {adicionando && (
        <PorNaFila
          opcoes={opcoes}
          euIdentidadeId={euIdentidadeId}
          aoFechar={() => setAdicionando(false)}
          aoEnviar={async (cliente, opcao, flexivel) => {
            const resposta = await adicionarNaFila(porta, { clienteIdentidadeId: cliente.identidadeId, servicoId: opcao.servicoId, vinculoId: flexivel ? null : opcao.vinculoId });
            if (!resposta.ok) return resposta.mensagem;
            setItens(resposta.dados.itens);
            setAdicionando(false);
            return null;
          }}
        />
      )}
      {atendendo && (
        <AtenderDaFila
          porta={porta}
          entrada={atendendo}
          opcoes={opcoes}
          aoFechar={() => setAtendendo(null)}
          aoTrocar={(novos) => {
            setItens(novos);
            setAtendendo(null);
          }}
          aoAtender={() => {
            setItens((atual) => atual?.filter((item) => item.id !== atendendo.id) ?? null);
            setAtendendo(null);
            aoAtender();
          }}
        />
      )}
    </View>
  );
}

function PorNaFila({ opcoes, euIdentidadeId, aoFechar, aoEnviar }: { opcoes: OpcaoDoDia[] | null; euIdentidadeId: string; aoFechar: () => void; aoEnviar: (cliente: ClienteDoAgendar, opcao: OpcaoDoDia, flexivel: boolean) => Promise<string | null> }) {
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(null);
  const [flexivel, setFlexivel] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <FolhaCheia titulo="Colocar na fila" aoFechar={aoFechar} aoVoltar={cliente ? () => setCliente(null) : null}>
      {!cliente && <EscolherCliente euIdentidadeId={euIdentidadeId} aoEscolher={setCliente} />}
      {cliente && (
        <>
          {opcoes?.some((opcao) => opcao.vinculoId) && (
            <View style={estilos.alternar}>
              <Texto style={estilos.flex}>Pode ser qualquer profissional</Texto>
              <Switch value={flexivel} onValueChange={setFlexivel} />
            </View>
          )}
          <ListaDeOpcoes opcoes={opcoes} aoEscolher={(opcao) => void aoEnviar(cliente, opcao, flexivel).then(setErro)} />
          {erro && <Aviso tom="erro">{erro}</Aviso>}
        </>
      )}
    </FolhaCheia>
  );
}

function AtenderDaFila({ porta, entrada, opcoes, aoFechar, aoAtender, aoTrocar }: { porta: Porta; entrada: EntradaFila; opcoes: OpcaoDoDia[] | null; aoFechar: () => void; aoAtender: () => void; aoTrocar: (itens: EntradaFila[]) => void }) {
  const candidatas = (opcoes ?? []).filter((opcao) => opcao.servicoId === entrada.servico.id && (!entrada.profissionalDesejado || opcao.vinculoId === entrada.profissionalDesejado.vinculoId));
  const [idCliente] = useState(gerarIdCliente);
  const [risco, setRisco] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const outras = (opcoes ?? []).filter((opcao) => opcao.vinculoId && opcao.servicoId === entrada.servico.id && opcao.vinculoId !== entrada.profissionalDesejado?.vinculoId);

  async function trocar(vinculoId: string | null) {
    setOcupado(true);
    const resposta = await trocarNaFila(porta, entrada.id, vinculoId);
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoTrocar(resposta.dados.itens);
  }

  async function atender(vinculoId: string | null, aceitarRisco: boolean) {
    setOcupado(true);
    setErro(null);
    const resposta = await atenderDaFila(porta, entrada.id, { idCliente, ...(vinculoId ? { vinculoId } : {}), ...(aceitarRisco ? { aceitarRisco } : {}) });
    setOcupado(false);
    if (resposta.ok) return aoAtender();
    if (resposta.codigo === "ENCAIXE_COM_RISCO") return setRisco(vinculoId ?? "");
    setErro(resposta.mensagem);
  }

  return (
    <FolhaCheia titulo={`Atender ${entrada.cliente.nomeExibicao}`} aoFechar={aoFechar}>
      <Texto>{entrada.servico.nome}</Texto>
      {risco !== null && <Aviso tom="atencao">{AVISO_ENCAIXE_COM_RISCO}</Aviso>}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!opcoes && <Carregando />}
      {candidatas.map((opcao) => {
        const comRisco = risco !== null && risco === (opcao.vinculoId ?? "");
        return <Botao key={opcao.id} rotulo={comRisco ? "Atender mesmo assim" : opcao.profissional ? `Atender com ${opcao.profissional}` : "Atender agora"} aparencia={comRisco ? "principal" : "secundario"} disabled={ocupado} onPress={() => void atender(opcao.vinculoId, comRisco)} />;
      })}
      {opcoes && candidatas.length === 0 && <Texto cor="conteudoSuave">Nenhum profissional disponível para este serviço.</Texto>}
      {outras.length > 0 && (
        <View style={estilos.coluna}>
          <Texto variante="corpoForte">Trocar quem ele espera</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            A posição na fila continua a mesma.
          </Texto>
          <View style={estilos.linha}>
            {entrada.profissionalDesejado && <Botao rotulo="Qualquer profissional" aparencia="discreto" compacto disabled={ocupado} onPress={() => void trocar(null)} />}
            {outras.map((opcao) => (
              <Botao key={opcao.id} rotulo={opcao.profissional ?? ""} aparencia="discreto" compacto disabled={ocupado} onPress={() => void trocar(opcao.vinculoId)} />
            ))}
          </View>
        </View>
      )}
    </FolhaCheia>
  );
}

/** IMPREVISTO: bloqueia o trecho e mostra quem é afetado. Nada é cancelado sozinho; cada um é decidido depois. */
export function FluxoImprevisto({ porta, hoje, profissionais, aoFechar, aoAbrirAgendamento }: { porta: Porta; hoje: string; profissionais: { vinculoId: string; nome: string }[]; aoFechar: () => void; aoAbrirAgendamento: (id: string) => void }) {
  const [data, setData] = useState(hoje);
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [motivo, setMotivo] = useState("");
  const [vinculoId, setVinculoId] = useState<string | null>(null);
  const [afetados, setAfetados] = useState<Agendamento[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const invalido = (inicio !== "" && !horaValida(inicio)) || (fim !== "" && !horaValida(fim));

  async function registrar() {
    setOcupado(true);
    setErro(null);
    const resposta = await registrarImprevisto(porta, { data, ...(inicio ? { horaInicio: inicio } : {}), ...(fim ? { horaFim: fim } : {}), ...(motivo.trim() ? { motivo: motivo.trim() } : {}), ...(vinculoId ? { vinculoId } : {}) });
    setOcupado(false);
    if (resposta.ok) setAfetados(resposta.dados.afetados);
    else setErro(resposta.mensagem);
  }

  const chip = (rotulo: string, ativo: boolean, aoTocar: () => void) => (
    <Pressable key={rotulo} accessibilityRole="button" accessibilityState={{ selected: ativo }} onPress={aoTocar} style={[estilos.chip, ativo && estilos.chipAtivo]}>
      <Texto variante="pequenoMedio" cor={ativo ? "marcaConteudo" : "conteudoSuave"}>
        {rotulo}
      </Texto>
    </Pressable>
  );

  return (
    <FolhaCheia titulo="Imprevisto" aoFechar={aoFechar}>
      {afetados === null && (
        <>
          <Texto cor="conteudoSuave">Bloqueia o horário para novos agendamentos. Nada do que já está marcado é cancelado.</Texto>
          <View style={estilos.linha}>{[0, 1, 2, 3].map((dias) => chip(rotuloData(somarDias(hoje, dias)), data === somarDias(hoje, dias), () => setData(somarDias(hoje, dias))))}</View>
          <View style={estilos.linha}>
            <View style={estilos.flex}>
              <CampoTexto rotulo="De" placeholder="14:00" keyboardType="numbers-and-punctuation" maxLength={5} value={inicio} onChangeText={setInicio} />
            </View>
            <View style={estilos.flex}>
              <CampoTexto rotulo="Até" placeholder="16:00" keyboardType="numbers-and-punctuation" maxLength={5} value={fim} onChangeText={setFim} />
            </View>
          </View>
          <Texto variante="pequeno" cor="conteudoSuave">
            Sem horário, bloqueia o dia inteiro.
          </Texto>
          {profissionais.length > 0 && <View style={estilos.linha}>{[{ vinculoId: null as string | null, nome: "Toda a empresa" }, ...profissionais].map((pessoa) => chip(pessoa.nome, vinculoId === pessoa.vinculoId, () => setVinculoId(pessoa.vinculoId)))}</View>}
          <CampoTexto rotulo="Motivo (opcional)" maxLength={120} value={motivo} onChangeText={setMotivo} />
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          <Botao rotulo="Bloquear horário" disabled={invalido} carregando={ocupado} onPress={() => void registrar()} />
        </>
      )}
      {afetados?.length === 0 && (
        <>
          <Texto>Horário bloqueado. Nenhum atendimento afetado.</Texto>
          <Botao rotulo="Fechar" onPress={aoFechar} />
        </>
      )}
      {afetados && afetados.length > 0 && (
        <>
          <Texto>Horário bloqueado. Atendimentos neste trecho continuam marcados; abra cada um para decidir.</Texto>
          {afetados.map((item) => (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => aoAbrirAgendamento(item.id)} style={estilos.opcao}>
              <View style={estilos.flex}>
                <Texto>
                  {rotuloData(item.data)} · {item.hora} · {item.cliente.nomeExibicao}
                </Texto>
                <Texto variante="pequeno" cor="conteudoSuave">
                  {item.servico.nome} · {item.profissional.nomeExibicao}
                </Texto>
              </View>
            </Pressable>
          ))}
          <Botao rotulo="Fechar" aparencia="secundario" onPress={aoFechar} />
        </>
      )}
    </FolhaCheia>
  );
}

/** As filas em que EU (cliente) estou. Sem fila, não ocupa espaço. */
export function MinhasFilas() {
  const [itens, setItens] = useState<MinhaEntradaFila[]>([]);

  useEffect(() => {
    let ativo = true;
    void minhasFilas().then((resposta) => {
      if (ativo && resposta.ok) setItens(resposta.dados.itens);
    });
    return () => {
      ativo = false;
    };
  }, []);

  if (itens.length === 0) return null;
  return (
    <View style={estilos.coluna}>
      <Texto variante="corpoForte">Fila de espera</Texto>
      {itens.map((item) => (
        <View key={item.id} style={estilos.entrada}>
          <Texto variante="corpoForte">
            {item.servico.nome} · {item.prestador.nomeExibicao}
          </Texto>
          <Texto cor="conteudoSuave">{item.situacao === "chamado" ? "Chamaram você!" : `Posição ${item.posicao}${item.profissionalDesejado ? ` · com ${item.profissionalDesejado.nomeExibicao}` : ""}`}</Texto>
          <TrocarMinhaFila item={item} aoTrocar={setItens} />
          <Botao
            rotulo="Sair da fila"
            aparencia="discreto"
            compacto
            onPress={() =>
              void sairDaFila(item.id).then((resposta) => {
                if (resposta.ok) setItens(resposta.dados.itens);
                else Alert.alert("Fila de espera", resposta.mensagem);
              })
            }
          />
        </View>
      ))}
    </View>
  );
}

/** O cliente muda quem espera, sem perder a posição. */
function TrocarMinhaFila({ item, aoTrocar }: { item: MinhaEntradaFila; aoTrocar: (itens: MinhaEntradaFila[]) => void }) {
  const [opcoes, setOpcoes] = useState<{ vinculoId: string; nome: string }[] | null>(null);
  const [aberto, setAberto] = useState(false);

  async function abrir() {
    setAberto(true);
    const resposta = await buscarEquipePublica(item.prestador.identidadeId);
    const doServico = resposta.ok ? resposta.dados.servicos.filter((servico) => servico.servicoId === item.servico.id).flatMap((servico) => servico.ofertas) : [];
    setOpcoes(doServico.filter((oferta) => oferta.vinculoId !== item.profissionalDesejado?.vinculoId).map((oferta) => ({ vinculoId: oferta.vinculoId, nome: oferta.profissional.nomeExibicao })));
  }

  async function trocar(vinculoId: string | null) {
    const resposta = await trocarMinhaFila(item.id, vinculoId);
    if (!resposta.ok) return Alert.alert("Fila de espera", resposta.mensagem);
    setAberto(false);
    aoTrocar(resposta.dados.itens);
  }

  if (!aberto) return <Botao rotulo="Trocar profissional" aparencia="discreto" compacto onPress={() => void abrir()} />;
  if (!opcoes) return <Carregando />;
  return (
    <View style={estilos.linha}>
      {opcoes.length === 0 && !item.profissionalDesejado && <Texto cor="conteudoSuave">Nenhum outro profissional faz este serviço.</Texto>}
      {item.profissionalDesejado && <Botao rotulo="Qualquer profissional" aparencia="secundario" compacto onPress={() => void trocar(null)} />}
      {opcoes.map((opcao) => (
        <Botao key={opcao.vinculoId} rotulo={opcao.nome} aparencia="secundario" compacto onPress={() => void trocar(opcao.vinculoId)} />
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  alternar: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  botaoTopo: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  chip: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.total, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  chipAtivo: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  coluna: { gap: Espaco.dois },
  corpo: { gap: Espaco.tres, padding: Espaco.tres },
  entrada: { borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.um, padding: Espaco.tres },
  flex: { flex: 1 },
  folha: { backgroundColor: Cores.superficie, flex: 1 },
  linha: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  opcao: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  topo: { alignItems: "center", borderBottomColor: Cores.borda, borderBottomWidth: 1, flexDirection: "row", gap: Espaco.dois, paddingHorizontal: Espaco.dois },
});
