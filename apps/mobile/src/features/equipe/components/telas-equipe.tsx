import { dataLocalDoInstante, horarioLocal, somarDias, type Agendamento, type AgendaEquipe, type IdentidadeVisivel, type PapelNoAgendamento, type ServicoParaProposta, type VinculoProfissional } from "@jaa/contratos";
import { ListaAgenda } from "@/features/agenda/components/lista-agenda";
import { AbasAgenda } from "@/features/agenda/components/visual-agenda";
import { useAgendaAtualizada } from "@/features/agenda/hooks/use-agenda-atualizada";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { SeloEstado } from "@/features/atendimentos/components/selo-estado";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AvatarIdentidade } from "@/components/ui/avatar";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, EstadoVazio, Secao } from "@/components/ui/superficies";
import { Tela } from "@/components/ui/tela";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import { ModalAgendamento } from "@/features/agendamentos/components/agendamento-na-conversa";
import { mudarAgendamento } from "@/features/agendamentos/lib/api-agendamentos";
import { FluxoEncaixe, FluxoImprevisto } from "@/features/atendimentos/components/ferramentas-do-dia";
import { AreaFinanceiro } from "@/features/financeiro/components/area-financeiro";
import { executarAcaoPrincipal } from "@/features/atendimentos/components/operacao-do-atendimento";
import { ROTULO_ACAO_PRINCIPAL, acaoRapida, textoAtraso, type AcaoPrincipal } from "@/features/atendimentos/lib/apresentacao-atendimento";
import { agendaDaEquipe, convidarProfissional, listarVinculos, servicosParaProposta } from "../lib/api-equipe";
import { datasDaVisao, faixaDoItem, gradeDoDia, itensDoDia, rascunhoInicial, rotuloDiaCurto, textoDaGrade } from "../lib/equipe";
import { EditorProposta } from "./editor-proposta";
import { EscolherProfissional } from "./escolher-profissional";
import { ServicosDaEmpresa } from "./servicos-da-empresa";
import { DetalheVinculoTela, ListaVinculos } from "./vinculos";
import { useAvisosDaEquipe } from "../hooks/use-avisos-da-equipe";

const FUSO_PADRAO = "America/Sao_Paulo";
const LADO_PROFISSIONAL = { lado: "profissional" } as const;

/**
 * EQUIPE da empresa (capacidade `equipe`), a mesma da Web: os Profissionais (convite, propostas, vínculos) e o
 * Financeiro. Os atendimentos ficam todos na aba Agenda (unificada). Uma coisa por vez: lista, convite ou um vínculo.
 */
