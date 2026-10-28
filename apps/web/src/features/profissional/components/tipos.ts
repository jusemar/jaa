import type { AtividadeDoPerfil, CriarServicoOferecidoEntrada, EditarServicoOferecidoEntrada, HorariosAtendimentoEntrada, PerfilProfissionalDoDono, RespostaPerfilProfissional } from "@jaa/contratos";
import type { ResultadoApi } from "@/lib/api";

export interface OpcoesAplicar {
  // Mensagem de SUCESSO (toast). Ausente = ação sem aviso de sucesso (o erro sempre avisa).
  sucesso?: string;
  // Qual ação está em andamento: o botão dela mostra "Salvando…".
  chave?: string;
}

/**
 * Executa uma mutação do perfil e troca o estado da tela pela resposta do servidor (a autoridade).
 * Enquanto uma mutação roda, as outras ficam bloqueadas (sem envio duplicado). Devolve o perfil
 * atualizado, ou null se a API recusou.
 */
export type Aplicar = (requisicao: Promise<ResultadoApi<RespostaPerfilProfissional>>, opcoes?: OpcoesAplicar) => Promise<PerfilProfissionalDoDono | null>;

export interface PropsEtapa {
  perfil: PerfilProfissionalDoDono;
  aplicar: Aplicar;
  // Chave da ação em andamento (null = nenhuma).
  pendente: string | null;
}

/*
 * HORÁRIOS e SERVIÇOS de uma atividade são os MESMOS no Perfil Profissional e na Agenda (é o mesmo
 * registro): as telas recebem por qual porta gravar (`/profissional/perfil/...` ou `/agenda/...`) e
 * adotam a resposta daquela porta. `R` = o que a porta devolve (o perfil ou a agenda).
 */
export type AplicarMutacao<R> = (requisicao: Promise<ResultadoApi<R>>, opcoes?: OpcoesAplicar) => Promise<unknown>;

export interface OperacoesAtividade<R> {
  salvarHorarios(atividadeId: string, entrada: HorariosAtendimentoEntrada): Promise<ResultadoApi<R>>;
  adicionarServico(atividadeId: string, entrada: CriarServicoOferecidoEntrada): Promise<ResultadoApi<R>>;
  editarServico(atividadeId: string, servicoId: string, entrada: EditarServicoOferecidoEntrada): Promise<ResultadoApi<R>>;
  excluirServico(atividadeId: string, servicoId: string): Promise<ResultadoApi<R>>;
  ordenarServicos(atividadeId: string, ids: string[]): Promise<ResultadoApi<R>>;
}

// O que as telas de horários e serviços leem da atividade (do perfil ou da agenda).
export type AtividadeOperavel = Pick<AtividadeDoPerfil, "id" | "periodos" | "servicosOferecidos" | "permiteAgendamento">;
