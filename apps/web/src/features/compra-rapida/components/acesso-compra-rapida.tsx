"use client";

import type { FuncionamentoPublico } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { caminhoDoBalcao } from "@/features/link/lib/link-do-jaa";
import { obterCompraRapidaPublica } from "../lib/api-compra-rapida";

/*
 * ACESSO À COMPRA RÁPIDA a partir do cardápio TRADICIONAL (página `/@usuario` e conversa).
 *
 * A página tradicional continua a mesma: isto é só um atalho para `/@usuario/balcao`, mostrado quando a
 * Compra Rápida está de fato aberta ao público (capacidade + chave Pix + produto oferecido). Quem decide
 * é a MESMA consulta pública da página do balcão (404 = não mostra nada) — sem contrato novo, e uma
 * leitura só por abertura do cardápio, sem consulta periódica.
 *
 * - Empresa que vende SÓ pela Compra Rápida (cardápio sem modalidade de pedido): bloco explicando como
 *   comprar, para ninguém ficar diante de um cardápio sem botão de compra sem entender o porquê.
 * - Empresa com outras modalidades: uma linha discreta; o carrinho da conversa segue igual.
 *
 * A situação mostrada é a COMERCIAL (aberta/fechada para compras), que não tem relação com o
 * "on-line/off-line" do topo da conversa — esse é a presença de quem atende no mensageiro.
 */
export function AcessoCompraRapida({
  identidadeEmpresaId,
  nomeUsuario,
  soCompraRapida,
  oculto = false,
}: {
  identidadeEmpresaId: string;
  nomeUsuario: string;
  soCompraRapida: boolean;
  // Escondido (ex.: detalhe de um produto aberto) sem desmontar: a consulta não se repete.
  oculto?: boolean;
}) {
  const [funcionamento, setFuncionamento] = useState<FuncionamentoPublico | null>(null);

  useEffect(() => {
    let ativo = true;
    void obterCompraRapidaPublica(identidadeEmpresaId).then((resultado) => {
      if (ativo) setFuncionamento(resultado.ok ? resultado.dados.funcionamento : null);
    });
    return () => {
      ativo = false;
    };
  }, [identidadeEmpresaId]);

  if (!funcionamento || oculto) return null;
  const aberta = funcionamento.estado.abertoAgora;
  const situacao = aberta ? "Aberto para compras" : (funcionamento.estado.resumo ?? "Fechado agora");
  const endereco = caminhoDoBalcao(nomeUsuario);

  const selo = (
    <span data-situacao-comercial={aberta ? "aberta" : "fechada"} className="flex items-center gap-1.5 text-xs font-semibold">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${aberta ? "bg-marca" : "bg-aviso"}`} />
      <span className={aberta ? "text-marca" : "text-aviso"}>{situacao}</span>
    </span>
  );

  if (soCompraRapida) {
    return (
      <section data-acesso-compra-rapida="exclusiva" aria-label="Como comprar" className="flex flex-col gap-2.5 rounded-jaa border border-marca/25 bg-marca-suave p-3 shadow-cartao sm:flex-row sm:items-center sm:gap-4 sm:p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {selo}
          <p className="text-sm font-semibold text-marca-suave-conteudo">Para comprar, use a Compra rápida</p>
          <p className="text-xs leading-snug text-conteudo-suave">Escolha os produtos, pague com Pix e retire no balcão. Sem cadastro.</p>
        </div>
        <a href={endereco} className="flex min-h-11 shrink-0 items-center justify-center rounded-jaa bg-marca-forte px-5 text-sm font-semibold text-marca-conteudo shadow-cartao transition-opacity hover:opacity-90">
          Compra rápida
        </a>
      </section>
    );
  }

  return (
    <a
      href={endereco}
      data-acesso-compra-rapida="atalho"
      className="flex min-h-11 items-center gap-3 rounded-jaa border border-borda bg-superficie px-3 py-2 shadow-cartao transition-colors hover:bg-realce"
    >
      <span aria-hidden className="text-base">⚡</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold text-conteudo">Compra rápida</span>
        <span className="text-xs text-conteudo-suave">Pague com Pix e retire no balcão</span>
      </span>
      {selo}
    </a>
  );
}
