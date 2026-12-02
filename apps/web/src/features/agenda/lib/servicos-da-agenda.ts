import {
  HORARIOS_ATENDIMENTO_PADRAO,
  LIMITES_ATIVIDADES_AGENDA,
  LIMITES_SERVICOS_OFERECIDOS,
  type AgendaDaIdentidade,
  type AtividadeDaAgenda,
  type CriarServicoOferecidoEntrada,
  type EditarAtividadeAgendaEntrada,
  type HorariosAtendimentoEntrada,
  type PeriodoAtendimento,
  type RespostaAgendaDaIdentidade,
  type ServicoOferecido,
} from "@jaa/contratos";

/*
 * SERVIÇOS DA AGENDA — regras de TELA (puras; o MESMO arquivo no Mobile).
 *
 * No banco, todo serviço oferecido mora dentro de uma ATIVIDADE (`servicos_perfil`), e é a ATIVIDADE que
 * guarda os horários semanais e o "Permitir agendamento" (e, quando vem do Perfil Profissional, a profissão
 * do catálogo). A tela mostra o SERVIÇO como item principal e a atividade como CATEGORIA — com os horários
 * dela, uma vez só. Nada muda no banco: "Novo serviço" numa categoria nova orquestra as rotas de sempre
 * (criar atividade → horários → agendamento → serviço) e desfaz a atividade criada se um passo falhar.
 */

// Nome da categoria quando a pessoa não escolhe nenhuma (a atividade precisa de nome; o cliente o vê no Agendar).
export const CATEGORIA_PADRAO = "Serviços";

export interface LinhaServico {
  servico: ServicoOferecido;
  atividade: AtividadeDaAgenda;
  // Posição dentro da categoria (a ordem que o cliente vê).
  indice: number;
}

export interface GrupoServicos {
  atividade: AtividadeDaAgenda;
  linhas: LinhaServico[];
}

// "Corte Masculino" = "corte masculino" = "córte masculino" (como o banco compara, com `jaa_normalizar`).
export const normalizarTexto = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();

export const totalDeServicos = (agenda: Pick<AgendaDaIdentidade, "atividades">) => agenda.atividades.reduce((total, atividade) => total + atividade.servicosOferecidos.length, 0);

// A pesquisa só aparece quando ajuda: com poucos serviços, a lista inteira já cabe na tela.
export const MINIMO_PARA_PESQUISA = 6;

/** Categorias com os serviços que casam com a pesquisa (nome, descrição ou categoria). Pesquisando, some a categoria sem resultado. */
export function gruposDeServicos(agenda: Pick<AgendaDaIdentidade, "atividades">, pesquisa = ""): GrupoServicos[] {
  const termo = normalizarTexto(pesquisa);
  return agenda.atividades
    .map((atividade) => {
      const daCategoria = termo !== "" && normalizarTexto(atividade.nome).includes(termo);
      const linhas = atividade.servicosOferecidos
        .map((servico, indice) => ({ servico, atividade, indice }))
        .filter(({ servico }) => termo === "" || daCategoria || normalizarTexto(`${servico.nome} ${servico.descricao ?? ""}`).includes(termo));
      return { atividade, linhas };
    })
    .filter((grupo) => termo === "" || grupo.linhas.length > 0);
}

/** Com UMA categoria só, a tela não mostra agrupamento (o nome dela nem aparece na lista). */
export const mostrarCategorias = (agenda: Pick<AgendaDaIdentidade, "atividades">) => agenda.atividades.length > 1;

export type SituacaoCategoria = "recebendo" | "agendamento-desligado" | "sem-horarios";

/** Se os clientes conseguem marcar os serviços desta categoria — e, se não, por quê. */
export function situacaoDaCategoria(atividade: Pick<AtividadeDaAgenda, "permiteAgendamento" | "periodos">): SituacaoCategoria {
  if (!atividade.permiteAgendamento) return "agendamento-desligado";
  if (atividade.periodos.length === 0) return "sem-horarios";
  return "recebendo";
}

export const TEXTO_SITUACAO_CATEGORIA: Record<SituacaoCategoria, string> = {
  recebendo: "Clientes podem agendar",
  "agendamento-desligado": "Agendamento desligado",
  "sem-horarios": "Sem horários: ninguém consegue agendar",
};

/* ---------- Novo serviço: em qual categoria (atividade) ele entra ---------- */

export type DestinoDoServico = { tipo: "existente"; atividade: AtividadeDaAgenda } | { tipo: "nova"; nome: string };

