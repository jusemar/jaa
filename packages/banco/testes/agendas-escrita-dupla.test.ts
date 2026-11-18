import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { Client } from "pg";
import { constraintDe, criarGerenciadorDeBancos } from "./apoio/migrations-parciais.js";

/*
 * AGENDA OBRIGATÓRIA (migration 0066) — com dados de cada época:
 * - Bia: gravada ANTES da 0065 (a 0065 já lhe deu agenda de mesmo id);
 * - Lia: perfil e filhos gravados ENTRE a 0065 e a 0066 (sem agenda; agenda_id NULL em tudo);
 * - Rui: já tinha AGENDA própria (id A) quando o perfil (id P ≠ A) e os filhos nasceram, NULL também.
 * A 0066 dá agenda à Lia (id do perfil), reutiliza a do Rui (A, não P), preenche tudo pela IDENTIDADE,
 * torna agenda_id obrigatório e passa a conferir o dono e a imutabilidade no agendamento.
 */

const ANTES_DA_0065 = "0064_passo_horarios_agenda";
const A_0065 = "0065_agendas_fundacao";
const ESTA = "0066_agendas_escrita_dupla";
const bancos = criarGerenciadorDeBancos();

type Cenario = { identidade: string; perfil: string; atividade: string; servico: string; agendamento: string; cliente: string };

async function pessoa(cliente: Client, usuario: string): Promise<string> {
  const id = randomUUID();
  await cliente.query(`insert into users (id, name, email) values ($1, $2, $3)`, [`u_${usuario}`, usuario, `${usuario}@teste.local`]);
  await cliente.query(`insert into identidades (id, usuario_id, tipo, nome_exibicao, nome_usuario) values ($1, $2, 'pessoal', $3, $4)`, [id, `u_${usuario}`, usuario, usuario]);
  return id;
}

/** Um profissional completo, gravado SEM agenda_id (como o servidor gravava antes da escrita dupla). */
async function cenario(cliente: Client, nome: string, { agendaAntes }: { agendaAntes?: string } = {}): Promise<Cenario> {
  await cliente.query("begin");
  const identidade = await pessoa(cliente, `ed_${nome}`);
  const clienteId = await pessoa(cliente, `ed_${nome}_cli`);
  if (agendaAntes) await cliente.query(`insert into agendas (id, identidade_id, fuso_horario) values ($1, $2, 'America/Manaus')`, [agendaAntes, identidade]);
  const catalogo = (await cliente.query<{ id: string }>(`select id from servicos_profissionais order by id limit 1`)).rows[0]?.id;
  assert.ok(catalogo, "catálogo semeado pelas migrations");
  const perfil = (await cliente.query<{ id: string }>(`insert into perfis_profissionais (identidade_id) values ($1) returning id`, [identidade])).rows[0]?.id ?? "";
  const atividade = (await cliente.query<{ id: string }>(`insert into servicos_perfil (perfil_id, servico_id, permite_agendamento) values ($1, $2, true) returning id`, [perfil, catalogo])).rows[0]?.id ?? "";
  const servico = (
    await cliente.query<{ id: string }>(`insert into servicos_oferecidos (perfil_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values ($1, $2, 'Corte', 4000, 60) returning id`, [perfil, atividade])
  ).rows[0]?.id ?? "";
  await cliente.query(`insert into configuracoes_agenda (perfil_id) values ($1)`, [perfil]);
  await cliente.query(`insert into bloqueios_agenda (perfil_id, data_inicio, data_fim) values ($1, '2030-01-01', '2030-01-01')`, [perfil]);
  const agendamento = (
    await cliente.query<{ id: string }>(
      `insert into agendamentos (perfil_id, servico_oferecido_id, cliente_identidade_id, inicio, fim, servico_nome, atividade_nome, preco_centavos, duracao_minutos, fuso_horario, id_cliente)
       values ($1, $2, $3, '2030-03-05T13:00:00Z', '2030-03-05T14:00:00Z', 'Corte', 'Cabeleireiro', 4000, 60, 'America/Sao_Paulo', $4) returning id`,
      [perfil, servico, clienteId, randomUUID()],
    )
  ).rows[0]?.id ?? "";
  const [menor, maior] = [identidade, clienteId].sort();
  const conversa = (await cliente.query<{ id: string }>(`insert into conversas (tipo, chave_direta) values ('direta', $1) returning id`, [`${menor}:${maior}`])).rows[0]?.id;
  await cliente.query(`insert into participantes_conversa (conversa_id, identidade_id) values ($1, $2), ($1, $3)`, [conversa, identidade, clienteId]);
  await cliente.query(`insert into mensagens (conversa_id, remetente_identidade_id, id_cliente, tipo, conteudo, agendamento_id) values ($1, $2, $3, 'agendamento', '', $4)`, [conversa, clienteId, randomUUID(), agendamento]);
  await cliente.query(`insert into historico_agendamento (agendamento_id, evento, autor_identidade_id, autor_papel) values ($1, 'confirmado', $2, 'cliente')`, [agendamento, clienteId]);
  await cliente.query("commit");
  return { identidade, perfil, atividade, servico, agendamento, cliente: clienteId };
}

