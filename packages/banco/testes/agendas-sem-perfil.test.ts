import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { Client } from "pg";
import { constraintDe, criarGerenciadorDeBancos } from "./apoio/migrations-parciais.js";

/*
 * AGENDA SEM PERFIL (migration 0068) — a obrigação estrutural do Perfil Profissional sai; a integridade
 * fica pela AGENDA. Dados de antes (0067): Lia (agenda = perfil) e Rui (agenda A ≠ perfil P), com tudo
 * gravado. Depois: a "AGENDA PURA" da Bia — identidade + agenda e NENHUMA linha em perfis_profissionais —
 * com configuração, atividade do catálogo, período, serviço, bloqueio, agendamento e card. Ana marca.
 */

const ANTES = "0067_agenda_conflito_card_por_agenda";
const ESTA = "0068_agenda_sem_perfil";
const bancos = criarGerenciadorDeBancos();
const DIA = "2030-03-05";
const as = (hora: string) => `${DIA}T${hora}:00Z`;

type Dono = { identidade: string; agenda: string; perfil: string | null; atividade: string; servico: string; conversa: string };
let banco: Client;
let ana = "";
let catalogo = "";
let outroCatalogo = "";
let lia: Dono;
let rui: Dono;
let bia: Dono;

async function pessoa(cliente: Client, usuario: string): Promise<string> {
  const id = randomUUID();
  await cliente.query(`insert into users (id, name, email) values ($1, $2, $3)`, [`u_${usuario}`, usuario, `${usuario}@teste.local`]);
  await cliente.query(`insert into identidades (id, usuario_id, tipo, nome_exibicao, nome_usuario) values ($1, $2, 'pessoal', $3, $4)`, [id, `u_${usuario}`, usuario, usuario]);
  return id;
}

async function conversaComAna(cliente: Client, identidade: string): Promise<string> {
  const [menor, maior] = [identidade, ana].sort();
  const conversa = (await cliente.query<{ id: string }>(`insert into conversas (tipo, chave_direta) values ('direta', $1) returning id`, [`${menor}:${maior}`])).rows[0]?.id ?? "";
  await cliente.query(`insert into participantes_conversa (conversa_id, identidade_id) values ($1, $2), ($1, $3)`, [conversa, identidade, ana]);
  return conversa;
}

/** Um dono com agenda e, se `perfil`, Perfil Profissional (mesmo id da agenda ou outro). Tudo gravado com perfil_id quando há. */
async function dono(cliente: Client, nome: string, perfil: "mesmo-id" | "outro-id" | "sem"): Promise<Dono> {
  const identidade = await pessoa(cliente, `sp_${nome}`);
  const agenda = randomUUID();
  await cliente.query(`insert into agendas (id, identidade_id) values ($1, $2)`, [agenda, identidade]);
  let perfilId: string | null = null;
  if (perfil !== "sem") {
    perfilId = perfil === "mesmo-id" ? agenda : randomUUID();
    await cliente.query(`insert into perfis_profissionais (id, identidade_id) values ($1, $2)`, [perfilId, identidade]);
  }
  const atividade = (await cliente.query<{ id: string }>(`insert into servicos_perfil (perfil_id, agenda_id, servico_id, permite_agendamento) values ($1, $2, $3, true) returning id`, [perfilId, agenda, catalogo])).rows[0]?.id ?? "";
  await cliente.query(`insert into periodos_atendimento (servico_perfil_id, dia_semana, inicio, fim) values ($1, 2, '08:00', '18:00')`, [atividade]);
  const servico = (
    await cliente.query<{ id: string }>(`insert into servicos_oferecidos (perfil_id, agenda_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values ($1, $2, $3, 'Aula', 8000, 60) returning id`, [perfilId, agenda, atividade])
  ).rows[0]?.id ?? "";
  await cliente.query(`insert into configuracoes_agenda (perfil_id, agenda_id, janela_maxima_dias, intervalo_minutos) values ($1, $2, 30, 0)`, [perfilId, agenda]);
  await cliente.query(`insert into bloqueios_agenda (perfil_id, agenda_id, data_inicio, data_fim) values ($1, $2, '2030-04-01', '2030-04-01')`, [perfilId, agenda]);
  return { identidade, agenda, perfil: perfilId, atividade, servico, conversa: await conversaComAna(cliente, identidade) };
}

