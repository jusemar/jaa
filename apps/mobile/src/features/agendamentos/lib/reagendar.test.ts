import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { diaTocavel, mesesDoCalendario, situacaoDoDia } from "../../agendar/lib/fluxo-agendar.ts";

/*
 * REAGENDAR no app com o MESMO calendário do agendar (paridade com a Web): sem campo DD/MM/AAAA; os
 * dias vêm da API (`/…/:id/dias`), o dia escolhido traz os horários e "Confirmar" troca.
 */
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
const tela = ler("../components/area-agendamentos.tsx");
const passo = tela.slice(tela.indexOf("function Reagendar("));
const api = ler("./api-agendamentos.ts");
const web = readFileSync(new URL("../../../../../web/src/features/agendamentos/components/area-agendamentos.tsx", import.meta.url), "utf8");

describe("reagendar no app: calendário inteligente", () => {
  it("sem campo de data digitada: usa o Calendario exportado do agendar (o mesmo componente)", () => {
    assert.ok(!passo.includes("DD/MM/AAAA") && !passo.includes("mascararData") && !passo.includes("CampoTexto"));
    assert.ok(tela.includes('import { Calendario, FluxoAgendar } from "@/features/agendar/components/fluxo-agendar";'));
    assert.ok(ler("../../agendar/components/fluxo-agendar.tsx").includes("export function Calendario({"));
    assert.ok(passo.includes("<Calendario") && passo.includes("mesesDoCalendario(janela.primeiraData, janela.ultimaData)"));
  });

  it("dias da API por mês (com a janela), horários do dia, confirmação e releitura quando recusado", () => {
    assert.match(api, /`\$\{base\(papel\)\}\/\$\{id\}\/dias\?mes=\$\{encodeURIComponent\(mes\)\}`, diasParaReagendarSchema/);
    for (const trecho of ["diasParaReagendar(papel, agendamento.id, chaveMes)", "horariosParaReagendar(papel, agendamento.id, data)", "reagendar(papel, agendamento.id, escolhido)", "setReleitura((atual) => atual + 1)"])
      assert.ok(passo.includes(trecho), trecho);
  });

  it("carregando, erro e dia sem horário; dia sem horário não é tocável", () => {
    for (const trecho of ["Verificando os dias com horário…", "Carregando horários…", "Nenhum horário livre nesta data. Escolha outra.", '<Aviso tom="erro">{erro}</Aviso>']) assert.ok(passo.includes(trecho), trecho);
    assert.equal(diaTocavel(situacaoDoDia("2026-10-22", "2026-10-19", "2026-11-18", new Set(["2026-10-21"]))), false);
    assert.equal(mesesDoCalendario("2026-10-19", "2026-11-18").length, 3);
  });

  it("paridade com a Web: as mesmas chamadas, na mesma ordem de passos", () => {
    const passoWeb = web.slice(web.indexOf("function PassoReagendar("));
    for (const trecho of ["diasParaReagendar(papel, agendamento.id, chaveMes)", "horariosParaReagendar(papel, agendamento.id, data)", "reagendar(papel, agendamento.id, escolhido)", "<Calendario"]) assert.ok(passoWeb.includes(trecho), `web: ${trecho}`);
  });
});
