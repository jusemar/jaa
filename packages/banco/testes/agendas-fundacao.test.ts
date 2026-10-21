import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { PREFIXO_BANCO_TESTE, exigirBancoDeTeste } from "../src/banco-de-teste.js";

/*
 * AGENDA COMO ENTIDADE (migration 0065) — a MIGRAÇÃO em si, com dados de antes dela. Dois bancos
 * descartáveis próprios (prefixo de teste, só no PostgreSQL local do banco de teste):
 * - "com dados": migrations até a 0064, um cenário real gravado (perfis, atividades, serviços,
 *   grade, configuração, bloqueio, agendamento com card e histórico), e AÍ a 0065;
 * - "vazio": até a 0064 e a 0065 sem nada.
 * Prova que cada perfil ganhou a agenda de MESMO id, identidade e fuso; que os filhos ganharam
 * agenda_id = perfil_id sem perder nada; e que as constraints novas valem.
 */

const PASTA_MIGRATIONS = resolve(import.meta.dirname, "../drizzle");
const ULTIMA_ANTES = "0064_passo_horarios_agenda";
const urlTeste = new URL(exigirBancoDeTeste());

type Entrada = { idx: number; tag: string };
// Cópia da pasta de migrations que para na 0064 (o mesmo formato que o drizzle lê).
function pastaAte(tag: string): string {
  const pasta = mkdtempSync(join(tmpdir(), "jaa-migrations-"));
  cpSync(PASTA_MIGRATIONS, pasta, { recursive: true });
  const jornal = JSON.parse(readFileSync(join(pasta, "meta/_journal.json"), "utf8")) as { entries: Entrada[] };
  const limite = jornal.entries.findIndex((entrada) => entrada.tag === tag);
  assert.ok(limite >= 0, `migration ${tag} não encontrada`);
  jornal.entries = jornal.entries.slice(0, limite + 1);
  writeFileSync(join(pasta, "meta/_journal.json"), JSON.stringify(jornal));
  return pasta;
}

async function comServidor<T>(executar: (cliente: Client) => Promise<T>): Promise<T> {
  const cliente = new Client({ connectionString: urlTeste.toString() });
  await cliente.connect();
  try {
    return await executar(cliente);
  } finally {
    await cliente.end();
  }
}

/** Um banco novo com as migrations até `tag` (ou todas); devolve um cliente conectado a ele. */
async function criarBanco(nome: string, tag?: string): Promise<{ cliente: Client; migrarTudo: () => Promise<void> }> {
  await comServidor((cliente) => cliente.query(`create database "${nome}"`));
  const url = new URL(urlTeste);
  url.pathname = `/${nome}`;
  const migrarAte = async (pasta: string) => {
    const conexao = new Client({ connectionString: url.toString() });
    await conexao.connect();
    try {
      await migrate(drizzle(conexao), { migrationsFolder: pasta });
    } finally {
      await conexao.end();
    }
  };
  const parcial = tag ? pastaAte(tag) : PASTA_MIGRATIONS;
  try {
    await migrarAte(parcial);
  } finally {
    if (tag) rmSync(parcial, { recursive: true, force: true });
  }
  const cliente = new Client({ connectionString: url.toString() });
  await cliente.connect();
  return { cliente, migrarTudo: () => migrarAte(PASTA_MIGRATIONS) };
}

const bancos: string[] = [];
const clientes: Client[] = [];
const novoNome = (sufixo: string) => {
  // Identificador gerado aqui (prefixo + dígitos + sufixo fixo): seguro no DDL.
  const nome = `${PREFIXO_BANCO_TESTE}${Date.now()}_${process.pid}_${sufixo}`;
  bancos.push(nome);
  return nome;
};

function constraintDe(erro: unknown): string | undefined {
  const atual = erro as { constraint?: string } | null;
  return atual?.constraint;
}

// O cenário de ANTES da 0065, gravado como o domínio grava (uma transação, card junto do agendamento).
const ids = {
  lia: randomUUID(),
  rui: randomUUID(),
  ana: randomUUID(),
  semPerfil: randomUUID(),
  perfilLia: "",
  perfilRui: "",
  atividadeLia: "",
  atividadeRui: "",
  servicoLia: "",
  agendamento: "",
};

