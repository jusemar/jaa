import { descontosAtendimento, itensSnapshotFinanceiro, lancamentosFinanceiros, servicosExtrasAtendimento, servicosPropostaVinculo, snapshotsFinanceirosAtendimento, vinculosProfissionais } from "@jaa/banco/schema";
import { calcularAtendimento, dataLocalDoInstante, efeitoDoAtendimento, type FormaPagamentoCliente, type LadoFinanceiro, type RegraComissao } from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import type { AgendamentoComPartes, Transacao } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { condicoesFinanceirasDaProposta } from "../../equipe/repositorios/repositorio-vinculos.js";

/*
 * O MOMENTO em que o dinheiro nasce: a CONCLUSÃO do atendimento, na mesma transação dela. Grava o snapshot (o que foi
 * cobrado, a regra usada, quem recebeu) e o lançamento na conta do vínculo. Depois disso nada recalcula.
 *
 * - Vale a versão das condições VIGENTE AGORA: mudar o vínculo depois não toca neste atendimento, e o atendimento
 *   marcado antes de uma mudança aceita conclui pelas regras novas (a comissão só nasce aqui);
 * - Só atendimento de VÍNCULO com condições combinadas: agenda independente e vínculo que nunca tratou de dinheiro não
 *   ganham obrigação inventada. A troca de profissional já deixou aqui o vínculo de quem atendeu;
 * - Desconto pedido e ainda sem resposta caduca: financeiro não trava o atendimento.
 * Quem chama já está com o agendamento TRAVADO (dois concluir não chegam aqui); os índices únicos são a última barreira.
 */
