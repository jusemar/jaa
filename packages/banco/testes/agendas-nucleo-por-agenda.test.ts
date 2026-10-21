import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { Client } from "pg";
import { constraintDe, criarGerenciadorDeBancos, type BancoParcial } from "./apoio/migrations-parciais.js";

/*
 * NÚCLEO DA AGENDA PELA AGENDA (migration 0067): o conflito de horário (trigger + trava) e o card na
 * conversa decidem pela AGENDA, não pelo Perfil Profissional. No banco, com conexões de verdade:
 * - Lia: agenda = perfil (o caso de hoje); Rui: agenda A ≠ perfil P, com intervalo de 30 min na
 *   configuração DA AGENDA; Ana é cliente dos dois.
 * O cenário é gravado na 0066 e só então a 0067 é aplicada (os dados não mudam).
 */

const ANTES = "0066_agendas_escrita_dupla";
const ESTA = "0067_agenda_conflito_card_por_agenda";
const bancos = criarGerenciadorDeBancos();

type Prestador = { identidade: string; perfil: string; agenda: string; servico: string; conversa: string };
let parcial: BancoParcial;
let banco: Client;
let ana = "";
let lia: Prestador;
let rui: Prestador;
const DIA = "2030-03-05";
const as = (hora: string) => `${DIA}T${hora}:00Z`;

async function pessoa(cliente: Client, usuario: string): Promise<string> {
  const id = randomUUID();
  await cliente.query(`insert into users (id, name, email) values ($1, $2, $3)`, [`u_${usuario}`, usuario, `${usuario}@teste.local`]);
  await cliente.query(`insert into identidades (id, usuario_id, tipo, nome_exibicao, nome_usuario) values ($1, $2, 'pessoal', $3, $4)`, [id, `u_${usuario}`, usuario, usuario]);
  return id;
}

async function conversaDireta(cliente: Client, a: string, b: string): Promise<string> {
  const [menor, maior] = [a, b].sort();
  const conversa = (await cliente.query<{ id: string }>(`insert into conversas (tipo, chave_direta) values ('direta', $1) returning id`, [`${menor}:${maior}`])).rows[0]?.id ?? "";
  await cliente.query(`insert into participantes_conversa (conversa_id, identidade_id) values ($1, $2), ($1, $3)`, [conversa, a, b]);
  return conversa;
}

/** Um prestador: agenda (com o id do perfil ou outro), perfil, atividade, serviço de 60 min e a conversa com a Ana. */
async function prestador(cliente: Client, nome: string, { mesmoId, intervalo }: { mesmoId: boolean; intervalo?: number }): Promise<Prestador> {
  const identidade = await pessoa(cliente, `nu_${nome}`);
  const perfil = randomUUID();
  const agenda = mesmoId ? perfil : randomUUID();
  await cliente.query(`insert into agendas (id, identidade_id) values ($1, $2)`, [agenda, identidade]);
  await cliente.query(`insert into perfis_profissionais (id, identidade_id) values ($1, $2)`, [perfil, identidade]);
  const catalogo = (await cliente.query<{ id: string }>(`select id from servicos_profissionais order by id limit 1`)).rows[0]?.id;
  const atividade = (await cliente.query<{ id: string }>(`insert into servicos_perfil (perfil_id, agenda_id, servico_id, permite_agendamento) values ($1, $2, $3, true) returning id`, [perfil, agenda, catalogo])).rows[0]?.id;
  const servico = (
    await cliente.query<{ id: string }>(`insert into servicos_oferecidos (perfil_id, agenda_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values ($1, $2, $3, 'Corte', 4000, 60) returning id`, [perfil, agenda, atividade])
  ).rows[0]?.id ?? "";
  if (intervalo !== undefined) await cliente.query(`insert into configuracoes_agenda (perfil_id, agenda_id, intervalo_minutos) values ($1, $2, $3)`, [perfil, agenda, intervalo]);
  return { identidade, perfil, agenda, servico, conversa: await conversaDireta(cliente, identidade, ana) };
}