async function semear(cliente: Client) {
  await cliente.query("begin");
  const pessoa = async (id: string, usuario: string) => {
    const conta = `u_${usuario}`;
    await cliente.query(`insert into users (id, name, email) values ($1, $2, $3)`, [conta, usuario, `${usuario}@teste.local`]);
    await cliente.query(`insert into identidades (id, usuario_id, tipo, nome_exibicao, nome_usuario) values ($1, $2, 'pessoal', $3, $4)`, [id, conta, usuario, usuario]);
  };
  await pessoa(ids.lia, "fa_lia");
  await pessoa(ids.rui, "fa_rui");
  await pessoa(ids.ana, "fa_ana");
  await pessoa(ids.semPerfil, "fa_sem");
  const umServico = async (): Promise<string> => {
    const existente = await cliente.query<{ id: string }>(`select id from servicos_profissionais order by id limit 1`);
    if (existente.rows[0]) return existente.rows[0].id;
    const categoria = await cliente.query<{ id: string }>(`insert into categorias_profissionais (slug, nome) values ('teste', 'Teste') returning id`);
    return (await cliente.query<{ id: string }>(`insert into servicos_profissionais (categoria_id, slug, nome) values ($1, 'teste', 'Teste') returning id`, [categoria.rows[0]?.id])).rows[0]?.id ?? "";
  };
  const catalogo = await umServico();
  const perfil = async (identidade: string, fuso: string) =>
    (await cliente.query<{ id: string }>(`insert into perfis_profissionais (identidade_id, fuso_horario) values ($1, $2) returning id`, [identidade, fuso])).rows[0]?.id ?? "";
  ids.perfilLia = await perfil(ids.lia, "America/Sao_Paulo");
  ids.perfilRui = await perfil(ids.rui, "America/Manaus");
  const atividade = async (perfilId: string) =>
    (await cliente.query<{ id: string }>(`insert into servicos_perfil (perfil_id, servico_id, permite_agendamento) values ($1, $2, true) returning id`, [perfilId, catalogo])).rows[0]?.id ?? "";
  ids.atividadeLia = await atividade(ids.perfilLia);
  ids.atividadeRui = await atividade(ids.perfilRui);
  ids.servicoLia = (
    await cliente.query<{ id: string }>(`insert into servicos_oferecidos (perfil_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values ($1, $2, 'Corte', 4000, 60) returning id`, [ids.perfilLia, ids.atividadeLia])
  ).rows[0]?.id ?? "";
  await cliente.query(`insert into servicos_oferecidos (perfil_id, servico_perfil_id, nome, preco_centavos, duracao_minutos) values ($1, $2, 'Barba', 3000, 30)`, [ids.perfilRui, ids.atividadeRui]);
  await cliente.query(`insert into periodos_atendimento (servico_perfil_id, dia_semana, inicio, fim) values ($1, 2, '08:00', '18:00')`, [ids.atividadeLia]);
  await cliente.query(`insert into configuracoes_agenda (perfil_id, janela_maxima_dias) values ($1, 7)`, [ids.perfilLia]);
  await cliente.query(`insert into bloqueios_agenda (perfil_id, data_inicio, data_fim) values ($1, '2030-01-01', '2030-01-02')`, [ids.perfilLia]);
  const inicio = "2030-03-05T13:00:00Z";
  ids.agendamento = (
    await cliente.query<{ id: string }>(
      `insert into agendamentos (perfil_id, servico_oferecido_id, cliente_identidade_id, inicio, fim, servico_nome, atividade_nome, preco_centavos, duracao_minutos, fuso_horario, id_cliente)
       values ($1, $2, $3, $4, $4::timestamptz + interval '60 minutes', 'Corte', 'Cabeleireiro', 4000, 60, 'America/Sao_Paulo', $5) returning id`,
      [ids.perfilLia, ids.servicoLia, ids.ana, inicio, randomUUID()],
    )
  ).rows[0]?.id ?? "";
  await cliente.query(`insert into historico_agendamento (agendamento_id, evento, autor_identidade_id, autor_papel) values ($1, 'confirmado', $2, 'cliente')`, [ids.agendamento, ids.ana]);
  const [menor, maior] = [ids.lia, ids.ana].sort();
  const conversa = (await cliente.query<{ id: string }>(`insert into conversas (tipo, chave_direta) values ('direta', $1) returning id`, [`${menor}:${maior}`])).rows[0]?.id;
  await cliente.query(`insert into participantes_conversa (conversa_id, identidade_id) values ($1, $2), ($1, $3)`, [conversa, ids.lia, ids.ana]);
  await cliente.query(`insert into mensagens (conversa_id, remetente_identidade_id, id_cliente, tipo, conteudo, agendamento_id) values ($1, $2, $3, 'agendamento', '', $4)`, [conversa, ids.ana, randomUUID(), ids.agendamento]);
  await cliente.query("commit");
}

