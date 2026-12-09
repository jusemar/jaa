import type { Banco } from "@jaa/banco";
import { alterarAtivacaoProvedorEntradaSchema, idProvedorPagamentoSchema, type ConexaoOauthIniciada, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import * as z from "zod";
import { consumirLimiteDeUso } from "../../../lib/limite-de-uso.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { alterarAtivacaoProvedor } from "../casos-de-uso/ativacao-provedor.js";
import { consultarCentralPagamentos } from "../casos-de-uso/central-pagamentos.js";
import { concluirConexaoOauth, desconectarProvedorOauth, iniciarConexaoOauth, type ResultadoConclusaoOauth } from "../casos-de-uso/conexao-oauth.js";
import type { Cifragem } from "../lib/cifragem.js";
import type { RegistroProvedoresPagamento } from "../registro-provedores.js";

const parametrosEmpresaSchema = z.object({ empresaId: z.uuid() });
const parametrosProvedorSchema = z.object({ empresaId: z.uuid(), provedor: idProvedorPagamentoSchema });
const retornoOauthSchema = z.object({ provedor: idProvedorPagamentoSchema });
// Valores conferidos no caso de uso (formato do state, tamanho do código); aqui só a forma da query.
const consultaRetornoOauthSchema = z.object({ state: z.unknown(), code: z.unknown(), error: z.unknown() }).partial();

/*
 * Mudanças na Central mexem em por onde a empresa recebe: poucas por hora bastam para quem corrige um
 * engano e limitam o estrago de uma sessão roubada. Por conta E empresa (quem não tem acesso gasta só a
 * própria cota).
 */
const LIMITE_ALTERACOES = { janelaSegundos: 3600, maximo: 30 };

const EMPRESA_NAO_ENCONTRADA: ErroApi = { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." };
const PROVEDOR_NAO_ENCONTRADO: ErroApi = { codigo: "PROVEDOR_PAGAMENTO_NAO_ENCONTRADO", mensagem: "Meio de pagamento não encontrado." };

async function limitar(banco: Banco, resposta: FastifyReply, usuarioId: string, empresaId: string): Promise<boolean> {
  const limite = await consumirLimiteDeUso(banco, `central-pagamentos:${usuarioId}:${empresaId}`, LIMITE_ALTERACOES);
  if (limite.permitido) return true;
  await resposta
    .header("retry-after", String(limite.tenteNovamenteEmSegundos))
    .code(429)
    .send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas alterações em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
  return false;
}

type ChaveRetorno = "conectado" | Extract<ResultadoConclusaoOauth, { ok: false }>["motivo"];

const TEXTO_RETORNO: Record<ChaveRetorno, { titulo: string; texto: string }> = {
  conectado: { titulo: "Conta conectada", texto: "Pronto. Volte para o Jaaa: a Central de Pagamentos já mostra a conexão." },
  ESTADO_INVALIDO: { titulo: "Link expirado", texto: "Este retorno já foi usado ou expirou. Volte para o Jaaa e conecte de novo." },
  RECUSADO_PELO_USUARIO: { titulo: "Conexão cancelada", texto: "Nada foi conectado. Volte para o Jaaa se quiser tentar de novo." },
  SEM_PERMISSAO: { titulo: "Não foi possível conectar", texto: "Sua conta não pode mais gerenciar os pagamentos desta empresa." },
  FALHA_NO_PROVEDOR: { titulo: "Não foi possível conectar", texto: "O provedor não confirmou a autorização. Volte para o Jaaa e tente de novo." },
};

// Página mínima, sem script nem dado da conta: só diz o resultado e pede para voltar ao Jaaa.
function paginaRetorno(chave: ChaveRetorno): string {
  const { titulo, texto } = TEXTO_RETORNO[chave];
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo} · Jaaa</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f7f9;color:#1f2937}main{max-width:22rem;padding:1.5rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;line-height:1.5;color:#4b5563}</style></head><body><main><h1>${titulo}</h1><p>${texto}</p><p style="margin-top:1rem;font-size:.875rem">Você já pode fechar esta aba.</p></main></body></html>`;
}

/**
 * CENTRAL DE PAGAMENTOS (Perfil → Recursos). Configurar a chave do Pix direto continua na rota dele
 * (`/empresas/:empresaId/recebimento-pix`); aqui ficam a lista, a ATIVAÇÃO de cada provedor e a conexão
 * OAuth dos provedores externos. Sem acesso e inexistente = 404.
 */
export function registrarRotasCentralPagamentos(
  servidor: FastifyInstance,
  dependencias: { banco: Banco; autenticacao: Autenticacao; provedoresPagamento: RegistroProvedoresPagamento; cifragem: Cifragem | null },
) {
  const { banco } = dependencias;
  const preHandler = exigirIdentidadeAutenticada(dependencias);

  servidor.get("/empresas/:empresaId/pagamentos/provedores", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosEmpresaSchema.safeParse(requisicao.params);
    if (!parametros.success) return resposta.code(400).send({ codigo: "DADOS_INVALIDOS", mensagem: "Empresa inválida." } satisfies ErroApi);
    const central = await consultarCentralPagamentos(dependencias, usuarioId, parametros.data.empresaId);
    return central ?? resposta.code(404).send(EMPRESA_NAO_ENCONTRADA);
  });

  servidor.put("/empresas/:empresaId/pagamentos/provedores/:provedor/ativacao", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosProvedorSchema.safeParse(requisicao.params);
    // Provedor desconhecido responde como inexistente: a API não confirma o que não está implementado.
    if (!parametros.success) return resposta.code(404).send(PROVEDOR_NAO_ENCONTRADO);
    const entrada = alterarAtivacaoProvedorEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) return resposta.code(400).send({ codigo: "DADOS_INVALIDOS", mensagem: "Informe se o meio de pagamento fica ativo." } satisfies ErroApi);
    if (!(await limitar(banco, resposta, usuarioId, parametros.data.empresaId))) return resposta;

    const resultado = await alterarAtivacaoProvedor(dependencias, usuarioId, parametros.data.empresaId, parametros.data.provedor, entrada.data.ativo);
    if (resultado.ok) return resultado.ativacao;
    if (resultado.codigo === "NAO_CONFIGURADO") {
      return resposta.code(409).send({ codigo: "PROVEDOR_PAGAMENTO_NAO_CONFIGURADO", mensagem: "Configure este meio de pagamento antes de ativar." } satisfies ErroApi);
    }
    return resposta.code(404).send(PROVEDOR_NAO_ENCONTRADO);
  });

  servidor.post("/empresas/:empresaId/pagamentos/provedores/:provedor/conexao", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosProvedorSchema.safeParse(requisicao.params);
    if (!parametros.success) return resposta.code(404).send(PROVEDOR_NAO_ENCONTRADO);
    if (!(await limitar(banco, resposta, usuarioId, parametros.data.empresaId))) return resposta;

    const resultado = await iniciarConexaoOauth(dependencias, usuarioId, parametros.data.empresaId, parametros.data.provedor);
    if (resultado.ok) return { urlAutorizacao: resultado.urlAutorizacao } satisfies ConexaoOauthIniciada;
    if (resultado.codigo === "INDISPONIVEL") {
      return resposta.code(503).send({ codigo: "PROVEDOR_PAGAMENTO_INDISPONIVEL", mensagem: "Conexão indisponível no momento." } satisfies ErroApi);
    }
    return resposta.code(404).send(PROVEDOR_NAO_ENCONTRADO);
  });

  servidor.delete("/empresas/:empresaId/pagamentos/provedores/:provedor/conexao", { preHandler }, async (requisicao, resposta) => {
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const parametros = parametrosProvedorSchema.safeParse(requisicao.params);
    if (!parametros.success) return resposta.code(404).send(PROVEDOR_NAO_ENCONTRADO);
    if (!(await limitar(banco, resposta, usuarioId, parametros.data.empresaId))) return resposta;
    if (!(await desconectarProvedorOauth(dependencias, usuarioId, parametros.data.empresaId, parametros.data.provedor))) return resposta.code(404).send(PROVEDOR_NAO_ENCONTRADO);
    return { desconectado: true };
  });

  /*
   * RETORNO DO PROVEDOR (redirect_uri cadastrado na aplicação dele). Sem sessão: quem autoriza é o `state`
   * de uso único, amarrado à conta e à empresa no início. Responde uma página simples; `code` e `state`
   * nunca vão a log, e `no-referrer` impede que vazem para outro site pelo cabeçalho Referer.
   */
  servidor.get("/pagamentos/oauth/:provedor/retorno", async (requisicao, resposta) => {
    const parametros = retornoOauthSchema.safeParse(requisicao.params);
    const consulta = consultaRetornoOauthSchema.catch({}).parse(requisicao.query);
    const resultado: ResultadoConclusaoOauth = parametros.success
      ? await concluirConexaoOauth(dependencias, parametros.data.provedor, { estado: consulta.state, codigo: consulta.code, erro: consulta.error })
      : { ok: false, motivo: "ESTADO_INVALIDO" };
    if (resultado.ok) requisicao.log.info({ empresaId: resultado.empresaId, acao: resultado.acao }, "provedor de pagamento conectado");
    else requisicao.log.warn({ motivo: resultado.motivo }, "retorno OAuth de pagamento recusado");
    return resposta
      .code(resultado.ok ? 200 : 400)
      .header("content-type", "text/html; charset=utf-8")
      .header("cache-control", "no-store")
      .header("referrer-policy", "no-referrer")
      .send(paginaRetorno(resultado.ok ? "conectado" : resultado.motivo));
  });
}
