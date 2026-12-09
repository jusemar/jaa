"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Folha } from "@/components/ui/folha";
import { IconeConversa, IconeLoja, IconeMenu } from "@/components/ui/icones";
import { rotuloTotalNaoLidas } from "@/features/conversas/lib/nao-lidas-globais";
import { dividirBarraInferior, MAXIMO_ITENS_BARRA, type AreaApp } from "./areas";

// Item "Cardápio" da barra inferior (Modelo 1): volta à Compra Rápida da empresa em contexto.
const AREA_CARDAPIO: AreaApp = { id: "cardapio", rotulo: "Cardápio", Icone: IconeLoja, descricao: "Cardápio do estabelecimento" };

/*
 * NAVEGAÇÃO — coluna estreita no desktop, barra inferior no celular.
 *
 * É a mesma lista nos dois lugares; muda a posição. No desktop virou uma COLUNA DE ÍCONES estreita
 * para que a conversa (dois painéis: lista + mensagens) fique com a largura que merece — é ela a
 * tela principal do produto, e não o menu.
 *
 * No celular a barra fica embaixo, onde o polegar alcança, e respeita a área segura do aparelho. Com
 * mais de 5 áreas, as excedentes vão para "Mais" (`dividirBarraInferior`): nenhuma some.
 * `aria-current="page"` marca a área aberta para leitores de tela: a cor sozinha não conta.
 */

/*
 * Item de navegação no padrão da referência: ícone de 20px com rótulo pequeno e em NEGRITO embaixo;
 * ativo em jade, inativo em texto suave. É a mesma linguagem nos dois lugares (coluna e barra).
 */
function Item({
  area,
  ativa,
  aoAbrir,
  compacto,
  naoLidas = 0,
  pedidosAguardando = 0,
}: {
  area: AreaApp;
  ativa: boolean;
  aoAbrir: (id: string) => void;
  compacto: boolean;
  naoLidas?: number;
  // Só no item Pedidos: pedidos recebidos que ainda esperam a empresa.
  pedidosAguardando?: number;
}) {
  const { Icone } = area;
  return (
    <button
      type="button"
      data-area={area.id}
      aria-current={ativa ? "page" : undefined}
      // O número também vai no nome acessível: o indicador não depende só da cor.
      aria-label={
        naoLidas > 0
          ? `${area.rotulo}, ${naoLidas} ${naoLidas === 1 ? "mensagem não lida" : "mensagens não lidas"}`
          : pedidosAguardando > 0
            ? `${area.rotulo}, ${pedidosAguardando} ${pedidosAguardando === 1 ? "pedido aguardando" : "pedidos aguardando"}`
            : area.rotuloCurto
              ? area.rotulo
              : undefined
      }
      onClick={() => aoAbrir(area.id)}
      title={area.descricao}
      className={
        compacto
          ? `flex min-h-16 flex-1 flex-col items-center justify-center gap-1 px-1 text-[10px] transition-colors ${ativa ? "font-bold text-marca" : "text-conteudo-suave"}`
          : `flex min-h-[3.5rem] w-full flex-col items-center justify-center gap-1 rounded-jaa-compacto text-[10px] transition-colors ${
              ativa ? "bg-marca-suave font-bold text-marca" : "text-conteudo-suave hover:bg-realce hover:text-conteudo"
            }`
      }
    >
      <span className="relative">
        <Icone className="h-5 w-5" />
        {naoLidas > 0 && (
          <span
            data-nao-lidas-area={naoLidas}
            aria-hidden="true"
            className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-perigo px-1 text-[9px] font-bold leading-none text-white ring-2 ring-superficie"
          >
            {rotuloTotalNaoLidas(naoLidas)}
          </span>
        )}
        {pedidosAguardando > 0 && (
          <span
            data-pedidos-aguardando={pedidosAguardando}
            aria-hidden="true"
            className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-perigo px-1 text-[9px] font-bold leading-none text-white ring-2 ring-superficie"
          >
            {rotuloTotalNaoLidas(pedidosAguardando)}
          </span>
        )}
      </span>
      <span className="max-w-full truncate">{area.rotuloCurto ?? area.rotulo}</span>
    </button>
  );
}

