import { formatarDuracaoMinutos, rotuloData, type Agendamento, type EquipePublica, type HorarioDisponivel, type OfertaPublica } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { IdentificarCliente, type ClienteExternoEscolhido } from "@/features/agendar/components/identificar-cliente";
import { Calendario } from "@/features/agendar/components/fluxo-agendar";
import { AVISO_HORARIO_OCUPADO, chaveDoMes, mesesDoCalendario, type ClienteDoAgendar, type DiasComHorario } from "@/features/agendar/lib/fluxo-agendar";
import { entrarNaFila } from "@/features/atendimentos/lib/api-atendimentos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { gerarIdCliente } from "@/lib/id-cliente";
import { agendarClienteNaEquipe, agendarNaEmpresa, buscarEquipePublica, diasDaOferta, horariosDaOferta, type QuemAgenda } from "../lib/api-equipe";

type Escolhida = OfertaPublica & { profissional: { nomeExibicao: string } };
type Etapa = "caminho" | "servicos" | "profissionais" | "dia" | "cliente" | "revisao" | "confirmado";

const precoEDuracao = (oferta: Pick<OfertaPublica, "precoCentavos" | "duracaoMinutos">) => `${formatarPrecoCentavos(oferta.precoCentavos)} · ${formatarDuracaoMinutos(oferta.duracaoMinutos)}`;

/**
 * AGENDAR NA EMPRESA pela equipe (a mesma da Web): serviço → profissional → horário, ou profissional →
 * serviço → horário. O cliente marca com as regras de quem marca online; a recepção (`quem.quem =
 * "empresa"`) escolhe o cliente e marca sem a antecedência mínima. O servidor confere de novo na confirmação.
 */
