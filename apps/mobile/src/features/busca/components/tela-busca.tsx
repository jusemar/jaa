import {
  FILTROS_TIPO_BUSCA,
  RAIOS_BUSCA_PROFISSIONAIS_KM,
  ROTULO_FILTRO_TIPO_BUSCA,
  TEXTO_BUSCA_AMPLIADA,
  TERMO_BUSCA_TAMANHO_MINIMO,
  TEXTO_SUGESTOES_ATIVIDADE,
  TITULO_SUGESTOES_ATIVIDADE,
  blocosComResultado,
  formatarDuracaoMinutos,
  rotuloDistanciaBusca,
  rotuloDoBloco,
  rotuloDoFiltro,
  rotuloEntregaBusca,
  rotuloFuncionamentoBusca,
  sugestoesDeAtividade,
  textoBuscaSemLocal,
  textoBuscaSemResultados,
  type AgendarPelaBusca,
  type BlocoBusca,
  type CatalogoTiposEmpresa,
  type FiltroTipoBusca,
  type FiltrosBusca,
  type IdentidadeVisivel,
  type IntencaoProfissional,
  type ItemProfissionalBusca,
  type LocalBusca,
  type TipoBlocoBusca,
} from "@jaa/contratos";
import { Image } from "expo-image";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AvatarIdentidade } from "@/components/ui/avatar";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";
import { salvarContato } from "@/features/contatos/lib/api-contatos";
import { rotaDaConversa } from "@/features/conversas/lib/abrir-conversa";
import { abrirConversaDireta, enviarMensagem } from "@/features/conversas/lib/api-conversas";
import { arquivarEndereco, listarEnderecos } from "@/features/enderecos/lib/api-enderecos";
import { obterBase } from "@/features/entregas/lib/api-entregas-empresa";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";
import { buscarPerfilProfissional } from "@/features/profissional/lib/api-perfil-profissional";
import { useBuscaUnificada } from "../hooks/use-busca-unificada";
import { buscarLocais, buscarRegiaoDoPonto, listarTiposParaFiltro } from "../lib/api-busca";
import { FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";
import { FluxoAgendarEquipe } from "@/features/equipe/components/fluxo-agendar-equipe";
import { MAXIMO_SELECIONADOS, alternarSelecionado, aoTocarServico, comoLocalCadastrado, localDaEmpresa, localEfetivo, locaisDaPessoa, semOEndereco, type DestinoDaBusca, type LocalCadastrado } from "../lib/apresentacao-busca";
import { enviarParaSelecionados, type SituacaoEnvio } from "../lib/enviar-para-selecionados";
import { guardarEscolhaDoLocal, lerEscolhaDoLocal } from "../lib/local-da-busca";
import { gerarIdCliente } from "@/lib/id-cliente";

/*
 * PESQUISAR NO JAAA no app: a pesquisa ocupa a tela. A mesma lógica da Web — até 3 cards por bloco em "Todos",
 * o TOTAL real entre parênteses (também nas abas), categoria vazia escondida, atividades sugeridas em seção
 * própria, a lista paginada dentro de cada tipo —, as mesmas rotas e contratos.
 *
 * Inclui a busca de profissionais, que antes só existia na Web: intenções, cobertura real, "enviar para vários".
 * Tudo é JavaScript sobre módulos que o binário já tem (expo-location, expo-secure-store): não exige APK novo.
 */

const VAZIO: FiltrosBusca = {};

export function TelaBusca() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { ativa } = useIdentidadeAtiva();
  const identidadeId = ativa?.identidadeId ?? "";
  const [termo, setTermo] = useState("");
  const [tipo, setTipo] = useState<FiltroTipoBusca>("todos");
  const [filtrosPorTipo, setFiltrosPorTipo] = useState<Partial<Record<FiltroTipoBusca, FiltrosBusca>>>({});
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [escolhendoLocal, setEscolhendoLocal] = useState(false);
  // Serviço agendável tocado: o agendar abre SOBRE a busca, no serviço escolhido; fechar devolve a busca como estava.
  const [agendando, setAgendando] = useState<AgendarPelaBusca | null>(null);
  // A escolha é DA IDENTIDADE que a fez: trocando de conta/identidade, nada é herdado.
  // `valor` null = nada guardado (vale a sugestão); `{ local: null }` = "Buscar sem local", que também fica guardado.
  const [escolha, setEscolha] = useState<{ dono: string; valor: { local: LocalCadastrado | null } } | null>(null);
  const escolhido = escolha && escolha.dono === identidadeId ? escolha.valor : null;
  const [cadastrados, setCadastrados] = useState<{ dono: string; locais: LocalCadastrado[] } | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [salvos, setSalvos] = useState<string[]>([]);
  const [selecionando, setSelecionando] = useState(false);
  const [selecionados, setSelecionados] = useState<string[]>([]);

  useEffect(() => {
    if (!identidadeId) return;
    let ativo = true;
    void lerEscolhaDoLocal(identidadeId).then((guardada) => {
      if (ativo && guardada) setEscolha((atual) => (atual && atual.dono === identidadeId ? atual : { dono: identidadeId, valor: guardada }));
    });
    return () => {
      ativo = false;
    };
  }, [identidadeId]);

  const empresaId = ativa?.tipo === "empresarial" ? ativa.empresa.id : null;
  useEffect(() => {
    if (!identidadeId) return;
    let ativo = true;
    const carregar = async (): Promise<LocalCadastrado[]> => {
      if (empresaId) {
        const base = await obterBase(empresaId);
        return localDaEmpresa(base.ok ? base.dados : null);
      }
      const [enderecos, perfil] = await Promise.all([listarEnderecos(), buscarPerfilProfissional()]);
      return locaisDaPessoa(enderecos.ok ? enderecos.dados.enderecos : [], perfil.ok ? (perfil.dados.perfil?.base ?? null) : null);
    };
    void carregar().then((locais) => {
      if (ativo) setCadastrados({ dono: identidadeId, locais });
    });
    return () => {
      ativo = false;
    };
  }, [identidadeId, empresaId]);

  // Sem escolha ainda: o primeiro lugar cadastrado serve de sugestão. Nunca GPS sem a pessoa pedir.
  const locaisDaIdentidade = cadastrados && cadastrados.dono === identidadeId ? cadastrados.locais : null;
  const local = localEfetivo(escolhido, locaisDaIdentidade);
  const filtros = filtrosPorTipo[tipo] ?? VAZIO;
  const { resposta, buscando, carregandoMais, erro, carregarMais, valido, totais } = useBuscaUnificada({ termo, tipo, local, filtros });

  function escolherLocal(novo: LocalBusca | LocalCadastrado | null) {
    const escolhidoAgora = novo ? comoLocalCadastrado(novo) : null;
    setEscolha({ dono: identidadeId, valor: { local: escolhidoAgora } });
    void guardarEscolhaDoLocal(identidadeId, escolhidoAgora);
    setEscolhendoLocal(false);
  }

  /*
   * EXCLUIR um endereço salvo pelo "Onde buscar" (o mesmo arquivamento de Meus endereços, `DELETE /enderecos/:id`):
   * diferente de "Buscar sem local", que só tira a seleção. A lista só muda depois do servidor; se era o local
   * escolhido, a busca volta para a sugestão. Devolve a mensagem de erro, ou null quando deu certo.
   */
  async function removerEndereco(enderecoId: string): Promise<string | null> {
    const resposta = await arquivarEndereco(enderecoId);
    if (!resposta.ok) return resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem;
    setCadastrados((atuais) => (atuais && atuais.dono === identidadeId ? { dono: identidadeId, locais: semOEndereco(atuais.locais, enderecoId) } : atuais));
    return null;
  }

  function trocarTipo(novo: FiltroTipoBusca) {
    setTipo(novo);
    setFiltrosAbertos(false);
    setSelecionando(false);
    setSelecionados([]);
  }

  async function abrir(destino: DestinoDaBusca) {
    setErroAcao(null);
    setAbrindo(true);
    try {
      const aberta = await abrirConversaDireta(destino.nomeUsuario);
      if (!aberta.ok) {
        setErroAcao(aberta.mensagem);
        return;
      }
      const outra = aberta.dados.participantes.find((participante) => participante.identidadeId !== identidadeId);
      if (!outra) return;
      const contexto = destino.tipo === "cardapio" ? { abrirCardapio: true, ...(destino.produtoId ? { produtoId: destino.produtoId } : {}) } : {};
      // A busca FICA na pilha (montada: termo, aba, filtros, páginas e rolagem): voltar da conversa volta a ela.
      router.push(rotaDaConversa(aberta.dados.id, outra, undefined, contexto));
    } finally {
      setAbrindo(false);
    }
  }

  async function salvar(identidade: string) {
    const resultado = await salvarContato(identidade);
    if (!resultado.ok) {
      setErroAcao(resultado.mensagem);
      return;
    }
    setErroAcao(null);
    setSalvos((atual) => [...atual, identidade]);
  }

  const botaoSalvar = (identidade: IdentidadeVisivel, ehContato: boolean): ReactNode =>
    ehContato || salvos.includes(identidade.identidadeId) ? null : <Botao aparencia="secundario" compacto rotulo="Salvar" accessibilityLabel={`Salvar ${identidade.nomeExibicao} nos contatos`} onPress={() => void salvar(identidade.identidadeId)} />;

  function cardsDe(bloco: BlocoBusca): ReactNode {
    switch (bloco.tipo) {
      case "pessoas":
        return bloco.itens.map((item) => {
          const ehContato = item.ehContato || salvos.includes(item.identidade.identidadeId);
          return (
            <Cartao key={item.identidade.identidadeId} inicio={<AvatarIdentidade identidade={item.identidade} />} titulo={item.apelido ?? item.identidade.nomeExibicao} selo={ehContato ? "Contato" : null} linhas={[`@${item.identidade.nomeUsuario}`]} aoTocar={() => void abrir({ tipo: "conversa", nomeUsuario: item.identidade.nomeUsuario })} acao={botaoSalvar(item.identidade, ehContato)} />
          );
        });
      case "empresas":
        return bloco.itens.map((item) => (
          <Cartao
            key={item.identidade.identidadeId}
            inicio={<AvatarIdentidade identidade={item.identidade} />}
            titulo={item.apelido ?? item.identidade.nomeExibicao}
            selo={item.ehContato ? "Contato" : null}
            linhas={[juntar(item.tipo, rotuloDistanciaBusca(item.distanciaAproximadaMetros), rotuloFuncionamentoBusca(item.funcionamento)), rotuloEntregaBusca(item.entrega, item.retirada)]}
            aoTocar={() => void abrir(item.temCatalogo ? { tipo: "cardapio", nomeUsuario: item.identidade.nomeUsuario } : { tipo: "conversa", nomeUsuario: item.identidade.nomeUsuario })}
            acao={botaoSalvar(item.identidade, item.ehContato)}
          />
        ));
      case "profissionais":
        return bloco.itens.map((item) => <CartaoProfissional key={item.identidadeId} item={item} selecionando={selecionando} marcado={selecionados.includes(item.identidadeId)} aoTocar={() => (selecionando ? setSelecionados((atuais) => alternarSelecionado(atuais, item.identidadeId)) : void abrir({ tipo: "conversa", nomeUsuario: item.nomeUsuario }))} />);
      case "servicos":
        return bloco.itens.map((item) => (
          <Cartao
            key={item.chave}
            inicio={<AvatarIdentidade identidade={item.prestador} />}
            titulo={item.nome}
            linhas={[juntar(item.prestador.nomeExibicao, item.profissional?.nomeExibicao), juntar(formatarDuracaoMinutos(item.duracaoMinutos), rotuloDistanciaBusca(item.distanciaAproximadaMetros), item.disponivelAgora === null ? null : item.disponivelAgora ? "Atendendo agora" : "Fora do horário")]}
            direita={formatarPrecoCentavos(item.precoCentavos)}
            aoTocar={() => {
              // Só uma PESSOA marca como cliente (como no botão "Agendar" da conversa).
              const destino = aoTocarServico(item, ativa?.tipo === "pessoal");
              if (destino.tipo === "agendar") setAgendando(destino.agendar);
              else void abrir(destino);
            }}
          />
        ));
      case "produtos":
        return bloco.itens.map((item) => (
          <Cartao
            key={item.produtoId}
            inicio={item.imagemUrl ? <Image source={{ uri: item.imagemUrl }} style={estilos.miniatura} contentFit="cover" /> : <AvatarIdentidade identidade={item.empresa} />}
            titulo={item.nome}
            linhas={[juntar(item.empresa.nomeExibicao, rotuloDistanciaBusca(item.distanciaAproximadaMetros), rotuloFuncionamentoBusca(item.funcionamento)), rotuloEntregaBusca(item.entrega, item.retirada)]}
            direita={formatarPrecoCentavos(item.precoCentavos)}
            aoTocar={() => void abrir({ tipo: "cardapio", nomeUsuario: item.empresa.nomeUsuario, produtoId: item.produtoId })}
          />
        ));
    }
  }

  const blocos = resposta?.blocos ?? [];
  const comResultado = blocosComResultado(blocos);
  const sugestoes = tipo === "todos" ? sugestoesDeAtividade(blocos) : [];
  const oficiais = resposta?.oficiais ?? [];
  const indisponiveis = blocos.filter((bloco) => bloco.indisponivel);
  const nadaEncontrado = resposta !== null && !buscando && comResultado.length === 0 && oficiais.length === 0 && indisponiveis.length === 0;
  const ampliou = blocos.some((bloco) => bloco.ampliado);
  const faltaLocal = blocos.some((bloco) => bloco.precisaDeLocal);
  const blocoUnico = tipo !== "todos" ? blocos.find((bloco) => bloco.tipo === tipo) : undefined;
  const aceitaFiltros = tipo !== "todos" && tipo !== "pessoas";
  const semLocalNaAba = !local ? textoBuscaSemLocal(blocoUnico) : null;
  const atividade = filtrosPorTipo.profissionais;

  function alternarIntencao(intencao: IntencaoProfissional, ativa: boolean) {
    setTipo("profissionais");
    setFiltrosPorTipo((atual) => {
      const novos = { ...atual.profissionais };
      delete novos.servicoId;
      delete novos.especialidadeId;
      delete novos.opcaoId;
      if (!ativa && intencao.servicoId) {
        novos.servicoId = intencao.servicoId;
        if (intencao.especialidadeId) novos.especialidadeId = intencao.especialidadeId;
        if (intencao.opcaoId) novos.opcaoId = intencao.opcaoId;
      }
      return { ...atual, profissionais: novos };
    });
  }

  const intencoesDe = (intencoes: readonly IntencaoProfissional[]) =>
    intencoes.length === 0 ? null : (
      <View style={estilos.fichas}>
        {intencoes.map((intencao) => {
          const ligada = atividade?.servicoId === intencao.servicoId && (atividade?.especialidadeId ?? null) === intencao.especialidadeId && (atividade?.opcaoId ?? null) === intencao.opcaoId;
          return <Ficha key={`${intencao.servicoId}|${intencao.especialidadeId ?? ""}|${intencao.opcaoId ?? ""}`} rotulo={intencao.rotulo} ativa={ligada} aoTocar={() => alternarIntencao(intencao, ligada)} />;
        })}
      </View>
    );

  const listaDe = (bloco: BlocoBusca) => (bloco.itens.length > 0 ? <View accessibilityLabel={ROTULO_FILTRO_TIPO_BUSCA[bloco.tipo]} style={estilos.lista}>{cardsDe(bloco)}</View> : null);

  const itensProfissionais: ItemProfissionalBusca[] = blocoUnico?.tipo === "profissionais" ? blocoUnico.itens : [];

  return (
    <View style={[estilos.tela, { paddingTop: insets.top }]}>
      <View style={estilos.topo}>
        <View style={estilos.linhaCampo}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={10} onPress={() => router.back()} style={estilos.voltar}>
            <Icone nome="voltar" tamanho={22} />
          </Pressable>
          <View style={estilos.campo}>
            <Icone nome="busca" tamanho={16} />
            <TextInput value={termo} onChangeText={setTermo} autoFocus placeholder="Pesquisar no Jaaa" placeholderTextColor={Cores.conteudoSuave} accessibilityLabel="Pesquisar no Jaaa" autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={estilos.entrada} />
            {termo !== "" && (
              <Pressable accessibilityRole="button" accessibilityLabel="Limpar pesquisa" hitSlop={10} onPress={() => setTermo("")}>
                <Icone nome="fechar" tamanho={16} />
              </Pressable>
            )}
          </View>
        </View>

        <View style={estilos.linhaLocal}>
          <Icone nome="local" tamanho={14} />
          <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1} style={estilos.encolhe}>
            {local ? `Buscando em: ${local.descricao}` : "Escolha onde buscar"}
          </Texto>
          {aceitaFiltros && <Link rotulo="Filtros" aoTocar={() => setFiltrosAbertos((aberto) => !aberto)} />}
          <Link rotulo={local ? "Trocar" : "Escolher"} aoTocar={() => setEscolhendoLocal(true)} />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="tablist" contentContainerStyle={estilos.abas}>
          {FILTROS_TIPO_BUSCA.map((opcao) => (
            <Ficha key={opcao} rotulo={rotuloDoFiltro(opcao, totais[opcao])} ativa={tipo === opcao} aba aoTocar={() => trocarTipo(opcao)} />
          ))}
        </ScrollView>
        {filtrosAbertos && tipo !== "todos" && tipo !== "pessoas" && <FiltrosDaBusca tipo={tipo} filtros={filtros} aoMudar={(novos) => setFiltrosPorTipo((atual) => ({ ...atual, [tipo]: novos }))} />}
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[estilos.conteudo, { paddingBottom: insets.bottom + Espaco.seis }]}>
        {!valido && <Texto variante="pequeno" cor="conteudoSuave">Digite ao menos {TERMO_BUSCA_TAMANHO_MINIMO} letras para pesquisar pessoas, empresas, profissionais, serviços e produtos.</Texto>}
        {valido && buscando && resposta === null && <Carregando texto="Procurando…" />}
        {abrindo && <Texto variante="pequeno" cor="conteudoSuave">Abrindo…</Texto>}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}
        {indisponiveis.length > 0 && <Aviso tom="atencao">Não conseguimos consultar {indisponiveis.map((bloco) => ROTULO_FILTRO_TIPO_BUSCA[bloco.tipo]).join(", ")} agora. Tente de novo.</Aviso>}
        {nadaEncontrado && (
          <View style={estilos.vazio}>
            {/* Aba que só responde com local (profissionais e os serviços deles): pedir o local, não "nada encontrado". */}
            {semLocalNaAba ? (
              <>
                <Texto variante="corpoMedio" style={estilos.centro}>{semLocalNaAba}</Texto>
                <Botao aparencia="secundario" rotulo="Escolher onde buscar" onPress={() => setEscolhendoLocal(true)} />
              </>
            ) : (
              <>
                <Texto variante="corpoMedio" style={estilos.centro}>{textoBuscaSemResultados(termo.trim(), tipo)}</Texto>
                {!local && <Texto variante="pequeno" cor="conteudoSuave" style={estilos.centro}>Escolher onde buscar pode trazer mais resultados.</Texto>}
              </>
            )}
          </View>
        )}
        {ampliou && <Texto variante="pequeno" cor="conteudoSuave">{TEXTO_BUSCA_AMPLIADA}</Texto>}
        {faltaLocal && !nadaEncontrado && !local && <Texto variante="pequeno" cor="conteudoSuave">Para ver profissionais e os serviços deles, escolha onde buscar.</Texto>}

        {tipo === "todos" && oficiais.length > 0 && (
          <View style={estilos.bloco}>
            <Texto variante="pequenoForte" cor="conteudoSuave">Suporte oficial</Texto>
            <View style={estilos.lista}>
              {oficiais.map((oficial) => (
                <Cartao key={oficial.identidadeId} inicio={<AvatarIdentidade identidade={oficial} />} titulo={oficial.nomeExibicao} linhas={[]} aoTocar={() => void abrir({ tipo: "conversa", nomeUsuario: oficial.nomeUsuario })} />
              ))}
            </View>
          </View>
        )}

        {sugestoes.length > 0 && (
          <View style={estilos.bloco}>
            <View>
              <Texto variante="corpoForte">{TITULO_SUGESTOES_ATIVIDADE}</Texto>
              <Texto variante="pequeno" cor="conteudoSuave">{TEXTO_SUGESTOES_ATIVIDADE}</Texto>
            </View>
            {intencoesDe(sugestoes)}
          </View>
        )}

        {tipo === "todos" &&
          comResultado.map((bloco) => (
            <View key={bloco.tipo} style={estilos.bloco}>
              <View style={estilos.tituloBloco}>
                <Texto variante="corpoForte">{rotuloDoBloco(bloco.tipo, bloco.total)}</Texto>
                {bloco.temMais && <Link rotulo={rotuloVerTodos(bloco.tipo)} aoTocar={() => trocarTipo(bloco.tipo)} />}
              </View>
              {listaDe(bloco)}
            </View>
          ))}

        {blocoUnico && (
          <View style={estilos.bloco}>
            {!nadaEncontrado && (
              <View style={estilos.tituloBloco}>
                <Texto variante="corpoForte">{rotuloDoBloco(blocoUnico.tipo, blocoUnico.total)}</Texto>
                {blocoUnico.tipo === "profissionais" && blocoUnico.total > 1 && (
                  <Link
                    rotulo={selecionando ? "Cancelar seleção" : "Enviar para vários"}
                    aoTocar={() => {
                      setSelecionando((ligado) => !ligado);
                      setSelecionados([]);
                    }}
                  />
                )}
              </View>
            )}
            {blocoUnico.tipo === "profissionais" && blocoUnico.intencoes.length > 0 && (
              <View style={estilos.bloco}>
                <Texto variante="pequeno" cor="conteudoSuave">{TITULO_SUGESTOES_ATIVIDADE}</Texto>
                {intencoesDe(blocoUnico.intencoes)}
              </View>
            )}
            {listaDe(blocoUnico)}
            {blocoUnico.temMais && <Botao aparencia="secundario" rotulo="Mostrar mais" carregando={carregandoMais} onPress={() => void carregarMais()} />}
          </View>
        )}

        {selecionando && selecionados.length > 0 && <MensagemParaVarios destinatarios={itensProfissionais.filter((item) => selecionados.includes(item.identidadeId))} />}
      </ScrollView>

      {agendando?.modo === "agenda" && (
        <FluxoAgendar
          key={`${agendando.prestador.identidadeId}:${agendando.servicoId ?? ""}`}
          profissional={{ identidadeId: agendando.prestador.identidadeId, nomeExibicao: agendando.prestador.nomeExibicao, nomeUsuario: agendando.prestador.nomeUsuario }}
          servicoInicialId={agendando.servicoId}
          aoFechar={() => setAgendando(null)}
        />
      )}
      {agendando?.modo === "equipe" && (
        <FluxoAgendarEquipe
          key={`${agendando.prestador.identidadeId}:${agendando.servicoId ?? ""}`}
          empresaIdentidadeId={agendando.prestador.identidadeId}
          quem={{ quem: "cliente", empresaIdentidadeId: agendando.prestador.identidadeId }}
          euIdentidadeId={identidadeId}
          ofertaInicialId={agendando.servicoId}
          aoFechar={() => setAgendando(null)}
        />
      )}
      {escolhendoLocal && <EscolherLocal cadastrados={locaisDaIdentidade ?? []} aoEscolher={escolherLocal} aoFechar={() => setEscolhendoLocal(false)} aoRemoverEndereco={removerEndereco} />}
    </View>
  );
}

