import type { Banco } from "@jaa/banco";
import { agendarClienteEntradaSchema, confirmarAgendamentoEntradaSchema, dataLocalDoInstante, type Agendamento, type PapelNoAgendamento } from "@jaa/contratos";
import { garantirContato } from "../../contatos/repositorios/repositorio-contatos.js";
import { horariosLivresDoServico } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { lerConfiguracaoAgenda } from "../../profissionais/repositorios/repositorio-agenda.js";
import { restricaoViolada } from "../../profissionais/repositorios/repositorio-oferta-profissional.js";
import { buscarServicoAgendavel } from "../../profissionais/repositorios/repositorio-disponibilidade.js";
import { avisarParte, publicarAvisos } from "../lib/avisos-agendamento.js";
import { gravarCardDoAgendamento, publicarCardDoAgendamento, type DependenciasCard } from "../lib/card-na-conversa.js";
import { serializarAgendamento } from "../lib/serializar-agendamento.js";
import {
  buscarAgendamentoComPartes,
  buscarAgendamentoExternoPorTentativa, buscarAgendamentoPorTentativa,
  ehPessoaComConta,
  inserirAgendamento,
  nomesDasIdentidades,
  registrarEvento,
  travarAgenda,
  type AgendamentoRegistro,
} from "../repositorios/repositorio-agendamentos.js";

/*
 * CONFIRMAR AGENDAMENTO — o único momento em que um agendamento nasce.
 *
 * Nada do que o cliente viu antes vale como prova. Dentro de UMA transação, com a linha da AGENDA
 * travada (confirmações da mesma agenda em fila), o servidor:
 * 1. relê o serviço: perfil ativo, atividade com "Permitir agendamento", catálogo e serviço ativos;
 * 2. recalcula os horários livres daquela data com o MESMO motor da consulta pública (grade, duração,
 *    bloqueios, antecedência, janela e os agendamentos que já existem na agenda inteira, com intervalo);
 * 3. só grava se o início pedido ainda estiver entre eles, com o SNAPSHOT do serviço.
 * O banco ainda confere o conflito sozinho (trigger `agendamentos_sem_conflito`): se algo escapar daqui,
 * a gravação é recusada e vira "horário indisponível".
 *
 * Idempotência como no Pedido: a mesma tentativa (`idCliente`) devolve o MESMO agendamento; o mesmo
 * `idCliente` com outro conteúdo é conflito. A repetição é conferida ANTES da disponibilidade — depois
 * de criado, o próprio agendamento ocupa o horário.
 *
 * CONVERSA: na mesma transação, o card do agendamento entra na conversa direta canônica entre cliente e
 * profissional (a existente, ou criada ali). Só depois do commit o card é publicado em tempo real. Uma
 * repetição devolve o agendamento sem tocar na conversa: nunca dois cards, nunca duas conversas.
 *
 * AVISO: o profissional recebe a notificação "Novo agendamento" (gravada na mesma transação). O cliente
 * não: ele acabou de confirmar e já vê a confirmação e o card.
 */

export type ResultadoConfirmarAgendamento =
  | { tipo: "criado"; agendamento: Agendamento }
  | { tipo: "ja-existente"; agendamento: Agendamento }
  | { tipo: "dados-invalidos"; mensagem: string }
  | { tipo: "servico-nao-encontrado" }
  | { tipo: "horario-indisponivel" }
  | { tipo: "id-cliente-reutilizado" }
  // Há bloqueio entre as duas pessoas: sem conversa possível, nada é gravado.
  | { tipo: "comunicacao-bloqueada" }
  // Profissional agendando: o cliente não existe ou não é uma pessoa com conta no Jaaa.
  | { tipo: "cliente-nao-encontrado" };

const RESTRICAO_CONFLITO = "agendamentos_sem_conflito";
const RESTRICAO_TENTATIVA = "agendamentos_id_cliente_por_identidade_unico";

class HorarioIndisponivel extends Error {}
class ComunicacaoBloqueada extends Error {}

// A resposta é do LADO de quem marcou (o cliente vê a dele; o profissional, a dele).
async function serializar(banco: Banco, agendamentoId: string, agora: Date, papel: PapelNoAgendamento): Promise<Agendamento> {
  const linha = await buscarAgendamentoComPartes(banco, agendamentoId);
  if (!linha) throw new Error("Agendamento não encontrado após a gravação.");
  return serializarAgendamento(linha, papel, agora);
}

/*
 * As DUAS partes e quem está marcando. Cliente marcando online: o cliente é a sessão. Profissional
 * agendando o cliente (combinou direto com ele): o profissional é a sessão e o cliente vem do pedido.
 */
