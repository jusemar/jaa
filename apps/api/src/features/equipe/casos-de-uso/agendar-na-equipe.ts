import type { Banco } from "@jaa/banco";
import { identidades } from "@jaa/banco/schema";
import { agendarClienteNaEquipeEntradaSchema, agendarNaEmpresaEntradaSchema, dataLocalDoInstante, type Agendamento, type PapelNoAgendamento } from "@jaa/contratos";
import { and, eq } from "drizzle-orm";
import { garantirContato } from "../../contatos/repositorios/repositorio-contatos.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { empresaTemCapacidade } from "../../empresas/repositorios/repositorio-tipos-empresa.js";
import { retornoValido } from "../../agendamentos/casos-de-uso/confirmar-agendamento.js";
import { avisarParte, publicarAvisos } from "../../agendamentos/lib/avisos-agendamento.js";
import { gravarCardDoAgendamento, publicarCardDoAgendamento, type DependenciasCard } from "../../agendamentos/lib/card-na-conversa.js";
import { serializarAgendamento } from "../../agendamentos/lib/serializar-agendamento.js";
import {
  buscarAgendamentoComPartes,
  buscarAgendamentoExternoPorTentativa,
  buscarAgendamentoPorTentativa,
  ehPessoaComConta,
  inserirAgendamento,
  nomesDasIdentidades,
  registrarEvento,
  travarAgenda,
  type AgendamentoRegistro,
} from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import type { NotificacaoRegistro } from "../../notificacoes/repositorios/repositorio-notificacoes.js";
import { horariosLivresDoServico, type ServicoDoMotor } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { lerConfiguracaoAgenda } from "../../profissionais/repositorios/repositorio-agenda.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import { buscarOfertaVigente, identidadeDaEmpresa, type Executor, type OfertaVigenteRegistro } from "../repositorios/repositorio-vinculos.js";

/*
 * AGENDAR NA EMPRESA — o mesmo agendamento confirmado de sempre, por uma OFERTA de um vínculo ativo:
 * - o CLIENTE marca online (`POST /agendamentos/equipe`), com as regras de marcação da empresa;
 * - a EMPRESA (recepção) marca um cliente que tem conta no Jaaa, sem a antecedência mínima (ela é do cliente).
 *
 * O agendamento fica na agenda FÍSICA do profissional: dentro de UMA transação, com essa agenda TRAVADA (a
 * mesma fila de quem marca direto com ele ou por qualquer outra empresa), o servidor relê a oferta (vínculo
 * ativo, versão vigente, serviço de base ativo), recalcula os horários livres com o MESMO motor (grade do
 * vínculo, bloqueios, antecedência, janela, intervalo da pessoa e TUDO o que já ocupa a pessoa) e só grava
 * se o início pedido ainda estiver livre. O banco confere de novo: conflito na agenda física
 * (`agendamentos_sem_conflito`) e vínculo ativo com oferta vigente (`agendamentos_do_vinculo`).
 *
 * A conversa do card é entre o CLIENTE e a EMPRESA (o cliente é dela). Avisos: as outras partes de quem marcou.
 */

export type ResultadoAgendarNaEquipe =
  | { tipo: "criado"; agendamento: Agendamento }
  | { tipo: "ja-existente"; agendamento: Agendamento }
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "nao-encontrado" }
  | { tipo: "oferta-nao-encontrada" }
  | { tipo: "horario-indisponivel" }
  | { tipo: "id-cliente-reutilizado" }
  | { tipo: "comunicacao-bloqueada" }
  | { tipo: "cliente-nao-encontrado" };

type Entrada = { idCliente: string; ofertaId: string; inicio: Date; observacao: string | null; aceitaOutroProfissional?: boolean | undefined; retornoDeId?: string | null | undefined };
type Partes = {
  empresaId: string;
  empresaIdentidadeId: string;
  // null = cliente SEM conta (só a recepção marca assim): nada de card, aviso ou contato com ele.
  clienteIdentidadeId: string | null;
  clienteExterno?: { nome: string; telefone: string | null } | undefined;
  quemMarca: Extract<PapelNoAgendamento, "cliente" | "empresa">;
  operadorUsuarioId?: string | undefined;
};

class HorarioIndisponivel extends Error {}
class ConsigoMesmo extends Error {}
class ComunicacaoBloqueada extends Error {}

const RESTRICAO_CONFLITO = "agendamentos_sem_conflito";
const RESTRICAO_VINCULO = "agendamentos_do_vinculo";
const RESTRICAO_TENTATIVA = "agendamentos_id_cliente_por_identidade_unico";

