"use client";

import { ROTULO_SITUACAO_COMPRA_RAPIDA, formatarNumeroCompraRapida, situacaoCompraRapida, type CompraRapidaPublica, type PedidoCompraRapida, type ProdutoCompraRapida } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { IconeImagem, IconeMais, IconeMenos } from "@/components/ui/icones";
import { buscarContaAtual } from "@/features/autenticacao/lib/api-conta";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { criarPedidoCompraRapida, garantirSessaoParaComprar, listarMeusPedidosCompraRapida, obterCompraRapidaPublica } from "../lib/api-compra-rapida";
import { alterarQuantidade, assinaturaDaSelecao, itensSelecionados, manterSoOferecidos, totalDaSelecao, type Quantidades } from "../lib/selecao";
import { PedidoCompraRapidaTela } from "./pedido-compra-rapida";

/*
 * COMPRA RÁPIDA — RETIRADA NO LOCAL: o que o link público (`/@usuario`, direto ou pelo QR Code do balcão)
 * abre quando a empresa vende assim. Uma tela para escolher as quantidades e uma para pagar com Pix e
 * ver o número do pedido. Nada de carrinho, endereço, frete ou cadastro: a sessão de visitante só nasce
 * no toque em "Pagar com Pix" (abrir a página não cria nada no servidor).
 *
 * LAYOUT: coluna única e estreita (é uma compra de celular); o total e o botão ficam presos ao pé da
 * tela, sempre à mão, mesmo com muitos produtos. Cores e componentes são os do Jaaa.
 */

const PARAMETRO_PEDIDO = "pedido";

function lerPedidoDaUrl(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(PARAMETRO_PEDIDO);
}

// O pedido aberto vai para a URL: recarregar a página (ou voltar a ela) mostra o mesmo número.
function gravarPedidoNaUrl(pedidoId: string | null) {
  const url = new URL(window.location.href);
  if (pedidoId) url.searchParams.set(PARAMETRO_PEDIDO, pedidoId);
  else url.searchParams.delete(PARAMETRO_PEDIDO);
  window.history.replaceState(window.history.state, "", url);
}

