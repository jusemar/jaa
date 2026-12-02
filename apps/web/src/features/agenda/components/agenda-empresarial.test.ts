import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type { CapacidadeConta, IdentidadeOperavel } from "@jaa/contratos";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AREAS_EMPRESARIAIS, areasDaIdentidade, capacidadesDeNavegacao } from "../../../components/navegacao/areas.ts";
import { abasDoPerfil } from "../../perfil/components/area-perfil.tsx";
import { buscarAgenda, ativarAgenda, criarAtividade } from "../lib/api-agenda.ts";
import { definirIdentidadeAtuante } from "../../../lib/identidade-atuante.ts";
import { CartaoEntradaAgenda } from "./entrada-agenda.tsx";

/*
 * AGENDA DA IDENTIDADE EMPRESARIAL (5D) na Web: a MESMA área Agenda e o MESMO card do Perfil, sempre da
 * identidade ATUANTE. Pessoa e empresas da mesma conta têm agendas separadas: a navegação só abre a
 * agenda da identidade atuante, cada área remonta ao trocar de identidade e nenhuma requisição leva
 * outro dono que não o cabeçalho da identidade atuante.
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const P = "aaaaaaaa-0000-4000-8000-000000000001";
const A = "bbbbbbbb-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const pessoal: IdentidadeOperavel = { tipo: "pessoal", identidadeId: P, nomeExibicao: "Junior", nomeUsuario: "junior", fotoUrl: null };
const empresa = (identidadeId: string, nomeUsuario: string): Extract<IdentidadeOperavel, { tipo: "empresarial" }> => ({
  tipo: "empresarial",
  identidadeId,
  nomeExibicao: nomeUsuario,
  nomeUsuario,
  fotoUrl: null,
  empresa: { id: identidadeId.replace("bbbb", "cccc"), slug: nomeUsuario, papel: "proprietario", capacidades: ["catalogo", "pedidos", "opcoes_produto", "programacao_semanal", "entrega", "agenda"], segmento: null },
});
const padaria = empresa(A, "padaria");
const oficina = empresa(B, "oficina");
const agenda = (identidadeId: string, estado: "ativa" | "inativa" = "ativa"): CapacidadeConta => ({ tipo: "agenda", estado, identidadeId, resumo: { proximos: 0 } });
const areas = (identidade: IdentidadeOperavel, capacidades: CapacidadeConta[]) => areasDaIdentidade(identidade, capacidadesDeNavegacao(capacidades, identidade.identidadeId)).map((area) => area.id);

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  definirIdentidadeAtuante(null);
});

describe("navegação: a Agenda da identidade ATUANTE (pessoa ou empresa)", () => {
  const todas = [agenda(P), agenda(A), agenda(B, "inativa")];

  it("empresa com agenda: a mesma área Agenda, antes do Perfil; sem agenda, a navegação empresarial de sempre", () => {
    assert.deepEqual(areas(padaria, todas), ["conversas", "pedidos", "produtos", "logistica", "agenda", "perfil"]);
    assert.deepEqual(areas(padaria, [agenda(P)]), AREAS_EMPRESARIAIS.map((area) => area.id), "a agenda PESSOAL do operador não aparece na empresa");
  });

  it("desativada continua acessível (histórico, configuração, reativar), sem agendar clientes", () => {
    assert.ok(areas(oficina, todas).includes("agenda"));
    assert.deepEqual([capacidadesDeNavegacao(todas, B).agenda, capacidadesDeNavegacao(todas, B).agendaAtiva], [true, false]);
  });

  it("pessoa ↔ empresa e Empresa A ↔ Empresa B: cada uma só vê a SUA", () => {
    assert.ok(!areas(pessoal, [agenda(A)]).includes("agenda"), "empresa não vaza para a pessoa");
    assert.ok(!areas(padaria, [agenda(B)]).includes("agenda"), "Empresa B não vaza para a A");
    assert.ok(!areas(oficina, [agenda(A)]).includes("agenda"), "Empresa A não vaza para a B");
    assert.equal(capacidadesDeNavegacao(todas, A).agendaAtiva, true);
    assert.equal(capacidadesDeNavegacao(todas, P).agendaAtiva, true);
  });

  it("a identidade oficial (Suporte) continua só com Conversas", () => {
    assert.deepEqual(areasDaIdentidade({ ...padaria, oficial: "suporte" }, { agenda: true }).map((area) => area.id), ["conversas"]);
  });
});

describe("Perfil da empresa: o mesmo card Agenda", () => {
  it("a empresa tem a aba Agenda (sem Conta, sem Perfil profissional)", () => {
    assert.deepEqual(abasDoPerfil(true, { empresas: false, horarios: true }), ["perfil", "privacidade", "agenda", "horarios"]);
    assert.ok(fonte("../../perfil/components/area-perfil.tsx").includes('{aba === "agenda" && <EntradaAgenda'));
  });

  it("sem agenda 'Ativar Agenda'; ativa 'Abrir Agenda'; desativada 'Reativar Agenda' — sem falar de Perfil Profissional", () => {
    const estados = { "sem-agenda": "Ativar Agenda", ativa: "Abrir Agenda", desativada: "Reativar Agenda" } as const;
    for (const [estado, botao] of Object.entries(estados) as [keyof typeof estados, string][]) {
      const html = texto(renderToStaticMarkup(createElement(CartaoEntradaAgenda, { estado, aoAtivar: () => undefined, aoAbrir: () => undefined, aoDesativar: () => undefined })));
      assert.ok(html.includes(botao), estado);
      assert.ok(!html.includes("Perfil Profissional") && !html.toLowerCase().includes("profiss"), estado);
    }
  });

  it("ativar (empresa ou pessoa) é o MESMO POST /agenda/ativar, com o dono no cabeçalho da identidade atuante — nada no corpo", async () => {
    const chamadas: { caminho: string; metodo: string; identidade: string | null; corpo: unknown }[] = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const cabecalhos = new Headers(init?.headers);
      chamadas.push({ caminho: new URL(String(url)).pathname, metodo: init?.method ?? "GET", identidade: cabecalhos.get("x-jaa-identidade"), corpo: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify({ agenda: null }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    definirIdentidadeAtuante(A);
    await ativarAgenda();
    await criarAtividade("Encomendas");
    definirIdentidadeAtuante(P);
    await buscarAgenda();
    assert.deepEqual(chamadas, [
      { caminho: "/agenda/ativar", metodo: "POST", identidade: A, corpo: undefined },
      { caminho: "/agenda/atividades", metodo: "POST", identidade: A, corpo: { nome: "Encomendas" } },
      { caminho: "/agenda", metodo: "GET", identidade: P, corpo: undefined },
    ]);
  });
});

describe("troca de identidade sem vazar Agenda", () => {
  const app = fonte("../../../components/navegacao/app-jaa.tsx");

  it("a área Agenda e o Perfil REMONTAM por identidade: estado novo (carregando), nunca o da anterior", () => {
    assert.ok(/<AreaAgenda\s+key=\{`\$\{ativa\.identidadeId\}:\$\{secaoAgendaPedida \?\? "agenda"\}`\}/.test(app));
    assert.ok(app.includes("key={`${ativa.identidadeId}:${visitante ? \"visitante\" : \"conta\"}`}"));
    // O hook nasce "carregando" e descarta a resposta de quem já saiu da tela.
    const hook = fonte("../hooks/use-agenda-da-identidade.ts");
    assert.ok(hook.includes("useState<AgendaDaIdentidade | null | undefined>(undefined)") && hook.includes("if (!ativo) return;"));
    const entrada = fonte("./entrada-agenda.tsx");
    assert.ok(entrada.includes("if (!ativo) return;"));
  });

  it("capacidades relidas ao trocar de identidade; um 'Agendar' aberto da identidade anterior fecha", () => {
    assert.ok(app.includes("}, [comAgendaPossivel, areaPedida, idAtuante]);"));
    assert.match(app, /if \(identidadeAtualId !== identidadeDoAgendar\) \{\s*setIdentidadeDoAgendar\(identidadeAtualId\);\s*if \(identidadeDoAgendar !== null\) setAgendar\(null\);/);
    // O "+ Agendar" do dono é da identidade ATUANTE (pessoa ou empresa).
    assert.ok(app.includes("const dona = comAgendaPossivel ? identidades.ativa : null;"));
  });
});

describe("Mensageiro: pessoa agenda uma empresa", () => {
  const conversa = fonte("../../conversas/components/conversa-tecnica.tsx");

  it("descoberta pela agenda pública do DESTINATÁRIO, qualquer que seja o tipo (pessoa, profissional, empresa)", () => {
    assert.ok(conversa.includes('useTemAgenda(tipoIdentidade === "pessoal" ? conversa.outraIdentidade.identidadeId : null)'));
    assert.ok(fonte("../../agendar/lib/api-agendar.ts").includes("requisitarApi(`/identidades/${identidadeId}/agenda`"));
  });

  it("sem agenda/desativada/incompleta: escondido; empresa agindo não é cliente; o MESMO FluxoAgendar", () => {
    const hook = fonte("../../agendar/hooks/use-tem-agenda.ts");
    assert.ok(hook.includes("resposta.ok && resposta.dados.servicos.length > 0"));
    assert.ok(conversa.includes("const possoAgendarOutro = agendaPropria && conversa.outraIdentidade.tipo === \"pessoal\";"));
    assert.ok(!/FluxoAgendarEmpresa/.test(app()) && fonte("../../agendar/components/fluxo-agendar.tsx").includes("export function FluxoAgendar"));
  });
});

function app() {
  return fonte("../../../components/navegacao/app-jaa.tsx");
}
