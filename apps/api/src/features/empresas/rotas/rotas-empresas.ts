import type { Banco } from "@jaa/banco";
import {
  alterarCapacidadeEntradaSchema,
  atualizarEmpresaEntradaSchema,
  catalogoTiposEmpresaSchema,
  criarEmpresaEntradaSchema,
  definirTipoEmpresaEntradaSchema,
  MENSAGEM_LIMITE_DE_EMPRESAS,
  parametrosCapacidadeEmpresaSchema,
  type ErroApi,
  type ListaEmpresas,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { atualizarEmpresa } from "../casos-de-uso/atualizar-empresa.js";
import { criarEmpresa } from "../casos-de-uso/criar-empresa.js";
import { disponibilidadeDoNomeUsuario } from "../casos-de-uso/disponibilidade-nome-usuario.js";
import { consumirLimiteDeUso, type RegraLimiteDeUso } from "../../../lib/limite-de-uso.js";
import { alterarCapacidade, catalogoDeTipos, definirTipoDaEmpresa } from "../casos-de-uso/tipos-e-capacidades.js";
import { autorizarEmpresa } from "../lib/autorizacao-empresas.js";
import { serializarEmpresa } from "../lib/serializar-empresa.js";
import { buscarEmpresaDoUsuario, listarEmpresasDoUsuario, maximoEmpresasCriadasDaConta } from "../repositorios/repositorio-empresas.js";

const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });

function responderDadosInvalidos(resposta: FastifyReply, mensagem: string | undefined) {
  const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: mensagem ?? "Dados inválidos." };
  return resposta.code(400).send(erro);
}

// Inexistente ou sem vínculo: mesma resposta, nada é revelado sobre empresas de outras contas.
function responderEmpresaNaoEncontrada(resposta: FastifyReply) {
  const erro: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };
  return resposta.code(404).send(erro);
}

function responderTipoNaoEncontrado(resposta: FastifyReply) {
  const erro: ErroApi = { codigo: "TIPO_EMPRESA_NAO_ENCONTRADO", mensagem: "Escolha um tipo de empresa da lista." };
  return resposta.code(400).send(erro);
}

function responderDescricaoObrigatoria(resposta: FastifyReply) {
  return responderDadosInvalidos(resposta, "Descreva a atividade da empresa em poucas palavras.");
}

function responderSlugIndisponivel(resposta: FastifyReply) {
  const erro: ErroApi = { codigo: "SLUG_INDISPONIVEL", mensagem: "Este endereço de loja não está disponível." };
  return resposta.code(409).send(erro);
}

/**
 * Empresas operadas pela CONTA da sessão. Exige cadastro completo (identidade pessoal), mas a empresa
 * nunca é vinculada à identidade pessoal: o vínculo é conta ↔ empresa (membros_empresa).
 */
// Digitar o @usuario consulta no máximo ~2 vezes por segundo (espera de 400 ms); o teto só segura automação.
const LIMITE_DISPONIBILIDADE_POR_CONTA: RegraLimiteDeUso = { janelaSegundos: 60, maximo: 60 };

