import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  avisoDoPonto,
  conferirPontoEntradaSchema,
  passoAoConfirmar,
  textoAvisoLocalizacao,
  CAMPOS_ESTRUTURAIS_ENDERECO,
  alteracaoInvalidaLocalizacao,
  confirmarLocalizacaoEntradaSchema,
  enderecoClienteSchema,
  enderecoPrincipalConfirmado,
  criarEnderecoEntradaSchema,
  enderecoTemLocalizacaoConfirmada,
  formatarCep,
  formatarEnderecoResumido,
  rotuloEndereco,
} from "./endereco.ts";

const base = {
  apelido: "Casa",
  cep: "30123-000",
  logradouro: "Rua das Flores",
  numero: "150",
  complemento: "Apto 302",
  bairro: "Centro",
  cidade: "Belo Horizonte",
  uf: "MG",
  pontoReferencia: "Portão azul",
};

describe("cadastro de endereço", () => {
  it("normaliza CEP para dígitos e mantém o texto do cliente", () => {
    const endereco = criarEnderecoEntradaSchema.parse(base);
    assert.equal(endereco.cep, "30123000");
    assert.equal(endereco.logradouro, "Rua das Flores");
    assert.equal(endereco.numero, "150");
  });

  it("campos opcionais vazios viram null, nunca string vazia", () => {
    const endereco = criarEnderecoEntradaSchema.parse({ ...base, complemento: "  ", pontoReferencia: "" });
    assert.equal(endereco.complemento, null);
    assert.equal(endereco.pontoReferencia, null);
  });

  it("apelido é opcional: vazio ou ausente vira null; acima de 40 caracteres é recusado", () => {
    assert.equal(criarEnderecoEntradaSchema.parse({ ...base, apelido: "" }).apelido, null);
    const { apelido: _sem, ...semApelido } = base;
    assert.equal(criarEnderecoEntradaSchema.parse(semApelido).apelido, null);
    assert.equal(criarEnderecoEntradaSchema.parse(base).apelido, "Casa");
    assert.equal(criarEnderecoEntradaSchema.safeParse({ ...base, apelido: "x".repeat(41) }).success, false);
  });

  it("sem apelido, a tela chama o endereço pelo próprio endereço (nunca 'null')", () => {
    assert.equal(rotuloEndereco({ ...base, apelido: null }), "Rua das Flores, 150 — Apto 302");
    assert.equal(rotuloEndereco({ ...base, apelido: "Casa" }), "Casa");
  });

  it("recusa endereço incompleto, CEP inválido e UF inexistente", () => {
    assert.equal(criarEnderecoEntradaSchema.safeParse({ ...base, logradouro: "  " }).success, false);
    assert.equal(criarEnderecoEntradaSchema.safeParse({ ...base, numero: "" }).success, false);
    assert.equal(criarEnderecoEntradaSchema.safeParse({ ...base, cep: "3012" }).success, false);
    assert.equal(criarEnderecoEntradaSchema.safeParse({ ...base, uf: "XX" }).success, false);
  });
});

describe("coordenadas confirmadas", () => {
  it("aceita ponto válido com precisão de navegação", () => {
    const ponto = confirmarLocalizacaoEntradaSchema.parse({ latitude: -19.9191249, longitude: -43.9386015 });
    assert.equal(ponto.latitude, -19.9191249);
  });

  it("recusa latitude, longitude e valores não finitos fora da faixa", () => {
    for (const invalido of [
      { latitude: 91, longitude: 0 },
      { latitude: -91, longitude: 0 },
      { latitude: 0, longitude: 181 },
      { latitude: 0, longitude: -181 },
      { latitude: Number.NaN, longitude: 0 },
      { latitude: Number.POSITIVE_INFINITY, longitude: 0 },
      { latitude: "-19.9", longitude: -43.9 },
    ]) {
      assert.equal(confirmarLocalizacaoEntradaSchema.safeParse(invalido).success, false, JSON.stringify(invalido));
    }
  });

  it("só há localização confirmada com coordenadas E data de confirmação", () => {
    assert.equal(enderecoTemLocalizacaoConfirmada({ latitude: -19.9, longitude: -43.9, localizacaoConfirmadaEm: "2026-09-16T12:00:00.000Z" }), true);
    assert.equal(enderecoTemLocalizacaoConfirmada({ latitude: -19.9, longitude: -43.9, localizacaoConfirmadaEm: null }), false);
    assert.equal(enderecoTemLocalizacaoConfirmada({ latitude: null, longitude: null, localizacaoConfirmadaEm: null }), false);
  });
});

