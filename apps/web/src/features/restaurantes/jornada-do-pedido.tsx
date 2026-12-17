"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ROTULO_STATUS_SAIDA,
  rotuloStatusPedido,
  rotuloStatusPedidoCliente,
  type EntregadorOperacional,
  type FilaDoPedido,
  type StatusPedido,
  type StatusSaida,
} from "@jaa/contratos";
import { IconeCheck, IconeCliente, IconeLoja, IconeMoto, IconeSeta } from "@/components/ui/icones";
import { QuadroDaFila } from "@/features/entregas/components/fila-apresentacao";
import { FilaDoCliente } from "@/features/entregas/components/saida-apresentacao";
import { TimelinePedido } from "@/features/pedidos/components/apresentacao-pedido";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";

const visoes = {
  restaurante: { nome: "Restaurante", icone: IconeLoja },
  cliente: { nome: "Consumidor", icone: IconeCliente },
  entregador: { nome: "Motoboy", icone: IconeMoto },
};

type Visao = keyof typeof visoes;
const ordemDasVisoes: Visao[] = ["restaurante", "cliente", "entregador"];

type Etapa = {
  pedido: StatusPedido;
  saida: StatusSaida | null;
  situacaoFila: FilaDoPedido["situacao"];
  entregasAntes: number | null;
  filaDaBase: readonly string[];
  entregador: string;
  explicacao: string;
  proximaAcao?: { visao: Visao; rotulo: string };
};

const etapas: readonly Etapa[] = [
  {
    pedido: "recebido", saida: null, situacaoFila: "sem_saida", entregasAntes: null,
    filaDaBase: ["Rafa", "Bia"], entregador: "1º na fila da base",
    explicacao: "O pedido chega ao painel de Pedidos do restaurante, com o resumo e a forma de pagamento combinada.",
    proximaAcao: { visao: "restaurante", rotulo: "Iniciar preparação" },
  },
  {
    pedido: "em_preparacao", saida: null, situacaoFila: "sem_saida", entregasAntes: null,
    filaDaBase: ["Rafa", "Bia"], entregador: "1º na fila da base",
    explicacao: "Ao iniciar a preparação, o restaurante atualiza o acompanhamento do cliente.",
    proximaAcao: { visao: "restaurante", rotulo: "Marcar como pronto" },
  },
  {
    pedido: "pronto", saida: null, situacaoFila: "sem_saida", entregasAntes: null,
    filaDaBase: ["Rafa", "Bia"], entregador: "1º na fila da base",
    explicacao: "Com os pedidos prontos, o restaurante pode agrupá-los numa saída. Neste exemplo, Rafa recebe duas entregas.",
    proximaAcao: { visao: "restaurante", rotulo: "Montar saída manual" },
  },
  {
    pedido: "pronto", saida: "preparada", situacaoFila: "aguardando_saida", entregasAntes: 1,
    filaDaBase: ["Bia"], entregador: "Rota atribuída",
    explicacao: "Rafa sai da fila da base assim que recebe a rota. Bia passa a ser a próxima entregadora da fila.",
    proximaAcao: { visao: "restaurante", rotulo: "Liberar para retirada" },
  },
  {
    pedido: "pronto", saida: "liberada_retirada", situacaoFila: "aguardando_saida", entregasAntes: 1,
    filaDaBase: ["Bia"], entregador: "Rota liberada para retirada",
    explicacao: "A rota está liberada. Rafa confere a sequência e inicia a saída quando retirar os pedidos.",
    proximaAcao: { visao: "entregador", rotulo: "Sair para entrega" },
  },
  {
    pedido: "saiu_para_entrega", saida: "em_andamento", situacaoFila: "na_fila", entregasAntes: 1,
    filaDaBase: ["Bia"], entregador: "Primeira parada da saída",
    explicacao: "O cliente vê a posição do próprio pedido na fila de entregas.",
    proximaAcao: { visao: "entregador", rotulo: "Concluir entrega anterior" },
  },
  {
    pedido: "saiu_para_entrega", saida: "em_andamento", situacaoFila: "indo_ate_voce", entregasAntes: 0,
    filaDaBase: ["Bia"], entregador: "Próxima parada · pedido demonstrativo",
    explicacao: "A primeira entrega terminou. O pedido da demonstração passa a ser a próxima parada e o cliente vê a atualização.",
    proximaAcao: { visao: "entregador", rotulo: "Marcar como entregue" },
  },
  {
    pedido: "entregue", saida: "concluida", situacaoFila: "encerrado", entregasAntes: null,
    filaDaBase: ["Bia"], entregador: "Saída concluída",
    explicacao: "O pedido concluído fica no histórico do restaurante. Como era a última parada, a saída também se encerra.",
    proximaAcao: { visao: "entregador", rotulo: "Simular retorno à base" },
  },
  {
    pedido: "entregue", saida: "concluida", situacaoFila: "encerrado", entregasAntes: null,
    filaDaBase: ["Bia", "Rafa"], entregador: "2º na fila da base",
    explicacao: "Ao voltar à base e continuar disponível para entregas, Rafa entra no fim da fila.",
  },
];

