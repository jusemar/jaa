"use client";

import { useState } from "react";
import {
  FLUXO_STATUS_PEDIDO,
  STATUS_POR_FILTRO_PEDIDOS,
  contagensPorFiltro,
  rotuloAcaoAvancar,
  rotuloStatusPedido,
  type FiltroPedidosEmpresa,
  type Pedido,
  type PedidoDaEmpresa,
  type StatusPedido,
} from "@jaa/contratos";
import { IconeCaixa, IconeCheck, IconeLoja, IconeSeta, IconeSino } from "@/components/ui/icones";
import { DetalhePedido } from "@/features/pedidos/components/apresentacao-pedido";
import { FiltrosPedidos, ListaPedidosEmpresa } from "@/features/pedidos/components/lista-pedidos-empresa";

const idPedido = "00000000-0000-4000-8000-000000000101";
const criadoEm = "2026-12-11T12:15:00-03:00";
const empresa = {
  identidadeId: "00000000-0000-4000-8000-000000000001",
  nome: "Sabor da Casa",
  nomeUsuario: "sabordacasa",
  slug: "sabordacasa",
};

const pedidoRecebido: Omit<PedidoDaEmpresa, "status" | "totalCentavos" | "subtotalCentavos"> = {
  id: idPedido,
  numero: 101,
  origem: "conversa",
  modalidade: "entrega",
  cliente: {
    identidadeId: "00000000-0000-4000-8000-000000000002",
    nomeExibicao: "Ana",
    nomeUsuario: "ana_exemplo",
    tipo: "pessoal",
  },
  conversaId: null,
  quantidadeItens: 1,
  freteFinalCentavos: 0,
  zonaEntregaNome: null,
  formaPagamentoNaEntrega: "cartao",
  trocoParaCentavos: null,
  criadoEm,
};

const outrosPedidos: PedidoDaEmpresa[] = [
  { ...pedidoRecebido, id: "00000000-0000-4000-8000-000000000100", numero: 100, modalidade: "retirada", cliente: { ...pedidoRecebido.cliente, nomeExibicao: "Paulo" }, status: "pronto", subtotalCentavos: 1600, totalCentavos: 1600 },
  { ...pedidoRecebido, id: "00000000-0000-4000-8000-000000000099", numero: 99, modalidade: "retirada", cliente: { ...pedidoRecebido.cliente, nomeExibicao: "Luísa" }, status: "entregue", subtotalCentavos: 1000, totalCentavos: 1000 },
];

const instrucoes: Record<(typeof FLUXO_STATUS_PEDIDO)[number], string> = {
  recebido: "Ao iniciar a preparação, você sinaliza ao cliente que a cozinha já recebeu o pedido.",
  em_preparacao: "Quando a refeição estiver embalada, marque o pedido como pronto.",
  pronto: "O pedido pronto pode ser organizado numa saída. O motoboy inicia a saída quando retira os pedidos.",
  saiu_para_entrega: "O cliente acompanha o andamento. Quando o motoboy conclui a parada, o pedido é atualizado.",
  entregue: "A entrega concluída permanece no histórico do restaurante.",
};

const acaoPrincipal = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-marca px-4 py-2 text-sm font-bold text-marca-conteudo hover:bg-marca/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca-forte";
const acaoSecundaria = "inline-flex min-h-11 items-center rounded-full border border-borda px-4 py-2 text-sm font-bold hover:bg-realce focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca-forte";

function detalhes(pedido: PedidoDaEmpresa, resumo: string, indiceDaEtapa: number): Pedido {
  const historico = pedido.id === idPedido
    ? FLUXO_STATUS_PEDIDO.slice(0, indiceDaEtapa + 1).map((status, indice) => ({
        id: `00000000-0000-4000-8000-00000000001${indice}`,
        status,
        motivo: null,
        ocorridoEm: new Date(Date.parse(criadoEm) + indice * 60_000).toISOString(),
      }))
    : [{ id: pedido.id, status: pedido.status, motivo: null, ocorridoEm: criadoEm }];

  return {
    ...pedido,
    origem: "conversa",
    empresa,
    destino: pedido.modalidade === "entrega" ? {
      enderecoId: null, logradouro: "Rua de Exemplo", numero: "101", cep: "00000-000", complemento: null,
      bairro: "Centro", cidade: "São Paulo", uf: "SP", latitude: -23.55, longitude: -46.63,
      pontoReferencia: null, localizacaoConfirmadaEm: criadoEm,
    } : null,
    motivoCancelamento: null,
    freteOriginalCentavos: 0,
    descontoFreteCentavos: 0,
    zonaEntregaId: null,
    itens: [{
      id: "00000000-0000-4000-8000-000000000003",
      produtoId: null, nomeProduto: resumo, quantidade: 1, precoUnitarioCentavos: pedido.subtotalCentavos,
      subtotalCentavos: pedido.subtotalCentavos, escolhas: [], observacao: null,
    }],
    historico,
    atualizadoEm: historico.at(-1)?.ocorridoEm ?? criadoEm,
  };
}

