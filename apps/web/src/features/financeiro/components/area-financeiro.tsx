"use client";

import { FORMAS_ACERTO, MAXIMO_MOTIVO_AJUSTE, NOME_FORMA_ACERTO, type SentidoAjuste, type ContaDoVinculo, type DemonstrativoFinanceiro, type FormaAcerto, type LadoFinanceiro, type LancamentoFinanceiro, type PedidoCorrecao, type PendenciasPagaveis } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { avisar } from "@/components/ui/avisos";
import { IconeCalendario, IconeCheck, IconeDocumento, IconeEmpresa, IconeMais, IconeRelogio, IconeSeta, IconeSetaBaixo } from "@/components/ui/icones";
import { Janela } from "@/components/ui/janela";
import { Aviso, Botao, Carregando, CampoTexto, EstadoVazio } from "@/components/ui/primitivos";
import { useAvisosDaEquipe } from "@/features/equipe/hooks/use-avisos-da-equipe";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { baixarDemonstrativo, buscarDemonstrativo, buscarLancamentos, buscarPendencias, listarPedidosCorrecao, registrarAcerto, registrarAjusteDaConta, responderCorrecao, type LadoFinanceiroDaTela } from "../lib/api-financeiro";
import {
  ROTULO_FILTRO,
  detalhesDaLinha,
  erroDoMotivo,
  erroDoValorDoAjuste,
  formatarCampoDeValor,
  filtrosDoExtrato,
  indicadoresDoPainel,
  linhaDaPendencia,
  linhaDoExtrato,
  linhaNoFiltro,
  motivoDoCampo,
  motivoInformado,
  opcoesDePeriodo,
  pendenciaNoFiltro,
  pendenciasDoExtrato,
  profissionaisDaBusca,
  textoDoPedido,
  textoDoPeriodo,
  textoDosRestantes,
  tipoDoFiltro,
  valorDigitado,
  valorDoCampo,
  type FiltroExtrato,
  type IdPeriodo,
  type LinhaDetalhe,
  type SituacaoExtrato,
} from "../lib/financeiro";

// Um profissional vinculado, como a busca do ajuste precisa (nome e @usuario).
type ContaDaBusca = Pick<ContaDoVinculo, "vinculoId" | "outraParteNome" | "outraParteUsuario">;
type Periodo = { id: IdPeriodo | "personalizado"; de: string; ate: string };


/**
 * FINANCEIRO entre empresa e profissional, do lado de quem olha (a empresa na Equipe, o profissional em Empresas).
 * Sem título repetido nem nome da identidade (a aba e o contexto já dizem): o PERÍODO num controle só (na linha das
 * abas, quando quem chama oferece o lugar), uma FAIXA de indicadores sem cards e o EXTRATO — a área de operação. O
 * que falta pagar de ATENDIMENTOS é uma linha por profissional com o botão "Pagar"; o resto são as movimentações
 * registradas, cada uma uma vez só, em accordion fechado por padrão. Só a EMPRESA registra: "Pagar" e "+ Ajustar"
 * (no cabeçalho do extrato, sem escolher atendimento) existem só no perfil empresarial; o profissional acompanha o
 * extrato e recebe os avisos. Nenhum dinheiro passa pelo Jaaa: tudo REGISTRA o que foi feito por fora. Atualiza
 * sozinho (sem F5).
 */
