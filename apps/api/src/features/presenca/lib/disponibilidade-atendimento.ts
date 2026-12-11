import { calcularFuncionamento } from "@jaa/contratos";
import type { ConfiguracaoAtendimento } from "../repositorios/repositorio-disponibilidade-atendimento.js";

/**
 * DISPONIBILIDADE PARA ATENDIMENTO de uma identidade EMPRESARIAL — conceito separado da presença da
 * conexão (`registro-presenca.ts`). A empresa está "online" para quem a procura quando:
 * - está dentro do horário de funcionamento dela (sem horário configurado = 24 h, todos os dias), E
 * - alguém autorizado a operá-la será avisado agora (aparelho com push válido de quem a opera).
 *
 * Assim quem opera várias identidades aparece disponível em TODAS ao mesmo tempo, sem depender da
 * identidade selecionada, da tela aberta ou do app em primeiro plano — e sem conexão artificial.
 * Fora do horário, ou sem ninguém que receba o aviso, vale só a presença real da conexão.
 */
export function atendimentoDisponivel(configuracao: ConfiguracaoAtendimento, instante: Date): boolean {
  if (!configuracao.operadorAlcancavel) return false;
  const { funcionamento } = configuracao;
  // Controle ligado sem nenhum período = nenhum horário configurado (para pedidos seria "sempre fechada").
  if (funcionamento.periodos.length === 0) return true;
  return calcularFuncionamento(funcionamento, instante, funcionamento.fusoHorario).estado.abertoAgora;
}