/** O motor da OFERTA: grade do vínculo, regras da empresa, ocupação física da pessoa. */
export const motorDaOferta = (oferta: OfertaVigenteRegistro): ServicoDoMotor => ({
  oferta: { propostaId: oferta.propostaId, agendaEmpresaId: oferta.agendaEmpresaId, fusoProfissional: oferta.fusoProfissional, vinculoId: oferta.vinculoId },
  agendaId: oferta.agendaId,
  fusoHorario: oferta.fusoHorario,
  duracaoMinutos: oferta.duracaoMinutos,
});

/** A empresa de uma identidade PÚBLICA que agenda pela equipe (empresa com a capacidade `equipe`); senão null. */
export async function empresaQueAgendaPelaEquipe(banco: Executor, empresaIdentidadeId: string): Promise<{ empresaId: string; identidadeId: string; nomeExibicao: string } | null> {
  const [linha] = await banco
    .select({ empresaId: identidades.empresaId, identidadeId: identidades.id, nomeExibicao: identidades.nomeExibicao })
    .from(identidades)
    .where(and(eq(identidades.id, empresaIdentidadeId), eq(identidades.tipo, "empresarial")));
  if (!linha?.empresaId) return null;
  return (await empresaTemCapacidade(banco, linha.empresaId, "equipe")) ? { empresaId: linha.empresaId, identidadeId: linha.identidadeId, nomeExibicao: linha.nomeExibicao } : null;
}

async function serializar(banco: Banco, agendamentoId: string, papel: PapelNoAgendamento, agora: Date): Promise<Agendamento> {
  const linha = await buscarAgendamentoComPartes(banco, agendamentoId);
  if (!linha) throw new Error("Agendamento não encontrado após a gravação.");
  return serializarAgendamento(linha, papel, agora);
}

async function repeticao(banco: Banco, existente: AgendamentoRegistro, partes: Partes, entrada: Entrada, agora: Date): Promise<ResultadoAgendarNaEquipe> {
  const mesma =
    existente.servicoVinculoId === entrada.ofertaId && existente.inicio.getTime() === entrada.inicio.getTime() && existente.observacao === entrada.observacao;
  if (!mesma) return { tipo: "id-cliente-reutilizado" };
  const agendamento = await serializar(banco, existente.id, partes.quemMarca, agora);
  return agendamento.empresa?.identidadeId === partes.empresaIdentidadeId ? { tipo: "ja-existente", agendamento } : { tipo: "id-cliente-reutilizado" };
}

