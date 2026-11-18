import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { rateLimits } from "@jaa/banco/schema";
import { like } from "drizzle-orm";
import { criarAmbienteIntegracao, type Pessoa } from "./apoio/integracao.js";

/*
 * ENTRAR COM IDENTIFICADOR (celular OU @usuario) + SENHA.
 *
 * O OTP continua sendo o cadastro e a recuperação: quem nunca definiu senha não perde o acesso.
 * Nenhum sistema paralelo — a sessão e o cookie continuam sendo os do Better Auth.
 */

const TELEFONES = ["+5531987665001", "+5531987665002", "+5531987665003"];
const SENHA = "senha-boa-do-jaa-2026";

const ctx = criarAmbienteIntegracao({
  telefones: TELEFONES,
  prefixoIp: "198.51.105.",
});

let joao: Pessoa;
let semSenha: Pessoa;
let curta: Pessoa;

const entrar = (identificador: string, senha: string) =>
  ctx.api(null, "POST", "/autenticacao/entrar", { identificador, senha });

before(async () => {
  await ctx.iniciar();
  // Cadastro continua por OTP: a senha só existe depois, por escolha da pessoa.
  joao = await ctx.criarPessoa(0, "joao_senha", "João Senha");
  semSenha = await ctx.criarPessoa(1, "sem_senha", "Sem Senha");
  curta = await ctx.criarPessoa(2, "senha_curta", "Senha Curta");
});

after(async () => {
  await ctx.encerrar();
});

describe("definir a senha depois do cadastro por OTP", () => {
  it("a conta nasce sem senha e a tela sabe disso", async () => {
    const situacao = await ctx.api(joao, "GET", "/conta/senha");
    assert.equal(situacao.statusCode, 200, situacao.body);
    assert.deepEqual(situacao.json(), { definida: false });
  });

  it("senha curta demais é recusada antes de chegar ao banco", async () => {
    const fraca = await ctx.api(joao, "POST", "/conta/senha", { senha: "123" });
    assert.equal(fraca.statusCode, 400, fraca.body);
    assert.equal(fraca.json().codigo, "SENHA_FRACA");
    assert.equal(
      (await ctx.api(joao, "GET", "/conta/senha")).json().definida,
      false,
    );
  });

  it("define a primeira senha", async () => {
    const definida = await ctx.api(joao, "POST", "/conta/senha", {
      senha: SENHA,
    });
    assert.equal(definida.statusCode, 200, definida.body);
    assert.equal(
      (await ctx.api(joao, "GET", "/conta/senha")).json().definida,
      true,
    );
  });

  it("trocar a senha EXIGE a senha atual: sessão aberta não basta", async () => {
    const semAtual = await ctx.api(joao, "POST", "/conta/senha", {
      senha: "outra-senha-qualquer",
    });
    assert.equal(semAtual.statusCode, 409, semAtual.body);
    assert.equal(semAtual.json().codigo, "SENHA_JA_DEFINIDA");
    // A senha antiga continua valendo: nada foi sobrescrito.
    assert.equal((await entrar("joao_senha", SENHA)).statusCode, 200);

    const errada = await ctx.api(joao, "POST", "/conta/senha", {
      senha: "outra-senha-qualquer",
      senhaAtual: "nao-e-essa",
    });
    assert.notEqual(errada.statusCode, 200);
  });

  it("sem sessão não se define senha de ninguém", async () => {
    assert.equal(
      (await ctx.api(null, "POST", "/conta/senha", { senha: SENHA }))
        .statusCode,
      401,
    );
    assert.equal((await ctx.api(null, "GET", "/conta/senha")).statusCode, 401);
  });
});

