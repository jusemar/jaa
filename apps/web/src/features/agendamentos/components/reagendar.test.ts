import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { diasParaReagendarSchema } from "@jaa/contratos";
import { mesesDoCalendario, situacaoDoDia, diaTocavel } from "../../agendar/lib/fluxo-agendar.ts";

/*
 * REAGENDAR com o MESMO calendário do novo agendamento: nada de campo de data solto; os dias vêm da
 * API (`/…/:id/dias`), o dia escolhido traz os horários (`/…/:id/horarios`) e "Confirmar" troca. Cliente
 * e profissional usam a MESMA tela — quem decide as regras é a rota (o servidor).
 */
const fonte = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const tela = fonte("./area-agendamentos.tsx");
const passo = tela.slice(tela.indexOf("function PassoReagendar("));
const api = fonte("../lib/api-agendamentos.ts");

describe("reagendar no calendário inteligente", () => {
  it("não há mais campo de data: o passo usa o Calendario do agendar, com o mês extra para ver", () => {
    assert.ok(!passo.includes('type="date"') && !passo.includes("reagendar-data"));
    assert.ok(tela.includes('import { Calendario } from "@/features/agendar/components/calendario";'));
    assert.ok(passo.includes("<Calendario") && passo.includes("mesesDoCalendario(janela.primeiraData, janela.ultimaData)"));
  });

  it("os dias vêm da API (por mês, com a janela) e os horários do dia escolhido também", () => {
    assert.match(api, /`\$\{base\(papel\)\}\/\$\{id\}\/dias\?mes=\$\{encodeURIComponent\(mes\)\}`, diasParaReagendarSchema/);
    assert.ok(passo.includes("diasParaReagendar(papel, agendamento.id, chaveMes)"));
    assert.ok(passo.includes("new Set(resposta.dados.datas)") && passo.includes('"erro"'));
    assert.ok(passo.includes("horariosParaReagendar(papel, agendamento.id, data)"));
    // A mesma tela para os dois lados: só o `papel` muda a rota.
    assert.ok(api.includes('const base = (papel: PapelNoAgendamento) => (papel === "cliente" ? "/agendamentos" : papel === "empresa" ? "/equipe/agendamentos" : "/agenda/agendamentos");'));
  });

  it("confirma o horário escolhido; recusado, relê o dia e o mês (a confirmação no servidor é a palavra final)", () => {
    assert.ok(passo.includes("reagendar(papel, agendamento.id, escolhido)"));
    assert.ok(passo.includes("setReleitura((atual) => atual + 1)"));
    assert.ok(passo.includes('textoCarregando="Reagendando…"') && passo.includes("disabled={!escolhido || ocupado}"));
  });

  it("carregando, erro e dia sem horário têm resposta na tela", () => {
    for (const trecho of ["Verificando os dias com horário…", "Carregando horários…", "Nenhum horário livre nesta data. Escolha outra.", '<Aviso tom="erro">{erro}</Aviso>']) assert.ok(passo.includes(trecho), trecho);
  });

  it("dia sem horário (segundo a API) não pode ser tocado; fora da janela também não", () => {
    const dias = new Set(["2026-10-21"]);
    assert.equal(diaTocavel(situacaoDoDia("2026-10-21", "2026-10-19", "2026-11-18", dias)), true);
    assert.equal(diaTocavel(situacaoDoDia("2026-10-22", "2026-10-19", "2026-11-18", dias)), false, "sem horário");
    assert.equal(diaTocavel(situacaoDoDia("2026-11-20", "2026-10-19", "2026-11-18", dias)), false, "fora da janela");
    assert.equal(mesesDoCalendario("2026-10-19", "2026-11-18").length, 3, "outubro, novembro e o mês só para ver");
  });

  it("o contrato dos dias de reagendar é o dos dias do agendar + a janela", () => {
    const lido = diasParaReagendarSchema.parse({ mes: "2026-10", fusoHorario: "America/Sao_Paulo", duracaoMinutos: 240, datas: ["2026-10-27"], primeiraData: "2026-10-19", ultimaData: "2026-11-18" });
    assert.equal(lido.duracaoMinutos, 240);
    assert.throws(() => diasParaReagendarSchema.parse({ mes: "2026-10", fusoHorario: "x", duracaoMinutos: 60, datas: [] }), "sem a janela não vale");
  });

  it("a causa do calendário nativo visto no teste: a versão ANTIGA (já fora do código) — a folha inteira não tem campo de data e todos os caminhos usam o mesmo passo", () => {
    assert.ok(!tela.includes('type="date"') && !tela.includes("Nova data"), "nenhum campo de data na folha (cliente e profissional)");
    assert.ok(tela.includes("{agendamento && reagendando && <PassoReagendar papel={papel}"), "o único passo de reagendar");
    for (const caminho of ["../../agenda/components/area-agenda.tsx", "../../agenda/components/lista-agenda.tsx", "./agendamento-na-conversa.tsx", "../../notificacoes/components/sino-avisos.tsx"])
      assert.ok(fonte(caminho).includes("<FolhaAgendamento"), `${caminho} abre a mesma folha`);
  });
});