const juntar = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(" · ") || null;
const rotuloVerTodos = (tipo: TipoBlocoBusca) => (tipo === "empresas" || tipo === "pessoas" ? "Ver todas" : "Ver todos");

function Link({ rotulo, aoTocar }: { rotulo: string; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={aoTocar}>
      <Texto variante="pequenoMedio" cor="marca">{rotulo}</Texto>
    </Pressable>
  );
}

function Ficha({ rotulo, ativa, aba = false, aoTocar }: { rotulo: string; ativa: boolean; aba?: boolean; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole={aba ? "tab" : "button"} accessibilityState={{ selected: ativa }} onPress={aoTocar} style={[estilos.ficha, ativa && estilos.fichaAtiva]}>
      <Texto variante="pequenoMedio" cor={ativa ? "marcaSuaveConteudo" : "conteudoSuave"}>{rotulo}</Texto>
    </Pressable>
  );
}

function Cartao({ inicio, titulo, selo, linhas, direita, aoTocar, acao }: { inicio: ReactNode; titulo: string; selo?: string | null; linhas: (string | null | undefined)[]; direita?: string; aoTocar: () => void; acao?: ReactNode }) {
  return (
    <View style={estilos.cartao}>
      <Pressable accessibilityRole="button" onPress={aoTocar} style={({ pressed }) => [estilos.cartaoToque, pressed && estilos.pressionado]}>
        {inicio}
        <View style={estilos.cartaoTexto}>
          <View style={estilos.cartaoTitulo}>
            <Texto variante="corpoMedio" numberOfLines={1} style={estilos.encolhe}>{titulo}</Texto>
            {selo && <View style={estilos.selo}><Texto variante="miniForte" cor="marcaSuaveConteudo">{selo}</Texto></View>}
          </View>
          {linhas.filter(Boolean).map((linha) => (
            <Texto key={linha} variante="pequeno" cor="conteudoSuave" numberOfLines={1}>{linha}</Texto>
          ))}
        </View>
        {direita && <Texto variante="pequenoForte">{direita}</Texto>}
      </Pressable>
      {acao}
    </View>
  );
}

