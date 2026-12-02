import { AVISO_ENCAIXE_COM_RISCO, ROTULO_STATUS_AGENDAMENTO, formatarDuracaoMinutos, instanteDoHorarioLocal, minutosDoDia, rotuloData, type Agendamento, type DetalheAgendamento, type FormaPagamentoCliente, type HistoricoCliente, type ObservacaoInterna, type PapelNoAgendamento } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso, Carregando } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { buscarAgenda } from "@/features/agenda/lib/api-agenda";
import { buscarEquipePublica } from "@/features/equipe/lib/api-equipe";
import { FinanceiroDoAtendimento, PainelConcluir, PainelDesconto } from "@/features/financeiro/components/financeiro-do-atendimento";
import { formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";
import type { RespostaApi } from "@/lib/api";
import { adicionarExtra, adicionarObservacao, antecipar, avisarAtraso, avisarQueCheguei, historicoDoCliente, iniciarAtendimento, listarObservacoes, portaDoPapel, registrarChegada, responderExtra, responderOferta, trocarProfissional, type Porta } from "../lib/api-atendimentos";
import { ROTULO_ACAO_PRINCIPAL, acaoPrincipal, horaValida, rotuloEtapa, textoAtraso, type AcaoPrincipal } from "../lib/apresentacao-atendimento";

type Painel = "extra" | "antecipar" | "trocar" | "observacoes" | "historico" | "desconto" | "concluir";
type Resultado = RespostaApi<DetalheAgendamento>;

/** A próxima ação do dia, de um toque. `concluir` sai pela rota antiga de sempre. */
export function executarAcaoPrincipal(acao: AcaoPrincipal, papel: PapelNoAgendamento, id: string, concluir: () => Promise<Resultado>) {
  const porta = portaDoPapel(papel);
  if (acao === "cheguei") return avisarQueCheguei(id);
  if (acao === "registrar_chegada") return registrarChegada(porta, id);
  if (acao === "iniciar") return iniciarAtendimento(porta, id);
  return concluir();
}

/** A OPERAÇÃO dentro do detalhe (a mesma da Web): etapa, UMA ação principal e, sob "Mais opções", o eventual. */
export function OperacaoDoAtendimento({ papel, agendamento, adotar, concluir, aoAgendarRetorno }: { papel: PapelNoAgendamento; agendamento: Agendamento; adotar: (novo: DetalheAgendamento) => void; concluir: (formaPagamento?: FormaPagamentoCliente) => Promise<Resultado>; aoAgendarRetorno: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [painel, setPainel] = useState<Painel | null>(null);
  const [mais, setMais] = useState(false);
  const operacao = agendamento.operacao;
  if (!operacao) return null;

  const porta = portaDoPapel(papel);
  const principal = acaoPrincipal(agendamento);
  const etapa = rotuloEtapa(operacao.etapa, papel);
  const atraso = textoAtraso(operacao.atrasoMinutos, papel);
  const cliente = papel === "cliente";

  async function executar(promessa: Promise<Resultado>) {
    setOcupado(true);
    const resposta = await promessa;
    setOcupado(false);
    if (!resposta.ok) return Alert.alert("Não foi possível concluir", resposta.mensagem);
    setPainel(null);
    adotar(resposta.dados);
  }

  if (painel) {
    const fechar = () => setPainel(null);
    // Feito: fecha o painel e mostra o atendimento atualizado.
    const aoFeito = (novo: DetalheAgendamento) => {
      setPainel(null);
      adotar(novo);
    };
    return (
      <View style={estilos.painel}>
        {painel === "extra" && <PainelExtra papel={papel} agendamento={agendamento} aoFeito={aoFeito} aoFechar={fechar} />}
        {painel === "antecipar" && <PainelAntecipar porta={porta} agendamento={agendamento} aoFeito={aoFeito} aoFechar={fechar} />}
        {painel === "trocar" && <PainelTrocar agendamento={agendamento} aoFeito={aoFeito} aoFechar={fechar} />}
        {painel === "observacoes" && <PainelObservacoes porta={porta} agendamentoId={agendamento.id} aoFechar={fechar} />}
        {painel === "historico" && <PainelHistorico porta={porta} clienteId={agendamento.cliente.identidadeId} aoFechar={fechar} />}
        {painel === "desconto" && <PainelDesconto porta={porta} agendamento={agendamento} aoFeito={aoFeito} aoFechar={fechar} />}
        {painel === "concluir" && <PainelConcluir agendamento={agendamento} concluir={concluir} aoFeito={aoFeito} aoFechar={fechar} />}
      </View>
    );
  }

  const pendente = operacao.ofertaPendente;
  const autorizados = operacao.extras.filter((extra) => extra.situacao === "autorizado");

  return (
    <View style={estilos.coluna}>
      {etapa && <Texto variante="corpoForte">{etapa}</Texto>}
      {atraso && <Texto cor="aviso">{atraso}</Texto>}
      {operacao.encaixe && !cliente && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Encaixe{operacao.riscoAceito ? " · com risco de atrasar o próximo" : ""}
        </Texto>
      )}
      {operacao.profissionalOriginal && (
        <Texto variante="pequeno" cor="conteudoSuave">
          Marcado originalmente com {operacao.profissionalOriginal}.
        </Texto>
      )}

      {pendente && cliente && (
        <View style={estilos.destaque}>
          <Texto>{pendente.tipo === "antecipar" ? `Seu atendimento pode ser às ${pendente.novaHora}. Quer antecipar?` : `Pode ser com ${pendente.profissionalNome}?`}</Texto>
          <View style={estilos.linha}>
            <Botao rotulo={pendente.tipo === "antecipar" ? "Antecipar" : "Pode ser"} compacto disabled={ocupado} onPress={() => void executar(responderOferta(agendamento.id, pendente.id, true))} />
            <Botao rotulo="Manter como está" aparencia="secundario" compacto disabled={ocupado} onPress={() => void executar(responderOferta(agendamento.id, pendente.id, false))} />
          </View>
        </View>
      )}
      {pendente && !cliente && <Texto cor="conteudoSuave">Aguardando o cliente responder: {pendente.tipo === "antecipar" ? `antecipar para ${pendente.novaHora}` : `atender com ${pendente.profissionalNome}`}.</Texto>}

      {operacao.extras
        .filter((extra) => extra.situacao === "pendente")
        .map((extra) =>
          cliente ? (
            <View key={extra.id} style={estilos.destaque}>
              <Texto>
                Adicionar {extra.nome} por {formatarPrecoCentavos(extra.precoCentavos)}?
              </Texto>
              <View style={estilos.linha}>
                <Botao rotulo="Autorizar" compacto disabled={ocupado} onPress={() => void executar(responderExtra(agendamento.id, extra.id, true))} />
                <Botao rotulo="Agora não" aparencia="secundario" compacto disabled={ocupado} onPress={() => void executar(responderExtra(agendamento.id, extra.id, false))} />
              </View>
            </View>
          ) : (
            <Texto key={extra.id} cor="conteudoSuave">
              {extra.nome}: aguardando o cliente autorizar.
            </Texto>
          ),
        )}

      {autorizados.length > 0 && (
        <View>
          {autorizados.map((extra) => (
            <Texto key={extra.id} cor="conteudoSuave">
              + {extra.nome} · {formatarPrecoCentavos(extra.precoCentavos)}
            </Texto>
          ))}
          <Texto variante="corpoForte">Total {formatarPrecoCentavos(operacao.totalCentavos)}</Texto>
        </View>
      )}

      <FinanceiroDoAtendimento porta={porta} papel={papel} agendamento={agendamento} ocupado={ocupado} executar={executar} />

      {operacao.motivoCancelamento && <Texto cor="conteudoSuave">Motivo: {operacao.motivoCancelamento}</Texto>}

      {principal && <Botao rotulo={ROTULO_ACAO_PRINCIPAL[principal]} carregando={ocupado} onPress={() => (principal === "concluir" && operacao.financeiro ? setPainel("concluir") : void executar(executarAcaoPrincipal(principal, papel, agendamento.id, () => concluir())))} />}
      {operacao.acoes.includes("agendar_retorno") && <Botao rotulo="Agendar retorno" aparencia="secundario" onPress={aoAgendarRetorno} />}

      {!cliente && (
        <View style={estilos.coluna}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: mais }} onPress={() => setMais((atual) => !atual)} style={estilos.mais}>
            <Texto variante="corpoMedio" cor="marca">
              {mais ? "Menos opções" : "Mais opções"}
            </Texto>
          </Pressable>
          {mais && (
            <View style={estilos.linha}>
              {operacao.acoes.includes("servico_extra") && <Botao rotulo="Serviço extra" aparencia="secundario" compacto onPress={() => setPainel("extra")} />}
              {operacao.financeiro?.podeConcederDesconto && <Botao rotulo="Desconto" aparencia="secundario" compacto onPress={() => setPainel("desconto")} />}
              {operacao.acoes.includes("antecipar") && <Botao rotulo="Antecipar" aparencia="secundario" compacto onPress={() => setPainel("antecipar")} />}
              {operacao.acoes.includes("trocar_profissional") && <Botao rotulo="Trocar profissional" aparencia="secundario" compacto onPress={() => setPainel("trocar")} />}
              {/* Cliente sem conta não recebe aviso nem tem histórico no Jaaa. */}
              {agendamento.status === "confirmado" && operacao.etapa !== "em_atendimento" && !agendamento.clienteExterno && <Botao rotulo="Avisar atraso" aparencia="secundario" compacto disabled={ocupado} onPress={() => void executar(avisarAtraso(porta, agendamento.id))} />}
              <Botao rotulo="Observações" aparencia="secundario" compacto onPress={() => setPainel("observacoes")} />
              {!agendamento.clienteExterno && <Botao rotulo="Histórico do cliente" aparencia="secundario" compacto onPress={() => setPainel("historico")} />}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function ComAceite({ valor, aoMudar }: { valor: boolean; aoMudar: (novo: boolean) => void }) {
  return (
    <View style={estilos.aceite}>
      <Texto style={estilos.flex}>O cliente está aqui e concordou</Texto>
      <Switch value={valor} onValueChange={aoMudar} />
    </View>
  );
}

type OpcaoExtra = { id: string; nome: string; precoCentavos: number; duracaoMinutos: number };

function PainelExtra({ papel, agendamento, aoFeito, aoFechar }: { papel: PapelNoAgendamento; agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento) => void; aoFechar: () => void }) {
  const [opcoes, setOpcoes] = useState<OpcaoExtra[] | null>(null);
  const [escolhida, setEscolhida] = useState<OpcaoExtra | null>(null);
  const [valor, setValor] = useState("");
  const [risco, setRisco] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const porta = portaDoPapel(papel);
  const empresaId = agendamento.empresa?.identidadeId ?? null;
  const profissionalId = agendamento.profissional.identidadeId;

  useEffect(() => {
    let ativo = true;
    const buscar: Promise<OpcaoExtra[]> = empresaId
      ? buscarEquipePublica(empresaId).then((resposta) => (resposta.ok ? (resposta.dados.profissionais.find((pessoa) => pessoa.identidadeId === profissionalId)?.ofertas ?? []) : []))
      : buscarAgenda().then((resposta) => (resposta.ok ? (resposta.dados.agenda?.atividades.flatMap((atividade) => atividade.servicosOferecidos.filter((servico) => servico.ativo)) ?? []) : []));
    void buscar.then((lista) => {
      if (ativo) setOpcoes(lista);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId, profissionalId]);

  async function enviar(autorizacao: "presencial" | "pedir") {
    if (!escolhida) return;
    const reais = valor.trim() ? interpretarPrecoDigitado(valor) : null;
    if (valor.trim() && (reais === null || reais < 1)) return setErro("Informe um valor válido.");
    setOcupado(true);
    setErro(null);
    const resposta = await adicionarExtra(porta, agendamento.id, { servicoId: escolhida.id, autorizacao, ...(reais ? { precoCentavos: reais } : {}), ...(risco ? { aceitarRisco: true } : {}) });
    setOcupado(false);
    if (resposta.ok) return aoFeito(resposta.dados);
    if (resposta.codigo === "ENCAIXE_COM_RISCO") return setRisco(true);
    setErro(resposta.mensagem);
  }

  return (
    <>
      <Texto variante="corpoForte">Serviço extra</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        Com o mesmo profissional. Com outro, marque outro atendimento.
      </Texto>
      {!opcoes && <Carregando />}
      {opcoes?.length === 0 && <Texto cor="conteudoSuave">Nenhum outro serviço disponível.</Texto>}
      {!escolhida &&
        opcoes?.map((opcao) => (
          <Pressable key={opcao.id} accessibilityRole="button" onPress={() => setEscolhida(opcao)} style={estilos.opcao}>
            <Texto style={estilos.flex}>{opcao.nome}</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              {formatarPrecoCentavos(opcao.precoCentavos)} · {formatarDuracaoMinutos(opcao.duracaoMinutos)}
            </Texto>
          </Pressable>
        ))}
      {escolhida && (
        <>
          <Texto variante="corpoForte">
            {escolhida.nome} · {formatarDuracaoMinutos(escolhida.duracaoMinutos)}
          </Texto>
          <CampoTexto rotulo="Valor (opcional)" keyboardType="decimal-pad" placeholder={(escolhida.precoCentavos / 100).toFixed(2).replace(".", ",")} value={valor} onChangeText={setValor} />
          {risco && <Aviso tom="atencao">{AVISO_ENCAIXE_COM_RISCO}</Aviso>}
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          <Botao rotulo={risco ? "Adicionar mesmo assim" : "Cliente autorizou aqui"} carregando={ocupado} onPress={() => void enviar("presencial")} />
          <Botao rotulo="Pedir pelo Jaaa" aparencia="secundario" disabled={ocupado} onPress={() => void enviar("pedir")} />
        </>
      )}
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

function PainelAntecipar({ porta, agendamento, aoFeito, aoFechar }: { porta: Porta; agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento) => void; aoFechar: () => void }) {
  const [hora, setHora] = useState("");
  const [presencial, setPresencial] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar() {
    setOcupado(true);
    setErro(null);
    const resposta = await antecipar(porta, agendamento.id, instanteDoHorarioLocal(agendamento.data, minutosDoDia(hora), agendamento.fusoHorario).toISOString(), presencial);
    setOcupado(false);
    if (resposta.ok) aoFeito(resposta.dados);
    else setErro(resposta.mensagem);
  }

  return (
    <>
      <Texto variante="corpoForte">Antecipar</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        Sem o cliente aqui, ele recebe a oferta e decide. O horário dele só muda se aceitar.
      </Texto>
      <CampoTexto rotulo="Novo horário" placeholder="14:30" keyboardType="numbers-and-punctuation" maxLength={5} value={hora} onChangeText={setHora} />
      <ComAceite valor={presencial} aoMudar={setPresencial} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao rotulo="Antecipar" disabled={!horaValida(hora)} carregando={ocupado} onPress={() => void enviar()} />
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

function PainelTrocar({ agendamento, aoFeito, aoFechar }: { agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento) => void; aoFechar: () => void }) {
  const [opcoes, setOpcoes] = useState<{ vinculoId: string; nome: string }[] | null>(null);
  const [presencial, setPresencial] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const empresaId = agendamento.empresa?.identidadeId ?? null;
  const servicoNome = agendamento.servico.nome;
  const atual = agendamento.profissional.identidadeId;
  const aceitaOutro = agendamento.operacao?.aceitaOutroProfissional ?? false;

  useEffect(() => {
    if (!empresaId) return;
    let ativo = true;
    void buscarEquipePublica(empresaId).then((resposta) => {
      if (!ativo) return;
      const doServico = resposta.ok ? resposta.dados.servicos.filter((servico) => servico.nome === servicoNome).flatMap((servico) => servico.ofertas) : [];
      setOpcoes(doServico.filter((oferta) => oferta.profissional.identidadeId !== atual).map((oferta) => ({ vinculoId: oferta.vinculoId, nome: oferta.profissional.nomeExibicao })));
    });
    return () => {
      ativo = false;
    };
  }, [empresaId, servicoNome, atual]);

  async function trocar(vinculoId: string) {
    setOcupado(true);
    setErro(null);
    const resposta = await trocarProfissional(agendamento.id, vinculoId, presencial);
    setOcupado(false);
    if (resposta.ok) aoFeito(resposta.dados);
    else setErro(resposta.mensagem);
  }

  return (
    <>
      <Texto variante="corpoForte">Trocar profissional</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        {aceitaOutro ? "O cliente aceita qualquer profissional." : "O cliente escolheu este profissional: a troca precisa do aceite dele."}
      </Texto>
      {!opcoes && <Carregando />}
      {opcoes?.length === 0 && <Texto cor="conteudoSuave">Nenhum outro profissional faz este serviço.</Texto>}
      {!aceitaOutro && opcoes && opcoes.length > 0 && <ComAceite valor={presencial} aoMudar={setPresencial} />}
      {opcoes?.map((opcao) => <Botao key={opcao.vinculoId} rotulo={`Atender com ${opcao.nome}`} aparencia="secundario" disabled={ocupado} onPress={() => void trocar(opcao.vinculoId)} />)}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

function PainelObservacoes({ porta, agendamentoId, aoFechar }: { porta: Porta; agendamentoId: string; aoFechar: () => void }) {
  const [itens, setItens] = useState<ObservacaoInterna[] | null>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void listarObservacoes(porta, agendamentoId).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setItens(resposta.dados.itens);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [porta, agendamentoId]);

  async function salvar() {
    setOcupado(true);
    const resposta = await adicionarObservacao(porta, agendamentoId, texto);
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setItens(resposta.dados.itens);
    setTexto("");
    setErro(null);
  }

  return (
    <>
      <Texto variante="corpoForte">Observações internas</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        O cliente não vê.
      </Texto>
      {!itens && !erro && <Carregando />}
      {itens?.map((nota) => <Texto key={nota.id}>{nota.texto}</Texto>)}
      <CampoTexto rotulo="Nova observação" multiline maxLength={500} value={texto} onChangeText={setTexto} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao rotulo="Salvar" disabled={!texto.trim()} carregando={ocupado} onPress={() => void salvar()} />
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

function PainelHistorico({ porta, clienteId, aoFechar }: { porta: Porta; clienteId: string; aoFechar: () => void }) {
  const [paginas, setPaginas] = useState<HistoricoCliente | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    void historicoDoCliente(porta, clienteId, 0).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setPaginas(resposta.dados);
      else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [porta, clienteId]);

  async function maisItens() {
    if (!paginas) return;
    const resposta = await historicoDoCliente(porta, clienteId, paginas.pagina + 1);
    if (resposta.ok) setPaginas({ ...resposta.dados, itens: [...paginas.itens, ...resposta.dados.itens] });
    else setErro(resposta.mensagem);
  }

  return (
    <>
      <Texto variante="corpoForte">Histórico do cliente</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        Só os atendimentos dele com você.
      </Texto>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!paginas && !erro && <Carregando />}
      {paginas?.itens.map(({ agendamento, observacoes }) => (
        <View key={agendamento.id} style={estilos.itemHistorico}>
          <Texto>
            {rotuloData(agendamento.data)} · {agendamento.hora} · {agendamento.servico.nome}
          </Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {ROTULO_STATUS_AGENDAMENTO[agendamento.status]} · com {agendamento.profissional.nomeExibicao}
          </Texto>
          {observacoes.map((nota) => (
            <Texto key={nota.id} variante="pequeno" cor="conteudoSuave">
              “{nota.texto}”
            </Texto>
          ))}
        </View>
      ))}
      {paginas?.temMais && <Botao rotulo="Ver mais" aparencia="secundario" onPress={() => void maisItens()} />}
      <Botao rotulo="Voltar" aparencia="discreto" onPress={aoFechar} />
    </>
  );
}

const estilos = StyleSheet.create({
  aceite: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  coluna: { gap: Espaco.dois },
  destaque: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  flex: { flex: 1 },
  itemHistorico: { borderLeftColor: Cores.borda, borderLeftWidth: 2, gap: 2, paddingLeft: Espaco.dois },
  linha: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  mais: { alignSelf: "flex-start", justifyContent: "center", minHeight: ALTURA_TOQUE },
  opcao: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  painel: { borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
});
