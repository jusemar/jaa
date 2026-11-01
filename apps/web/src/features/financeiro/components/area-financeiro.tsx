"use client";

import { FORMAS_ACERTO, NOME_FORMA_ACERTO, NOME_FORMA_PAGAMENTO_CLIENTE, NOME_RECEBEDOR, NOME_TIPO_LANCAMENTO, type ContaDoVinculo, type DemonstrativoFinanceiro, type FiltroLancamento, type FormaAcerto, type LadoFinanceiro, type LancamentoFinanceiro, type PedidoCorrecao, type PeriodicidadeAcerto } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { Aviso, Botao, Carregando, Cartao, CampoSelecao, CampoTexto, EstadoVazio, Selo } from "@/components/ui/primitivos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { baixarDemonstrativo, buscarDemonstrativo, buscarLancamentos, listarPedidosCorrecao, registrarAcerto, registrarAjuste, registrarEstorno, responderCorrecao, solicitarCorrecao, type LadoFinanceiroDaTela } from "../lib/api-financeiro";
import { dataCurta, opcoesDePeriodo, textoDaRegra, textoDoEfeito, textoDoPedido, tituloDoLancamento, valorDigitado } from "../lib/financeiro";

type Formulario = { tipo: "acerto"; conta: ContaDoVinculo } | { tipo: "ajuste"; conta: ContaDoVinculo } | { tipo: "estorno"; lancamento: LancamentoFinanceiro; pedirAceite: boolean } | null;

const OUTRO: Record<LadoFinanceiro, string> = { empresa: "profissional", profissional: "empresa" };

/**
 * A CONTA entre empresa e profissional, do lado de quem olha: quanto ele tem a receber e a pagar, o que formou esses
 * valores e os acertos. É um controle de obrigações: nenhum dinheiro passa pelo Jaaa, e nada aqui trava a agenda.
 * Período é só filtro: não existe fechar nem reabrir.
 */