/** Nome digitado → a categoria que já existe com esse nome (sem diferenciar maiúscula/acento) ou uma nova; vazio = a padrão. */
export function destinoDoServico(agenda: Pick<AgendaDaIdentidade, "atividades">, categoria: string): DestinoDoServico {
  const nome = categoria.normalize("NFC").replace(/\s+/g, " ").trim() || CATEGORIA_PADRAO;
  const existente = agenda.atividades.find((atividade) => normalizarTexto(atividade.nome) === normalizarTexto(nome));
  return existente ? { tipo: "existente", atividade: existente } : { tipo: "nova", nome };
}

/** Categoria sugerida no formulário: a que já tem mais serviços (empate: a primeira); sem nenhuma, vazio (vira a padrão). */
export function categoriaSugerida(agenda: Pick<AgendaDaIdentidade, "atividades">): string {
  const maior = agenda.atividades.reduce<AtividadeDaAgenda | null>((atual, atividade) => (!atual || atividade.servicosOferecidos.length > atual.servicosOferecidos.length ? atividade : atual), null);
  return maior?.nome ?? "";
}

export type OrigemHorarios = { tipo: "copiar"; atividade: AtividadeDaAgenda } | { tipo: "padrao" } | { tipo: "depois" };

/** Opções de horário para uma categoria NOVA: os de uma categoria que já tem horários, o padrão (seg–sex 08–18) ou definir depois. */
export function opcoesDeHorarios(agenda: Pick<AgendaDaIdentidade, "atividades">): OrigemHorarios[] {
  const comHorarios = agenda.atividades.filter((atividade) => atividade.periodos.length > 0);
  return [...comHorarios.map((atividade) => ({ tipo: "copiar" as const, atividade })), { tipo: "padrao" }, { tipo: "depois" }];
}

export const chaveDaOrigem = (origem: OrigemHorarios) => (origem.tipo === "copiar" ? `copiar:${origem.atividade.id}` : origem.tipo);

export function periodosDaOrigem(origem: OrigemHorarios): PeriodoAtendimento[] {
  if (origem.tipo === "copiar") return origem.atividade.periodos.map(({ diaSemana, inicio, fim }) => ({ diaSemana, inicio, fim }));
  if (origem.tipo === "padrao") return HORARIOS_ATENDIMENTO_PADRAO.map((periodo) => ({ ...periodo }));
  return [];
}

/** Por que não dá para cadastrar ali (limites de sempre), ou null. */
export function motivoSemEspaco(agenda: Pick<AgendaDaIdentidade, "atividades">, destino: DestinoDoServico): string | null {
  if (destino.tipo === "existente") {
    return destino.atividade.servicosOferecidos.length >= LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade
      ? `O grupo ${destino.atividade.nome} já tem ${LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade} serviços, o máximo. Escolha outro grupo.`
      : null;
  }
  const livres = agenda.atividades.filter((atividade) => atividade.origem === "livre").length;
  return livres >= LIMITES_ATIVIDADES_AGENDA.maximoLivres ? `Você já tem ${LIMITES_ATIVIDADES_AGENDA.maximoLivres} grupos, o máximo. Escolha um deles.` : null;
}

/* ---------- Gerenciar grupos (as atividades da agenda) ---------- */

export const quantosServicos = (n: number) => (n === 0 ? "Nenhum serviço" : n === 1 ? "1 serviço" : `${n} serviços`);

/**
 * Remover um grupo pela tela só quando é SEGURO: a atividade livre e VAZIA. No banco, remover a atividade leva
 * junto os serviços dela (cascata) — a tela nunca oferece isso; com serviços, eles são excluídos ou desativados
 * antes, um a um, pelas regras de sempre. Atividade do Perfil Profissional é administrada lá.
 */
export function motivoParaNaoRemover(atividade: Pick<AtividadeDaAgenda, "origem" | "servicosOferecidos">): string | null {
  if (atividade.origem === "catalogo") return "Grupo do seu Perfil Profissional: é administrado por lá.";
  const n = atividade.servicosOferecidos.length;
  if (n > 0) return `Tem ${quantosServicos(n).toLowerCase()}. Para remover o grupo, exclua ou desative os serviços dele antes — nenhum serviço é apagado junto.`;
  return null;
}

/** Ainda cabe um grupo novo? (os do Perfil Profissional não contam). */
export function motivoParaNaoCriarGrupo(agenda: Pick<AgendaDaIdentidade, "atividades">): string | null {
  const livres = agenda.atividades.filter((atividade) => atividade.origem === "livre").length;
  return livres >= LIMITES_ATIVIDADES_AGENDA.maximoLivres ? `Você já tem ${LIMITES_ATIVIDADES_AGENDA.maximoLivres} grupos, o máximo.` : null;
}

