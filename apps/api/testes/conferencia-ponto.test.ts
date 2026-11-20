import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { multipoligonoDeVertices } from "@jaa/banco/geoespacial";
import { enderecosCliente, malhasMunicipio, municipios } from "@jaa/banco/schema";
import { LIMITE_FORA_DA_CIDADE_METROS, LIMITE_LONGE_DO_NUMERO_METROS, conferenciaPontoSchema, type Coordenadas } from "@jaa/contratos";
import { count, eq, inArray } from "drizzle-orm";
import { conferirPonto } from "../src/features/enderecos/casos-de-uso/conferir-ponto.js";
import type { GeocodificadorEndereco } from "../src/features/enderecos/lib/geocodificador.js";
import { como, criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * CONFERÊNCIA DO PONTO: aviso (nunca bloqueio) quando o marcador está FORA DA CIDADE digitada (malha oficial)
 * ou LONGE DO NÚMERO que o geocodificador encontrou com rua e número. Municípios e malhas FICTÍCIOS, longe de
 * qualquer coordenada usada por outros testes; nada é gravado pela conferência.
 */
const ctx = criarAmbienteIntegracao({ telefones: ["+5531987652901", "+5531987652902"], prefixoIp: "198.18.149." });
let pessoa: Pessoa;
let empresaIdentidadeId = "";

const CIDADE_A = { codigoIbge: "0000091", nome: "Cidade Conferência A (teste)", uf: "MG" };
const CIDADE_B = { codigoIbge: "0000092", nome: "Cidade Conferência B (teste)", uf: "MG" };
// Dois quadrados vizinhos de ~0,2° (≈ 21 km): A à oeste de -40,0 e B a leste.
const quadrado = (oeste: number, leste: number) => [
  { latitude: -16.1, longitude: oeste },
  { latitude: -16.1, longitude: leste },
  { latitude: -15.9, longitude: leste },
  { latitude: -15.9, longitude: oeste },
];
const DENTRO_DE_A: Coordenadas = { latitude: -16.0, longitude: -40.1 };
// ~0,0018° de longitude ≈ 190 m além da divisa: dentro de B, mas na folga.
const NA_DIVISA: Coordenadas = { latitude: -16.0, longitude: -39.9982 };
const DENTRO_DE_B: Coordenadas = { latitude: -16.0, longitude: -39.9 };
const endereco = { cep: "39000-000", logradouro: "Rua da Conferência", numero: "3368", bairro: "Centro", cidade: "Cidade Conferência A (teste)", uf: "MG" };

const conferir = (quem: Pessoa | null, corpo: unknown) => ctx.api(quem, "POST", "/enderecos/conferencia-ponto", corpo);

before(async () => {
  await ctx.iniciar();
  pessoa = await ctx.criarPessoa(0, "conf_ponto_pessoa", "Pessoa da Conferência");
  await ctx.banco.insert(municipios).values([CIDADE_A, CIDADE_B]);
  await ctx.banco.insert(malhasMunicipio).values([
    { codigoIbge: CIDADE_A.codigoIbge, versao: "2025", geometria: multipoligonoDeVertices([quadrado(-40.2, -40.0)]), fonte: "fixture de teste (não é malha do IBGE)", vigente: true },
    { codigoIbge: CIDADE_B.codigoIbge, versao: "2025", geometria: multipoligonoDeVertices([quadrado(-40.0, -39.8)]), fonte: "fixture de teste (não é malha do IBGE)", vigente: true },
  ]);
  const empresa = await ctx.api(pessoa, "POST", "/empresas", { nome: "Loja da Conferência", nomeUsuario: "conf_ponto_loja", slug: "conf-ponto-loja" });
  assert.equal(empresa.statusCode, 201, empresa.body);
  empresaIdentidadeId = String(empresa.json().identidadeId);
});

after(async () => {
  await ctx.banco.delete(municipios).where(inArray(municipios.codigoIbge, [CIDADE_A.codigoIbge, CIDADE_B.codigoIbge]));
  await ctx.encerrar();
});

describe("conferência do ponto: cidade (malha oficial)", () => {
  it("ponto dentro da cidade digitada: nenhum aviso", async () => {
    const resposta = await conferir(pessoa, { endereco, coordenadas: DENTRO_DE_A });
    assert.equal(resposta.statusCode, 200, resposta.body);
    assert.deepEqual(conferenciaPontoSchema.parse(resposta.json()), { aviso: null });
  });

  it("ponto em outra cidade, além da folga: avisa onde o ponto está e a cidade do endereço", async () => {
    const { aviso } = conferenciaPontoSchema.parse((await conferir(pessoa, { endereco, coordenadas: DENTRO_DE_B })).json());
    assert.equal(aviso?.motivo, "fora-da-cidade");
    assert.ok(aviso?.motivo === "fora-da-cidade");
    assert.equal(aviso.cidadeInformada, "Cidade Conferência A (teste)/MG");
    assert.equal(aviso.cidadeDoPonto, "Cidade Conferência B (teste)/MG");
    assert.ok(aviso.distanciaMetros > LIMITE_FORA_DA_CIDADE_METROS);
  });

  it("divisa: poucos metros dentro da cidade vizinha não é aviso", async () => {
    assert.deepEqual((await conferir(pessoa, { endereco, coordenadas: NA_DIVISA })).json(), { aviso: null });
  });

  it("cidade digitada sem acento/caixa é reconhecida; cidade desconhecida ou sem malha não gera aviso", async () => {
    const semAcento = { ...endereco, cidade: "cidade conferencia a (TESTE)" };
    assert.equal((await conferir(pessoa, { endereco: semAcento, coordenadas: DENTRO_DE_B })).json().aviso?.motivo, "fora-da-cidade");
    assert.deepEqual((await conferir(pessoa, { endereco: { ...endereco, cidade: "Cidade Que Não Existe" }, coordenadas: DENTRO_DE_B })).json(), { aviso: null });
    assert.deepEqual((await conferir(pessoa, { endereco: { ...endereco, uf: "SP" }, coordenadas: DENTRO_DE_B })).json(), { aviso: null }, "mesmo nome em outra UF não é a cidade digitada");
  });

  it("só pessoa com conta; empresa não tem agenda de consumidor; nada é gravado", async () => {
    const [antes] = await ctx.banco.select({ total: count() }).from(enderecosCliente).where(eq(enderecosCliente.identidadeId, pessoa.identidadeId));
    assert.equal((await conferir(null, { endereco, coordenadas: DENTRO_DE_A })).statusCode, 401);
    assert.equal((await conferir(como(pessoa, empresaIdentidadeId), { endereco, coordenadas: DENTRO_DE_A })).statusCode, 403);
    assert.equal((await conferir(pessoa, { endereco: { ...endereco, numero: "" }, coordenadas: DENTRO_DE_A })).statusCode, 400);
    assert.equal((await conferir(pessoa, { endereco, coordenadas: { latitude: 200, longitude: 0 } })).statusCode, 400);
    const [depois] = await ctx.banco.select({ total: count() }).from(enderecosCliente).where(eq(enderecosCliente.identidadeId, pessoa.identidadeId));
    assert.equal(depois?.total, antes?.total);
  });
});

describe("conferência do ponto: número (geocodificador)", () => {
  const comNumero = (ponto: Coordenadas | null): GeocodificadorEndereco & { chamadas: number } => {
    const falso = { disponivel: true, chamadas: 0, sugerir: async () => null, localizarNumero: async () => (falso.chamadas++, ponto) };
    return falso;
  };
  // Na mesma latitude, 0,01° de longitude ≈ 1,07 km.
  const NUMERO: Coordenadas = { latitude: -16.0, longitude: -40.12 };

  it("ponto perto do número encontrado: nenhum aviso; longe: avisa com o endereço e a distância", async () => {
    const perto = { latitude: -16.0, longitude: -40.123 }; // ≈ 320 m
    assert.deepEqual(await conferirPonto(ctx.banco, comNumero(NUMERO), { endereco, coordenadas: perto }), { aviso: null });
    const resultado = await conferirPonto(ctx.banco, comNumero(NUMERO), { endereco, coordenadas: { latitude: -16.0, longitude: -40.14 } });
    assert.equal(resultado.aviso?.motivo, "longe-do-numero");
    assert.ok(resultado.aviso?.motivo === "longe-do-numero");
    assert.equal(resultado.aviso.enderecoInformado, "Rua da Conferência, 3368");
    assert.ok(resultado.aviso.distanciaMetros > LIMITE_LONGE_DO_NUMERO_METROS && resultado.aviso.distanciaMetros < 2300);
  });

  it("sem número encontrado, sem geocodificador ou sem o método: nenhum aviso (informação insuficiente)", async () => {
    const longe = { latitude: -16.0, longitude: -40.19 };
    assert.deepEqual(await conferirPonto(ctx.banco, comNumero(null), { endereco, coordenadas: longe }), { aviso: null });
    assert.deepEqual(await conferirPonto(ctx.banco, { disponivel: false, sugerir: async () => null }, { endereco, coordenadas: longe }), { aviso: null });
    assert.deepEqual(await conferirPonto(ctx.banco, { disponivel: true, sugerir: async () => NUMERO }, { endereco, coordenadas: longe }), { aviso: null });
  });

  it("aviso de cidade vem primeiro e dispensa o serviço externo", async () => {
    const geocodificador = comNumero(NUMERO);
    const resultado = await conferirPonto(ctx.banco, geocodificador, { endereco, coordenadas: DENTRO_DE_B });
    assert.equal(resultado.aviso?.motivo, "fora-da-cidade");
    assert.equal(geocodificador.chamadas, 0);
  });
});