const pedidoId = "00000000-0000-4000-8000-000000000101";

function entregadorNaFila(nome: string, indice: number): EntregadorOperacional {
  const id = nome === "Rafa" ? "00000000-0000-4000-8000-000000000102" : "00000000-0000-4000-8000-000000000103";
  return {
    id,
    pessoa: { identidadeId: id, nomeExibicao: nome, nomeUsuario: nome.toLowerCase(), tipo: "pessoal" },
    status: "ativo",
    disponivel: true,
    naBase: true,
    aptoParaSaida: true,
    estado: "disponivel_na_base",
    posicaoFila: indice + 1,
    filaEntrouEm: null,
  };
}

const consultaMovimento = "(prefers-reduced-motion: reduce)";

function acompanharMovimento(aoMudar: () => void) {
  const preferencia = window.matchMedia(consultaMovimento);
  preferencia.addEventListener("change", aoMudar);
  return () => preferencia.removeEventListener("change", aoMudar);
}

function acompanharVisibilidade(aoMudar: () => void) {
  document.addEventListener("visibilitychange", aoMudar);
  return () => document.removeEventListener("visibilitychange", aoMudar);
}

const lerMovimentoReduzido = () => window.matchMedia(consultaMovimento).matches;
const lerPaginaVisivel = () => !document.hidden;
const antesDaHidratacao = () => false;
const ultimaEtapa = etapas.length - 1;
const duracaoEtapaMs = 8000;
const controle = "min-h-11 rounded-full border border-borda px-4 text-sm font-bold hover:bg-realce focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca-forte disabled:opacity-50";
const botaoPrincipal = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-marca px-4 py-2 text-sm font-bold text-marca-conteudo hover:bg-marca/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca-forte";

function TelaParticipante({
  visao,
  legenda,
  children,
}: {
  visao: Visao;
  legenda: string;
  children: ReactNode;
}) {
  return (
    <article aria-label={visoes[visao].nome} className="relative flex min-w-0 flex-col rounded-2xl border border-borda bg-superficie shadow-cartao">
      <header className="rounded-t-2xl border-b border-borda bg-superficie-suave px-4 py-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-conteudo-suave">{visoes[visao].nome}</h3>
        <p className="mt-1 font-display text-base font-bold">{legenda}</p>
      </header>
      <div className="flex flex-1 flex-col gap-4 p-4">{children}</div>
    </article>
  );
}