const TABELAS = ["perfis_profissionais", "configuracoes_agenda", "bloqueios_agenda", "servicos_perfil", "servicos_oferecidos", "periodos_atendimento", "agendamentos", "historico_agendamento", "mensagens", "notificacoes"];
async function contagens(cliente: Client): Promise<Record<string, number>> {
  const resultado: Record<string, number> = {};
  // Nomes fixos da lista acima: seguros na consulta.
  for (const tabela of TABELAS) resultado[tabela] = Number((await cliente.query<{ total: string }>(`select count(*) as total from ${tabela}`)).rows[0]?.total);
  return resultado;
}

let comDados: Client;
let antes: Record<string, number>;

before(async () => {
  const banco = await criarBanco(novoNome("5a_dados"), ULTIMA_ANTES);
  comDados = banco.cliente;
  clientes.push(comDados);
  assert.equal((await comDados.query(`select to_regclass('public.agendas') as tabela`)).rows[0]?.tabela, null, "antes da 0065 não há agendas");
  await semear(comDados);
  antes = await contagens(comDados);
  await banco.migrarTudo();
});

after(async () => {
  for (const cliente of clientes) await cliente.end().catch(() => undefined);
  await comServidor(async (cliente) => {
    for (const nome of bancos) await cliente.query(`drop database if exists "${nome}" with (force)`);
  });
});