const FILHAS = ["configuracoes_agenda", "bloqueios_agenda", "servicos_perfil", "servicos_oferecidos", "agendamentos"] as const;
const CONTADAS = ["perfis_profissionais", ...FILHAS, "periodos_atendimento", "historico_agendamento", "mensagens", "notificacoes"];

async function contagens(cliente: Client): Promise<Record<string, number>> {
  const resultado: Record<string, number> = {};
  // Nomes fixos das listas acima: seguros na consulta.
  for (const tabela of CONTADAS) resultado[tabela] = Number((await cliente.query<{ total: string }>(`select count(*) as total from ${tabela}`)).rows[0]?.total);
  return resultado;
}

/** agenda_id de cada filha do perfil (todas as linhas dele). */
async function agendasDosFilhos(cliente: Client, perfil: string): Promise<Record<string, string[]>> {
  const resultado: Record<string, string[]> = {};
  for (const tabela of FILHAS) resultado[tabela] = (await cliente.query<{ agenda_id: string | null }>(`select agenda_id from ${tabela} where perfil_id = $1`, [perfil])).rows.map((linha) => linha.agenda_id ?? "NULL");
  return resultado;
}
const todasIguais = (agenda: string) => Object.fromEntries(FILHAS.map((tabela) => [tabela, [agenda]]));

let banco: Client;
let bia: Cenario;
let lia: Cenario;
let rui: Cenario;
const agendaDoRui = randomUUID();
let antes: Record<string, number>;

before(async () => {
  const parcial = await bancos.criar("5b1_dados", ANTES_DA_0065);
  banco = parcial.cliente;
  bia = await cenario(banco, "bia");
  await parcial.migrarAte(A_0065);
  lia = await cenario(banco, "lia");
  rui = await cenario(banco, "rui", { agendaAntes: agendaDoRui });
  assert.deepEqual(await agendasDosFilhos(banco, lia.perfil), Object.fromEntries(FILHAS.map((tabela) => [tabela, ["NULL"]])), "o que nasceu entre a 0065 e a 0066 está sem agenda");
  antes = await contagens(banco);
  await parcial.migrarAte(ESTA);
});

after(() => bancos.apagarTodos());