export function registrarRotasEmpresas(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; maximoEmpresasCriadasPorConta: number }) {
  const preHandler = exigirIdentidadeAutenticada(dependencias);

  // O @usuario (Link do Jaa) escolhido para a nova empresa está livre? Só orienta; a criação confere de novo.
  servidor.get("/empresas/disponibilidade", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const consulta = z.object({ nomeUsuario: z.string().max(40) }).safeParse(requisicao.query);
    if (!consulta.success) return responderDadosInvalidos(resposta, "Informe o @usuario.");
    const limite = await consumirLimiteDeUso(dependencias.banco, `empresa-disponibilidade:conta:${usuarioId}`, LIMITE_DISPONIBILIDADE_POR_CONTA);
    if (!limite.permitido) {
      const erro: ErroApi = { codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas consultas em pouco tempo. Aguarde um pouco." };
      return resposta.code(429).header("Retry-After", String(limite.tenteNovamenteEmSegundos)).send(erro);
    }
    return disponibilidadeDoNomeUsuario(dependencias.banco, consulta.data.nomeUsuario);
  });

  servidor.post("/empresas", { preHandler }, async (requisicao, resposta) => {
    // Proprietário = conta da sessão. Qualquer dono/papel enviado no corpo é descartado pelo schema.
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const entrada = criarEmpresaEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) return responderDadosInvalidos(resposta, entrada.error.issues[0]?.message);

    const resultado = await criarEmpresa(dependencias.banco, usuarioId, entrada.data, dependencias.maximoEmpresasCriadasPorConta);
    switch (resultado.tipo) {
      case "criada":
        return resposta.code(201).send(serializarEmpresa(resultado.empresa));
      case "ja-existente":
        return resposta.code(200).send(serializarEmpresa(resultado.empresa));
      case "slug-indisponivel":
        return responderSlugIndisponivel(resposta);
      case "limite-de-empresas": {
        const erro: ErroApi = { codigo: "LIMITE_DE_EMPRESAS_ATINGIDO", mensagem: MENSAGEM_LIMITE_DE_EMPRESAS };
        return resposta.code(409).send(erro);
      }
      case "nome-usuario-indisponivel": {
        const erro: ErroApi = { codigo: "NOME_USUARIO_INDISPONIVEL", mensagem: "Este @usuario já está em uso. Escolha outro." };
        return resposta.code(409).send(erro);
      }
      case "tipo-nao-encontrado":
        return responderTipoNaoEncontrado(resposta);
      case "descricao-obrigatoria":
        return responderDescricaoObrigatoria(resposta);
    }
  });

  // Segmentos e tipos ATIVOS, com as capacidades padrão de cada um (a tela de criação monta tudo daqui).
  servidor.get("/tipos-empresa", { preHandler }, async () => catalogoTiposEmpresaSchema.parse(await catalogoDeTipos(dependencias.banco)));
  // O mesmo catálogo para o filtro de "Tipo" da busca, que quem ainda não tem conta também usa: é dado público.
  servidor.get("/publico/tipos-empresa", async () => catalogoTiposEmpresaSchema.parse(await catalogoDeTipos(dependencias.banco)));

  // Trocar (ou escolher, na empresa antiga) o tipo: nunca remove capacidade; acrescenta as padrão do novo.
  servidor.put("/empresas/:empresaId/tipo", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    const entrada = definirTipoEmpresaEntradaSchema.safeParse(requisicao.body);
    if (!parametros.success) return responderDadosInvalidos(resposta, "Empresa inválida.");
    if (!entrada.success) return responderDadosInvalidos(resposta, entrada.error.issues[0]?.message);

    const resultado = await definirTipoDaEmpresa(dependencias.banco, usuarioId, parametros.data.empresaId, entrada.data);
    switch (resultado.tipo) {
      case "empresa-nao-encontrada":
        return responderEmpresaNaoEncontrada(resposta);
      case "tipo-nao-encontrado":
        return responderTipoNaoEncontrado(resposta);
      case "descricao-obrigatoria":
        return responderDescricaoObrigatoria(resposta);
      case "atualizada":
        return serializarEmpresa(resultado.empresa);
    }
  });

  // Ligar/desligar UMA capacidade (com as dependências; desligar recusa o que está em uso).
  servidor.put("/empresas/:empresaId/capacidades/:capacidade", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosCapacidadeEmpresaSchema.safeParse(requisicao.params);
    const entrada = alterarCapacidadeEntradaSchema.safeParse(requisicao.body);
    if (!parametros.success) return responderDadosInvalidos(resposta, "Recurso inválido.");
    if (!entrada.success) return responderDadosInvalidos(resposta, entrada.error.issues[0]?.message);

    const resultado = await alterarCapacidade(dependencias.banco, usuarioId, parametros.data.empresaId, parametros.data.capacidade, entrada.data.ativa);
    switch (resultado.tipo) {
      case "empresa-nao-encontrada":
        return responderEmpresaNaoEncontrada(resposta);
      case "com-dependentes": {
        const erro: ErroApi = { codigo: "CAPACIDADE_COM_DEPENDENTES", mensagem: resultado.mensagem };
        return resposta.code(409).send(erro);
      }
      case "em-uso": {
        const erro: ErroApi = { codigo: "CAPACIDADE_EM_USO", mensagem: resultado.mensagem };
        return resposta.code(409).send(erro);
      }
      case "atualizada":
        return serializarEmpresa(resultado.empresa);
    }
  });

  servidor.get("/empresas", { preHandler }, async (requisicao) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    // A empresa técnica de uma identidade OFICIAL (ex.: Suporte) não é negócio da conta: fora de "Minhas empresas".
    const [registros, maximo] = await Promise.all([
      listarEmpresasDoUsuario(dependencias.banco, usuarioId),
      maximoEmpresasCriadasDaConta(dependencias.banco, usuarioId, dependencias.maximoEmpresasCriadasPorConta),
    ]);
    const lista: ListaEmpresas = {
      empresas: registros.filter((empresa) => !empresa.oficial).map(serializarEmpresa),
      // Sem teto (só na preparação de testes) o campo não vai: o cliente usa a regra geral.
      ...(Number.isFinite(maximo) ? { maximoEmpresasCriadas: maximo } : {}),
    };
    return lista;
  });

  servidor.get("/empresas/:empresaId", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return responderDadosInvalidos(resposta, "Empresa inválida.");

    const { empresaId } = parametros.data;
    if (!(await autorizarEmpresa(dependencias.banco, usuarioId, empresaId, "ver-empresa"))) return responderEmpresaNaoEncontrada(resposta);
    const empresa = await buscarEmpresaDoUsuario(dependencias.banco, usuarioId, empresaId);
    return empresa ? serializarEmpresa(empresa) : responderEmpresaNaoEncontrada(resposta);
  });

  servidor.patch("/empresas/:empresaId", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    const entrada = atualizarEmpresaEntradaSchema.safeParse(requisicao.body);
    if (!parametros.success) return responderDadosInvalidos(resposta, "Empresa inválida.");
    if (!entrada.success) return responderDadosInvalidos(resposta, entrada.error.issues[0]?.message);

    const resultado = await atualizarEmpresa(dependencias.banco, usuarioId, parametros.data.empresaId, entrada.data);
    switch (resultado.tipo) {
      case "empresa-nao-encontrada":
        return responderEmpresaNaoEncontrada(resposta);
      case "slug-indisponivel":
        return responderSlugIndisponivel(resposta);
      case "atualizada":
        return serializarEmpresa(resultado.empresa);
    }
  });
}
