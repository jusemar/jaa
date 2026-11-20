"use client";

import type { ContaAtual, GrupoOpcoesPublico } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { avisarEmDestaque } from "@/components/ui/avisos";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { obterCatalogo, obterProdutoDoCatalogo } from "@/features/catalogo/lib/api-catalogo";
import { lerCarrinho, quantidadeTotal, type Carrinho } from "../lib/carrinho";
import { planejarTransferencia, revalidarCarrinho, textoDaRevisao, type PlanoTransferencia } from "../lib/carrinho-do-visitante";
import { carrinhoAtual, guardarCarrinho } from "../lib/deposito-carrinho";

/*
 * O visitante criou a conta ou entrou (o AppJaa continua montado, só a `conta` muda): o carrinho que ele
 * montou vai para a identidade PESSOAL da conta — e só nessa transição. Trocar de conta depois, ou entrar
 * sem ter sido visitante nesta página, não leva carrinho nenhum. Ver `carrinho-do-visitante.ts`.
 */
export function TransferenciaCarrinhoVisitante({ conta }: { conta: ContaAtual }) {
  const pessoalId = conta.identidadePessoal?.id ?? null;
  const ehVisitante = conta.visitante !== null && conta.visitante !== undefined;
  // A identidade do visitante desta página (a do carrinho dele), enquanto não houver conta.
  const [visitanteId, setVisitanteId] = useState<string | null>(ehVisitante ? pessoalId : null);
  if (ehVisitante && pessoalId !== null && visitanteId !== pessoalId) setVisitanteId(pessoalId);
  const [pergunta, setPergunta] = useState<Extract<PlanoTransferencia, { tipo: "perguntar" }> | null>(null);

  useEffect(() => {
    if (ehVisitante || visitanteId === null || pessoalId === null) return;
    const de = visitanteId;
    // Fora do caminho síncrono do efeito: a transferência atualiza estado. Uma vez só por transição.
    void Promise.resolve().then(() => {
      setVisitanteId(null);
      const plano = planejarTransferencia(de, pessoalId, carrinhoAtual);
      if (plano.tipo === "nada") return;
      if (plano.tipo === "perguntar") return setPergunta(plano);
      if (plano.tipo === "mover") return void moverEConferir(plano.de, plano.para, plano.carrinho);
      if (plano.descartarDoVisitante) guardarCarrinho(plano.descartarDoVisitante, null);
      void conferirComOCatalogo(plano.identidadeId);
    });
  }, [ehVisitante, visitanteId, pessoalId]);

  if (!pergunta) return null;
  const resumo = (carrinho: Carrinho) => `${carrinho.empresa.nome} (${quantidadeTotal(carrinho)} ${quantidadeTotal(carrinho) === 1 ? "item" : "itens"})`;
  return (
    <DialogoConfirmacao
      titulo="Você já tinha um carrinho nesta conta"
      texto={`Na conta: ${resumo(pergunta.daConta)}. Montado agora: ${resumo(pergunta.doVisitante)}. Um pedido é de uma empresa só — qual carrinho fica?`}
      rotuloConfirmar="Usar o que montei agora"
      rotuloCancelar="Manter o da conta"
      dados={{ "data-escolher-carrinho": true }}
      idTitulo="titulo-escolher-carrinho"
      aoConfirmar={() => {
        setPergunta(null);
        void moverEConferir(pergunta.de, pergunta.para, pergunta.doVisitante);
      }}
      aoCancelar={() => {
        // A pessoa decidiu ficar com o da conta: o do visitante deixa de existir.
        setPergunta(null);
        guardarCarrinho(pergunta.de, null);
        void conferirComOCatalogo(pergunta.para);
      }}
    />
  );
}

/** Grava na pessoal e só então apaga o do visitante (se a gravação não pegou, ele continua lá). */
async function moverEConferir(de: string, para: string, carrinho: Carrinho) {
  guardarCarrinho(para, carrinho);
  const gravado = lerCarrinho(para);
  if (gravado && gravado.empresa.identidadeId === carrinho.empresa.identidadeId && gravado.itens.length === carrinho.itens.length) guardarCarrinho(de, null);
  await conferirComOCatalogo(para);
}

/** Preço, disponibilidade e montagem pelo catálogo de agora; o que mudou é avisado e o carrinho fica para revisar. */
async function conferirComOCatalogo(identidadeId: string) {
  const carrinho = carrinhoAtual(identidadeId);
  if (!carrinho) return;
  const empresaId = carrinho.empresa.identidadeId;
  const catalogo = await obterCatalogo(empresaId);
  // Sem catálogo agora (rede, empresa fora do ar): fica como está, e a confirmação no servidor confere.
  if (!catalogo.ok) return;
  const disponiveis = new Map(catalogo.dados.produtos.map((produto) => [produto.id, produto]));
  const comMontagem = [...new Set(carrinho.itens.filter((item) => item.escolhas.length > 0 || disponiveis.get(item.produtoId)?.personalizavel).map((item) => item.produtoId))].filter((id) => disponiveis.has(id));
  const grupos = new Map<string, readonly GrupoOpcoesPublico[]>();
  await Promise.all(
    comMontagem.map(async (produtoId) => {
      const detalhe = await obterProdutoDoCatalogo(empresaId, produtoId);
      if (detalhe.ok) grupos.set(produtoId, detalhe.dados.grupos);
    }),
  );
  // Lido de novo: a pessoa pode ter mexido no carrinho enquanto o catálogo chegava.
  const atual = carrinhoAtual(identidadeId);
  if (!atual || atual.empresa.identidadeId !== empresaId) return;
  const revisao = revalidarCarrinho(atual, { produtos: catalogo.dados.produtos, grupos });
  const texto = textoDaRevisao(revisao);
  if (!texto) return;
  guardarCarrinho(identidadeId, revisao.carrinho);
  avisarEmDestaque("Seu carrinho foi conferido", texto);
}