describe("migration 0066 com dados de cada época", () => {
  it("15. nada some, e o que veio da 0065 (Bia) continua igual: agenda de mesmo id", async () => {
    assert.deepEqual(await contagens(banco), antes);
    assert.deepEqual(await agendasDosFilhos(banco, bia.perfil), todasIguais(bia.perfil));
  });

  it("13 + 1 + 2. perfil criado entre as duas sem agenda: ganha a agenda com o id DELE, e os filhos são preenchidos", async () => {
    const { rows } = await banco.query(`select id, identidade_id, fuso_horario, ativa from agendas where identidade_id = $1`, [lia.identidade]);
    assert.deepEqual(rows, [{ id: lia.perfil, identidade_id: lia.identidade, fuso_horario: "America/Sao_Paulo", ativa: true }]);
    assert.deepEqual(await agendasDosFilhos(banco, lia.perfil), todasIguais(lia.perfil));
  });

  it("3 + 4. identidade que JÁ tinha agenda (A ≠ P): reutiliza A, sem segunda agenda e sem mexer no fuso dela", async () => {
    assert.notEqual(agendaDoRui, rui.perfil);
    const { rows } = await banco.query(`select id, fuso_horario from agendas where identidade_id = $1`, [rui.identidade]);
    assert.deepEqual(rows, [{ id: agendaDoRui, fuso_horario: "America/Manaus" }]);
    assert.deepEqual(await agendasDosFilhos(banco, rui.perfil), todasIguais(agendaDoRui));
    const perfil = await banco.query(`select perfil_id from agendamentos where id = $1`, [rui.agendamento]);
    assert.deepEqual(perfil.rows, [{ perfil_id: rui.perfil }], "perfil_id continua o do perfil");
  });

  it("nenhum NULL, nenhum órfão, nenhum dono trocado, uma agenda por identidade", async () => {
    for (const tabela of FILHAS) {
      const { rows } = await banco.query<{ ruins: string }>(
        `select count(*) as ruins from ${tabela} filho
         where not exists (select 1 from agendas agenda join perfis_profissionais perfil on perfil.identidade_id = agenda.identidade_id
                           where agenda.id = filho.agenda_id and perfil.id = filho.perfil_id)`,
      );
      assert.equal(rows[0]?.ruins, "0", tabela);
    }
    const nulaveis = await banco.query(`select table_name from information_schema.columns where column_name = 'agenda_id' and table_schema = 'public' and is_nullable = 'YES'`);
    assert.equal(nulaveis.rowCount, 0, "agenda_id obrigatório nas cinco");
    const duplicadas = await banco.query(`select identidade_id from agendas group by 1 having count(*) > 1`);
    assert.equal(duplicadas.rowCount, 0);
  });
});