type Partes = {
  // null = cliente SEM conta no Jaaa (só quem administra marca assim): nada de card, aviso ou contato com ele.
  clienteIdentidadeId: string | null;
  clienteExterno?: { nome: string; telefone: string | null } | undefined;
  profissionalIdentidadeId: string;
  quemMarca: PapelNoAgendamento;
};

type Entrada = { idCliente: string; servicoId: string; inicio: Date; observacao: string | null; retornoDeId?: string | null };

type Opcoes = { agora?: Date; operadorUsuarioId?: string };

// Mesma tentativa = mesmo serviço, mesmo início, mesma observação e as mesmas partes.
async function repeticao(banco: Banco, existente: AgendamentoRegistro, partes: Partes, entrada: Entrada, agora: Date): Promise<ResultadoConfirmarAgendamento> {
  const mesma =
    existente.servicoOferecidoId === entrada.servicoId && existente.inicio.getTime() === entrada.inicio.getTime() && existente.observacao === entrada.observacao;
  if (!mesma) return { tipo: "id-cliente-reutilizado" };
  const agendamento = await serializar(banco, existente.id, agora, partes.quemMarca);
  return agendamento.profissional.identidadeId === partes.profissionalIdentidadeId ? { tipo: "ja-existente", agendamento } : { tipo: "id-cliente-reutilizado" };
}

