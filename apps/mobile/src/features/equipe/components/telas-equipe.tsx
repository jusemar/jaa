import { ROTULO_STATUS_AGENDAMENTO, dataLocalDoInstante, somarDias, type AgendaEquipe, type ServicoParaProposta, type VinculoProfissional } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, EstadoVazio, Secao } from "@/components/ui/superficies";
import { Tela } from "@/components/ui/tela";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { ModalAgendamento } from "@/features/agendamentos/components/agendamento-na-conversa";
import { mudarAgendamento } from "@/features/agendamentos/lib/api-agendamentos";
import { FilaDeEspera, FluxoEncaixe, FluxoImprevisto } from "@/features/atendimentos/components/ferramentas-do-dia";
import { AreaFinanceiro } from "@/features/financeiro/components/area-financeiro";
import { executarAcaoPrincipal } from "@/features/atendimentos/components/operacao-do-atendimento";
import { ROTULO_ACAO_PRINCIPAL, acaoRapida, rotuloEtapa, textoAtraso, type AcaoPrincipal } from "@/features/atendimentos/lib/apresentacao-atendimento";
import { agendaDaEquipe, convidarProfissional, listarVinculos, servicosParaProposta } from "../lib/api-equipe";
import { datasDaVisao, faixaDoItem, gradeDoDia, itensDoDia, rascunhoInicial, rotuloDiaCurto } from "../lib/equipe";
import { EditorProposta } from "./editor-proposta";
import { FluxoAgendarEquipe } from "./fluxo-agendar-equipe";
import { DetalheVinculoTela, ListaVinculos } from "./vinculos";

const FUSO_PADRAO = "America/Sao_Paulo";
const LADO_PROFISSIONAL = { lado: "profissional" } as const;

/**
 * EQUIPE da empresa (capacidade `equipe`), a mesma da Web: a Agenda da Equipe e os Profissionais (convite,
 * propostas, vínculos). Uma coisa por vez: lista, convite ou um vínculo.
 */
export function TelaEquipe({ empresaId, empresaIdentidadeId }: { empresaId: string; empresaIdentidadeId: string }) {
  const [aba, setAba] = useState<"agenda" | "fila" | "profissionais" | "financeiro">("agenda");
  // Estável entre renders: o detalhe relê o vínculo quando o LADO muda, não a cada pintura.
  const ladoEmpresa = useMemo(() => ({ lado: "empresa" as const, empresaId }), [empresaId]);
  const [vinculos, setVinculos] = useState<VinculoProfissional[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [convidando, setConvidando] = useState(false);
  const [agendando, setAgendando] = useState(false);
  const [versao, setVersao] = useState(0);

  const buscar = useCallback(() => listarVinculos({ lado: "empresa", empresaId }), [empresaId]);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (resposta.ok) {
        setVinculos(resposta.dados.itens);
        setErro(null);
      } else setErro(resposta.mensagem);
    },
    [],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  return (
    <Tela aoAtualizar={() => void carregar().then(() => setVersao((atual) => atual + 1))}>
      <Secao titulo="Equipe" descricao="Profissionais que atendem pela empresa e a agenda de todos eles.">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={estilos.abasRolagem} contentContainerStyle={estilos.abas} accessibilityRole="tablist">
          {(
            [
              ["agenda", "Agenda da equipe"],
              ["fila", "Fila"],
              ["profissionais", "Profissionais"],
              ["financeiro", "Financeiro"],
            ] as const
          ).map(([id, rotulo]) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: aba === id }}
              onPress={() => {
                setAba(id);
                setAberto(null);
                setConvidando(false);
              }}
              style={[estilos.aba, aba === id && estilos.abaAtiva]}>
              <Texto variante="corpoMedio" cor={aba === id ? "conteudo" : "conteudoSuave"}>
                {rotulo}
              </Texto>
            </Pressable>
          ))}
        </ScrollView>

        {aba === "financeiro" && <AreaFinanceiro lado={{ lado: "empresa", empresaId }} />}

        {aba === "agenda" && <AgendaDaEquipe key={versao} empresaId={empresaId} empresaIdentidadeId={empresaIdentidadeId} aoAgendarCliente={() => setAgendando(true)} />}

        {aba === "fila" && <FilaDeEspera porta="equipe" empresaIdentidadeId={empresaIdentidadeId} euIdentidadeId={empresaIdentidadeId} aoAtender={() => setVersao((atual) => atual + 1)} />}

        {aba === "profissionais" && aberto && (
          <DetalheVinculoTela
            lado={ladoEmpresa}
            vinculoId={aberto}
            aoVoltar={() => setAberto(null)}
            aoMudar={() => {
              void carregar();
              setVersao((atual) => atual + 1);
            }}
          />
        )}
        {aba === "profissionais" && !aberto && convidando && (
          <ConviteProfissional
            empresaId={empresaId}
            aoCancelar={() => setConvidando(false)}
            aoConvidar={(vinculoId) => {
              setConvidando(false);
              void carregar();
              setAberto(vinculoId);
            }}
          />
        )}
        {aba === "profissionais" && !aberto && !convidando && (
          <View style={estilos.coluna}>
            <Botao rotulo="Convidar profissional" onPress={() => setConvidando(true)} />
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            {!vinculos && !erro && <Carregando texto="Carregando profissionais…" />}
            {vinculos && <ListaVinculos itens={vinculos} vazio={{ titulo: "Nenhum profissional ainda", descricao: "Convide quem atende pela empresa pela @usuario. O vínculo só começa quando os dois aceitarem as condições." }} aoAbrir={setAberto} />}
          </View>
        )}
      </Secao>
      {agendando && (
        <FluxoAgendarEquipe
          empresaIdentidadeId={empresaIdentidadeId}
          quem={{ quem: "empresa", empresaId }}
          euIdentidadeId={empresaIdentidadeId}
          aoFechar={() => {
            setAgendando(false);
            setVersao((atual) => atual + 1);
          }}
        />
      )}
    </Tela>
  );
}

