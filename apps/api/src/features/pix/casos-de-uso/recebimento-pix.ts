import type { Banco } from "@jaa/banco";
import { LIMITES_RECEBIMENTO_PIX, textoParaBrCode, type RecebimentoPix, type SituacaoRecebimentoPix, type TipoChavePix } from "@jaa/contratos";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import type { PixDireto } from "../../pedidos/lib/pix-direto.js";
import { buscarRecebimentoPix, dadosParaSugestaoPix, removerRecebimentoPix, salvarRecebimentoPix, type RecebimentoPixRegistro } from "../repositorios/repositorio-pix.js";

/*
 * CONFIGURAÇÃO DO RECEBIMENTO PIX da empresa. Sequência de sempre: conta da sessão → permissão na empresa
 * (`autorizarEmpresa`: sem acesso = 404) → dado já validado e normalizado pelo contrato → gravação.
 * Trocar a chave não mexe nas cobranças já emitidas (`cobrancas_pix` guarda o código de cada pedido).
 */

function serializar(registro: RecebimentoPixRegistro): RecebimentoPix {
  return {
    tipoChave: registro.tipoChave,
    chave: registro.chave,
    nomeRecebedor: registro.nomeRecebedor,
    cidade: registro.cidade,
    atualizadoEm: registro.atualizadoEm.toISOString(),
  };
}

export async function consultarRecebimentoPix(banco: Banco, pixDireto: PixDireto, usuarioId: string, empresaId: string): Promise<SituacaoRecebimentoPix | null> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "ver-recebimento-pix"))) return null;
  const [registro, dados] = await Promise.all([buscarRecebimentoPix(banco, empresaId), dadosParaSugestaoPix(banco, empresaId)]);
  return {
    recebimento: registro ? serializar(registro) : null,
    sugestao: {
      nomeRecebedor: textoParaBrCode(dados?.nome ?? "", LIMITES_RECEBIMENTO_PIX.nomeMaximo),
      cidade: textoParaBrCode(dados?.cidade ?? "", LIMITES_RECEBIMENTO_PIX.cidadeMaxima),
    },
    liberado: pixDireto.liberadoPara(empresaId),
  };
}

export async function definirRecebimentoPix(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  entrada: { tipoChave: TipoChavePix; chave: string; nomeRecebedor: string; cidade: string },
): Promise<RecebimentoPix | null> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-recebimento-pix"))) return null;
  return serializar(await salvarRecebimentoPix(banco, { empresaId, usuarioId, ...entrada }));
}

/** Remover fecha a Compra Rápida para pedidos novos; os já emitidos mantêm o Pix que receberam. */
export async function removerRecebimentoPixAutorizado(banco: Banco, usuarioId: string, empresaId: string): Promise<boolean> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "gerenciar-recebimento-pix"))) return false;
  await removerRecebimentoPix(banco, empresaId, usuarioId);
  return true;
}