export function NavegacaoApp({
  areas,
  areaAtiva,
  aoAbrir,
  rodape,
  ocultarNoCelular = false,
  naoLidasConversas = 0,
  pedidosAguardando = 0,
  cardapio = null,
}: {
  /*
   * Contexto comercial (conversa com empresa de Compra Rápida): "Cardápio" entra na barra do celular, depois de
   * Contatos. Ausente para quem não está numa Compra Rápida — a barra fica como sempre.
   */
  cardapio?: { ativo: boolean; aoAbrir: () => void } | null;
  areas: AreaApp[];
  areaAtiva: string;
  aoAbrir: (id: string) => void;
  // Identidade atuante e sair, no pé da coluna (desktop) e do lado da marca (celular).
  rodape?: ReactNode;
  // Conversa aberta no celular ocupa a tela inteira: a barra sai do caminho.
  ocultarNoCelular?: boolean;
  // Não lidas da identidade atuante: indicador no item Conversas, visível em qualquer área.
  naoLidasConversas?: number;
  // Pedidos recebidos aguardando a empresa: indicador no item Pedidos (pedido não é conversa).
  pedidosAguardando?: number;
}) {
  // Com "Cardápio", a barra continua com no máximo 5 posições: ele ocupa uma, o resto se divide como sempre.
  const barraBase = dividirBarraInferior(areas, cardapio ? MAXIMO_ITENS_BARRA - 1 : MAXIMO_ITENS_BARRA);
  const posicaoCardapio = Math.max(barraBase.visiveis.findIndex((area) => area.id === "contatos"), barraBase.visiveis.findIndex((area) => area.id === "conversas")) + 1;
  const barra = cardapio ? { ...barraBase, visiveis: [...barraBase.visiveis.slice(0, posicaoCardapio), AREA_CARDAPIO, ...barraBase.visiveis.slice(posicaoCardapio)] } : barraBase;
  const abrirDaBarra = (id: string) => (id === AREA_CARDAPIO.id && cardapio ? cardapio.aoAbrir() : aoAbrir(id));
  const ativaNaBarra = (id: string) => (cardapio?.ativo ? id === AREA_CARDAPIO.id : id === areaAtiva);
  const [maisAberto, setMaisAberto] = useState(false);
  /*
   * Altura REAL da barra inferior (com a área segura) em `--altura-navegacao-inferior`: quem precisa terminar
   * acima dela (conversa com Compra Rápida) usa a medida, sem número mágico. Escondida = 0.
   */
  const barraInferior = useRef<HTMLElement>(null);
  useEffect(() => {
    const elemento = barraInferior.current;
    if (!elemento) return;
    const medir = () => document.documentElement.style.setProperty("--altura-navegacao-inferior", `${elemento.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);
  return (
    <>
      {/* Desktop: coluna de ícones. Some no celular, onde a barra de baixo assume. */}
      <nav aria-label="Navegação principal" className="hidden h-dvh w-[4.75rem] shrink-0 flex-col gap-1 border-r border-borda bg-superficie px-2 py-3 md:flex">
        {/* Marca no topo da coluna, no mesmo formato do avatar da referência: círculo jade com o ícone. */}
        <span aria-hidden className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-marca text-marca-conteudo shadow-suave">
          <IconeConversa className="h-5 w-5" />
        </span>
        {areas.map((area) => (
          <Item key={area.id} area={area} ativa={area.id === areaAtiva} aoAbrir={aoAbrir} compacto={false} naoLidas={area.id === "conversas" ? naoLidasConversas : 0} pedidosAguardando={area.id === "pedidos" ? pedidosAguardando : 0} />
        ))}
        {rodape && <div className="mt-auto flex flex-col items-center gap-1">{rodape}</div>}
      </nav>

      {/* Celular: barra inferior, no alcance do polegar e acima da barra de gestos. */}
      <nav
        ref={barraInferior}
        aria-label="Navegação principal"
        className={`fixed inset-x-0 bottom-0 z-20 border-t border-borda bg-superficie md:hidden ${ocultarNoCelular ? "hidden" : "flex"}`}
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        {barra.visiveis.map((area) => (
          <Item key={area.id} area={area} ativa={ativaNaBarra(area.id)} aoAbrir={abrirDaBarra} compacto naoLidas={area.id === "conversas" ? naoLidasConversas : 0} pedidosAguardando={area.id === "pedidos" ? pedidosAguardando : 0} />
        ))}
        {barra.excedentes.length > 0 && (
          <Item area={AREA_MAIS} ativa={barra.excedentes.some((area) => area.id === areaAtiva)} aoAbrir={() => setMaisAberto(true)} compacto />
        )}
      </nav>

      {maisAberto && (
        <Folha rotulo="Mais áreas" titulo="Mais" aoFechar={() => setMaisAberto(false)}>
          <ul data-areas-excedentes className="flex flex-col gap-1 pb-2">
            {barra.excedentes.map(({ id, rotulo, descricao, Icone }) => (
              <li key={id}>
                <button
                  type="button"
                  data-area={id}
                  aria-current={id === areaAtiva ? "page" : undefined}
                  onClick={() => {
                    setMaisAberto(false);
                    aoAbrir(id);
                  }}
                  className={`flex min-h-14 w-full items-center gap-3 rounded-jaa-compacto px-3 text-left ${id === areaAtiva ? "bg-marca-suave text-marca" : "text-conteudo hover:bg-realce"}`}
                >
                  <Icone className="h-5 w-5 shrink-0" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-bold">{rotulo}</span>
                    <span className="truncate text-xs text-conteudo-suave">{descricao}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Folha>
      )}
    </>
  );
}

// Entrada da barra para as áreas que não cabem nela (o id não é área: nunca vai para o endereço).
const AREA_MAIS: AreaApp = { id: "mais", rotulo: "Mais", Icone: IconeMenu, descricao: "Outras áreas" };
