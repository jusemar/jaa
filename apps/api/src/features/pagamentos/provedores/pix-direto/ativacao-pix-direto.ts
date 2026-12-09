import type { Banco } from "@jaa/banco";
import type { PixDireto } from "../../../pedidos/lib/pix-direto.js";
import { provedorEstaAtivo } from "../../repositorios/repositorio-pagamentos.js";

/*
 * ATIVAÇÃO DA CENTRAL sobre a fronteira `PixDireto` (a mesma que a Compra Rápida já usa; nada muda lá).
 * Pix direto DESATIVADO na Central = a empresa não recebe por ele nas vendas NOVAS (`empresaRecebe` falso:
 * a Compra Rápida fecha ao público e a criação de pedido é recusada, como sem chave). A chave continua
 * cadastrada e reativar volta tudo como estava.
 *
 * `cobranca` não muda: pedido já feito continua com o Pix congelado que recebeu (a instrução de pagamento
 * dada ao cliente nunca muda por baixo dele). `liberadoPara` (liberação gradual) também não: é outra coisa.
 */
export function comAtivacaoDaCentral(base: PixDireto, banco: Banco): PixDireto {
  return {
    empresaRecebe: async (empresaId) => (await base.empresaRecebe(empresaId)) && (await provedorEstaAtivo(banco, empresaId, "pix_direto")),
    cobranca: (pedido) => base.cobranca(pedido),
    liberadoPara: (empresaId) => base.liberadoPara(empresaId),
  };
}