export function PaginaCompraRapida({ inicial }: { inicial: CompraRapidaPublica }) {
  const [dados, setDados] = useState(inicial);
  const [quantidades, setQuantidades] = useState<Quantidades>({});
  // A página só monta no navegador (depois da consulta pública), então a URL já está disponível aqui.
  const [pedidoAberto, setPedidoAberto] = useState<string | null>(lerPedidoDaUrl);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [meusPedidos, setMeusPedidos] = useState<PedidoCompraRapida[]>([]);
  // Mesma seleção = mesma tentativa: reenviar depois de uma falha de rede nunca cria dois pedidos.
  const tentativa = useRef<{ assinatura: string; idCliente: string } | null>(null);

  const { empresa, produtos, funcionamento } = dados;
  const aberta = funcionamento.estado.abertoAgora;
  const total = totalDaSelecao(quantidades, produtos);
  const itens = itensSelecionados(quantidades, produtos);

  const carregarMeusPedidos = useCallback(async () => {
    const lista = await listarMeusPedidosCompraRapida(empresa.identidadeId);
    if (lista.ok) setMeusPedidos(lista.dados.pedidos);
  }, [empresa.identidadeId]);

  useEffect(() => {
    // Só se já houver sessão (conta ou visitante) mostra os pedidos dela: abrir a página não cria sessão.
    void buscarContaAtual().then((conta) => {
      if (conta.ok) void carregarMeusPedidos();
    });
  }, [carregarMeusPedidos]);

  function abrirPedido(pedidoId: string | null) {
    gravarPedidoNaUrl(pedidoId);
    setPedidoAberto(pedidoId);
    window.scrollTo({ top: 0 });
  }

  async function pagarComPix() {
    if (itens.length === 0 || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const sessao = await garantirSessaoParaComprar(empresa.identidadeId);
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
      setMeusPedidos((atuais) => [resultado.dados, ...atuais.filter((pedido) => pedido.id !== resultado.dados.id)]);
      abrirPedido(resultado.dados.id);
    } finally {
      setEnviando(false);
    }
  }

  if (pedidoAberto) {
    return (
      <Moldura dados={dados}>
        <PedidoCompraRapidaTela
          pedidoId={pedidoAberto}
          aoFazerOutroPedido={() => {
            abrirPedido(null);
            void carregarMeusPedidos();
          }}
        />
      </Moldura>
    );
  }

  return (
    <Moldura dados={dados}>
      <section aria-label="Produtos" className="flex flex-col gap-3 pb-40">
        {produtos.length === 1 && produtos[0] ? (
          <ProdutoUnico produto={produtos[0]} quantidade={quantidades[produtos[0].id] ?? 0} aoAlterar={(delta) => setQuantidades((atuais) => alterarQuantidade(atuais, produtos[0]!.id, delta))} />
        ) : (
          <ul data-lista-compra-rapida className="flex flex-col divide-y divide-borda overflow-hidden rounded-jaa border border-borda bg-superficie shadow-cartao">
            {produtos.map((produto) => (
              <LinhaProduto key={produto.id} produto={produto} quantidade={quantidades[produto.id] ?? 0} aoAlterar={(delta) => setQuantidades((atuais) => alterarQuantidade(atuais, produto.id, delta))} />
            ))}
          </ul>
        )}

        {meusPedidos.length > 0 && (
          <section aria-label="Seus pedidos aqui" data-meus-pedidos className="flex flex-col gap-2 pt-2">
            <h2 className="text-sm font-semibold text-conteudo">Seus pedidos aqui</h2>
            <ul className="flex flex-col divide-y divide-borda overflow-hidden rounded-jaa border border-borda bg-superficie">
              {meusPedidos.map((pedido) => {
                const situacao = situacaoCompraRapida(pedido);
                return (
                  <li key={pedido.id}>
                    <button type="button" data-abrir-meu-pedido={pedido.id} onClick={() => abrirPedido(pedido.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-superficie-suave">
                      <span className="font-semibold tabular-nums">{formatarNumeroCompraRapida(pedido.numero)}</span>
                      <span className={`min-w-0 flex-1 truncate text-xs ${situacao === "aguardando_pagamento" ? "text-aviso" : "text-conteudo-suave"}`}>{ROTULO_SITUACAO_COMPRA_RAPIDA[situacao]}</span>
                      <span className="text-xs font-medium tabular-nums">{formatarPrecoCentavos(pedido.totalCentavos)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </section>

      {/* Total e pagamento presos ao pé da tela: sempre à mão, mesmo com muitos produtos. */}
      <footer data-rodape-compra-rapida className="fixed inset-x-0 bottom-0 z-20 border-t border-borda bg-superficie/95 backdrop-blur" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex w-full max-w-lg flex-col gap-2 px-4 py-3">
          {erro && (
            <p role="alert" className="text-sm text-perigo">
              {erro}
            </p>
          )}
          {!aberta && (
            <p data-fechado className="text-sm font-medium text-aviso">
              {funcionamento.estado.aviso ?? "Fechado agora."}
            </p>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-conteudo-suave">Total a pagar</span>
            <span data-total-compra-rapida={total} className="fonte-display text-2xl font-bold tabular-nums text-conteudo">
              {formatarPrecoCentavos(total)}
            </span>
          </div>
          <button
            type="button"
            data-pagar-com-pix
            disabled={itens.length === 0 || !aberta || enviando}
            onClick={() => void pagarComPix()}
            className="flex min-h-12 items-center justify-center rounded-jaa bg-marca-forte px-4 text-base font-semibold text-marca-conteudo shadow-cartao transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
          >
            {enviando ? "Gerando pedido…" : "Pagar com Pix"}
          </button>
          <p className="text-center text-xs text-conteudo-suave">Pagamento direto ao estabelecimento.</p>
        </div>
      </footer>
    </Moldura>
  );
}

/* ---------- Cabeçalho e moldura ---------- */

function Moldura({ dados, children }: { dados: CompraRapidaPublica; children: React.ReactNode }) {
  return (
    <main data-compra-rapida className="min-h-dvh bg-fundo">
      <div className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 pt-5">
        <Cabecalho dados={dados} />
        {children}
      </div>
    </main>
  );
}

function Cabecalho({ dados }: { dados: CompraRapidaPublica }) {
  const { empresa, funcionamento } = dados;
  const aberta = funcionamento.estado.abertoAgora;
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <AvatarIdentidade identidade={{ identidadeId: empresa.identidadeId, nomeExibicao: empresa.nome, tipo: "empresarial", fotoUrl: empresa.fotoUrl }} tamanho="grande" />
        <div className="flex min-w-0 flex-col gap-1">
          {/* Nome e @usuario lado a lado; em tela estreita o @usuario desce para a linha de baixo. */}
          <h1 className="flex flex-wrap items-baseline gap-x-2 leading-tight">
            <span className="fonte-display text-xl font-bold text-conteudo [overflow-wrap:anywhere]">{empresa.nome}</span>
            <span className="text-sm text-conteudo-suave">@{empresa.nomeUsuario}</span>
          </h1>
          <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-conteudo-suave">
            <span>Retirada no local</span>
            <span aria-hidden>·</span>
            <span data-situacao-funcionamento={aberta ? "aberto" : "fechado"} className={`inline-flex items-center gap-1 font-medium ${aberta ? "text-marca" : "text-aviso"}`}>
              <span aria-hidden className={`h-2 w-2 rounded-full ${aberta ? "bg-marca" : "bg-aviso"}`} />
              {aberta ? "Aberto" : "Fechado"}
            </span>
          </p>
        </div>
      </div>
      <div className="flex items-start gap-2 rounded-jaa border border-ouro/40 bg-ouro/10 px-3 py-2">
        <span aria-hidden className="text-base leading-5">
          ⚡
        </span>
        <p className="text-sm leading-5">
          <span className="font-semibold text-conteudo">Compra rápida</span>
          <span className="text-conteudo-suave"> · Escolha, pague e retire no balcão.</span>
        </p>
      </div>
    </header>
  );
}

/* ---------- Produtos ---------- */

function SeletorQuantidade({ nome, quantidade, aoAlterar, grande = false }: { nome: string; quantidade: number; aoAlterar: (delta: 1 | -1) => void; grande?: boolean }) {
  const botao = `grid shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-35 ${grande ? "h-12 w-12" : "h-10 w-10"}`;
  return (
    <div role="group" aria-label={`Quantidade de ${nome}`} className="flex items-center gap-2">
      <button type="button" data-diminuir aria-label={`Menos ${nome}`} disabled={quantidade === 0} onClick={() => aoAlterar(-1)} className={`${botao} border-borda bg-superficie text-conteudo hover:bg-superficie-suave`}>
        <IconeMenos className="h-4 w-4" />
      </button>
      <span data-quantidade={quantidade} aria-live="polite" className={`text-center font-semibold tabular-nums ${grande ? "w-10 text-2xl" : "w-7 text-base"} ${quantidade > 0 ? "text-conteudo" : "text-conteudo-suave"}`}>
        {quantidade}
      </span>
      <button type="button" data-aumentar aria-label={`Mais ${nome}`} onClick={() => aoAlterar(1)} className={`${botao} border-marca-forte bg-marca-forte text-marca-conteudo hover:opacity-90`}>
        <IconeMais className="h-4 w-4" />
      </button>
    </div>
  );
}

function Miniatura({ produto, classe }: { produto: ProdutoCompraRapida; classe: string }) {
  return produto.imagemUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- imagem do armazenamento público, já dimensionada no envio
    <img src={produto.imagemUrl} alt="" className={`${classe} object-cover`} />
  ) : (
    <span aria-hidden className={`${classe} grid place-items-center bg-marca-suave text-marca-suave-conteudo`}>
      <IconeImagem className="h-5 w-5 opacity-60" />
    </span>
  );
}

function LinhaProduto({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <li data-produto-compra-rapida={produto.id} className={`flex items-center gap-3 px-3 py-3 ${quantidade > 0 ? "bg-marca-suave/35" : ""}`}>
      <Miniatura produto={produto} classe="h-14 w-14 shrink-0 rounded-jaa-compacto" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium leading-snug text-conteudo [overflow-wrap:anywhere]">{produto.nome}</span>
        <span className="text-sm tabular-nums text-conteudo-suave">{formatarPrecoCentavos(produto.precoCentavos)}</span>
      </div>
      <SeletorQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} />
    </li>
  );
}

function ProdutoUnico({ produto, quantidade, aoAlterar }: { produto: ProdutoCompraRapida; quantidade: number; aoAlterar: (delta: 1 | -1) => void }) {
  return (
    <article data-produto-compra-rapida={produto.id} className="flex flex-col overflow-hidden rounded-jaa border border-borda bg-superficie shadow-cartao">
      <Miniatura produto={produto} classe="aspect-[4/3] w-full" />
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <h2 className="fonte-display text-lg font-bold leading-snug text-conteudo [overflow-wrap:anywhere]">{produto.nome}</h2>
          {produto.descricao && <p className="text-sm leading-relaxed text-conteudo-suave">{produto.descricao}</p>}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-lg font-semibold tabular-nums text-conteudo">{formatarPrecoCentavos(produto.precoCentavos)}</span>
          <SeletorQuantidade nome={produto.nome} quantidade={quantidade} aoAlterar={aoAlterar} grande />
        </div>
      </div>
    </article>
  );
}