/** O CLIENTE marca na empresa. */
export async function agendarNaEmpresa(dependencias: DependenciasCard, clienteIdentidadeId: string, dadosRecebidos: unknown, opcoes: { agora?: Date; operadorUsuarioId?: string } = {}): Promise<ResultadoAgendarNaEquipe> {
  const lidos = agendarNaEmpresaEntradaSchema.safeParse(dadosRecebidos);
  if (!lidos.success) return { tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." };
  const { idCliente, empresaIdentidadeId, ofertaId, inicio, observacao, aceitaOutroProfissional } = lidos.data;
  const empresa = await empresaQueAgendaPelaEquipe(dependencias.banco, empresaIdentidadeId);
  if (!empresa) return { tipo: "oferta-nao-encontrada" };
  return confirmar(
    dependencias,
    { empresaId: empresa.empresaId, empresaIdentidadeId: empresa.identidadeId, clienteIdentidadeId, quemMarca: "cliente", operadorUsuarioId: opcoes.operadorUsuarioId },
    { idCliente, ofertaId, inicio: new Date(inicio), observacao: observacao ?? null, aceitaOutroProfissional },
    opcoes.agora ?? new Date(),
  );
}

/** A EMPRESA (recepção) marca um cliente com conta no Jaaa num horário livre da equipe. */
export async function agendarClienteNaEquipe(dependencias: DependenciasCard, usuarioId: string, empresaId: string, dadosRecebidos: unknown, agora = new Date()): Promise<ResultadoAgendarNaEquipe> {
  const { banco } = dependencias;
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-equipe"))) return { tipo: "nao-encontrado" };
  const lidos = agendarClienteNaEquipeEntradaSchema.safeParse(dadosRecebidos);
  if (!lidos.success) return { tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." };
  const { idCliente, clienteExterno, ofertaId, inicio, observacao, aceitaOutroProfissional, retornoDeId } = lidos.data;
  const clienteIdentidadeId = lidos.data.clienteIdentidadeId ?? null;
  // Cliente = PESSOA com conta (nem empresa, nem visitante) OU sem conta (só nome/telefone; ninguém é criado).
  if (clienteIdentidadeId && !(await ehPessoaComConta(banco, clienteIdentidadeId))) return { tipo: "cliente-nao-encontrado" };
  if (!clienteIdentidadeId && retornoDeId) return { tipo: "dados-invalidos", mensagem: "O retorno é para clientes com conta no Jaaa." };
  const empresa = await identidadeDaEmpresa(banco, empresaId);
  if (!empresa) return { tipo: "nao-encontrado" };
  if (clienteIdentidadeId && retornoDeId && !(await retornoValido(banco, retornoDeId, clienteIdentidadeId, { papel: "empresa", identidadeId: empresa.id }))) {
    return { tipo: "dados-invalidos", mensagem: "O retorno precisa partir de um atendimento concluído deste cliente." };
  }
  return confirmar(
    dependencias,
    { empresaId, empresaIdentidadeId: empresa.id, clienteIdentidadeId, clienteExterno, quemMarca: "empresa", operadorUsuarioId: usuarioId },
    { idCliente, ofertaId, inicio: new Date(inicio), observacao: observacao ?? null, aceitaOutroProfissional, retornoDeId: retornoDeId ?? null },
    agora,
  );
}

async function confirmar(dependencias: DependenciasCard, partes: Partes, entrada: Entrada, agora: Date): Promise<ResultadoAgendarNaEquipe> {
  const { banco } = dependencias;
  const { clienteIdentidadeId, clienteExterno, empresaIdentidadeId, quemMarca } = partes;
  const autorIdentidadeId = quemMarca === "cliente" && clienteIdentidadeId ? clienteIdentidadeId : empresaIdentidadeId;
  // A mesma tentativa: com conta, pelo cliente; sem conta, dentro da agenda física do profissional.
  const porTentativa = (executor: Executor, agendaId: string | null) =>
    clienteIdentidadeId ? buscarAgendamentoPorTentativa(executor, clienteIdentidadeId, entrada.idCliente) : agendaId ? buscarAgendamentoExternoPorTentativa(executor, agendaId, entrada.idCliente) : Promise.resolve(null);
  let agendaDaTentativa: string | null = null;

  const existente = clienteIdentidadeId ? await porTentativa(banco, null) : null;
  if (existente) return repeticao(banco, existente, partes, entrada, agora);

  let avisos: Array<NotificacaoRegistro | null> = [];
  try {
    const gravado = await banco.transaction(async (transacao): Promise<{ criadoId: string; semConta?: boolean } | { repetida: AgendamentoRegistro } | null> => {
      const antes = await buscarOfertaVigente(transacao, partes.empresaId, entrada.ofertaId);
      if (!antes) return null;
      // A agenda FÍSICA da pessoa: a mesma fila de qualquer marcação com ela, por qualquer caminho.
      await travarAgenda(transacao, antes.agendaId);
      agendaDaTentativa = antes.agendaId;
      const irma = await porTentativa(transacao, antes.agendaId);
      if (irma) return { repetida: irma };
      const oferta = await buscarOfertaVigente(transacao, partes.empresaId, entrada.ofertaId);
      if (!oferta) return null;
      // Ninguém agenda consigo mesmo (o profissional como cliente do próprio atendimento).
      if (oferta.profissional.identidadeId === clienteIdentidadeId) throw new ConsigoMesmo();
      const motor = motorDaOferta(oferta);
      const data = dataLocalDoInstante(entrada.inicio, oferta.fusoHorario);
      const livres = await horariosLivresDoServico(transacao, motor, data, agora, undefined, quemMarca);
      if (!livres.some((horario) => horario.inicio.getTime() === entrada.inicio.getTime())) throw new HorarioIndisponivel();
      // O prazo de alteração pelo cliente é o da EMPRESA (é por ela que ele marcou), em snapshot.
      const { antecedenciaAlteracaoClienteMinutos } = await lerConfiguracaoAgenda(transacao, oferta.agendaEmpresaId);
      const id = await inserirAgendamento(
        transacao,
        {
          clienteIdentidadeId,
          clienteExternoNome: clienteIdentidadeId ? null : (clienteExterno?.nome ?? null),
          clienteExternoTelefone: clienteIdentidadeId ? null : (clienteExterno?.telefone ?? null),
          inicio: entrada.inicio,
          fim: new Date(entrada.inicio.getTime() + oferta.duracaoMinutos * 60_000),
          servicoNome: oferta.nome,
          atividadeNome: oferta.atividadeNome,
          precoCentavos: oferta.precoCentavos,
          duracaoMinutos: oferta.duracaoMinutos,
          fusoHorario: oferta.fusoHorario,
          observacao: entrada.observacao,
          antecedenciaAlteracaoClienteMinutos,
          idCliente: entrada.idCliente,
          aceitaOutroProfissional: entrada.aceitaOutroProfissional ?? false,
          retornoDeId: entrada.retornoDeId ?? null,
        },
        { vinculoId: oferta.vinculoId, servicoVinculoId: oferta.id, agendaId: oferta.agendaId },
      );
      await registrarEvento(transacao, { agendamentoId: id, evento: "confirmado", autorIdentidadeId, autorPapel: quemMarca });
      const resumoSemConta = { id, inicio: entrada.inicio, fusoHorario: oferta.fusoHorario, servicoNome: oferta.nome };
      if (!clienteIdentidadeId) {
        // Sem conta: só o profissional fica sabendo; não há conversa, card nem contato com o cliente.
        const profissional = { identidadeId: oferta.profissional.identidadeId, nomeExibicao: oferta.profissional.nomeExibicao };
        avisos = [await avisarParte(transacao, { agendamento: resumoSemConta, para: "profissional", destinatario: profissional, outraParte: { identidadeId: id, nomeExibicao: clienteExterno?.nome ?? "" }, tipo: "agendamento_novo", chave: "novo" })];
        return { criadoId: id, semConta: true };
      }
      const card = await gravarCardDoAgendamento(transacao, {
        agendamentoId: id,
        clienteIdentidadeId,
        profissionalIdentidadeId: empresaIdentidadeId,
        idCliente: entrada.idCliente,
        operadorUsuarioId: partes.operadorUsuarioId,
        remetenteIdentidadeId: autorIdentidadeId,
      });
      if (card === "bloqueado") throw new ComunicacaoBloqueada();
      const nomes = await nomesDasIdentidades(transacao, [clienteIdentidadeId, empresaIdentidadeId]);
      const cliente = { identidadeId: clienteIdentidadeId, nomeExibicao: nomes.get(clienteIdentidadeId) ?? "" };
      const empresa = { identidadeId: empresaIdentidadeId, nomeExibicao: nomes.get(empresaIdentidadeId) ?? "" };
      const profissional = { identidadeId: oferta.profissional.identidadeId, nomeExibicao: oferta.profissional.nomeExibicao };
      const resumo = { id, inicio: entrada.inicio, fusoHorario: oferta.fusoHorario, servicoNome: oferta.nome };
      // "Novo agendamento" para as OUTRAS partes de quem marcou: o profissional sempre; a empresa ou o cliente.
      avisos = [
        await avisarParte(transacao, { agendamento: resumo, para: "profissional", destinatario: profissional, outraParte: cliente, tipo: "agendamento_novo", chave: "novo" }),
        quemMarca === "cliente"
          ? await avisarParte(transacao, { agendamento: resumo, para: "empresa", destinatario: empresa, outraParte: cliente, tipo: "agendamento_novo", chave: "novo" })
          : await avisarParte(transacao, { agendamento: resumo, para: "cliente", destinatario: cliente, outraParte: empresa, tipo: "agendamento_novo", chave: "novo" }),
      ];
      return { criadoId: id };
    });
    if (!gravado) return { tipo: "oferta-nao-encontrada" };
    if ("repetida" in gravado) return repeticao(banco, gravado.repetida, partes, entrada, agora);
    if (!gravado.semConta) await publicarCardDoAgendamento(dependencias, gravado.criadoId, "criado");
    publicarAvisos(dependencias.eventosMensagens, avisos);
    // Quem marca na empresa vira contato DA EMPRESA (como no pedido); efeito secundário, fora da transação.
    if (clienteIdentidadeId) await garantirContato(banco, empresaIdentidadeId, clienteIdentidadeId).catch(() => undefined);
    return { tipo: "criado", agendamento: await serializar(banco, gravado.criadoId, quemMarca, agora) };
  } catch (erro) {
    if (erro instanceof ComunicacaoBloqueada) return { tipo: "comunicacao-bloqueada" };
    if (erro instanceof ConsigoMesmo) return { tipo: "dados-invalidos", mensagem: "Você não pode agendar um horário com você mesmo." };
    const restricao = restricaoViolada(erro, "23P01") ?? restricaoViolada(erro, "23514");
    if (erro instanceof HorarioIndisponivel || restricao === RESTRICAO_CONFLITO || restricao === RESTRICAO_VINCULO) return { tipo: "horario-indisponivel" };
    const unica = restricaoViolada(erro, "23505");
    if (unica === RESTRICAO_TENTATIVA || unica === "agendamentos_id_cliente_externo_unico") {
      const criado = await porTentativa(banco, agendaDaTentativa);
      if (criado) return repeticao(banco, criado, partes, entrada, agora);
    }
    throw erro;
  }
}
