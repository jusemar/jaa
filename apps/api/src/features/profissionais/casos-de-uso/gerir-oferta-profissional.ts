import type { Banco } from "@jaa/banco";
import {
  LIMITES_SERVICOS_OFERECIDOS,
  criarServicoOferecidoEntradaSchema,
  editarServicoOferecidoEntradaSchema,
  ordenarServicosOferecidosEntradaSchema,
  palavrasChaveEntradaSchema,
} from "@jaa/contratos";
import {
  atualizarServicoOferecido,
  buscarServicoOferecidoDaAtividade,
  contarServicosOferecidosDaAtividade,
  inserirServicoOferecido,
  listarIdsServicosOferecidosDaAtividade,
  proximaOrdemDaAtividade,
  removerServicoOferecido,
  restricaoViolada,
  substituirPalavrasChave,
} from "../repositorios/repositorio-oferta-profissional.js";
import { atividadeDoDono, type SemDono, type Via } from "../../agendas/casos-de-uso/dono-da-agenda.js";
import { travarPerfilPorIdentidade } from "../repositorios/repositorio-perfis-profissionais.js";

/*
 * O QUE O PROFISSIONAL OFERECE além do catálogo — regras do servidor.
 *
 * - SERVIÇO OFERECIDO: criado pelo profissional dentro de uma ATIVIDADE do PRÓPRIO perfil (atividade de
 *   outro perfil é indistinguível de inexistente). Até 20 por atividade, nome sem repetir nela.
 * - PALAVRAS-CHAVE: lista livre do perfil (até 10), gravada INTEIRA de uma vez.
 *
 * Nada aqui toca o catálogo global (atividades, especialidades, dicionário de busca). Operações que
 * contam ou reordenam rodam em transação com o dono travado. Os serviços são da ATIVIDADE da agenda:
 * os mesmos casos de uso servem às rotas do perfil (`via` "perfil") e às da agenda (`via` "agenda").
 */

type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };
type SemPerfil = { tipo: "perfil-nao-encontrado" };
type SemDonoDaAtividade = SemDono;
type SemAtividade = { tipo: "servico-nao-encontrado" };
type SemServicoOferecido = { tipo: "servico-oferecido-nao-encontrado" };
type NomeRepetido = { tipo: "servico-oferecido-duplicado" };

const RESTRICAO_NOME_REPETIDO = "servicos_oferecidos_nome_por_atividade_unico";
const RESTRICAO_PALAVRA_REPETIDA = "palavras_chave_perfil_unica";
// FKs RESTRICT dos agendamentos para o serviço reservado: pelo perfil (quando há) e pela agenda (sempre).
export const RESTRICOES_SERVICO_COM_AGENDAMENTO: ReadonlySet<string | null | undefined> = new Set(["agendamentos_servico_do_perfil_fk", "agendamentos_servico_da_agenda_fk"]);
// Também com RESTRICT: o serviço numa PROPOSTA de vínculo (condições versionadas, nunca apagadas) ou numa entrada
// da FILA DE ESPERA. Sem tratar, a exclusão terminava em erro 500; o caminho continua sendo desativar. O nome
// da fila é o que o PostgreSQL guardou (truncado em 63 caracteres).
export const RESTRICOES_SERVICO_EM_USO: ReadonlySet<string | null | undefined> = new Set(["servicos_proposta_vinculo_servico_fk", "entradas_fila_espera_servico_oferecido_id_servicos_oferecidos_i"]);

function invalido(erro: { issues: Array<{ message: string }> }): DadosInvalidos {
  return { tipo: "dados-invalidos", mensagem: erro.issues[0]?.message ?? "Dados inválidos." };
}

/* ---------- Serviços oferecidos ---------- */

export type ResultadoAdicionarServicoOferecido =
  | { tipo: "adicionado"; servicoOferecidoId: string }
  | SemDonoDaAtividade
  | SemAtividade
  | DadosInvalidos
  | NomeRepetido
  | { tipo: "limite-servicos-oferecidos"; maximo: number };

export async function adicionarServicoOferecido(banco: Banco, identidadeId: string, servicoPerfilId: string, entrada: unknown, via: Via = "perfil"): Promise<ResultadoAdicionarServicoOferecido> {
  const dados = criarServicoOferecidoEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  try {
    return await banco.transaction(async (transacao): Promise<ResultadoAdicionarServicoOferecido> => {
      const atividade = await atividadeDoDono(transacao, identidadeId, servicoPerfilId, via);
      if ("tipo" in atividade) return atividade;
      if ((await contarServicosOferecidosDaAtividade(transacao, servicoPerfilId)) >= LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade) {
        return { tipo: "limite-servicos-oferecidos", maximo: LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade };
      }
      const ordem = await proximaOrdemDaAtividade(transacao, servicoPerfilId);
      const servicoOferecidoId = await inserirServicoOferecido(transacao, { servicoPerfilId, ordem, ...dados.data });
      return { tipo: "adicionado", servicoOferecidoId };
    });
  } catch (erro) {
    // A comparação do nome (sem acento/maiúsculas) é do banco: é ele quem decide o que é repetido.
    if (restricaoViolada(erro, "23505") === RESTRICAO_NOME_REPETIDO) return { tipo: "servico-oferecido-duplicado" };
    throw erro;
  }
}