function CartaoProfissional({ item, selecionando, marcado, aoTocar }: { item: ItemProfissionalBusca; selecionando: boolean; marcado: boolean; aoTocar: () => void }) {
  const horario = item.atendeNoHorario === null ? null : item.atendeNoHorario ? "Atendendo agora" : "Fora do horário";
  return (
    <Cartao
      inicio={
        selecionando ? (
          <View style={[estilos.caixa, marcado && estilos.caixaMarcada]}>{marcado && <Icone nome="check" tamanho={14} cor="marcaConteudo" />}</View>
        ) : (
          <AvatarIdentidade identidade={{ identidadeId: item.identidadeId, tipo: "pessoal", nomeExibicao: item.nomeExibicao, fotoUrl: item.fotoUrl }} />
        )
      }
      titulo={item.nomeExibicao}
      linhas={[juntar(item.servico.nome, ...item.especialidades.map((especialidade) => especialidade.nome)), juntar(rotuloDistanciaBusca(item.distanciaAproximadaMetros) ?? "Atende sua região", horario)]}
      aoTocar={aoTocar}
    />
  );
}

/** Uma mensagem, para até 10 escolhidos à mão: N conversas diretas, como na Web. */
function MensagemParaVarios({ destinatarios }: { destinatarios: ItemProfissionalBusca[] }) {
  const [mensagem, setMensagem] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [situacoes, setSituacoes] = useState<Map<string, SituacaoEnvio>>(new Map());
  // Uma tentativa por conteúdo: mudar o texto é outra mensagem (ids novos).
  const tentativa = useRef<{ conteudo: string; ids: Map<string, string> }>({ conteudo: "", ids: new Map() });

  async function enviar() {
    const conteudo = mensagem.trim();
    if (!conteudo) return;
    if (tentativa.current.conteudo !== conteudo) tentativa.current = { conteudo, ids: new Map() };
    setEnviando(true);
    const novas = await enviarParaSelecionados(destinatarios, conteudo, tentativa.current.ids, { abrirConversa: abrirConversaDireta, enviarMensagem, novoIdCliente: gerarIdCliente }, situacoes);
    setEnviando(false);
    setSituacoes(novas);
  }
  const enviadas = [...situacoes.values()].filter((situacao) => situacao.tipo === "enviada").length;

  return (
    <View style={estilos.bloco}>
      <Texto variante="pequeno" cor="conteudoSuave">Vai separada para cada um (até {MAXIMO_SELECIONADOS}).</Texto>
      <TextInput value={mensagem} onChangeText={setMensagem} multiline maxLength={4000} placeholder="Mensagem" placeholderTextColor={Cores.conteudoSuave} style={estilos.mensagem} />
      <Botao rotulo={destinatarios.length === 1 ? "Enviar mensagem" : `Enviar para ${destinatarios.length}`} carregando={enviando} disabled={mensagem.trim() === ""} onPress={() => void enviar()} />
      {situacoes.size > 0 && <Texto variante="pequeno" cor="conteudoSuave">Enviada para {enviadas} de {situacoes.size}. {enviadas < situacoes.size ? "Toque em enviar de novo para tentar os que faltaram." : "As conversas aparecem na sua lista."}</Texto>}
    </View>
  );
}