export function AreaFinanceiro({ lado, alvoDoPeriodo }: { lado: LadoFinanceiroDaTela; alvoDoPeriodo?: HTMLElement | null }) {
  const meuLado: LadoFinanceiro = lado.lado;
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const [vinculoId, setVinculoId] = useState("");
  const [filtro, setFiltro] = useState<FiltroExtrato>("todos");
  const [demonstrativo, setDemonstrativo] = useState<DemonstrativoFinanceiro | null>(null);
  const [contas, setContas] = useState<ContaDaBusca[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [lancamentos, setLancamentos] = useState<LancamentoFinanceiro[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [ajustando, setAjustando] = useState(false);
  const [pagando, setPagando] = useState<ContaDoVinculo | null>(null);
  const [gerando, setGerando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [pedidos, setPedidos] = useState<PedidoCorrecao[]>([]);
  const [pagaveis, setPagaveis] = useState<PendenciasPagaveis["itens"]>([]);

  const consulta = useMemo(() => ({ ...(periodo ? { de: periodo.de, ate: periodo.ate } : {}), ...(vinculoId ? { vinculoId } : {}) }), [periodo, vinculoId]);
  const tipo = tipoDoFiltro(filtro, meuLado);

  useEffect(() => {
    let ativo = true;
    void buscarDemonstrativo(lado, consulta).then((resposta) => {
      if (!ativo) return;
      if (!resposta.ok) return setErro(resposta.mensagem);
      setErro(null);
      setDemonstrativo(resposta.dados);
      // Com um vínculo escolhido o servidor devolve só ele: a lista do filtro vem da consulta sem vínculo.
      if (!consulta.vinculoId) setContas(resposta.dados.vinculos.map(({ vinculoId, outraParteNome, outraParteUsuario }) => ({ vinculoId, outraParteNome, outraParteUsuario })));
    });
    return () => {
      ativo = false;
    };
  }, [lado, consulta, versao]);

  useEffect(() => {
    let ativo = true;
    void buscarLancamentos(lado, { ...consulta, ...(tipo ? { tipo } : {}), pagina }).then((resposta) => {
      if (!ativo || !resposta.ok) return;
      setLancamentos((atuais) => (pagina === 0 ? resposta.dados.itens : [...(atuais ?? []), ...resposta.dados.itens]));
      setTemMais(resposta.dados.temMais);
    });
    return () => {
      ativo = false;
    };
  }, [lado, consulta, tipo, pagina, versao]);

  useEffect(() => {
    let ativo = true;
    void listarPedidosCorrecao(lado).then((resposta) => {
      if (ativo && resposta.ok) setPedidos(resposta.dados.itens);
    });
    void buscarPendencias(lado).then((resposta) => {
      if (ativo && resposta.ok) setPagaveis(resposta.dados.itens);
    });
    return () => {
      ativo = false;
    };
  }, [lado, versao]);

  const recarregar = useCallback(() => {
    setPagina(0);
    setVersao((atual) => atual + 1);
  }, []);
  // Pagamento, ajuste, estorno ou conclusão registrados do OUTRO lado (ou a conexão voltou): saldos e extrato relidos.
  useAvisosDaEquipe(() => recarregar(), true);
  const fecharPagamento = useCallback(() => setPagando(null), []);
  const fecharAjuste = useCallback(() => setAjustando(false), []);

  if (erro && !demonstrativo) return <Aviso tom="erro">{erro}</Aviso>;
  if (!demonstrativo) return <Carregando texto="Carregando financeiro…" />;
  if (demonstrativo.vinculos.length === 0 && contas.length === 0) return <EstadoVazio titulo="Nada por aqui ainda" descricao="O financeiro aparece quando houver um vínculo entre empresa e profissional." />;

  const { totais, vinculos, hoje, de, ate, fusoHorario } = demonstrativo;
  const empresa = meuLado === "empresa";
  const mudar = (aplicar: () => void) => {
    setPagina(0);
    aplicar();
  };
  const filtros = filtrosDoExtrato(meuLado, totais.saldoTotal);
  const filtroAtual = filtros.includes(filtro) ? filtro : "todos";
  const pendencias = pendenciasDoExtrato(vinculos, lancamentos ?? [], pagaveis).filter((pendencia) => pendenciaNoFiltro(pendencia, filtroAtual));
  const linhas = (lancamentos ?? []).map((item) => ({ item, linha: linhaDoExtrato(item, meuLado, fusoHorario) })).filter(({ linha }) => linhaNoFiltro(linha, filtroAtual));
  const contaDe = (id: string) => vinculos.find((item) => item.vinculoId === id);
  const semCondicoes = vinculos.filter((conta) => !conta.condicoesCombinadas);
  const mostrarSituacao = filtroAtual === "todos";

  const controles = (
    <div data-controles-financeiro className="flex min-w-0 items-center justify-end gap-2">
      {contas.length > 1 && (
        <select
          aria-label={empresa ? "Profissional" : "Empresa"}
          data-filtro-vinculo
          value={vinculoId}
          onChange={(evento) => mudar(() => setVinculoId(evento.target.value))}
          className="min-h-11 min-w-0 flex-1 truncate rounded-jaa-compacto border border-borda bg-superficie px-2 text-sm text-conteudo sm:min-h-9 sm:max-w-[12rem] sm:flex-none"
        >
          <option value="">{empresa ? "Todos os profissionais" : "Todas as empresas"}</option>
          {contas.map((conta) => (
            <option key={conta.vinculoId} value={conta.vinculoId}>
              {conta.outraParteNome}
            </option>
          ))}
        </select>
      )}
      <SeletorPeriodo hoje={hoje} de={de} ate={ate} escolhido={periodo?.id ?? "mes"} aoEscolher={(novo) => mudar(() => setPeriodo(novo))} />
      <button
        type="button"
        data-gerar-pdf
        title="Exportar PDF"
        aria-label="Exportar PDF"
        disabled={gerando}
        onClick={() => {
          setGerando(true);
          void baixarDemonstrativo(lado, { de, ate, ...(vinculoId ? { vinculoId } : {}) }).then((resposta) => {
            setGerando(false);
            if (!resposta.ok) avisar.erro(resposta.mensagem);
          });
        }}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-jaa-compacto border border-borda bg-superficie px-2 text-sm font-medium text-conteudo hover:bg-realce disabled:opacity-60 sm:min-h-9 sm:px-3"
      >
        <IconeDocumento className="h-4 w-4 text-conteudo-suave" />
        {/* Abaixo de 360 px só o ícone (o rótulo acessível continua): o período cabe inteiro em 320 px. */}
        <span className="hidden min-[360px]:inline">{gerando ? "PDF…" : "PDF"}</span>
      </button>
    </div>
  );

  return (
    <div data-area-financeiro data-lado={meuLado} className="flex flex-col gap-4">
      {alvoDoPeriodo ? createPortal(controles, alvoDoPeriodo) : <div className="flex justify-end">{controles}</div>}
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      {/* Pedidos antigos (APK) em aberto: quem responde ou retira é a empresa; o profissional só acompanha o extrato. */}
      {empresa && pedidos.length > 0 && (
        <section aria-label="Ajustes aguardando aceite" data-pedidos-correcao className="flex flex-col gap-2">
          {pedidos.map((pedido) => (
            <PedidoDeCorrecao key={pedido.id} pedido={pedido} lado={lado} aoMudar={recarregar} />
          ))}
        </section>
      )}
      {semCondicoes.length > 0 && (
        <p data-sem-condicoes className="text-xs text-conteudo-suave">
          Comissão ainda não combinada com {semCondicoes.map((conta) => conta.outraParteNome).join(", ")}: atendimentos concluídos sem isso não entram no financeiro.
        </p>
      )}

      {/*
        A faixa: o período escolhido e, em A pagar/A receber, o saldo acumulado (todos os períodos). Quebra em linhas
        sem truncar rótulo; o filete à esquerda do primeiro item de cada linha some no recorte (-ml-px + overflow).
      */}
      <div className="overflow-hidden border-y border-borda">
        <dl data-indicadores aria-label="Indicadores" className="-ml-px flex flex-wrap gap-y-3 py-3">
          {indicadoresDoPainel(totais, meuLado).map((indicador) => (
            <div key={indicador.id} data-indicador={indicador.id} title={indicador.ajuda} className="flex min-w-[8.5rem] flex-1 basis-[8.5rem] flex-col gap-0.5 border-l border-borda px-3 sm:px-4">
              <dt className="text-xs leading-tight text-conteudo-suave">
                {indicador.icone === "empresa" && <IconeEmpresa data-icone-indicador="empresa" className="mr-1 inline-block h-3.5 w-3.5 -translate-y-px align-middle" />}
                {indicador.rotuloAcessivel ? (
                  <>
                    <span aria-hidden="true">{indicador.rotulo}</span>
                    <span className="sr-only">{indicador.rotuloAcessivel}</span>
                  </>
                ) : (
                  indicador.rotulo
                )}
                {indicador.ajuda && <span className="sr-only"> ({indicador.ajuda})</span>}
              </dt>
              <dd className="whitespace-nowrap text-base font-semibold tabular-nums text-conteudo">{indicador.valor}</dd>
            </div>
          ))}
        </dl>
      </div>

      <section aria-labelledby="titulo-extrato" data-extrato className="flex flex-col gap-3">
        {/* Cabeçalho: título, filtros e, só na empresa, "+ Ajustar" à direita (no celular, na linha do título). */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 id="titulo-extrato" className="font-semibold text-conteudo">
            Extrato financeiro
          </h3>
          {empresa && contas.length > 0 && (
            <button
              type="button"
              data-ajustar
              onClick={() => setAjustando(true)}
              className="ml-auto inline-flex min-h-9 shrink-0 items-center gap-1 rounded-jaa-compacto border border-borda bg-superficie px-3 text-sm font-medium text-conteudo hover:bg-realce sm:order-last"
            >
              <IconeMais className="h-4 w-4" />
              Ajustar
            </button>
          )}
          <div role="tablist" aria-label="Tipo de movimentação" className="flex w-full gap-1 overflow-x-auto sm:w-auto">
            {filtros.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filtroAtual === id}
                data-filtro-extrato={id}
                onClick={() => mudar(() => setFiltro(id))}
                className={`min-h-9 shrink-0 rounded-full px-3 text-sm font-medium transition-colors ${filtroAtual === id ? "bg-marca-suave text-marca-suave-conteudo" : "text-conteudo-suave hover:bg-realce hover:text-conteudo"}`}
              >
                {ROTULO_FILTRO[id]}
              </button>
            ))}
          </div>
        </div>

        {!lancamentos && <Carregando />}
        {lancamentos && pendencias.length === 0 && linhas.length === 0 && (
          <p data-extrato-vazio className="rounded-jaa border border-dashed border-borda p-4 text-sm text-conteudo-suave">
            {filtroAtual === "a_pagar" ? "Nada a pagar." : filtroAtual === "a_receber" ? "Nada a receber." : "Nenhuma movimentação neste período."}
          </p>
        )}
        {lancamentos && (pendencias.length > 0 || linhas.length > 0) && (
          <ul className="flex flex-col divide-y divide-borda rounded-jaa border border-borda bg-superficie">
            {pendencias.map((pendencia) => {
              const linha = linhaDaPendencia(pendencia, meuLado, fusoHorario);
              const conta = contaDe(pendencia.vinculoId);
              return (
                <Movimentacao
                  key={`${pendencia.vinculoId}-${pendencia.sentido}`}
                  dados={{ "data-pendencia": pendencia.sentido, "data-conta": pendencia.vinculoId }}
                  situacao={linha.situacao}
                  rotuloSituacao={mostrarSituacao ? linha.rotuloSituacao : null}
                  titulo={linha.titulo}
                  subtitulo={linha.subtitulo}
                  quando={linha.quando}
                  valor={linha.valor}
                  detalhes={linha.detalhes}
                  acao={
                    linha.podePagar && conta ? (
                      <button type="button" data-pagar-conta={pendencia.vinculoId} aria-label={`Pagar ${pendencia.nome}`} onClick={() => setPagando(conta)} className="relative z-10 h-8 shrink-0 rounded-jaa-compacto bg-marca px-3 text-xs font-semibold text-marca-conteudo hover:bg-marca/90">
                        Pagar
                      </button>
                    ) : null
                  }
                />
              );
            })}
            {linhas.map(({ item, linha }) => (
              <Movimentacao
                key={item.id}
                dados={{ "data-movimentacao": linha.natureza, "data-lancamento": item.tipo }}
                situacao={linha.situacao}
                rotuloSituacao={mostrarSituacao ? linha.rotuloSituacao : null}
                titulo={linha.titulo}
                subtitulo={linha.subtitulo}
                quando={linha.quando}
                valor={linha.valor}
                detalhes={detalhesDaLinha(item, meuLado, fusoHorario)}
              />
            ))}
          </ul>
        )}
        {temMais && (
          <Botao aparencia="secundario" className="self-center" onClick={() => setPagina((atual) => atual + 1)}>
            Ver mais
          </Botao>
        )}
        <p className="text-xs text-conteudo-suave">Controle entre as partes: o Jaaa não movimenta dinheiro.</p>
      </section>

      {ajustando && (
        <FormularioAjuste
          lado={lado}
          contas={contas}
          inicial={contas.find((conta) => conta.vinculoId === vinculoId) ?? null}
          aoFechar={fecharAjuste}
          aoFeito={() => {
            setAjustando(false);
            avisar.sucesso("Ajuste registrado");
            recarregar();
          }}
        />
      )}
      {pagando && (
        <FormularioPagamento
          lado={lado}
          conta={pagando}
          pendente={pagaveis.find((item) => item.vinculoId === pagando.vinculoId)?.aPagarCentavos ?? 0}
          hoje={hoje}
          aoFechar={fecharPagamento}
          aoFeito={() => {
            setPagando(null);
            avisar.sucesso("Pagamento registrado");
            recarregar();
          }}
        />
      )}
    </div>
  );
}

/* ---------- Período: um controle só, com o intervalo ---------- */

function SeletorPeriodo({ hoje, de, ate, escolhido, aoEscolher }: { hoje: string; de: string; ate: string; escolhido: Periodo["id"]; aoEscolher: (periodo: Periodo) => void }) {
  const [aberto, setAberto] = useState(false);
  const [personalizado, setPersonalizado] = useState<{ de: string; ate: string } | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const opcoes = useMemo(() => opcoesDePeriodo(hoje), [hoje]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (evento: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(evento.target as Node)) setAberto(false);
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  const escolher = (periodo: Periodo) => {
    setAberto(false);
    setPersonalizado(null);
    aoEscolher(periodo);
  };
  const valido = personalizado && personalizado.de && personalizado.ate && personalizado.de <= personalizado.ate;

  return (
    <div ref={caixa} className="relative shrink-0">
      <button
        type="button"
        data-filtro-periodo
        aria-haspopup="dialog"
        aria-expanded={aberto}
        aria-label={`Período: ${textoDoPeriodo({ de, ate })}`}
        onClick={() => setAberto((atual) => !atual)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-jaa-compacto border border-borda bg-superficie px-2 text-sm sm:gap-2 sm:px-3 font-medium tabular-nums text-conteudo hover:bg-realce sm:min-h-9"
      >
        <IconeCalendario className="h-4 w-4 text-conteudo-suave" />
        <span className="whitespace-nowrap">{textoDoPeriodo({ de, ate })}</span>
        <IconeSetaBaixo className={`h-4 w-4 text-conteudo-suave transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto && (
        <div role="dialog" aria-label="Escolher período" data-popover-periodo className="absolute right-0 top-full z-50 mt-1 flex w-64 max-w-[calc(100vw-2rem)] flex-col rounded-jaa border border-borda bg-superficie p-1 text-sm shadow-suave">
          {opcoes.map((opcao) => (
            <button
              key={opcao.id}
              type="button"
              data-periodo={opcao.id}
              aria-pressed={escolhido === opcao.id}
              onClick={() => escolher({ id: opcao.id, de: opcao.de, ate: opcao.ate })}
              className={`flex min-h-10 items-center justify-between gap-2 rounded-jaa-compacto px-3 text-left hover:bg-realce ${escolhido === opcao.id ? "font-semibold text-marca-forte" : "text-conteudo"}`}
            >
              {opcao.rotulo}
              {escolhido === opcao.id && <IconeCheck className="h-4 w-4" />}
            </button>
          ))}
          <button
            type="button"
            data-periodo="personalizado"
            aria-pressed={escolhido === "personalizado"}
            aria-expanded={Boolean(personalizado)}
            onClick={() => setPersonalizado((atual) => (atual ? null : { de, ate }))}
            className={`flex min-h-10 items-center justify-between gap-2 rounded-jaa-compacto px-3 text-left hover:bg-realce ${escolhido === "personalizado" ? "font-semibold text-marca-forte" : "text-conteudo"}`}
          >
            Período personalizado
            {escolhido === "personalizado" && !personalizado && <IconeCheck className="h-4 w-4" />}
          </button>
          {personalizado && (
            <div className="flex flex-col gap-2 border-t border-borda p-2">
              <div className="grid grid-cols-2 gap-2">
                <CampoTexto id="financeiro-de" rotulo="De" type="date" max={personalizado.ate || undefined} value={personalizado.de} onChange={(evento) => setPersonalizado({ ...personalizado, de: evento.target.value })} />
                <CampoTexto id="financeiro-ate" rotulo="Até" type="date" min={personalizado.de || undefined} value={personalizado.ate} onChange={(evento) => setPersonalizado({ ...personalizado, ate: evento.target.value })} />
              </div>
              <Botao data-aplicar-periodo className="!min-h-9" disabled={!valido} onClick={() => valido && escolher({ id: "personalizado", de: personalizado.de, ate: personalizado.ate })}>
                Aplicar
              </Botao>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Uma linha do extrato (accordion) ---------- */

const ESTILO_SITUACAO: Record<SituacaoExtrato, { icone: string; valor: string; selo: string }> = {
  recebido: { icone: "bg-marca-suave text-marca-forte", valor: "text-marca-forte", selo: "text-marca-forte" },
  pago: { icone: "bg-perigo/10 text-perigo", valor: "text-perigo", selo: "text-perigo" },
  a_pagar: { icone: "bg-aviso/10 text-aviso", valor: "text-conteudo", selo: "text-aviso" },
  a_receber: { icone: "bg-aviso/10 text-aviso", valor: "text-conteudo", selo: "text-aviso" },
  ganho: { icone: "bg-superficie-suave text-conteudo-suave", valor: "text-conteudo-suave", selo: "text-conteudo-suave" },
  // Ajuste: neutro e escuro (não é dinheiro que entrou nem que saiu); o ± e o rótulo o distinguem do ganho apurado.
  ajuste: { icone: "border border-borda bg-superficie text-conteudo", valor: "text-conteudo", selo: "text-conteudo" },
};

function IconeDaSituacao({ situacao }: { situacao: SituacaoExtrato }) {
  if (situacao === "recebido") return <IconeSeta className="h-4 w-4 rotate-[135deg]" />;
  if (situacao === "pago") return <IconeSeta className="h-4 w-4 -rotate-45" />;
  if (situacao === "a_pagar" || situacao === "a_receber") return <IconeRelogio className="h-4 w-4" />;
  if (situacao === "ganho") return <IconeCheck className="h-4 w-4" />;
  return <span className="text-sm font-bold leading-none">±</span>;
}

/**
 * Uma movimentação compacta e expansível (fechada por padrão). A linha inteira alterna os detalhes; a AÇÃO (Pagar)
 * fica por cima e abre o formulário direto, sem alternar o accordion.
 */
function Movimentacao({
  dados,
  situacao,
  rotuloSituacao,
  titulo,
  subtitulo,
  quando,
  valor,
  detalhes,
  acao = null,
}: {
  dados: Record<`data-${string}`, string>;
  situacao: SituacaoExtrato;
  rotuloSituacao: string | null;
  titulo: string;
  subtitulo: string;
  quando: string | null;
  valor: string;
  detalhes: LinhaDetalhe[];
  acao?: ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const estilo = ESTILO_SITUACAO[situacao];
  const expansivel = detalhes.length > 0;
  return (
    <li {...dados} data-situacao={situacao} className="flex flex-col">
      <div className="relative flex items-center gap-3 px-3 py-2.5 sm:px-4">
        {expansivel && (
          <button
            type="button"
            aria-expanded={aberto}
            aria-label={`${titulo}, ${valor}${rotuloSituacao ? `, ${rotuloSituacao}` : ""}${quando ? `, ${quando}` : ""}. ${aberto ? "Recolher" : "Ver"} detalhes`}
            data-alternar-movimentacao
            onClick={() => setAberto((atual) => !atual)}
            className="absolute inset-0 rounded-jaa hover:bg-realce/40 focus-visible:outline-2 focus-visible:-outline-offset-2"
          />
        )}
        <span aria-hidden="true" className={`pointer-events-none relative grid h-8 w-8 shrink-0 place-items-center self-start rounded-full ${estilo.icone}`}>
          <IconeDaSituacao situacao={situacao} />
        </span>
        <span aria-hidden={expansivel || undefined} className="pointer-events-none relative flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold text-conteudo">{titulo}</span>
          {subtitulo && <span className="truncate text-xs text-conteudo-suave">{subtitulo}</span>}
          {quando && (
            <span data-data-hora className="whitespace-nowrap text-xs text-conteudo-suave">
              {quando}
            </span>
          )}
        </span>
        <span aria-hidden={expansivel || undefined} className="pointer-events-none relative flex shrink-0 flex-col items-end">
          <span data-valor-movimentacao className={`whitespace-nowrap text-sm font-semibold tabular-nums ${estilo.valor}`}>
            {valor}
          </span>
          {rotuloSituacao && (
            <span data-situacao-rotulo className={`text-[11px] font-medium ${estilo.selo}`}>
              {rotuloSituacao}
            </span>
          )}
        </span>
        {acao}
        {expansivel && <IconeSetaBaixo aria-hidden="true" className={`pointer-events-none relative h-4 w-4 shrink-0 text-conteudo-suave transition-transform ${aberto ? "rotate-180" : ""}`} />}
      </div>
      {aberto && (
        <div data-detalhe-movimentacao className="flex flex-col gap-1 border-t border-borda bg-superficie-suave/50 py-2.5 pl-14 pr-4 text-sm sm:pl-[3.75rem] sm:pr-11">
          {detalhes.length > 0 && (
            <dl className="flex flex-col gap-1">
              {detalhes.map((detalhe) => (
                <div key={detalhe.rotulo} className="flex items-baseline justify-between gap-4">
                  <dt className="min-w-0 text-conteudo-suave [overflow-wrap:anywhere]">{detalhe.rotulo}</dt>
                  <dd className="shrink-0 text-right tabular-nums text-conteudo [overflow-wrap:anywhere]">{detalhe.valor}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </li>
  );
}

/* ---------- Pagar ---------- */

/**
 * PAGAR (registrar o pagamento de quem deve ao outro): começa com o que falta pagar de atendimentos e aceita parcial;
 * nunca acima disso (o servidor confere o saldo de novo). A tentativa tem um id fixo enquanto o formulário está aberto: duplo
 * clique ou reenvio não duplicam. É o REGISTRO de um pagamento feito fora do Jaaa — o outro lado é avisado e não
 * precisa confirmar nada.
 */
function FormularioPagamento({ lado, conta, pendente, hoje, aoFechar, aoFeito }: { lado: LadoFinanceiroDaTela; conta: ContaDoVinculo; pendente: number; hoje: string; aoFechar: () => void; aoFeito: () => void }) {
  const [valor, setValor] = useState(() => (pendente / 100).toFixed(2).replace(".", ","));
  const [data, setData] = useState(hoje);
  const [forma, setForma] = useState<FormaAcerto>("pix");
  const [observacao, setObservacao] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [idCliente] = useState(() => crypto.randomUUID());
  const centavos = valorDigitado(valor);
  const restante = centavos !== null ? pendente - centavos : null;

  async function enviar() {
    if (ocupado) return;
    if (!centavos) return setErro("Informe o valor, como 24,00.");
    if (centavos > pendente) return setErro(`O valor passa do saldo pendente (${formatarPrecoCentavos(pendente)}).`);
    setOcupado(true);
    setErro(null);
    const resposta = await registrarAcerto(lado, conta.vinculoId, { idCliente, valorCentavos: centavos, data, forma, ...(observacao.trim() ? { observacao: observacao.trim() } : {}) });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito();
  }

  return (
    <Janela
      rotulo={`Pagamento a ${conta.outraParteNome}`}
      titulo={`Pagamento a ${conta.outraParteNome}`}
      largura="compacta"
      aoFechar={aoFechar}
      rodape={
        <div className="flex justify-end gap-2">
          <Botao aparencia="discreto" disabled={ocupado} onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao data-confirmar-pagamento carregando={ocupado} textoCarregando="Registrando…" onClick={() => void enviar()}>
            Registrar
          </Botao>
        </div>
      }
    >
      <form
        data-formulario-pagamento
        className="flex flex-col gap-4"
        onSubmit={(evento) => {
          evento.preventDefault();
          void enviar();
        }}
      >
        <p className="text-sm text-conteudo-suave">
          Saldo pendente: <b data-saldo-pendente className="tabular-nums text-conteudo">{formatarPrecoCentavos(pendente)}</b>
        </p>
        <div className="flex flex-col gap-1">
          <CampoTexto id="pagamento-valor" rotulo="Valor (R$)" inputMode="decimal" data-pagamento-valor value={valor} onChange={(evento) => setValor(evento.target.value)} />
          {restante !== null && restante >= 0 && (
            <p data-saldo-restante className="text-xs text-conteudo-suave">
              {restante === 0 ? "Quita o saldo pendente." : `Restará ${formatarPrecoCentavos(restante)}.`}
            </p>
          )}
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium text-conteudo">Forma de pagamento</legend>
          <div role="radiogroup" className="flex flex-wrap gap-2">
            {FORMAS_ACERTO.map((opcao) => (
              <button
                key={opcao}
                type="button"
                role="radio"
                aria-checked={forma === opcao}
                data-forma-pagamento={opcao}
                onClick={() => setForma(opcao)}
                className={`min-h-11 rounded-jaa-compacto border px-3 text-sm font-medium sm:min-h-9 ${forma === opcao ? "border-marca bg-marca-suave text-marca-suave-conteudo" : "border-borda bg-superficie text-conteudo hover:bg-realce"}`}
              >
                {NOME_FORMA_ACERTO[opcao]}
              </button>
            ))}
          </div>
        </fieldset>
        <CampoTexto id="pagamento-data" rotulo="Data do pagamento" type="date" max={hoje} value={data} onChange={(evento) => setData(evento.target.value)} />
        <CampoTexto id="pagamento-observacao" rotulo="Observação (opcional)" maxLength={200} value={observacao} onChange={(evento) => setObservacao(evento.target.value)} />
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        <p className="text-xs text-conteudo-suave">O Jaaa não movimenta dinheiro: aqui você registra um pagamento feito por fora. {conta.outraParteNome} recebe um aviso e vê no extrato, sem precisar confirmar.</p>
      </form>
    </Janela>
  );
}

/** Um pedido de ajuste em aberto: quem recebeu responde; quem pediu pode retirar. Até o aceite, nada muda na conta. */
function PedidoDeCorrecao({ pedido, lado, aoMudar }: { pedido: PedidoCorrecao; lado: LadoFinanceiroDaTela; aoMudar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  async function agir(acao: "aceitar" | "recusar" | "retirar", mensagem: string) {
    setOcupado(true);
    const resposta = await responderCorrecao(lado, pedido.vinculoId, pedido.id, acao);
    setOcupado(false);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    avisar.sucesso(mensagem);
    aoMudar();
  }
  return (
    <div data-pedido-correcao={pedido.situacao} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-jaa-compacto border border-borda bg-superficie-suave px-3 py-2">
      <p className="min-w-[min(100%,18rem)] flex-1 text-sm text-conteudo [overflow-wrap:anywhere]">
        {textoDoPedido(pedido)}
        {motivoInformado(pedido.motivo) && <span className="text-conteudo-suave"> “{motivoInformado(pedido.motivo)}”</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        {pedido.podeResponder && (
          <>
            <Botao data-aceitar-correcao className="!min-h-9" disabled={ocupado} onClick={() => void agir("aceitar", "Ajuste aceito")}>
              Aceitar
            </Botao>
            <Botao aparencia="secundario" className="!min-h-9" disabled={ocupado} onClick={() => void agir("recusar", "Ajuste recusado")}>
              Recusar
            </Botao>
          </>
        )}
        {pedido.podeRetirar && (
          <Botao data-retirar-correcao aparencia="secundario" className="!min-h-9" disabled={ocupado} onClick={() => void agir("retirar", "Pedido retirado")}>
            Retirar pedido
          </Botao>
        )}
      </div>
    </div>
  );
}

/**
 * AJUSTE FINANCEIRO (só a empresa): registra um pagamento (Aumentar) ou uma devolução (Reduzir) feito com um
 * profissional fora do Jaaa, sem escolher atendimento. Modelo compacto aprovado: profissional (pesquisa por nome ou
 * @usuario, só entre os vinculados, sem dropdown), valor e Reduzir/Aumentar na mesma linha, motivo opcional com
 * contador. Nada de comissão, remuneração, saldo ou prévia aqui: os limites quem confere é o servidor (a mensagem
 * dele aparece no formulário). Vale na hora; o profissional é avisado.
 */
function FormularioAjuste({ lado, contas, inicial, aoFechar, aoFeito }: { lado: LadoFinanceiroDaTela; contas: readonly ContaDaBusca[]; inicial: ContaDaBusca | null; aoFechar: () => void; aoFeito: () => void }) {
  const [escolhido, setEscolhido] = useState<ContaDaBusca | null>(inicial);
  const [termo, setTermo] = useState(inicial?.outraParteNome ?? "");
  const [sugestoesAbertas, setSugestoesAbertas] = useState(false);
  const [destaque, setDestaque] = useState(0);
  const [sentido, setSentido] = useState<SentidoAjuste>("reduzir");
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Fixo enquanto o formulário está aberto: reenviar é a MESMA tentativa e o servidor não duplica.
  const [idCliente] = useState(() => crypto.randomUUID());

  const sugestoes = escolhido ? [] : profissionaisDaBusca(contas, termo);
  const mostrarSugestoes = sugestoesAbertas && !escolhido && termo.trim() !== "";
  const { centavos } = valorDoCampo(valor);
  const erroValor = erroDoValorDoAjuste(centavos);
  const erroMotivo = erroDoMotivo(motivo);
  const pronto = Boolean(escolhido) && !erroValor && !erroMotivo;

  function escolher(conta: ContaDaBusca) {
    setEscolhido(conta);
    setTermo(conta.outraParteNome);
    setSugestoesAbertas(false);
    setErro(null);
  }

  async function enviar() {
    if (ocupado || !pronto || !escolhido || !centavos) return;
    setOcupado(true);
    setErro(null);
    const resposta = await registrarAjusteDaConta(lado, escolhido.vinculoId, { idCliente, valorCentavos: centavos, sentido, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito();
  }

  const campo = "h-11 w-full rounded-jaa-compacto border border-borda bg-superficie px-3 text-base text-conteudo placeholder:text-conteudo-suave/60 focus:border-marca focus:outline-none sm:h-10 sm:text-sm";

  return (
    <Janela
      rotulo="Ajuste financeiro"
      titulo="Ajuste financeiro"
      largura="compacta"
      folhaNoCelular
      aoFechar={aoFechar}
      rodape={
        <div className="flex items-center justify-end gap-2">
          <Botao aparencia="discreto" disabled={ocupado} onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao data-confirmar-ajuste disabled={!pronto} carregando={ocupado} textoCarregando="Registrando…" onClick={() => void enviar()}>
            Registrar
          </Botao>
        </div>
      }
    >
      <form
        data-formulario-ajuste
        className="flex flex-col gap-4"
        onSubmit={(evento) => {
          evento.preventDefault();
          void enviar();
        }}
      >
        <div className="relative flex flex-col gap-1.5">
          <label htmlFor="ajuste-profissional" className="text-sm font-medium text-conteudo">
            Profissional
          </label>
          <input
            id="ajuste-profissional"
            data-ajuste-profissional
            type="search"
            role="combobox"
            aria-expanded={mostrarSugestoes}
            aria-controls="ajuste-sugestoes"
            aria-autocomplete="list"
            aria-activedescendant={mostrarSugestoes && sugestoes[destaque] ? `ajuste-sugestao-${sugestoes[destaque].vinculoId}` : undefined}
            autoComplete="off"
            placeholder="@usuário ou nome"
            value={termo}
            onChange={(evento) => {
              setTermo(evento.target.value);
              setEscolhido(null);
              setDestaque(0);
              setSugestoesAbertas(true);
            }}
            onFocus={() => setSugestoesAbertas(true)}
            onBlur={() => setSugestoesAbertas(false)}
            onKeyDown={(evento) => {
              if (!mostrarSugestoes || sugestoes.length === 0) return;
              if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
                evento.preventDefault();
                const passo = evento.key === "ArrowDown" ? 1 : -1;
                setDestaque((atual) => (atual + passo + sugestoes.length) % sugestoes.length);
              } else if (evento.key === "Enter") {
                evento.preventDefault();
                const alvo = sugestoes[destaque];
                if (alvo) escolher(alvo);
              } else if (evento.key === "Escape") {
                evento.stopPropagation();
                setSugestoesAbertas(false);
              }
            }}
            className={campo}
          />
          {escolhido && (
            <span data-profissional-escolhido className="truncate text-xs text-conteudo-suave">
              @{escolhido.outraParteUsuario}
            </span>
          )}
          {mostrarSugestoes && (
            <ul id="ajuste-sugestoes" role="listbox" aria-label="Profissionais vinculados" data-sugestoes-ajuste className="absolute left-0 right-0 top-full z-20 mt-1 flex max-h-64 flex-col divide-y divide-borda overflow-y-auto rounded-jaa-compacto border border-borda bg-superficie shadow-suave">
              {sugestoes.length === 0 && <li className="px-3 py-2.5 text-sm text-conteudo-suave">Nenhum profissional vinculado com “{termo.trim()}”.</li>}
              {sugestoes.map((conta, indice) => (
                <li
                  key={conta.vinculoId}
                  id={`ajuste-sugestao-${conta.vinculoId}`}
                  role="option"
                  aria-selected={indice === destaque}
                  data-sugestao-ajuste={conta.outraParteUsuario}
                  // mousedown (e não click): escolhe antes do blur do campo fechar a lista.
                  onMouseDown={(evento) => {
                    evento.preventDefault();
                    escolher(conta);
                  }}
                  onMouseEnter={() => setDestaque(indice)}
                  className={`flex min-h-12 cursor-pointer flex-col justify-center px-3 py-2 ${indice === destaque ? "bg-realce" : ""}`}
                >
                  <span className="truncate text-sm font-medium text-conteudo">{conta.outraParteNome}</span>
                  <span className="truncate text-xs text-conteudo-suave">@{conta.outraParteUsuario}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-start gap-3 sm:gap-4">
          <div className="flex w-[6.5rem] shrink-0 flex-col gap-1.5 sm:w-[7.25rem]">
            <label htmlFor="ajuste-valor" className="text-sm font-medium text-conteudo">
              Valor (R$)
            </label>
            <input
              id="ajuste-valor"
              data-ajuste-valor
              inputMode="decimal"
              autoComplete="off"
              placeholder="0,00"
              aria-invalid={(valor !== "" && Boolean(erroValor)) || undefined}
              aria-describedby="ajuste-valor-erro"
              value={valor}
              onChange={(evento) => setValor(valorDoCampo(evento.target.value).texto)}
              onBlur={() => setValor(formatarCampoDeValor(centavos))}
              className={`${campo} text-right tabular-nums`}
            />
          </div>
          <fieldset className="flex min-w-0 flex-1 flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium text-conteudo">Ajuste</legend>
            <div role="radiogroup" aria-label="Ajuste" className="grid h-11 grid-cols-2 rounded-jaa-compacto border border-borda bg-superficie-suave p-0.5 sm:h-10">
              {(["reduzir", "aumentar"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={sentido === id}
                  data-tipo-ajuste={id}
                  onClick={() => setSentido(id)}
                  className={`min-w-0 truncate rounded-[calc(var(--raio-compacto)-2px)] px-2 text-sm font-medium transition-colors ${sentido === id ? "bg-superficie text-conteudo shadow-sm ring-1 ring-borda" : "text-conteudo-suave hover:text-conteudo"}`}
                >
                  {id === "reduzir" ? "Reduzir" : "Aumentar"}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        {valor !== "" && erroValor && (
          <p id="ajuste-valor-erro" role="alert" data-erro-valor className="-mt-2 text-xs font-medium text-perigo">
            {erroValor}
          </p>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="ajuste-motivo" className="text-sm font-medium text-conteudo">
            Motivo (opcional)
          </label>
          <input
            id="ajuste-motivo"
            data-ajuste-motivo
            type="text"
            maxLength={MAXIMO_MOTIVO_AJUSTE}
            autoComplete="off"
            enterKeyHint="done"
            aria-describedby="ajuste-motivo-contador"
            value={motivo}
            onChange={(evento) => setMotivo(motivoDoCampo(evento.target.value))}
            className={campo}
          />
          <div className="flex items-start justify-between gap-3 text-xs">
            <span data-erro-motivo role={erroMotivo ? "alert" : undefined} className="font-medium text-perigo">
              {erroMotivo}
            </span>
            <span id="ajuste-motivo-contador" data-contador-motivo aria-live="polite" className="shrink-0 tabular-nums text-conteudo-suave">
              {textoDosRestantes(motivo)}
            </span>
          </div>
        </div>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
      </form>
    </Janela>
  );
}
