import { descontosAtendimento } from "@jaa/banco/schema";
import { comissaoDoItem, concederDescontoEntradaSchema, descontoDentroDoLimite, formatarCentavos, ladoPodeConcederDesconto, outroLadoFinanceiro, type LadoFinanceiro } from "@jaa/contratos";
import { and, eq, inArray } from "drizzle-orm";
import { Interromper, mudar, type Lado, type ResultadoGestao } from "../../agendamentos/casos-de-uso/gerir-agendamento.js";
import { avisarParte } from "../../agendamentos/lib/avisos-agendamento.js";
import type { DependenciasCard } from "../../agendamentos/lib/card-na-conversa.js";
import { registrarEvento, type AgendamentoComPartes } from "../../agendamentos/repositorios/repositorio-agendamentos.js";

/*
 * DESCONTO no atendimento inteiro, antes da conclusão. Pelo mesmo caminho das outras ações do atendimento (`mudar`:
 * linha travada, card e avisos depois do commit), com o mesmo desenho do serviço extra: pendente até a resposta.
 * - quem pode conceder e até quanto sozinho vêm das CONDIÇÕES vigentes do vínculo; o lado vem da rota;
 * - acima do limite, nada muda até o OUTRO lado aceitar (o cliente nunca vê esse pedido);
 * - um ativo por atendimento; para trocar, quem concedeu retira e concede outro. Repetir o mesmo pedido não duplica.
 */

const ladoFinanceiro = (lado: Lado): LadoFinanceiro => {
  if (lado.papel === "cliente") throw new Interromper({ tipo: "nao-encontrado" });
  return lado.papel;
};

const emAberto = (atual: AgendamentoComPartes) => {
  if (atual.agendamento.status !== "confirmado") throw new Interromper({ tipo: "transicao-invalida" });
};

const totalDoAtendimento = ({ agendamento, extras }: AgendamentoComPartes) => agendamento.precoCentavos + extras.filter((extra) => extra.situacao === "autorizado").reduce((soma, extra) => soma + extra.precoCentavos, 0);

export function concederDesconto(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, entrada: unknown, usuarioId: string, agora = new Date()): Promise<ResultadoGestao> {
  const lida = concederDescontoEntradaSchema.safeParse(entrada);
  if (!lida.success) return Promise.resolve({ tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Desconto inválido." });
  const { idCliente, valorCentavos, percentualBp, motivo } = lida.data;
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual, avisos) => {
    const quem = ladoFinanceiro(lado);
    const { agendamento, regrasDesconto, descontoAtivo } = atual;
    const [repetido] = await transacao
      .select({ id: descontosAtendimento.id })
      .from(descontosAtendimento)
      .where(and(eq(descontosAtendimento.agendamentoId, agendamento.id), eq(descontosAtendimento.idCliente, idCliente)));
    if (repetido) return false;
    emAberto(atual);
    if (!regrasDesconto) throw new Interromper({ tipo: "recusado", codigo: "VINCULO_SEM_CONDICOES_FINANCEIRAS", mensagem: "Este atendimento não tem condições financeiras combinadas." });
    if (!ladoPodeConcederDesconto(regrasDesconto.quem, quem)) throw new Interromper({ tipo: "recusado", codigo: "DESCONTO_NAO_PERMITIDO", mensagem: `Neste vínculo, quem concede desconto é ${regrasDesconto.quem === "empresa" ? "a empresa" : "o profissional"}.` });
    if (descontoAtivo) throw new Interromper({ tipo: "recusado", codigo: "DESCONTO_JA_EXISTE", mensagem: "Este atendimento já tem um desconto. Retire-o antes de conceder outro." });
    const total = totalDoAtendimento(atual);
    const valor = valorCentavos ?? comissaoDoItem({ tipo: "percentual", percentualBp: percentualBp ?? 0 }, total);
    if (valor < 1 || valor > total) throw new Interromper({ tipo: "recusado", codigo: "DESCONTO_INVALIDO", mensagem: "O desconto não pode passar do valor do atendimento." });
    const aplicado = descontoDentroDoLimite(valor, total, regrasDesconto.limiteBp);
    const [novo] = await transacao
      .insert(descontosAtendimento)
      .values({ agendamentoId: agendamento.id, idCliente, valorCentavos: valor, motivo: motivo || null, situacao: aplicado ? "aplicado" : "pendente", autorLado: quem, autorIdentidadeId: lado.identidadeId, operadorUsuarioId: usuarioId, criadoEm: agora })
      .returning({ id: descontosAtendimento.id });
    if (!novo) throw new Error("Desconto não gravado.");
    if (aplicado) {
      await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "desconto_aplicado", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel, detalhe: `Desconto de ${formatarCentavos(valor)}` });
      return true;
    }
    const empresa = { identidadeId: atual.empresa?.identidadeId ?? "", nomeExibicao: atual.empresa?.nomeExibicao ?? "" };
    const outro = outroLadoFinanceiro(quem);
    avisos.push(
      await avisarParte(transacao, {
        agendamento,
        para: outro,
        destinatario: outro === "empresa" ? empresa : atual.profissional,
        outraParte: quem === "empresa" ? empresa : atual.profissional,
        tipo: "agendamento_resposta_pedida",
        chave: `desconto:${novo.id}`,
        pedido: "desconto",
      }),
    );
    return true;
  });
}

export function responderDesconto(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, descontoId: string, aceitar: boolean, usuarioId: string, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual) => {
    const quem = ladoFinanceiro(lado);
    emAberto(atual);
    const { descontoAtivo, agendamento } = atual;
    if (!descontoAtivo || descontoAtivo.id !== descontoId || descontoAtivo.situacao !== "pendente" || descontoAtivo.por === quem) throw new Interromper({ tipo: "transicao-invalida" });
    if (aceitar && descontoAtivo.valorCentavos > totalDoAtendimento(atual)) throw new Interromper({ tipo: "recusado", codigo: "DESCONTO_INVALIDO", mensagem: "O desconto não pode passar do valor do atendimento." });
    await transacao
      .update(descontosAtendimento)
      .set({ situacao: aceitar ? "aplicado" : "recusado", respondidoEm: agora, respondidoPorLado: quem, respondidoPorIdentidadeId: lado.identidadeId, respondidoPorUsuarioId: usuarioId })
      .where(eq(descontosAtendimento.id, descontoId));
    if (aceitar) await registrarEvento(transacao, { agendamentoId: agendamento.id, evento: "desconto_aplicado", autorIdentidadeId: lado.identidadeId, autorPapel: lado.papel, detalhe: `Desconto de ${formatarCentavos(descontoAtivo.valorCentavos)}` });
    return true;
  });
}

export function retirarDesconto(dependencias: DependenciasCard, lado: Lado, agendamentoId: string, descontoId: string, usuarioId: string, agora = new Date()): Promise<ResultadoGestao> {
  return mudar(dependencias, lado, agendamentoId, agora, async (transacao, atual) => {
    const quem = ladoFinanceiro(lado);
    emAberto(atual);
    const { descontoAtivo } = atual;
    if (!descontoAtivo || descontoAtivo.id !== descontoId || descontoAtivo.por !== quem) throw new Interromper({ tipo: "transicao-invalida" });
    await transacao
      .update(descontosAtendimento)
      .set({ situacao: "retirado", respondidoEm: agora, respondidoPorLado: quem, respondidoPorIdentidadeId: lado.identidadeId, respondidoPorUsuarioId: usuarioId })
      .where(and(eq(descontosAtendimento.id, descontoId), inArray(descontosAtendimento.situacao, ["pendente", "aplicado"])));
    return true;
  });
}