const INTERRUPTORES: Record<Exclude<TipoBlocoBusca, "pessoas">, { campo: keyof FiltrosBusca; rotulo: string }[]> = {
  empresas: [
    { campo: "abertoAgora", rotulo: "Aberto agora" },
    { campo: "entrega", rotulo: "Faz entrega" },
    { campo: "retirada", rotulo: "Retirada" },
  ],
  profissionais: [{ campo: "disponivelAgora", rotulo: "Disponível agora" }],
  servicos: [{ campo: "agendavel", rotulo: "Agendável" }],
  produtos: [
    { campo: "entrega", rotulo: "Faz entrega" },
    { campo: "retirada", rotulo: "Retirada" },
  ],
};

/** Filtros opcionais: fechados por padrão e só os do tipo aberto. O raio aqui é o que tira o automático. */
function FiltrosDaBusca({ tipo, filtros, aoMudar }: { tipo: Exclude<TipoBlocoBusca, "pessoas">; filtros: FiltrosBusca; aoMudar: (filtros: FiltrosBusca) => void }) {
  const alterar = <C extends keyof FiltrosBusca>(campo: C, valor: FiltrosBusca[C] | undefined) => {
    const novos = { ...filtros };
    if (valor === undefined || valor === false) delete novos[campo];
    else novos[campo] = valor;
    aoMudar(novos);
  };
  const [tipos, setTipos] = useState<CatalogoTiposEmpresa["segmentos"][number]["tipos"] | null>(null);
  useEffect(() => {
    if (tipo !== "empresas") return;
    let ativo = true;
    void listarTiposParaFiltro().then((resposta) => {
      if (ativo && resposta.ok) setTipos(resposta.dados.segmentos.flatMap((segmento) => segmento.tipos).filter((item) => !item.exigeDescricao));
    });
    return () => {
      ativo = false;
    };
  }, [tipo]);
  return (
    <View style={estilos.filtros}>
      <Texto variante="pequenoMedio" cor="conteudoSuave">Distância</Texto>
      <View style={estilos.fichas}>
        <Ficha rotulo="Automática" ativa={filtros.raioKm === undefined} aoTocar={() => alterar("raioKm", undefined)} />
        {RAIOS_BUSCA_PROFISSIONAIS_KM.map((km) => (
          <Ficha key={km} rotulo={`${km} km`} ativa={filtros.raioKm === km} aoTocar={() => alterar("raioKm", km)} />
        ))}
      </View>
      {tipo === "empresas" && tipos && (
        <>
          <Texto variante="pequenoMedio" cor="conteudoSuave">Tipo</Texto>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={estilos.abas}>
            {tipos.map((item) => (
              <Ficha key={item.id} rotulo={item.nome} ativa={filtros.tipoEmpresaId === item.id} aoTocar={() => alterar("tipoEmpresaId", filtros.tipoEmpresaId === item.id ? undefined : item.id)} />
            ))}
          </ScrollView>
        </>
      )}
      {(tipo === "servicos" || tipo === "produtos") && (
        <TextInput
          keyboardType="decimal-pad"
          placeholder="Preço até (R$)"
          placeholderTextColor={Cores.conteudoSuave}
          onEndEditing={(evento) => alterar("precoMaxCentavos", interpretarPrecoDigitado(evento.nativeEvent.text) ?? undefined)}
          style={estilos.entradaFiltro}
        />
      )}
      {tipo === "servicos" && (
        <View style={estilos.fichas}>
          {[30, 60, 90, 120].map((minutos) => (
            <Ficha key={minutos} rotulo={`Até ${minutos} min`} ativa={filtros.duracaoMaxMinutos === minutos} aoTocar={() => alterar("duracaoMaxMinutos", filtros.duracaoMaxMinutos === minutos ? undefined : minutos)} />
          ))}
        </View>
      )}
      {INTERRUPTORES[tipo].map(({ campo, rotulo }) => (
        <View key={campo} style={estilos.linhaInterruptor}>
          <Texto>{rotulo}</Texto>
          <Switch accessibilityLabel={rotulo} value={filtros[campo] === true} onValueChange={(valor) => alterar(campo, valor)} />
        </View>
      ))}
    </View>
  );
}

