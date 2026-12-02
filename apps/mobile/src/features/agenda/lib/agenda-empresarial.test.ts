import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CapacidadeConta } from "@jaa/contratos";
import { abasDoPerfilDaEmpresa } from "../../empresas/lib/rascunho-funcionamento.ts";
import { areasDaIdentidade, capacidadesDeNavegacao, dividirBarraInferior } from "../../navegacao/lib/areas.ts";

/*
 * AGENDA DA IDENTIDADE EMPRESARIAL (5D) no app — a mesma da Web: a MESMA aba Agenda e o MESMO card do
 * Perfil, sempre da identidade ATUANTE. Pessoa e empresas da mesma conta têm agendas separadas, e trocar
 * de identidade remonta as telas (nada da anterior fica na tela).
 */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

const P = "aaaaaaaa-0000-4000-8000-000000000001";
const A = "bbbbbbbb-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const agenda = (identidadeId: string, estado: "ativa" | "inativa" = "ativa"): CapacidadeConta => ({ tipo: "agenda", estado, identidadeId, resumo: { proximos: 0 } });
const empresa = { tipo: "empresarial" } as const;
const pessoal = { tipo: "pessoal" } as const;
const todas = [agenda(P), agenda(A), agenda(B, "inativa")];

describe("navegação: a Agenda da identidade ATUANTE", () => {
  it("empresa com agenda: aba Agenda antes do Perfil (6 áreas: 4 na barra + Mais, nada some)", () => {
    const areas = areasDaIdentidade(empresa, capacidadesDeNavegacao(todas, A));
    assert.deepEqual(areas, ["conversas", "pedidos", "produtos", "logistica", "agenda", "perfil"]);
    const { visiveis, excedentes } = dividirBarraInferior(areas);
    assert.deepEqual([...visiveis, ...excedentes].sort(), [...areas].sort());
    assert.ok(visiveis.includes("agenda"), "operação fica à mão");
    // O que foi para o "Mais" abre com a MESMA tela da aba (nada de área em branco).
    const telaDaArea = ler("../../navegacao/components/tela-da-area.tsx");
    for (const area of excedentes) assert.ok(telaDaArea.includes(`case "${area}":`), area);
  });

  it("pessoa ↔ empresa e Empresa A ↔ Empresa B: cada uma só vê a SUA", () => {
    assert.ok(!areasDaIdentidade(empresa, capacidadesDeNavegacao([agenda(P)], A)).includes("agenda"), "a pessoal do operador não vai para a empresa");
    assert.ok(!areasDaIdentidade(pessoal, capacidadesDeNavegacao([agenda(A)], P)).includes("agenda"), "a da empresa não vai para a pessoa");
    assert.ok(!areasDaIdentidade(empresa, capacidadesDeNavegacao([agenda(B)], A)).includes("agenda"), "a da Empresa B não vai para a A");
    assert.deepEqual([capacidadesDeNavegacao(todas, B).agenda, capacidadesDeNavegacao(todas, B).agendaAtiva], [true, false], "desativada: acessível, sem agendar");
  });

  it("identidade oficial (Suporte) continua só com Conversas; o layout filtra pela identidade atuante", () => {
    assert.deepEqual(areasDaIdentidade({ tipo: "empresarial", oficial: "suporte" }, { agenda: true }), ["conversas"]);
    const layout = ler("../../../app/(abas)/_layout.tsx");
    assert.ok(layout.includes('const comAgenda = pessoal || (ativa?.tipo === "empresarial" && !ativa.oficial);'));
    // Aba pedida no Perfil abre só para QUEM pediu (trocar de identidade não a carrega junto).
    assert.ok(layout.includes("agendaPedidaPor === ativa.identidadeId"));
  });
});

