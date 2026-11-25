import type { Banco } from "@jaa/banco";
import type { AvisoSessoesEncerradas } from "../../autenticacao/lib/sessoes-encerradas.js";
import { expirarVisitantes, proximoVencimentoDeVisitante } from "../casos-de-uso/expirar-visitantes.js";
import { iniciarRotinaSobDemanda, type RegistroAtividade, type RotinaSobDemanda } from "../../../lib/rotina-sob-demanda.js";

/*
 * Limpeza periódica dos visitantes inativos. Como no despacho, o prazo vive no BANCO: a rotina só
 * pergunta "quem passou de 24 h sem atividade?". Reiniciar a API não perde nada, e a sessão de um
 * visitante vencido já é recusada na hora (autenticar-identidade) mesmo antes desta volta passar.
 */
/*
 * Ritmo (ver `rotina-sob-demanda.ts`): sem atividade, só no vencimento mais próximo guardado no banco.
 * Com atividade (um visitante novo precisa entrar na conta do próximo vencimento), a volta vem no tique
 * seguinte: 60 s mantém essa volta dentro dos minutos em que o banco já está acordado pelo uso; com 10 min
 * ela caía depois e acordava o banco de novo (medido). Custo por volta: visitantes por índice parcial; contas
 * anônimas órfãs varrem `user` (sem índice em `is_anonymous`), pequena hoje — rever se crescer muito.
 */
const INTERVALO_PADRAO_MS = 60 * 1000;
export function iniciarRotinaVisitantes(
  dependencias: { banco: Banco; sessoesEncerradas: AvisoSessoesEncerradas; aoFalhar?: (erro: unknown) => void },
  intervaloMs = INTERVALO_PADRAO_MS,
  atividade?: RegistroAtividade,
): RotinaSobDemanda {
  return iniciarRotinaSobDemanda({
    intervaloMs,
    atividade,
    aoFalhar: dependencias.aoFalhar,
    executar: async () => {
      const { sessoesEncerradas } = await expirarVisitantes(dependencias.banco);
      // Derruba as conexões realtime das sessões que deixaram de existir (só o id, nunca o token).
      for (const sessaoId of sessoesEncerradas) dependencias.sessoesEncerradas.notificar(sessaoId);
      const proximo = await proximoVencimentoDeVisitante(dependencias.banco);
      return proximo ? proximo.getTime() : null;
    },
  });
}