/** "Onde buscar": cidade pelo nome (malha oficial local), lugares cadastrados e GPS só se a pessoa pedir. */
function EscolherLocal({
  cadastrados,
  aoEscolher,
  aoFechar,
  aoRemoverEndereco,
}: {
  cadastrados: LocalCadastrado[];
  aoEscolher: (local: LocalBusca | null) => void;
  aoFechar: () => void;
  aoRemoverEndereco: (enderecoId: string) => Promise<string | null>;
}) {
  const insets = useSafeAreaInsets();
  const [termo, setTermo] = useState("");
  const [cidades, setCidades] = useState<LocalBusca[] | null>(null);
  const [gps, setGps] = useState<"ocioso" | "obtendo" | "erro">("ocioso");
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [erroRemover, setErroRemover] = useState<string | null>(null);

  // Só ENDEREÇO da agenda pessoal tem o X (bases são configuradas nas telas delas). Confirmação nativa; a lista
  // só muda depois do servidor. Excluir ≠ "Buscar sem local" (que só tira a seleção).
  function pedirRemocao(local: LocalCadastrado) {
    const enderecoId = local.enderecoId;
    if (!enderecoId) return;
    Alert.alert("Excluir este local?", `${local.descricao} sai dos seus endereços. Pedidos já feitos continuam com o endereço que foi usado neles.`, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir",
        style: "destructive",
        onPress: () => {
          setErroRemover(null);
          setRemovendo(enderecoId);
          void aoRemoverEndereco(enderecoId).then((erro) => {
            setRemovendo(null);
            setErroRemover(erro);
          });
        },
      },
    ]);
  }

  useEffect(() => {
    const limpo = termo.trim();
    if (limpo.length < TERMO_BUSCA_TAMANHO_MINIMO) return undefined;
    let ativo = true;
    const espera = setTimeout(() => {
      void buscarLocais(limpo).then((resposta) => {
        if (ativo) setCidades(resposta.ok ? resposta.dados.locais : []);
      });
    }, 300);
    return () => {
      ativo = false;
      clearTimeout(espera);
    };
  }, [termo]);

  async function usarLocalizacao() {
    setGps("obtendo");
    try {
      // Permissão só ao toque, e a posição é só parâmetro da consulta: nunca é cadastro.
      const permissao = await Location.requestForegroundPermissionsAsync();
      if (!permissao.granted) {
        setGps("erro");
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const regiao = await buscarRegiaoDoPonto(coords.latitude, coords.longitude);
      setGps("ocioso");
      aoEscolher({ descricao: (regiao.ok ? regiao.dados.descricao : null) ?? "Minha localização", latitude: coords.latitude, longitude: coords.longitude });
    } catch {
      setGps("erro");
    }
  }

  const opcao = (local: LocalBusca) => (
    <Pressable key={`${local.latitude},${local.longitude}`} accessibilityRole="button" onPress={() => aoEscolher(local)} style={({ pressed }) => [estilos.opcaoLocal, pressed && estilos.pressionado]}>
      <Texto numberOfLines={2}>{local.descricao}</Texto>
    </Pressable>
  );

  const opcaoCadastrada = (local: LocalCadastrado) => (
    <View key={local.enderecoId ?? `${local.latitude},${local.longitude}`} style={estilos.linhaLocalSalvo}>
      <Pressable accessibilityRole="button" onPress={() => aoEscolher(local)} style={({ pressed }) => [estilos.opcaoLocal, estilos.semBorda, estilos.flex, pressed && estilos.pressionado]}>
        <Texto numberOfLines={2}>{local.descricao}</Texto>
      </Pressable>
      {local.enderecoId && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Excluir ${local.descricao}`}
          disabled={removendo === local.enderecoId}
          hitSlop={6}
          onPress={() => pedirRemocao(local)}
          style={({ pressed }) => [estilos.removerLocal, (pressed || removendo === local.enderecoId) && estilos.pressionado]}
        >
          <Icone nome="fechar" tamanho={16} />
        </Pressable>
      )}
    </View>
  );

  return (
    <Modal animationType="slide" onRequestClose={aoFechar}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[estilos.modal, { paddingTop: insets.top + Espaco.tres, paddingBottom: insets.bottom + Espaco.quatro }]}>
        <View style={estilos.tituloBloco}>
          <Texto variante="titulo">Onde buscar</Texto>
          <Link rotulo="Fechar" aoTocar={aoFechar} />
        </View>
        <View style={estilos.campo}>
          <Icone nome="busca" tamanho={16} />
          <TextInput value={termo} onChangeText={setTermo} autoFocus placeholder="Digite o nome da cidade" placeholderTextColor={Cores.conteudoSuave} accessibilityLabel="Cidade" autoCorrect={false} style={estilos.entrada} />
        </View>
        {cidades && termo.trim().length >= TERMO_BUSCA_TAMANHO_MINIMO && (cidades.length > 0 ? <View style={estilos.lista}>{cidades.map(opcao)}</View> : <Texto variante="pequeno" cor="conteudoSuave">Nenhuma cidade encontrada. Tente usar sua localização.</Texto>)}
        {cadastrados.length > 0 && (
          <View style={estilos.bloco}>
            <Texto variante="pequenoMedio" cor="conteudoSuave">Seus locais</Texto>
            <View style={estilos.lista}>{cadastrados.map(opcaoCadastrada)}</View>
            {erroRemover && <Aviso tom="erro">{erroRemover}</Aviso>}
          </View>
        )}
        <Botao aparencia="secundario" rotulo="Usar minha localização" carregando={gps === "obtendo"} onPress={() => void usarLocalizacao()} />
        <Botao aparencia="discreto" rotulo="Buscar sem local" onPress={() => aoEscolher(null)} />
        {gps === "erro" && <Aviso tom="atencao">Não conseguimos sua localização. Escolha uma cidade.</Aviso>}
      </ScrollView>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  tela: { backgroundColor: Cores.fundo, flex: 1 },
  flex: { flex: 1 },
  semBorda: { borderBottomWidth: 0 },
  linhaLocalSalvo: { alignItems: "center", borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row" },
  removerLocal: { alignItems: "center", height: 44, justifyContent: "center", width: 44 },
  topo: { backgroundColor: Cores.superficie, borderBottomColor: Cores.borda, borderBottomWidth: 1, gap: Espaco.dois, paddingBottom: Espaco.dois, paddingHorizontal: Espaco.tres, paddingTop: Espaco.dois },
  linhaCampo: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  voltar: { alignItems: "center", height: 40, justifyContent: "center", width: 32 },
  campo: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, flex: 1, flexDirection: "row", gap: Espaco.dois, minHeight: 44, paddingHorizontal: Espaco.tres },
  entrada: { color: Cores.conteudo, flex: 1, fontSize: 14, minWidth: 0, paddingVertical: 0 },
  linhaLocal: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  encolhe: { flexShrink: 1 },
  abas: { gap: Espaco.dois, paddingVertical: Espaco.meio },
  ficha: { alignItems: "center", borderColor: Cores.borda, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 36, paddingHorizontal: Espaco.tres },
  fichaAtiva: { backgroundColor: Cores.marcaSuave, borderColor: Cores.marca },
  fichas: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  filtros: { backgroundColor: Cores.superficieSuave, borderRadius: Raio.compacto, gap: Espaco.dois, padding: Espaco.tres },
  entradaFiltro: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, color: Cores.conteudo, fontSize: 14, minHeight: 40, paddingHorizontal: Espaco.tres },
  linhaInterruptor: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", minHeight: 40 },
  conteudo: { gap: Espaco.cinco, padding: Espaco.tres },
  vazio: { gap: Espaco.um, paddingVertical: Espaco.seis },
  centro: { textAlign: "center" },
  bloco: { gap: Espaco.dois },
  tituloBloco: { alignItems: "center", flexDirection: "row", gap: Espaco.dois, justifyContent: "space-between" },
  lista: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: 12, borderWidth: 1, overflow: "hidden" },
  cartao: { alignItems: "center", borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: Espaco.dois, paddingHorizontal: Espaco.dois },
  cartaoToque: { alignItems: "center", flex: 1, flexDirection: "row", gap: Espaco.tres, minHeight: 64, minWidth: 0, paddingHorizontal: Espaco.um, paddingVertical: Espaco.dois },
  cartaoTexto: { flex: 1, minWidth: 0 },
  cartaoTitulo: { alignItems: "center", flexDirection: "row", gap: 6 },
  selo: { backgroundColor: Cores.marcaSuave, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  pressionado: { backgroundColor: Cores.superficieSuave },
  miniatura: { borderRadius: Raio.compacto, height: 44, width: 44 },
  caixa: { alignItems: "center", borderColor: Cores.borda, borderRadius: 6, borderWidth: 2, height: 24, justifyContent: "center", width: 24 },
  caixaMarcada: { backgroundColor: Cores.marca, borderColor: Cores.marca },
  mensagem: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, color: Cores.conteudo, fontSize: 14, minHeight: 80, padding: Espaco.tres, textAlignVertical: "top" },
  modal: { backgroundColor: Cores.fundo, flexGrow: 1, gap: Espaco.tres, paddingHorizontal: Espaco.quatro },
  opcaoLocal: { borderBottomColor: Cores.borda, borderBottomWidth: StyleSheet.hairlineWidth, justifyContent: "center", minHeight: 48, paddingHorizontal: Espaco.tres, paddingVertical: Espaco.dois },
});
