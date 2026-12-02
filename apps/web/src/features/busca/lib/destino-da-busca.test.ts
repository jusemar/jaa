import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { aoTocarServico } from "./destino-da-busca";

const AREA = readFileSync(new URL("../components/area-busca.tsx", import.meta.url), "utf8");
const MENSAGEIRO = readFileSync(new URL("../../conversas/components/mensageiro-tecnico.tsx", import.meta.url), "utf8");
const CONVERSA = readFileSync(new URL("../../conversas/components/conversa-tecnica.tsx", import.meta.url), "utf8");
const FLUXO = readFileSync(new URL("../../agendar/components/fluxo-agendar.tsx", import.meta.url), "utf8");
const APP = readFileSync(new URL("../../../components/navegacao/app-jaa.tsx", import.meta.url), "utf8");

const prestador = { identidadeId: "01a14ae9-0000-7000-8000-000000000001", tipo: "pessoal" as const, nomeExibicao: "Cláudia", nomeUsuario: "claudia", fotoUrl: null };
const id = "01a14ae9-038f-7bcd-944d-eb3dbaf917ff";
const servico = (origem: "profissional" | "empresa" | "equipe", agendavel: boolean) => ({ chave: `${origem}:${id}`, origem, agendavel, prestador });

describe("busca Web → agendar: serviço específico", () => {
  it("serviço agendável leva o serviço tocado; sem poder agendar ou não agendável, a conversa", () => {
    assert.deepEqual(aoTocarServico(servico("profissional", true), true), { tipo: "agendar", agendar: { modo: "agenda", prestador, servicoId: id } });
    assert.deepEqual(aoTocarServico(servico("empresa", true), true), { tipo: "agendar", agendar: { modo: "agenda", prestador, servicoId: id } });
    assert.deepEqual(aoTocarServico(servico("equipe", true), true), { tipo: "agendar", agendar: { modo: "equipe", prestador, servicoId: id } });
    assert.deepEqual(aoTocarServico(servico("profissional", false), true), { tipo: "conversa", nomeUsuario: "claudia" });
    assert.deepEqual(aoTocarServico(servico("profissional", true), false), { tipo: "conversa", nomeUsuario: "claudia" }, "agindo como empresa");
  });

  it("o agendar abre SOBRE a busca, já no serviço, e fechar devolve a busca como estava", () => {
    assert.ok(AREA.includes("abrirAgendar({ identidadeId: prestador.identidadeId, nomeExibicao: prestador.nomeExibicao, nomeUsuario: prestador.nomeUsuario }, { servicoId })"));
    assert.ok(AREA.includes("ofertaInicialId={agendandoEquipe.ofertaId}"));
    const tocar = AREA.slice(AREA.indexOf("function tocarServico"), AREA.indexOf("function trocarTipo"));
    assert.ok(!tocar.includes("aoFechar"), "não fecha a busca nem apaga o texto");
    assert.ok(MENSAGEIRO.includes('podeAgendar={tipoIdentidade === "pessoal"}'));
    assert.ok(APP.includes("servicoInicialId={agendar.servicoInicialId ?? null}"));
    assert.ok(FLUXO.includes("retorno?.servicoId ?? servicoInicialId"));
    assert.ok(FLUXO.includes('setEtapa("dia")'), "com o serviço escolhido, vai direto para dia e horário");
  });
});

describe("busca Web → agendar: pelo profissional", () => {
  it("o Agendar da conversa começa pela escolha do serviço, na própria conversa (2026-11-30)", () => {
    assert.ok(CONVERSA.includes("<ContratarServico prestador={outro}"), "o fluxo único abre no centro da conversa");
    assert.ok(!/abrirAgendar\(/.test(CONVERSA), "sem painel lateral nem serviço pré-escolhido pela conversa");
    assert.ok(!CONVERSA.includes("conversa.agendar"), "o caminho antigo pela conversa saiu");
  });
});