/** Grava um agendamento com o card (o banco exige os dois no commit), numa transação da conexão dada. */
async function agendar(cliente: Client, de: Prestador, inicio: string, { manterAberta = false } = {}): Promise<string> {
  await cliente.query("begin");
  try {
    const id = (
      await cliente.query<{ id: string }>(
        `insert into agendamentos (perfil_id, agenda_id, servico_oferecido_id, cliente_identidade_id, inicio, fim, servico_nome, atividade_nome, preco_centavos, duracao_minutos, fuso_horario, id_cliente)
         values ($1, $2, $3, $4, $5, $5::timestamptz + interval '60 minutes', 'Corte', 'Cabeleireiro', 4000, 60, 'America/Sao_Paulo', $6) returning id`,
        [de.perfil, de.agenda, de.servico, ana, inicio, randomUUID()],
      )
    ).rows[0]?.id ?? "";
    await cliente.query(`insert into mensagens (conversa_id, remetente_identidade_id, id_cliente, tipo, conteudo, agendamento_id) values ($1, $2, $3, 'agendamento', '', $4)`, [de.conversa, ana, randomUUID(), id]);
    if (!manterAberta) await cliente.query("commit");
    return id;
  } catch (erro) {
    await cliente.query("rollback");
    throw erro;
  }
}

/** Mais uma conexão ao mesmo banco (para concorrência de verdade). */
async function outraConexao(): Promise<Client> {
  const cliente = new Client({ connectionString: parcial.url });
  await cliente.connect();
  return cliente;
}

/*
 * `promessa` ainda está esperando depois de `ms`? Uma trava a seguraria até o commit (para sempre, aqui),
 * então para "NÃO espera" usamos uma janela folgada (a suíte roda em paralelo e pode estar lenta) e para
 * "espera", a curta.
 */
const FOLGA_SEM_TRAVA_MS = 5_000;
async function aindaEsperando(promessa: Promise<unknown>, ms = 400): Promise<boolean> {
  return Promise.race([promessa.then(() => false, () => false), new Promise<boolean>((resolve) => setTimeout(() => resolve(true), ms))]);
}

const TABELAS = ["agendas", "perfis_profissionais", "configuracoes_agenda", "servicos_perfil", "servicos_oferecidos", "bloqueios_agenda", "agendamentos", "historico_agendamento", "mensagens", "notificacoes"];
async function contagens(): Promise<Record<string, number>> {
  const resultado: Record<string, number> = {};
  for (const tabela of TABELAS) resultado[tabela] = Number((await banco.query<{ total: string }>(`select count(*) as total from ${tabela}`)).rows[0]?.total);
  return resultado;
}

let antes: Record<string, number>;
let jaMarcadoNaLia = "";

before(async () => {
  parcial = await bancos.criar("5b2b", ANTES);
  banco = parcial.cliente;
  ana = await pessoa(banco, "nu_ana");
  lia = await prestador(banco, "lia", { mesmoId: true });
  rui = await prestador(banco, "rui", { mesmoId: false, intervalo: 30 });
  // Um agendamento de ANTES da 0067 (tem de continuar íntegro).
  jaMarcadoNaLia = await agendar(banco, lia, as("09:00"));
  antes = await contagens();
  await parcial.migrarAte(ESTA);
});

after(() => bancos.apagarTodos());

