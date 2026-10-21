import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { Client } from "pg";
import { constraintDe, criarGerenciadorDeBancos } from "./apoio/migrations-parciais.js";

/*
 * ATIVIDADE LIVRE (migration 0069): a atividade da agenda tem nome próprio OU vem do catálogo — exatamente
 * uma origem. A do Perfil Profissional é sempre do catálogo. Dados de antes (Lia, profissional, gravados
 * na 0068) não mudam; a agenda pura da Bia ganha "Aulas particulares".
 */

const ANTES = "0068_agenda_sem_perfil";
const ESTA = "0069_atividade_livre";
const bancos = criarGerenciadorDeBancos();

let banco: Client;
let catalogo = "";
let especialidade = "";
const lia = { identidade: "", perfil: "", atividade: "" };
const bia = { identidade: "", agenda: "" };

async function pessoa(cliente: Client, usuario: string): Promise<string> {
  const id = randomUUID();
  await cliente.query(`insert into users (id, name, email) values ($1, $2, $3)`, [`u_${usuario}`, usuario, `${usuario}@teste.local`]);
  await cliente.query(`insert into identidades (id, usuario_id, tipo, nome_exibicao, nome_usuario) values ($1, $2, 'pessoal', $3, $4)`, [id, `u_${usuario}`, usuario, usuario]);
  return id;
}

const livre = (agenda: string, nome: string | null, extra: { perfil?: string | null; servico?: string | null } = {}) =>
  banco.query<{ id: string }>(`insert into servicos_perfil (agenda_id, perfil_id, servico_id, nome) values ($1, $2, $3, $4) returning id`, [agenda, extra.perfil ?? null, extra.servico ?? null, nome]);
const recusa = (constraint: string) => (erro: unknown) => constraintDe(erro) === constraint;
let antes: unknown[];

before(async () => {
  const parcial = await bancos.criar("5c2a", ANTES);
  banco = parcial.cliente;
  catalogo = (await banco.query<{ id: string }>(`select servico_id as id from especialidades_servico order by id limit 1`)).rows[0]?.id ?? "";
  especialidade = (await banco.query<{ id: string }>(`select id from especialidades_servico where servico_id = $1 limit 1`, [catalogo])).rows[0]?.id ?? "";
  lia.identidade = await pessoa(banco, "al_lia");
  lia.perfil = randomUUID();
  await banco.query(`insert into agendas (id, identidade_id) values ($1, $2)`, [lia.perfil, lia.identidade]);
  await banco.query(`insert into perfis_profissionais (id, identidade_id) values ($1, $2)`, [lia.perfil, lia.identidade]);
  lia.atividade = (await banco.query<{ id: string }>(`insert into servicos_perfil (agenda_id, perfil_id, servico_id) values ($1, $1, $2) returning id`, [lia.perfil, catalogo])).rows[0]?.id ?? "";
  antes = (await banco.query(`select id, perfil_id, agenda_id, servico_id from servicos_perfil order by id`)).rows;
  await parcial.migrarAte(ESTA);
  bia.identidade = await pessoa(banco, "al_bia");
  bia.agenda = (await banco.query<{ id: string }>(`insert into agendas (identidade_id) values ($1) returning id`, [bia.identidade])).rows[0]?.id ?? "";
});

after(() => bancos.apagarTodos());

describe("a 0069", () => {
  it("13 + 14. atividades de antes (do catálogo, do perfil) não mudam: nome nulo", async () => {
    assert.deepEqual((await banco.query(`select id, perfil_id, agenda_id, servico_id from servicos_perfil order by id`)).rows, antes);
    assert.deepEqual((await banco.query(`select nome, nome_normalizado from servicos_perfil where id = $1`, [lia.atividade])).rows, [{ nome: null, nome_normalizado: null }]);
  });

  it("9 + 10 + 11. atividade livre na agenda pura: nome próprio, sem catálogo e sem perfil", async () => {
    const { rows } = await livre(bia.agenda, "Aulas particulares");
    const linha = await banco.query(`select perfil_id, servico_id, nome from servicos_perfil where id = $1`, [rows[0]?.id]);
    assert.deepEqual(linha.rows, [{ perfil_id: null, servico_id: null, nome: "Aulas particulares" }]);
  });

  it("12. exatamente uma origem: nem sem nome e sem catálogo, nem os dois", async () => {
    await assert.rejects(livre(bia.agenda, null), recusa("servicos_perfil_origem_unica"));
    await assert.rejects(livre(bia.agenda, "Mentoria", { servico: catalogo }), recusa("servicos_perfil_origem_unica"));
  });

  it("a atividade do Perfil Profissional é sempre do catálogo", async () => {
    await assert.rejects(livre(lia.perfil, "Consultoria", { perfil: lia.perfil }), recusa("servicos_perfil_perfil_exige_catalogo"));
  });

  it("16. o mesmo nome (maiúsculas/acentos) não se repete na agenda; em outra agenda pode", async () => {
    await assert.rejects(livre(bia.agenda, "AULAS PARTICULARES"), recusa("servicos_perfil_nome_por_agenda_unico"));
    await assert.rejects(livre(bia.agenda, "Áulas particulares"), recusa("servicos_perfil_nome_por_agenda_unico"));
    await livre(lia.perfil, "Aulas particulares");
  });

  it("nome inválido (vazio, com espaço na ponta, longo demais): recusado", async () => {
    for (const nome of ["", " Fotografia", "x".repeat(61)]) await assert.rejects(livre(bia.agenda, nome), recusa("servicos_perfil_nome_valido"), JSON.stringify(nome));
  });

  it("especialidade do catálogo não se liga a atividade livre (área também não: exige perfil, que ela não tem)", async () => {
    const id = (await livre(bia.agenda, "Fotografia")).rows[0]?.id;
    await assert.rejects(
      banco.query(`insert into especialidades_servico_perfil (servico_perfil_id, especialidade_id, servico_id) values ($1, $2, $3)`, [id, especialidade, catalogo]),
      recusa("especialidades_servico_perfil_servico_perfil_fk"),
    );
  });
});

describe("migration 0069 em banco vazio", () => {
  it("de 0068 a 0069 sem nada", async () => {
    const vazio = await bancos.criar("5c2a_vazio", ANTES);
    await vazio.migrarAte(ESTA);
    const colunas = await vazio.cliente.query(`select column_name, is_nullable from information_schema.columns where table_name = 'servicos_perfil' and column_name in ('servico_id', 'nome') order by 1`);
    assert.deepEqual(colunas.rows, [{ column_name: "nome", is_nullable: "YES" }, { column_name: "servico_id", is_nullable: "YES" }]);
  });
});
