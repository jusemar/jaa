/*
 * AUTOATENDIMENTO (tablet da loja, `?modo=autoatendimento`): quando um atendimento parado volta sozinho
 * para a tela inicial. Só a TELA é limpa — o pedido já feito continua no servidor, a empresa o vê e
 * confirma como sempre; limpar nunca cancela nada nem significa pagamento confirmado.
 *
 * Escolhendo produtos: aviso depois de 60 s sem toque, recomeço 20 s depois. Na tela do pedido (QR Code
 * Pix) o cliente está pagando no celular dele, longe do tablet: espera bem mais (3 min + 30 s de aviso).
 * Tela inicial sem nada escolhido não tem o que limpar e não conta tempo.
 */
export type TelaDoAtendimento = "escolhendo" | "pagando";

export const TEMPOS_INATIVIDADE: Readonly<Record<TelaDoAtendimento, { avisoMs: number; recomecoMs: number }>> = {
  escolhendo: { avisoMs: 60_000, recomecoMs: 80_000 },
  pagando: { avisoMs: 180_000, recomecoMs: 210_000 },
};

export type FaseDaInatividade = "ativo" | "aviso" | "recomecar";

export function faseDaInatividade(ociosoMs: number, tela: TelaDoAtendimento): FaseDaInatividade {
  const { avisoMs, recomecoMs } = TEMPOS_INATIVIDADE[tela];
  if (ociosoMs >= recomecoMs) return "recomecar";
  return ociosoMs >= avisoMs ? "aviso" : "ativo";
}

export function segundosParaRecomecar(ociosoMs: number, tela: TelaDoAtendimento): number {
  return Math.max(0, Math.ceil((TEMPOS_INATIVIDADE[tela].recomecoMs - ociosoMs) / 1000));
}

// Há o que limpar? Só então o tempo de inatividade é contado.
export function atendimentoEmCurso({ itensEscolhidos, pedidoAberto }: { itensEscolhidos: number; pedidoAberto: boolean }): TelaDoAtendimento | null {
  if (pedidoAberto) return "pagando";
  return itensEscolhidos > 0 ? "escolhendo" : null;
}