/** Já existe um grupo com esse nome (como o banco compara, sem acento nem maiúscula)? `exceto` = o próprio, ao renomear. */
export function nomeDeGrupoRepetido(agenda: Pick<AgendaDaIdentidade, "atividades">, nome: string, exceto: string | null = null): boolean {
  const alvo = normalizarTexto(nome);
  return agenda.atividades.some((atividade) => atividade.id !== exceto && normalizarTexto(atividade.nome) === alvo);
}

/* ---------- Orquestração: cadastrar o serviço (e, se preciso, a categoria) com as rotas existentes ---------- */

type Resultado = { ok: true; dados: RespostaAgendaDaIdentidade } | { ok: false; status: number; mensagem: string; codigo?: string | null };

export interface PortasDaAgenda<R extends Resultado> {
  criarAtividade(nome: string): Promise<R>;
  editarAtividade(id: string, entrada: EditarAtividadeAgendaEntrada): Promise<R>;
  removerAtividade(id: string): Promise<R>;
  salvarHorarios(id: string, entrada: HorariosAtendimentoEntrada): Promise<R>;
  adicionarServico(atividadeId: string, entrada: CriarServicoOferecidoEntrada): Promise<R>;
}

export interface PedidoNovoServico {
  agenda: Pick<AgendaDaIdentidade, "atividades">;
  destino: DestinoDoServico;
  servico: CriarServicoOferecidoEntrada;
  // Só para categoria NOVA (numa que já existe, horários e agendamento dela não mudam).
  periodos: PeriodoAtendimento[];
  permitirAgendamento: boolean;
}

// Mensagens no vocabulário da tela (a API fala em "atividade").
const MENSAGENS_DA_TELA: Record<string, string> = {
  ATIVIDADE_DUPLICADA: "Já existe um grupo com esse nome.",
  LIMITE_DE_ATIVIDADES_ATINGIDO: `Você já tem ${LIMITES_ATIVIDADES_AGENDA.maximoLivres} grupos, o máximo.`,
  SERVICO_OFERECIDO_DUPLICADO: "Já existe um serviço com esse nome neste grupo.",
  LIMITE_DE_SERVICOS_OFERECIDOS_ATINGIDO: `Máximo de ${LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade} serviços por grupo.`,
  ATIVIDADE_COM_AGENDAMENTOS: "Este grupo tem serviços com agendamentos ou propostas e não pode ser removido.",
};

export function traduzirErro<R extends Resultado>(resultado: R): R {
  if (resultado.ok || !resultado.codigo) return resultado;
  const mensagem = MENSAGENS_DA_TELA[resultado.codigo];
  return mensagem ? Object.assign({}, resultado, { mensagem }) : resultado;
}

/**
 * Cadastra o serviço. Categoria existente: um passo (adicionar serviço). Categoria nova: cria a atividade, grava
 * os horários escolhidos e o agendamento e só então o serviço; se qualquer passo depois da criação falhar, a
 * atividade recém-criada é removida (ainda vazia e sem agendamentos), para não sobrar categoria órfã.
 * Devolve a resposta do último passo (a agenda atualizada) ou o erro do passo que falhou.
 */
export async function cadastrarServico<R extends Resultado>(portas: PortasDaAgenda<R>, pedido: PedidoNovoServico): Promise<R> {
  if (pedido.destino.tipo === "existente") return traduzirErro(await portas.adicionarServico(pedido.destino.atividade.id, pedido.servico));

  const antes = new Set(pedido.agenda.atividades.map((atividade) => atividade.id));
  const criada = await portas.criarAtividade(pedido.destino.nome);
  if (!criada.ok) return traduzirErro(criada);
  const nova = criada.dados.agenda?.atividades.find((atividade) => !antes.has(atividade.id));
  if (!nova) return criada;

  const passos: (() => Promise<R>)[] = [];
  if (pedido.periodos.length > 0) passos.push(() => portas.salvarHorarios(nova.id, { periodos: pedido.periodos }));
  if (pedido.permitirAgendamento) passos.push(() => portas.editarAtividade(nova.id, { permiteAgendamento: true }));
  passos.push(() => portas.adicionarServico(nova.id, pedido.servico));

  let ultimo = criada;
  for (const passo of passos) {
    ultimo = await passo();
    if (!ultimo.ok) {
      // Melhor esforço: sem rede, a categoria vazia pode ficar — e aparece na lista para remover.
      await portas.removerAtividade(nova.id).catch(() => undefined);
      return traduzirErro(ultimo);
    }
  }
  return ultimo;
}