/** Agendamento com o card (o commit exige os dois). `perfil` = o que se grava (padrão: o do dono). */
async function agendar(de: Dono, inicio: string, perfil: string | null = de.perfil): Promise<string> {
  await banco.query("begin");
  try {
    const id = (
      await banco.query<{ id: string }>(
        `insert into agendamentos (perfil_id, agenda_id, servico_oferecido_id, cliente_identidade_id, inicio, fim, servico_nome, atividade_nome, preco_centavos, duracao_minutos, fuso_horario, id_cliente)
         values ($1, $2, $3, $4, $5, $5::timestamptz + interval '60 minutes', 'Aula', 'Professor', 8000, 60, 'America/Sao_Paulo', $6) returning id`,
        [perfil, de.agenda, de.servico, ana, inicio, randomUUID()],
      )
    ).rows[0]?.id ?? "";
    await banco.query(`insert into mensagens (conversa_id, remetente_identidade_id, id_cliente, tipo, conteudo, agendamento_id) values ($1, $2, $3, 'agendamento', '', $4)`, [de.conversa, ana, randomUUID(), id]);
    await banco.query("commit");
    return id;
  } catch (erro) {
    await banco.query("rollback");
    throw erro;
  }
}

const TABELAS = ["agendas", "perfis_profissionais", "configuracoes_agenda", "bloqueios_agenda", "servicos_perfil", "servicos_oferecidos", "periodos_atendimento", "agendamentos", "historico_agendamento", "mensagens", "notificacoes"];
async function contagens(): Promise<Record<string, number>> {
  const resultado: Record<string, number> = {};
  for (const tabela of TABELAS) resultado[tabela] = Number((await banco.query<{ total: string }>(`select count(*) as total from ${tabela}`)).rows[0]?.total);
  return resultado;
}
const recusa = (constraint: string) => (erro: unknown) => constraintDe(erro) === constraint;

let antes: Record<string, number>;
let daLiaAntes = "";

before(async () => {
  const parcial = await bancos.criar("5c1", ANTES);
  banco = parcial.cliente;
  [catalogo, outroCatalogo] = (await banco.query<{ id: string }>(`select id from servicos_profissionais order by id limit 2`)).rows.map((linha) => linha.id) as [string, string];
  ana = await pessoa(banco, "sp_ana");
  lia = await dono(banco, "lia", "mesmo-id");
  rui = await dono(banco, "rui", "outro-id");
  daLiaAntes = await agendar(lia, as("09:00"));
  await agendar(rui, as("09:00"));
  antes = await contagens();
  await parcial.migrarAte(ESTA);
});

after(() => bancos.apagarTodos());

describe("a 0068 sobre dados de antes", () => {
  it("1 + 2 + 3 + 17 + 21 + 22. nada some; perfil_id dos dados profissionais preservado (A = P e A ≠ P)", async () => {
    assert.deepEqual(await contagens(), antes);
    for (const tabela of ["configuracoes_agenda", "bloqueios_agenda", "servicos_perfil", "servicos_oferecidos", "agendamentos"]) {
      const { rows } = await banco.query<{ sem: number }>(`select count(*) filter (where perfil_id is null)::int as sem from ${tabela}`);
      assert.equal(rows[0]?.sem, 0, tabela);
    }
    const { rows } = await banco.query(`select perfil_id, agenda_id from agendamentos where id = $1`, [daLiaAntes]);
    assert.deepEqual(rows, [{ perfil_id: lia.perfil, agenda_id: lia.agenda }]);
  });

  it("18. a chave da configuração é a agenda; perfil_id é opcional nas cinco tabelas", async () => {
    const chave = await banco.query<{ def: string }>(`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'configuracoes_agenda_pkey'`);
    assert.deepEqual(chave.rows, [{ def: "PRIMARY KEY (agenda_id)" }]);
    const colunas = await banco.query<{ table_name: string; is_nullable: string }>(
      `select table_name, is_nullable from information_schema.columns where column_name = 'perfil_id' and table_name in ('configuracoes_agenda','bloqueios_agenda','servicos_perfil','servicos_oferecidos','agendamentos') order by 1`,
    );
    assert.ok(colunas.rows.every((linha) => linha.is_nullable === "YES"));
    // Fora da agenda (só do Perfil Profissional), continua obrigatório.
    const doPerfil = await banco.query(`select table_name from information_schema.columns where column_name = 'perfil_id' and is_nullable = 'NO' and table_name in ('areas_atuacao','palavras_chave_perfil','bases_profissionais','areas_atuacao_servicos') order by 1`);
    assert.equal(doPerfil.rowCount, 4);
  });
});

