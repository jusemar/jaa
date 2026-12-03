"use client";

import { ROTULO_SITUACAO_COMPRA_RAPIDA, formatarNumeroCompraRapida, situacaoCompraRapida, type CompraRapidaPublica, type PedidoCompraRapida, type ProdutoCompraRapida } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { IconeImagem, IconeMais, IconeMenos, IconeSetaBaixo } from "@/components/ui/icones";
import { buscarContaAtual } from "@/features/autenticacao/lib/api-conta";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import {
  criarPedidoCompraRapida,
  encerrarSessaoDeAutoatendimento,
  garantirSessaoDeAutoatendimento,
  garantirSessaoParaComprar,
  listarMeusPedidosCompraRapida,
  obterCompraRapidaPublica,
} from "../lib/api-compra-rapida";
import { atendimentoEmCurso, faseDaInatividade, segundosParaRecomecar } from "../lib/atendimento";
import { alterarQuantidade, assinaturaDaSelecao, itensSelecionados, manterSoOferecidos, removerDaSelecao, totalDaSelecao, type Quantidades } from "../lib/selecao";
import { abaAtual, abasDaVitrine } from "../lib/vitrine";
import { ControleDoTerminal } from "./controle-do-terminal";
import { PedidoCompraRapidaTela } from "./pedido-compra-rapida";

/*
 * COMPRA RÁPIDA — RETIRADA NO BALCÃO (`/@usuario/balcao`, direto ou pelo QR Code do balcão). Uma tela
 * para escolher e uma para pagar com Pix e ver o número do pedido. Nada de carrinho, endereço, frete ou
 * cadastro: a sessão de visitante só nasce no toque em "Pagar com Pix" (abrir a página não cria nada).
 *
 * UMA página para todos os aparelhos (mesma lógica, mesma API; só a apresentação muda):
 * - celular: abas de categoria, grade de 2 colunas (ou o produto em destaque, se a aba tem um só) e o
 *   total com "Pagar com Pix" preso ao pé da tela;
 * - tablet em pé: grade de 3 colunas, produto único em cartão horizontal e o resumo "Seu pedido" no pé
 *   da tela (expansível para alterar ou remover itens);
 * - tela larga E deitada (variante `painel:` — tablet na horizontal, desktop): a grade à esquerda e o
 *   painel "Seu pedido" fixo à direita, onde se aumenta, diminui ou remove item e paga.
 * - AUTOATENDIMENTO (`?modo=autoatendimento`, tablet da loja): o mesmo, mais o controle discreto do
 *   terminal (tela cheia), um atendimento
 *   por cliente (sessão de visitante própria, encerrada ao terminar) e volta à tela inicial por
 *   inatividade, com aviso. Limpar a tela nunca cancela pedido nem confirma pagamento.
 * Cores: a paleta aprovada da Compra Rápida (`.tema-balcao`), só nesta página.
 */

const PARAMETRO_PEDIDO = "pedido";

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

