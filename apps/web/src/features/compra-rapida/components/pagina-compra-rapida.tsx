"use client";

import { LAYOUT_COMPRA_RAPIDA_PADRAO, ROTULO_SITUACAO_COMPRA_RAPIDA, formatarNumeroCompraRapida, type LayoutCompraRapida, situacaoCompraRapida, type CompraRapidaPublica, type DiaSemana, type PedidoCompraRapida, type ProdutoCompraRapida, type SituacaoCompraRapida } from "@jaa/contratos";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { CampoTexto } from "@/components/ui/primitivos";
import {
  IconeCalendario,
  IconeImagem,
  IconeMais,
  IconeMenos,
  IconePedidos,
  IconeRelogio,
  IconeSacola,
  IconeSetaBaixo,
} from "@/components/ui/icones";
import { Folha } from "@/components/ui/folha";
import { buscarContaAtual } from "@/features/autenticacao/lib/api-conta";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import {
  cancelarPedidoCompraRapida,
  criarPedidoCompraRapida,
  encerrarSessaoDeAutoatendimento,
  garantirSessaoDeAutoatendimento,
  garantirSessaoParaComprar,
  listarMeusPedidosCompraRapida,
  obterCompraRapidaPublica,
} from "../lib/api-compra-rapida";
import { atendimentoEmCurso, faseDaInatividade, segundosParaRecomecar } from "../lib/atendimento";
import { alterarQuantidade, assinaturaDaSelecao, itensSelecionados, manterSoOferecidos, removerDaSelecao, totalDaSelecao, type Quantidades } from "../lib/selecao";
import { apresentacaoDaSecao, escolhidoForaDoInicio, nomeSemQuebrarMedida, recolhimentoDaSecao } from "../lib/apresentacao-categorias";
import { NOME_DIA_COMPLETO, esperaAteReler, semanaParaExibir, situacaoDoHorario } from "../lib/horario-do-balcao";
import { abasDaVitrine, type AbaVitrine } from "../lib/vitrine";
import { acaoDeCancelamento, etapaNoBalcao, indicadorDosPedidos, quantidadeDeItens } from "../lib/meus-pedidos";
import { ControleDoTerminal } from "./controle-do-terminal";
import { FileiraRolavel } from "./fileira-rolavel";
import { ConfirmarCancelamento, PedidoCompraRapidaTela } from "./pedido-compra-rapida";

/*
 * COMPRA RÁPIDA — RETIRADA NO BALCÃO (`/@usuario/balcao`, direto ou pelo QR Code do balcão). Uma tela
 * para escolher e uma para pagar com Pix e ver o número do pedido. Nada de carrinho, endereço, frete ou
 * cadastro: a sessão de visitante só nasce no toque em "Pagar" (abrir a página não cria nada).
 *
 * UMA página para todos os aparelhos (mesma lógica, mesma API; só a apresentação muda):
 * - TODAS as categorias na mesma página, uma seção abaixo da outra; a barra de categorias (presa ao
 *   topo, rolável na horizontal quando não cabe) leva suavemente até a seção e acompanha a rolagem.
 *   Cada seção se apresenta conforme os DADOS (`apresentacao-categorias.ts`): "do dia" em cartões
 *   grandes, bebidas em cartões compactos, o resto na grade de sempre;
 * - celular e tablet em pé: uma BARRA INFERIOR compacta, no padrão da navegação do Android — "Pedidos"
 *   (os já feitos, numa folha que sobe de baixo, com detalhes e cancelamento) e "Sacola" (o que ainda vai
 *   ser pago, noutra folha, para aumentar, diminuir ou remover), o total e "Pagar". Sacola ≠ pedido: o que
 *   está na sacola ainda não existe no servidor;
 * - tela larga E deitada (variante `painel:` — tablet na horizontal, desktop): a grade à esquerda e o
 *   painel "Seu pedido" fixo à direita, onde se aumenta, diminui ou remove item e paga.
 * - AUTOATENDIMENTO (`?modo=autoatendimento`, tablet da loja): o mesmo, mais o controle discreto do
 *   terminal (tela cheia), um atendimento
 *   por cliente (sessão de visitante própria, encerrada ao terminar) e volta à tela inicial por
 *   inatividade, com aviso. Limpar a tela nunca cancela pedido nem confirma pagamento.
 * Cores: a paleta aprovada da Compra Rápida (`.tema-balcao`), só nesta página.
 */

const PARAMETRO_PEDIDO = "pedido";

/* Guardado na ABA (sessionStorage), por empresa: some ao fechar a aba; nada vai ao servidor. */
const chaveDaSessao = (tipo: "selecao" | "pedido", identidadeEmpresaId: string) => `jaa:compra-rapida:${tipo}:${identidadeEmpresaId}`;

function lerTextoGuardado(chave: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(chave);
  } catch {
    return null;
  }
}

function lerSelecaoGuardada(chave: string): Quantidades {
  try {
    const valor: unknown = JSON.parse(lerTextoGuardado(chave) ?? "{}");
    if (!valor || typeof valor !== "object") return {};
    return Object.fromEntries(Object.entries(valor).filter((par): par is [string, number] => Number.isInteger(par[1]) && (par[1] as number) > 0));
  } catch {
    return {};
  }
}

function guardar(chave: string, valor: string | null) {
  try {
    if (valor === null) window.sessionStorage.removeItem(chave);
    else window.sessionStorage.setItem(chave, valor);
  } catch {
    // Navegação privada sem armazenamento: só não guarda.
  }
}

function lerPedidoDaUrl(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(PARAMETRO_PEDIDO);
}

// O pedido aberto vai para a URL (só no celular do cliente): recarregar mostra o mesmo número.
function gravarPedidoNaUrl(pedidoId: string | null) {
  const url = new URL(window.location.href);
  if (pedidoId) url.searchParams.set(PARAMETRO_PEDIDO, pedidoId);
  else url.searchParams.delete(PARAMETRO_PEDIDO);
  window.history.replaceState(window.history.state, "", url);
}

/*
 * `integrado`: a MESMA compra rápida dentro da conversa com a empresa (Modelo 1). Muda só a moldura: sem
 * o cabeçalho próprio (o da conversa já mostra a empresa), rodapé preso ao fim da ÁREA (não da tela, para
 * não cobrir a navegação do Jaaa) e seleção + pedido aberto guardados POR EMPRESA na aba do navegador —
 * alternar para a conversa e voltar não perde nada, e uma empresa nunca vê a seleção de outra.
 */