describe("Perfil da empresa: o mesmo card Agenda", () => {
  it("aba Agenda no Perfil da empresa (antes de Horários, que é o horário de funcionamento)", () => {
    assert.deepEqual(abasDoPerfilDaEmpresa(true), ["perfil", "privacidade", "recursos", "agenda", "horarios"]);
    assert.ok(ler("../../perfil/components/tela-perfil.tsx").includes('{mostra("agenda") && <EntradaAgenda />}'));
  });

  it("ativar/reativar/abrir: o mesmo POST /agenda/ativar, com o dono no cabeçalho da identidade atuante", () => {
    const api = ler("./api-agenda.ts");
    assert.ok(api.includes('export const ativarAgenda = () => mutar("/ativar", "POST")') && api.includes("headers: cabecalhosIdentidadeAtuante()"));
    const entrada = ler("../components/entrada-agenda.tsx");
    for (const trecho of ['rotulo="Ativar Agenda"', 'rotulo="Abrir Agenda"', 'rotulo="Reativar Agenda"']) assert.ok(entrada.includes(trecho), trecho);
    assert.ok(!entrada.slice(entrada.indexOf("export function CartaoEntradaAgenda")).includes("Perfil Profissional"));
  });
});

describe("a MESMA Agenda para a empresa (atividade, serviço, horários, regras, bloqueios, lembretes, desativar)", () => {
  it("a tela da Agenda abre para a empresa (não oficial) e remonta por identidade", () => {
    const area = ler("../../navegacao/components/tela-da-area.tsx");
    assert.ok(area.includes("return pessoa || !ativa.oficial ? <TelaAgenda key={`${ativa.identidadeId}:${secao ?? \"agenda\"}`}"));
    const tela = ler("../components/tela-agenda.tsx");
    for (const trecho of ['{ id: "atividades", rotulo: "Serviços" }', '{ id: "regras", rotulo: "Regras" }', '{ id: "bloqueios", rotulo: "Bloqueios" }', '{ id: "lembretes", rotulo: "Lembretes" }', "Reativar Agenda"]) assert.ok(tela.includes(trecho), trecho);
    // "+ Agendar" do dono: a identidade atuante (pessoa ou empresa), não só a pessoal; com equipe, o da empresa.
    assert.ok(tela.includes("{agendando && ativa && !equipe && ("));
    assert.ok(tela.includes("<AgendaUnificada") && tela.includes('porta="equipe"'), "empresa com equipe: agenda unificada e fila da empresa");
    assert.ok(ler("../components/configuracao-agenda.tsx").includes("desativarAgenda()"));
  });

  it("o hook nasce 'carregando' e descarta resposta de quem já saiu (nada da identidade anterior)", () => {
    const hook = ler("../hooks/use-agenda-da-identidade.ts");
    assert.ok(hook.includes("useState<AgendaDaIdentidade | null | undefined>(undefined)") && hook.includes("if (!ativo) return;"));
  });
});

describe("conversa: pessoa agenda uma empresa", () => {
  const conversa = ler("../../conversas/components/tela-conversa.tsx");

  it("descoberta pela agenda pública do DESTINATÁRIO (pessoa, profissional ou empresa); só agindo como pessoa", () => {
    assert.ok(conversa.includes('useTemAgenda(tipoIdentidade === "pessoal" ? outro.identidadeId : null)'));
    assert.ok(ler("../../agendar/lib/api-agendar.ts").includes("requisitarApi(`/identidades/${identidadeId}/agenda`"));
    assert.ok(ler("../../agendar/hooks/use-tem-agenda.ts").includes("resposta.ok && resposta.dados.servicos.length > 0"), "sem agenda/desativada/incompleta: escondido");
  });

  it("contratar o outro no fluxo ÚNICO da conversa; 'agendar o outro' pela agenda ATIVA da identidade atuante (pessoa ou empresa)", () => {
    // 2026-11-30: o cliente contrata no centro da conversa (agenda própria + equipe juntas), sem painel por modalidade.
    assert.ok(conversa.includes("<ContratarServico prestador={outro}"));
    assert.ok(!conversa.includes("FluxoAgendarEquipe"));
    assert.ok(conversa.includes("capacidadesDeNavegacao(capacidades, ativa.identidadeId).agendaAtiva"));
    assert.ok(!conversa.includes("FluxoAgendarEmpresa"));
  });
});

describe("Perfil Profissional pessoal intacto", () => {
  it("a aba Profissional continua só da pessoa, com as atividades do catálogo pela porta do perfil", () => {
    assert.ok(ler("../../../app/(abas)/_layout.tsx").includes("profissional: pessoal && (Boolean(navegacao.profissional) || profissionalPedido)"));
    assert.equal(ler("../../profissional/components/etapa-atividades.tsx").match(/operacoes=\{OPERACOES_DO_PERFIL\}/g)?.length, 2);
  });
});