describe("AGENDA PURA: identidade + agenda, nenhum Perfil Profissional", () => {
  before(async () => {
    bia = await dono(banco, "bia", "sem");
  });

  it("4 + 5 + 6 + 7 + 8 + 9 + 16. agenda, configuração, bloqueio, atividade (do catálogo), período e serviço — todos sem perfil", async () => {
    const perfis = await banco.query(`select 1 from perfis_profissionais where identidade_id = $1`, [bia.identidade]);
    assert.equal(perfis.rowCount, 0, "zero Perfil Profissional");
    for (const [tabela, coluna] of [["configuracoes_agenda", "agenda_id"], ["bloqueios_agenda", "agenda_id"], ["servicos_perfil", "agenda_id"], ["servicos_oferecidos", "agenda_id"]] as const) {
      const { rows } = await banco.query(`select perfil_id from ${tabela} where ${coluna} = $1`, [bia.agenda]);
      assert.deepEqual(rows, [{ perfil_id: null }], tabela);
    }
    const periodos = await banco.query(`select dia_semana, inicio, fim from periodos_atendimento where servico_perfil_id = $1`, [bia.atividade]);
    assert.deepEqual(periodos.rows, [{ dia_semana: 2, inicio: "08:00:00", fim: "18:00:00" }]);
  });

  it("19. configuração: upsert pela AGENDA (sem perfil) e uma linha só por agenda", async () => {
    await banco.query(`insert into configuracoes_agenda (agenda_id, intervalo_minutos) values ($1, 15) on conflict (agenda_id) do update set intervalo_minutos = excluded.intervalo_minutos`, [bia.agenda]);
    const { rows } = await banco.query(`select intervalo_minutos from configuracoes_agenda where agenda_id = $1`, [bia.agenda]);
    assert.deepEqual(rows, [{ intervalo_minutos: 15 }]);
    await assert.rejects(banco.query(`insert into configuracoes_agenda (agenda_id) values ($1)`, [bia.agenda]), recusa("configuracoes_agenda_pkey"));
  });

  it("10 + 11 + 13. agendamento sem perfil (com card na conversa com a dona da agenda) e o conflito pela agenda (intervalo 15 dela)", async () => {
    await agendar(bia, as("10:00"));
    await assert.rejects(agendar(bia, as("11:10")), (erro) => recusa("agendamentos_sem_conflito")(erro) && (erro as { code?: string }).code === "23P01");
    await agendar(bia, as("11:15"));
    const { rows } = await banco.query<{ perfil_id: string | null }>(`select perfil_id from agendamentos where agenda_id = $1`, [bia.agenda]);
    assert.ok(rows.length === 2 && rows.every((linha) => linha.perfil_id === null));
  });

  it("12. agendas independentes: a Lia no mesmo instante grava", async () => {
    await agendar(lia, as("10:00"));
  });

  it("13. card da agenda pura numa conversa que não é com a dona dela: recusado", async () => {
    const id = (await banco.query<{ id: string }>(`select id from agendamentos where agenda_id = $1 limit 1`, [bia.agenda])).rows[0]?.id;
    await assert.rejects(
      banco.query(`insert into mensagens (conversa_id, remetente_identidade_id, id_cliente, tipo, conteudo, agendamento_id) values ($1, $2, $3, 'agendamento', '', $4)`, [lia.conversa, ana, randomUUID(), id]),
      recusa("mensagens_agendamento_coerente"),
    );
  });
});

