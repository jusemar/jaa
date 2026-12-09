import type { Banco } from "@jaa/banco";
import { empresaTemCapacidade } from "../../../empresas/repositorios/repositorio-tipos-empresa.js";
import type { PixDireto } from "../../../pedidos/lib/pix-direto.js";
import { buscarRecebimentoPix } from "../../../pix/repositorios/repositorio-pix.js";
import type { ProvedorPagamento } from "../provedor.js";

/*
 * PIX DIRETO na Central: só DESCREVE o que já existe em `features/pix` (que não muda). Cadastro da chave,
 * BR Code, TxId, cobrança congelada e confirmação MANUAL continuam lá, nas mesmas rotas e permissões.
 *
 * - disponível: com a capacidade `compra_rapida` — a mesma condição em que a seção "Recebimento via Pix"
 *   sempre apareceu (o Pix direto serve à Compra Rápida e ao Autoatendimento);
 * - configurado: chave Pix cadastrada;
 * - liberado para uso: a liberação gradual de sempre (`PixDireto.liberadoPara`).
 */
export function criarProvedorPixDireto({ banco, pixDireto }: { banco: Banco; pixDireto: PixDireto }): ProvedorPagamento {
  return {
    id: "pix_direto",
    nome: "Pix direto",
    descricao: "Direto na conta da sua chave Pix, sem taxa do Jaaa.",
    capacidades: ["pix", "qr_code", "copia_e_cola", "confirmacao_manual"],
    tipoConexao: "chave_pix",
    disponivelPara: (recebedor) => empresaTemCapacidade(banco, recebedor.empresaId, "compra_rapida"),
    liberadoParaUso: (recebedor) => pixDireto.liberadoPara(recebedor.empresaId),
    async conexao(recebedor) {
      const recebimento = await buscarRecebimentoPix(banco, recebedor.empresaId);
      return recebimento ? { situacao: "configurada", atualizadaEm: recebimento.atualizadoEm, modoTeste: null } : { situacao: "nao_configurada", atualizadaEm: null, modoTeste: null };
    },
    aviso({ liberadoParaUso, ativo, conexao }) {
      if (conexao.situacao !== "configurada") return "Cadastre a chave Pix para abrir a Compra Rápida.";
      if (!ativo) return "Desativado: a Compra Rápida não aceita pedidos novos.";
      if (!liberadoParaUso) return "Aguardando liberação do Pix direto para esta empresa.";
      return null;
    },
  };
}