describe("regra central de invalidação da confirmação", () => {
  it("mudar qualquer campo estrutural invalida o ponto confirmado", () => {
    for (const campo of CAMPOS_ESTRUTURAIS_ENDERECO) {
      const novo = { ...base, [campo]: campo === "uf" ? "SP" : `${base[campo] ?? ""} alterado` };
      assert.equal(alteracaoInvalidaLocalizacao(base, novo), true, campo);
    }
  });

  it("apelido é etiqueta pessoal: 'Casa' → 'Minha casa' preserva o ponto", () => {
    assert.equal(alteracaoInvalidaLocalizacao(base, { ...base, apelido: "Minha casa" }), false);
  });

  it("diferença só de caixa ou espaço não invalida", () => {
    assert.equal(alteracaoInvalidaLocalizacao(base, { ...base, logradouro: "  rua   das flores " }), false);
  });

  it("preencher ou apagar complemento invalida (pode ser outra entrada física)", () => {
    assert.equal(alteracaoInvalidaLocalizacao(base, { ...base, complemento: null }), true);
    assert.equal(alteracaoInvalidaLocalizacao({ ...base, complemento: null }, { ...base, complemento: "Casa 2 dos fundos" }), true);
  });
});

describe("exibição", () => {
  it("resume o endereço como o cliente cadastrou e formata o CEP", () => {
    assert.equal(formatarEnderecoResumido(base), "Rua das Flores, 150 — Apto 302");
    assert.equal(formatarEnderecoResumido({ ...base, complemento: null }), "Rua das Flores, 150");
    assert.equal(formatarCep("30123000"), "30123-000");
  });
});

describe("endereço principal", () => {
  const base = { latitude: -19.9, longitude: -43.9, localizacaoConfirmadaEm: "2026-11-19T00:00:00.000Z" };

  it("resposta de servidor anterior à 0077 (sem o campo) é lida como não principal", () => {
    const antigo = {
      id: "0199b000-0000-7000-8000-0000000000a1",
      cep: "30123000",
      logradouro: "Rua das Flores",
      numero: "150",
      bairro: "Centro",
      cidade: "Belo Horizonte",
      uf: "MG",
      apelido: null,
      complemento: null,
      pontoReferencia: null,
      ...base,
      criadoEm: "2026-11-19T00:00:00.000Z",
      atualizadoEm: "2026-11-19T00:00:00.000Z",
    };
    assert.equal(enderecoClienteSchema.parse(antigo).principal, false);
  });

  it("só o principal com ponto confirmado pode ser proposto sozinho", () => {
    assert.equal(enderecoPrincipalConfirmado([{ ...base, principal: false }]), null);
    assert.equal(enderecoPrincipalConfirmado([{ principal: true, latitude: null, longitude: null, localizacaoConfirmadaEm: null }]), null);
    const principal = { ...base, principal: true };
    assert.equal(enderecoPrincipalConfirmado([{ ...base, principal: false }, principal]), principal);
  });
});

describe("conferência do ponto (aviso de localização)", () => {
  const ponto = { latitude: -19.9, longitude: -43.9 };
  const outro = { latitude: -19.8, longitude: -43.9 };
  const aviso = { motivo: "longe-do-numero" as const, enderecoInformado: "Avenida Perimetral, 3368", distanciaMetros: 2340 };

  it("textos dizem onde está o ponto e o que o endereço informa, sem impedir salvar", () => {
    assert.equal(
      textoAvisoLocalizacao(aviso),
      "O ponto marcado está a cerca de 2,3 km de onde o mapa encontra Avenida Perimetral, 3368. Confira o marcador: arraste-o até o local certo ou salve assim mesmo, se estiver correto.",
    );
    assert.match(textoAvisoLocalizacao({ motivo: "fora-da-cidade", cidadeInformada: "Belo Horizonte/MG", cidadeDoPonto: "Contagem/MG", distanciaMetros: 3200 }), /fica em Contagem\/MG, mas o endereço informa Belo Horizonte\/MG/);
    assert.match(textoAvisoLocalizacao({ motivo: "fora-da-cidade", cidadeInformada: "Belo Horizonte/MG", cidadeDoPonto: null, distanciaMetros: 850 }), /a cerca de 850 m de Belo Horizonte\/MG/);
  });

  it("primeiro toque confere; com aviso do MESMO ponto, o segundo salva; mexer no ponto confere de novo", () => {
    assert.equal(passoAoConfirmar(null, ponto), "conferir");
    const feita = { ponto, aviso };
    assert.equal(avisoDoPonto(feita, ponto), aviso);
    assert.equal(passoAoConfirmar(feita, ponto), "confirmar", "salvar assim mesmo");
    assert.equal(avisoDoPonto(feita, outro), null, "o aviso era do ponto antigo");
    assert.equal(passoAoConfirmar(feita, outro), "conferir");
    assert.equal(passoAoConfirmar({ ponto, aviso: null }, ponto), "confirmar");
  });

  it("entrada: só o texto que localiza e uma coordenada válida", () => {
    const endereco = { cep: "30640-010", logradouro: "Rua A", numero: "10", bairro: "Barreiro", cidade: "Belo Horizonte", uf: "MG" };
    assert.equal(conferirPontoEntradaSchema.safeParse({ endereco, coordenadas: ponto }).success, true);
    assert.equal(conferirPontoEntradaSchema.safeParse({ endereco: { ...endereco, numero: "" }, coordenadas: ponto }).success, false);
    assert.equal(conferirPontoEntradaSchema.safeParse({ endereco, coordenadas: { latitude: 200, longitude: 0 } }).success, false);
  });
});

