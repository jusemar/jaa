"use client";

import {
  ORIENTACAO_SITUACAO_COMPRA_RAPIDA,
  clientePodeCancelar,
  ROTULO_SITUACAO_COMPRA_RAPIDA,
  formatarNumeroCompraRapida,
  situacaoCompraRapida,
  type PedidoCompraRapida,
  type SituacaoCompraRapida,
} from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { QrCode } from "@/components/qr-code";
import { IconeCheck, IconeCopiar } from "@/components/ui/icones";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Carregando } from "@/components/ui/primitivos";
import { useStatusPedido } from "@/features/pedidos/hooks/use-status-pedido";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { conectarRealtime, obterClienteRealtime } from "@/lib/realtime/cliente-realtime";
import { cancelarPedidoCompraRapida, obterPedidoCompraRapida } from "../lib/api-compra-rapida";

/*
 * TELA DO PEDIDO (depois de "Pagar"): número em destaque, situação do pagamento, valor, o Pix
 * (QR Code e Copia e Cola) e o resumo. O cliente diz o NÚMERO no balcão — nunca é exigido comprovante;
 * a tela de confirmação serve de apoio, se preciso. "Pagamento confirmado" só aparece quando o SERVIDOR registrou a confirmação (da empresa,
 * no Pix direto, ou do provedor, na confirmação automática): a atualização chega em tempo real (e é
 * relida ao reconectar ou voltar à aba), sem consulta repetida por tempo. A tela nunca diz QUEM cobrou.
 */

const TOM_DA_SITUACAO: Record<SituacaoCompraRapida, string> = {
  aguardando_pagamento: "bg-ouro/20 text-conteudo",
  pagamento_confirmado: "bg-marca-suave text-marca-suave-conteudo",
  entregue: "bg-marca-suave text-marca-suave-conteudo",
  cancelado: "bg-perigo/10 text-perigo",
};

/*
 * No AUTOATENDIMENTO (tablet da loja) a mesma tela termina com "Novo atendimento" — que só limpa a tela
 * para o próximo cliente: o pedido continua no servidor, aguardando a empresa confirmar o pagamento.
 */