export function PaginaCompraRapida({ inicial, autoatendimento = false }: { inicial: CompraRapidaPublica; autoatendimento?: boolean }) {
  const [dados, setDados] = useState(inicial);
  const [quantidades, setQuantidades] = useState<Quantidades>({});
  const [abaEscolhida, setAbaEscolhida] = useState<string | null>(null);
  // No tablet da loja o pedido NUNCA vem da URL: o próximo cliente não reabre o pedido do anterior.
  const [pedidoAberto, setPedidoAberto] = useState<string | null>(() => (autoatendimento ? null : lerPedidoDaUrl()));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [meusPedidos, setMeusPedidos] = useState<PedidoCompraRapida[]>([]);
  // Mesma seleção = mesma tentativa: reenviar depois de uma falha de rede nunca cria dois pedidos.
  const tentativa = useRef<{ assinatura: string; idCliente: string } | null>(null);
  // Encerramento da sessão do cliente anterior em andamento: a próxima compra espera por ele.
  const limpeza = useRef<Promise<void>>(Promise.resolve());

  const { empresa, produtos, funcionamento } = dados;
  const aberta = funcionamento.estado.abertoAgora;
  const abas = abasDaVitrine(dados);
  const aba = abaAtual(abas, abaEscolhida);
  const total = totalDaSelecao(quantidades, produtos);
  const itens = itensSelecionados(quantidades, produtos);
  const alterar = (produtoId: string, delta: 1 | -1) => setQuantidades((atuais) => alterarQuantidade(atuais, produtoId, delta));
  const remover = (produtoId: string) => setQuantidades((atuais) => removerDaSelecao(atuais, produtoId));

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

  function abrirPedido(pedidoId: string | null) {
    if (!autoatendimento) gravarPedidoNaUrl(pedidoId);
    setPedidoAberto(pedidoId);
    window.scrollTo({ top: 0 });
  }

  // NOVO ATENDIMENTO (tablet): limpa a tela e a sessão do cliente que saiu. O pedido dele fica no servidor.
  const recomecar = useCallback(() => {
    setQuantidades({});
    setAbaEscolhida(null);
    setPedidoAberto(null);
    setErro(null);
    tentativa.current = null;
    window.scrollTo({ top: 0 });
    limpeza.current = encerrarSessaoDeAutoatendimento();
    // Uma leitura da oferta por atendimento (preço ou produto pode ter mudado); nada periódico.
    void obterCompraRapidaPublica(empresa.identidadeId).then((atualizada) => {
      if (atualizada.ok) setDados(atualizada.dados);
    });
  }, [empresa.identidadeId]);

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
      const resultado = await criarPedidoCompraRapida({ idCliente: tentativa.current.idCliente, empresaIdentidadeId: empresa.identidadeId, itens });
      if (!resultado.ok) {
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
      if (!autoatendimento) setMeusPedidos((atuais) => [resultado.dados, ...atuais.filter((pedido) => pedido.id !== resultado.dados.id)]);
      abrirPedido(resultado.dados.id);
    } finally {
      setEnviando(false);
    }
  }

  const resumo = { produtos, quantidades, total, itens: itens.length, aberta, aviso: funcionamento.estado.aviso, erro, enviando, aoPagar: () => void pagarComPix() };

  return (
    // Tablet deitado / desktop escolhendo: a tela tem a altura da janela, só a grade rola e o painel
    // "Seu pedido" ocupa a altura toda (total e "Pagar com Pix" sempre embaixo, à vista).
    <main data-compra-rapida data-modo={autoatendimento ? "autoatendimento" : "balcao"} className={`tema-balcao min-h-dvh ${pedidoAberto ? "" : "painel:h-dvh painel:overflow-hidden"}`}>
      <div className={`mx-auto flex w-full max-w-lg flex-col gap-3 px-4 pt-3 md:max-w-4xl painel:max-w-[1280px] painel:gap-4 painel:px-6 painel:pt-4 ${pedidoAberto ? "" : "painel:h-full painel:pb-4"}`}>
        <Cabecalho dados={dados} autoatendimento={autoatendimento} />

        {pedidoAberto ? (
          <div className={`mx-auto w-full max-w-lg pt-1 ${autoatendimento ? "painel:max-w-4xl" : ""}`}>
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
          <div className="flex flex-col gap-3 painel:grid painel:min-h-0 painel:flex-1 painel:grid-cols-[minmax(0,1fr)_minmax(300px,32%)] painel:gap-6">
            <section aria-label="Produtos" className="flex min-w-0 flex-col gap-3 pb-36 painel:h-full painel:overflow-y-auto painel:pb-2">
              {abas.length > 1 && <AbasCategorias abas={abas} ativa={aba?.id ?? null} quantidades={quantidades} aoEscolher={setAbaEscolhida} />}
              {aba &&
                (aba.produtos.length === 1 && aba.produtos[0] ? (
                  <ProdutoEmDestaque produto={aba.produtos[0]} quantidade={quantidades[aba.produtos[0].id] ?? 0} aoAlterar={(delta) => alterar(aba.produtos[0]!.id, delta)} />
                ) : (
                  <ul data-grade-compra-rapida className="grid grid-cols-2 gap-3 md:grid-cols-3 painel:grid-cols-2 painel-largo:grid-cols-3">
                    {aba.produtos.map((produto) => (
                      <CartaoProduto key={produto.id} produto={produto} quantidade={quantidades[produto.id] ?? 0} aoAlterar={(delta) => alterar(produto.id, delta)} />
                    ))}
                  </ul>
                ))}
              {!autoatendimento && meusPedidos.length > 0 && <MeusPedidos pedidos={meusPedidos} aoAbrir={abrirPedido} />}
            </section>

            {/* Tablet deitado e desktop: o pedido sempre à vista, ao lado da grade. */}
            <aside aria-label="Seu pedido" data-painel-pedido className="hidden painel:flex painel:h-full painel:min-h-0 painel:flex-col painel:overflow-hidden painel:rounded-jaa painel:border painel:border-borda painel:bg-superficie painel:shadow-cartao">
              <PainelPedido {...resumo} aoAlterar={alterar} aoRemover={remover} />
            </aside>
          </div>
        )}
      </div>

      {/* Celular e tablet em pé: total e pagamento presos ao pé da tela, sem cobrir os produtos. */}
      {!pedidoAberto && <RodapePagamento {...resumo} aoAlterar={alterar} aoRemover={remover} />}

      {autoatendimento && <ControleDeInatividade tela={atendimentoEmCurso({ itensEscolhidos: itens.length, pedidoAberto: pedidoAberto !== null })} aoRecomecar={recomecar} />}
    </main>
  );
}