export function PaginaCompraRapida({ inicial, autoatendimento = false, integrado = false }: { inicial: CompraRapidaPublica; autoatendimento?: boolean; integrado?: boolean }) {
  const [dados, setDados] = useState(inicial);
  const chaveDaSelecao = integrado ? chaveDaSessao("selecao", inicial.empresa.identidadeId) : null;
  const chaveDoPedido = integrado ? chaveDaSessao("pedido", inicial.empresa.identidadeId) : null;
  const [quantidades, setQuantidades] = useState<Quantidades>(() => (chaveDaSelecao ? manterSoOferecidos(lerSelecaoGuardada(chaveDaSelecao), inicial.produtos) : {}));
  const raiz = useRef<HTMLElement>(null);
  // Seção em destaque na barra de categorias (acompanha a rolagem; null = a primeira).
  const [secaoAtiva, setSecaoAtiva] = useState<string | null>(null);
  // Tablet deitado/desktop: só a coluna de produtos rola (é ela que a navegação por seção move).
  const colunaDeProdutos = useRef<HTMLElement>(null);
  // No tablet da loja o pedido NUNCA vem da URL: o próximo cliente não reabre o pedido do anterior.
  const [pedidoAberto, setPedidoAberto] = useState<string | null>(() => (autoatendimento ? null : chaveDoPedido ? lerTextoGuardado(chaveDoPedido) : lerPedidoDaUrl()));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /*
   * Quem cobra é decisão do SERVIDOR (Central de Pagamentos): a tela não conhece provedor. O e-mail do
   * comprador só aparece quando a API pede (o provedor escolhido exige e a conta não tem e-mail
   * verificado). Fica só nesta tela: não altera o cadastro e some depois do pedido.
   */
  const [mostrarEmail, setMostrarEmail] = useState(false);
  const [emailPagador, setEmailPagador] = useState("");
  const [meusPedidos, setMeusPedidos] = useState<PedidoCompraRapida[]>([]);
  // Folha aberta (celular/tablet: barra inferior; desktop: "Meus pedidos" no painel). A posição do cardápio fica.
  const [folha, setFolha] = useState<"pedidos" | "sacola" | null>(null);
  const fecharFolha = useCallback(() => setFolha(null), []);
  // Mesma seleção = mesma tentativa: reenviar depois de uma falha de rede nunca cria dois pedidos.
  const tentativa = useRef<{ assinatura: string; idCliente: string } | null>(null);
  // Encerramento da sessão do cliente anterior em andamento: a próxima compra espera por ele.
  const limpeza = useRef<Promise<void>>(Promise.resolve());

  const { empresa, produtos, funcionamento } = dados;
  const aberta = funcionamento.estado.abertoAgora;
  const secoes = abasDaVitrine(dados);
  const layout = dados.layout ?? LAYOUT_COMPRA_RAPIDA_PADRAO;
  const hoje = funcionamento.hoje as DiaSemana;
  const total = totalDaSelecao(quantidades, produtos);
  const itens = itensSelecionados(quantidades, produtos);
  const alterar = (produtoId: string, delta: 1 | -1) => setQuantidades((atuais) => alterarQuantidade(atuais, produtoId, delta));
  const remover = (produtoId: string) => setQuantidades((atuais) => removerDaSelecao(atuais, produtoId));

  useEffect(() => {
    if (chaveDaSelecao) guardar(chaveDaSelecao, Object.keys(quantidades).length > 0 ? JSON.stringify(quantidades) : null);
  }, [chaveDaSelecao, quantidades]);

  const carregarMeusPedidos = useCallback(async () => {
    const lista = await listarMeusPedidosCompraRapida(empresa.identidadeId);
    if (lista.ok) setMeusPedidos(lista.dados.pedidos);
  }, [empresa.identidadeId]);

  useEffect(() => {
    if (autoatendimento) {
      // Sobra de um atendimento interrompido (tablet recarregado, navegador reaberto): fecha antes de tudo.
      limpeza.current = encerrarSessaoDeAutoatendimento();
      return;
    }
    // Só se já houver sessão (conta ou visitante) mostra os pedidos dela: abrir a página não cria sessão.
    void buscarContaAtual().then((conta) => {
      if (conta.ok) void carregarMeusPedidos();
    });
  }, [autoatendimento, carregarMeusPedidos]);

  function abrirMeusPedidos() {
    setFolha("pedidos");
    // Relê ao abrir: a situação pode ter mudado no balcão (sem sessão, a lista só fica vazia).
    void carregarMeusPedidos();
  }

  function abrirPedido(pedidoId: string | null) {
    setFolha(null);
    // Na conversa o endereço é o do mensageiro: o pedido aberto fica guardado na aba, não na URL.
    if (chaveDoPedido) guardar(chaveDoPedido, pedidoId);
    else if (!autoatendimento) gravarPedidoNaUrl(pedidoId);
    setPedidoAberto(pedidoId);
    if (integrado) raiz.current?.scrollTo({ top: 0 });
    else window.scrollTo({ top: 0 });
  }

  // NOVO ATENDIMENTO (tablet): limpa a tela e a sessão do cliente que saiu. O pedido dele fica no servidor.
  const recomecar = useCallback(() => {
    setQuantidades({});
    setSecaoAtiva(null);
    setPedidoAberto(null);
    setFolha(null);
    setErro(null);
    tentativa.current = null;
    window.scrollTo({ top: 0 });
    colunaDeProdutos.current?.scrollTo({ top: 0 });
    limpeza.current = encerrarSessaoDeAutoatendimento();
    // Uma leitura da oferta por atendimento (preço ou produto pode ter mudado); nada periódico.
    void obterCompraRapidaPublica(empresa.identidadeId).then((atualizada) => {
      if (atualizada.ok) setDados(atualizada.dados);
    });
  }, [empresa.identidadeId]);

  /*
   * ABRIU/FECHOU com o cardápio aberto: uma releitura logo depois da virada informada pelo servidor (não
   * é consulta periódica). Aba em segundo plano atrasa o timer: ao voltar, relê na hora se já passou.
   */
  const estadoDoHorario = funcionamento.estado;
  useEffect(() => {
    let ativo = true;
    let relogio: number | undefined;
    const reler = () => {
      relogio = undefined;
      void obterCompraRapidaPublica(empresa.identidadeId).then((atualizada) => {
        if (!ativo) return;
        if (!atualizada.ok) {
          relogio = window.setTimeout(reler, 5 * 60_000);
          return;
        }
        setDados(atualizada.dados);
        setQuantidades((atuais) => manterSoOferecidos(atuais, atualizada.dados.produtos));
      });
    };
    const espera = esperaAteReler(estadoDoHorario, new Date());
    const limite = Date.now() + espera;
    relogio = window.setTimeout(reler, espera);
    const aoVoltar = () => {
      if (document.visibilityState !== "visible" || relogio === undefined || Date.now() < limite) return;
      window.clearTimeout(relogio);
      reler();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      ativo = false;
      window.clearTimeout(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [empresa.identidadeId, estadoDoHorario]);

  async function pagarComPix() {
    if (itens.length === 0 || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await limpeza.current;
      const sessao = autoatendimento ? await garantirSessaoDeAutoatendimento(empresa.identidadeId) : await garantirSessaoParaComprar(empresa.identidadeId);
      if (!sessao.ok) {
        setErro(sessao.mensagem);
        return;
      }
      const assinatura = assinaturaDaSelecao(quantidades);
      if (tentativa.current?.assinatura !== assinatura) tentativa.current = { assinatura, idCliente: crypto.randomUUID() };
      const resultado = await criarPedidoCompraRapida({
        idCliente: tentativa.current.idCliente,
        empresaIdentidadeId: empresa.identidadeId,
        itens,
        ...(mostrarEmail && emailPagador.trim() ? { emailPagador: emailPagador.trim() } : {}),
      });
      if (!resultado.ok) {
        if (resultado.codigo === "EMAIL_PAGADOR_NECESSARIO") {
          setMostrarEmail(true);
          setErro(mostrarEmail ? "Confira o e-mail para continuar." : resultado.mensagem);
          return;
        }
        setErro(resultado.mensagem);
        // Algo mudou (preço, disponibilidade, horário): relê a oferta e tira da seleção o que saiu.
        if (resultado.codigo === "ITENS_INVALIDOS" || resultado.codigo === "EMPRESA_FECHADA") {
          const atualizada = await obterCompraRapidaPublica(empresa.identidadeId);
          if (atualizada.ok) {
            setDados(atualizada.dados);
            setQuantidades((atuais) => manterSoOferecidos(atuais, atualizada.dados.produtos));
          }
        }
        return;
      }
      tentativa.current = null;
      setQuantidades({});
      setMostrarEmail(false);
      setEmailPagador("");
      if (!autoatendimento) setMeusPedidos((atuais) => [resultado.dados, ...atuais.filter((pedido) => pedido.id !== resultado.dados.id)]);
      abrirPedido(resultado.dados.id);
    } finally {
      setEnviando(false);
    }
  }

  const resumo = { produtos, quantidades, total, itens: itens.length, aberta, aviso: funcionamento.estado.aviso, erro, enviando, aoPagar: () => void pagarComPix(), mostrarEmail, emailPagador, aoMudarEmail: setEmailPagador };

  return (
    // Tablet deitado / desktop escolhendo: a tela tem a altura da janela, só a grade rola e o painel
    // "Seu pedido" ocupa a altura toda (total e "Pagar" sempre embaixo, à vista).
    <main
      ref={raiz}
      data-compra-rapida
      data-modo={autoatendimento ? "autoatendimento" : integrado ? "conversa" : "balcao"}
      // Contêiner das variantes `cr-*` (largura da própria área). Na conversa, o `main` é quem rola: com altura
      // definida, o painel lateral "Seu pedido" e a coluna de produtos funcionam como no balcão.
      className={`tema-balcao @container/compra-rapida ${integrado ? "flex min-h-0 flex-1 flex-col overflow-y-auto" : `min-h-dvh ${pedidoAberto ? "" : "painel:h-dvh painel:overflow-hidden"}`}`}
    >
      {/* Largura FLUIDA: ocupa a tela até um teto confortável (nada de coluna de celular num tablet). */}
      <div className={`mx-auto flex w-full max-w-xl flex-col gap-3 px-4 pt-3 cr-sm:max-w-none cr-sm:px-5 cr-md:px-6 cr-lg:max-w-6xl cr-painel:max-w-[1280px] cr-painel:gap-4 cr-painel:pt-4 ${integrado ? "flex-1" : ""} ${pedidoAberto ? "" : "cr-painel:h-full cr-painel:pb-4"}`}>
        {!integrado && <Cabecalho dados={dados} autoatendimento={autoatendimento} />}

        {pedidoAberto ? (
          <div className={`mx-auto w-full max-w-lg pt-1 cr-md:max-w-2xl ${autoatendimento ? "cr-painel:max-w-4xl" : ""}`}>
            <PedidoCompraRapidaTela
              pedidoId={pedidoAberto}
              autoatendimento={autoatendimento}
              aoFazerOutroPedido={() => {
                if (autoatendimento) return recomecar();
                abrirPedido(null);
                void carregarMeusPedidos();
              }}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-3 cr-painel:grid cr-painel:min-h-0 cr-painel:flex-1 cr-painel:grid-cols-[minmax(0,1fr)_minmax(300px,32%)] cr-painel:gap-6">
            <section ref={colunaDeProdutos} aria-label="Produtos" className={`flex min-w-0 flex-col gap-5 ${integrado ? "pb-4" : "pb-[calc(var(--altura-rodape-compra,8rem)+1rem)]"} cr-painel:h-full cr-painel:overflow-y-auto cr-painel:pb-6 cr-painel:pr-1`}>
              {secoes.length > 1 && <BarraDeCategorias secoes={secoes} ativa={secaoAtiva ?? secoes[0]?.id ?? null} quantidades={quantidades} aoMudarAtiva={setSecaoAtiva} coluna={colunaDeProdutos} />}
              {secoes.map((secao) => (
                <SecaoDaVitrine key={secao.id} secao={secao} hoje={hoje} layout={layout} quantidades={quantidades} aoAlterar={alterar} />
              ))}
            </section>

            {/* Tablet deitado e desktop: o pedido sempre à vista, ao lado da grade. */}
            <aside aria-label="Seu pedido" data-painel-pedido className="hidden cr-painel:flex cr-painel:h-full cr-painel:min-h-0 cr-painel:flex-col cr-painel:overflow-hidden cr-painel:rounded-jaa cr-painel:border cr-painel:border-borda cr-painel:bg-superficie cr-painel:shadow-cartao">
              <PainelPedido {...resumo} aoAlterar={alterar} aoRemover={remover} pedidos={autoatendimento ? null : meusPedidos} aoAbrirPedidos={abrirMeusPedidos} />
            </aside>
          </div>
        )}
      </div>

      {/* Celular e tablet em pé: a barra inferior (Pedidos, Sacola, total e Pagar), sem cobrir os produtos. */}
      {!pedidoAberto && (
        <BarraInferior {...resumo} integrado={integrado} pedidos={autoatendimento ? null : meusPedidos} aoAbrirPedidos={abrirMeusPedidos} aoAbrirSacola={() => setFolha("sacola")} />
      )}

      {folha === "sacola" && (
        <Folha
          rotulo="Sacola"
          titulo="Sacola"
          subtitulo="Ainda não é um pedido: pague para enviar ao balcão."
          tema="tema-balcao"
          aoFechar={fecharFolha}
          rodape={
            <div className="flex flex-col gap-3">
              <Avisos {...resumo} />
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-sm text-conteudo-suave">Total</span>
                  <span data-total-sacola={total} className="fonte-display text-2xl font-bold tabular-nums text-conteudo">
                    {formatarPrecoCentavos(total)}
                  </span>
                </p>
                <BotaoPagar {...resumo} />
              </div>
            </div>
          }
        >
          <div data-folha-sacola>
            <ItensDoPedido produtos={produtos} quantidades={quantidades} aoAlterar={alterar} aoRemover={remover} />
          </div>
        </Folha>
      )}

      {/* Nunca no autoatendimento: o tablet é compartilhado e cada cliente só vê o pedido que acabou de fazer. */}
      {folha === "pedidos" && !autoatendimento && (
        <Folha rotulo="Meus pedidos" titulo="Meus pedidos" subtitulo={empresa.nome} tema="tema-balcao" aoFechar={fecharFolha}>
          <ListaMeusPedidos
            pedidos={meusPedidos}
            aoVerDetalhes={(pedidoId) => abrirPedido(pedidoId)}
            aoAtualizar={(atualizado) => setMeusPedidos((atuais) => atuais.map((pedido) => (pedido.id === atualizado.id ? atualizado : pedido)))}
          />
        </Folha>
      )}

      {autoatendimento && <ControleDeInatividade tela={atendimentoEmCurso({ itensEscolhidos: itens.length, pedidoAberto: pedidoAberto !== null })} aoRecomecar={recomecar} />}
    </main>
  );
}

/* ---------- Cabeçalho ---------- */

/*
 * DUAS linhas, com o logo da altura delas: o nome; e "@usuario · relógio · Aberto até 23h". O horário
 * vem do funcionamento cadastrado (o mesmo estado que aceita ou recusa o pedido); tocando nele, a
 * semana aparece num quadro compacto, sem sair da compra.
 */
function Cabecalho({ dados, autoatendimento }: { dados: CompraRapidaPublica; autoatendimento: boolean }) {
  const { empresa, funcionamento } = dados;
  const situacao = situacaoDoHorario(funcionamento);
  const [semanaAberta, setSemanaAberta] = useState(false);
  const cabecalho = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!semanaAberta) return;
    const fecharFora = (evento: PointerEvent) => {
      if (!cabecalho.current?.contains(evento.target as Node)) setSemanaAberta(false);
    };
    const fecharComEsc = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setSemanaAberta(false);
    };
    window.addEventListener("pointerdown", fecharFora);
    window.addEventListener("keydown", fecharComEsc);
    return () => {
      window.removeEventListener("pointerdown", fecharFora);
      window.removeEventListener("keydown", fecharComEsc);
    };
  }, [semanaAberta]);

  const cor = situacao.aberto ? "text-marca" : "text-aviso";
  const conteudoDoHorario = (
    <>
      <IconeRelogio className="h-3.5 w-3.5 cr-md:h-4 cr-md:w-4" />
      <span>{situacao.texto}</span>
    </>
  );
  return (
    <header ref={cabecalho} data-cabecalho-balcao className="relative flex items-center gap-3">
      <AvatarIdentidade identidade={{ identidadeId: empresa.identidadeId, nomeExibicao: empresa.nome, tipo: "empresarial", fotoUrl: empresa.fotoUrl }} tamanho="medio" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h1 className="fonte-display line-clamp-2 text-[17px] font-bold leading-tight text-conteudo [overflow-wrap:anywhere] min-[400px]:text-lg cr-md:text-xl">{empresa.nome}</h1>
        {/* Sem corte: em tela estreita o horário desce para a linha de baixo e o @usuario aparece inteiro. */}
        <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs leading-tight text-conteudo-suave cr-md:text-sm">
          <span data-usuario-balcao className="min-w-0 [overflow-wrap:anywhere]">
            @{empresa.nomeUsuario}
          </span>
          {/* Sem "·" solto: o ícone do relógio já separa, e ele desce junto com o horário quando quebra. */}
          {situacao.temSemana ? (
            <button
              type="button"
              data-situacao-funcionamento={situacao.aberto ? "aberto" : "fechado"}
              aria-expanded={semanaAberta}
              aria-controls="horarios-da-semana"
              aria-label={`${situacao.texto}. Ver horários da semana`}
              onClick={() => setSemanaAberta((atual) => !atual)}
              className={`-my-1.5 inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full px-1.5 font-semibold underline-offset-2 hover:underline ${cor}`}
            >
              {conteudoDoHorario}
              <IconeSetaBaixo className={`h-3 w-3 transition-transform ${semanaAberta ? "rotate-180" : ""}`} />
            </button>
          ) : (
            <span data-situacao-funcionamento={situacao.aberto ? "aberto" : "fechado"} className={`inline-flex shrink-0 items-center gap-1 font-semibold ${cor}`}>
              {conteudoDoHorario}
            </span>
          )}
        </p>
      </div>
      {autoatendimento && <ControleDoTerminal />}
      {semanaAberta && <HorariosDaSemana semana={semanaParaExibir(funcionamento.semana, funcionamento.hoje as DiaSemana)} />}
    </header>
  );
}