export function JornadaDoPedido({
  resumo = "Monte seu prato",
  totalCentavos = 2500,
  aoReiniciar,
}: {
  resumo?: string;
  totalCentavos?: number;
  aoReiniciar?: () => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const [indice, setIndice] = useState(0);
  const [visivel, setVisivel] = useState(false);
  const [preferencia, setPreferencia] = useState<"manual" | "automatica" | null>(null);
  const movimentoReduzido = useSyncExternalStore(acompanharMovimento, lerMovimentoReduzido, antesDaHidratacao);
  const paginaVisivel = useSyncExternalStore(acompanharVisibilidade, lerPaginaVisivel, antesDaHidratacao);
  const automatico = preferencia === null ? !movimentoReduzido : preferencia === "automatica";
  const etapa = etapas[indice] ?? etapas[0];
  const proximaAcao = etapa.proximaAcao;
  const avancando = automatico && visivel && paginaVisivel && indice < ultimaEtapa;
  const filaCliente = { pedidoId, situacao: etapa.situacaoFila, entregasAntes: etapa.entregasAntes };

  useEffect(() => {
    if (!raiz.current || typeof IntersectionObserver === "undefined") return;
    // Uma fração do painel fica visível mesmo quando as três telas empilham no celular.
    const observador = new IntersectionObserver(([entrada]) => setVisivel(entrada.isIntersecting && entrada.intersectionRatio >= 0.2), { threshold: 0.2 });
    observador.observe(raiz.current);
    return () => observador.disconnect();
  }, []);

  useEffect(() => {
    if (!avancando) return;
    const temporizador = window.setTimeout(() => setIndice((anterior) => Math.min(anterior + 1, ultimaEtapa)), duracaoEtapaMs);
    return () => window.clearTimeout(temporizador);
  }, [avancando, indice]);

  function navegar(novoIndice: number) {
    setPreferencia("manual");
    setIndice(novoIndice);
  }

  function alternarReproducao() {
    if (automatico && indice < ultimaEtapa) {
      setPreferencia("manual");
      return;
    }
    if (indice === ultimaEtapa) setIndice(0);
    setPreferencia("automatica");
  }

  function acaoDoParticipante(visao: Visao) {
    return proximaAcao?.visao === visao ? (
      <button type="button" onClick={() => navegar(indice + 1)} className={`mt-auto self-start ${botaoPrincipal}`}>
        {proximaAcao.rotulo}
        <IconeSeta aria-hidden="true" className="size-4 shrink-0" />
      </button>
    ) : null;
  }

  return (
    <div ref={raiz} className="overflow-hidden rounded-[1.75rem] border border-borda bg-superficie-suave p-3 text-conteudo sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-bold text-conteudo-suave">Demonstração · Pedido #101</p>
        <div role="group" aria-label="Controles da demonstração de entrega" className="flex flex-wrap gap-2">
          <button type="button" onClick={alternarReproducao} className={controle}>{automatico && indice < ultimaEtapa ? "Pausar" : "Continuar"}</button>
          <button type="button" onClick={() => navegar(indice - 1)} disabled={indice === 0} className={controle}>Voltar</button>
          <button type="button" onClick={() => navegar(indice + 1)} disabled={indice === ultimaEtapa} className={controle}>Avançar</button>
          <button type="button" onClick={() => navegar(0)} className={controle}>Reiniciar</button>
        </div>
      </div>

      <ol aria-label="Restaurante, consumidor e motoboy conectados" className="isolate my-5 grid grid-cols-3 gap-0 sm:my-7">
        {ordemDasVisoes.map((visao, posicao) => {
          const { nome, icone: Icone } = visoes[visao];
          return (
            <li key={visao} className="relative grid justify-items-center gap-1.5 text-center text-xs font-bold sm:text-sm">
              {posicao !== 0 && (
                <span aria-hidden="true" className="absolute -left-1/2 top-5 -z-10 h-0.5 w-full bg-marca/30 sm:top-6">
                  {indice > 0 && <span key={indice} className="block h-full w-full origin-left bg-marca/50 motion-safe:animate-demo-abrir" />}
                </span>
              )}
              <span className="grid size-10 place-items-center rounded-full border border-marca/35 bg-marca-suave text-marca-suave-conteudo sm:size-12">
                <Icone aria-hidden="true" className="size-5 sm:size-6" />
              </span>
              {nome}
            </li>
          );
        })}
      </ol>

      <p aria-live={automatico ? "off" : "polite"} aria-atomic="true" className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-xl border border-borda bg-superficie px-3 py-2.5 text-sm leading-relaxed sm:px-4">
        <strong className="text-xs tabular-nums text-marca">Etapa {indice + 1} de {etapas.length}</strong>
        <span>{etapa.explicacao}</span>
      </p>

      <div className="grid gap-3 md:grid-cols-3 lg:gap-4">
        <TelaParticipante visao="restaurante" legenda="Pedidos do Sabor da Casa">
          <div className="rounded-xl border border-borda p-3">
            <p className="text-xs font-bold text-conteudo-suave">Pedido #101</p>
            <p className="mt-1 wrap-break-word text-sm font-bold">{resumo}</p>
            <p className="mt-1 text-xs text-conteudo-suave">{formatarPrecoCentavos(totalCentavos)} · cartão na entrega</p>
            <p className="mt-3 inline-flex rounded-full bg-marca-suave px-2.5 py-1 text-xs font-bold text-marca-suave-conteudo">
              {rotuloStatusPedido(etapa.pedido)}
            </p>
            {etapa.saida && <p className="mt-2 text-xs text-conteudo-suave">Saída · {ROTULO_STATUS_SAIDA[etapa.saida]}</p>}
          </div>
          <div>
            <QuadroDaFila painel={{ fila: etapa.filaDaBase.map(entregadorNaFila), baseConfigurada: true, foraDaBase: [], indisponiveis: [] }} />
            <p className="mt-2 text-xs font-semibold">Próximo da base · {etapa.filaDaBase[0]}</p>
          </div>
          {acaoDoParticipante("restaurante")}
        </TelaParticipante>

        <TelaParticipante visao="cliente" legenda="Acompanhar pedido #101">
          <TimelinePedido pedido={{ status: etapa.pedido, historico: [] }} visaoCliente />
          {etapa.pedido === "entregue" ? (
            <p className="flex items-center gap-2 rounded-xl bg-marca-suave p-3 text-sm font-bold text-marca-suave-conteudo">
              <IconeCheck aria-hidden="true" className="size-4 shrink-0" /> Pedido entregue
            </p>
          ) : (
            <div className="rounded-xl border border-borda p-3">
              <p className="mb-1 text-xs font-bold">Minha posição na rota</p>
              {etapa.situacaoFila === "sem_saida" ? (
                <p className="text-xs text-conteudo-suave">{rotuloStatusPedidoCliente(etapa.pedido)}. O restaurante ainda está organizando a saída.</p>
              ) : (
                <FilaDoCliente fila={filaCliente} />
              )}
            </div>
          )}
        </TelaParticipante>

        <TelaParticipante visao="entregador" legenda="Rafa · Minhas entregas">
          <div className="flex items-center gap-3 rounded-xl border border-borda p-3">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-marca-suave text-xs font-bold text-marca-suave-conteudo">RA</span>
            <div className="min-w-0">
              <p className="text-sm font-bold">{etapa.entregador}</p>
              <p className="mt-1 text-xs text-conteudo-suave">{etapa.saida ? ROTULO_STATUS_SAIDA[etapa.saida] : "Aceitando entregas"}</p>
            </div>
          </div>
          {etapa.entregasAntes === 1 && etapa.saida && (
            <ol aria-label="Paradas da saída de Rafa" className="divide-y divide-borda rounded-xl border border-borda text-sm">
              <li className="rounded-t-xl bg-marca-suave p-3 font-bold text-marca-suave-conteudo">1ª parada · Pedido #100</li>
              <li className="p-3">2ª parada · Pedido #101</li>
            </ol>
          )}
          {etapa.entregasAntes === 0 && (
            <p className="rounded-xl bg-marca-suave p-3 text-sm font-bold text-marca-suave-conteudo">Próxima parada · Pedido #101</p>
          )}
          {etapa.saida === "concluida" && <p className="text-sm text-conteudo-suave">Todas as paradas foram entregues.</p>}
          {!etapa.saida && <p className="text-sm text-conteudo-suave">Disponível na base, aguardando a próxima saída.</p>}
          {acaoDoParticipante("entregador")}
        </TelaParticipante>
      </div>
      {aoReiniciar && (
        <button type="button" onClick={aoReiniciar} className={`mt-4 ${controle}`}>Montar outro pedido</button>
      )}
    </div>
  );
}