describe("migration 0065 com dados existentes", () => {
  it("I. nada some: as mesmas contagens de antes", async () => {
    assert.deepEqual(await contagens(comDados), antes);
  });

  it("A + B + C. cada perfil ganhou UMA agenda com o MESMO id, a identidade e o fuso dele; quem não tem perfil, nenhuma", async () => {
    const { rows } = await comDados.query<{ id: string; identidade_id: string; fuso_horario: string; ativa: boolean }>(`select id, identidade_id, fuso_horario, ativa from agendas order by fuso_horario`);
    assert.deepEqual(rows, [
      { id: ids.perfilRui, identidade_id: ids.rui, fuso_horario: "America/Manaus", ativa: true },
      { id: ids.perfilLia, identidade_id: ids.lia, fuso_horario: "America/Sao_Paulo", ativa: true },
    ]);
    const semAgenda = await comDados.query(`select 1 from agendas where identidade_id = any($1)`, [[ids.ana, ids.semPerfil]]);
    assert.equal(semAgenda.rowCount, 0);
  });

  it("D + E. os filhos ganharam agenda_id = perfil_id (sem NULL e sem órfão), e perfil_id continua lá", async () => {
    for (const tabela of ["configuracoes_agenda", "bloqueios_agenda", "servicos_perfil", "servicos_oferecidos", "agendamentos"]) {
      const { rows } = await comDados.query<{ total: string; iguais: string; nulos: string; orfaos: string }>(
        `select count(*) as total,
                count(*) filter (where agenda_id = perfil_id) as iguais,
                count(*) filter (where agenda_id is null or perfil_id is null) as nulos,
                count(*) filter (where not exists (select 1 from agendas where agendas.id = ${tabela}.agenda_id)) as orfaos
         from ${tabela}`,
      );
      const linha = rows[0];
      assert.ok(Number(linha?.total) > 0, `${tabela} tem dados no cenário`);
      assert.deepEqual([linha?.iguais, linha?.nulos, linha?.orfaos], [linha?.total, "0", "0"], tabela);
    }
    const agendamento = await comDados.query(`select perfil_id, agenda_id, servico_oferecido_id from agendamentos where id = $1`, [ids.agendamento]);
    assert.deepEqual(agendamento.rows[0], { perfil_id: ids.perfilLia, agenda_id: ids.perfilLia, servico_oferecido_id: ids.servicoLia });
  });

  it("G. uma agenda por identidade", async () => {
    await assert.rejects(comDados.query(`insert into agendas (identidade_id) values ($1)`, [ids.lia]), (erro) => constraintDe(erro) === "agendas_identidade_unico");
  });

  it("H. as FKs recusam agenda_id inexistente e serviço/atividade de OUTRA agenda", async () => {
    const inexistente = randomUUID();
    await assert.rejects(comDados.query(`update bloqueios_agenda set agenda_id = $1`, [inexistente]), (erro) => constraintDe(erro) === "bloqueios_agenda_agenda_id_agendas_id_fk");
    await assert.rejects(comDados.query(`update configuracoes_agenda set agenda_id = $1`, [inexistente]), (erro) => constraintDe(erro) === "configuracoes_agenda_agenda_id_agendas_id_fk");
    // Serviço do Rui dizendo ser da agenda da Lia: a atividade dele (agenda do Rui) não casa.
    await assert.rejects(comDados.query(`update servicos_oferecidos set agenda_id = $1 where perfil_id = $2`, [ids.perfilLia, ids.perfilRui]), (erro) => constraintDe(erro) === "servicos_oferecidos_atividade_da_agenda_fk");
    // O serviço já reservado não troca de agenda por baixo do agendamento.
    await assert.rejects(comDados.query(`update servicos_oferecidos set agenda_id = $1 where id = $2`, [ids.perfilRui, ids.servicoLia]), (erro) => constraintDe(erro) === "agendamentos_servico_da_agenda_fk");
    await assert.rejects(comDados.query(`update agendamentos set agenda_id = $1 where id = $2`, [ids.perfilRui, ids.agendamento]), (erro) => constraintDe(erro) === "agendamentos_servico_da_agenda_fk");
    // Uma configuração por agenda.
    await assert.rejects(comDados.query(`insert into configuracoes_agenda (perfil_id, agenda_id) values ($1, $2)`, [ids.perfilRui, ids.perfilLia]), (erro) => constraintDe(erro) === "configuracoes_agenda_agenda_unico");
  });

  it("F. o domínio de antes continua gravando sem agenda_id (ainda NULL-ável), com as regras antigas valendo", async () => {
    await comDados.query(`insert into bloqueios_agenda (perfil_id, data_inicio, data_fim) values ($1, '2030-02-01', '2030-02-01')`, [ids.perfilRui]);
    await comDados.query(`insert into configuracoes_agenda (perfil_id) values ($1)`, [ids.perfilRui]);
    const novas = await comDados.query(`select agenda_id from bloqueios_agenda where perfil_id = $1`, [ids.perfilRui]);
    assert.deepEqual(novas.rows, [{ agenda_id: null }]);
    // O conflito continua sendo pelo perfil: um agendamento cruzando o da Lia é recusado como antes.
    await assert.rejects(
      comDados.query(
        `insert into agendamentos (perfil_id, servico_oferecido_id, cliente_identidade_id, inicio, fim, servico_nome, atividade_nome, preco_centavos, duracao_minutos, fuso_horario, id_cliente)
         values ($1, $2, $3, '2030-03-05T13:30:00Z', '2030-03-05T14:30:00Z', 'Corte', 'Cabeleireiro', 4000, 60, 'America/Sao_Paulo', $4)`,
        [ids.perfilLia, ids.servicoLia, ids.ana, randomUUID()],
      ),
      (erro) => constraintDe(erro) === "agendamentos_sem_conflito",
    );
  });
});

describe("migration 0065 em banco vazio", () => {
  it("J. aplica sem dados: tabela criada, nenhuma agenda", async () => {
    const vazio = await criarBanco(novoNome("5a_vazio"), ULTIMA_ANTES);
    clientes.push(vazio.cliente);
    await vazio.migrarTudo();
    assert.equal((await vazio.cliente.query(`select count(*)::int as total from agendas`)).rows[0]?.total, 0);
    const colunas = await vazio.cliente.query<{ table_name: string; is_nullable: string }>(
      `select table_name, is_nullable from information_schema.columns where column_name = 'agenda_id' and table_schema = 'public' order by table_name`,
    );
    assert.deepEqual(
      colunas.rows.map((linha) => [linha.table_name, linha.is_nullable]),
      [["agendamentos", "YES"], ["bloqueios_agenda", "YES"], ["configuracoes_agenda", "YES"], ["servicos_oferecidos", "YES"], ["servicos_perfil", "YES"]],
    );
  });
});