function HorariosDaSemana({ semana }: { semana: ReturnType<typeof semanaParaExibir> }) {
  return (
    <div id="horarios-da-semana" data-horarios-da-semana role="region" aria-label="Horários de funcionamento" className="absolute left-0 top-full z-30 mt-2 w-full max-w-xs rounded-jaa border border-borda bg-superficie p-3 shadow-cartao cr-md:left-14">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-conteudo-suave">Horários de funcionamento</p>
      <ul className="flex flex-col text-sm">
        {semana.map((dia) => (
          <li key={dia.dia} data-dia-funcionamento={dia.dia} className={`flex items-baseline justify-between gap-3 rounded-jaa-compacto px-2 py-1 ${dia.hoje ? "bg-marca-suave font-semibold text-marca-suave-conteudo" : "text-conteudo"}`}>
            <span>
              {dia.nome}
              {dia.hoje && <span className="ml-1 text-xs font-medium">(hoje)</span>}
            </span>
            <span className={`text-right tabular-nums ${dia.faixas.length === 0 ? "text-conteudo-suave" : ""}`}>{dia.faixas.length === 0 ? "Fechado" : dia.faixas.join(", ")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Barra de categorias (navegação por seção) ---------- */

const idDaSecao = (id: string) => `secao-${id}`;

// Sem animação para quem pediu menos movimento ao sistema.
const comportamentoDeRolagem = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/*
 * Categorias sempre numa linha só (rolam na horizontal quando não cabem). Tocar leva SUAVEMENTE à
 * seção, sem esconder as outras; rolar a página acende a categoria da seção que está no topo.
 */
function BarraDeCategorias({
  secoes,
  ativa,
  quantidades,
  aoMudarAtiva,
  coluna,
}: {
  secoes: AbaVitrine[];
  ativa: string | null;
  quantidades: Quantidades;
  aoMudarAtiva: (id: string) => void;
  coluna: React.RefObject<HTMLElement | null>;
}) {
  const barra = useRef<HTMLElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  // Durante a rolagem pedida por um toque, a categoria escolhida não "pisca" pelas do meio.
  const indoPara = useRef<number | null>(null);

  useEffect(() => {
    let quadro = 0;
    const aoRolar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        if (indoPara.current !== null) return;
        const limite = (barra.current?.getBoundingClientRect().bottom ?? 0) + 24;
        const container = coluna.current;
        const noFim = container && container.scrollHeight > container.clientHeight + 1 ? container.scrollTop + container.clientHeight >= container.scrollHeight - 4 : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
        let atual = secoes[0]?.id ?? null;
        for (const secao of secoes) {
          const elemento = document.getElementById(idDaSecao(secao.id));
          if (elemento && elemento.getBoundingClientRect().top <= limite) atual = secao.id;
        }
        if (noFim) atual = secoes.at(-1)?.id ?? atual;
        if (atual) aoMudarAtiva(atual);
      });
    };
    // Captura: pega a rolagem da janela (celular) e a da coluna de produtos (tablet deitado).
    document.addEventListener("scroll", aoRolar, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(quadro);
      if (indoPara.current !== null) window.clearTimeout(indoPara.current);
      document.removeEventListener("scroll", aoRolar, { capture: true });
    };
  }, [secoes, aoMudarAtiva, coluna]);

  // A categoria acesa fica à vista dentro da própria barra (sem mexer na rolagem da página).
  useEffect(() => {
    const botao = lista.current?.querySelector<HTMLElement>(`[data-secao-alvo="${ativa}"]`);
    const ul = lista.current;
    if (!botao || !ul) return;
    if (botao.offsetLeft < ul.scrollLeft || botao.offsetLeft + botao.offsetWidth > ul.scrollLeft + ul.clientWidth) ul.scrollTo({ left: botao.offsetLeft - 16, behavior: "smooth" });
  }, [ativa]);

  function irPara(id: string) {
    const elemento = document.getElementById(idDaSecao(id));
    if (!elemento) return;
    if (indoPara.current !== null) window.clearTimeout(indoPara.current);
    indoPara.current = window.setTimeout(() => {
      indoPara.current = null;
    }, 900);
    aoMudarAtiva(id);
    elemento.scrollIntoView({ behavior: comportamentoDeRolagem(), block: "start" });
  }

  return (
    <nav ref={barra} aria-label="Categorias" className="sticky top-0 z-20 -mx-4 -mb-2 bg-fundo/95 px-4 py-2 backdrop-blur cr-painel:mx-0 cr-painel:px-0 cr-painel:pt-0">
      <ul ref={lista} data-abas-compra-rapida className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {secoes.map((secao) => {
          const selecionada = secao.id === ativa;
          const escolhidos = secao.produtos.reduce((soma, produto) => soma + (quantidades[produto.id] ?? 0), 0);
          return (
            <li key={secao.id} className="shrink-0">
              <button
                type="button"
                data-aba={secao.nome}
                data-secao-alvo={secao.id}
                aria-current={selecionada ? "true" : undefined}
                onClick={() => irPara(secao.id)}
                className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1 text-sm font-semibold transition-colors cr-md:min-h-11 cr-md:px-5 cr-md:text-[15px] ${
                  selecionada ? "bg-marca-forte text-marca-conteudo shadow-cartao" : "border border-borda bg-superficie text-conteudo hover:border-marca"
                }`}
              >
                {secao.nome}
                {escolhidos > 0 && (
                  <span aria-label={`${escolhidos} escolhido${escolhidos > 1 ? "s" : ""}`} className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs tabular-nums ${selecionada ? "bg-white/25" : "bg-marca-forte text-marca-conteudo"}`}>
                    {escolhidos}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/* ---------- Seções ---------- */

/*
 * LAYOUT escolhido pelo gestor (Configurações → Aparência), o mesmo para todas as seções de produtos:
 *  - "lista" (padrão, a referência do Sabor da Casa): cartões largos — no celular, foto ao lado do nome;
 *    do tablet em diante, dois ou três cartões grandes por fileira;
 *  - "grade": duas colunas no celular (três do tablet em diante), foto em cima, cartões menores.
 * Os dois falam a mesma língua: mesmo cartão (borda, fundo verde suave quando escolhido), mesmo título,
 * mesma pílula "+ Adicionar" / "− n +". Bebidas continuam na fileira compacta nos dois.
 *
 * CATEGORIA LONGA começa recolhida (`recolhimentoDaSecao`): os demais itens ficam na página, só
 * escondidos por CSS conforme a largura, e "Ver todos" abre a seção no lugar, sem mudar de tela.
 */
// Celular mostra 4; do tablet (`cr-md`) em diante, 6 (só-celular: todos). Mesmos números de `PRODUTOS_INICIAIS_*`.
// Cada regra vale numa faixa de largura só (`cr-celular` × `cr-md`): nenhuma depende da ordem da cascata.
const RECOLHE_SO_CELULAR = "cr-celular:[&>li:nth-child(n+5)]:hidden";
const RECOLHE_SEMPRE = "cr-celular:[&>li:nth-child(n+5)]:hidden cr-md:[&>li:nth-child(n+7)]:hidden";

function SecaoDaVitrine({
  secao,
  hoje,
  layout,
  quantidades,
  aoAlterar,
}: {
  secao: AbaVitrine;
  hoje: DiaSemana;
  layout: LayoutCompraRapida;
  quantidades: Quantidades;
  aoAlterar: (produtoId: string, delta: 1 | -1) => void;
}) {
  const apresentacao = apresentacaoDaSecao(secao);
  const titulo = `titulo-${idDaSecao(secao.id)}`;
  const idDaLista = `lista-${idDaSecao(secao.id)}`;
  const elemento = useRef<HTMLElement>(null);
  const [verTodos, setVerTodos] = useState(false);
  const total = secao.produtos.length;
  const recolhimento = apresentacao === "compacta" ? "nenhum" : recolhimentoDaSecao(total);
  // Algo já escolhido entre os escondidos: a seção fica aberta (nada escolhido some da vista).
  const abertaPelaEscolha = escolhidoForaDoInicio(
    secao.produtos.map((produto) => produto.id),
    quantidades,
  );
  const recolhida = recolhimento !== "nenhum" && !verTodos && !abertaPelaEscolha;
  const classeRecolhida = !recolhida ? "" : recolhimento === "sempre" ? RECOLHE_SEMPRE : RECOLHE_SO_CELULAR;

  function alternarVerTodos() {
    if (recolhida) return setVerTodos(true);
    setVerTodos(false);
    // Fechando lá embaixo: volta ao título da seção, para não deixar o cliente "perdido" na próxima.
    const topo = elemento.current?.getBoundingClientRect().top ?? 0;
    if (topo < 0) elemento.current?.scrollIntoView({ behavior: comportamentoDeRolagem(), block: "start" });
  }

  const cartao = (produto: ProdutoCompraRapida) => {
    const props = { produto, quantidade: quantidades[produto.id] ?? 0, aoAlterar: (delta: 1 | -1) => aoAlterar(produto.id, delta) };
    return layout === "grade" ? <CartaoGrade key={produto.id} {...props} /> : <CartaoLista key={produto.id} {...props} />;
  };

  return (
    <section
      ref={elemento}
      id={idDaSecao(secao.id)}
      data-secao={secao.nome}
      data-apresentacao={apresentacao}
      data-layout={apresentacao === "compacta" ? undefined : layout}
      aria-labelledby={titulo}
      className="flex scroll-mt-16 flex-col gap-3 cr-md:scroll-mt-[4.5rem] cr-painel:scroll-mt-16"
    >
      {apresentacao === "do-dia" ? (
        <h2 id={titulo} data-secao-do-dia className="flex items-center gap-2 self-start rounded-full bg-marca-suave py-1 pl-1 pr-3.5 text-marca-suave-conteudo cr-md:pr-4">
          <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-marca-forte text-marca-conteudo cr-md:h-8 cr-md:w-8">
            <IconeCalendario className="h-4 w-4" />
          </span>
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 leading-tight">
            <span className="fonte-display text-base font-bold cr-md:text-lg">{secao.nome} do dia</span>
            <span className="text-sm font-medium opacity-80 cr-md:text-base">— {NOME_DIA_COMPLETO[hoje]}</span>
          </span>
        </h2>
      ) : (
        <h2 id={titulo} className="flex items-center gap-2 text-conteudo">
          <span className="fonte-display text-lg font-bold cr-md:text-xl">{secao.nome}</span>
          <span className="text-xs font-medium text-conteudo-suave cr-md:text-sm">
            {total} {total === 1 ? "opção" : "opções"}
          </span>
        </h2>
      )}

      {apresentacao === "compacta" ? (
        // Celular: UMA linha que rola na horizontal (o próximo cartão aparece pela metade, com setas e a
        // barrinha da posição); a partir de `sm`, grade sem rolagem.
        <FileiraRolavel
          rotulo={secao.nome}
          data-grade-compra-rapida
          data-grade-compacta
          className={`-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] cr-sm:mx-0 cr-sm:grid cr-sm:snap-none cr-sm:grid-cols-4 cr-sm:overflow-visible cr-sm:px-0 cr-sm:pb-0 cr-md:gap-3 [&::-webkit-scrollbar]:hidden ${total > 4 ? "cr-lg:grid-cols-5 cr-painel:grid-cols-4 cr-painel-largo:grid-cols-5" : ""}`}
        >
          {secao.produtos.map((produto) => (
            <CartaoCompacto key={produto.id} produto={produto} quantidade={quantidades[produto.id] ?? 0} aoAlterar={(delta) => aoAlterar(produto.id, delta)} />
          ))}
        </FileiraRolavel>
      ) : layout === "grade" ? (
        <ul id={idDaLista} data-grade-compra-rapida data-recolhida={recolhida ? "" : undefined} className={`grid grid-cols-2 gap-2.5 cr-md:grid-cols-3 cr-md:gap-3 cr-painel:gap-4 ${classeRecolhida}`}>
          {secao.produtos.map(cartao)}
        </ul>
      ) : (
        // Celular: um abaixo do outro (cartão horizontal); tablet em diante: lado a lado, foto em cima.
        <ul
          id={idDaLista}
          data-grade-compra-rapida
          data-lista-compra-rapida
          data-recolhida={recolhida ? "" : undefined}
          className={`grid grid-cols-1 gap-3 cr-md:grid-cols-2 cr-md:gap-4 ${total > 2 ? "cr-lg:grid-cols-3 cr-painel:grid-cols-2 cr-painel-largo:grid-cols-3" : ""} ${classeRecolhida}`}
        >
          {secao.produtos.map(cartao)}
        </ul>
      )}

      {recolhimento !== "nenhum" && !abertaPelaEscolha && (
        <button
          type="button"
          data-ver-todos={recolhida ? "recolhida" : "aberta"}
          aria-expanded={!recolhida}
          aria-controls={idDaLista}
          onClick={alternarVerTodos}
          className={`inline-flex min-h-11 items-center justify-center gap-1.5 self-center rounded-full border border-marca/45 bg-superficie px-5 text-sm font-semibold text-marca transition-colors hover:bg-marca-suave/60 ${recolhimento === "so-celular" ? "cr-md:hidden" : ""}`}
        >
          {recolhida ? `Ver todos (${total})` : "Ver menos"}
          <IconeSetaBaixo className={`h-4 w-4 transition-transform ${recolhida ? "" : "rotate-180"}`} />
        </button>
      )}
    </section>
  );
}

/* ---------- Produtos ---------- */

/*
 * Botões de quantidade com área de toque confortável. Com quantidade zero, no tablet (lg+) aparece só
 * o "+" (como no layout aprovado); no celular o controle completo fica sempre à vista.
 */
function SeletorQuantidade({ nome, quantidade, aoAlterar, tamanho = "normal" }: { nome: string; quantidade: number; aoAlterar: (delta: 1 | -1) => void; tamanho?: "pequeno" | "normal" }) {
  const lado = tamanho === "pequeno" ? "h-9 w-9" : "h-10 w-10 cr-md:h-11 cr-md:w-11";
  const botao = `grid shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-35 ${lado}`;
  const ocultarNoTablet = quantidade === 0 && tamanho !== "pequeno" ? "cr-painel:hidden" : "";
  return (
    <div role="group" aria-label={`Quantidade de ${nome}`} className="flex items-center gap-1.5">
      <button type="button" data-diminuir aria-label={`Menos ${nome}`} disabled={quantidade === 0} onClick={() => aoAlterar(-1)} className={`${botao} ${ocultarNoTablet} border-borda bg-superficie text-conteudo hover:bg-superficie-suave`}>
        <IconeMenos className="h-4 w-4" />
      </button>
      <span data-quantidade={quantidade} aria-live="polite" className={`${ocultarNoTablet} w-6 text-center text-base font-semibold tabular-nums ${quantidade > 0 ? "text-conteudo" : "text-conteudo-suave"}`}>
        {quantidade}
      </span>
      <button type="button" data-aumentar aria-label={`Mais ${nome}`} onClick={() => aoAlterar(1)} className={`${botao} border-marca-forte bg-marca-forte text-marca-conteudo hover:opacity-90`}>
        <IconeMais className="h-4 w-4" />
      </button>
    </div>
  );
}

function Imagem({ produto, classe }: { produto: ProdutoCompraRapida; classe: string }) {
  return produto.imagemUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- imagem do armazenamento público, já dimensionada no envio
    <img src={produto.imagemUrl} alt="" loading="lazy" decoding="async" className={`${classe} object-cover`} />
  ) : (
    <span aria-hidden className={`${classe} grid place-items-center bg-marca-suave text-marca-suave-conteudo`}>
      <IconeImagem className="h-6 w-6 opacity-60" />
    </span>
  );
}

// Selecionado: fundo verde bem suave e borda verde discreta — um destaque só, sem contorno duplo.
const estiloDoCartao = (escolhido: boolean) =>
  `overflow-hidden rounded-jaa border transition-colors ${escolhido ? "border-marca/45 bg-marca-suave/45" : "border-borda bg-superficie"}`;

/*
 * QUANTIDADE num conjunto só: uma pílula verde — "+ Adicionar" enquanto não há nenhum; depois
 * "− n +" no mesmo lugar e do mesmo tamanho (nada salta na tela). Botões de 40 px de altura.
 */
/*
 * `discreta` (bebidas): o "Adicionar" em verde suave — várias lado a lado não competem com o "Pagar";
 * adicionada, vira a pílula verde como a dos pratos.
 */
/*
 * Celular (abaixo de `cr-md`): sem o texto — "Adicionar" vira um botão redondo só com o "+" (a ação
 * continua no aria-label) e o "− n +" fica mais estreito, sem perder os 36–40 px de toque.
 */
function PilulaQuantidade({ nome, quantidade, aoAlterar, discreta = false }: { nome: string; quantidade: number; aoAlterar: (delta: 1 | -1) => void; discreta?: boolean }) {
  const forma = `flex items-center rounded-full ${discreta ? "h-9 w-full" : "h-10 w-[5.75rem] cr-md:w-[6.5rem]"}`;
  if (quantidade === 0) {
    const formaInicial = discreta ? "ml-auto h-9 w-9 cr-md:ml-0 cr-md:w-full cr-md:px-3" : "h-10 w-10 cr-md:w-[6.5rem] cr-md:px-3";
    return (
      <button
        type="button"
        data-aumentar
        aria-label={`Adicionar ${nome}`}
        onClick={() => aoAlterar(1)}
        className={`flex shrink-0 items-center justify-center gap-1 rounded-full font-semibold transition-colors ${formaInicial} ${discreta ? "bg-marca-suave text-[13px] text-marca-suave-conteudo hover:bg-marca/20" : "bg-marca-forte text-sm text-marca-conteudo hover:opacity-90"}`}
      >
        <IconeMais className="h-5 w-5 cr-md:h-4 cr-md:w-4" />
        <span className="hidden cr-md:inline">Adicionar</span>
      </button>
    );
  }
  const botao = `grid w-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-white/15 ${discreta ? "h-9" : "h-10"}`;
  return (
    <div role="group" aria-label={`Quantidade de ${nome}`} className={`${forma} shrink-0 justify-between bg-marca-forte text-marca-conteudo`}>
      <button type="button" data-diminuir aria-label={`Menos ${nome}`} onClick={() => aoAlterar(-1)} className={botao}>
        <IconeMenos className="h-4 w-4" />
      </button>
      <span data-quantidade={quantidade} aria-live="polite" className="min-w-5 text-center text-base font-bold tabular-nums">
        {quantidade}
      </span>
      <button type="button" data-aumentar aria-label={`Mais ${nome}`} onClick={() => aoAlterar(1)} className={botao}>
        <IconeMais className="h-4 w-4" />
      </button>
    </div>
  );
}

/*
 * LAYOUT "LISTA" (o do Sabor da Casa). Celular: cartão horizontal — miniatura quadrada à esquerda, do porte da foto das bebidas
 * (igual em todos os pratos, qualquer que seja o tamanho da descrição),
 * nome, acompanhamentos e, embaixo, preço e quantidade. Tablet em diante: foto em cima, mais baixa
 * que larga, para os dois pratos caberem lado a lado sem cartões altos.
 */
function CartaoLista({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <li data-produto-compra-rapida={produto.id} className={`flex min-w-0 cr-md:flex-col ${estiloDoCartao(quantidade > 0)}`}>
      <Imagem produto={produto} classe="m-3 mr-0 aspect-square w-24 shrink-0 self-start rounded-jaa-compacto min-[400px]:w-[6.5rem] cr-md:m-0 cr-md:w-full cr-md:rounded-none cr-md:aspect-[16/9] cr-painel:aspect-[2/1]" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3 cr-md:p-4 cr-painel:p-3.5">
        <h3 className="fonte-display text-base font-bold leading-snug text-conteudo [overflow-wrap:anywhere] cr-md:text-lg">{nomeSemQuebrarMedida(produto.nome)}</h3>
        {produto.descricao && <p className="line-clamp-3 text-[13px] leading-snug text-conteudo-suave cr-md:line-clamp-2 cr-md:text-sm">{produto.descricao}</p>}
        {/* Quebra quando o preço e a pílula não cabem lado a lado (cartão estreito): a pílula desce, à direita, nunca cortada. */}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1.5">
          <span className="whitespace-nowrap text-lg font-bold tabular-nums text-conteudo cr-md:text-xl">{formatarPrecoCentavos(produto.precoCentavos)}</span>
          <span className="ml-auto">
            <PilulaQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} />
          </span>
        </div>
      </div>
    </li>
  );
}

/*
 * LAYOUT "GRADE": duas colunas no celular, foto em cima (4:3), nome em até duas linhas, descrição curta
 * e, embaixo, preço e a mesma pílula da lista (quebra para a linha de baixo quando não cabe ao lado).
 */
function CartaoGrade({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <li data-produto-compra-rapida={produto.id} className={`flex min-w-0 flex-col ${estiloDoCartao(quantidade > 0)}`}>
      <Imagem produto={produto} classe="aspect-[4/3] w-full" />
      <div className="flex flex-1 flex-col gap-1 p-2.5 cr-md:p-3">
        <h3 className="fonte-display line-clamp-3 text-[15px] font-bold leading-snug text-conteudo [overflow-wrap:anywhere] cr-md:line-clamp-2 cr-md:text-base">{nomeSemQuebrarMedida(produto.nome)}</h3>
        {produto.descricao && <p className="line-clamp-2 text-xs leading-snug text-conteudo-suave cr-md:text-[13px]">{produto.descricao}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1.5">
          <span className="whitespace-nowrap text-base font-bold tabular-nums text-conteudo cr-md:text-lg">{formatarPrecoCentavos(produto.precoCentavos)}</span>
          <span className="ml-auto">
            <PilulaQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} />
          </span>
        </div>
      </div>
    </li>
  );
}

/*
 * BEBIDA: cartão pequeno — foto quadrada inteira (nada por cima), nome em até duas linhas, preço e,
 * numa área própria embaixo, o "+" que vira "− n +". Pegar uma bebida não acrescenta etapa.
 */
function CartaoCompacto({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <li data-produto-compra-rapida={produto.id} className={`relative flex w-32 shrink-0 snap-start flex-col cr-sm:w-auto ${estiloDoCartao(quantidade > 0)}`}>
      <Imagem produto={produto} classe="aspect-[5/4] w-full" />
      <div className="flex flex-1 flex-col gap-1 p-2">
        <h3 className="line-clamp-2 min-h-[2lh] text-xs font-semibold leading-snug text-conteudo cr-md:text-sm">{nomeSemQuebrarMedida(produto.nome)}</h3>
        <span className="text-sm font-bold tabular-nums text-conteudo">{formatarPrecoCentavos(produto.precoCentavos)}</span>
        <div className="mt-auto pt-0.5">
          <PilulaQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} discreta />
        </div>
      </div>
    </li>
  );
}

/* ---------- Pedido e pagamento ---------- */

interface Resumo {
  produtos: ProdutoCompraRapida[];
  quantidades: Quantidades;
  total: number;
  itens: number;
  aberta: boolean;
  aviso: string | null;
  erro: string | null;
  enviando: boolean;
  aoPagar: () => void;
  mostrarEmail: boolean;
  emailPagador: string;
  aoMudarEmail: (email: string) => void;
}

/*
 * E-mail do comprador: alguns provedores exigem para gerar o Pix. Só aparece quando a API pediu (a conta
 * não tem e-mail verificado); o Pix direto nunca pede. A tela não diz qual provedor.
 */
function CampoEmailPagador({ emailPagador, aoMudarEmail }: Pick<Resumo, "emailPagador" | "aoMudarEmail">) {
  const id = useId();
  return (
    <div data-email-pagador>
      <CampoTexto
        id={id}
        rotulo="Seu e-mail"
        dica="Usado só para gerar o seu Pix."
        type="email"
        inputMode="email"
        autoComplete="email"
        maxLength={254}
        value={emailPagador}
        onChange={(evento) => aoMudarEmail(evento.target.value)}
      />
    </div>
  );
}

function Avisos({ erro, aberta, aviso, mostrarEmail, emailPagador, aoMudarEmail }: Pick<Resumo, "erro" | "aberta" | "aviso" | "mostrarEmail" | "emailPagador" | "aoMudarEmail">) {
  return (
    <>
      {mostrarEmail && <CampoEmailPagador emailPagador={emailPagador} aoMudarEmail={aoMudarEmail} />}
      {erro && (
        <p role="alert" className="text-sm text-perigo">
          {erro}
        </p>
      )}
      {!aberta && (
        <p data-fechado className="text-sm font-medium text-aviso">
          {aviso ?? "Fechado agora."}
        </p>
      )}
    </>
  );
}

function BotaoPagar({ itens, aberta, enviando, aoPagar, grande = false, largo = false }: Pick<Resumo, "itens" | "aberta" | "enviando" | "aoPagar"> & { grande?: boolean; largo?: boolean }) {
  return (
    <button
      type="button"
      data-pagar-com-pix
      disabled={itens === 0 || !aberta || enviando}
      onClick={aoPagar}
      className={`flex items-center justify-center rounded-jaa bg-marca-forte px-3.5 font-semibold text-marca-conteudo shadow-cartao transition-opacity min-[360px]:px-5 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap ${grande ? "min-h-14 w-full text-lg" : "min-h-12 text-base"} ${largo ? "cr-md:min-h-14 cr-md:min-w-72 cr-md:text-lg" : ""}`}
    >
      {enviando ? "Gerando pedido…" : "Pagar"}
    </button>
  );
}

/*
 * BARRA INFERIOR (celular e tablet em pé), no padrão da navegação do Android: ícone com nome curto embaixo e
 * um indicador discreto de quantidade. "Pedidos" (os já feitos — some no autoatendimento) e "Sacola" (o que
 * ainda vai ser pago) abrem folhas que sobem de baixo; o total e "Pagar" ficam sempre à vista. Avisos (fechado,
 * erro, e-mail pedido pelo provedor) aparecem logo acima, só quando existem.
 */
function BarraInferior({
  integrado = false,
  pedidos,
  aoAbrirPedidos,
  aoAbrirSacola,
  ...resumo
}: Resumo & { integrado?: boolean; pedidos: readonly PedidoCompraRapida[] | null; aoAbrirPedidos: () => void; aoAbrirSacola: () => void }) {
  const quantidadeTotal = Object.values(resumo.quantidades).reduce((soma, quantidade) => soma + quantidade, 0);
  const indicador = pedidos ? indicadorDosPedidos(pedidos) : null;
  /*
   * Balcão: a barra é FIXA na tela e muda de altura (avisos). A folga no fim dos produtos acompanha a altura
   * real (`--altura-rodape-compra`): o último produto sempre aparece acima dela.
   */
  const rodape = useRef<HTMLElement>(null);
  useEffect(() => {
    const elemento = rodape.current;
    if (!elemento || integrado) return;
    const medir = () => document.documentElement.style.setProperty("--altura-rodape-compra", `${elemento.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => {
      observador.disconnect();
      document.documentElement.style.removeProperty("--altura-rodape-compra");
    };
  }, [integrado]);
  return (
    <footer
      ref={rodape}
      data-rodape-compra-rapida
      data-barra-inferior
      // Na conversa: presa ao fim da área (acima da navegação do Jaaa, que já cuida da área segura).
      className={`${integrado ? "sticky" : "fixed inset-x-0"} bottom-0 z-20 border-t border-borda bg-superficie/95 shadow-[0_-4px_12px_rgb(0_0_0/0.05)] backdrop-blur cr-painel:hidden`}
      style={{ paddingBottom: integrado ? "0.25rem" : "max(0.25rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex w-full max-w-xl flex-col gap-1 px-2 pt-1 min-[360px]:px-3 cr-sm:max-w-none cr-sm:px-5 cr-md:px-6 cr-lg:max-w-6xl">
        {(resumo.erro || !resumo.aberta || resumo.mostrarEmail) && (
          <div className="flex flex-col gap-1 px-1 pt-1">
            <Avisos {...resumo} />
          </div>
        )}
        <div className="flex items-center gap-0.5 min-[360px]:gap-1">
          {indicador && (
            <BotaoDaBarra
              rotulo="Pedidos"
              descricao={
                indicador.emAndamento === 0
                  ? "Meus pedidos"
                  : `Meus pedidos: ${indicador.emAndamento} em andamento${indicador.aguardandoPagamento > 0 ? `, ${indicador.aguardandoPagamento} aguardando pagamento` : ""}`
              }
              contador={indicador.emAndamento}
              atencao={indicador.aguardandoPagamento > 0}
              dados={{ "data-barra-pedidos": indicador.emAndamento }}
              aoTocar={aoAbrirPedidos}
            >
              <IconePedidos className="h-6 w-6" />
            </BotaoDaBarra>
          )}
          <BotaoDaBarra
            rotulo="Sacola"
            descricao={quantidadeTotal === 0 ? "Sacola vazia" : `Sacola: ${quantidadeTotal} ${quantidadeTotal === 1 ? "item" : "itens"}`}
            contador={quantidadeTotal}
            dados={{ "data-barra-sacola": quantidadeTotal }}
            aoTocar={aoAbrirSacola}
          >
            <IconeSacola className="h-6 w-6" />
          </BotaoDaBarra>
          <p className="ml-auto flex min-w-0 flex-col items-end pr-1.5 leading-none min-[360px]:pr-2.5">
            <span className="text-[11px] text-conteudo-suave">Total</span>
            <span data-total-compra-rapida={resumo.total} className="fonte-display mt-0.5 whitespace-nowrap text-lg font-bold tabular-nums text-conteudo min-[360px]:text-xl cr-md:text-2xl">
              {formatarPrecoCentavos(resumo.total)}
            </span>
          </p>
          <BotaoPagar {...resumo} largo />
        </div>
      </div>
    </footer>
  );
}

/** Um item da barra: ícone, nome curto embaixo e o indicador no canto do ícone (só com quantidade). */
function BotaoDaBarra({
  rotulo,
  descricao,
  contador,
  atencao = false,
  dados,
  aoTocar,
  children,
}: {
  rotulo: string;
  descricao: string;
  contador: number;
  atencao?: boolean;
  dados: Record<`data-${string}`, string | number>;
  aoTocar: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={descricao}
      aria-haspopup="dialog"
      onClick={aoTocar}
      {...dados}
      className="flex h-14 min-w-[3.25rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-jaa px-1.5 text-conteudo transition-colors hover:bg-superficie-suave focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-marca min-[360px]:min-w-14 min-[360px]:px-2"
    >
      <span className="relative">
        {children}
        {contador > 0 && (
          <span
            aria-hidden
            className={`absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ring-2 ring-superficie ${atencao ? "bg-ouro text-conteudo" : "bg-marca-forte text-marca-conteudo"}`}
          >
            {contador > 99 ? "99+" : contador}
          </span>
        )}
      </span>
      <span className="text-[11px] font-medium leading-none">{rotulo}</span>
    </button>
  );
}

type AcoesDosItens = { aoAlterar: (produtoId: string, delta: 1 | -1) => void; aoRemover: (produtoId: string) => void };

function ItensDoPedido({ produtos, quantidades, aoAlterar, aoRemover }: Pick<Resumo, "produtos" | "quantidades"> & AcoesDosItens) {
  const escolhidos = produtos.filter((produto) => (quantidades[produto.id] ?? 0) > 0);
  if (escolhidos.length === 0) {
    return (
      <p data-pedido-vazio className="py-8 text-center text-sm text-conteudo-suave">
        Nada escolhido ainda. Toque em <span className="font-semibold text-marca">+</span> nos produtos.
      </p>
    );
  }
  return (
          <ul className="flex flex-col divide-y divide-borda">
            {escolhidos.map((produto) => {
              const quantidade = quantidades[produto.id] ?? 0;
              return (
                <li key={produto.id} data-item-pedido={produto.id} className="flex flex-col gap-2 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-sm font-medium leading-snug text-conteudo [overflow-wrap:anywhere]">
                      <span className="font-bold tabular-nums">{quantidade}×</span> {produto.nome}
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-conteudo">{formatarPrecoCentavos(produto.precoCentavos * quantidade)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <SeletorQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={(delta) => aoAlterar(produto.id, delta)} tamanho="pequeno" />
                    <button type="button" data-remover-item aria-label={`Remover ${produto.nome}`} onClick={() => aoRemover(produto.id)} className="min-h-9 rounded-jaa-compacto px-2 text-sm font-medium text-conteudo-suave hover:bg-superficie-suave hover:text-perigo">
                      Remover
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
  );
}

function PainelPedido({
  aoAlterar,
  aoRemover,
  pedidos,
  aoAbrirPedidos,
  ...resumo
}: Resumo & AcoesDosItens & { pedidos: readonly PedidoCompraRapida[] | null; aoAbrirPedidos: () => void }) {
  const indicador = pedidos && pedidos.length > 0 ? indicadorDosPedidos(pedidos) : null;
  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-borda px-4 py-2">
        <h2 className="py-1 text-lg font-bold text-conteudo">Seu pedido</h2>
        {/* Desktop/tablet deitado: os pedidos já feitos, na mesma folha do celular (aqui, painel lateral). */}
        {indicador && (
          <button
            type="button"
            data-painel-meus-pedidos
            aria-haspopup="dialog"
            onClick={aoAbrirPedidos}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-borda px-3 text-sm font-medium text-conteudo hover:bg-superficie-suave"
          >
            <IconePedidos className="h-4 w-4" />
            Meus pedidos
            {indicador.emAndamento > 0 && (
              <span className={`rounded-full px-1.5 text-xs font-bold tabular-nums ${indicador.aguardandoPagamento > 0 ? "bg-ouro text-conteudo" : "bg-marca-suave text-marca-suave-conteudo"}`}>{indicador.emAndamento}</span>
            )}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        <ItensDoPedido produtos={resumo.produtos} quantidades={resumo.quantidades} aoAlterar={aoAlterar} aoRemover={aoRemover} />
      </div>
      <div className="flex flex-col gap-3 border-t border-borda bg-superficie-suave px-4 py-4">
        <Avisos {...resumo} />
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-base font-medium text-conteudo">Total</span>
          <span data-total-painel={resumo.total} className="fonte-display text-3xl font-bold tabular-nums text-conteudo">
            {formatarPrecoCentavos(resumo.total)}
          </span>
        </div>
        <BotaoPagar {...resumo} grande />
        <p className="text-center text-xs text-conteudo-suave">Retire seu pedido no balcão.</p>
      </div>
    </>
  );
}

const TOM_DO_SELO: Record<SituacaoCompraRapida, string> = {
  aguardando_pagamento: "bg-ouro/25 text-conteudo",
  pagamento_confirmado: "bg-marca-suave text-marca-suave-conteudo",
  entregue: "bg-superficie-suave text-conteudo-suave",
  cancelado: "bg-perigo/10 text-perigo",
};

/*
 * MEUS PEDIDOS (folha): os pedidos JÁ FEITOS por esta sessão nesta empresa — nunca a sacola. Expansão
 * progressiva: a linha diz número, situação e total; tocar mostra os itens, a etapa no balcão, "Ver detalhes"
 * (o Pix ou a confirmação) e, quando cabe, o cancelamento — com confirmação, e só o servidor decide.
 */
function ListaMeusPedidos({
  pedidos,
  aoVerDetalhes,
  aoAtualizar,
}: {
  pedidos: readonly PedidoCompraRapida[];
  aoVerDetalhes: (pedidoId: string) => void;
  aoAtualizar: (pedido: PedidoCompraRapida) => void;
}) {
  // O primeiro em andamento já vem aberto: é quase sempre o que a pessoa veio ver.
  const [aberto, setAberto] = useState<string | null>(() => pedidos.find((pedido) => acaoDeCancelamento(pedido) !== "nenhuma")?.id ?? null);
  const [cancelando, setCancelando] = useState<PedidoCompraRapida | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (pedidos.length === 0) {
    return (
      <p data-meus-pedidos-vazio className="py-10 text-center text-sm text-conteudo-suave">
        Nenhum pedido feito por aqui ainda. Depois de pagar, seus pedidos aparecem nesta lista.
      </p>
    );
  }

  async function confirmarCancelamento() {
    if (!cancelando) return;
    setOcupado(true);
    setErro(null);
    const resultado = await cancelarPedidoCompraRapida(cancelando.id);
    setOcupado(false);
    if (!resultado.ok) {
      setErro(resultado.status === 0 ? "Sem conexão. Nada foi cancelado. Tente de novo." : resultado.mensagem);
      return;
    }
    aoAtualizar(resultado.dados);
    setCancelando(null);
  }

  return (
    <>
      <ul data-meus-pedidos className="-mx-1 flex flex-col divide-y divide-borda">
        {pedidos.map((pedido) => {
          const situacao = situacaoCompraRapida(pedido);
          const expandido = aberto === pedido.id;
          const etapa = etapaNoBalcao(pedido);
          const acao = acaoDeCancelamento(pedido);
          return (
            <li key={pedido.id} data-meu-pedido={pedido.id} data-situacao={situacao}>
              <button
                type="button"
                aria-expanded={expandido}
                aria-controls={`detalhe-meu-pedido-${pedido.id}`}
                onClick={() => setAberto(expandido ? null : pedido.id)}
                className="flex min-h-14 w-full items-center gap-3 rounded-jaa px-1 py-2.5 text-left hover:bg-superficie-suave"
              >
                <span className="fonte-display text-lg font-bold tabular-nums text-conteudo">{formatarNumeroCompraRapida(pedido.numero)}</span>
                <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TOM_DO_SELO[situacao]}`}>{ROTULO_SITUACAO_COMPRA_RAPIDA[situacao]}</span>
                  <span className="text-xs text-conteudo-suave">{quantidadeDeItens(pedido)}</span>
                </span>
                <span className="text-sm font-semibold tabular-nums text-conteudo">{formatarPrecoCentavos(pedido.totalCentavos)}</span>
                <IconeSetaBaixo className={`h-4 w-4 shrink-0 text-conteudo-suave transition-transform ${expandido ? "rotate-180" : ""}`} />
              </button>
              {expandido && (
                <div id={`detalhe-meu-pedido-${pedido.id}`} className="flex flex-col gap-3 px-1 pb-4">
                  <ul className="flex flex-col gap-1 rounded-jaa bg-superficie-suave px-3 py-2 text-sm">
                    {pedido.itens.map((item, indice) => (
                      <li key={`${item.nomeProduto}-${indice}`} className="flex justify-between gap-3">
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <span className="font-semibold tabular-nums">{item.quantidade}×</span> {item.nomeProduto}
                        </span>
                        <span className="shrink-0 tabular-nums text-conteudo-suave">{formatarPrecoCentavos(item.subtotalCentavos)}</span>
                      </li>
                    ))}
                  </ul>
                  {etapa && <p className="text-sm font-medium text-conteudo">{etapa}</p>}
                  {situacao === "cancelado" && pedido.motivoCancelamento && <p className="text-sm text-conteudo-suave">Motivo: {pedido.motivoCancelamento}</p>}
                  {acao === "falar-com-o-balcao" && <p className="text-xs text-conteudo-suave">Pagamento confirmado. Para cancelar, fale com o balcão.</p>}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-ver-detalhes-pedido={pedido.id}
                      onClick={() => aoVerDetalhes(pedido.id)}
                      className="min-h-11 flex-1 rounded-jaa bg-marca-forte px-4 text-sm font-semibold text-marca-conteudo"
                    >
                      {situacao === "aguardando_pagamento" ? "Ver Pix e detalhes" : "Ver detalhes"}
                    </button>
                    {acao === "cancelar" && (
                      <button
                        type="button"
                        data-cancelar-meu-pedido={pedido.id}
                        onClick={() => {
                          setErro(null);
                          setCancelando(pedido);
                        }}
                        className="min-h-11 rounded-jaa border border-borda px-4 text-sm font-medium text-perigo hover:bg-perigo/5"
                      >
                        Cancelar pedido
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {cancelando && (
        <ConfirmarCancelamento pedido={cancelando} ocupado={ocupado} erro={erro} aoConfirmar={() => void confirmarCancelamento()} aoDesistir={() => setCancelando(null)} />
      )}
    </>
  );
}

/* ---------- Autoatendimento: inatividade ---------- */

/*
 * Conta o tempo SEM TOQUE só enquanto há atendimento em curso (algo escolhido ou pedido na tela). Avisa
 * antes e, sem resposta, volta à tela inicial. Relógio só no navegador: nenhuma chamada ao servidor.
 */
function ControleDeInatividade({ tela, aoRecomecar }: { tela: ReturnType<typeof atendimentoEmCurso>; aoRecomecar: () => void }) {
  const ultimoToque = useRef(0);
  const [ocioso, setOcioso] = useState(0);

  useEffect(() => {
    ultimoToque.current = Date.now();
    void Promise.resolve().then(() => setOcioso(0));
    if (!tela) return;
    const aoTocar = () => {
      ultimoToque.current = Date.now();
    };
    const eventos = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const evento of eventos) window.addEventListener(evento, aoTocar, { passive: true });
    const relogio = window.setInterval(() => {
      const decorrido = Date.now() - ultimoToque.current;
      if (faseDaInatividade(decorrido, tela) === "recomecar") {
        ultimoToque.current = Date.now();
        setOcioso(0);
        aoRecomecar();
      } else setOcioso(decorrido);
    }, 1000);
    return () => {
      for (const evento of eventos) window.removeEventListener(evento, aoTocar);
      window.clearInterval(relogio);
    };
  }, [tela, aoRecomecar]);

  if (!tela || faseDaInatividade(ocioso, tela) !== "aviso") return null;
  return (
    <AvisoInatividade
      segundos={segundosParaRecomecar(ocioso, tela)}
      aoContinuar={() => {
        ultimoToque.current = Date.now();
        setOcioso(0);
      }}
      aoRecomecar={aoRecomecar}
    />
  );
}

function AvisoInatividade({ segundos, aoContinuar, aoRecomecar }: { segundos: number; aoContinuar: () => void; aoRecomecar: () => void }): ReactNode {
  return (
    <div data-aviso-inatividade role="alertdialog" aria-modal="true" aria-labelledby="titulo-inatividade" className="fixed inset-0 z-50 grid place-items-center bg-conteudo/40 p-4">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-jaa bg-superficie p-6 text-center shadow-cartao">
        <h2 id="titulo-inatividade" className="text-xl font-bold text-conteudo">
          Ainda está aí?
        </h2>
        <p className="text-base text-conteudo-suave">
          Em <span className="font-bold tabular-nums text-conteudo">{segundos} s</span> a tela volta ao início para o próximo cliente. Um pedido já feito continua valendo no balcão.
        </p>
        <button type="button" data-continuar-atendimento onClick={aoContinuar} className="min-h-14 rounded-jaa bg-marca-forte px-4 text-lg font-semibold text-marca-conteudo">
          Continuar
        </button>
        <button type="button" data-recomecar-atendimento onClick={aoRecomecar} className="min-h-11 rounded-jaa border border-borda px-4 text-sm font-medium text-conteudo">
          Novo atendimento
        </button>
      </div>
    </div>
  );
}
