import type { Banco } from "@jaa/banco";
import { empresaTemCapacidade } from "../../../empresas/repositorios/repositorio-tipos-empresa.js";
import { buscarConexaoProvedor } from "../../repositorios/repositorio-pagamentos.js";
import type { ProvedorPagamento } from "../provedor.js";
import { mercadoPagoLiberadoPara, type MercadoPagoNoServidor } from "./mercado-pago-no-servidor.js";

/*
 * MERCADO PAGO na Central. Só é registrado com a aplicação do Mercado Pago configurada no servidor
 * (`servidor.ts`); sem isso, não existe e não aparece.
 *
 * - disponível: empresa LIBERADA (`MERCADO_PAGO_LIBERACAO`/`_EMPRESAS`, sem estar em `_EMPRESAS_BLOQUEADAS`)
 *   e com a capacidade `compra_rapida`. Disponível e não conectada = aparece com "Conectar". Fora disso é invisível — e conectar/cobrar é recusado também por chamada direta;
 * - configurado: conexão OAuth válida deste ambiente; `revogada` (a empresa desfez no Mercado Pago) e
 *   `expirada` (venceu sem renovar, ou é de outro ambiente) pedem reconexão;
 * - liberado para uso: cobranças novas ligadas no servidor (interruptor) e e-mail de pagador configurado.
 */
export function criarProvedorMercadoPago({ banco, mercadoPago }: { banco: Banco; mercadoPago: MercadoPagoNoServidor }): ProvedorPagamento {
  return {
    id: "mercado_pago",
    nome: "Mercado Pago",
    descricao: "Pix na conta Mercado Pago da empresa, com confirmação automática.",
    capacidades: ["pix", "qr_code", "copia_e_cola", "confirmacao_automatica"],
    tipoConexao: "oauth",
    disponivelPara: async (recebedor) => mercadoPagoLiberadoPara(mercadoPago, recebedor.empresaId) && (await empresaTemCapacidade(banco, recebedor.empresaId, "compra_rapida")),
    liberadoParaUso: () => mercadoPago.novasCobrancas,
    async conexao(recebedor) {
      const conexao = await buscarConexaoProvedor(banco, recebedor.empresaId, "mercado_pago");
      if (!conexao) return { situacao: "nao_configurada", atualizadaEm: null, modoTeste: null };
      const base = { atualizadaEm: conexao.atualizadoEm, modoTeste: conexao.modoTeste };
      if (conexao.revogadaEm) return { situacao: "revogada", ...base };
      // Vencida sem refresh token, ou conectada no outro ambiente (teste × produção): reconectar.
      const vencida = conexao.expiraEm !== null && conexao.expiraEm.getTime() <= Date.now() && conexao.refreshTokenCifrado === null;
      if (vencida || conexao.modoTeste !== mercadoPago.modoTeste) return { situacao: "expirada", ...base };
      return { situacao: "configurada", ...base };
    },
    aviso({ conexao, ativo, liberadoParaUso }) {
      if (conexao.situacao === "revogada") return "A autorização foi desfeita no Mercado Pago. Conecte de novo.";
      if (conexao.situacao === "expirada") return "A conexão não vale mais. Conecte de novo.";
      if (conexao.situacao !== "configurada") return "Conecte a conta Mercado Pago para receber por ele.";
      if (!liberadoParaUso) return "Cobranças novas pelo Mercado Pago pausadas no momento.";
      if (!ativo) return "Desativado: os pedidos novos não usam o Mercado Pago.";
      return null;
    },
    oauth: {
      urlAutorizacao: (parametros) => mercadoPago.oauth.urlAutorizacao(parametros),
      trocarCodigo: (parametros) => mercadoPago.oauth.trocarCodigo(parametros),
    },
  };
}
