import type { Banco } from "@jaa/banco";
import type { IdProvedorPagamento } from "@jaa/contratos";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import type { Cifragem } from "../lib/cifragem.js";
import { PRAZO_AUTORIZACAO_OAUTH_MS, desafioPkce, estadoTemFormatoValido, gerarSegredoOauth, hashDoEstado } from "../lib/oauth.js";
import type { CredenciaisOauth, OauthDoProvedor, ProvedorPagamento } from "../provedores/provedor.js";
import type { RegistroProvedoresPagamento } from "../registro-provedores.js";
import { consumirAutorizacaoOauth, gravarConexaoProvedor, registrarAutorizacaoOauth, removerConexaoProvedor } from "../repositorios/repositorio-pagamentos.js";

/*
 * CONEXÃO OAUTH de uma empresa com um provedor externo (E3: Mercado Pago).
 *
 * Iniciar (sessão + `gerenciar-pagamentos`): gera `state` e `code_verifier`, guarda o HASH do state e o
 * verifier CIFRADO, amarrados à empresa, ao provedor e à conta; devolve a URL do provedor.
 * Concluir (retorno do provedor, sem depender de cookie — o retorno pode chegar por outro endereço): o
 * `state` é consumido uma única vez e dentro do prazo; a conta que iniciou precisa AINDA ter a permissão
 * e o provedor continuar disponível para a empresa. Só então o código é trocado e os tokens gravados
 * cifrados. Nenhum token sai do servidor.
 */
export interface DependenciasConexaoOauth {
  banco: Banco;
  provedoresPagamento: RegistroProvedoresPagamento;
  cifragem: Cifragem | null;
}

type ProvedorOauth = ProvedorPagamento & { oauth: OauthDoProvedor };

async function provedorOauthDisponivel(dependencias: DependenciasConexaoOauth, empresaId: string, provedorId: IdProvedorPagamento): Promise<ProvedorOauth | null> {
  const provedor = dependencias.provedoresPagamento.obter(provedorId);
  if (!provedor?.oauth || !(await provedor.disponivelPara({ tipo: "empresa", empresaId }))) return null;
  return { ...provedor, oauth: provedor.oauth };
}

export type ResultadoInicioOauth = { ok: true; urlAutorizacao: string } | { ok: false; codigo: "NAO_ENCONTRADO" | "INDISPONIVEL" };

export async function iniciarConexaoOauth(dependencias: DependenciasConexaoOauth, usuarioId: string, empresaId: string, provedorId: IdProvedorPagamento): Promise<ResultadoInicioOauth> {
  const { banco, cifragem } = dependencias;
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-pagamentos"))) return { ok: false, codigo: "NAO_ENCONTRADO" };
  const provedor = await provedorOauthDisponivel(dependencias, empresaId, provedorId);
  if (!provedor) return { ok: false, codigo: "NAO_ENCONTRADO" };
  // Provedor OAuth registrado sem cifragem configurada: não grava nada que precisaria ficar em claro.
  if (!cifragem) return { ok: false, codigo: "INDISPONIVEL" };

  const estado = gerarSegredoOauth();
  const codeVerifier = gerarSegredoOauth();
  await registrarAutorizacaoOauth(banco, {
    estadoHash: hashDoEstado(estado),
    empresaId,
    provedor: provedorId,
    usuarioId,
    codeVerifierCifrado: cifragem.cifrar(codeVerifier),
    expiraEm: new Date(Date.now() + PRAZO_AUTORIZACAO_OAUTH_MS),
  });
  return { ok: true, urlAutorizacao: provedor.oauth.urlAutorizacao({ estado, codeChallenge: desafioPkce(codeVerifier) }) };
}

// Motivo só para o registro interno e a página de retorno — nunca detalhe da conta no provedor.
export type ResultadoConclusaoOauth =
  | { ok: true; empresaId: string; acao: "conectado" | "reconectado" }
  | { ok: false; motivo: "ESTADO_INVALIDO" | "RECUSADO_PELO_USUARIO" | "SEM_PERMISSAO" | "FALHA_NO_PROVEDOR" };

export async function concluirConexaoOauth(
  dependencias: DependenciasConexaoOauth,
  provedorId: IdProvedorPagamento,
  retorno: { estado: unknown; codigo: unknown; erro: unknown },
): Promise<ResultadoConclusaoOauth> {
  const { banco, cifragem } = dependencias;
  if (!cifragem || !estadoTemFormatoValido(retorno.estado)) return { ok: false, motivo: "ESTADO_INVALIDO" };
  // Consumido ANTES de qualquer outra coisa: mesmo uma recusa gasta o state (não pode ser reaproveitado).
  const autorizacao = await consumirAutorizacaoOauth(banco, hashDoEstado(retorno.estado), provedorId);
  if (!autorizacao) return { ok: false, motivo: "ESTADO_INVALIDO" };
  if (retorno.erro !== undefined || typeof retorno.codigo !== "string" || retorno.codigo.length === 0 || retorno.codigo.length > 512) {
    return { ok: false, motivo: "RECUSADO_PELO_USUARIO" };
  }

  const { empresaId, usuarioId } = autorizacao;
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-pagamentos"))) return { ok: false, motivo: "SEM_PERMISSAO" };
  const provedor = await provedorOauthDisponivel(dependencias, empresaId, provedorId);
  if (!provedor) return { ok: false, motivo: "SEM_PERMISSAO" };

  let credenciais: CredenciaisOauth;
  try {
    credenciais = await provedor.oauth.trocarCodigo({ codigo: retorno.codigo, codeVerifier: cifragem.decifrar(autorizacao.codeVerifierCifrado) });
  } catch {
    return { ok: false, motivo: "FALHA_NO_PROVEDOR" };
  }
  const acao = await gravarConexaoProvedor(banco, {
    empresaId,
    provedor: provedorId,
    contaExternaId: credenciais.contaExternaId,
    accessTokenCifrado: cifragem.cifrar(credenciais.accessToken),
    refreshTokenCifrado: credenciais.refreshToken ? cifragem.cifrar(credenciais.refreshToken) : null,
    escopo: credenciais.escopo,
    modoTeste: credenciais.modoTeste,
    expiraEm: credenciais.expiraEm,
    usuarioId,
  });
  return { ok: true, empresaId, acao };
}

// Desconectar apaga os tokens do Jaaa. A autorização na conta do provedor a empresa revoga por lá.
export async function desconectarProvedorOauth(dependencias: DependenciasConexaoOauth, usuarioId: string, empresaId: string, provedorId: IdProvedorPagamento): Promise<boolean> {
  if (!(await autorizarEmpresa(dependencias.banco, usuarioId, empresaId, "gerenciar-pagamentos"))) return false;
  const provedor = dependencias.provedoresPagamento.obter(provedorId);
  if (!provedor?.oauth) return false;
  return removerConexaoProvedor(dependencias.banco, { empresaId, provedor: provedorId, usuarioId });
}
