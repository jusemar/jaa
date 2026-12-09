"use client";

import {
  MOTIVOS_CANCELAMENTO_COMPRA_RAPIDA,
  MOTIVOS_CANCELAMENTO_SUGERIDOS,
  MOTIVO_CANCELAMENTO_TAMANHO_MAXIMO,
  podeCancelarPedido,
  rotuloAcaoAvancar,
  situacaoCompraRapida,
  type Pedido,
} from "@jaa/contratos";
import { useState } from "react";

/**
 * Ações operacionais do pedido: só a PRÓXIMA ação válida (nunca sete botões de status) e, enquanto
 * fizer sentido, o cancelamento — que exige confirmação explícita e um motivo curto.
 *
 * COMPRA RÁPIDA: primeiro "Confirmar pagamento" (só depois de ver o Pix na conta, com confirmação
 * explícita), depois "Entregar pedido". Entregar sem o pagamento confirmado nem aparece.
 */
export function AcoesPedidoEmpresa({
  pedido,
  ocupado,
  aoAvancar,
  aoCancelar,
  aoConfirmarPagamento,
  simulado = false,
}: {
  pedido: Pedido;
  ocupado: boolean;
  aoAvancar: () => void;
  aoCancelar: (motivo: string) => void;
  aoConfirmarPagamento?: (() => void) | undefined;
  // Pedido SIMULADO do antigo modo demonstração (histórico): nenhum Pix existiu para ele.
  simulado?: boolean;
}) {
  const compraRapida = pedido.origem === "compra_rapida";
  const motivos: readonly string[] = compraRapida ? MOTIVOS_CANCELAMENTO_COMPRA_RAPIDA : MOTIVOS_CANCELAMENTO_SUGERIDOS;
  const [cancelando, setCancelando] = useState(false);
  const [confirmandoPagamento, setConfirmandoPagamento] = useState(false);
  const [motivo, setMotivo] = useState<string>(motivos[0] ?? "");
  const [outroMotivo, setOutroMotivo] = useState("");
  const aguardandoPagamento = compraRapida && situacaoCompraRapida(pedido) === "aguardando_pagamento";
  // Na retirada a própria empresa marca "retirado"; na entrega, "pronto" segue pelo entregador.
  // Na Compra Rápida, entregar só existe depois do pagamento confirmado.
  const rotuloAvancar = aguardandoPagamento ? null : rotuloAcaoAvancar(pedido.status, pedido.modalidade, pedido.origem);
  const motivoEscolhido = (motivo === "Outro motivo" ? outroMotivo : motivo).trim();

  if (!rotuloAvancar && !podeCancelarPedido(pedido.status)) {
    return (
      <p data-sem-acoes className="text-xs text-conteudo-suave">
        Este pedido está encerrado.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {aguardandoPagamento && pedido.confirmacaoAutomatica && (
          <p data-confirmacao-automatica className="w-full text-sm text-conteudo-suave">
            Pix pelo Mercado Pago: o pagamento é confirmado automaticamente quando entrar.
          </p>
        )}
        {aguardandoPagamento && aoConfirmarPagamento && !pedido.confirmacaoAutomatica && !confirmandoPagamento && (
          <button type="button" data-confirmar-pagamento disabled={ocupado} onClick={() => setConfirmandoPagamento(true)} className="rounded bg-marca-forte px-3 py-1.5 text-sm font-medium text-marca-conteudo disabled:opacity-50">
            Confirmar pagamento
          </button>
        )}
        {rotuloAvancar && (
          <button type="button" data-avancar-pedido disabled={ocupado} onClick={aoAvancar} className="rounded bg-marca px-3 py-1.5 text-sm text-white disabled:opacity-50">
            {rotuloAvancar}
          </button>
        )}
        {podeCancelarPedido(pedido.status) && !cancelando && (
          <button type="button" data-cancelar-pedido onClick={() => setCancelando(true)} className="rounded-jaa border border-perigo/40 px-3 py-1.5 text-sm text-perigo">
            Cancelar pedido
          </button>
        )}
      </div>

      {/* Confirmar o pagamento é um FATO que não se desfaz: pede a conferência no banco antes. O Jaaa não vê
          o extrato: a confirmação é sempre MANUAL, de quem conferiu a conta do estabelecimento. */}
      {confirmandoPagamento && aoConfirmarPagamento && (
        <div role="group" aria-label="Confirmar pagamento" className="flex flex-col gap-2 rounded-jaa border border-marca/40 bg-marca-suave/40 p-2 text-sm">
          <p>
            {simulado
              ? "Pedido simulado (antiga demonstração): nenhum valor foi cobrado e ele não é venda. Concluir assim mesmo? Não pode ser desfeito."
              : "Confira na conta bancária do estabelecimento se o Pix deste pedido entrou (valor e horário). O Jaaa não verifica o recebimento: a confirmação é sua e não pode ser desfeita."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-confirmar-pagamento-definitivo
              disabled={ocupado}
              onClick={() => {
                aoConfirmarPagamento();
                setConfirmandoPagamento(false);
              }}
              className="rounded-jaa-compacto bg-marca-forte px-3 py-1.5 text-sm font-medium text-marca-conteudo disabled:opacity-50"
            >
              {simulado ? "Sim, concluir" : "Sim, o pagamento entrou"}
            </button>
            <button type="button" onClick={() => setConfirmandoPagamento(false)} className="rounded-jaa border px-3 py-1.5 text-sm">
              Ainda não
            </button>
          </div>
        </div>
      )}

      {/* Cancelar não acontece por um clique: exige motivo e confirmação. */}
      {cancelando && (
        <div role="group" aria-label="Cancelar pedido" className="flex flex-col gap-2 rounded-jaa border border-perigo/40 bg-perigo/5 p-2 text-sm">
          <p>Cancelar este pedido? O cliente verá o cancelamento e o motivo.</p>
          <label className="flex flex-col gap-1 text-xs">
            Motivo
            <select name="motivoCancelamento" value={motivo} onChange={(evento) => setMotivo(evento.target.value)} className="rounded-jaa border border-borda px-2 py-1 text-sm">
              {[...motivos, "Outro motivo"].map((opcao) => (
                <option key={opcao} value={opcao}>
                  {opcao}
                </option>
              ))}
            </select>
          </label>
          {motivo === "Outro motivo" && (
            <input
              name="outroMotivo"
              value={outroMotivo}
              maxLength={MOTIVO_CANCELAMENTO_TAMANHO_MAXIMO}
              placeholder="Explique em poucas palavras"
              onChange={(evento) => setOutroMotivo(evento.target.value)}
              className="rounded-jaa border border-borda px-2 py-1"
            />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              data-confirmar-cancelamento
              disabled={ocupado || motivoEscolhido.length < 3}
              onClick={() => {
                aoCancelar(motivoEscolhido);
                setCancelando(false);
              }}
              className="rounded-jaa-compacto bg-perigo px-3 py-1.5 text-sm font-medium text-marca-conteudo disabled:opacity-50"
            >
              Confirmar cancelamento
            </button>
            <button type="button" onClick={() => setCancelando(false)} className="rounded-jaa border px-3 py-1.5 text-sm">
              Manter pedido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