export function TelaEquipe({ empresaId, empresaIdentidadeId }: { empresaId: string; empresaIdentidadeId: string }) {
  const [aba, setAba] = useState<"profissionais" | "financeiro">("profissionais");
  // Estável entre renders: o detalhe relê o vínculo quando o LADO muda, não a cada pintura.
  const ladoEmpresa = useMemo(() => ({ lado: "empresa" as const, empresaId }), [empresaId]);
  const [vinculos, setVinculos] = useState<VinculoProfissional[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [convidando, setConvidando] = useState(false);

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
  // Aceite, recusa, contraproposta ou encerramento do outro lado: a lista acompanha sem atualizar à mão.
  useAvisosDaEquipe(() => void carregar());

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
      <Secao titulo="Equipe" descricao="Profissionais que atendem pela empresa e o financeiro com cada um. Os atendimentos ficam na Agenda.">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={estilos.abasRolagem} contentContainerStyle={estilos.abas} accessibilityRole="tablist">
          {(
            [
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

        {aba === "profissionais" && aberto && (
          <DetalheVinculoTela
            lado={ladoEmpresa}
            vinculoId={aberto}
            aoVoltar={() => setAberto(null)}
            aoMudar={() => void carregar()}
          />
        )}
        {aba === "profissionais" && !aberto && convidando && (
          <ConviteProfissional
            empresaId={empresaId}
            empresaIdentidadeId={empresaIdentidadeId}
            vinculos={vinculos}
            aoAbrirVinculo={(vinculoId) => {
              setConvidando(false);
              setAberto(vinculoId);
            }}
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
    </Tela>
  );
}

/**
 * (Como na Web) CONVITE: quem vai atender (sugestões por nome ou @usuario) e a primeira proposta. Faltou
 * serviço? "Serviços da empresa" abre o mesmo cadastro da Agenda por cima, sem perder o que foi preenchido.
 */
function ConviteProfissional({
  empresaId,
  empresaIdentidadeId,
  vinculos,
  aoCancelar,
  aoConvidar,
  aoAbrirVinculo,
}: {
  empresaId: string;
  empresaIdentidadeId: string;
  vinculos: readonly VinculoProfissional[] | null;
  aoCancelar: () => void;
  aoConvidar: (vinculoId: string) => void;
  aoAbrirVinculo: (vinculoId: string) => void;
}) {
  const [pessoa, setPessoa] = useState<IdentidadeVisivel | null>(null);
  const [servicos, setServicos] = useState<{ para: string; lista: ServicoParaProposta[] } | null>(null);
  const [gerenciandoServicos, setGerenciandoServicos] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregarServicos = useCallback(
    async (nomeUsuario: string) => {
      const resposta = await servicosParaProposta({ lado: "empresa", empresaId }, { nomeUsuario });
      if (resposta.ok) setServicos({ para: nomeUsuario, lista: resposta.dados.servicos });
      else setErro(resposta.mensagem);
    },
    [empresaId],
  );

  function escolher(escolhida: IdentidadeVisivel) {
    setErro(null);
    setPessoa(escolhida);
    setServicos(null);
    void carregarServicos(escolhida.nomeUsuario);
  }

  return (
    <Cartao style={estilos.coluna}>
      <Texto variante="subtitulo">Convidar profissional</Texto>
      {!pessoa ? (
        <EscolherProfissional euIdentidadeId={empresaIdentidadeId} vinculos={vinculos} aoEscolher={escolher} aoAbrirVinculo={aoAbrirVinculo} />
      ) : (
        <View style={estilos.escolhido}>
          <AvatarIdentidade identidade={pessoa} />
          <View style={estilos.flex}>
            <Texto variante="corpoMedio" numberOfLines={1}>
              {pessoa.nomeExibicao}
            </Texto>
            <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
              @{pessoa.nomeUsuario}
            </Texto>
          </View>
          <Botao rotulo="Trocar" aparencia="discreto" compacto disabled={enviando} onPress={() => setPessoa(null)} />
        </View>
      )}
      {erro && !servicos && <Aviso tom="erro">{erro}</Aviso>}
      {pessoa && !servicos && !erro && <Carregando texto="Carregando os serviços…" />}
      {pessoa && servicos && servicos.para === pessoa.nomeUsuario && (
        <EditorProposta
          servicos={servicos.lista}
          modelosPermitidos={["empresa", "negociado"]}
          inicial={rascunhoInicial(null, ["empresa", "negociado"])}
          textoEnviar="Enviar convite"
          enviando={enviando}
          erro={erro}
          aoGerenciarServicos={() => setGerenciandoServicos(true)}
          aoCancelar={aoCancelar}
          aoEnviar={(condicoes) => {
            setEnviando(true);
            void convidarProfissional(empresaId, { nomeUsuario: pessoa.nomeUsuario, ...condicoes }).then((resposta) => {
              setEnviando(false);
              if (resposta.ok) aoConvidar(resposta.dados.vinculo.id);
              else setErro(resposta.mensagem);
            });
          }}
        />
      )}
      {!servicos && <Botao rotulo="Cancelar" aparencia="discreto" onPress={aoCancelar} />}
      {gerenciandoServicos && pessoa && (
        <ServicosDaEmpresa
          aoFechar={() => {
            setGerenciandoServicos(false);
            void carregarServicos(pessoa.nomeUsuario);
          }}
        />
      )}
    </Cartao>
  );
}

type VisaoAgenda = "dia" | "semana" | "mes" | "proximos" | "anteriores";
const VISOES: readonly (readonly [VisaoAgenda, string])[] = [
  ["dia", "Dia"],
  ["semana", "Semana"],
  ["mes", "Mês"],
  ["proximos", "Próximos"],
  ["anteriores", "Histórico"],
];
const doisDigitos = (numero: number) => String(numero).padStart(2, "0");
const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const contar = (quantos: number) => (quantos === 0 ? "Nenhum agendamento" : quantos === 1 ? "1 agendamento" : `${quantos} agendamentos`);
const naoCancelado = (agendamento: Agendamento) => agendamento.status !== "cancelado";

function periodoDaVisao(visao: VisaoAgenda, de: string): { inicio: string; dias: number } {
  if (visao === "semana") return { inicio: de, dias: 7 };
  if (visao === "mes") {
    const ano = Number(de.slice(0, 4));
    const mes = Number(de.slice(5, 7));
    return { inicio: `${ano}-${doisDigitos(mes)}-01`, dias: diasNoMes(ano, mes) };
  }
  return { inicio: de, dias: 1 };
}

/**
 * AGENDA UNIFICADA da empresa (aba Agenda), a mesma da Web: todos os atendimentos feitos por meio dela, por
 * profissional ("Todos os profissionais" ou um só); a empresa nunca vira "mais um profissional" — os DIRETOS da
 * agenda dela ficam num bloco à parte. De cada profissional, só o que é DESTA empresa (o resto: "Indisponível",
 * decidido no servidor). Sincroniza sem puxar: avisos da equipe e `agenda:atualizada`, e ao reconectar.
 */
export function AgendaUnificada({ empresaId, empresaIdentidadeId }: { empresaId: string; empresaIdentidadeId: string }) {
  const hoje = dataLocalDoInstante(new Date(), FUSO_PADRAO);
  const [visao, setVisao] = useState<VisaoAgenda>("dia");
  const [de, setDe] = useState(hoje);
  const [vinculoId, setVinculoId] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<{ chave: string; dados: AgendaEquipe } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<{ id: string; papel: PapelNoAgendamento } | null>(null);
  const [profissionais, setProfissionais] = useState<{ vinculoId: string; nome: string }[]>([]);
  const [encaixando, setEncaixando] = useState(false);
  const [imprevisto, setImprevisto] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [versaoLista, setVersaoLista] = useState(0);

  const emLista = visao === "proximos" || visao === "anteriores";
  const periodo = periodoDaVisao(visao, de);
  const chave = `${periodo.inicio}|${periodo.dias}|${vinculoId ?? ""}`;

  const carregar = useCallback(async () => {
    if (emLista) return;
    const resposta = await agendaDaEquipe(empresaId, periodo.inicio, periodo.dias, vinculoId);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setErro(null);
    setAgenda({ chave, dados: resposta.dados });
    if (!vinculoId) setProfissionais(resposta.dados.profissionais.map((pessoa) => ({ vinculoId: pessoa.vinculoId, nome: pessoa.profissional.nomeExibicao })));
  }, [emLista, empresaId, periodo.inicio, periodo.dias, vinculoId, chave]);

  // Vínculo aceito/encerrado, agendamento novo, chegada/início/conclusão do outro lado: relê na hora.
  useAvisosDaEquipe(() => {
    void carregar();
    setVersaoLista((atual) => atual + 1);
  }, true);
  useAgendaAtualizada(() => {
    void carregar();
    setVersaoLista((atual) => atual + 1);
  });

  useEffect(() => {
    void Promise.resolve().then(carregar);
    // Só o DIA DE HOJE muda com o relógio (atraso de quem está em atendimento): relido a cada minuto, com o app à vista.
    if (visao !== "dia" || de !== hoje) return;
    const relogio = setInterval(() => {
      if (AppState.currentState === "active") void carregar();
    }, 60_000);
    return () => clearInterval(relogio);
  }, [carregar, visao, de, hoje]);

  async function agir(agendamento: Agendamento, acao: AcaoPrincipal) {
    setOcupado(agendamento.id);
    const papel = agendamento.papel;
    const resposta = await executarAcaoPrincipal(acao, papel, agendamento.id, () => mudarAgendamento(papel, agendamento.id, "concluir"));
    setOcupado(null);
    if (!resposta.ok) return Alert.alert("Não foi possível concluir", resposta.mensagem);
    void carregar();
  }

  const andar = (sentido: 1 | -1) => {
    if (visao === "mes") {
      const ano = Number(de.slice(0, 4));
      const mes = Number(de.slice(5, 7)) + sentido;
      setDe(mes === 0 ? `${ano - 1}-12-01` : mes === 13 ? `${ano + 1}-01-01` : `${ano}-${doisDigitos(mes)}-01`);
    } else setDe((atual) => somarDias(atual, sentido * (visao === "semana" ? 7 : 1)));
  };
  const titulo = visao === "mes" ? rotuloMes({ ano: Number(de.slice(0, 4)), mes: Number(de.slice(5, 7)) }) : visao === "semana" ? `${rotuloDiaCurto(de)} – ${rotuloDiaCurto(somarDias(de, 6))}` : rotuloDiaCurto(de);
  const dados = agenda && agenda.chave === chave ? agenda.dados : null;
  const datas = datasDaVisao(de, visao === "semana" ? 7 : 1);
  const abrir = (agendamento: Agendamento) => setAberto({ id: agendamento.id, papel: agendamento.papel });

  const itemAgendamento = (agendamento: Agendamento, compacto: boolean) => (
    <View key={agendamento.id} style={estilos.coluna}>
      <Pressable accessibilityRole="button" onPress={() => abrir(agendamento)} style={[estilos.item, agendamento.status === "cancelado" ? estilos.itemCancelado : estilos.itemProprio]}>
        <View style={estilos.linhaEntre}>
          <Texto variante="corpoForte" style={estilos.flexivel}>
            {horarioLocal(new Date(agendamento.inicio), agendamento.fusoHorario).hora}–{horarioLocal(new Date(agendamento.fim), agendamento.fusoHorario).hora}
          </Texto>
          {!compacto && <Texto variante="corpoForte">{formatarPrecoCentavos(agendamento.servico.precoCentavos)}</Texto>}
        </View>
        <Texto variante="pequeno">{agendamento.servico.nome}</Texto>
        <Texto variante="pequeno" cor="conteudoSuave">
          {agendamento.cliente.nomeExibicao}
          {agendamento.clienteExterno ? " · sem conta" : ""}
        </Texto>
        <SeloEstado agendamento={agendamento} />
      </Pressable>
      {acaoRapida(agendamento) && <Botao rotulo={ROTULO_ACAO_PRINCIPAL[acaoRapida(agendamento) as AcaoPrincipal]} compacto carregando={ocupado === agendamento.id} onPress={() => void agir(agendamento, acaoRapida(agendamento) as AcaoPrincipal)} />}
    </View>
  );

  return (
    <View style={estilos.coluna}>
      <AbasAgenda rotulo="Como ver a agenda" opcoes={VISOES} valor={visao} aoMudar={setVisao} />
      {!emLista && (
        <View style={estilos.linha}>
          <Pressable accessibilityRole="button" accessibilityLabel="Anterior" onPress={() => andar(-1)} style={estilos.navegar}>
            <Icone nome="voltar" tamanho={18} />
          </Pressable>
          <Texto variante="corpoForte" style={estilos.tituloPeriodo}>
            {titulo.charAt(0).toUpperCase() + titulo.slice(1)}
          </Texto>
          <Pressable accessibilityRole="button" accessibilityLabel="Próximo" onPress={() => andar(1)} style={estilos.navegar}>
            <Icone nome="seta" tamanho={18} />
          </Pressable>
          {de !== hoje && visao !== "mes" && <Botao rotulo="Hoje" aparencia="discreto" compacto onPress={() => setDe(hoje)} />}
        </View>
      )}
      {!emLista && profissionais.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={estilos.linha}>
          {[{ vinculoId: null as string | null, nome: "Todos os profissionais" }, ...profissionais].map((pessoa) => (
            <Pressable key={pessoa.vinculoId ?? "todos"} accessibilityRole="button" accessibilityState={{ selected: vinculoId === pessoa.vinculoId }} onPress={() => setVinculoId(pessoa.vinculoId)} style={[estilos.chip, vinculoId === pessoa.vinculoId && estilos.chipAtivo]}>
              <Texto variante="pequenoMedio" cor={vinculoId === pessoa.vinculoId ? "marcaConteudo" : "conteudoSuave"}>
                {pessoa.nome}
              </Texto>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {!emLista && (
        <View style={estilos.linha}>
          <Botao rotulo="Encaixar" aparencia="secundario" compacto onPress={() => setEncaixando(true)} />
          <Botao rotulo="Imprevisto" aparencia="discreto" compacto onPress={() => setImprevisto(true)} />
        </View>
      )}

      {emLista && <ListaAgenda key={`${visao}-${versaoLista}`} situacao={visao} empresaId={empresaId} />}
      {!emLista && erro && <Aviso tom="erro">{erro}</Aviso>}
      {!emLista && !dados && !erro && <Carregando texto="Carregando a agenda…" />}

      {dados && visao === "mes" && (
        <MesUnificado
          agenda={dados}
          inicio={periodo.inicio}
          hoje={hoje}
          aoAbrirDia={(dia) => {
            setDe(dia);
            setVisao("dia");
          }}
        />
      )}

      {dados && (visao === "dia" || visao === "semana") && dados.profissionais.length === 0 && (dados.diretos ?? []).length === 0 && (
        <EstadoVazio titulo="Nenhum profissional ativo" descricao="Convide profissionais em Equipe → Profissionais. Quando um vínculo for aceito, os atendimentos dele aparecem aqui." />
      )}
      {dados &&
        (visao === "dia" || visao === "semana") &&
        dados.profissionais.map((pessoa) => {
          const doPeriodo = datas.flatMap((data) => itensDoDia(pessoa, data, dados.fusoHorario)).flatMap((item) => (item.tipo === "agendamento" && naoCancelado(item.agendamento) ? [item.agendamento] : []));
          const gradeHoje = visao === "dia" ? gradeDoDia(pessoa.periodos, de) : null;
          return (
            <Cartao key={pessoa.vinculoId} style={estilos.coluna}>
              <View style={estilos.linhaEntre}>
                {/* Foto do perfil que a empresa pode ver; sem foto, as iniciais (o mesmo avatar do app inteiro). */}
                <AvatarIdentidade identidade={{ identidadeId: pessoa.profissional.identidadeId, nomeExibicao: pessoa.profissional.nomeExibicao, tipo: "pessoal" }} fotoUrl={pessoa.fotoUrl ?? null} />
                <View style={estilos.flexivel}>
                  <Texto variante="corpoForte">{pessoa.profissional.nomeExibicao}</Texto>
                  <Texto variante="pequeno" cor="conteudoSuave">
                    {visao === "semana" ? (pessoa.periodos.length > 0 ? `Atende ${textoDaGrade(pessoa.periodos)}` : "Sem horários pela empresa") : gradeHoje ? `Atende ${gradeHoje}` : "Não atende pela empresa neste dia"}
                  </Texto>
                </View>
                <Texto variante="pequenoMedio" cor="conteudoSuave">
                  {contar(doPeriodo.length)}
                </Texto>
              </View>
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
              {datas.map((data) => {
                const itens = itensDoDia(pessoa, data, dados.fusoHorario);
                return (
                  <View key={data} style={estilos.dia}>
                    {visao === "semana" && <Texto variante="pequenoForte">{rotuloDiaCurto(data)}</Texto>}
                    {/* No dia, a contagem do cabeçalho já diz "Nenhum agendamento"; na semana, cada dia diz o seu. */}
                    {visao === "semana" && itens.length === 0 && (
                      <Texto variante="pequeno" cor="conteudoSuave">
                        Nenhum agendamento
                      </Texto>
                    )}
                    {itens.map((item, indice) =>
                      item.tipo === "agendamento" ? (
                        itemAgendamento(item.agendamento, visao === "semana")
                      ) : (
                        <View key={`ocupado-${indice}`} style={[estilos.item, estilos.itemOcupado]}>
                          <Texto variante="pequeno" cor="conteudoSuave">
                            {faixaDoItem(item, dados.fusoHorario)} · Indisponível
                          </Texto>
                        </View>
                      ),
                    )}
                  </View>
                );
              })}
            </Cartao>
          );
        })}
      {dados && (visao === "dia" || visao === "semana") && (dados.diretos ?? []).some((agendamento) => datas.includes(agendamento.data)) && (
        <Cartao style={estilos.coluna}>
          <Texto variante="corpoForte">Atendimentos da agenda da empresa</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            Marcados direto na agenda da empresa, sem um profissional da equipe. Continuam com as mesmas ações de sempre.
          </Texto>
          {(dados.diretos ?? []).filter((agendamento) => datas.includes(agendamento.data)).map((agendamento) => itemAgendamento(agendamento, false))}
        </Cartao>
      )}

      {encaixando && <FluxoEncaixe porta="equipe" empresaIdentidadeId={empresaIdentidadeId} euIdentidadeId={empresaIdentidadeId} aoFechar={() => setEncaixando(false)} aoCriar={() => void carregar()} />}
      {imprevisto && (
        <FluxoImprevisto
          porta="equipe"
          hoje={hoje}
          profissionais={profissionais}
          aoFechar={() => {
            setImprevisto(false);
            void carregar();
          }}
          aoAbrirAgendamento={(id) => {
            setImprevisto(false);
            setAberto({ id, papel: "empresa" });
          }}
        />
      )}
      {aberto && (
        <ModalAgendamento
          papel={aberto.papel}
          agendamentoId={aberto.id}
          aoFechar={() => {
            setAberto(null);
            void carregar();
          }}
        />
      )}
    </View>
  );
}

/** O MÊS: quantos atendimentos (não cancelados) cada dia tem, somando profissionais e diretos. Tocar abre o dia. */
function MesUnificado({ agenda, inicio, hoje, aoAbrirDia }: { agenda: AgendaEquipe; inicio: string; hoje: string; aoAbrirDia: (data: string) => void }) {
  const contagem = new Map<string, number>();
  const somar = (agendamento: Agendamento) => {
    if (naoCancelado(agendamento)) contagem.set(agendamento.data, (contagem.get(agendamento.data) ?? 0) + 1);
  };
  for (const pessoa of agenda.profissionais) for (const item of pessoa.itens) if (item.tipo === "agendamento") somar(item.agendamento);
  for (const agendamento of agenda.diretos ?? []) somar(agendamento);
  return (
    <Cartao style={estilos.coluna}>
      <View style={estilos.semanaMes}>
        {["D", "S", "T", "Q", "Q", "S", "S"].map((letra, indice) => (
          <Texto key={indice} variante="pequenoForte" cor="conteudoSuave" style={estilos.celulaMes}>
            {letra}
          </Texto>
        ))}
      </View>
      {semanasDoMes({ ano: Number(inicio.slice(0, 4)), mes: Number(inicio.slice(5, 7)) }).map((semana, linha) => (
        <View key={linha} style={estilos.semanaMes}>
          {semana.map((data, posicao) => {
            if (!data) return <View key={posicao} style={estilos.celulaMes} />;
            const quantos = contagem.get(data) ?? 0;
            return (
              <Pressable
                key={data}
                accessibilityRole="button"
                accessibilityLabel={`${rotuloDiaCurto(data)}: ${contar(quantos)}`}
                onPress={() => aoAbrirDia(data)}
                style={[estilos.celulaMes, estilos.diaMes, quantos > 0 && estilos.diaMesComAtendimento, data === hoje && estilos.diaMesHoje]}
              >
                <Texto variante="corpoForte">{Number(data.slice(8, 10))}</Texto>
                {quantos > 0 && (
                  <Texto variante="mini" cor="marcaSuaveConteudo">
                    {quantos}
                  </Texto>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </Cartao>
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
  // A empresa propôs, aceitou ou encerrou: a lista acompanha sem atualizar à mão.
  useAvisosDaEquipe(() => void carregar());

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
  flex: { flex: 1, minWidth: 0 },
  escolhido: { alignItems: "center", backgroundColor: Cores.superficieSuave, borderRadius: Raio.bloco, flexDirection: "row", gap: Espaco.tres, padding: Espaco.tres },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  linhaEntre: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, justifyContent: "space-between" },
  flexivel: { flex: 1, minWidth: 0 },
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
  tituloPeriodo: { flexShrink: 1, textAlign: "center" },
  semanaMes: { flexDirection: "row", gap: Espaco.um },
  celulaMes: { alignItems: "center", flex: 1, justifyContent: "center", minHeight: 44 },
  diaMes: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1 },
  diaMesComAtendimento: { backgroundColor: Cores.marcaSuave },
  diaMesHoje: { borderColor: Cores.ouro, borderWidth: 2 },
});