/** O CLIENTE marca online (o fluxo padrão: serviço → horário → confirmar). */
export async function confirmarAgendamento(dependencias: DependenciasCard, clienteIdentidadeId: string, dadosRecebidos: unknown, opcoes: Opcoes = {}): Promise<ResultadoConfirmarAgendamento> {
  const lidos = confirmarAgendamentoEntradaSchema.safeParse(dadosRecebidos);
  if (!lidos.success) return { tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." };
  const { idCliente, profissionalIdentidadeId, servicoId, inicio, observacao } = lidos.data;
  if (profissionalIdentidadeId === clienteIdentidadeId) return { tipo: "dados-invalidos", mensagem: "Você não pode agendar um horário com você mesmo." };
  return confirmarEDepois(
    dependencias,
    { clienteIdentidadeId, profissionalIdentidadeId, quemMarca: "cliente" },
    { idCliente, servicoId, inicio: new Date(inicio), observacao: observacao ?? null },
    opcoes,
  );
}

/**
 * O PROFISSIONAL agenda um cliente direto na própria Agenda (combinou com ele). O MESMO agendamento
 * confirmado, pela MESMA confirmação — só que sem a antecedência mínima (ela é para o cliente marcar
 * online). O cliente precisa ser uma PESSOA com conta no Jaaa (nem empresa, nem visitante, nem ele mesmo).
 */
export async function agendarClienteComoProfissional(
  dependencias: DependenciasCard,
  profissionalIdentidadeId: string,
  dadosRecebidos: unknown,
  opcoes: Opcoes = {},
): Promise<ResultadoConfirmarAgendamento> {
  const lidos = agendarClienteEntradaSchema.safeParse(dadosRecebidos);
  if (!lidos.success) return { tipo: "dados-invalidos", mensagem: lidos.error.issues[0]?.message ?? "Dados inválidos." };
  const { idCliente, clienteIdentidadeId, clienteExterno, servicoId, inicio, observacao, retornoDeId } = lidos.data;
  if (clienteExterno) {
    // Sem conta: retorno é pelo cliente com conta (o atendimento sem conta não tem como ser "o mesmo cliente").
    if (retornoDeId) return { tipo: "dados-invalidos", mensagem: "O retorno é para clientes com conta no Jaaa." };
    return confirmarEDepois(
      dependencias,
      { clienteIdentidadeId: null, clienteExterno, profissionalIdentidadeId, quemMarca: "profissional" },
      { idCliente, servicoId, inicio: new Date(inicio), observacao: observacao ?? null },
      opcoes,
    );
  }
  if (!clienteIdentidadeId) return { tipo: "dados-invalidos", mensagem: "Escolha o cliente." };
  if (retornoDeId && !(await retornoValido(dependencias.banco, retornoDeId, clienteIdentidadeId, { papel: "profissional", identidadeId: profissionalIdentidadeId }))) {
    return { tipo: "dados-invalidos", mensagem: "O retorno precisa partir de um atendimento concluído deste cliente." };
  }
  if (clienteIdentidadeId === profissionalIdentidadeId) return { tipo: "dados-invalidos", mensagem: "Você não pode agendar um horário com você mesmo." };
  if (!(await ehPessoaComConta(dependencias.banco, clienteIdentidadeId))) return { tipo: "cliente-nao-encontrado" };
  return confirmarEDepois(
    dependencias,
    { clienteIdentidadeId, profissionalIdentidadeId, quemMarca: "profissional" },
    { idCliente, servicoId, inicio: new Date(inicio), observacao: observacao ?? null, retornoDeId: retornoDeId ?? null },
    opcoes,
  );
}

/** "Agendar retorno": só a partir de um atendimento CONCLUÍDO, do mesmo cliente, do lado de quem marca. */
export async function retornoValido(banco: Banco, retornoDeId: string, clienteIdentidadeId: string, lado: { papel: PapelNoAgendamento; identidadeId: string }): Promise<boolean> {
  const original = await buscarAgendamentoComPartes(banco, retornoDeId, lado);
  return original !== null && original.agendamento.status === "concluido" && original.agendamento.clienteIdentidadeId === clienteIdentidadeId;
}

async function confirmarEDepois(dependencias: DependenciasCard, partes: Partes, entrada: Entrada, opcoes: Opcoes): Promise<ResultadoConfirmarAgendamento> {
  const resultado = await confirmar(dependencias, partes, entrada, opcoes);
  // Repetição legítima da mesma tentativa também passa aqui: se o contato falhou na primeira vez, é agora.
  if ((resultado.tipo === "criado" || resultado.tipo === "ja-existente") && partes.clienteIdentidadeId) {
    await registrarClienteNosContatosDoProfissional(dependencias.banco, resultado.agendamento.profissional.identidadeId, partes.clienteIdentidadeId);
  }
  return resultado;
}

/*
 * QUEM AGENDA VIRA CONTATO DO PROFISSIONAL — da identidade PESSOAL dona do perfil (a do agendamento),
 * só nesse sentido: o profissional NÃO entra nos contatos do cliente. Mesmo padrão do pedido com a
 * empresa: depois do commit e fora da transação, porque é efeito secundário — uma falha aqui não desfaz
 * nem recusa o agendamento já confirmado. Idempotente (`garantirContato` não duplica nem mexe em apelido
 * ou favorito de quem já estava salvo); a próxima confirmação do mesmo cliente repara uma falha.
 * Contato e agendamento são domínios independentes: apagar um não mexe no outro.
 */
async function registrarClienteNosContatosDoProfissional(banco: Banco, profissionalIdentidadeId: string, clienteIdentidadeId: string): Promise<void> {
  try {
    await garantirContato(banco, profissionalIdentidadeId, clienteIdentidadeId);
  } catch {
    // O agendamento já existe; os contatos são reparados na próxima confirmação.
  }
}

async function confirmar(
  dependencias: DependenciasCard,
  partes: Partes,
  entrada: Entrada,
  // `operadorUsuarioId`: auditoria interna do card (conta que confirmou); nunca exposta.
  { agora = new Date(), operadorUsuarioId }: Opcoes,
): Promise<ResultadoConfirmarAgendamento> {
  const { banco } = dependencias;
  const { clienteIdentidadeId, clienteExterno, profissionalIdentidadeId, quemMarca } = partes;
  const { idCliente, servicoId } = entrada;
  // Quem marca: autor do histórico, "remetente" do card; a OUTRA parte recebe o aviso.
  const autorIdentidadeId = quemMarca === "cliente" && clienteIdentidadeId ? clienteIdentidadeId : profissionalIdentidadeId;
  // A mesma tentativa: com conta, pelo cliente; sem conta, dentro da agenda do serviço.
  const porTentativa = async (executor: Banco | Parameters<Parameters<Banco["transaction"]>[0]>[0], agendaId: string | null) =>
    clienteIdentidadeId ? buscarAgendamentoPorTentativa(executor, clienteIdentidadeId, idCliente) : agendaId ? buscarAgendamentoExternoPorTentativa(executor, agendaId, idCliente) : null;

  const existente = clienteIdentidadeId ? await porTentativa(banco, null) : null;
  if (existente) return repeticao(banco, existente, partes, entrada, agora);
  let agendaDaTentativa: string | null = null;

  try {
    const gravado = await banco.transaction(async (transacao): Promise<{ criadoId: string; aviso: Awaited<ReturnType<typeof avisarParte>> | null } | { repetida: AgendamentoRegistro } | null> => {
      const antes = await buscarServicoAgendavel(transacao, profissionalIdentidadeId, servicoId);
      if (!antes) return null;
      await travarAgenda(transacao, antes.agendaId);
      agendaDaTentativa = antes.agendaId;
      // Duplo clique: a MESMA tentativa pode ter acabado de ser gravada por quem estava na frente da fila.
      const irma = await porTentativa(transacao, antes.agendaId);
      if (irma) return { repetida: irma };
      // Relido DEPOIS da trava: o que vale é o estado de agora, não o de antes da fila.
      const servico = await buscarServicoAgendavel(transacao, profissionalIdentidadeId, servicoId);
      if (!servico) return null;
      const data = dataLocalDoInstante(entrada.inicio, servico.fusoHorario);
      const livres = await horariosLivresDoServico(transacao, servico, data, agora, undefined, quemMarca);
      if (!livres.some((horario) => horario.inicio.getTime() === entrada.inicio.getTime())) throw new HorarioIndisponivel();
      // SNAPSHOT da política de alteração pelo cliente que vale AGORA (a configuração pode mudar depois).
      const { antecedenciaAlteracaoClienteMinutos } = await lerConfiguracaoAgenda(transacao, servico.agendaId);
      const id = await inserirAgendamento(transacao, {
        clienteIdentidadeId,
        clienteExternoNome: clienteIdentidadeId ? null : (clienteExterno?.nome ?? null),
        clienteExternoTelefone: clienteIdentidadeId ? null : (clienteExterno?.telefone ?? null),
        inicio: entrada.inicio,
        fim: new Date(entrada.inicio.getTime() + servico.duracaoMinutos * 60_000),
        servicoNome: servico.nome,
        atividadeNome: servico.atividadeNome,
        precoCentavos: servico.precoCentavos,
        duracaoMinutos: servico.duracaoMinutos,
        fusoHorario: servico.fusoHorario,
        observacao: entrada.observacao,
        antecedenciaAlteracaoClienteMinutos,
        idCliente,
        retornoDeId: entrada.retornoDeId ?? null,
      }, { servicoOferecidoId: servico.id });
      // O histórico começa junto, na MESMA transação: não existe agendamento sem o evento de criação.
      await registrarEvento(transacao, { agendamentoId: id, evento: "confirmado", autorIdentidadeId, autorPapel: quemMarca });
      // Cliente sem conta: não há conversa, card, aviso nem contato — só o atendimento na agenda.
      if (!clienteIdentidadeId) return { criadoId: id, aviso: null };
      const card = await gravarCardDoAgendamento(transacao, { agendamentoId: id, clienteIdentidadeId, profissionalIdentidadeId, idCliente, operadorUsuarioId, remetenteIdentidadeId: autorIdentidadeId });
      if (card === "bloqueado") throw new ComunicacaoBloqueada();
      const nomes = await nomesDasIdentidades(transacao, [clienteIdentidadeId, profissionalIdentidadeId]);
      const cliente = { identidadeId: clienteIdentidadeId, nomeExibicao: nomes.get(clienteIdentidadeId) ?? "" };
      const profissional = { identidadeId: profissionalIdentidadeId, nomeExibicao: nomes.get(profissionalIdentidadeId) ?? "" };
      // "Novo agendamento" para a OUTRA parte de quem marcou (quem marcou já vê o resultado na tela).
      const aviso = await avisarParte(transacao, {
        agendamento: { id, inicio: entrada.inicio, fusoHorario: servico.fusoHorario, servicoNome: servico.nome },
        ...(quemMarca === "cliente" ? { para: "profissional" as const, destinatario: profissional, outraParte: cliente } : { para: "cliente" as const, destinatario: cliente, outraParte: profissional }),
        tipo: "agendamento_novo",
        chave: "novo",
      });
      return { criadoId: id, aviso };
    });
    if (!gravado) return { tipo: "servico-nao-encontrado" };
    if ("repetida" in gravado) return repeticao(banco, gravado.repetida, partes, entrada, agora);
    if (gravado.aviso) {
      await publicarCardDoAgendamento(dependencias, gravado.criadoId, "criado");
      publicarAvisos(dependencias.eventosMensagens, [gravado.aviso]);
    }
    return { tipo: "criado", agendamento: await serializar(banco, gravado.criadoId, agora, quemMarca) };
  } catch (erro) {
    if (erro instanceof ComunicacaoBloqueada) return { tipo: "comunicacao-bloqueada" };
    if (erro instanceof HorarioIndisponivel || restricaoViolada(erro, "23P01") === RESTRICAO_CONFLITO) return { tipo: "horario-indisponivel" };
    // A mesma tentativa chegou duas vezes ao mesmo tempo: a segunda devolve o que a primeira criou.
    const unica = restricaoViolada(erro, "23505");
    if (unica === RESTRICAO_TENTATIVA || unica === "agendamentos_id_cliente_externo_unico") {
      const criado = await porTentativa(banco, agendaDaTentativa);
      if (criado) return repeticao(banco, criado, partes, entrada, agora);
    }
    throw erro;
  }
}