export function FluxoAgendarEquipe({
  empresaIdentidadeId,
  quem,
  euIdentidadeId,
  retorno,
  ofertaInicialId = null,
  aoFechar,
}: {
  empresaIdentidadeId: string;
  quem: QuemAgenda;
  euIdentidadeId: string;
  // "Agendar retorno": já vem com o cliente e o serviço com o mesmo profissional (dá para trocar voltando).
  retorno?: { cliente: ClienteDoAgendar; ofertaId: string | null; retornoDeId: string } | undefined;
  // Resultado de SERVIÇO (oferta da equipe) na busca: já abre nos dias e horários dela; voltar deixa trocar.
  ofertaInicialId?: string | null | undefined;
  aoFechar: () => void;
}) {
  const { top } = useSafeAreaInsets();
  const recepcao = quem.quem === "empresa";
  const retornoOfertaId = retorno?.ofertaId ?? ofertaInicialId;
  const [podeSerOutro, setPodeSerOutro] = useState(false);
  const [entrouNaFila, setEntrouNaFila] = useState(false);
  const [equipe, setEquipe] = useState<EquipePublica | null>(null);
  const [erroEquipe, setErroEquipe] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>("caminho");
  const [peloProfissional, setPeloProfissional] = useState(false);
  const [oferta, setOferta] = useState<Escolhida | null>(null);
  const [indiceMes, setIndiceMes] = useState(0);
  const [dias, setDias] = useState<{ chave: string; dias: Exclude<DiasComHorario, null> } | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [horarios, setHorarios] = useState<HorarioDisponivel[] | null>(null);
  const [horario, setHorario] = useState<HorarioDisponivel | null>(null);
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(retorno?.cliente ?? null);
  // Cliente SEM conta no Jaaa (só nome e telefone): a confirmação manda `clienteExterno` (nada é criado).
  const [clienteExterno, setClienteExterno] = useState<ClienteExternoEscolhido | null>(null);
  const [observacao, setObservacao] = useState("");
  const [idCliente, setIdCliente] = useState(() => gerarIdCliente());
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmado, setConfirmado] = useState<Agendamento | null>(null);

  useEffect(() => {
    let ativo = true;
    void buscarEquipePublica(empresaIdentidadeId).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) {
        setEquipe(resposta.dados);
        const doRetorno = retornoOfertaId ? resposta.dados.servicos.flatMap((servico) => servico.ofertas).find((item) => item.id === retornoOfertaId) : null;
        if (doRetorno) {
          setOferta(doRetorno);
          setEtapa("dia");
        }
      } else setErroEquipe(resposta.status === 404 ? "Esta empresa não está agendando pela equipe no momento." : resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaIdentidadeId, retornoOfertaId]);

  const meses = equipe ? mesesDoCalendario(equipe.primeiraData, equipe.ultimaData) : [];
  const mesVisivel = meses[Math.min(indiceMes, meses.length - 1)];
  const chave = oferta && mesVisivel ? `${oferta.id}|${chaveDoMes(mesVisivel)}` : null;
  const diasDoMes: DiasComHorario = dias && dias.chave === chave ? dias.dias : null;

  useEffect(() => {
    if (etapa !== "dia" || !oferta || !mesVisivel || !chave) return;
    let ativo = true;
    void diasDaOferta(quem, oferta.id, chaveDoMes(mesVisivel)).then((resposta) => {
      if (ativo) setDias({ chave, dias: resposta.ok ? new Set(resposta.dados.datas) : "erro" });
    });
    return () => {
      ativo = false;
    };
  }, [etapa, oferta, mesVisivel, chave, quem]);

  function escolherOferta(escolhida: Escolhida, porProfissional: boolean) {
    setPeloProfissional(porProfissional);
    setOferta(escolhida);
    setData(null);
    setHorarios(null);
    setHorario(null);
    setIndiceMes(0);
    setEtapa("dia");
  }

  async function escolherDia(dia: string) {
    if (!oferta) return;
    setData(dia);
    setHorario(null);
    setHorarios(null);
    const resposta = await horariosDaOferta(quem, oferta.id, dia);
    setHorarios(resposta.ok ? resposta.dados.horarios : []);
    if (!resposta.ok) setErro(resposta.mensagem);
  }

  async function confirmar() {
    if (!oferta || !horario) return;
    setEnviando(true);
    setErro(null);
    const extra = observacao.trim() ? { observacao } : {};
    const resposta =
      quem.quem === "empresa"
        ? cliente
          ? await agendarClienteNaEquipe(
              quem.empresaId,
              clienteExterno
                ? { idCliente, clienteExterno: { nome: clienteExterno.nome, ...(clienteExterno.telefone ? { telefone: clienteExterno.telefone } : {}) }, ofertaId: oferta.id, inicio: horario.inicio, ...extra }
                : { idCliente, clienteIdentidadeId: cliente.identidadeId, ofertaId: oferta.id, inicio: horario.inicio, ...extra, ...(retorno ? { retornoDeId: retorno.retornoDeId } : {}) },
            )
          : null
        : await agendarNaEmpresa({ idCliente, empresaIdentidadeId, ofertaId: oferta.id, inicio: horario.inicio, ...extra, ...(podeSerOutro ? { aceitaOutroProfissional: true } : {}) });
    setEnviando(false);
    if (!resposta) return;
    if (resposta.ok) {
      setConfirmado(resposta.dados);
      setEtapa("confirmado");
      return;
    }
    if (resposta.codigo === "HORARIO_INDISPONIVEL") {
      setIdCliente(gerarIdCliente());
      setErro(AVISO_HORARIO_OCUPADO);
      setEtapa("dia");
      if (data) void escolherDia(data);
      return;
    }
    setErro(resposta.mensagem);
  }

  async function entrarNaFilaDeEspera(vinculo: string | null) {
    if (!oferta) return;
    setEnviando(true);
    const resposta = await entrarNaFila({ prestadorIdentidadeId: empresaIdentidadeId, servicoId: oferta.servicoId, vinculoId: vinculo });
    setEnviando(false);
    if (resposta.ok) setEntrouNaFila(true);
    else setErro(resposta.mensagem);
  }

  const voltar: Partial<Record<Etapa, Etapa>> = { servicos: "caminho", profissionais: "caminho", dia: peloProfissional ? "profissionais" : "servicos", cliente: "dia", revisao: recepcao ? "cliente" : "dia" };
  const anterior = voltar[etapa];

  const linhaOferta = (rotulo: string, item: Escolhida, porProfissional: boolean) => (
    <Pressable key={item.id} accessibilityRole="button" onPress={() => escolherOferta(item, porProfissional)} style={({ pressed }) => [estilos.oferta, pressed && estilos.pressionado]}>
      <Texto style={estilos.flex}>{rotulo}</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        {precoEDuracao(item)}
      </Texto>
    </Pressable>
  );

  return (
    <Modal visible animationType="slide" onRequestClose={anterior ? () => setEtapa(anterior) : aoFechar} statusBarTranslucent>
      <View style={[estilos.tela, { paddingTop: top }]}>
        <View style={estilos.barra}>
          {anterior && (
            <Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={() => setEtapa(anterior)} hitSlop={6} style={estilos.botaoIcone}>
              <Icone nome="voltar" tamanho={22} cor="conteudo" />
            </Pressable>
          )}
          <Texto variante="subtitulo" numberOfLines={1} style={estilos.flex}>
            {equipe ? `Agendar · ${equipe.empresa.nomeExibicao}` : "Agendar"}
          </Texto>
          <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={aoFechar} hitSlop={6} style={estilos.botaoIcone}>
            <Icone nome="fechar" tamanho={22} cor="conteudo" />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
          {erroEquipe && <Aviso tom="erro">{erroEquipe}</Aviso>}
          {!equipe && !erroEquipe && <Carregando texto="Carregando equipe…" />}
          {erro && etapa !== "confirmado" && <Aviso tom="atencao">{erro}</Aviso>}

          {equipe && etapa === "caminho" && (
            <View style={estilos.bloco}>
              <Texto cor="conteudoSuave">Como você prefere escolher?</Texto>
              <Botao rotulo="Escolher pelo serviço" aparencia="secundario" larguraTotal onPress={() => setEtapa("servicos")} />
              <Botao rotulo="Escolher pelo profissional" aparencia="secundario" larguraTotal onPress={() => setEtapa("profissionais")} />
            </View>
          )}

          {equipe && etapa === "servicos" &&
            equipe.servicos.map((servico) => (
              <View key={servico.servicoId} style={estilos.bloco}>
                <Texto variante="corpoForte">{servico.nome}</Texto>
                <View style={estilos.grupo}>{servico.ofertas.map((item) => linhaOferta(`com ${item.profissional.nomeExibicao}`, item, false))}</View>
              </View>
            ))}

          {equipe && etapa === "profissionais" &&
            equipe.profissionais.map((pessoa) => (
              <View key={pessoa.vinculoId} style={estilos.bloco}>
                <Texto variante="corpoForte">
                  {pessoa.nomeExibicao} <Texto variante="pequeno" cor="conteudoSuave">@{pessoa.nomeUsuario}</Texto>
                </Texto>
                <View style={estilos.grupo}>{pessoa.ofertas.map((item) => linhaOferta(item.nome, { ...item, profissional: { nomeExibicao: pessoa.nomeExibicao } }, true))}</View>
              </View>
            ))}

          {equipe && oferta && etapa === "dia" && (
            <View style={estilos.bloco}>
              <Texto>
                <Texto variante="corpoForte">{oferta.nome}</Texto> com {oferta.profissional.nomeExibicao} · {precoEDuracao(oferta)}
              </Texto>
              {!recepcao &&
                (entrouNaFila ? (
                  <Aviso>Você entrou na fila de espera. Acompanhe em Seus agendamentos.</Aviso>
                ) : (
                  <View style={estilos.bloco}>
                    <Texto variante="pequeno" cor="conteudoSuave">
                      Quer atendimento hoje, sem horário marcado?
                    </Texto>
                    <Botao rotulo={`Esperar por ${oferta.profissional.nomeExibicao}`} aparencia="discreto" compacto disabled={enviando} onPress={() => void entrarNaFilaDeEspera(oferta.vinculoId)} />
                    <Botao rotulo="Qualquer profissional" aparencia="discreto" compacto disabled={enviando} onPress={() => void entrarNaFilaDeEspera(null)} />
                  </View>
                ))}
              <Calendario meses={meses} indice={Math.min(indiceMes, meses.length - 1)} aoMudarIndice={setIndiceMes} primeiraData={equipe.primeiraData} ultimaData={equipe.ultimaData} dias={diasDoMes} selecionada={data} aoEscolher={(dia) => void escolherDia(dia)} />
              {data && (
                <View style={estilos.bloco}>
                  <Texto variante="corpoForte">Horários de {rotuloData(data)}</Texto>
                  {horarios === null && <Carregando texto="Consultando horários…" />}
                  {horarios?.length === 0 && <Texto cor="conteudoSuave">Sem horários neste dia.</Texto>}
                  <View style={estilos.horarios}>
                    {horarios?.map((item) => (
                      <Pressable
                        key={item.inicio}
                        accessibilityRole="button"
                        onPress={() => {
                          setHorario(item);
                          setErro(null);
                          setEtapa(recepcao ? "cliente" : "revisao");
                        }}
                        style={({ pressed }) => [estilos.horario, pressed && estilos.pressionado]}>
                        <Texto variante="corpoForte">{item.hora}</Texto>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}

          {etapa === "cliente" && (
            <IdentificarCliente
              euIdentidadeId={euIdentidadeId}
              aoEscolher={(escolhido, externo) => {
                setCliente(escolhido);
                setClienteExterno(externo);
                setEtapa("revisao");
              }}
            />
          )}

          {oferta && horario && etapa === "revisao" && (
            <View style={estilos.bloco}>
              <Texto>Serviço: {oferta.nome}</Texto>
              <Texto>Profissional: {oferta.profissional.nomeExibicao}</Texto>
              <Texto>Quando: {data ? `${rotuloData(data)} às ${horario.hora}` : horario.hora}</Texto>
              <Texto>Valor: {precoEDuracao(oferta)}</Texto>
              {cliente && <Texto>Cliente: {cliente.nomeExibicao}</Texto>}
              {!recepcao && (
                <View style={estilos.alternar}>
                  <Texto style={estilos.flex}>Pode ser com outro profissional</Texto>
                  <Switch value={podeSerOutro} onValueChange={setPodeSerOutro} />
                </View>
              )}
              <CampoTexto rotulo="Observação (opcional)" value={observacao} maxLength={500} multiline onChangeText={setObservacao} />
              <Botao rotulo="Confirmar agendamento" larguraTotal carregando={enviando} textoCarregando="Confirmando…" onPress={() => void confirmar()} />
            </View>
          )}

          {confirmado && etapa === "confirmado" && (
            <View style={[estilos.bloco, estilos.centro]}>
              <Icone nome="check" tamanho={40} cor="marca" />
              <Texto variante="titulo">Agendamento confirmado</Texto>
              <Texto cor="conteudoSuave" style={estilos.textoCentro}>
                {confirmado.servico.nome} com {confirmado.profissional.nomeExibicao} — {rotuloData(confirmado.data)} às {confirmado.hora}
              </Texto>
              <Botao rotulo="Fechar" centralizado onPress={aoFechar} />
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  alternar: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE },
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  barra: { alignItems: "center", backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingHorizontal: Espaco.dois, paddingVertical: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  conteudo: { gap: Espaco.quatro, padding: Espaco.quatro, paddingBottom: 64 },
  bloco: { gap: Espaco.dois },
  grupo: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1 },
  oferta: { alignItems: "center", borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
  horarios: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  horario: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: ALTURA_TOQUE, width: 76 },
  flex: { flex: 1, minWidth: 0 },
  centro: { alignItems: "center" },
  textoCentro: { textAlign: "center" },
  pressionado: { opacity: 0.7 },
});