export function AreaFinanceiro({ lado }: { lado: LadoFinanceiroDaTela }) {
  const [periodo, setPeriodo] = useState<{ de?: string; ate?: string }>({});
  const [vinculoId, setVinculoId] = useState("");
  const [demonstrativo, setDemonstrativo] = useState<DemonstrativoFinanceiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroLancamento | null>(null);
  const [lancamentos, setLancamentos] = useState<LancamentoFinanceiro[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [temMais, setTemMais] = useState(false);
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [gerando, setGerando] = useState(false);
  const [versao, setVersao] = useState(0);
  const [pedidos, setPedidos] = useState<PedidoCorrecao[]>([]);

  const consulta = useMemo(() => ({ ...(periodo.de ? { de: periodo.de } : {}), ...(periodo.ate ? { ate: periodo.ate } : {}), ...(vinculoId ? { vinculoId } : {}) }), [periodo, vinculoId]);

  useEffect(() => {
    let ativo = true;
    void buscarDemonstrativo(lado, consulta).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) {
        setDemonstrativo(resposta.dados);
        setErro(null);
      } else setErro(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [lado, consulta, versao]);

  useEffect(() => {
    let ativo = true;
    void buscarLancamentos(lado, { ...consulta, ...(filtro ? { tipo: filtro } : {}), pagina }).then((resposta) => {
      if (!ativo || !resposta.ok) return;
      setLancamentos((atuais) => (pagina === 0 ? resposta.dados.itens : [...(atuais ?? []), ...resposta.dados.itens]));
      setTemMais(resposta.dados.temMais);
    });
    return () => {
      ativo = false;
    };
  }, [lado, consulta, filtro, pagina, versao]);

  useEffect(() => {
    let ativo = true;
    void listarPedidosCorrecao(lado).then((resposta) => {
      if (ativo && resposta.ok) setPedidos(resposta.dados.itens);
    });
    return () => {
      ativo = false;
    };
  }, [lado, versao]);

  const recarregar = useCallback(() => {
    setPagina(0);
    setVersao((atual) => atual + 1);
  }, []);

  function filtrar(novo: FiltroLancamento | null) {
    setPagina(0);
    setFiltro((atual) => (atual === novo ? null : novo));
  }

  if (erro && !demonstrativo) return <Aviso tom="erro">{erro}</Aviso>;
  if (!demonstrativo) return <Carregando texto="Carregando financeiro…" />;
  const { totais, vinculos, hoje, de, ate } = demonstrativo;
  const periodicidades = vinculos.map((conta) => conta.periodicidade).filter((valor): valor is PeriodicidadeAcerto => Boolean(valor));
  const opcoes = opcoesDePeriodo(hoje, periodicidades);
  const contaUnica = vinculoId ? vinculos.find((conta) => conta.vinculoId === vinculoId) : vinculos.length === 1 ? vinculos[0] : undefined;
  const pendente = totais.aReceberCentavos + totais.aPagarCentavos;

  if (vinculos.length === 0) return <EstadoVazio titulo="Nada por aqui ainda" descricao="A conta aparece quando houver um vínculo ativo entre empresa e profissional." />;

  return (
    <div data-area-financeiro className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2">
        <Cartao className="flex flex-col gap-1 p-3">
          <span className="text-xs text-conteudo-suave">Você tem a receber</span>
          <span data-saldo-receber className="text-lg font-bold text-marca">{formatarPrecoCentavos(totais.saldoTotal.aReceberCentavos)}</span>
        </Cartao>
        <Cartao className="flex flex-col gap-1 p-3">
          <span className="text-xs text-conteudo-suave">Você tem a pagar</span>
          <span data-saldo-pagar className="text-lg font-bold text-conteudo">{formatarPrecoCentavos(totais.saldoTotal.aPagarCentavos)}</span>
        </Cartao>
      </div>
      <p className="text-xs text-conteudo-suave">Saldo de hoje, somando todos os períodos. Controle entre as partes: nenhum valor é movimentado pelo Jaaa.</p>

      {pedidos.length > 0 && (
        <section aria-label="Pedidos de correção" data-pedidos-correcao className="flex flex-col gap-2">
          {pedidos.map((pedido) => (
            <PedidoDeCorrecao key={pedido.id} pedido={pedido} lado={lado} aoMudar={recarregar} />
          ))}
        </section>
      )}

      <section aria-label="Filtros" className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {opcoes.map((opcao) => {
            const ativa = opcao.de === de && opcao.ate === ate;
            return (
              <button key={opcao.id} type="button" aria-pressed={ativa} data-periodo={opcao.id} onClick={() => { setPagina(0); setPeriodo({ de: opcao.de, ate: opcao.ate }); }} className={`min-h-11 rounded-full border px-3 text-sm font-medium sm:min-h-9 ${ativa ? "border-marca bg-marca-suave text-marca-suave-conteudo" : "border-borda text-conteudo hover:bg-realce"}`}>
                {opcao.rotulo}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <CampoTexto id="financeiro-de" rotulo="De" type="date" value={de} onChange={(evento) => { if (evento.target.value) { setPagina(0); setPeriodo({ de: evento.target.value, ate }); } }} />
          <CampoTexto id="financeiro-ate" rotulo="Até" type="date" value={ate} onChange={(evento) => { if (evento.target.value) { setPagina(0); setPeriodo({ de, ate: evento.target.value }); } }} />
          {vinculos.length > 1 && (
            <div className="col-span-2 sm:col-span-1">
              <CampoSelecao id="financeiro-vinculo" rotulo={lado.lado === "empresa" ? "Profissional" : "Empresa"} data-filtro-vinculo value={vinculoId} onChange={(evento) => { setPagina(0); setVinculoId(evento.target.value); }}>
                <option value="">Todos</option>
                {vinculos.map((conta) => (
                  <option key={conta.vinculoId} value={conta.vinculoId}>
                    {conta.outraParteNome}
                  </option>
                ))}
              </CampoSelecao>
            </div>
          )}
        </div>
      </section>
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      <Cartao data-demonstrativo className="flex flex-col gap-1 p-4">
        <h3 className="font-bold text-conteudo">
          {dataCurta(de)} a {dataCurta(ate)}
        </h3>
        <Linha rotulo="Atendimentos concluídos" valor={String(totais.atendimentos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="Valor bruto" valor={formatarPrecoCentavos(totais.brutoCentavos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="Descontos" valor={formatarPrecoCentavos(totais.descontosCentavos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="Comissão da empresa" valor={formatarPrecoCentavos(totais.comissaoCentavos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="Líquido do profissional" valor={formatarPrecoCentavos(totais.liquidoProfissionalCentavos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="A empresa recebeu" valor={formatarPrecoCentavos(totais.recebidoEmpresaCentavos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="O profissional recebeu" valor={formatarPrecoCentavos(totais.recebidoProfissionalCentavos)} filtro="atendimento" ativo={filtro} aoFiltrar={filtrar} />
        <Linha rotulo="Já acertado" valor={formatarPrecoCentavos(totais.acertadoCentavos)} filtro="acerto" ativo={filtro} aoFiltrar={filtrar} />
        {totais.ajustesCentavos !== 0 && <Linha rotulo="Ajustes e estornos" valor={`${totais.ajustesCentavos > 0 ? "+ " : "- "}${formatarPrecoCentavos(Math.abs(totais.ajustesCentavos))}`} filtro="ajuste" ativo={filtro} aoFiltrar={filtrar} />}
        <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-borda pt-2">
          <span className="font-semibold text-conteudo">{totais.aPagarCentavos > totais.aReceberCentavos ? "Pendente a pagar" : totais.aReceberCentavos > 0 ? "Pendente a receber" : "Pendente"}</span>
          <span data-pendente-periodo className="font-bold text-conteudo">{formatarPrecoCentavos(pendente)}</span>
        </div>
        <Botao
          data-gerar-pdf
          aparencia="secundario"
          carregando={gerando}
          className="mt-3"
          onClick={() => {
            setGerando(true);
            void baixarDemonstrativo(lado, { de, ate, ...(vinculoId ? { vinculoId } : {}) }).then((resposta) => {
              setGerando(false);
              if (!resposta.ok) avisar.erro(resposta.mensagem);
            });
          }}
        >
          Gerar PDF
        </Botao>
      </Cartao>

      {!vinculoId && vinculos.length > 1 && (
        <ul data-contas className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
          {vinculos.map((conta) => (
            <li key={conta.vinculoId}>
              <button type="button" data-conta={conta.vinculoId} onClick={() => { setPagina(0); setVinculoId(conta.vinculoId); }} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-realce">
                <span className="min-w-0 [overflow-wrap:anywhere] text-conteudo">
                  {conta.outraParteNome}
                  {conta.status === "encerrado" && <span className="ml-2 text-xs text-conteudo-suave">Vínculo encerrado</span>}
                </span>
                <SaldoDaConta conta={conta} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {contaUnica && (
        <Cartao data-conta-unica className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="min-w-0 font-bold text-conteudo [overflow-wrap:anywhere]">{contaUnica.outraParteNome}</h3>
            <SaldoDaConta conta={contaUnica} />
          </div>
          {contaUnica.status === "encerrado" && <p className="text-sm text-conteudo-suave">Vínculo encerrado. O histórico e o saldo continuam aqui, e os acertos seguem possíveis.</p>}
          {!contaUnica.condicoesCombinadas && <Aviso tom="informacao">Comissão e recebimento ainda não foram combinados neste vínculo. Atendimentos concluídos sem isso não entram na conta: combine numa nova proposta, em Profissionais.</Aviso>}
          <div className="flex flex-wrap gap-2">
            <Botao data-registrar-acerto onClick={() => setFormulario({ tipo: "acerto", conta: contaUnica })}>
              Registrar acerto
            </Botao>
            <Botao data-registrar-ajuste aparencia="secundario" onClick={() => setFormulario({ tipo: "ajuste", conta: contaUnica })}>
              Ajuste
            </Botao>
          </div>
        </Cartao>
      )}

      {formulario && (
        <FormularioFinanceiro
          lado={lado}
          formulario={formulario}
          hoje={hoje}
          meuLado={demonstrativo.lado}
          aoFechar={() => setFormulario(null)}
          aoFeito={(mensagem) => {
            setFormulario(null);
            // O que acabou de ser registrado precisa aparecer na lista, seja qual for o filtro.
            setFiltro(null);
            avisar.sucesso(mensagem);
            recarregar();
          }}
        />
      )}

      <section aria-labelledby="financeiro-lancamentos" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="financeiro-lancamentos" className="font-bold text-conteudo">
            {filtro ? `Lançamentos: ${NOME_TIPO_LANCAMENTO[filtro]}` : "Lançamentos"}
          </h3>
          {filtro && (
            <Botao aparencia="discreto" onClick={() => filtrar(null)}>
              Ver todos
            </Botao>
          )}
        </div>
        {!lancamentos && <Carregando />}
        {lancamentos?.length === 0 && <p className="text-sm text-conteudo-suave">Nenhum lançamento neste período.</p>}
        <ul className="flex flex-col gap-2">
          {lancamentos?.map((item) => (
            <ItemLancamento key={item.id} item={item} aoEstornar={(pedirAceite) => setFormulario({ tipo: "estorno", lancamento: item, pedirAceite })} />
          ))}
        </ul>
        {temMais && (
          <Botao aparencia="secundario" onClick={() => setPagina((atual) => atual + 1)}>
            Ver mais
          </Botao>
        )}
      </section>
    </div>
  );
}

function SaldoDaConta({ conta }: { conta: ContaDoVinculo }) {
  const { aReceberCentavos, aPagarCentavos } = conta.totais.saldoTotal;
  if (aReceberCentavos > 0) return <span className="shrink-0 font-semibold text-marca">Receber {formatarPrecoCentavos(aReceberCentavos)}</span>;
  if (aPagarCentavos > 0) return <span className="shrink-0 font-semibold text-conteudo">Pagar {formatarPrecoCentavos(aPagarCentavos)}</span>;
  return <span className="shrink-0 text-conteudo-suave">Em dia</span>;
}

/** Tocar num total mostra o que o formou. */
function Linha({ rotulo, valor, filtro, ativo, aoFiltrar }: { rotulo: string; valor: string; filtro: FiltroLancamento; ativo: FiltroLancamento | null; aoFiltrar: (filtro: FiltroLancamento) => void }) {
  return (
    <button type="button" data-total={rotulo} aria-pressed={ativo === filtro} onClick={() => aoFiltrar(filtro)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-jaa-compacto text-left text-sm hover:bg-realce sm:min-h-8">
      <span className="text-conteudo-suave">{rotulo}</span>
      <span className="font-medium text-conteudo">{valor}</span>
    </button>
  );
}

/** Um pedido em aberto: quem recebeu responde; quem pediu pode retirar. Até o aceite, nada muda na conta. */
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
    <div data-pedido-correcao={pedido.situacao} className="flex flex-col gap-2 rounded-jaa-compacto border border-marca bg-marca-suave p-3">
      <p className="text-sm text-conteudo [overflow-wrap:anywhere]">{textoDoPedido(pedido)}</p>
      <p className="text-sm text-conteudo-suave [overflow-wrap:anywhere]">Motivo: {pedido.motivo}</p>
      <div className="flex flex-wrap gap-2">
        {pedido.podeResponder && (
          <>
            <Botao data-aceitar-correcao disabled={ocupado} onClick={() => void agir("aceitar", "Correção aceita")}>
              Aceitar
            </Botao>
            <Botao aparencia="secundario" disabled={ocupado} onClick={() => void agir("recusar", "Correção recusada")}>
              Recusar
            </Botao>
          </>
        )}
        {pedido.podeRetirar && (
          <Botao data-retirar-correcao aparencia="secundario" disabled={ocupado} onClick={() => void agir("retirar", "Pedido retirado")}>
            Retirar pedido
          </Botao>
        )}
      </div>
    </div>
  );
}

function ItemLancamento({ item, aoEstornar }: { item: LancamentoFinanceiro; aoEstornar: (pedirAceite: boolean) => void }) {
  const [aberto, setAberto] = useState(false);
  const efeito = textoDoEfeito(item);
  const { atendimento } = item;
  return (
    <li data-lancamento={item.tipo} className="flex flex-col gap-2 rounded-jaa-compacto border border-borda p-3">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((atual) => !atual)} className="flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-1 text-left">
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-conteudo [overflow-wrap:anywhere]">{tituloDoLancamento(item)}</span>
          <span className="block text-xs text-conteudo-suave">
            {dataCurta(item.data)} · {item.outraParteNome}
          </span>
        </span>
        <span className={`shrink-0 text-sm font-semibold ${efeito.tom === "receber" ? "text-marca" : "text-conteudo"}`}>{efeito.texto}</span>
      </button>
      {item.estornadoCentavos > 0 && <Selo tom="atencao">Estornado: {formatarPrecoCentavos(item.estornadoCentavos)}</Selo>}
      {aberto && (
        <div className="flex flex-col gap-2 border-t border-borda pt-2 text-sm">
          {atendimento && (
            <>
              <ul className="flex flex-col gap-1">
                {atendimento.itens.map((servico) => (
                  <li key={`${servico.tipo}-${servico.nome}`} className="flex flex-wrap justify-between gap-x-3">
                    <span className="text-conteudo [overflow-wrap:anywhere]">{servico.nome}</span>
                    <span className="text-conteudo-suave">
                      {formatarPrecoCentavos(servico.cobradoCentavos)} · comissão {textoDaRegra(servico.regra)} = {formatarPrecoCentavos(servico.comissaoCentavos)}
                    </span>
                  </li>
                ))}
              </ul>
              {atendimento.descontoCentavos > 0 && <p className="text-conteudo-suave">Desconto: {formatarPrecoCentavos(atendimento.descontoCentavos)}</p>}
              <p className="text-conteudo-suave">
                Cobrado {formatarPrecoCentavos(atendimento.cobradoCentavos)} · empresa {formatarPrecoCentavos(atendimento.comissaoCentavos)} · profissional {formatarPrecoCentavos(atendimento.profissionalCentavos)}
              </p>
              <p className="text-conteudo-suave">
                {NOME_RECEBEDOR[atendimento.recebedor]}
                {atendimento.formaPagamento ? ` · ${NOME_FORMA_PAGAMENTO_CLIENTE[atendimento.formaPagamento]}` : ""} · Condições versão {atendimento.versaoCondicoes}
              </p>
            </>
          )}
          {item.forma && <p className="text-conteudo-suave">Forma: {NOME_FORMA_ACERTO[item.forma]}</p>}
          {item.motivo && <p className="text-conteudo [overflow-wrap:anywhere]">Motivo: {item.motivo}</p>}
          {item.observacao && <p className="text-conteudo [overflow-wrap:anywhere]">Observação: {item.observacao}</p>}
          <p className="text-xs text-conteudo-suave">Registrado {item.autor === "empresa" ? "pela empresa" : "pelo profissional"} em {new Date(item.em).toLocaleString("pt-BR")}</p>
          {item.aceitoPor && <p className="text-xs text-conteudo-suave">Com o aceite {item.aceitoPor === "empresa" ? "da empresa" : "do profissional"}</p>}
          {item.podeEstornar && (
            <button type="button" data-estornar onClick={() => aoEstornar(false)} className="min-h-11 self-start text-sm font-medium text-marca sm:min-h-9">
              Estornar
            </button>
          )}
          {item.podePedirEstorno && (
            <button type="button" data-pedir-estorno onClick={() => aoEstornar(true)} className="min-h-11 self-start text-sm font-medium text-marca sm:min-h-9">
              Pedir estorno
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function FormularioFinanceiro({ lado, formulario, hoje, meuLado, aoFechar, aoFeito }: { lado: LadoFinanceiroDaTela; formulario: NonNullable<Formulario>; hoje: string; meuLado: LadoFinanceiro; aoFechar: () => void; aoFeito: (mensagem: string) => void }) {
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje);
  const [forma, setForma] = useState<FormaAcerto>("pix");
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aMeuFavor, setAMeuFavor] = useState(false);
  // Fixo enquanto o formulário está aberto: reenviar é a MESMA tentativa e o servidor não duplica.
  const [idCliente] = useState(() => crypto.randomUUID());
  const saldo = formulario.tipo === "estorno" ? null : formulario.conta.totais.saldoTotal;
  const pedeAceite = formulario.tipo === "ajuste" ? aMeuFavor : formulario.tipo === "estorno" && formulario.pedirAceite;
  const titulo = formulario.tipo === "acerto" ? "Registrar acerto feito fora do Jaaa" : formulario.tipo === "ajuste" ? "Ajuste na conta" : formulario.pedirAceite ? "Pedir estorno" : "Estornar lançamento";

  async function enviar() {
    const centavos = valor.trim() ? valorDigitado(valor) : null;
    if (formulario.tipo !== "estorno" && !centavos) return setErro("Informe um valor, como 800,00.");
    if (formulario.tipo === "estorno" && valor.trim() && !centavos) return setErro("Informe um valor, como 20,00, ou deixe em branco para estornar tudo.");
    if (formulario.tipo !== "acerto" && texto.trim().length < 3) return setErro("Informe o motivo.");
    setOcupado(true);
    setErro(null);
    const resposta = pedeAceite
      ? await solicitarCorrecao(
          lado,
          formulario.tipo === "estorno" ? formulario.lancamento.vinculoId : formulario.tipo === "ajuste" ? formulario.conta.vinculoId : "",
          formulario.tipo === "estorno" ? { tipo: "estorno", idCliente, originalId: formulario.lancamento.id, ...(centavos ? { valorCentavos: centavos } : {}), motivo: texto.trim() } : { tipo: "ajuste", idCliente, valorCentavos: centavos ?? 0, motivo: texto.trim() },
        )
      : formulario.tipo === "acerto"
        ? await registrarAcerto(lado, formulario.conta.vinculoId, { idCliente, valorCentavos: centavos ?? 0, data, forma, ...(texto.trim() ? { observacao: texto.trim() } : {}) })
        : formulario.tipo === "ajuste"
          ? await registrarAjuste(lado, formulario.conta.vinculoId, { idCliente, valorCentavos: centavos ?? 0, aFavorDe: OUTRO[meuLado] as LadoFinanceiro, motivo: texto.trim() })
          : await registrarEstorno(lado, formulario.lancamento.vinculoId, formulario.lancamento.id, { idCliente, ...(centavos ? { valorCentavos: centavos } : {}), motivo: texto.trim() });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito(pedeAceite ? "Pedido enviado para aceite" : formulario.tipo === "acerto" ? "Acerto registrado" : formulario.tipo === "ajuste" ? "Ajuste registrado" : "Estorno registrado");
  }

  return (
    <Cartao data-formulario-financeiro={formulario.tipo} className="flex flex-col gap-3 p-4">
      <h3 className="font-bold text-conteudo">{titulo}</h3>
      {formulario.tipo === "acerto" && saldo && <p className="text-sm text-conteudo-suave">Saldo pendente: {formatarPrecoCentavos(saldo.aReceberCentavos + saldo.aPagarCentavos)}. Pode ser um valor parcial.</p>}
      {formulario.tipo === "ajuste" && (
        <CampoSelecao id="financeiro-a-favor" rotulo="A favor de" data-financeiro-a-favor value={aMeuFavor ? "meu" : "outro"} onChange={(evento) => setAMeuFavor(evento.target.value === "meu")}>
          <option value="outro">{OUTRO[meuLado] === "empresa" ? "A empresa" : "O profissional"}</option>
          <option value="meu">{meuLado === "empresa" ? "A empresa" : "O profissional"} (pede aceite)</option>
        </CampoSelecao>
      )}
      {formulario.tipo === "estorno" && <p className="text-sm text-conteudo-suave">O lançamento original continua no histórico. Em branco, estorna o valor restante.</p>}
      {pedeAceite && <p data-aviso-aceite className="text-sm text-conteudo-suave">Esta correção favorece você: só vale depois que a outra parte aceitar.</p>}
      <CampoTexto id="financeiro-valor" rotulo={formulario.tipo === "estorno" ? "Valor (opcional)" : "Valor (R$)"} inputMode="decimal" data-financeiro-valor value={valor} onChange={(evento) => setValor(evento.target.value)} />
      {formulario.tipo === "acerto" && (
        <div className="grid grid-cols-2 gap-2">
          <CampoTexto id="financeiro-data" rotulo="Data" type="date" max={hoje} value={data} onChange={(evento) => setData(evento.target.value)} />
          <CampoSelecao id="financeiro-forma" rotulo="Forma" value={forma} onChange={(evento) => setForma(evento.target.value as FormaAcerto)}>
            {FORMAS_ACERTO.map((opcao) => (
              <option key={opcao} value={opcao}>
                {NOME_FORMA_ACERTO[opcao]}
              </option>
            ))}
          </CampoSelecao>
        </div>
      )}
      <CampoTexto id="financeiro-texto" rotulo={formulario.tipo === "acerto" ? "Observação (opcional)" : "Motivo"} maxLength={200} data-financeiro-texto value={texto} onChange={(evento) => setTexto(evento.target.value)} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex flex-wrap justify-end gap-2">
        <Botao aparencia="discreto" onClick={aoFechar}>
          Cancelar
        </Botao>
        <Botao data-enviar-financeiro carregando={ocupado} onClick={() => void enviar()}>
          {pedeAceite ? "Enviar pedido" : "Registrar"}
        </Botao>
      </div>
    </Cartao>
  );
}