export function GestaoDePedidos({
  resumo,
  totalCentavos = 2500,
}: {
  resumo?: string;
  totalCentavos?: number;
}) {
  const [indice, setIndice] = useState<number | null>(() => resumo === undefined ? null : 0);
  const [filtro, setFiltro] = useState<FiltroPedidosEmpresa>("todos");
  const [aberto, setAberto] = useState<string | null>(() => resumo === undefined ? null : idPedido);
  const status = indice === null ? null : FLUXO_STATUS_PEDIDO[indice];
  const pedidos = status ? [{ ...pedidoRecebido, status, subtotalCentavos: totalCentavos, totalCentavos }, ...outrosPedidos] : outrosPedidos;
  const contagens = pedidos.reduce<Partial<Record<StatusPedido, number>>>((total, pedido) => {
    total[pedido.status] = (total[pedido.status] ?? 0) + 1;
    return total;
  }, {});
  const pedidoAberto = pedidos.find((pedido) => pedido.id === aberto);
  const pedidosFiltrados = filtro === "todos" ? pedidos : pedidos.filter((pedido) => STATUS_POR_FILTRO_PEDIDOS[filtro].includes(pedido.status));
  const acao = status === "pronto" ? "Simular início da saída" : status === "saiu_para_entrega" ? "Simular entrega concluída" : status ? rotuloAcaoAvancar(status) : null;

  function receberPedido() {
    setFiltro("todos");
    setAberto(null);
    setIndice(0);
  }

  function reiniciar() {
    setFiltro("todos");
    setAberto(null);
    setIndice(null);
  }

  return (
    <section id="gestao-pedidos" aria-labelledby="titulo-gestao-pedidos" className="grid scroll-mt-6 items-start gap-7 border-t border-borda py-16 sm:gap-10 sm:py-24 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:items-center">
      <div>
        <p className="mb-3 text-sm font-extrabold tracking-wide text-marca">Gestão de pedidos</p>
        <h2 id="titulo-gestao-pedidos" tabIndex={-1} className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">A cozinha sabe o que vem a seguir.</h2>
        <p className="mt-4 max-w-md leading-relaxed text-conteudo-suave">Receba, organize e atualize os pedidos em um só painel. A mudança aparece para o cliente enquanto você toca a operação.</p>
      </div>

      <div className="overflow-hidden rounded-[1.75rem] border border-borda bg-superficie text-conteudo shadow-cartao">
        <div className="flex items-center gap-3 border-b border-borda bg-superficie-suave px-4 py-3 sm:px-6">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marca-suave text-marca-suave-conteudo"><IconeLoja aria-hidden="true" className="size-5" /></span>
          <div className="flex flex-1 flex-col">
            <p className="text-sm font-extrabold">Sabor da Casa</p>
            <p className="text-xs text-conteudo-suave">Painel do restaurante · Demonstração</p>
          </div>
          <IconeCaixa aria-hidden="true" className="size-5 shrink-0 text-marca" />
        </div>

        <div className="grid gap-4 p-4 sm:p-6">
          <p role="status" className="flex items-center gap-2 rounded-xl bg-marca-suave px-3 py-2 text-sm font-semibold text-marca-suave-conteudo">
            {status === "entregue" ? <IconeCheck aria-hidden="true" className="size-4 shrink-0" /> : <IconeSino aria-hidden="true" className="size-4 shrink-0" />}
            {status ? `Pedido #101 · ${rotuloStatusPedido(status)}` : "Teste como um pedido novo entra no painel."}
          </p>
          {pedidoAberto ? (
            <>
              <button type="button" className={`justify-self-start ${acaoSecundaria}`} onClick={() => setAberto(null)}>Voltar para a fila de pedidos</button>
              <DetalhePedido pedido={detalhes(pedidoAberto, pedidoAberto.id === idPedido ? (resumo ?? "Monte seu prato") : "Feijoada", indice ?? 0)} titulo={`Pedido #${pedidoAberto.numero}`} acoes={
                pedidoAberto.id === idPedido && status ? (
                  <div className="mt-2 flex flex-col gap-2 border-t border-borda pt-3">
                    <p className="text-sm text-conteudo-suave">{instrucoes[status]}</p>
                    {acao && <button type="button" className={`self-start ${acaoPrincipal}`} onClick={() => setIndice((anterior) => (anterior ?? 0) + 1)}>{acao}<IconeSeta aria-hidden="true" className="size-4" /></button>}
                  </div>
                ) : null
              } />
            </>
          ) : (
            <>
              <h3 className="font-display text-lg font-bold">Pedidos</h3>
              <FiltrosPedidos filtro={filtro} contagens={contagensPorFiltro(contagens)} aoFiltrar={setFiltro} />
              <ListaPedidosEmpresa pedidos={pedidosFiltrados} aoAbrir={(pedido) => setAberto(pedido.id)} />
            </>
          )}

          {status ? (
            <button type="button" className={`justify-self-start ${acaoSecundaria}`} onClick={reiniciar}>Reiniciar gestão de pedidos</button>
          ) : (
            <button type="button" className={`justify-self-start ${acaoPrincipal}`} onClick={receberPedido}>Simular chegada de pedido<IconeSeta aria-hidden="true" className="size-4" /></button>
          )}
        </div>
      </div>
    </section>
  );
}