export type ResultadoEditarServicoOferecido = { tipo: "editado" } | SemDonoDaAtividade | SemAtividade | SemServicoOferecido | DadosInvalidos | NomeRepetido;

export async function editarServicoOferecido(
  banco: Banco,
  identidadeId: string,
  servicoPerfilId: string,
  servicoOferecidoId: string,
  entrada: unknown,
  via: Via = "perfil",
): Promise<ResultadoEditarServicoOferecido> {
  const dados = editarServicoOferecidoEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  try {
    return await banco.transaction(async (transacao): Promise<ResultadoEditarServicoOferecido> => {
      const atividade = await atividadeDoDono(transacao, identidadeId, servicoPerfilId, via);
      if ("tipo" in atividade) return atividade;
      if (!(await buscarServicoOferecidoDaAtividade(transacao, servicoPerfilId, servicoOferecidoId))) return { tipo: "servico-oferecido-nao-encontrado" };
      const { nome, descricao, precoCentavos, duracaoMinutos, ativo } = dados.data;
      await atualizarServicoOferecido(transacao, servicoOferecidoId, {
        ...(nome === undefined ? {} : { nome }),
        ...(descricao === undefined ? {} : { descricao }),
        ...(precoCentavos === undefined ? {} : { precoCentavos }),
        ...(duracaoMinutos === undefined ? {} : { duracaoMinutos }),
        ...(ativo === undefined ? {} : { ativo }),
      });
      return { tipo: "editado" };
    });
  } catch (erro) {
    if (restricaoViolada(erro, "23505") === RESTRICAO_NOME_REPETIDO) return { tipo: "servico-oferecido-duplicado" };
    throw erro;
  }
}

/**
 * Excluir só vale para serviço SEM agendamento: os agendamentos o referenciam com RESTRICT (o histórico
 * não some), e o banco recusa. Aí o caminho é desativar.
 */
export async function excluirServicoOferecido(
  banco: Banco,
  identidadeId: string,
  servicoPerfilId: string,
  servicoOferecidoId: string,
  via: Via = "perfil",
): Promise<{ tipo: "excluido" } | SemDonoDaAtividade | SemAtividade | SemServicoOferecido | { tipo: "servico-com-agendamentos" } | { tipo: "servico-em-uso" }> {
  try {
    return await banco.transaction(async (transacao) => {
      const atividade = await atividadeDoDono(transacao, identidadeId, servicoPerfilId, via);
      if ("tipo" in atividade) return atividade;
      return (await removerServicoOferecido(transacao, servicoPerfilId, servicoOferecidoId)) ? { tipo: "excluido" } : { tipo: "servico-oferecido-nao-encontrado" };
    });
  } catch (erro) {
    const restricao = restricaoViolada(erro, "23001");
    if (RESTRICOES_SERVICO_COM_AGENDAMENTO.has(restricao)) return { tipo: "servico-com-agendamentos" };
    if (RESTRICOES_SERVICO_EM_USO.has(restricao)) return { tipo: "servico-em-uso" };
    throw erro;
  }
}

/** Nova ordem de exibição: a lista precisa ter EXATAMENTE os serviços desta atividade. */
export async function ordenarServicosOferecidos(
  banco: Banco,
  identidadeId: string,
  servicoPerfilId: string,
  entrada: unknown,
  via: Via = "perfil",
): Promise<{ tipo: "ordenados" } | SemDonoDaAtividade | SemAtividade | DadosInvalidos> {
  const dados = ordenarServicosOferecidosEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  return banco.transaction(async (transacao) => {
    const atividade = await atividadeDoDono(transacao, identidadeId, servicoPerfilId, via);
    if ("tipo" in atividade) return atividade;
    const existentes = new Set(await listarIdsServicosOferecidosDaAtividade(transacao, servicoPerfilId));
    const { ids } = dados.data;
    if (ids.length !== existentes.size || ids.some((id) => !existentes.has(id))) {
      return { tipo: "dados-invalidos", mensagem: "A lista precisa ter exatamente os serviços desta atividade." };
    }
    for (const [ordem, id] of ids.entries()) await atualizarServicoOferecido(transacao, id, { ordem });
    return { tipo: "ordenados" };
  });
}

/* ---------- Palavras-chave ---------- */

export async function definirPalavrasChave(banco: Banco, identidadeId: string, entrada: unknown): Promise<{ tipo: "definidas" } | SemPerfil | DadosInvalidos> {
  const dados = palavrasChaveEntradaSchema.safeParse(entrada);
  if (!dados.success) return invalido(dados.error);
  try {
    return await banco.transaction(async (transacao) => {
      const perfil = await travarPerfilPorIdentidade(transacao, identidadeId);
      if (!perfil) return { tipo: "perfil-nao-encontrado" };
      await substituirPalavrasChave(transacao, perfil.id, dados.data.palavras);
      return { tipo: "definidas" };
    });
  } catch (erro) {
    // O banco compara com unaccent, que conhece mais letras do que o cliente: ele é a última palavra.
    if (restricaoViolada(erro, "23505") === RESTRICAO_PALAVRA_REPETIDA) return { tipo: "dados-invalidos", mensagem: "Há palavras repetidas." };
    if (restricaoViolada(erro, "23514")?.startsWith("palavras_chave_perfil_")) return { tipo: "dados-invalidos", mensagem: "Use letras ou números em cada palavra." };
    throw erro;
  }
}
