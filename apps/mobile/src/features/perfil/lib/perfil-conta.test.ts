import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { SENHA_TAMANHO_MINIMO } from "@jaa/contratos";
import { formularioEmpresaPronto } from "../../empresas/lib/minhas-empresas.ts";
import { caminhoDoLink, linkPublico, origemDoSite } from "./link-publico.ts";
import { podeEnviarSenha } from "./senha.ts";

const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");

describe("link público do próprio perfil", () => {
  it("é <site>/@usuario — a mesma regra da Web, sem id interno nem parâmetro", () => {
    assert.equal(caminhoDoLink("junior"), "/@junior");
    assert.equal(linkPublico("https://jaaa.com.br", "junior"), "https://jaaa.com.br/@junior");
    assert.equal(linkPublico("https://jaaa.com.br///", "pizzariabh"), "https://jaaa.com.br/@pizzariabh");
  });

  it("o endereço do site vem da configuração; em desenvolvimento, do computador que serve o app", () => {
    assert.equal(origemDoSite({ configurada: "https://jaaa.com.br/", emDesenvolvimento: false, hostDoBundler: null }), "https://jaaa.com.br");
    assert.equal(origemDoSite({ configurada: undefined, emDesenvolvimento: true, hostDoBundler: "192.168.0.10" }), "http://192.168.0.10:3334");
    // Configurado vence o palpite local.
    assert.equal(origemDoSite({ configurada: "https://jaaa.com.br", emDesenvolvimento: true, hostDoBundler: "192.168.0.10" }), "https://jaaa.com.br");
  });

  it("sem endereço conhecido não se inventa link (app distribuído sem a variável, ou valor inválido)", () => {
    assert.equal(origemDoSite({ configurada: undefined, emDesenvolvimento: false, hostDoBundler: "192.168.0.10" }), null);
    assert.equal(origemDoSite({ configurada: "jaaa.com.br", emDesenvolvimento: false, hostDoBundler: null }), null);
    assert.equal(origemDoSite({ configurada: "  ", emDesenvolvimento: true, hostDoBundler: null }), null);
  });
});

describe("senha da conta", () => {
  const senha = "x".repeat(SENHA_TAMANHO_MINIMO);

  it("mínimo de 6: 5 não libera; 6, 7 e 8 liberam", () => {
    assert.equal(SENHA_TAMANHO_MINIMO, 6);
    assert.equal(podeEnviarSenha({ definida: false, senha: "abcde", senhaAtual: "" }), false);
    for (const tamanho of [6, 7, 8]) assert.equal(podeEnviarSenha({ definida: false, senha: "a".repeat(tamanho), senhaAtual: "" }), true, String(tamanho));
  });

  it("primeira senha: basta o tamanho mínimo", () => {
    assert.equal(podeEnviarSenha({ definida: false, senha, senhaAtual: "" }), true);
    assert.equal(podeEnviarSenha({ definida: false, senha: senha.slice(1), senhaAtual: "" }), false);
  });

  it("trocar exige a senha atual preenchida", () => {
    assert.equal(podeEnviarSenha({ definida: true, senha, senhaAtual: "" }), false);
    assert.equal(podeEnviarSenha({ definida: true, senha, senhaAtual: "atual" }), true);
  });

  it("usa as rotas da conta (Better Auth), sem cabeçalho de identidade e sem autenticação paralela", () => {
    const api = ler("./api-perfil.ts");
    assert.ok(api.includes('requisitarApi("/conta/senha", situacaoSenhaSchema)'));
    assert.ok(api.includes('requisitarApi("/conta/senha", z.unknown(), { method: "POST"'));
  });
});

