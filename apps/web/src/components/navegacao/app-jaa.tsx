"use client";

import { esquecerContextoComercial, pedirCardapio, pedirConversa, pedirLista, useContextoComercial } from "@/features/conversas/lib/navegacao-na-conversa";
import { capacidadesDaEmpresaOperavel, segmentoDaEmpresaOperavel, type CapacidadeConta, type ContaAtual } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MensageiroTecnico } from "@/features/conversas/components/mensageiro-tecnico";
import { useAvisosMensagens } from "@/features/conversas/hooks/use-avisos-mensagens";
import { AreaEmpresas } from "@/features/empresas/components/area-empresas";
import { AreaMinhasEntregas } from "@/features/entregas/components/area-minhas-entregas";
import { AreaLogisticaEmpresa } from "@/features/entregas/components/area-logistica-empresa";
import { SeletorIdentidade } from "@/features/identidades/components/seletor-identidade";
import { useIdentidadeAtiva } from "@/features/identidades/hooks/use-identidade-ativa";
import { AreaPedidosEmpresa } from "@/features/pedidos/components/area-pedidos-empresa";
import { usePedidosAguardando } from "@/features/pedidos/hooks/use-pedidos-aguardando";
import { AreaPerfil } from "@/features/perfil/components/area-perfil";
import { sairComProtecao } from "@/lib/saida-protegida";
import { AreaAgenda, type SecaoAgenda } from "@/features/agenda/components/area-agenda";
import { AreaEquipe } from "@/features/equipe/components/area-equipe";
import { AreaVinculos } from "@/features/equipe/components/area-vinculos";
import { AreaPerfilProfissional } from "@/features/profissional/components/area-perfil-profissional";
import type { SecaoProfissional } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import { buscarCapacidadesDaConta } from "@/lib/capacidades-conta";
import { SinoAvisos } from "@/features/notificacoes/components/sino-avisos";
import { avisar, avisarEmDestaque } from "@/components/ui/avisos";
import { BotaoAjuda } from "@/features/suporte/components/ajuda";
import { buscarSuporte, ouvirFalarComSuporte } from "@/features/suporte/lib/suporte";
import { useNotificacoes } from "@/features/notificacoes/hooks/use-notificacoes";
import { ConfiguracoesDaEmpresa } from "@/features/empresas/components/configuracoes-da-empresa";
import { AreaProdutos } from "@/features/produtos/components/area-produtos";
import { AvisosDeAcao } from "@/components/ui/avisos";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Janela } from "@/components/ui/janela";
import { Botao, Carregando, Secao } from "@/components/ui/primitivos";
import { ouvirContaNecessaria } from "@/lib/conta-necessaria";
import { preferenciaPainel } from "@/lib/preferencia-painel";
import type { DestinoDoLink } from "@/features/link/lib/link-do-jaa";
import { FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";
import { ouvirAbrirAgendar, ouvirAgendarCliente } from "@/features/agendar/lib/abrir-agendar";
import { TransferenciaCarrinhoVisitante } from "@/features/carrinho/components/transferencia-carrinho-visitante";
import { guardarCarrinho } from "@/features/carrinho/lib/deposito-carrinho";
import { lerPendente, limparPendente, type AgendamentoPendente, type ClienteDoAgendar, type ProfissionalDoAgendar } from "@/features/agendar/lib/fluxo-agendar";
import { areaComPainelLateral, areaValida, areasDaIdentidade, capacidadesDeNavegacao } from "./areas";
import { ProvedorCapacidades, TITULO_CONTA_NECESSARIA, type CapacidadesSessao } from "./capacidades-sessao";
import { NavegacaoApp } from "./navegacao-app";

/*
 * O APLICATIVO depois de entrar.
 *
 * UMA área por vez. A pilha antiga — empresas, pedidos, saídas, entregadores, operação, zonas e o
 * mensageiro, tudo aberto ao mesmo tempo na mesma página — era o principal problema de usabilidade:
 * nada tinha foco e no celular era impossível achar o que interessava.
 *
 * CONVERSAS e CONTATOS são o mensageiro em mestre-detalhe (painel lateral + conversa); as demais
 * áreas são uma coluna de conteúdo com respiro e largura de leitura.
 *
 * A área aberta vive no ENDEREÇO (#pedidos). Assim o F5 volta para onde a pessoa estava, o botão
 * "voltar" do navegador funciona e um link leva direto à tela certa.
 *
 * As áreas da PESSOA seguem as CAPACIDADES da conta (`/conta/contexto`): Entregas, Profissional e
 * Agenda só aparecem para quem as tem (`areas.ts`). Perfil é onde se DESCOBRE e ativa o Perfil
 * Profissional; a gestão dele é a área Profissional.
 *
 * VISITANTE do Link do Jaa: é ESTE mesmo app (mesma navegação, conversas, pesquisa, Perfil, Empresas,
 * Perfil profissional), não uma tela à parte. O que muda são as CAPACIDADES (`capacidades-sessao`):
 * o que exige conta continua à vista e, ao ser usado, pede "Criar conta / Entrar". Quem garante é o
 * servidor (CONTA_NECESSARIA); toda AÇÃO recusada assim também abre a mesma janela.
 */

function areaDoEndereco(): string | null {
  if (typeof window === "undefined") return null;
  return window.location.hash.replace(/^#/, "") || null;
}

export function AppJaa({
  conta,
  aoSair,
  saindo,
  destinoInicial,
  aoCriarConta,
  aoEntrar,
}: {
  // Visitante: levam à criação de conta / entrada (a conversa vai junto, decisão do servidor).
  aoCriarConta?: (() => void) | undefined;
  aoEntrar?: (() => void) | undefined;
  /*
   * A pessoa chegou por um Link do Jaa (`/@usuario`): o app abre direto na conversa com aquela
   * identidade — já autenticada ou logo depois de entrar/cadastrar. É sempre uma conversa do próprio
   * Jaa (um @usuario), nunca um endereço.
   */
  destinoInicial?: DestinoDoLink | undefined;
  conta: ContaAtual;
  aoSair: () => void;
  saindo: boolean;
}) {
  const identidadePessoalId = conta.identidadePessoal?.id ?? "";
  const visitante = conta.visitante ?? null;
  const identidades = useIdentidadeAtiva(identidadePessoalId, visitante);

  /*
   * "Crie sua conta para usar este recurso." — aberta por uma tela (antes de tentar) ou por QUALQUER
   * ação que o servidor recusou com CONTA_NECESSARIA. `undefined` = fechada; o texto é o motivo.
   */
  const [contaPedida, setContaPedida] = useState<string | null | undefined>(undefined);
  /*
   * SAIR DA SESSÃO DE VISITANTE: o mesmo logout da conta (Better Auth), com uma confirmação antes —
   * depois de sair, aquela sessão não volta (não há conta para entrar nela de novo).
   */
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  useEffect(() => ouvirContaNecessaria((motivo) => setContaPedida(motivo)), []);
  const capacidadesDaSessao = useMemo<CapacidadesSessao>(
    () => ({
      visitante: visitante !== null,
      exigirConta: (motivo?: string) => setContaPedida(motivo ?? null),
      criarConta: () => {
        setContaPedida(undefined);
        aoCriarConta?.();
      },
      entrar: () => {
        setContaPedida(undefined);
        aoEntrar?.();
      },
    }),
    [visitante, aoCriarConta, aoEntrar],
  );
  /*
   * AGENDAR: o fluxo mora AQUI (e não na conversa) para sobreviver à entrada/criação de conta do
   * visitante — o app continua montado. Abre por evento (botão "Agendar"), pelo Link do Jaa de um
   * profissional com agenda, ou retomando o que o visitante deixou pendente nesta aba antes de entrar.
   */
  // `cliente`: o PROFISSIONAL agendando alguém na própria Agenda ("escolher" = começa pelo cliente).
  // `servicoInicialId`: veio de um resultado de SERVIÇO na busca, que já abre nos dias e horários dele.
  const [agendar, setAgendar] = useState<{ profissional: ProfissionalDoAgendar; retomada: AgendamentoPendente | null; cliente?: ClienteDoAgendar | "escolher"; servicoInicialId?: string | null } | null>(() =>
    destinoInicial?.abrirAgenda ? { profissional: destinoInicial.abrirAgenda, retomada: null } : null,
  );
  useEffect(() => ouvirAbrirAgendar((profissional, servicoInicialId) => setAgendar({ profissional, retomada: null, servicoInicialId })), []);
  useEffect(() => {
    if (visitante) return;
    const pendente = lerPendente();
    if (pendente) void Promise.resolve().then(() => setAgendar((atual) => atual ?? { profissional: pendente.profissional, retomada: pendente }));
  }, [visitante]);
  const fecharAgendar = useCallback(() => {
    limparPendente();
    setAgendar(null);
  }, []);
  /*
   * TROCOU de identidade: um "Agendar" aberto era da identidade anterior (a agenda dela, os clientes
   * dela, quem confirma) — fecha, em vez de continuar com os dados de outra identidade.
   */
  const identidadeAtualId = identidades.ativa?.identidadeId ?? null;
  const [identidadeDoAgendar, setIdentidadeDoAgendar] = useState(identidadeAtualId);
  if (identidadeAtualId !== identidadeDoAgendar) {
    setIdentidadeDoAgendar(identidadeAtualId);
    if (identidadeDoAgendar !== null) setAgendar(null);
  }
  const [areaPedida, setAreaPedida] = useState<string | null>(null);
  const [conversaAberta, setConversaAberta] = useState(false);
  const contextoComercial = useContextoComercial();
  const navegacaoNaConversa = contextoComercial.naTela;

  // Chegando por um Link do Jaa, a área é Conversas — qualquer que seja o # que veio no endereço.
  // (Antes da leitura abaixo: ela já encontra o endereço certo.)
  const chegouPorLink = destinoInicial !== undefined;
  useEffect(() => {
    if (chegouPorLink) window.location.hash = "conversas";
  }, [chegouPorLink]);

  // Primeira leitura só no cliente (o servidor não conhece o #, e ler no primeiro render quebraria a
  // hidratação) e depois a cada "voltar" do navegador.
  useEffect(() => {
    const aoMudar = () => setAreaPedida(areaDoEndereco());
    void Promise.resolve().then(aoMudar);
    window.addEventListener("hashchange", aoMudar);
    return () => window.removeEventListener("hashchange", aoMudar);
  }, []);

  /*
   * CAPACIDADES da conta (só navegação). Relidas a cada troca de área — ativar o Perfil Profissional ou
   * ligar "Permitir agendamento" faz Profissional/Agenda aparecerem ao sair da tela. `undefined` = ainda
   * lendo; `null` = não deu para ler (aí Entregas continua à vista: uma falha nunca esconde um convite).
   */
  const [capacidadesConta, setCapacidadesConta] = useState<CapacidadeConta[] | null | undefined>(undefined);
  const pessoaComConta = identidades.ativa?.tipo === "pessoal" && visitante === null;
  // Quem pode ter Agenda: a pessoa com conta ou uma empresa operada (a oficial, como o Suporte, não).
  const comAgendaPossivel = pessoaComConta || (identidades.ativa?.tipo === "empresarial" && !identidades.ativa.oficial);
  const idAtuante = comAgendaPossivel ? (identidades.ativa?.identidadeId ?? null) : null;
  useEffect(() => {
    if (!comAgendaPossivel) return;
    let ativo = true;
    void buscarCapacidadesDaConta().then((lidas) => ativo && setCapacidadesConta(lidas));
    return () => {
      ativo = false;
    };
    // Relidas também ao TROCAR de identidade (a agenda de uma não é a da outra).
  }, [comAgendaPossivel, areaPedida, idAtuante]);
  // Só a agenda DA identidade atuante conta: a capacidade de outra identidade da conta nunca abre esta Agenda.
  const navegacao = comAgendaPossivel && capacidadesConta !== undefined ? capacidadesDeNavegacao(capacidadesConta, idAtuante) : {};
  const temAgenda = Boolean(navegacao.agenda);
  // Capacidades da empresa ATUANTE (só navegação; cada rota da empresa confere de novo no servidor).
  const capacidadesDaEmpresaAtiva = identidades.ativa?.tipo === "empresarial" ? capacidadesDaEmpresaOperavel(identidades.ativa.empresa) : [];
  const areas = areasDaIdentidade(identidades.ativa, {
    ...navegacao,
    // Sem Perfil Profissional ainda, a área abre quando a pessoa pede (o "Ativar" do Perfil): é lá que ele nasce.
    profissional: pessoaComConta && (Boolean(navegacao.profissional) || areaPedida === "profissional"),
    // Agenda recém-ativada no Perfil: a área já abre, antes de as capacidades relidas chegarem.
    agenda: comAgendaPossivel && (temAgenda || areaPedida === "agenda"),
  });
  // "Alterar horários" (Agenda → Regras) abre a área Profissional já nas Atividades (só nessa ida).
  const [secaoProfissionalPedida, setSecaoProfissionalPedida] = useState<SecaoProfissional | undefined>(undefined);
  // "Regras da agenda" (na atividade) abre a Agenda já em Regras (só nessa ida).
  const [secaoAgendaPedida, setSecaoAgendaPedida] = useState<SecaoAgenda | undefined>(undefined);
  // Acabou de ativar no Perfil: a Agenda abre em Atividades com "Sua Agenda está pronta".
  const [agendaRecemAtivada, setAgendaRecemAtivada] = useState(false);
  // Quem tem Agenda ATIVA (pessoa ou empresa) também agenda os SEUS clientes (pela conversa ou pela área Agenda).
  const agendaPropria = comAgendaPossivel && Boolean(navegacao.agendaAtiva);
  const eu = identidades.ativa?.tipo === "pessoal" ? identidades.ativa : null;
  const dona = comAgendaPossivel ? identidades.ativa : null;
  const [euNome, euUsuario] = [eu?.nomeExibicao ?? "", eu?.nomeUsuario ?? ""];
  const [donaId, donaNome, donaUsuario] = [dona?.identidadeId ?? null, dona?.nomeExibicao ?? "", dona?.nomeUsuario ?? ""];
  useEffect(() => {
    if (!agendaPropria || !donaId) return;
    const profissional = { identidadeId: donaId, nomeExibicao: donaNome, nomeUsuario: donaUsuario };
    return ouvirAgendarCliente((cliente) => setAgendar({ profissional, retomada: null, cliente: cliente ?? "escolher" }));
  }, [agendaPropria, donaId, donaNome, donaUsuario]);
  const capacidades = useMemo<CapacidadesSessao>(() => ({ ...capacidadesDaSessao, agendaPropria }), [capacidadesDaSessao, agendaPropria]);
  const areaAtiva = areaValida(areas, areaPedida);

  /*
   * Tocar em Conversas/Contatos NA NAVEGAÇÃO é pedir a lista: o painel lateral abre, mesmo que tenha sido
   * recolhido antes. Recolher continua sendo do botão próprio do painel; aberturas por código ("Conversar
   * com…") não mexem na preferência.
   */
  function abrirPelaNavegacao(id: string) {
    // Uma tela com alteração não salva pergunta antes de trocar de área.
    sairComProtecao(() => {
      if (areaComPainelLateral(id)) preferenciaPainel.definir(false);
      // Conversa com Compra Rápida na tela (barra à vista): Conversas/Contatos mostram a lista.
      if (id === "conversas" && contextoComercial.naTela && contextoComercial.vendoCardapio) pedirConversa();
      else if (areaComPainelLateral(id) && contextoComercial.naTela) pedirLista();
      abrir(id);
    });
  }

  /*
   * "Administrar" uma empresa (Minhas empresas): passa a AGIR COMO ela (a mesma troca do seletor no nome, que o
   * servidor confere) e abre a área pedida. O aviso diz onde voltar a ser você.
   */
  async function administrarEmpresa(identidadeId: string, nome: string, area: string) {
    await identidades.selecionar(identidadeId);
    abrir(area);
    avisarEmDestaque(`Agora você está agindo como ${nome}`, "O menu mostra as áreas da empresa. Para voltar a ser você, toque no seu nome no menu e escolha você.");
  }

  function abrir(id: string) {
    setSecaoProfissionalPedida(undefined);
    setSecaoAgendaPedida(undefined);
    setAgendaRecemAtivada(false);
    setAreaPedida(id);
    if (typeof window !== "undefined") window.location.hash = id;
  }

  // "Conversar com…" de qualquer área: vai para Conversas e abre a conversa DIRETA com esse @usuario.
  const [conversaSolicitada, setConversaSolicitada] = useState<string | null>(destinoInicial?.nomeUsuario ?? null);
  // O cardápio abre junto só para a conversa do link; conversas pedidas depois abrem normalmente.
  const [cardapioDaSolicitada, setCardapioDaSolicitada] = useState(destinoInicial?.abrirCardapio ?? false);
  // Texto para o campo de mensagem da conversa pedida (ex.: Suporte pela Atividade). Nunca é enviado sozinho.
  const [rascunhoDaSolicitada, setRascunhoDaSolicitada] = useState<string | null>(null);
  function abrirConversaCom(nomeUsuario: string, rascunho: string | null = null) {
    setCardapioDaSolicitada(false);
    setRascunhoDaSolicitada(rascunho);
    setConversaSolicitada(nomeUsuario);
    abrir("conversas");
  }
  const conversaAtendida = useCallback(() => setConversaSolicitada(null), []);
  /*
   * "Cardápio" na barra inferior: volta à Compra Rápida da empresa em contexto. Conversa dela ainda aberta
   * (Conversas ou Contatos) → só pede o cardápio; fora dela (Perfil, lista) → reabre a MESMA conversa direta
   * (o servidor devolve a existente) já no cardápio. A seleção de produtos está guardada por empresa.
   */
  function abrirCardapioComercial() {
    const empresa = contextoComercial.empresa;
    if (!empresa) return;
    sairComProtecao(() => {
      if (contextoComercial.naTela) pedirCardapio();
      else {
        setRascunhoDaSolicitada(null);
        setCardapioDaSolicitada(true);
        setConversaSolicitada(empresa.nomeUsuario);
      }
      abrir("conversas");
    });
  }
  // Outra identidade atuante: outro contexto, nada da empresa anterior.
  useEffect(() => {
    esquecerContextoComercial();
  }, [identidadeAtualId]);
  // "Falar com o Suporte" (Ajuda, Perfil profissional): o servidor diz quem é; a conversa é a de sempre.
  useEffect(
    () =>
      ouvirFalarComSuporte((rascunho) => {
        void buscarSuporte().then((suporte) => {
          if (suporte) abrirConversaCom(suporte.nomeUsuario, rascunho);
          else avisar.erro("O Suporte não está disponível agora. Tente de novo em instantes.");
        });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const ativa = identidades.ativa;
  // Não lidas + som de mensagem recebida da identidade ATUANTE, em qualquer área (não só em Conversas).
  // Agindo como EMPRESA, um pedido novo toca o som de pedido (não o de mensagem).
  const naoLidasConversas = useAvisosMensagens(ativa?.identidadeId ?? null, ativa?.tipo === "empresarial");
  // Pedido não é conversa: o que espera a empresa aparece no item Pedidos, nunca em Conversas.
  const pedidosAguardando = usePedidosAguardando(ativa?.tipo === "empresarial" ? ativa.empresa.id : null);
  // Avisos do Jaaa (agendamentos) da identidade atuante: UM estado para os dois sinos (coluna e topo).
  // Exigem conta: o visitante não tem.
  const avisos = useNotificacoes(ativa?.identidadeId ?? null, visitante === null);
  // Ajuda (Suporte oficial): para quem tem conta — e não para o próprio Suporte, agindo como ele.
  const podePedirAjuda = visitante === null && !(ativa?.tipo === "empresarial" && ativa.oficial);
  /*
   * A identidade PESSOAL da conta, da mesma lista operável que alimenta o "Agindo como": é ela que
   * o topo da lista de conversas mostra, mesmo quando a pessoa está agindo como empresa.
   */
  const pessoal =
    identidades.operaveis.find((identidade) => identidade.tipo === "pessoal") ??
    null;
  const ehEmpresa = ativa?.tipo === "empresarial";
  /*
   * Conversas e Contatos são o MESMO mensageiro (uma instância só): muda apenas o que o painel lateral
   * lista. Por isso a conversa aberta sobrevive à troca entre as duas áreas.
   */
  const ehConversas = areaAtiva === "conversas" || areaAtiva === "contatos";
  const registrarConversaAberta = useCallback(
    (aberta: boolean) => setConversaAberta(aberta),
    [],
  );

  // Conta: sai direto. Visitante: confirma antes (a sessão dele não pode ser retomada).
  const pedirSaida = visitante ? () => setConfirmandoSaida(true) : aoSair;
  const sair = (
    <Botao
      aparencia="discreto"
      disabled={saindo}
      onClick={pedirSaida}
      aria-label={visitante ? "Sair da sessão de visitante" : "Sair da conta"}
      data-sair-visitante={visitante ? true : undefined}
      className="!min-h-10 !px-2 text-[0.62rem]"
    >
      {saindo ? "Saindo…" : "Sair"}
    </Botao>
  );

  return (
    /*
     * O app inteiro dentro de um contêiner CENTRADO e com bordas laterais, como na referência de
     * UI/UX aprovada: em telas muito largas a interface não se esparrama, e as colunas (navegação,
     * conversas, conversa, pedido) mantêm proporção legível.
     */
    <ProvedorCapacidades value={capacidades}>
      {/* Visitante que criou a conta ou entrou: o carrinho dele vai para a pessoal da conta. */}
      <TransferenciaCarrinhoVisitante conta={conta} />
      {agendar && (
        <FluxoAgendar
          key={`${agendar.profissional.identidadeId}:${agendar.cliente === undefined ? "cliente" : typeof agendar.cliente === "string" ? agendar.cliente : agendar.cliente.identidadeId}:${agendar.servicoInicialId ?? ""}`}
          profissional={agendar.profissional}
          retomada={agendar.retomada}
          cliente={agendar.cliente}
          servicoInicialId={agendar.servicoInicialId ?? null}
          aoFechar={fecharAgendar}
        />
      )}
      <div className="mx-auto flex h-dvh w-full max-w-[100rem] overflow-hidden border-borda bg-fundo shadow-suave lg:border-x">
        <AvisosDeAcao />
        <NavegacaoApp
          areas={areas}
          areaAtiva={areaAtiva}
          aoAbrir={abrirPelaNavegacao}
          ocultarNoCelular={ehConversas && conversaAberta && !navegacaoNaConversa}
          cardapio={contextoComercial.empresa ? { ativo: ehConversas && contextoComercial.naTela && contextoComercial.vendoCardapio, aoAbrir: abrirCardapioComercial } : null}
          naoLidasConversas={naoLidasConversas}
          pedidosAguardando={pedidosAguardando}
          rodape={
            <>
              {podePedirAjuda && <BotaoAjuda compacto />}
              {visitante === null && <SinoAvisos avisos={avisos} compacto />}
              <SeletorIdentidade
                compacto
                operaveis={identidades.operaveis}
                ativa={ativa}
                erro={identidades.erro}
                aoSelecionar={(identidadeId) =>
                  // Uma tela com alteração não salva (ex.: Horários e agendamento) pergunta antes de trocar.
                  sairComProtecao(() => void identidades.selecionar(identidadeId))
                }
              />
              {sair}
            </>
          }
        />

        {/* Conversa com Compra Rápida e barra inferior à vista: o conteúdo termina ACIMA dela (altura medida pela própria barra). */}
        <main className={`flex min-h-0 min-w-0 flex-1 flex-col ${ehConversas && conversaAberta && navegacaoNaConversa ? "pb-[var(--altura-navegacao-inferior,0px)] md:pb-0" : ""}`}>
          {/* Celular: a marca e a identidade atuante no topo. Some quando a conversa toma a tela. */}
          <div
            className={`shrink-0 items-center gap-2.5 border-b border-borda bg-superficie px-4 py-3 md:hidden ${ehConversas && conversaAberta ? "hidden" : "flex"}`}
            style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
          >
            {/* Só a identidade, limpa. "Sair da conta" fica no fim do menu dela. */}
            <div className="min-w-0 flex-1">
              <SeletorIdentidade
                operaveis={identidades.operaveis}
                ativa={ativa}
                erro={identidades.erro}
                aoSelecionar={(identidadeId) =>
                  // Uma tela com alteração não salva (ex.: Horários e agendamento) pergunta antes de trocar.
                  sairComProtecao(() => void identidades.selecionar(identidadeId))
                }
                rodapeDoMenu={
                  visitante ? (
                    <>
                      <button type="button" role="menuitem" data-menu-criar-conta onClick={capacidades.criarConta} className="flex min-h-12 items-center px-3 text-left text-sm font-medium text-marca hover:bg-superficie-suave">
                        Criar conta
                      </button>
                      <button type="button" role="menuitem" data-menu-entrar onClick={capacidades.entrar} className="flex min-h-12 items-center px-3 text-left text-sm text-conteudo-suave hover:bg-superficie-suave">
                        Entrar
                      </button>
                      <button type="button" role="menuitem" data-menu-sair-visitante disabled={saindo} onClick={pedirSaida} className="flex min-h-12 items-center px-3 text-left text-sm text-conteudo-suave hover:bg-superficie-suave disabled:opacity-50">
                        {saindo ? "Saindo…" : "Sair"}
                      </button>
                    </>
                  ) : (
                    <button type="button" role="menuitem" data-sair-da-conta disabled={saindo} onClick={aoSair} className="flex min-h-12 items-center px-3 text-left text-sm text-conteudo-suave hover:bg-superficie-suave disabled:opacity-50">
                      {saindo ? "Saindo…" : "Sair da conta"}
                    </button>
                  )
                }
              />
            </div>
            {podePedirAjuda && <BotaoAjuda />}
            {visitante === null && <SinoAvisos avisos={avisos} />}
          </div>

          {visitante && (
            /*
             * Visitante: quem ele é agora e o caminho para a conta, sempre à vista (no celular, some quando
             * a conversa toma a tela, como a barra do topo).
             */
            <div
              data-faixa-visitante
              className={`shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-borda bg-marca-suave px-4 py-2 ${ehConversas && conversaAberta ? "hidden md:flex" : "flex"}`}
            >
              <p className="min-w-0 flex-1 text-xs text-conteudo-suave">
                <span className="font-semibold text-conteudo">Você está como visitante.</span> Sem conta, suas conversas expiram após 24 h sem uso.
              </p>
              <div className="flex gap-2">
                <Botao aparencia="secundario" data-visitante-entrar onClick={capacidades.entrar} className="!min-h-9">
                  Entrar
                </Botao>
                <Botao data-visitante-criar-conta onClick={capacidades.criarConta} className="!min-h-9">
                  Criar conta
                </Botao>
              </div>
            </div>
          )}

          {!ativa && <Carregando texto="Carregando suas identidades…" />}

          {ativa && ehConversas && (
            // `key`: trocar de identidade recomeça inbox, conversa aberta, confirmações e avisos do zero.
            <MensageiroTecnico
              key={ativa.identidadeId}
              identidadeId={ativa.identidadeId}
              painel={areaAtiva === "contatos" ? "contatos" : "conversas"}
              tipoIdentidade={ativa.tipo}
              pessoa={pessoal}
              aoAlterarConversaAberta={registrarConversaAberta}
              abrirConversaCom={conversaSolicitada}
              abrirCardapioDaSolicitada={cardapioDaSolicitada}
              rascunhoDaSolicitada={rascunhoDaSolicitada}
              aoAbrirConversaSolicitada={conversaAtendida}
              /*
               * "Meus pedidos" no cabeçalho da conversa leva para a área que JÁ existe — e só aparece
               * quando ela existe para a identidade atual. Nada de destino inventado.
               */
              {...(areas.some((area) => area.id === "pedidos")
                ? { aoAbrirPedidos: () => abrir("pedidos") }
                : {})}
            />
          )}

          {ativa && !ehConversas && (
            // pb-24 no celular: a barra de navegação inferior não pode cobrir o fim do conteúdo.
            /*
             * MESMA superfície do painel de Conversas (`bg-superficie`), e não o cinza do fundo: Produtos,
             * Pedidos, Logística e Perfil são a mesma aplicação que a lista de conversas. Quem separa os
             * blocos aqui dentro são as bordas (`border-borda`) e a superfície suave, como lá.
             */
            <div data-area-de-trabalho className="min-h-0 flex-1 overflow-y-auto bg-superficie px-4 pb-24 pt-4 md:px-8 md:pb-10">
              {/* Produtos tem tela de duas colunas (formulário + prévia do cliente): precisa de mais largura. */}
              {/* Configurações da empresa: menu interno + seção lado a lado, precisa de mais largura que o Perfil pessoal. */}
              <div className={`mx-auto flex w-full flex-col gap-6 ${areaAtiva === "produtos" || areaAtiva === "equipe" ? "max-w-6xl" : areaAtiva === "agenda" || (areaAtiva === "perfil" && ehEmpresa) ? "max-w-5xl" : "max-w-3xl"}`}>
                {areaAtiva === "entregas" && pessoaComConta && <AreaMinhasEntregas aoAbrirConversa={abrirConversaCom} />}

                {areaAtiva === "profissional" && pessoaComConta && (
                  <AreaPerfilProfissional
                    key={secaoProfissionalPedida ?? "profissional"}
                    secaoInicial={secaoProfissionalPedida}
                    pessoa={eu ? { nomeExibicao: euNome, nomeUsuario: euUsuario } : undefined}
                    {...(temAgenda
                      ? {
                          aoAbrirRegrasAgenda: () => {
                            abrir("agenda");
                            setSecaoAgendaPedida("regras");
                          },
                        }
                      : {})}
                  />
                )}

                {areaAtiva === "vinculos" && pessoaComConta && <AreaVinculos />}

                {ativa.tipo === "empresarial" && areaAtiva === "equipe" && capacidadesDaEmpresaAtiva.includes("equipe") && (
                  <AreaEquipe key={ativa.empresa.id} empresaId={ativa.empresa.id} empresaIdentidadeId={ativa.identidadeId} />
                )}

                {areaAtiva === "agenda" && comAgendaPossivel && (
                  <AreaAgenda
                    key={`${ativa.identidadeId}:${secaoAgendaPedida ?? "agenda"}`}
                    euIdentidadeId={ativa.identidadeId}
                    euNome={ativa.nomeExibicao}
                    euFotoUrl={ativa.fotoUrl ?? null}
                    identidadePessoalId={pessoal?.identidadeId ?? null}
                    secaoInicial={secaoAgendaPedida}
                    recemAtivada={agendaRecemAtivada}
                    // Empresa com equipe: a Agenda é a UNIFICADA (todos os atendimentos feitos por meio da empresa).
                    equipe={ativa.tipo === "empresarial" && capacidadesDaEmpresaAtiva.includes("equipe") ? { empresaId: ativa.empresa.id, empresaIdentidadeId: ativa.identidadeId, fusoHorario: "America/Sao_Paulo" } : null}
                  />
                )}

                {areaAtiva === "perfil" && ativa.tipo === "empresarial" && (
                  /* Empresa: "Configurações" (perfil, recursos, pagamentos, aparência, QR Code…), organizadas por finalidade. */
                  <ConfiguracoesDaEmpresa
                    key={ativa.empresa.id}
                    empresa={{ id: ativa.empresa.id, nome: ativa.nomeExibicao, nomeUsuario: ativa.nomeUsuario }}
                    capacidades={capacidadesDaEmpresaAtiva}
                    aoMudarRecursos={() => void identidades.recarregar()}
                    aoAbrirArea={abrir}
                    aoAbrirAgenda={(recemAtivada) => {
                      abrir("agenda");
                      if (recemAtivada) {
                        setSecaoAgendaPedida("atividades");
                        setAgendaRecemAtivada(true);
                      }
                    }}
                  />
                )}

                {areaAtiva === "perfil" && ativa.tipo !== "empresarial" && (
                  /* O Perfil da pessoa é organizado por abas; "Minhas empresas" (da conta) é uma delas. */
                  <AreaPerfil
                    // Visitante que acabou de criar a conta mantém a identidade: a chave muda para reler o perfil de verdade.
                    key={`${ativa.identidadeId}:${visitante ? "visitante" : "conta"}`}
                    ehEmpresa={false}
                    aoAbrirProfissional={() => abrir("profissional")}
                    aoAbrirAgenda={(recemAtivada) => {
                      abrir("agenda");
                      if (recemAtivada) {
                        setSecaoAgendaPedida("atividades");
                        setAgendaRecemAtivada(true);
                      }
                    }}
                    visitante={visitante}
                    empresas={
                      <Secao
                        titulo="Minhas empresas"
                        descricao="Crie uma empresa para vender pelo Jaaa. Para administrá-la, toque no seu nome (no topo) e escolha a empresa."
                      >
                        <AreaEmpresas aoEmpresaCriada={() => void identidades.recarregar()} aoAdministrar={(empresa, area) => void administrarEmpresa(empresa.identidadeId, empresa.nome, area)} />
                      </Secao>
                    }
                  />
                )}

                {ativa.tipo === "empresarial" && areaAtiva === "pedidos" && (
                  <AreaPedidosEmpresa
                    key={ativa.empresa.id}
                    empresaId={ativa.empresa.id}
                    nomeEmpresa={ativa.nomeExibicao}
                    aoAbrirConversa={abrirConversaCom}
                  />
                )}

                {ativa.tipo === "empresarial" && areaAtiva === "produtos" && (
                  <AreaProdutos
                    key={ativa.empresa.id}
                    empresaId={ativa.empresa.id}
                    nomeEmpresa={ativa.nomeExibicao}
                    segmento={segmentoDaEmpresaOperavel(ativa.empresa)}
                    recursos={{ opcoes: capacidadesDaEmpresaAtiva.includes("opcoes_produto"), programacaoSemanal: capacidadesDaEmpresaAtiva.includes("programacao_semanal"), compraRapida: capacidadesDaEmpresaAtiva.includes("compra_rapida") }}
                  />
                )}

                {ativa.tipo === "empresarial" && areaAtiva === "logistica" && (
                  <AreaLogisticaEmpresa
                    key={ativa.empresa.id}
                    empresaId={ativa.empresa.id}
                    nomeEmpresa={ativa.nomeExibicao}
                    aoAbrirConversa={abrirConversaCom}
                  />
                )}
              </div>
            </div>
          )}
        </main>

        {confirmandoSaida && (
          <DialogoConfirmacao
            titulo="Sair da sessão de visitante?"
            texto="Suas conversas deixam de aparecer aqui e esta sessão não poderá ser retomada. Para guardá-las, crie uma conta antes de sair."
            rotuloConfirmar="Sair"
            rotuloCancelar="Continuar aqui"
            ocupado={saindo}
            dados={{ "data-confirmar-saida-visitante": true }}
            idTitulo="titulo-sair-visitante"
            aoCancelar={() => setConfirmandoSaida(false)}
            aoConfirmar={() => {
              // A sessão de visitante não volta: o carrinho dela também não fica no navegador.
              guardarCarrinho(identidadePessoalId, null);
              aoSair();
            }}
          />
        )}

        {contaPedida !== undefined && (
          <Janela
            rotulo="Conta necessária"
            titulo={TITULO_CONTA_NECESSARIA}
            largura="estreita"
            aoFechar={() => setContaPedida(undefined)}
            rodape={
              <div className="flex flex-wrap justify-end gap-2">
                <Botao aparencia="discreto" onClick={() => setContaPedida(undefined)}>
                  Agora não
                </Botao>
                <Botao aparencia="secundario" data-conta-pedida-entrar onClick={capacidades.entrar}>
                  Entrar
                </Botao>
                <Botao data-conta-pedida-criar onClick={capacidades.criarConta}>
                  Criar conta
                </Botao>
              </div>
            }
          >
            <div data-conta-necessaria className="flex flex-col gap-2 text-sm">
              {contaPedida && <p>{contaPedida}</p>}
              <p className="text-conteudo-suave">Suas conversas não se perdem: ao criar sua conta ou entrar, elas continuam com você, aqui mesmo.</p>
            </div>
          </Janela>
        )}
      </div>
    </ProvedorCapacidades>
  );
}