describe("entrar com telefone ou @usuario", () => {
  it("entra pelo @usuario e cria sessão de verdade", async () => {
    const resposta = await entrar("joao_senha", SENHA);
    assert.equal(resposta.statusCode, 200, resposta.body);
    const cookie = resposta.cookies.find(
      (c) => c.name === "better-auth.session_token",
    );
    assert.ok(
      cookie?.value,
      "a sessão é o cookie do Better Auth, não um token próprio",
    );

    // A sessão vale de verdade nas rotas do Jaa.
    const conta = await ctx.api(
      { ...joao, cookie: `${cookie.name}=${cookie.value}` },
      "GET",
      "/perfil",
    );
    assert.equal(conta.statusCode, 200);
    assert.equal(conta.json().nomeUsuario, "joao_senha");
  });

  it("GET /health responde só que o processo está de pé, sem sessão e sem segredo", async () => {
    const resposta = await fetch(`${ctx.urlServidor}/health`);
    assert.equal(resposta.status, 200);
    assert.deepEqual(await resposta.json(), { status: "ok" });
  });

  it("o app Mobile (sem Origin, com expo-origin) entra por senha e a sessão vale em /conta/contexto", async () => {
    // Exatamente o que o `expoClient` do Better Auth manda: nada de Origin, `expo-origin` com o scheme.
    const resposta = await fetch(`${ctx.urlServidor}/autenticacao/entrar`, {
      method: "POST",
      headers: { "content-type": "application/json", "expo-origin": "jaa-dev://" },
      body: JSON.stringify({ identificador: "@joao_senha", senha: SENHA }),
    });
    assert.equal(resposta.status, 200, await resposta.clone().text());
    // O plugin do Expo guarda o cookie a partir do `set-cookie` desta resposta.
    const sessao = resposta.headers.getSetCookie().find((cookie) => cookie.startsWith("better-auth.session_token="));
    assert.ok(sessao, "a resposta traz o cookie de sessão do Better Auth");

    const contexto = await fetch(`${ctx.urlServidor}/conta/contexto`, { headers: { cookie: sessao.split(";")[0] as string } });
    assert.equal(contexto.status, 200);
    assert.equal(((await contexto.json()) as { identidadePessoal: { nomeUsuario: string } }).identidadePessoal.nomeUsuario, "joao_senha");
  });

  it("entra pelo celular, com ou sem máscara, com ou sem @ no identificador", async () => {
    assert.equal((await entrar("(31) 98766-5001", SENHA)).statusCode, 200);
    assert.equal((await entrar("+5531987665001", SENHA)).statusCode, 200);
    assert.equal((await entrar("@joao_senha", SENHA)).statusCode, 200);
    assert.equal(
      (await entrar("JOAO_SENHA", SENHA)).statusCode,
      200,
      "@usuario é canônico em minúsculas",
    );
  });

  it("senha errada, @usuario inexistente e conta sem senha respondem IGUAL", async () => {
    const senhaErrada = await entrar("joao_senha", "nao-e-a-senha-dele");
    const inexistente = await entrar("ninguem_aqui", SENHA);
    const contaSemSenha = await entrar("sem_senha", SENHA);

    for (const resposta of [senhaErrada, inexistente, contaSemSenha]) {
      assert.equal(resposta.statusCode, 401, resposta.body);
      assert.equal(resposta.json().codigo, "CREDENCIAIS_INVALIDAS");
      assert.equal(
        resposta.cookies.some(
          (c) => c.name === "better-auth.session_token" && c.value,
        ),
        false,
      );
    }
    // A mensagem não distingue os casos: descobrir quem está no Jaa não pode ser de graça.
    assert.equal(inexistente.json().codigo, "CREDENCIAIS_INVALIDAS");
  });

  it("quem nunca definiu senha continua entrando por OTP", async () => {
    assert.equal((await ctx.api(semSenha, "GET", "/perfil")).statusCode, 200);
    assert.equal(
      (await ctx.api(semSenha, "GET", "/conta/senha")).json().definida,
      false,
    );
  });

  it("identificador vazio é erro de dados, não tentativa de login", async () => {
    const vazio = await ctx.api(null, "POST", "/autenticacao/entrar", {
      identificador: "   ",
      senha: SENHA,
    });
    assert.equal(vazio.statusCode, 400);
    assert.equal(vazio.json().codigo, "DADOS_INVALIDOS");
  });

  it("o @usuario de uma EMPRESA não é uma conta e não entra", async () => {
    const empresa = await ctx.api(joao, "POST", "/empresas", {
      nome: "Loja do João",
      nomeUsuario: "loja_do_joao",
      slug: "loja-do-joao",
    });
    assert.equal(empresa.statusCode, 201, empresa.body);
    assert.equal((await entrar("loja_do_joao", SENHA)).statusCode, 401);
  });
});

describe("senha mínima de 6 caracteres, igual no contrato e no Better Auth", () => {
  // Os testes acima já entraram várias vezes deste IP de teste (limite do Better Auth, 10 por minuto): zera só ele.
  before(() => ctx.banco.delete(rateLimits).where(like(rateLimits.key, "198.51.105.%")));

  it("5 caracteres: recusada com a mensagem do mínimo, e nada é gravado", async () => {
    const cinco = await ctx.api(curta, "POST", "/conta/senha", { senha: "abc12" });
    assert.equal(cinco.statusCode, 400, cinco.body);
    assert.deepEqual([cinco.json().codigo, cinco.json().mensagem], ["SENHA_FRACA", "A senha deve ter pelo menos 6 caracteres."]);
    assert.equal((await ctx.api(curta, "GET", "/conta/senha")).json().definida, false);
  });

  it("exatamente 6: o Better Auth aceita (setPassword) e dá para entrar com ela", async () => {
    const seis = await ctx.api(curta, "POST", "/conta/senha", { senha: "abc123" });
    assert.equal(seis.statusCode, 200, seis.body);
    assert.equal((await entrar("senha_curta", "abc123")).statusCode, 200);
  });

  it("trocar para 5 é recusado; para 7 o Better Auth aceita (change-password) e a nova vale", async () => {
    const cinco = await ctx.api(curta, "POST", "/conta/senha", { senha: "xyz12", senhaAtual: "abc123" });
    assert.equal(cinco.statusCode, 400, cinco.body);
    assert.equal((await entrar("senha_curta", "abc123")).statusCode, 200, "a senha de 6 continua");

    const sete = await ctx.api(curta, "POST", "/conta/senha", { senha: "xyz1234", senhaAtual: "abc123" });
    assert.equal(sete.statusCode, 200, sete.body);
    assert.equal((await entrar("senha_curta", "xyz1234")).statusCode, 200);
    assert.notEqual((await entrar("senha_curta", "abc123")).statusCode, 200);
  });

  it("senhas longas de contas existentes continuam entrando", async () => {
    assert.equal((await entrar("joao_senha", SENHA)).statusCode, 200);
  });
});