export function PedidoCompraRapidaTela({ pedidoId, aoFazerOutroPedido, autoatendimento = false }: { pedidoId: string; aoFazerOutroPedido: () => void; autoatendimento?: boolean }) {
  const [pedido, setPedido] = useState<PedidoCompraRapida | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // Cancelamento pelo próprio cliente (só aguardando pagamento; o servidor confere a cobrança antes).
  const [confirmandoCancelamento, setConfirmandoCancelamento] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [erroCancelamento, setErroCancelamento] = useState<string | null>(null);

  const reler = useCallback(async () => {
    const resultado = await obterPedidoCompraRapida(pedidoId);
    if (resultado.ok) {
      setPedido(resultado.dados);
      setErro(null);
    } else setErro(resultado.status === 404 || resultado.status === 401 ? "Este pedido não está disponível nesta sessão." : resultado.mensagem);
  }, [pedidoId]);

  async function cancelar() {
    setCancelando(true);
    setErroCancelamento(null);
    const resultado = await cancelarPedidoCompraRapida(pedidoId);
    setCancelando(false);
    if (!resultado.ok) {
      setErroCancelamento(resultado.status === 0 ? "Sem conexão. Nada foi cancelado. Tente de novo." : resultado.mensagem);
      // Pago nesse meio tempo: a tela passa a mostrar a confirmação.
      if (resultado.codigo === "PAGAMENTO_JA_CONFIRMADO") void reler();
      return;
    }
    setPedido(resultado.dados);
    setConfirmandoCancelamento(false);
  }

  useEffect(() => {
    void Promise.resolve().then(reler);
    // Já existe sessão (o pedido acabou de ser criado ou é desta sessão): o realtime traz a confirmação.
    conectarRealtime();
    const socket = obterClienteRealtime();
    const aoReconectar = () => void reler();
    const aoVoltarParaAba = () => {
      if (document.visibilityState === "visible") void reler();
    };
    socket.on("connect", aoReconectar);
    document.addEventListener("visibilitychange", aoVoltarParaAba);
    return () => {
      socket.off("connect", aoReconectar);
      document.removeEventListener("visibilitychange", aoVoltarParaAba);
    };
  }, [reler]);

  useStatusPedido(
    useCallback(
      (evento) => {
        if (evento.pedido.id === pedidoId) void reler();
      },
      [pedidoId, reler],
    ),
  );

  if (erro && !pedido) {
    return (
      <section className="flex flex-col items-center gap-3 rounded-jaa border border-borda bg-superficie p-6 text-center">
        <p role="alert" className="text-sm text-perigo">
          {erro}
        </p>
        <button type="button" onClick={aoFazerOutroPedido} className="text-sm font-medium text-marca underline">
          Voltar aos produtos
        </button>
      </section>
    );
  }
  if (!pedido) return <Carregando texto="Carregando pedido…" />;

  const situacao = situacaoCompraRapida(pedido);
  if (situacao === "pagamento_confirmado") return <PagamentoConfirmado pedido={pedido} aoFazerOutroPedido={aoFazerOutroPedido} autoatendimento={autoatendimento} />;
  // No tablet deitado (variante painel:) do autoatendimento tudo cabe numa tela só: QR Code à direita, o resto à esquerda.
  const duasColunas = autoatendimento && situacao === "aguardando_pagamento";
  const colunaEsquerda = duasColunas ? "cr-painel:col-start-1" : "";
  return (
    <section
      aria-label="Seu pedido"
      data-pedido-compra-rapida={pedido.id}
      data-situacao={situacao}
      className={`flex flex-col gap-4 pb-10 ${duasColunas ? "cr-painel:grid cr-painel:grid-cols-2 cr-painel:content-start cr-painel:items-start cr-painel:gap-x-6 cr-painel:pb-4" : ""}`}
    >
      <div className={`flex flex-col items-center gap-2 rounded-jaa border border-borda bg-superficie px-4 py-6 text-center shadow-cartao ${colunaEsquerda}`}>
        <p className="text-sm text-conteudo-suave">Seu número de pedido</p>
        <p data-numero-pedido className="fonte-display text-5xl font-bold tracking-tight tabular-nums text-conteudo">
          {formatarNumeroCompraRapida(pedido.numero)}
        </p>
        <span data-situacao-pedido={situacao} aria-live="polite" className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${TOM_DA_SITUACAO[situacao]}`}>
          {situacao === "entregue" ? <IconeCheck className="h-4 w-4" /> : null}
          {ROTULO_SITUACAO_COMPRA_RAPIDA[situacao]}
        </span>
        <p data-total-pedido className="fonte-display mt-1 text-2xl font-bold tabular-nums text-conteudo">
          {formatarPrecoCentavos(pedido.totalCentavos)}
        </p>
        {situacao === "cancelado" && pedido.motivoCancelamento && <p className="text-xs text-perigo">Motivo: {pedido.motivoCancelamento}</p>}
      </div>

      {situacao === "aguardando_pagamento" && (
        <div className={duasColunas ? "cr-painel:col-start-2 cr-painel:row-span-4 cr-painel:row-start-1" : ""}>
          <PagamentoPix pedido={pedido} grande={autoatendimento} />
        </div>
      )}

      <p data-orientacao className={`text-center text-base font-semibold leading-snug text-conteudo ${colunaEsquerda}`}>
        {ORIENTACAO_SITUACAO_COMPRA_RAPIDA[situacao]}
      </p>

      <ResumoDoPedido pedido={pedido} className={colunaEsquerda} />
      <BotaoOutroPedido autoatendimento={autoatendimento} aoFazerOutroPedido={aoFazerOutroPedido} className={colunaEsquerda} />
      {clientePodeCancelar(pedido) && !pedido.simulado && (
        <button
          type="button"
          data-cancelar-pedido
          onClick={() => {
            setErroCancelamento(null);
            setConfirmandoCancelamento(true);
          }}
          className={`min-h-11 self-center rounded-jaa px-4 text-sm font-medium text-perigo hover:bg-perigo/5 ${colunaEsquerda}`}
        >
          Cancelar pedido
        </button>
      )}
      {confirmandoCancelamento && (
        <ConfirmarCancelamento pedido={pedido} ocupado={cancelando} erro={erroCancelamento} aoConfirmar={() => void cancelar()} aoDesistir={() => setConfirmandoCancelamento(false)} />
      )}
    </section>
  );
}

function ResumoDoPedido({ pedido, className = "" }: { pedido: PedidoCompraRapida; className?: string }) {
  return (
    <section aria-label="Resumo do pedido" className={`rounded-jaa border border-borda bg-superficie p-4 ${className}`}>
      <ul className="flex flex-col gap-1.5 text-sm">
        {pedido.itens.map((item, indice) => (
          <li key={`${item.nomeProduto}-${indice}`} className="flex justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-semibold tabular-nums">{item.quantidade}×</span> {item.nomeProduto}
            </span>
            <span className="shrink-0 tabular-nums text-conteudo-suave">{formatarPrecoCentavos(item.subtotalCentavos)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-borda pt-2 text-xs text-conteudo-suave">Retirada no local · {pedido.empresa.nome}</p>
    </section>
  );
}

function BotaoOutroPedido({ autoatendimento, aoFazerOutroPedido, className = "" }: { autoatendimento: boolean; aoFazerOutroPedido: () => void; className?: string }) {
  return autoatendimento ? (
    <button type="button" data-novo-atendimento onClick={aoFazerOutroPedido} className={`min-h-14 rounded-jaa bg-marca-forte px-4 text-base font-semibold text-marca-conteudo shadow-cartao transition-opacity hover:opacity-90 ${className}`}>
      Novo atendimento
    </button>
  ) : (
    <button type="button" data-fazer-outro-pedido onClick={aoFazerOutroPedido} className={`min-h-11 rounded-jaa border border-borda bg-superficie px-4 text-sm font-medium text-marca transition-colors hover:bg-superficie-suave ${className}`}>
      Fazer outro pedido
    </button>
  );
}

/*
 * SUCESSO: só depois da confirmação registrada no servidor. Sem QR Code nem "copiar" (não há mais o que
 * pagar). Círculo verde com check (animação curta, desligada com movimento reduzido), o número em
 * destaque para dizer no balcão e o valor pago. Fundo verde suave com texto escuro (contraste alto).
 * No tablet deitado, sucesso e resumo lado a lado.
 */
export function PagamentoConfirmado({ pedido, aoFazerOutroPedido, autoatendimento }: { pedido: PedidoCompraRapida; aoFazerOutroPedido: () => void; autoatendimento: boolean }) {
  return (
    <section
      aria-label="Seu pedido"
      data-pedido-compra-rapida={pedido.id}
      data-situacao="pagamento_confirmado"
      className={`flex flex-col gap-4 pb-10 ${autoatendimento ? "cr-painel:grid cr-painel:grid-cols-2 cr-painel:items-start cr-painel:gap-x-6 cr-painel:pb-4" : ""}`}
    >
      <div
        data-pagamento-confirmado
        role="status"
        className={`flex flex-col items-center gap-2 rounded-jaa border border-marca/40 bg-marca-suave px-4 py-7 text-center text-marca-suave-conteudo shadow-cartao ${autoatendimento ? "cr-painel:row-span-3" : ""}`}
      >
        <span className="sucesso-circulo flex h-20 w-20 items-center justify-center rounded-full bg-marca-forte text-marca-conteudo shadow-cartao">
          <svg viewBox="0 0 24 24" className="h-11 w-11" fill="none" stroke="currentColor" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path className="sucesso-check" pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h2 className="fonte-display mt-2 text-2xl font-bold text-conteudo">Pagamento confirmado!</h2>
        <p className="mt-1 text-sm">Seu número de pedido</p>
        <p data-numero-pedido className="fonte-display text-6xl font-bold tracking-tight tabular-nums text-conteudo">
          {formatarNumeroCompraRapida(pedido.numero)}
        </p>
        <p className="text-sm">
          Valor pago{" "}
          <span data-total-pedido className="fonte-display text-lg font-bold tabular-nums text-conteudo">
            {formatarPrecoCentavos(pedido.totalCentavos)}
          </span>
        </p>
        <p data-orientacao className="mt-2 text-base font-semibold leading-snug text-conteudo">
          {/* No tablet da loja o cliente sai com o número, não com a tela: só a primeira frase. */}
          {autoatendimento ? "Informe o número do seu pedido no balcão para retirar." : ORIENTACAO_SITUACAO_COMPRA_RAPIDA.pagamento_confirmado}
        </p>
      </div>
      <ResumoDoPedido pedido={pedido} />
      <BotaoOutroPedido autoatendimento={autoatendimento} aoFazerOutroPedido={aoFazerOutroPedido} />
    </section>
  );
}

/*
 * O Pix VEM DO MÓDULO DE PIX DIRETO (`cobrancaPix.copiaECola`, com o valor do pedido): o QR Code é
 * desenhado aqui a partir dele. Sem cobrança disponível, a tela diz isso — nunca inventa um código.
 */
function PagamentoPix({ pedido, grande }: { pedido: PedidoCompraRapida; grande: boolean }) {
  const [copiado, setCopiado] = useState(false);
  // Navegador que recusa a área de transferência (alguns apps abrem links assim): o código aparece para copiar à mão.
  const [mostrarCodigo, setMostrarCodigo] = useState(false);
  const copiaECola = pedido.cobrancaPix?.copiaECola ?? null;

  async function copiar() {
    if (!copiaECola) return;
    try {
      await navigator.clipboard.writeText(copiaECola);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      setCopiado(false);
      setMostrarCodigo(true);
    }
  }

  // Pedido SIMULADO antigo (do modo demonstração, já encerrado): nunca teve nem terá Pix.
  if (pedido.simulado) {
    return (
      <div data-pix-simulado className="rounded-jaa border border-dashed border-borda bg-superficie-suave p-4 text-center text-sm text-conteudo-suave">
        Pedido simulado, sem cobrança. Fale com o balcão.
      </div>
    );
  }

  if (!copiaECola) {
    return (
      <div data-pix-indisponivel className="rounded-jaa border border-dashed border-borda bg-superficie-suave p-4 text-center text-sm text-conteudo-suave">
        O QR Code Pix deste pedido ainda não está disponível. Fale com o balcão para pagar.
      </div>
    );
  }

  return (
    <div data-pix className="flex flex-col items-center gap-3 rounded-jaa border border-borda bg-superficie p-4">
      <QrCode conteudo={copiaECola} rotulo={`QR Code Pix de ${formatarPrecoCentavos(pedido.totalCentavos)}`} className={`${grande ? "w-72" : "w-56"} max-w-full`} />
      {/* No tablet da loja, copiar o código não serve ao cliente: ele lê o QR Code com o celular dele. */}
      {grande ? (
        <p data-ler-qr className="text-center text-base font-medium text-conteudo">Aponte a câmera do seu celular para o QR Code e pague no app do seu banco.</p>
      ) : (
        <button type="button" data-pix-copia-e-cola onClick={() => void copiar()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-jaa bg-marca-forte px-4 text-sm font-semibold text-marca-conteudo">
          {copiado ? <IconeCheck className="h-4 w-4" /> : <IconeCopiar className="h-4 w-4" />}
          {copiado ? "Código copiado" : "Copiar código Pix"}
        </button>
      )}
      {!grande && mostrarCodigo && (
        <label className="flex w-full flex-col gap-1 text-xs text-conteudo-suave">
          Não foi possível copiar. Selecione o código e copie:
          <textarea data-pix-codigo readOnly value={copiaECola} rows={3} onFocus={(evento) => evento.currentTarget.select()} className="w-full resize-none rounded-jaa-compacto border border-borda bg-superficie-suave p-2 font-mono text-[11px] text-conteudo [overflow-wrap:anywhere]" />
        </label>
      )}
      <p className="text-center text-xs text-conteudo-suave">
        {pedido.cobrancaPix?.confirmacaoAutomatica ? "A confirmação aparece aqui sozinha assim que o pagamento entrar." : "Não é preciso mostrar o comprovante."}
      </p>
    </div>
  );
}

/** A mesma confirmação na lista e na tela do pedido: o que acontece e o aviso de quem já pagou. */
export function ConfirmarCancelamento({
  pedido,
  ocupado,
  erro,
  aoConfirmar,
  aoDesistir,
}: {
  pedido: Pick<PedidoCompraRapida, "numero">;
  ocupado: boolean;
  erro: string | null;
  aoConfirmar: () => void;
  aoDesistir: () => void;
}) {
  return (
    <DialogoConfirmacao
      titulo={`Cancelar o pedido ${formatarNumeroCompraRapida(pedido.numero)}?`}
      texto="O Pix deste pedido deixa de valer. Se você já pagou, não cancele: informe o número no balcão."
      rotuloConfirmar="Cancelar pedido"
      rotuloCancelar="Manter pedido"
      perigosa
      ocupado={ocupado}
      erro={erro}
      idTitulo="titulo-cancelar-compra-rapida"
      dados={{ "data-confirmar-cancelamento": true }}
      aoConfirmar={aoConfirmar}
      aoCancelar={aoDesistir}
    />
  );
}