function ConviteProfissional({ empresaId, aoCancelar, aoConvidar }: { empresaId: string; aoCancelar: () => void; aoConvidar: (vinculoId: string) => void }) {
  const [nomeUsuario, setNomeUsuario] = useState("");
  const [servicos, setServicos] = useState<{ para: string; lista: ServicoParaProposta[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const usuario = nomeUsuario.trim().replace(/^@/, "");

  async function continuar() {
    setErro(null);
    const resposta = await servicosParaProposta({ lado: "empresa", empresaId }, { nomeUsuario: usuario });
    if (resposta.ok) setServicos({ para: usuario, lista: resposta.dados.servicos });
    else setErro(resposta.mensagem);
  }

  return (
    <Cartao style={estilos.coluna}>
      <Texto variante="subtitulo">Convidar profissional</Texto>
      <CampoTexto rotulo="@usuario do profissional" placeholder="@usuario" autoCapitalize="none" autoCorrect={false} value={nomeUsuario} onChangeText={setNomeUsuario} onSubmitEditing={() => void continuar()} />
      {!servicos && <Botao rotulo="Continuar" aparencia="secundario" disabled={usuario.length < 3} onPress={() => void continuar()} />}
      {erro && !servicos && <Aviso tom="erro">{erro}</Aviso>}
      {servicos && servicos.para === usuario && (
        <EditorProposta
          servicos={servicos.lista}
          modelosPermitidos={["empresa", "negociado"]}
          inicial={rascunhoInicial(null, ["empresa", "negociado"])}
          textoEnviar="Enviar convite"
          enviando={enviando}
          erro={erro}
          aoCancelar={aoCancelar}
          aoEnviar={(condicoes) => {
            setEnviando(true);
            void convidarProfissional(empresaId, { nomeUsuario: usuario, ...condicoes }).then((resposta) => {
              setEnviando(false);
              if (resposta.ok) aoConvidar(resposta.dados.vinculo.id);
              else setErro(resposta.mensagem);
            });
          }}
        />
      )}
      {!servicos && <Botao rotulo="Cancelar" aparencia="discreto" onPress={aoCancelar} />}
    </Cartao>
  );
}

/** Dia ou semana; todos ou um profissional; os da empresa completos, o resto só "Indisponível". */
function AgendaDaEquipe({ empresaId, empresaIdentidadeId, aoAgendarCliente }: { empresaId: string; empresaIdentidadeId: string; aoAgendarCliente: () => void }) {
  const [visao, setVisao] = useState<1 | 7>(1);
  const [de, setDe] = useState(() => dataLocalDoInstante(new Date(), FUSO_PADRAO));
  const [vinculoId, setVinculoId] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<AgendaEquipe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [profissionais, setProfissionais] = useState<{ vinculoId: string; nome: string }[]>([]);
  const [encaixando, setEncaixando] = useState(false);
  const [imprevisto, setImprevisto] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const buscar = useCallback(() => agendaDaEquipe(empresaId, de, visao, vinculoId), [empresaId, de, visao, vinculoId]);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (!resposta.ok) return setErro(resposta.mensagem);
      setErro(null);
      setAgenda(resposta.dados);
      if (!vinculoId) setProfissionais(resposta.dados.profissionais.map((pessoa) => ({ vinculoId: pessoa.vinculoId, nome: pessoa.profissional.nomeExibicao })));
    },
    [vinculoId],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);

  useEffect(() => {
    let ativo = true;
    const ler = () =>
      void buscar().then((resposta) => {
        if (ativo) adotar(resposta);
      });
    ler();
    // Chegou, atrasou: o dia muda sem que esta tela peça. Relido enquanto ela está aberta.
    const relogio = setInterval(ler, 30_000);
    return () => {
      ativo = false;
      clearInterval(relogio);
    };
  }, [buscar, adotar]);

  async function agir(id: string, acao: AcaoPrincipal) {
    setOcupado(id);
    const resposta = await executarAcaoPrincipal(acao, "empresa", id, () => mudarAgendamento("empresa", id, "concluir"));
    setOcupado(null);
    if (!resposta.ok) return Alert.alert("Não foi possível concluir", resposta.mensagem);
    void carregar();
  }

  const datas = datasDaVisao(de, visao);

  return (
    <View style={estilos.coluna}>
      <View style={estilos.linha}>
        {([1, 7] as const).map((opcao) => (
          <Pressable key={opcao} accessibilityRole="button" accessibilityState={{ selected: visao === opcao }} onPress={() => setVisao(opcao)} style={[estilos.chip, visao === opcao && estilos.chipAtivo]}>
            <Texto variante="corpoMedio" cor={visao === opcao ? "marcaConteudo" : "conteudoSuave"}>
              {opcao === 1 ? "Dia" : "Semana"}
            </Texto>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel="Anterior" onPress={() => setDe((atual) => somarDias(atual, -visao))} style={estilos.navegar}>
          <Icone nome="voltar" tamanho={18} />
        </Pressable>
        <Texto variante="corpoForte">{visao === 1 ? rotuloDiaCurto(de) : `${rotuloDiaCurto(de)} – ${rotuloDiaCurto(somarDias(de, 6))}`}</Texto>
        <Pressable accessibilityRole="button" accessibilityLabel="Próximo" onPress={() => setDe((atual) => somarDias(atual, visao))} style={estilos.navegar}>
          <Icone nome="seta" tamanho={18} />
        </Pressable>
      </View>
      {profissionais.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={estilos.linha}>
          {[{ vinculoId: null as string | null, nome: "Todos" }, ...profissionais].map((pessoa) => (
            <Pressable key={pessoa.vinculoId ?? "todos"} accessibilityRole="button" accessibilityState={{ selected: vinculoId === pessoa.vinculoId }} onPress={() => setVinculoId(pessoa.vinculoId)} style={[estilos.chip, vinculoId === pessoa.vinculoId && estilos.chipAtivo]}>
              <Texto variante="pequenoMedio" cor={vinculoId === pessoa.vinculoId ? "marcaConteudo" : "conteudoSuave"}>
                {pessoa.nome}
              </Texto>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={estilos.linha}>
        <Botao rotulo="Agendar cliente" compacto onPress={aoAgendarCliente} />
        <Botao rotulo="Encaixar" aparencia="secundario" compacto onPress={() => setEncaixando(true)} />
        <Botao rotulo="Imprevisto" aparencia="discreto" compacto onPress={() => setImprevisto(true)} />
      </View>

      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!agenda && !erro && <Carregando texto="Carregando agenda da equipe…" />}
      {agenda && agenda.profissionais.length === 0 && <EstadoVazio titulo="Nenhum profissional ativo" descricao="Convide profissionais em “Profissionais”. Quando um vínculo for aceito, a agenda dele aparece aqui." />}
      {agenda?.profissionais.map((pessoa) => (
        <Cartao key={pessoa.vinculoId} style={estilos.coluna}>
          <View style={estilos.linhaEntre}>
            <Texto variante="corpoForte">{pessoa.profissional.nomeExibicao}</Texto>
            {pessoa.status !== "ativo" && (
              <Texto variante="pequeno" cor="conteudoSuave">
                Vínculo encerrado
              </Texto>
            )}
            {textoAtraso(pessoa.atrasoMinutos, "empresa") && (
              <Texto variante="pequeno" cor="aviso">
                {textoAtraso(pessoa.atrasoMinutos, "empresa")}
              </Texto>
            )}
          </View>
          {datas.map((data) => {
            const itens = itensDoDia(pessoa, data, agenda.fusoHorario);
            const grade = gradeDoDia(pessoa.periodos, data);
            return (
              <View key={data} style={estilos.dia}>
                {visao === 7 && <Texto variante="pequenoForte">{rotuloDiaCurto(data)}</Texto>}
                <Texto variante="pequeno" cor="conteudoSuave">
                  {grade ? `Atende ${grade}` : "Não atende pela empresa"}
                </Texto>
                {itens.map((item, indice) =>
                  item.tipo === "agendamento" ? (
                    <View key={item.agendamento.id} style={estilos.coluna}>
                    <Pressable accessibilityRole="button" onPress={() => setAberto(item.agendamento.id)} style={[estilos.item, item.agendamento.status === "cancelado" ? estilos.itemCancelado : estilos.itemProprio]}>
                      <Texto variante="pequenoForte">{faixaDoItem(item, agenda.fusoHorario)}</Texto>
                      <Texto variante="pequeno">
                        {item.agendamento.servico.nome} · {item.agendamento.cliente.nomeExibicao}
                      </Texto>
                      {item.agendamento.status !== "confirmado" && (
                        <Texto variante="pequeno" cor="conteudoSuave">
                          {ROTULO_STATUS_AGENDAMENTO[item.agendamento.status]}
                        </Texto>
                      )}
                      {rotuloEtapa(item.agendamento.operacao?.etapa, "empresa") && <Texto variante="pequenoForte">{rotuloEtapa(item.agendamento.operacao?.etapa, "empresa")}</Texto>}
                    </Pressable>
                    {acaoRapida(item.agendamento) && <Botao rotulo={ROTULO_ACAO_PRINCIPAL[acaoRapida(item.agendamento) as AcaoPrincipal]} compacto carregando={ocupado === item.agendamento.id} onPress={() => void agir(item.agendamento.id, acaoRapida(item.agendamento) as AcaoPrincipal)} />}
                    </View>
                  ) : (
                    <View key={`ocupado-${indice}`} style={[estilos.item, estilos.itemOcupado]}>
                      <Texto variante="pequeno" cor="conteudoSuave">
                        {faixaDoItem(item, agenda.fusoHorario)} · Indisponível
                      </Texto>
                    </View>
                  ),
                )}
              </View>
            );
          })}
        </Cartao>
      ))}
      {encaixando && <FluxoEncaixe porta="equipe" empresaIdentidadeId={empresaIdentidadeId} euIdentidadeId={empresaIdentidadeId} aoFechar={() => setEncaixando(false)} aoCriar={() => void carregar()} />}
      {imprevisto && (
        <FluxoImprevisto
          porta="equipe"
          hoje={dataLocalDoInstante(new Date(), FUSO_PADRAO)}
          profissionais={profissionais}
          aoFechar={() => {
            setImprevisto(false);
            void carregar();
          }}
          aoAbrirAgendamento={(id) => {
            setImprevisto(false);
            setAberto(id);
          }}
        />
      )}
      {aberto && (
        <ModalAgendamento
          papel="empresa"
          agendamentoId={aberto}
          aoFechar={() => {
            setAberto(null);
            void carregar();
          }}
        />
      )}
    </View>
  );
}

/** EMPRESAS em que a pessoa atende (lado do profissional). Os atendimentos de todas ficam na Agenda dela. */
export function TelaVinculos() {
  const [vinculos, setVinculos] = useState<VinculoProfissional[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [aba, setAba] = useState<"empresas" | "financeiro">("empresas");

  const buscar = useCallback(() => listarVinculos({ lado: "profissional" }), []);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (resposta.ok) {
        setVinculos(resposta.dados.itens);
        setErro(null);
      } else setErro(resposta.mensagem);
    },
    [],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  return (
    <Tela aoAtualizar={() => void carregar()}>
      <Secao titulo="Empresas" descricao="Empresas em que você atende: convites, propostas e condições. Os atendimentos de todas ficam na sua Agenda.">
        <View style={estilos.abas} accessibilityRole="tablist">
          {(
            [
              ["empresas", "Empresas"],
              ["financeiro", "Financeiro"],
            ] as const
          ).map(([id, rotulo]) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: aba === id }}
              onPress={() => {
                setAba(id);
                setAberto(null);
              }}
              style={[estilos.aba, aba === id && estilos.abaAtiva]}>
              <Texto variante="corpoMedio" cor={aba === id ? "conteudo" : "conteudoSuave"}>
                {rotulo}
              </Texto>
            </Pressable>
          ))}
        </View>
        {aba === "financeiro" && <AreaFinanceiro lado={{ lado: "profissional" }} />}
        {aba === "empresas" && aberto && <DetalheVinculoTela lado={LADO_PROFISSIONAL} vinculoId={aberto} aoVoltar={() => setAberto(null)} aoMudar={() => void carregar()} />}
        {aba === "empresas" && !aberto && (
          <View style={estilos.coluna}>
            {erro && <Aviso tom="erro">{erro}</Aviso>}
            {!vinculos && !erro && <Carregando texto="Carregando empresas…" />}
            {vinculos && <ListaVinculos itens={vinculos} vazio={{ titulo: "Nenhuma empresa ainda", descricao: "Quando uma empresa convidar você para atender por ela, o convite aparece aqui." }} aoAbrir={setAberto} />}
          </View>
        )}
      </Secao>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  coluna: { gap: Espaco.tres },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  linhaEntre: { alignItems: "baseline", flexDirection: "row", justifyContent: "space-between" },
  abas: { borderBottomColor: Cores.borda, borderBottomWidth: 1, flexDirection: "row", gap: Espaco.um, minWidth: "100%" },
  abasRolagem: { flexGrow: 0 },
  aba: { borderBottomColor: "transparent", borderBottomWidth: 2, justifyContent: "center", minHeight: ALTURA_TOQUE, paddingHorizontal: Espaco.tres },
  abaAtiva: { borderBottomColor: Cores.marca },
  chip: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, justifyContent: "center", minHeight: 40, paddingHorizontal: Espaco.tres },
  chipAtivo: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  navegar: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  dia: { gap: Espaco.um },
  item: { borderRadius: Raio.compacto, gap: Espaco.meio, paddingHorizontal: Espaco.dois, paddingVertical: Espaco.dois },
  itemProprio: { backgroundColor: Cores.marcaSuave, borderLeftColor: Cores.marca, borderLeftWidth: 4 },
  itemCancelado: { backgroundColor: Cores.superficieSuave, borderLeftColor: Cores.borda, borderLeftWidth: 4 },
  itemOcupado: { backgroundColor: Cores.superficieSuave },
});