export async function registrarFinanceiroDaConclusao(
  transacao: Transacao,
  atual: AgendamentoComPartes,
  autor: { lado: LadoFinanceiro; identidadeId: string; operadorUsuarioId: string | null },
  formaPagamento: FormaPagamentoCliente | null,
  agora: Date,
): Promise<void> {
  const { agendamento } = atual;
  if (!agendamento.vinculoId) return;
  await transacao
    .update(descontosAtendimento)
    .set({ situacao: "caducado", respondidoEm: agora })
    .where(and(eq(descontosAtendimento.agendamentoId, agendamento.id), eq(descontosAtendimento.situacao, "pendente")));
  // FOR SHARE: um aceite de condições ao mesmo tempo espera; a versão usada é uma só, sem meio-termo.
  const [vinculo] = await transacao
    .select({ propostaId: vinculosProfissionais.propostaVigenteId, empresaId: vinculosProfissionais.empresaId, profissionalId: vinculosProfissionais.profissionalIdentidadeId })
    .from(vinculosProfissionais)
    .where(eq(vinculosProfissionais.id, agendamento.vinculoId))
    .for("share");
  if (!vinculo?.propostaId) return;
  const { condicoes, excecoes } = await condicoesFinanceirasDaProposta(transacao, vinculo.propostaId);
  if (!condicoes) return;

  const extras = await transacao
    .select({ id: servicosExtrasAtendimento.id, nome: servicosExtrasAtendimento.nome, precoCentavos: servicosExtrasAtendimento.precoCentavos, ofertaId: servicosExtrasAtendimento.servicoVinculoId })
    .from(servicosExtrasAtendimento)
    .where(and(eq(servicosExtrasAtendimento.agendamentoId, agendamento.id), eq(servicosExtrasAtendimento.situacao, "autorizado")))
    .orderBy(servicosExtrasAtendimento.id);
  const ofertaIds = [agendamento.servicoVinculoId, ...extras.map((extra) => extra.ofertaId)].filter((id): id is string => Boolean(id));
  const bases = await transacao.select({ id: servicosPropostaVinculo.id, base: servicosPropostaVinculo.servicoOferecidoId }).from(servicosPropostaVinculo).where(inArray(servicosPropostaVinculo.id, ofertaIds));
  const regraDa = (ofertaId: string | null): { regra: RegraComissao; origem: "padrao" | "excecao" } => {
    const base = bases.find((linha) => linha.id === ofertaId)?.base;
    const excecao = base ? excecoes.get(base) : undefined;
    return excecao ? { regra: excecao, origem: "excecao" } : { regra: condicoes.comissao, origem: "padrao" };
  };

  const itensBase = [
    { tipo: "principal" as const, extraId: null, nome: agendamento.servicoNome, precoCentavos: agendamento.precoCentavos, ...regraDa(agendamento.servicoVinculoId) },
    ...extras.map((extra) => ({ tipo: "extra" as const, extraId: extra.id, nome: extra.nome, precoCentavos: extra.precoCentavos, ...regraDa(extra.ofertaId) })),
  ];
  const [desconto] = await transacao
    .select({ id: descontosAtendimento.id, valorCentavos: descontosAtendimento.valorCentavos })
    .from(descontosAtendimento)
    .where(and(eq(descontosAtendimento.agendamentoId, agendamento.id), eq(descontosAtendimento.situacao, "aplicado")));
  const bruto = itensBase.reduce((soma, item) => soma + item.precoCentavos, 0);
  const calculo = calcularAtendimento(itensBase, Math.min(desconto?.valorCentavos ?? 0, bruto));

  const [snapshot] = await transacao
    .insert(snapshotsFinanceirosAtendimento)
    .values({
      agendamentoId: agendamento.id,
      vinculoId: agendamento.vinculoId,
      propostaId: vinculo.propostaId,
      empresaId: vinculo.empresaId,
      profissionalIdentidadeId: vinculo.profissionalId,
      // Cliente sem conta (0078): sem identidade; o nome do momento vai em `clienteNome`.
      clienteIdentidadeId: agendamento.clienteIdentidadeId,
      clienteNome: atual.cliente.nomeExibicao,
      profissionalNome: atual.profissional.nomeExibicao,
      empresaNome: atual.empresa?.nomeExibicao ?? "",
      recebedor: condicoes.recebedor,
      formaPagamento,
      brutoCentavos: calculo.brutoCentavos,
      descontoCentavos: calculo.descontoCentavos,
      cobradoCentavos: calculo.cobradoCentavos,
      comissaoCentavos: calculo.comissaoCentavos,
      profissionalCentavos: calculo.profissionalCentavos,
      descontoId: desconto?.id ?? null,
      concluidoEm: agora,
      concluidoPorLado: autor.lado,
      concluidoPorIdentidadeId: autor.identidadeId,
      operadorUsuarioId: autor.operadorUsuarioId,
    })
    .returning({ id: snapshotsFinanceirosAtendimento.id });
  if (!snapshot) throw new Error("Snapshot financeiro não gravado.");
  await transacao.insert(itensSnapshotFinanceiro).values(
    calculo.itens.map((item, indice) => {
      const base = itensBase[indice];
      if (!base) throw new Error("Item do cálculo sem origem.");
      return {
        snapshotId: snapshot.id,
        tipo: base.tipo,
        extraId: base.extraId,
        nome: item.nome,
        precoCentavos: item.precoCentavos,
        descontoCentavos: item.descontoCentavos,
        cobradoCentavos: item.cobradoCentavos,
        regraTipo: item.regra.tipo,
        regraOrigem: base.origem,
        regraPercentualBp: item.regra.tipo === "percentual" ? item.regra.percentualBp : null,
        regraFixaCentavos: item.regra.tipo === "fixo" ? item.regra.valorCentavos : null,
        comissaoCentavos: item.comissaoCentavos,
      };
    }),
  );
  await transacao.insert(lancamentosFinanceiros).values({
    vinculoId: agendamento.vinculoId,
    tipo: "atendimento",
    efeitoCentavos: efeitoDoAtendimento(condicoes.recebedor, calculo),
    referencia: dataLocalDoInstante(agora, agendamento.fusoHorario),
    snapshotId: snapshot.id,
    autorLado: autor.lado,
    autorIdentidadeId: autor.identidadeId,
    operadorUsuarioId: autor.operadorUsuarioId,
  });
}