describe("minhas empresas", () => {
  it("@usuario começa vazio e nada o deriva do nome (sem exemplo no placeholder); não há campo de 'endereço da loja'", () => {
    // O formulário mora no fluxo de criação (segmento → tipo → dados).
    const tela = ler("../../empresas/components/fluxo-criar-empresa.tsx");
    assert.ok(!/sugerirSlug|slugEditado/.test(tela));
    assert.ok(tela.includes('const [nomeUsuario, setNomeUsuario] = useState("")'));
    assert.ok(!tela.includes("setSlug") && !tela.includes('rotulo="Endereço da loja"'), "a rota /loja não existe");
    assert.ok(tela.includes("onChangeText={setNome}"));
    assert.ok(!/placeholder="(@seunegocio|seu-negocio|pizzaria)/.test(tela));
    assert.ok(tela.includes('placeholder="Usuário da empresa"'));
    // O endereço público é o Link do Jaa, explicado como endereço digital, com disponibilidade ao vivo.
    assert.ok(tela.includes("Link da empresa no Jaaa") && tela.includes("É o endereço digital da empresa, não o endereço físico."));
    assert.ok(tela.includes("useDisponibilidadeNomeUsuario(nomeUsuario)"));
  });

  it("criar só libera com nome e @usuario preenchidos", () => {
    assert.equal(formularioEmpresaPronto({ nome: "Pizzaria", nomeUsuario: "pizzariabh" }), true);
    assert.equal(formularioEmpresaPronto({ nome: "Pizzaria", nomeUsuario: " " }), false);
  });

  it("criar empresa abre em branco: sem valor inicial, sem dado de outra empresa e sem preenchimento automático", () => {
    const lista = ler("../../empresas/components/minhas-empresas.tsx");
    // Cada abertura MONTA o fluxo de novo (estado em branco); o fluxo começa com os campos vazios.
    assert.ok(lista.includes("onPress={abrirFormulario}") && lista.includes("{podeCriar && criando && <FluxoCriarEmpresa"));
    const tela = ler("../../empresas/components/fluxo-criar-empresa.tsx");
    assert.equal(/pizzaria/i.test(tela.replace(/\/\*[\s\S]*?\*\//g, "")), false);
    for (const estado of ['const [nome, setNome] = useState("")', 'const [nomeUsuario, setNomeUsuario] = useState("")']) assert.ok(tela.includes(estado), estado);
    assert.equal((tela.match(/\{\.\.\.SEM_PREENCHIMENTO_AUTOMATICO\}/g) ?? []).length, 3);
    // Placeholders só descrevem o campo, sem exemplo concreto.
    assert.ok(tela.includes('placeholder="Usuário da empresa"'));
  });

  it("quem já criou uma empresa vê 'Criar empresa' DESATIVADO, com o limite dito abaixo, e não abre o formulário", () => {
    const tela = ler("../../empresas/components/minhas-empresas.tsx");
    assert.ok(tela.includes('<Botao rotulo="Criar empresa" aparencia="secundario" disabled={!podeCriar} onPress={abrirFormulario} />'));
    assert.ok(tela.includes("if (!podeCriar) return;"));
    assert.ok(tela.includes("{limiteAtingido && (") && tela.includes("{AVISO_LIMITE_DE_EMPRESAS}"));
    assert.ok(tela.includes("{podeCriar && criando && <FluxoCriarEmpresa"), "o formulário só existe para quem pode criar");
    // A lista e as ações da empresa existente não dependem de poder criar.
    assert.ok(tela.includes("{empresas && empresas.length > 0 && ("));
  });

  it("nada de autorização no app: abrir relê do servidor e 'agir como' só aparece para identidade operável", () => {
    const tela = ler("../../empresas/components/minhas-empresas.tsx");
    assert.ok(tela.includes("await obterEmpresa(empresa.id)"));
    assert.ok(tela.includes("operaveis.some((identidade) => identidade.identidadeId === empresa.identidadeId)"));
    assert.ok(tela.includes("await recarregarContexto()"));
  });
});

describe("Perfil no app: os recursos de conta da Web", () => {
  const tela = ler("../components/tela-perfil.tsx");

  it("link público, Perfil profissional, senha e Minhas empresas estão na tela", () => {
    for (const trecho of ['titulo="Seu link público"', "<LinkPublico nomeUsuario={perfil.nomeUsuario} />", "<EntradaPerfilProfissional />", "<FormularioSenha />", "<MinhasEmpresas />"]) assert.ok(tela.includes(trecho), trecho);
    assert.equal(tela.includes("ficam no Jaaa Web por enquanto"), false);
  });

  it("Perfil profissional, senha e Minhas empresas são só da pessoa (agindo como empresa não aparecem)", () => {
    // A ENTRADA do Perfil Profissional (a gestão é a aba Profissional), só da pessoa.
    assert.ok(tela.includes("{!ehEmpresa && <EntradaPerfilProfissional />}"));
    assert.equal((tela.match(/\{!ehEmpresa && \(/g) ?? []).length, 2);
  });

  it("o Perfil profissional do app usa as mesmas rotas da Web", () => {
    const api = ler("../../profissional/lib/api-perfil-profissional.ts");
    const web = readFileSync(new URL("../../../../../web/src/features/profissional/lib/api-perfil-profissional.ts", import.meta.url), "utf8");
    const rotas = (fonte: string) => [...fonte.matchAll(/mutar\((["`][^,)]*)/g)].map((achado) => achado[1]).sort();
    assert.deepEqual(rotas(api), rotas(web));
    assert.ok(rotas(api).length >= 12);
  });

  it("as regras de tela do Perfil profissional da Web existem todas no app (mesmos nomes)", () => {
    const web = readFileSync(new URL("../../../../../web/src/features/profissional/lib/apresentacao-perfil-profissional.ts", import.meta.url), "utf8");
    const app = ler("../../profissional/lib/apresentacao-perfil-profissional.ts");
    const exportados = (fonte: string) => [...fonte.matchAll(/^export (?:const|function|type|interface) (\w+)/gm)].map((achado) => achado[1]);
    const faltando = exportados(web).filter((nome) => !exportados(app).includes(nome));
    assert.deepEqual(faltando, []);
  });
});