describe("a migration 0067", () => {
  it("não mexe em dado nenhum", async () => {
    assert.deepEqual(await contagens(), antes);
    const { rows } = await banco.query(`select agenda_id, perfil_id from agendamentos where id = $1`, [jaMarcadoNaLia]);
    assert.deepEqual(rows, [{ agenda_id: lia.agenda, perfil_id: lia.perfil }]);
  });

  it("definições REAIS no banco: conflito e card pela agenda, sem perfis_profissionais", async () => {
    const funcao = async (nome: string) => (await banco.query<{ def: string }>(`select pg_get_functiondef($1::regproc) as def`, [`public.${nome}`])).rows[0]?.def ?? "";
    const conflito = await funcao("agendamentos_sem_conflito");
    assert.match(conflito, /FROM public\.agendas WHERE id = NEW\.agenda_id FOR UPDATE/);
    assert.match(conflito, /c\.agenda_id = NEW\.agenda_id/);
    assert.match(conflito, /a\.agenda_id = NEW\.agenda_id/);
    assert.doesNotMatch(conflito, /perfil/);
    const card = await funcao("mensagens_agendamento_coerente");
    assert.match(card, /JOIN public\.agendas agenda ON agenda\.id = agendamento\.agenda_id/);
    assert.doesNotMatch(card, /perfis_profissionais|perfil_id/);
    const gatilho = (await banco.query<{ def: string }>(`select pg_get_triggerdef(oid) as def from pg_trigger where tgname = 'agendamentos_sem_conflito'`)).rows[0]?.def ?? "";
    assert.match(gatilho, /BEFORE INSERT OR UPDATE OF inicio, fim, agenda_id, status ON public\.agendamentos FOR EACH ROW EXECUTE FUNCTION agendamentos_sem_conflito\(\)/);
  });
});

describe("conflito pela agenda", () => {
  it("1 + 10. mesma agenda e horários que se cruzam: conflito, com o MESMO erro de antes", async () => {
    await assert.rejects(agendar(banco, lia, as("09:30")), (erro) => constraintDe(erro) === "agendamentos_sem_conflito" && (erro as { code?: string }).code === "23P01");
  });

  it("2. agendas diferentes no mesmo instante: permitido", async () => {
    await agendar(banco, rui, as("09:00"));
  });

  it("3 + 4. Rui (A ≠ P): o intervalo de 30 min é o da configuração DA AGENDA", async () => {
    // 09:00–10:00 + 30 → 10:15 cruza; 10:30 já pode.
    await assert.rejects(agendar(banco, rui, as("10:15")), (erro) => constraintDe(erro) === "agendamentos_sem_conflito");
    await agendar(banco, rui, as("10:30"));
  });

  it("6 + 7. reagendar não conflita consigo mesmo; cancelado não ocupa", async () => {
    const id = await agendar(banco, lia, as("14:00"));
    await banco.query(`update agendamentos set inicio = $1, fim = $1::timestamptz + interval '60 minutes' where id = $2`, [as("14:30"), id]);
    await banco.query(`update agendamentos set status = 'cancelado', cancelado_em = now(), cancelado_por = 'cliente' where id = $1`, [id]);
    await agendar(banco, lia, as("14:30"));
  });
});

