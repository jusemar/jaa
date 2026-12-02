import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgendaPublica, EquipePublica } from "@jaa/contratos";
import {
  agruparPorGrupo,
  catalogoDaAgenda,
  catalogoDaEquipe,
  etapasDoFluxo,
  faixaDeDuracao,
  faixaDePreco,
  filtrarProfissionais,
  filtrarServicos,
  lerClienteExterno,
  mascararTelefone,
  rotuloDiaCompleto,
} from "./agendar-cliente.ts";

/* Regras da página "Agendar cliente" (o MESMO arquivo no app). */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const reais = (centavos: number) => `R$ ${(centavos / 100).toFixed(2).replace(".", ",")}`;

const EQUIPE: EquipePublica = {
  empresa: { identidadeId: id(1), nomeExibicao: "Barbearia Top" },
  fusoHorario: "America/Sao_Paulo",
  primeiraData: "2026-11-30",
  ultimaData: "2026-12-30",
  profissionais: [
    { vinculoId: id(10), identidadeId: id(11), nomeExibicao: "Cláudia", nomeUsuario: "claudia", fotoUrl: "https://exemplo.invalid/c.jpg", ofertas: [{ id: id(100), vinculoId: id(10), servicoId: id(200), nome: "Corte masculino", descricao: null, precoCentavos: 4000, duracaoMinutos: 30 }] },
    { vinculoId: id(20), identidadeId: id(21), nomeExibicao: "João", nomeUsuario: "joao", ofertas: [{ id: id(101), vinculoId: id(20), servicoId: id(200), nome: "Corte masculino", descricao: null, precoCentavos: 4500, duracaoMinutos: 40 }] },
  ],
  servicos: [
    {
      servicoId: id(200),
      nome: "Corte masculino",
      descricao: null,
      grupo: "Cabelo",
      ofertas: [
        { id: id(100), vinculoId: id(10), servicoId: id(200), nome: "Corte masculino", descricao: null, precoCentavos: 4000, duracaoMinutos: 30, profissional: { vinculoId: id(10), identidadeId: id(11), nomeExibicao: "Cláudia", nomeUsuario: "claudia", fotoUrl: "https://exemplo.invalid/c.jpg" } },
        { id: id(101), vinculoId: id(20), servicoId: id(200), nome: "Corte masculino", descricao: null, precoCentavos: 4500, duracaoMinutos: 40, profissional: { vinculoId: id(20), identidadeId: id(21), nomeExibicao: "João", nomeUsuario: "joao" } },
      ],
    },
  ],
} as EquipePublica;

describe("catálogo para agendar", () => {
  it("equipe: cada serviço com quem o faz, com o preço e a duração NEGOCIADOS de cada vínculo e a foto", () => {
    const catalogo = catalogoDaEquipe(EQUIPE);
    const corte = catalogo.servicos[0];
    assert.equal(corte?.grupo, "Cabelo");
    assert.deepEqual(corte?.opcoes.map((opcao) => [opcao.profissional.nome, opcao.precoCentavos, opcao.duracaoMinutos, opcao.profissional.fotoUrl]), [
      ["Cláudia", 4000, 30, "https://exemplo.invalid/c.jpg"],
      ["João", 4500, 40, null],
    ]);
    assert.equal(catalogo.profissionais[1]?.opcoes[0]?.grupo, "Cabelo", "pelo profissional também sabe o grupo");
    assert.equal(faixaDePreco(corte?.opcoes ?? [], reais), "R$ 40,00 a R$ 45,00");
    assert.equal(faixaDeDuracao(corte?.opcoes ?? []), "30 min a 40 min");
  });

  it("agenda própria: um profissional só (quem agenda), serviços agrupados pelas atividades", () => {
    const agenda = { identidadeId: id(5), fusoHorario: "America/Sao_Paulo", primeiraData: "2026-11-30", ultimaData: "2026-12-30", servicos: [{ id: id(300), nome: "Faxina", descricao: null, precoCentavos: 15000, duracaoMinutos: 480, atividade: { nome: "Diarista" } }] } as AgendaPublica;
    const catalogo = catalogoDaAgenda(agenda, { identidadeId: id(5), nome: "Cláudia", fotoUrl: null });
    assert.equal(catalogo.profissionais.length, 1);
    assert.deepEqual([catalogo.servicos[0]?.grupo, catalogo.servicos[0]?.opcoes[0]?.profissional.nome], ["Diarista", "Cláudia"]);
    assert.equal(faixaDePreco(catalogo.servicos[0]?.opcoes ?? [], reais), "R$ 150,00");
  });
});

describe("pesquisa, grupos e etapas", () => {
  it("pesquisa por nome, descrição ou grupo, sem acento; grupos na ordem, sem grupo no fim", () => {
    const servicos = [
      { nome: "Barba", descricao: null, grupo: "Barba" },
      { nome: "Corte", descricao: "Máquina", grupo: "Cabelo" },
      { nome: "Avulso", descricao: null, grupo: null },
    ];
    assert.deepEqual(filtrarServicos(servicos, "maquina").map((item) => item.nome), ["Corte"]);
    assert.deepEqual(filtrarServicos(servicos, "cabélo").map((item) => item.nome), ["Corte"]);
    assert.deepEqual(agruparPorGrupo([servicos[2], servicos[0], servicos[1]].filter((item) => item !== undefined)).map((grupo) => grupo.grupo), ["Barba", "Cabelo", null]);
    assert.deepEqual(filtrarProfissionais([{ nome: "Cláudia" }, { nome: "João" }], "clau").map((item) => item.nome), ["Cláudia"]);
  });

  it("etapas: agenda própria sem profissional; equipe pelo serviço ou pelo profissional", () => {
    assert.deepEqual(etapasDoFluxo(false, "servico"), ["servico", "horario", "cliente"]);
    assert.deepEqual(etapasDoFluxo(true, "servico"), ["servico", "profissional", "horario", "cliente"]);
    assert.deepEqual(etapasDoFluxo(true, "profissional"), ["profissional", "servico", "horario", "cliente"]);
    assert.equal(rotuloDiaCompleto("2026-11-30"), "Segunda-feira, 30/11");
  });
});

describe("cliente sem conta", () => {
  it("nome obrigatório, telefone opcional e validado pelas regras do contrato", () => {
    assert.deepEqual(lerClienteExterno("  Carlos  Silva ", "(31) 99999-8888"), { ok: true, cliente: { nome: "Carlos Silva", telefone: "+5531999998888" } });
    assert.deepEqual(lerClienteExterno("Ana", ""), { ok: true, cliente: { nome: "Ana", telefone: null } });
    const semNome = lerClienteExterno(" ", "");
    assert.ok(!semNome.ok && semNome.erros.nome);
    const telefoneRuim = lerClienteExterno("Ana", "123");
    assert.ok(!telefoneRuim.ok && telefoneRuim.erros.telefone);
  });

  it("máscara do telefone enquanto se digita (celular e fixo)", () => {
    assert.equal(mascararTelefone("31999998888"), "(31) 99999-8888");
    assert.equal(mascararTelefone("3133334444"), "(31) 3333-4444");
    assert.equal(mascararTelefone("31"), "(31");
    assert.equal(mascararTelefone(""), "");
  });
});