describe("as regras depois da 0066", () => {
  it("agenda_id ausente é recusado (obrigatório)", async () => {
    await assert.rejects(banco.query(`insert into bloqueios_agenda (perfil_id, data_inicio, data_fim) values ($1, '2031-01-01', '2031-01-01')`, [lia.perfil]), (erro) => (erro as { code?: string }).code === "23502");
  });

  it("10. agenda inexistente é recusada", async () => {
    await assert.rejects(banco.query(`insert into bloqueios_agenda (perfil_id, agenda_id, data_inicio, data_fim) values ($1, $2, '2031-01-01', '2031-01-01')`, [lia.perfil, randomUUID()]), (erro) =>
      ["bloqueios_agenda_agenda_id_agendas_id_fk", "agenda_e_perfil_da_mesma_identidade"].includes(constraintDe(erro) ?? ""),
    );
  });

  it("agenda de OUTRA identidade que não a do perfil é recusada (configuração, bloqueio, atividade)", async () => {
    const cruzada = "agenda_e_perfil_da_mesma_identidade";
    await assert.rejects(banco.query(`insert into bloqueios_agenda (perfil_id, agenda_id, data_inicio, data_fim) values ($1, $2, '2031-01-01', '2031-01-01')`, [lia.perfil, agendaDoRui]), (erro) => constraintDe(erro) === cruzada);
    await assert.rejects(banco.query(`update configuracoes_agenda set agenda_id = $1 where perfil_id = $2`, [agendaDoRui, lia.perfil]), (erro) => constraintDe(erro) === cruzada);
    const catalogo = (await banco.query<{ id: string }>(`select id from servicos_profissionais order by id offset 1 limit 1`)).rows[0]?.id;
    await assert.rejects(banco.query(`insert into servicos_perfil (perfil_id, servico_id, agenda_id) values ($1, $2, $3)`, [lia.perfil, catalogo, agendaDoRui]), (erro) => constraintDe(erro) === cruzada);
    // A agenda certa é aceita — mesmo com id diferente do perfil (Rui).
    await banco.query(`insert into bloqueios_agenda (perfil_id, agenda_id, data_inicio, data_fim) values ($1, $2, '2031-01-01', '2031-01-01')`, [rui.perfil, agendaDoRui]);
  });

  it("11. serviço e agendamento de outra agenda que não a da atividade/serviço: recusados", async () => {
    await assert.rejects(
      banco.query(`insert into servicos_oferecidos (perfil_id, servico_perfil_id, agenda_id, nome, preco_centavos, duracao_minutos) values ($1, $2, $3, 'Barba', 3000, 30)`, [lia.perfil, lia.atividade, agendaDoRui]),
      (erro) => constraintDe(erro) === "servicos_oferecidos_atividade_da_agenda_fk",
    );
    await assert.rejects(
      banco.query(
        `insert into agendamentos (perfil_id, agenda_id, servico_oferecido_id, cliente_identidade_id, inicio, fim, servico_nome, atividade_nome, preco_centavos, duracao_minutos, fuso_horario, id_cliente)
         values ($1, $2, $3, $4, '2031-03-05T13:00:00Z', '2031-03-05T14:00:00Z', 'Corte', 'Cabeleireiro', 4000, 60, 'America/Sao_Paulo', $5)`,
        [lia.perfil, agendaDoRui, lia.servico, lia.cliente, randomUUID()],
      ),
      (erro) => constraintDe(erro) === "agendamentos_servico_da_agenda_fk",
    );
  });

  it("12. o agendamento não muda de agenda; reagendar (horário) e cancelar continuam valendo", async () => {
    await assert.rejects(banco.query(`update agendamentos set agenda_id = $1 where id = $2`, [agendaDoRui, lia.agendamento]), (erro) => constraintDe(erro) === "agendamentos_alteracao_valida");
    await banco.query(`update agendamentos set inicio = '2030-03-05T15:00:00Z', fim = '2030-03-05T16:00:00Z' where id = $1`, [lia.agendamento]);
    await banco.query(`update agendamentos set status = 'cancelado', cancelado_em = now(), cancelado_por = 'cliente' where id = $1`, [lia.agendamento]);
    const { rows } = await banco.query(`select status, agenda_id from agendamentos where id = $1`, [lia.agendamento]);
    assert.deepEqual(rows, [{ status: "cancelado", agenda_id: lia.perfil }]);
  });
});

describe("a 0066 não escolhe por conta própria", () => {
  it("agenda_id de OUTRA identidade gravado antes dela: a migration falha (nada é 'consertado' no escuro)", async () => {
    const parcial = await bancos.criar("5b1_ruim", A_0065);
    const x = await cenario(parcial.cliente, "x");
    const y = await cenario(parcial.cliente, "y", { agendaAntes: randomUUID() });
    const agendaY = (await parcial.cliente.query<{ id: string }>(`select id from agendas where identidade_id = $1`, [y.identidade])).rows[0]?.id;
    // Sem as regras da 0066, nada impede: o bloqueio do X aponta para a agenda do Y.
    await parcial.cliente.query(`update bloqueios_agenda set agenda_id = $1 where perfil_id = $2`, [agendaY, x.perfil]);
    await assert.rejects(parcial.migrarAte(ESTA), (erro: { cause?: { message?: string } }) => /Agenda inconsistente em bloqueios_agenda/.test(erro.cause?.message ?? ""));
    // A transação da migration desfez tudo: continua na 0065.
    const nulos = await parcial.cliente.query(`select count(*)::int as total from servicos_perfil where agenda_id is null`);
    assert.equal(nulos.rows[0]?.total, 2);
  });
});

describe("migration 0066 em banco vazio", () => {
  it("14. de 0064 até a 0066 sem nada", async () => {
    const vazio = await bancos.criar("5b1_vazio", ANTES_DA_0065);
    await vazio.migrarAte(ESTA);
    assert.equal((await vazio.cliente.query(`select count(*)::int as total from agendas`)).rows[0]?.total, 0);
    const gatilhos = await vazio.cliente.query(`select count(*)::int as total from pg_trigger where tgname = 'agenda_e_perfil_da_mesma_identidade'`);
    assert.equal(gatilhos.rows[0]?.total, 3);
  });
});