describe("concorrência real (duas conexões)", () => {
  it("8. mesma agenda, mesmo horário, ao mesmo tempo: uma grava, a outra cai no conflito", async () => {
    const [c1, c2] = await Promise.all([outraConexao(), outraConexao()]);
    try {
      const resultados = await Promise.allSettled([agendar(c1, rui, as("16:00")), agendar(c2, rui, as("16:00"))]);
      assert.deepEqual(resultados.map((resultado) => resultado.status).sort(), ["fulfilled", "rejected"]);
      const recusa = resultados.find((resultado) => resultado.status === "rejected");
      assert.equal(constraintDe(recusa?.status === "rejected" ? recusa.reason : null), "agendamentos_sem_conflito");
      const { rows } = await banco.query(`select count(*)::int as total from agendamentos where agenda_id = $1 and inicio = $2`, [rui.agenda, as("16:00")]);
      assert.equal(rows[0]?.total, 1, "nunca dois");
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
  });

  it("9. agendas diferentes não se esperam: com a Lia em transação aberta, o Rui grava na hora", async () => {
    const [c1, c2] = await Promise.all([outraConexao(), outraConexao()]);
    try {
      await agendar(c1, lia, as("18:00"), { manterAberta: true });
      const doRui = agendar(c2, rui, as("18:00"));
      assert.equal(await aindaEsperando(doRui, FOLGA_SEM_TRAVA_MS), false);
      await doRui;
      await c1.query("commit");
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
  });

  it("9. a mesma agenda espera: com o Rui em transação aberta, outro agendamento do Rui fica na fila", async () => {
    const [c1, c2] = await Promise.all([outraConexao(), outraConexao()]);
    try {
      await agendar(c1, rui, as("20:00"), { manterAberta: true });
      const outro = agendar(c2, rui, as("22:00"));
      assert.equal(await aindaEsperando(outro), true, "trava da agenda");
      await c1.query("commit");
      await outro;
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
  });

  /*
   * Quem segura usa FOR NO KEY UPDATE: não atrapalha a conferência das FKs (que só pede KEY SHARE), mas
   * colide com o FOR UPDATE que o trigger de conflito pede. Assim o que se mede é SÓ a trava do conflito:
   * pelo perfil (como antes da 0067) o Rui esperaria; pela agenda, não.
   */
  it("C. a trava é a da AGENDA (A), não a do perfil (P): segurar P não atrasa; segurar A atrasa", async () => {
    const [c1, c2] = await Promise.all([outraConexao(), outraConexao()]);
    try {
      await c1.query("begin");
      await c1.query(`select 1 from perfis_profissionais where id = $1 for no key update`, [rui.perfil]);
      const livre = agendar(c2, rui, as("06:00"));
      assert.equal(await aindaEsperando(livre, FOLGA_SEM_TRAVA_MS), false, "o perfil travado não segura a agenda");
      await livre;
      await c1.query("rollback");

      await c1.query("begin");
      await c1.query(`select 1 from agendas where id = $1 for no key update`, [rui.agenda]);
      const preso = agendar(c2, rui, as("04:00"));
      assert.equal(await aindaEsperando(preso), true, "a agenda travada segura");
      await c1.query("rollback");
      await preso;
    } finally {
      await Promise.all([c1.end(), c2.end()]);
    }
  });
});

describe("card na conversa pela agenda", () => {
  async function card(conversa: string, remetente: string, agendamento: string) {
    await banco.query(`insert into mensagens (conversa_id, remetente_identidade_id, id_cliente, tipo, conteudo, agendamento_id) values ($1, $2, $3, 'agendamento', '', $4)`, [conversa, remetente, randomUUID(), agendamento]);
  }

  it("11 + 12 + 17. aceito na conversa cliente ↔ dono da AGENDA, tanto com A = P (Lia) quanto com A ≠ P (Rui)", async () => {
    // agendar() já grava o card de cada um (o commit exige); os dois existem na conversa certa.
    const { rows } = await banco.query<{ conversa_id: string }>(
      `select m.conversa_id from mensagens m join agendamentos a on a.id = m.agendamento_id where a.agenda_id = $1 order by m.id limit 1`,
      [rui.agenda],
    );
    assert.equal(rows[0]?.conversa_id, rui.conversa);
  });

  it("13. conversa com cliente errado: recusado", async () => {
    const beto = await pessoa(banco, "nu_beto");
    const errada = await conversaDireta(banco, rui.identidade, beto);
    const id = (await banco.query<{ id: string }>(`select id from agendamentos where agenda_id = $1 limit 1`, [rui.agenda])).rows[0]?.id ?? "";
    await assert.rejects(card(errada, rui.identidade, id), (erro) => constraintDe(erro) === "mensagens_agendamento_coerente");
  });

  it("14. conversa com o prestador errado (a Lia no lugar do Rui): recusado", async () => {
    const id = (await banco.query<{ id: string }>(`select id from agendamentos where agenda_id = $1 limit 1`, [rui.agenda])).rows[0]?.id ?? "";
    await assert.rejects(card(lia.conversa, ana, id), (erro) => constraintDe(erro) === "mensagens_agendamento_coerente");
  });

  it("15. agendamento inexistente: recusado", async () => {
    await assert.rejects(card(rui.conversa, ana, randomUUID()), (erro) => constraintDe(erro) === "mensagens_agendamento_coerente");
  });

  it("16. segundo card do mesmo agendamento: recusado como antes (um card por agendamento)", async () => {
    await assert.rejects(card(lia.conversa, ana, jaMarcadoNaLia), (erro) => constraintDe(erro) === "mensagens_agendamento_unico");
  });
});