/* ---------- Cabeçalho ---------- */

function Cabecalho({ dados, autoatendimento }: { dados: CompraRapidaPublica; autoatendimento: boolean }) {
  const { empresa, funcionamento } = dados;
  const aberta = funcionamento.estado.abertoAgora;
  return (
    <header data-cabecalho-balcao className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <AvatarIdentidade identidade={{ identidadeId: empresa.identidadeId, nomeExibicao: empresa.nome, tipo: "empresarial", fotoUrl: empresa.fotoUrl }} tamanho="medio" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="fonte-display truncate text-base font-bold leading-tight text-conteudo min-[400px]:text-lg md:text-xl">{empresa.nome}</h1>
          <p className="flex min-w-0 items-center gap-x-1.5 text-xs leading-tight text-conteudo-suave md:text-sm">
            <span className="truncate">@{empresa.nomeUsuario}</span>
            <span aria-hidden>·</span>
            <span className="hidden shrink-0 painel:inline">Escolha, pague e retire no balcão</span>
            <span aria-hidden className="hidden painel:inline">·</span>
            <span data-situacao-funcionamento={aberta ? "aberto" : "fechado"} className={`inline-flex shrink-0 items-center gap-1 font-semibold ${aberta ? "text-marca" : "text-aviso"}`}>
              <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${aberta ? "bg-marca" : "bg-aviso"}`} />
              {aberta ? "Aberto" : "Fechado"}
            </span>
          </p>
        </div>
        {autoatendimento && <ControleDoTerminal />}
      </div>
      <p data-faixa-balcao className="rounded-jaa-compacto bg-marca-suave px-3 py-1 text-center text-[13px] font-medium leading-snug text-marca-suave-conteudo md:text-sm painel:hidden">
        Escolha, pague e retire no balcão.
      </p>
    </header>
  );
}

/* ---------- Abas (categorias reais) ---------- */

function AbasCategorias({ abas, ativa, quantidades, aoEscolher }: { abas: ReturnType<typeof abasDaVitrine>; ativa: string | null; quantidades: Quantidades; aoEscolher: (id: string) => void }) {
  return (
    <nav aria-label="Categorias" className="sticky top-0 z-10 -mx-4 bg-fundo/95 px-4 py-1.5 backdrop-blur painel:mx-0 painel:px-0 painel:pt-0">
      <ul role="tablist" data-abas-compra-rapida className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {abas.map((aba) => {
          const selecionada = aba.id === ativa;
          const escolhidos = aba.produtos.reduce((soma, produto) => soma + (quantidades[produto.id] ?? 0), 0);
          return (
            <li key={aba.id} className="shrink-0">
              <button
                type="button"
                role="tab"
                aria-selected={selecionada}
                data-aba={aba.nome}
                onClick={() => aoEscolher(aba.id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors md:min-h-12 md:px-5 md:text-base ${
                  selecionada ? "bg-marca-forte text-marca-conteudo shadow-cartao" : "border border-borda bg-superficie-suave text-conteudo hover:bg-marca-suave"
                }`}
              >
                {aba.nome}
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

/* ---------- Produtos ---------- */

/*
 * Botões de quantidade com área de toque confortável. Com quantidade zero, no tablet (lg+) aparece só
 * o "+" (como no layout aprovado); no celular o controle completo fica sempre à vista.
 */
function SeletorQuantidade({ nome, quantidade, aoAlterar, tamanho = "normal" }: { nome: string; quantidade: number; aoAlterar: (delta: 1 | -1) => void; tamanho?: "pequeno" | "normal" }) {
  const lado = tamanho === "pequeno" ? "h-9 w-9" : "h-10 w-10 md:h-11 md:w-11";
  const botao = `grid shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-35 ${lado}`;
  const ocultarNoTablet = quantidade === 0 && tamanho !== "pequeno" ? "painel:hidden" : "";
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

// Categoria com UM produto (ex.: o prato do dia): imagem horizontal compacta, sem ocupar a tela toda.
function ProdutoEmDestaque({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <article
      data-produto-compra-rapida={produto.id}
      data-destaque
      className={`flex flex-col overflow-hidden rounded-jaa border bg-superficie shadow-cartao md:max-w-2xl md:flex-row ${quantidade > 0 ? "border-marca" : "border-borda"}`}
    >
      <Imagem produto={produto} classe="aspect-[2/1] max-h-44 w-full md:aspect-[4/3] md:max-h-none md:w-[45%] md:shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 p-3.5 md:gap-2 md:p-5">
        <h2 className="fonte-display text-lg font-bold leading-snug text-conteudo [overflow-wrap:anywhere] md:text-xl">{produto.nome}</h2>
        {produto.descricao && <p className="line-clamp-3 text-sm leading-relaxed text-conteudo-suave">{produto.descricao}</p>}
        <div className="mt-1 flex items-center justify-between gap-3">
          <span className="text-lg font-bold tabular-nums text-conteudo">{formatarPrecoCentavos(produto.precoCentavos)}</span>
          <SeletorQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} />
        </div>
      </div>
    </article>
  );
}

function CartaoProduto({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <li data-produto-compra-rapida={produto.id} className={`flex min-w-0 flex-col overflow-hidden rounded-jaa border bg-superficie shadow-cartao ${quantidade > 0 ? "border-marca" : "border-borda"}`}>
      <Imagem produto={produto} classe="aspect-[4/3] w-full painel:aspect-[16/10]" />
      <div className="flex flex-1 flex-col gap-1 p-2.5 md:p-3">
        <h2 className="line-clamp-2 text-sm font-semibold leading-snug text-conteudo [overflow-wrap:anywhere] md:text-base">{produto.nome}</h2>
        {produto.descricao && <p className="line-clamp-2 text-xs leading-snug text-conteudo-suave md:text-sm">{produto.descricao}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1.5">
          <span className="text-sm font-bold tabular-nums text-conteudo md:text-base">{formatarPrecoCentavos(produto.precoCentavos)}</span>
          <SeletorQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} />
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
}

function Avisos({ erro, aberta, aviso }: Pick<Resumo, "erro" | "aberta" | "aviso">) {
  return (
    <>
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
      className={`flex items-center justify-center rounded-jaa bg-marca-forte px-5 font-semibold text-marca-conteudo shadow-cartao transition-opacity disabled:cursor-not-allowed disabled:opacity-45 ${grande ? "min-h-14 w-full text-lg" : "min-h-12 text-base"} ${largo ? "md:min-h-14 md:min-w-72 md:text-lg" : ""}`}
    >
      {enviando ? "Gerando pedido…" : "Pagar com Pix"}
    </button>
  );
}

/*
 * Pé da tela (celular e tablet em pé): total e "Pagar com Pix" sempre à vista. Com algo escolhido, a
 * linha "Seu pedido" abre a lista para alterar ou remover itens sem procurar o produto na grade.
 */
function RodapePagamento({ aoAlterar, aoRemover, ...resumo }: Resumo & AcoesDosItens) {
  const [aberto, setAberto] = useState(false);
  const quantidadeTotal = Object.values(resumo.quantidades).reduce((soma, quantidade) => soma + quantidade, 0);
  const expandido = aberto && resumo.itens > 0;
  return (
    <footer data-rodape-compra-rapida className="fixed inset-x-0 bottom-0 z-20 border-t border-borda bg-superficie/95 shadow-[0_-6px_16px_rgb(0_0_0/0.06)] backdrop-blur painel:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto flex w-full max-w-lg flex-col gap-1.5 px-4 py-2.5 md:max-w-4xl">
        {resumo.itens > 0 && (
          <button
            type="button"
            data-ver-seu-pedido={expandido ? "aberto" : "fechado"}
            aria-expanded={expandido}
            aria-controls="itens-seu-pedido"
            onClick={() => setAberto((atual) => !atual)}
            className="flex min-h-9 items-center gap-2 text-left text-sm text-conteudo"
          >
            <span className="font-semibold">Seu pedido</span>
            <span className="text-conteudo-suave">
              · {quantidadeTotal} {quantidadeTotal === 1 ? "item" : "itens"}
            </span>
            <span className="ml-auto text-xs font-medium text-marca">{expandido ? "Fechar" : "Ver e alterar"}</span>
            <IconeSetaBaixo className={`h-4 w-4 text-marca transition-transform ${expandido ? "" : "rotate-180"}`} />
          </button>
        )}
        {expandido && (
          <div id="itens-seu-pedido" data-itens-rodape className="max-h-[45dvh] overflow-y-auto border-y border-borda">
            <ItensDoPedido produtos={resumo.produtos} quantidades={resumo.quantidades} aoAlterar={aoAlterar} aoRemover={aoRemover} />
          </div>
        )}
        <Avisos {...resumo} />
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col leading-tight">
            <span className="text-xs text-conteudo-suave">Total</span>
            <span data-total-compra-rapida={resumo.total} className="fonte-display text-xl font-bold tabular-nums text-conteudo md:text-2xl">
              {formatarPrecoCentavos(resumo.total)}
            </span>
          </div>
          <BotaoPagar {...resumo} largo />
        </div>
      </div>
    </footer>
  );
}

type AcoesDosItens = { aoAlterar: (produtoId: string, delta: 1 | -1) => void; aoRemover: (produtoId: string) => void };

function ItensDoPedido({ produtos, quantidades, aoAlterar, aoRemover }: Pick<Resumo, "produtos" | "quantidades"> & AcoesDosItens) {
  const escolhidos = produtos.filter((produto) => (quantidades[produto.id] ?? 0) > 0);
  if (escolhidos.length === 0) {
    return (
      <p data-pedido-vazio className="py-8 text-center text-sm text-conteudo-suave">
        Toque em <span className="font-semibold text-marca">+</span> nos produtos para montar seu pedido.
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

function PainelPedido({ aoAlterar, aoRemover, ...resumo }: Resumo & AcoesDosItens) {
  return (
    <>
      <h2 className="border-b border-borda px-4 py-3 text-lg font-bold text-conteudo">Seu pedido</h2>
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
        <p className="text-center text-xs text-conteudo-suave">Pagamento direto ao estabelecimento.</p>
      </div>
    </>
  );
}

/*
 * "Seus pedidos aqui" — discreto: uma linha recolhida no fim da página. O que importa de cara (quantos
 * aguardam pagamento) aparece já na linha; tocar abre a lista completa, como antes.
 */
function MeusPedidos({ pedidos, aoAbrir }: { pedidos: PedidoCompraRapida[]; aoAbrir: (pedidoId: string) => void }) {
  const aguardando = pedidos.filter((pedido) => situacaoCompraRapida(pedido) === "aguardando_pagamento").length;
  return (
    <details data-meus-pedidos className="group mt-1 rounded-jaa border border-borda bg-superficie/70 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap px-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-conteudo">Seus pedidos aqui</span>
        <span className="text-xs text-conteudo-suave">({pedidos.length})</span>
        {aguardando > 0 && (
          <span data-meus-pedidos-aguardando className="rounded-full bg-ouro/25 px-2 py-0.5 text-xs font-semibold text-aviso">
            {aguardando} <span className="min-[420px]:hidden">a pagar</span>
            <span className="hidden min-[420px]:inline">aguardando pagamento</span>
          </span>
        )}
        <IconeSetaBaixo className="ml-auto h-4 w-4 text-conteudo-suave transition-transform group-open:rotate-180" />
      </summary>
      <ul className="flex flex-col divide-y divide-borda border-t border-borda">
        {pedidos.map((pedido) => {
          const situacao = situacaoCompraRapida(pedido);
          return (
            <li key={pedido.id}>
              <button type="button" data-abrir-meu-pedido={pedido.id} onClick={() => aoAbrir(pedido.id)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-superficie-suave">
                <span className="font-semibold tabular-nums">{formatarNumeroCompraRapida(pedido.numero)}</span>
                <span className={`min-w-0 flex-1 truncate text-xs ${situacao === "aguardando_pagamento" ? "font-medium text-aviso" : "text-conteudo-suave"}`}>{ROTULO_SITUACAO_COMPRA_RAPIDA[situacao]}</span>
                <span className="text-xs font-medium tabular-nums">{formatarPrecoCentavos(pedido.totalCentavos)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </details>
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