describe("integridade com perfil opcional", () => {
  it("15. perfil de OUTRA identidade que não a da agenda: recusado (configuração, bloqueio, atividade)", async () => {
    const cruzada = recusa("agenda_e_perfil_da_mesma_identidade");
    await assert.rejects(banco.query(`update configuracoes_agenda set perfil_id = $1 where agenda_id = $2`, [lia.perfil, bia.agenda]), cruzada);
    await assert.rejects(banco.query(`insert into bloqueios_agenda (perfil_id, agenda_id, data_inicio, data_fim) values ($1, $2, '2031-01-01', '2031-01-01')`, [lia.perfil, bia.agenda]), cruzada);
    await assert.rejects(banco.query(`insert into servicos_perfil (perfil_id, agenda_id, servico_id) values ($1, $2, $3)`, [lia.perfil, bia.agenda, outroCatalogo]), cruzada);
  });

  it("14. o perfil do serviço é o da atividade, e o do agendamento é o do serviço (inclusive nulo)", async () => {
    const igual = recusa("perfil_igual_ao_da_origem");
    // Serviço sem perfil numa atividade COM perfil (Lia), e serviço com perfil numa atividade SEM (Bia).
    await assert.rejects(banco.query(`insert into servicos_oferecidos (perfil_id, agenda_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values (null, $1, $2, 'X', 100, 30)`, [lia.agenda, lia.atividade]), igual);
    await assert.rejects(banco.query(`insert into servicos_oferecidos (perfil_id, agenda_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values ($1, $2, $3, 'X', 100, 30)`, [lia.perfil, bia.agenda, bia.atividade]), igual);
    // Agendamento da agenda pura dizendo ter o perfil da Lia; agendamento da Lia sem o perfil dela.
    await assert.rejects(agendar(bia, as("15:00"), lia.perfil), igual);
    await assert.rejects(agendar(lia, as("15:00"), null), igual);
    // E a agenda continua conferida pela FK composta: serviço de uma agenda, atividade de outra.
    await assert.rejects(banco.query(`insert into servicos_oferecidos (perfil_id, agenda_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values (null, $1, $2, 'X', 100, 30)`, [lia.agenda, bia.atividade]), recusa("servicos_oferecidos_atividade_da_agenda_fk"));
  });

  it("a mesma atividade do catálogo não se repete na agenda (com ou sem perfil)", async () => {
    await assert.rejects(banco.query(`insert into servicos_perfil (agenda_id, servico_id) values ($1, $2)`, [bia.agenda, catalogo]), recusa("servicos_perfil_servico_por_agenda_unico"));
  });

  it("o agendamento não troca de perfil depois de criado (nem de nulo para um perfil)", async () => {
    const id = (await banco.query<{ id: string }>(`select id from agendamentos where agenda_id = $1 limit 1`, [bia.agenda])).rows[0]?.id;
    await assert.rejects(banco.query(`update agendamentos set perfil_id = $1 where id = $2`, [lia.perfil, id]), recusa("agendamentos_alteracao_valida"));
    await assert.rejects(banco.query(`update agendamentos set perfil_id = null where id = $1`, [daLiaAntes]), recusa("agendamentos_alteracao_valida"));
  });
});

describe("migration 0068 em banco vazio", () => {
  it("20. até a 0067 sem nada e então a 0068", async () => {
    const vazio = await bancos.criar("5c1_vazio", ANTES);
    await vazio.migrarAte(ESTA);
    const gatilhos = await vazio.cliente.query(`select count(*)::int as total from pg_trigger where tgname = 'perfil_igual_ao_da_origem'`);
    assert.equal(gatilhos.rows[0]?.total, 2);
  });
});
