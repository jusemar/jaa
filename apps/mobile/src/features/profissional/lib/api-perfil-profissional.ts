import {
  catalogoServicosSchema,
  listaMunicipiosSchema,
  respostaPesquisaAtividadesSchema,
  respostaPerfilProfissionalSchema,
  sugestaoLocalizacaoSchema,
  type AreaAtuacaoEntrada,
  type AtividadeSugerida,
  type BloqueioAgendaEntrada,
  type ConfiguracaoAgendaEntrada,
  type CatalogoServicos,
  type Coordenadas,
  type CriarServicoOferecidoEntrada,
  type EditarAreaAtuacaoEntrada,
  type EditarServicoOferecidoEntrada,
  type HorariosAtendimentoEntrada,
  type MunicipioCatalogo,
  type RespostaPerfilProfissional,
  type SalvarBaseProfissionalEntrada,
  type SugestaoLocalizacao,
} from "@jaa/contratos";
import { requisitarApi, type RespostaApi } from "@/lib/api";
import type { OperacoesAtividade } from "../components/pecas";

/*
 * PERFIL PROFISSIONAL — cliente da API, com as MESMAS rotas da Web. Tudo age sobre o perfil da
 * identidade PESSOAL da sessão (não se envia identidade nem usuário, nem o cabeçalho de identidade
 * atuante). Toda mutação devolve o perfil atualizado: a tela troca o estado inteiro pela resposta do
 * servidor, que é a autoridade.
 */
type Metodo = "POST" | "PUT" | "PATCH" | "DELETE";
export type RespostaPerfil = Promise<RespostaApi<RespostaPerfilProfissional>>;

function mutar(caminho: string, metodo: Metodo, corpo?: unknown): RespostaPerfil {
  return requisitarApi(`/profissional/perfil${caminho}`, respostaPerfilProfissionalSchema, {
    method: metodo,
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
}

export const buscarPerfilProfissional = (): RespostaPerfil => requisitarApi("/profissional/perfil", respostaPerfilProfissionalSchema);

export const buscarCatalogoProfissional = (): Promise<RespostaApi<CatalogoServicos>> => requisitarApi("/profissional/catalogo", catalogoServicosSchema);

// Atividades do catálogo oficial pelo que foi digitado (até 5; o servidor tira as que já estão no perfil).
export async function pesquisarAtividades(termo: string): Promise<RespostaApi<AtividadeSugerida[]>> {
  const resposta = await requisitarApi(`/profissional/catalogo/atividades?termo=${encodeURIComponent(termo)}`, respostaPesquisaAtividadesSchema);
  return resposta.ok ? { ...resposta, dados: resposta.dados.atividades } : resposta;
}

export async function buscarMunicipios(busca: string): Promise<RespostaApi<MunicipioCatalogo[]>> {
  const resposta = await requisitarApi(`/profissional/municipios?busca=${encodeURIComponent(busca)}`, listaMunicipiosSchema);
  return resposta.ok ? { ...resposta, dados: resposta.dados.municipios } : resposta;
}

export const ativarPerfilProfissional = () => mutar("", "POST");
export const tornarPerfilAtivo = () => mutar("/ativar", "POST");
export const pausarPerfil = () => mutar("/desativar", "POST");
export const salvarPreferencias = (recebeOportunidadesOutrasRegioes: boolean) => mutar("/preferencias", "PATCH", { recebeOportunidadesOutrasRegioes });

export const adicionarAtividade = (servicoId: string, opcaoIds: string[] = []) => mutar("/atividades", "POST", { servicoId, opcaoIds });
export const salvarEscolhasAtividade = (id: string, escolhas: { especialidadeIds: string[]; opcaoIds: string[] }) => mutar(`/atividades/${id}`, "PATCH", escolhas);
export const removerAtividade = (id: string) => mutar(`/atividades/${id}`, "DELETE");
export const salvarHorarios = (id: string, entrada: HorariosAtendimentoEntrada) => mutar(`/atividades/${id}/horarios`, "PUT", entrada);
export const salvarPermiteAgendamento = (id: string, permiteAgendamento: boolean) => mutar(`/atividades/${id}/configuracao`, "PATCH", { permiteAgendamento });

// Serviços oferecidos: sempre DENTRO de uma atividade do perfil.
export const adicionarServicoOferecido = (atividadeId: string, entrada: CriarServicoOferecidoEntrada) => mutar(`/atividades/${atividadeId}/servicos`, "POST", entrada);
export const editarServicoOferecido = (atividadeId: string, servicoId: string, entrada: EditarServicoOferecidoEntrada) =>
  mutar(`/atividades/${atividadeId}/servicos/${servicoId}`, "PATCH", entrada);
export const excluirServicoOferecido = (atividadeId: string, servicoId: string) => mutar(`/atividades/${atividadeId}/servicos/${servicoId}`, "DELETE");
export const ordenarServicosOferecidos = (atividadeId: string, ids: string[]) => mutar(`/atividades/${atividadeId}/servicos/ordem`, "PUT", { ids });

/** Horários e serviços de uma atividade pela porta do Perfil Profissional (as mesmas telas da Agenda). */
export const OPERACOES_DO_PERFIL: OperacoesAtividade<RespostaPerfilProfissional> = {
  salvarHorarios,
  adicionarServico: adicionarServicoOferecido,
  editarServico: editarServicoOferecido,
  excluirServico: excluirServicoOferecido,
  ordenarServicos: ordenarServicosOferecidos,
};

// Agenda: regras (antecedência, dias à frente, intervalo), fuso e bloqueios. Nenhuma reserva ainda.
export const salvarConfiguracaoAgenda = (entrada: ConfiguracaoAgendaEntrada) => mutar("/agenda", "PATCH", entrada);
export const salvarFusoHorario = (fusoHorario: string) => mutar("/preferencias", "PATCH", { fusoHorario });
export const adicionarBloqueioAgenda = (entrada: BloqueioAgendaEntrada) => mutar("/agenda/bloqueios", "POST", entrada);
export const removerBloqueioAgenda = (id: string) => mutar(`/agenda/bloqueios/${id}`, "DELETE");

// A lista INTEIRA de palavras-chave (substitui a anterior).
export const salvarPalavrasChave = (palavras: string[]) => mutar("/palavras-chave", "PUT", { palavras });

export const salvarBase = (entrada: SalvarBaseProfissionalEntrada) => mutar("/base", "PUT", entrada);
// `baseAtualizadaEm`: versão do endereço que a tela mostrava — endereço mudou depois disso = recusa.
export const confirmarPontoBase = (coordenadas: Coordenadas, baseAtualizadaEm: string) => mutar("/base/ponto", "PUT", { ...coordenadas, baseAtualizadaEm });
export const sugerirPontoBase = (): Promise<RespostaApi<SugestaoLocalizacao>> =>
  requisitarApi("/profissional/perfil/base/sugestao-localizacao", sugestaoLocalizacaoSchema, { method: "POST" });

export const adicionarArea = (entrada: AreaAtuacaoEntrada) => mutar("/areas", "POST", entrada);
export const editarArea = (id: string, entrada: EditarAreaAtuacaoEntrada) => mutar(`/areas/${id}`, "PATCH", entrada);
export const removerArea = (id: string) => mutar(`/areas/${id}`, "DELETE");
