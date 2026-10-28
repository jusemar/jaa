import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { agendamentos, agendas, mensagens, notificacoes, perfisProfissionais, servicosOferecidos, servicosPerfil } from "@jaa/banco/schema";
import { dadosNotificacaoAgendamentoSchema, dataLocalDoInstante, somarDias } from "@jaa/contratos";
import { eq, inArray } from "drizzle-orm";
import { processarLembretes } from "../src/features/agendamentos/casos-de-uso/lembretes-agendamento.js";
import { listarAgendamentosDaAgendaEntre, listarOcupacoesDaAgenda, resumoDaAgenda } from "../src/features/agendamentos/repositorios/repositorio-agendamentos.js";
import { buscarAgendaDaIdentidade, inserirAtividade } from "../src/features/agendas/repositorios/repositorio-agendas.js";
import { horariosLivresDoServico } from "../src/features/profissionais/casos-de-uso/consultar-disponibilidade.js";
import { inserirBloqueio, lerConfiguracaoAgenda, salvarConfiguracaoAgenda } from "../src/features/profissionais/repositorios/repositorio-agenda.js";
import { inserirServicoOferecido } from "../src/features/profissionais/repositorios/repositorio-oferta-profissional.js";
import { substituirPeriodosDoServico } from "../src/features/profissionais/repositorios/repositorio-perfis-profissionais.js";
import { gravarAgendamentoDireto } from "./apoio/agendamentos.js";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * AGENDA PURA (estrutural, sem rota nova): a Bia é uma PESSOA com agenda e SEM Perfil Profissional —
 * nenhuma linha em perfis_profissionais. Pelas funções do domínio (as mesmas que as rotas usam), ela
 * tem configuração, atividade do catálogo, grade, serviço e bloqueio; o motor calcula a disponibilidade,
 * o banco confere o conflito, o card vai para a conversa com ela e o lembrete leva o nome dela. E nada
 * disso a expõe: sem perfil, a agenda pública e a busca profissional continuam não a mostrando.
 */

const CABELEIREIRO = "0199b000-0000-7000-8000-000000000013";
const FUSO = "America/Sao_Paulo";
const MINUTO = 60_000;
const ctx = criarAmbienteIntegracao({ telefones: Array.from({ length: 2 }, (_, i) => `+553198718200${i}`), prefixoIp: "198.18.182." });
let bia: Pessoa;
let ana: Pessoa;
const agenda = { id: "", atividade: "", servico: "" };

const hoje = () => dataLocalDoInstante(new Date(), FUSO);
function proximaTerca(): string {
  for (let dias = 2; ; dias += 1) {
    const data = somarDias(hoje(), dias);
    if (new Date(`${data}T12:00:00Z`).getUTCDay() === 2) return data;
  }
}
const emSaoPaulo = (hora: string, data = proximaTerca()) => new Date(`${data}T${hora}:00-03:00`);

const marcarDireto = (inicio: Date) =>
  gravarAgendamentoDireto(
    ctx.banco,
    { servicoOferecidoId: agenda.servico, clienteIdentidadeId: ana.identidadeId, inicio, fim: new Date(inicio.getTime() + 60 * MINUTO), servicoNome: "Aula particular", atividadeNome: "Professor", precoCentavos: 8000, duracaoMinutos: 60, fusoHorario: FUSO, idCliente: randomUUID() },
    bia.identidadeId,
  );

before(async () => {
  await ctx.iniciar();
  [bia, ana] = await Promise.all([ctx.criarPessoa(0, "ap_bia", "Bia"), ctx.criarPessoa(1, "ap_ana", "Ana")]);
  // A agenda da Bia existe por si (a futura "Ativar Agenda" fará isto); nenhum perfil é criado.
  const [linha] = await ctx.banco.insert(agendas).values({ identidadeId: bia.identidadeId, fusoHorario: FUSO }).returning({ id: agendas.id });
  agenda.id = linha?.id ?? "";
  const dono = { agendaId: agenda.id };
  await salvarConfiguracaoAgenda(ctx.banco, dono, { antecedenciaMinimaMinutos: 0, janelaMaximaDias: 60, intervaloMinutos: 15, passoHorariosMinutos: 30 });
  agenda.atividade = await inserirAtividade(ctx.banco, dono, { servicoId: CABELEIREIRO });
  await substituirPeriodosDoServico(ctx.banco, agenda.atividade, [{ diaSemana: 2, inicio: "08:00", fim: "12:00" }]);
  agenda.servico = await inserirServicoOferecido(ctx.banco, { servicoPerfilId: agenda.atividade, nome: "Aula particular", descricao: null, precoCentavos: 8000, duracaoMinutos: 60, ordem: 0 });
  await inserirBloqueio(ctx.banco, dono, { dataInicio: somarDias(proximaTerca(), 7), dataFim: somarDias(proximaTerca(), 7), horaInicio: null, horaFim: null, motivo: null });
});

after(async () => {
  const daAgenda = ctx.banco.select({ id: agendamentos.id }).from(agendamentos).where(eq(agendamentos.agendaId, agenda.id));
  await ctx.banco.delete(mensagens).where(inArray(mensagens.agendamentoId, daAgenda));
  await ctx.banco.delete(agendamentos).where(eq(agendamentos.agendaId, agenda.id));
  await ctx.banco.delete(agendas).where(eq(agendas.id, agenda.id));
  await ctx.encerrar();
});

