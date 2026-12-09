import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProvedorPagamentoDisponivel } from "@jaa/contratos";
import { estadoDoProvedor } from "./estado-do-provedor.ts";

const pix: ProvedorPagamentoDisponivel = {
  id: "pix_direto",
  nome: "Pix direto",
  descricao: "Direto na conta da sua chave Pix.",
  capacidades: ["pix", "qr_code", "copia_e_cola", "confirmacao_manual"],
  tipoConexao: "chave_pix",
  liberadoParaUso: true,
  ativo: true,
  aviso: null,
  conexao: { situacao: "configurada", atualizadaEm: "2026-12-08T12:00:00.000Z", modoTeste: null },
};
const mp: ProvedorPagamentoDisponivel = { ...pix, id: "mercado_pago", tipoConexao: "oauth", capacidades: ["pix"], conexao: { situacao: "nao_configurada", atualizadaEm: null, modoTeste: null } };

describe("estado do provedor no cartão compacto", () => {
  it("configurado: selo de configuração, sem ação principal, interruptor (sem selo 'Ativo' repetido)", () => {
    const estado = estadoDoProvedor(pix);
    assert.deepEqual(estado.configuracao, { texto: "Configurado", tom: "marca" });
    assert.equal("ativacao" in estado, false);
    assert.equal(estado.acaoPrincipal, null);
    assert.equal(estado.podeAlternar, true);
    assert.deepEqual(estado.recursos, ["Pix", "QR Code", "Pix Copia e Cola", "Confirmação manual"]);
  });

  it("configurado e desativado: a configuração continua (o interruptor mostra a ativação)", () => {
    const estado = estadoDoProvedor({ ...pix, ativo: false });
    assert.equal(estado.configuracao.texto, "Configurado");
    assert.equal(estado.podeAlternar, true);
  });

  it("não configurado: sem interruptor; a ação é configurar", () => {
    const estado = estadoDoProvedor({ ...pix, conexao: { situacao: "nao_configurada", atualizadaEm: null, modoTeste: null } });
    assert.equal(estado.podeAlternar, false);
    assert.deepEqual(estado.acaoPrincipal, { tipo: "configurar", texto: "Configurar" });
  });

  it("OAuth: conectar, conectado (com selo de teste) e expirado (reconectar)", () => {
    assert.deepEqual(estadoDoProvedor(mp).acaoPrincipal, { tipo: "conectar", texto: "Conectar" });
    assert.equal(estadoDoProvedor(mp).configuracao.texto, "Não conectado");
    const conectado = estadoDoProvedor({ ...mp, conexao: { situacao: "configurada", atualizadaEm: "2026-12-08T12:00:00.000Z", modoTeste: true } });
    assert.equal(conectado.configuracao.texto, "Conectado");
    assert.equal(conectado.teste, true);
    const expirado = estadoDoProvedor({ ...mp, conexao: { situacao: "expirada", atualizadaEm: "2026-12-08T12:00:00.000Z", modoTeste: true } });
    assert.deepEqual(expirado.configuracao, { texto: "Expirado", tom: "atencao" });
    assert.deepEqual(expirado.acaoPrincipal, { tipo: "reconectar", texto: "Reconectar" });
    assert.equal(expirado.podeAlternar, true);
    const revogado = estadoDoProvedor({ ...mp, conexao: { situacao: "revogada", atualizadaEm: "2026-12-08T12:00:00.000Z", modoTeste: false } });
    assert.deepEqual(revogado.configuracao, { texto: "Autorização desfeita", tom: "atencao" });
    assert.deepEqual(revogado.acaoPrincipal, { tipo: "reconectar", texto: "Reconectar" });
  });
});
