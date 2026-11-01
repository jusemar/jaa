"use client";

import { FORMAS_PAGAMENTO_CLIENTE, NOME_FORMA_PAGAMENTO_CLIENTE, NOME_RECEBEDOR, type Agendamento, type DetalheAgendamento, type FormaPagamentoCliente, type PapelNoAgendamento, type SnapshotFinanceiro } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Aviso, Botao, CampoTexto } from "@/components/ui/primitivos";
import { formatarPrecoCentavos, interpretarPrecoDigitado } from "@/features/produtos/lib/precos";
import { agirNoDesconto, concederDesconto, financeiroDoAgendamento } from "../lib/api-financeiro";
import { percentualParaPontosBase, textoDaRegra, textoDoPercentual } from "../lib/financeiro";

type Resposta = { ok: true; dados: DetalheAgendamento } | { ok: false; mensagem: string };
type Porta = "agenda" | "equipe";

const OUTRO_LADO = { empresa: "o profissional", profissional: "a empresa" } as const;

/**
 * O dinheiro dentro do atendimento. Para o CLIENTE, só o que ele paga. Para quem administra, o pedido de desconto em
 * aberto e, depois de concluído, a conta inteira (a regra usada, a comissão, quem recebeu).
 */
export function FinanceiroDoAtendimento({ porta, papel, agendamento, ocupado, executar }: { porta: Porta; papel: PapelNoAgendamento; agendamento: Agendamento; ocupado: boolean; executar: (promessa: Promise<Resposta>, aviso: string) => void | Promise<void> }) {
  const operacao = agendamento.operacao;
  const [snapshot, setSnapshot] = useState<SnapshotFinanceiro | null>(null);
  const concluido = operacao?.etapa === "concluido";
  const quemAdministra = papel !== "cliente";

  useEffect(() => {
    if (!concluido || !quemAdministra) return;
    let ativo = true;
    void financeiroDoAgendamento(porta, agendamento.id).then((resposta) => {
      if (ativo && resposta.ok) setSnapshot(resposta.dados.snapshot);
    });
    return () => {
      ativo = false;
    };
  }, [concluido, quemAdministra, porta, agendamento.id]);

  if (!operacao) return null;
  const desconto = operacao.financeiro?.desconto ?? null;
  const pendente = desconto?.situacao === "pendente" ? desconto : null;
  const comDesconto = (operacao.descontoCentavos ?? 0) > 0;
  // O mesmo critério do card: desconto aplicado, ou valor já registrado na conclusão.
  const mostrarCobranca = comDesconto || operacao.pagamentoRegistrado === true;

  return (
    <>
      {mostrarCobranca && !snapshot && (
        <dl data-valor-cobrado className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          {comDesconto && (
            <>
              <dt className="text-conteudo-suave">Valor original</dt>
              <dd className="text-right text-conteudo">{formatarPrecoCentavos(operacao.totalCentavos)}</dd>
              <dt className="text-conteudo-suave">Desconto</dt>
              <dd className="text-right text-conteudo">- {formatarPrecoCentavos(operacao.descontoCentavos ?? 0)}</dd>
            </>
          )}
          <dt className="font-semibold text-conteudo">{operacao.pagamentoRegistrado ? "Pago" : "A pagar"}</dt>
          <dd className="text-right font-semibold text-conteudo">{formatarPrecoCentavos(operacao.cobradoCentavos ?? operacao.totalCentavos)}</dd>
        </dl>
      )}
      {operacao.formaPagamento && !snapshot && <p className="text-sm text-conteudo-suave">Pagamento: {NOME_FORMA_PAGAMENTO_CLIENTE[operacao.formaPagamento]}</p>}

      {pendente && pendente.podeResponder && (
        <div data-desconto-pendente className="flex flex-col gap-2 rounded-jaa-compacto border border-marca bg-marca-suave p-3">
          <p className="text-sm text-conteudo">
            Pedido de desconto de {formatarPrecoCentavos(pendente.valorCentavos)}
            {pendente.motivo ? `: ${pendente.motivo}` : "."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Botao data-aceitar-desconto disabled={ocupado} onClick={() => void executar(agirNoDesconto(porta, agendamento.id, pendente.id, "aceitar"), "Desconto aceito")}>
              Aceitar
            </Botao>
            <Botao aparencia="secundario" disabled={ocupado} onClick={() => void executar(agirNoDesconto(porta, agendamento.id, pendente.id, "recusar"), "Desconto recusado")}>
              Recusar
            </Botao>
          </div>
        </div>
      )}
      {pendente && !pendente.podeResponder && <p data-desconto-aguardando className="text-sm text-conteudo-suave">Desconto de {formatarPrecoCentavos(pendente.valorCentavos)} aguardando {OUTRO_LADO[pendente.por]} aceitar.</p>}
      {desconto?.podeRetirar && (
        <button type="button" data-retirar-desconto disabled={ocupado} onClick={() => void executar(agirNoDesconto(porta, agendamento.id, desconto.id, "retirar"), "Desconto retirado")} className="min-h-11 self-start text-sm font-medium text-marca sm:min-h-9">
          Retirar desconto
        </button>
      )}

      {snapshot && <ContaDoAtendimento snapshot={snapshot} />}
    </>
  );
}

function ContaDoAtendimento({ snapshot }: { snapshot: SnapshotFinanceiro }) {
  return (
    <div data-conta-atendimento className="flex flex-col gap-2 rounded-jaa-compacto bg-superficie-suave p-3">
      <h4 className="text-sm font-bold text-conteudo">Valores deste atendimento</h4>
      <ul className="flex flex-col gap-1 text-sm">
        {snapshot.itens.map((item) => (
          <li key={`${item.tipo}-${item.nome}`} className="flex flex-wrap justify-between gap-x-3">
            <span className="text-conteudo [overflow-wrap:anywhere]">{item.nome}</span>
            <span className="text-conteudo-suave">
              {formatarPrecoCentavos(item.cobradoCentavos)} · comissão {textoDaRegra(item.regra)}
            </span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        <dt className="text-conteudo-suave">Valor original</dt>
        <dd className="text-right text-conteudo">{formatarPrecoCentavos(snapshot.brutoCentavos)}</dd>
        {snapshot.descontoCentavos > 0 && (
          <>
            <dt className="text-conteudo-suave">Desconto</dt>
            <dd className="text-right text-conteudo">- {formatarPrecoCentavos(snapshot.descontoCentavos)}</dd>
          </>
        )}
        <dt className="text-conteudo-suave">Cobrado</dt>
        <dd className="text-right text-conteudo">{formatarPrecoCentavos(snapshot.cobradoCentavos)}</dd>
        <dt className="text-conteudo-suave">Da empresa</dt>
        <dd className="text-right text-conteudo">{formatarPrecoCentavos(snapshot.comissaoCentavos)}</dd>
        <dt className="text-conteudo-suave">Do profissional</dt>
        <dd className="text-right text-conteudo">{formatarPrecoCentavos(snapshot.profissionalCentavos)}</dd>
      </dl>
      <p className="text-xs text-conteudo-suave">
        {NOME_RECEBEDOR[snapshot.recebedor]}
        {snapshot.formaPagamento ? ` · ${NOME_FORMA_PAGAMENTO_CLIENTE[snapshot.formaPagamento]}` : ""}
      </p>
    </div>
  );
}

/** Concluir um atendimento com condições: a forma de pagamento é um registro, de um toque. Nada é cobrado aqui. */
export function PainelConcluir({ agendamento, concluir, aoFeito, aoFechar }: { agendamento: Agendamento; concluir: (forma?: FormaPagamentoCliente) => Promise<Resposta>; aoFeito: (novo: DetalheAgendamento, aviso: string) => void; aoFechar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const operacao = agendamento.operacao;
  const pendente = operacao?.financeiro?.desconto?.situacao === "pendente";

  async function escolher(forma: FormaPagamentoCliente) {
    setOcupado(true);
    setErro(null);
    const resposta = await concluir(forma);
    setOcupado(false);
    if (resposta.ok) return aoFeito(resposta.dados, "Atendimento concluído");
    setErro(resposta.mensagem);
  }

  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Como o cliente pagou?</h3>
      <p data-valor-a-pagar className="text-sm text-conteudo">
        Valor: <span className="font-semibold">{formatarPrecoCentavos(operacao?.cobradoCentavos ?? agendamento.servico.precoCentavos)}</span>
      </p>
      {pendente && <Aviso tom="atencao">O pedido de desconto ainda sem resposta deixará de valer ao concluir.</Aviso>}
      <div className="grid grid-cols-2 gap-2">
        {FORMAS_PAGAMENTO_CLIENTE.map((forma) => (
          <Botao key={forma} data-forma-pagamento={forma} aparencia="secundario" disabled={ocupado} onClick={() => void escolher(forma)}>
            {NOME_FORMA_PAGAMENTO_CLIENTE[forma]}
          </Botao>
        ))}
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Botao aparencia="discreto" onClick={aoFechar}>
        Voltar
      </Botao>
    </>
  );
}

/** Desconto no atendimento inteiro, em reais ou percentual. Até o limite vale na hora; acima, pede o aceite do outro lado. */
export function PainelDesconto({ porta, agendamento, aoFeito, aoFechar }: { porta: Porta; agendamento: Agendamento; aoFeito: (novo: DetalheAgendamento, aviso: string) => void; aoFechar: () => void }) {
  const [emPercentual, setEmPercentual] = useState(false);
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Fixo durante o painel: tocar duas vezes é UMA tentativa.
  const [idCliente] = useState(() => crypto.randomUUID());
  const operacao = agendamento.operacao;
  const limite = operacao?.financeiro?.limiteDescontoBp ?? 0;

  async function enviar() {
    const percentualBp = emPercentual ? percentualParaPontosBase(valor) : null;
    const valorCentavos = emPercentual ? null : interpretarPrecoDigitado(valor);
    if (emPercentual ? !percentualBp : !valorCentavos || valorCentavos < 1) return setErro(emPercentual ? "Informe um percentual, como 10." : "Informe um valor, como 20,00.");
    setOcupado(true);
    setErro(null);
    const resposta = await concederDesconto(porta, agendamento.id, { idCliente, ...(percentualBp ? { percentualBp } : {}), ...(valorCentavos ? { valorCentavos } : {}), ...(motivo.trim() ? { motivo: motivo.trim() } : {}) });
    setOcupado(false);
    if (!resposta.ok) return setErro(resposta.mensagem);
    aoFeito(resposta.dados, resposta.dados.agendamento.operacao?.financeiro?.desconto?.situacao === "pendente" ? "Pedido enviado para aceite" : "Desconto aplicado");
  }

  return (
    <>
      <h3 className="text-sm font-bold text-conteudo">Desconto no atendimento</h3>
      <p className="text-xs text-conteudo-suave">{limite > 0 ? `Até ${textoDoPercentual(limite)} vale na hora; acima disso, o outro lado precisa aceitar.` : "O outro lado precisa aceitar."}</p>
      <div role="radiogroup" aria-label="Desconto em" className="flex gap-2">
        {[
          [false, "Em reais"],
          [true, "Em %"],
        ].map(([modo, rotulo]) => (
          <button key={String(rotulo)} type="button" role="radio" aria-checked={emPercentual === modo} onClick={() => setEmPercentual(modo as boolean)} className={`min-h-11 rounded-full border px-3 text-sm font-medium sm:min-h-9 ${emPercentual === modo ? "border-marca bg-marca-suave text-marca-suave-conteudo" : "border-borda text-conteudo"}`}>
            {rotulo}
          </button>
        ))}
      </div>
      <CampoTexto id="valor-desconto" rotulo={emPercentual ? "Percentual (%)" : "Valor (R$)"} inputMode="decimal" data-valor-desconto value={valor} onChange={(evento) => setValor(evento.target.value)} />
      <CampoTexto id="motivo-desconto" rotulo="Motivo (opcional)" maxLength={200} value={motivo} onChange={(evento) => setMotivo(evento.target.value)} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex flex-wrap gap-2">
        <Botao data-enviar-desconto carregando={ocupado} onClick={() => void enviar()}>
          Conceder desconto
        </Botao>
        <Botao aparencia="discreto" onClick={aoFechar}>
          Voltar
        </Botao>
      </div>
    </>
  );
}