const motor = (data = proximaTerca(), ignorar?: string) =>
  horariosLivresDoServico(ctx.banco, { agendaId: agenda.id, servicoPerfilId: agenda.atividade, fusoHorario: FUSO, duracaoMinutos: 60 }, data, new Date(), ignorar, "cliente").then((horarios) => horarios.map((horario) => horario.hora));

describe("Agenda pura", () => {
  it("4 + 26. existe sem nenhum Perfil Profissional (nem oculto, nem técnico)", async () => {
    assert.equal((await ctx.banco.select({ id: perfisProfissionais.id }).from(perfisProfissionais).where(eq(perfisProfissionais.identidadeId, bia.identidadeId))).length, 0);
    assert.deepEqual(await buscarAgendaDaIdentidade(ctx.banco, bia.identidadeId), { id: agenda.id, fusoHorario: FUSO, ativa: true });
  });

  it("5 + 7 + 8 + 16. configuração, atividade e serviço gravados sem perfil, lidos pela agenda", async () => {
    const configuracao = await lerConfiguracaoAgenda(ctx.banco, agenda.id);
    assert.deepEqual([configuracao.intervaloMinutos, configuracao.passoHorariosMinutos, configuracao.janelaMaximaDias], [15, 30, 60]);
    const [atividade] = await ctx.banco.select({ perfil: servicosPerfil.perfilId, agenda: servicosPerfil.agendaId, catalogo: servicosPerfil.servicoId }).from(servicosPerfil).where(eq(servicosPerfil.id, agenda.atividade));
    assert.deepEqual(atividade, { perfil: null, agenda: agenda.id, catalogo: CABELEIREIRO });
    const [servico] = await ctx.banco.select({ perfil: servicosOferecidos.perfilId, agenda: servicosOferecidos.agendaId }).from(servicosOferecidos).where(eq(servicosOferecidos.id, agenda.servico));
    assert.deepEqual(servico, { perfil: null, agenda: agenda.id });
  });

  it("9 + 6. o motor calcula pela agenda: grade da atividade, passo 30 e o bloqueio dela", async () => {
    assert.deepEqual(await motor(), ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00"]);
    assert.deepEqual(await motor(somarDias(proximaTerca(), 7)), [], "dia bloqueado");
  });

  it("10 + 11 + 13. agendamento sem perfil, com card na conversa com a dona da agenda; o conflito (intervalo 15) é da agenda", async () => {
    const id = await marcarDireto(emSaoPaulo("09:00"));
    const [linha] = await ctx.banco.select({ perfil: agendamentos.perfilId, agenda: agendamentos.agendaId }).from(agendamentos).where(eq(agendamentos.id, id));
    assert.deepEqual(linha, { perfil: null, agenda: agenda.id });
    assert.equal((await ctx.banco.select({ id: mensagens.id }).from(mensagens).where(eq(mensagens.agendamentoId, id))).length, 1, "o card");
    await assert.rejects(marcarDireto(emSaoPaulo("10:10")), (erro: { cause?: { constraint?: string } }) => erro.cause?.constraint === "agendamentos_sem_conflito");
    // A ocupação, a Agenda do dia, o resumo e o motor enxergam o agendamento — tudo pela agenda.
    assert.equal((await listarOcupacoesDaAgenda(ctx.banco, agenda.id, emSaoPaulo("00:00"), emSaoPaulo("23:59"))).length, 1);
    assert.deepEqual((await listarAgendamentosDaAgendaEntre(ctx.banco, agenda.id, emSaoPaulo("00:00"), emSaoPaulo("23:59"))).map((item) => item.profissional.identidadeId), [bia.identidadeId]);
    assert.equal((await resumoDaAgenda(ctx.banco, agenda.id, new Date())).proximos, 1);
    assert.deepEqual(await motor(), ["10:30", "11:00"]);
    assert.deepEqual(await motor(proximaTerca(), id), ["08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00"], "reagendar: o próprio não ocupa");
  });

  it("lembrete da agenda pura: para a Ana, com o nome da dona da agenda", async () => {
    await processarLembretes({ banco: ctx.banco, eventosMensagens: ctx.eventosMensagens }, new Date(emSaoPaulo("09:00").getTime() - 60 * MINUTO + MINUTO));
    const [aviso] = await ctx.banco.select().from(notificacoes).where(eq(notificacoes.identidadeId, ana.identidadeId));
    assert.ok(aviso);
    assert.equal(dadosNotificacaoAgendamentoSchema.parse(aviso.dados).outraParteNome, "Bia");
  });

  it("18. nada a expõe ainda: sem perfil, a agenda pública e a busca profissional não a mostram", async () => {
    assert.equal((await ctx.api(ana, "GET", `/profissionais/${bia.identidadeId}/agenda`)).statusCode, 404);
    const busca = await ctx.api(ana, "GET", `/profissionais/busca?servicoId=${CABELEIREIRO}&latitude=-19.9191&longitude=-43.9386&raioKm=50`);
    if (busca.statusCode === 200) assert.ok(!JSON.stringify(busca.json()).includes(bia.identidadeId));
  });
});
