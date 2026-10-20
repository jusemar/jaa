import {
  HORARIOS_ATENDIMENTO_PADRAO,
  alteracaoInvalidaLocalizacao,
  type BaseProfissionalDoDono,
  LIMITES_PERFIL_PROFISSIONAL,
  minutosDoDia,
  periodoAtendimentoSchema,
  periodosSeSobrepoem,
  type AreaAtuacaoDoDono,
  type AtividadeDoPerfil,
  type CatalogoServicos,
  type PendenciaPerfilProfissional,
  type PeriodoAtendimento,
  type ServicoCatalogo,
  type SituacaoPerfilProfissional,
} from "@jaa/contratos";

/*
 * APRESENTAÇÃO do Perfil Profissional: regras de TELA, puras e testáveis. As MESMAS da Web
 * (`apps/web/.../apresentacao-perfil-profissional.ts`) — os apps não importam código um do outro, então
 * o arquivo é copiado; mudou lá, muda aqui. Nada aqui decide negócio —
 * a API valida tudo de novo; isto só evita mandar ao servidor o que já se sabe estar errado e deixa
 * os textos num lugar só (curtos, como pede o produto).
 */

export const DIAS = [
  { dia: 1, rotulo: "Segunda" },
  { dia: 2, rotulo: "Terça" },
  { dia: 3, rotulo: "Quarta" },
  { dia: 4, rotulo: "Quinta" },
  { dia: 5, rotulo: "Sexta" },
  { dia: 6, rotulo: "Sábado" },
  { dia: 7, rotulo: "Domingo" },
] as const;

export interface FaixaHorario {
  inicio: string;
  fim: string;
}

// Grade em edição: um item por dia, cada um com zero ou mais faixas.
export type GradeSemanal = Record<number, FaixaHorario[]>;

/**
 * "Copiar para outros dias": cada dia escolhido fica com os MESMOS períodos de `origem` (cópia própria,
 * inclusive vários períodos no dia); os dias não escolhidos e a própria origem não mudam. Só mexe no
 * rascunho — gravar continua sendo "Salvar horários".
 */
export function copiarHorariosDoDia(grade: GradeSemanal, origem: number, destinos: readonly number[]): GradeSemanal {
  const faixas = grade[origem] ?? [];
  const copia: GradeSemanal = { ...grade };
  for (const dia of destinos) if (dia !== origem) copia[dia] = faixas.map((faixa) => ({ ...faixa }));
  return copia;
}

/** Para onde dá para copiar um dia: os outros seis e o atalho "Dias úteis" (seg–sex, sem a origem). */
export function destinosDaCopia(origem: number): { todos: number[]; diasUteis: number[] } {
  const todos = DIAS.map(({ dia }) => dia).filter((dia) => dia !== origem);
  return { todos, diasUteis: todos.filter((dia) => dia <= 5) };
}

export function gradeDosPeriodos(periodos: readonly PeriodoAtendimento[]): GradeSemanal {
  const grade: GradeSemanal = {};
  for (const { dia } of DIAS) grade[dia] = [];
  for (const periodo of [...periodos].sort((a, b) => minutosDoDia(a.inicio) - minutosDoDia(b.inicio))) {
    grade[periodo.diaSemana]?.push({ inicio: periodo.inicio, fim: periodo.fim });
  }
  return grade;
}

export function periodosDaGrade(grade: GradeSemanal): PeriodoAtendimento[] {
  return DIAS.flatMap(({ dia }) => (grade[dia] ?? []).map((faixa) => ({ diaSemana: dia, inicio: faixa.inicio, fim: faixa.fim })));
}

// Ao LIGAR um dia, ele começa com a faixa do padrão (08:00–18:00).
export const FAIXA_PADRAO: FaixaHorario = { inicio: HORARIOS_ATENDIMENTO_PADRAO[0]?.inicio ?? "08:00", fim: HORARIOS_ATENDIMENTO_PADRAO[0]?.fim ?? "18:00" };

/**
 * Nova faixa depois da ÚLTIMA do dia (08–12 → sugere 13–17), sem passar da meia-noite. Sem uma hora
 * de folga, começa onde a anterior termina (encostar não é sobrepor). Dia cheio até 24:00 → null.
 */
export function proximaFaixa(faixas: readonly FaixaHorario[]): FaixaHorario | null {
  const ultima = [...faixas].sort((a, b) => minutosDoDia(a.fim) - minutosDoDia(b.fim)).at(-1);
  if (!ultima) return FAIXA_PADRAO;
  const fimAnterior = minutosDoDia(ultima.fim);
  if (fimAnterior >= 24 * 60) return null;
  const inicio = fimAnterior + 60 <= 23 * 60 ? fimAnterior + 60 : fimAnterior;
  const fim = Math.min(inicio + 4 * 60, 24 * 60);
  const hora = (minutos: number) => `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
  return { inicio: hora(inicio), fim: hora(fim) };
}

const SIGLAS_DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/**
 * Horários em poucas linhas: dias SEGUIDOS com o mesmo horário viram um intervalo.
 * Padrão → ["Seg–Sex · 08:00–18:00", "Sáb–Dom · Fechado"].
 */
export function resumoHorarios(periodos: readonly PeriodoAtendimento[]): string[] {
  const grade = gradeDosPeriodos(periodos);
  const textoDoDia = (dia: number) => {
    const faixas = grade[dia] ?? [];
    if (faixas.length === 0) return "Fechado";
    return faixas.map((faixa) => (faixa.inicio === "00:00" && faixa.fim === "24:00" ? "24 horas" : `${faixa.inicio}–${faixa.fim}`)).join(", ");
  };
  const grupos: { inicio: number; fim: number; texto: string }[] = [];
  for (const { dia } of DIAS) {
    const texto = textoDoDia(dia);
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.texto === texto && ultimo.fim === dia - 1) ultimo.fim = dia;
    else grupos.push({ inicio: dia, fim: dia, texto });
  }
  return grupos.map(({ inicio, fim, texto }) => {
    const dias = inicio === fim ? SIGLAS_DIAS[inicio - 1] : `${SIGLAS_DIAS[inicio - 1]}–${SIGLAS_DIAS[fim - 1]}`;
    return `${dias} · ${texto}`;
  });
}

/** Erro curto por dia (o servidor confere de novo). null = dia válido. */
export function erroDoDia(dia: number, faixas: readonly FaixaHorario[]): string | null {
  const periodos = faixas.map((faixa) => ({ diaSemana: dia, ...faixa }));
  if (periodos.some((periodo) => !periodoAtendimentoSchema.safeParse(periodo).success)) return "Início antes do fim";
  if (periodosSeSobrepoem(periodos)) return "Horários sobrepostos";
  return null;
}

export function gradeTemErro(grade: GradeSemanal): boolean {
  return DIAS.some(({ dia }) => erroDoDia(dia, grade[dia] ?? []) !== null);
}

/* ---------- Atividade: abas do detalhe e situação do agendamento ---------- */

// O detalhe de uma atividade, como no protótipo aprovado: o que vende, quando atende e os detalhes do catálogo.
export const ABAS_ATIVIDADE = [
  { id: "servicos", rotulo: "Serviços" },
  { id: "horarios", rotulo: "Horários" },
  { id: "detalhes", rotulo: "Detalhes" },
] as const;

export type AbaAtividade = (typeof ABAS_ATIVIDADE)[number]["id"];

// Em que aba mora cada bloco que pode ter alteração não salva (para levar a pessoa até ele).
export const ABA_DO_BLOCO: Record<BlocoPendente, AbaAtividade> = { escolhas: "detalhes", servicos: "servicos", horarios: "horarios" };

export type SituacaoAgendamentoAtividade = "desligado" | "perfil-inativo" | "sem-servico" | "sem-horario" | "ligado";

/**
 * O que o "Permitir agendamento" desta atividade significa AGORA para o cliente — as mesmas condições
 * do servidor para um serviço ser agendável (perfil ativo, atividade aceitando, serviço ativo), mais a
 * grade: sem horário ninguém encontra vaga. Só leitura do que já veio do servidor.
 */
export function situacaoAgendamentoDaAtividade(atividade: Pick<AtividadeDoPerfil, "permiteAgendamento" | "periodos" | "servicosOferecidos">, perfilAtivo: boolean): SituacaoAgendamentoAtividade {
  if (!atividade.permiteAgendamento) return "desligado";
  if (!perfilAtivo) return "perfil-inativo";
  if (!atividade.servicosOferecidos.some((servico) => servico.ativo)) return "sem-servico";
  if (atividade.periodos.length === 0) return "sem-horario";
  return "ligado";
}

export const TEXTO_SITUACAO_AGENDAMENTO: Record<SituacaoAgendamentoAtividade, string> = {
  ligado: "Clientes marcam horário pelo botão Agendar das conversas.",
  desligado: "Clientes não marcam horário nesta atividade. Você continua aparecendo na busca.",
  "perfil-inativo": "Agendamento ligado, mas o perfil não está ativo: ninguém consegue marcar.",
  "sem-servico": "Agendamento ligado, mas sem serviço ativo: ninguém consegue marcar.",
  "sem-horario": "Agendamento ligado, mas sem horários de atendimento: ninguém consegue marcar.",
};

export const situacaoComAlerta = (situacao: SituacaoAgendamentoAtividade) => situacao === "perfil-inativo" || situacao === "sem-servico" || situacao === "sem-horario";

/** "2 serviços ativos" / "1 serviço ativo" / "Nenhum serviço ativo". */
export function resumoServicosAtivos(servicos: readonly { ativo: boolean }[]): string {
  const ativos = servicos.filter((servico) => servico.ativo).length;
  if (ativos === 0) return servicos.length === 0 ? "Nenhum serviço" : "Nenhum serviço ativo";
  return ativos === 1 ? "1 serviço ativo" : `${ativos} serviços ativos`;
}

/* ---------- Seções da área Profissional ---------- */

/*
 * A área Profissional responde a quatro perguntas, uma por seção: como está o meu perfil (Visão geral),
 * o que eu faço (Atividades: especialidades, serviços e horários de cada uma), onde eu atendo (base e
 * áreas) e como me encontram (catálogo + palavras de busca). Agenda NÃO é seção daqui: regras,
 * bloqueios e lembretes são da área Agenda.
 */
export const SECOES_PROFISSIONAL = [
  { id: "geral", rotulo: "Visão geral" },
  { id: "atividades", rotulo: "Atividades" },
  { id: "atendimento", rotulo: "Onde atende" },
  { id: "encontrar", rotulo: "Como encontram você" },
] as const;

export type SecaoProfissional = (typeof SECOES_PROFISSIONAL)[number]["id"];

interface PerfilParaSecoes {
  pendencias: readonly PendenciaPerfilProfissional[];
}

// De qual seção é cada pendência do servidor (é lá que ela se resolve).
const SECAO_DA_PENDENCIA: Record<PendenciaPerfilProfissional, SecaoProfissional> = {
  atividade: "atividades",
  base: "atendimento",
  area: "atendimento",
};

/** A seção tem algo que falta para ativar o perfil? (Só Atividades e Onde atende podem ter.) */
export function secaoComPendencia(perfil: PerfilParaSecoes, secao: SecaoProfissional): boolean {
  return perfil.pendencias.some((pendencia) => SECAO_DA_PENDENCIA[pendencia] === secao);
}

const ROTULO_PENDENCIA_ACAO: Record<PendenciaPerfilProfissional, string> = {
  base: "Cadastrar e confirmar sua base no mapa",
  atividade: "Adicionar uma atividade",
  area: "Definir onde você atende",
};

/** As pendências na ordem das DEPENDÊNCIAS (a base é a referência do raio), com a seção onde resolver. */
export function pendenciasPorSecao(perfil: PerfilParaSecoes): { pendencia: PendenciaPerfilProfissional; rotulo: string; secao: SecaoProfissional }[] {
  return (["base", "atividade", "area"] as const)
    .filter((pendencia) => perfil.pendencias.includes(pendencia))
    .map((pendencia) => ({ pendencia, rotulo: ROTULO_PENDENCIA_ACAO[pendencia], secao: SECAO_DA_PENDENCIA[pendencia] }));
}

/* ---------- Base ---------- */

/**
 * O formulário tem um endereço materialmente DIFERENTE do salvo? (Mesma regra que derruba o ponto no
 * servidor; CEP comparado só pelos dígitos.) Enquanto for verdade, o mapa não mostra nem confirma ponto.
 */
export function enderecoDoFormularioMudou(base: BaseProfissionalDoDono | null, formulario: { cep: string } & Record<string, string | null | undefined>): boolean {
  if (!base) return false;
  return alteracaoInvalidaLocalizacao(base, { ...formulario, cep: formulario.cep.replace(/\D/g, "") });
}

/* ---------- Atividades ---------- */

export function servicosDoCatalogo(catalogo: CatalogoServicos): ServicoCatalogo[] {
  return catalogo.categorias.flatMap((categoria) => categoria.servicos);
}

/** Atividades que ainda podem entrar: nenhuma se já há 3; nunca uma repetida. */
export function atividadesParaAdicionar(catalogo: CatalogoServicos, atividades: readonly AtividadeDoPerfil[]): ServicoCatalogo[] {
  if (atividades.length >= LIMITES_PERFIL_PROFISSIONAL.maximoServicos) return [];
  const jaTem = new Set(atividades.map((atividade) => atividade.atividadeId));
  return servicosDoCatalogo(catalogo).filter((servico) => !jaTem.has(servico.id));
}

/**
 * Clicar numa opção de atributo. Seleção ÚNICA troca a opção do atributo; MÚLTIPLA liga/desliga.
 * Quem diz o tipo é o catálogo — a tela não conhece atividade nenhuma pelo nome.
 */
export function alternarOpcao(selecionadas: readonly string[], opcaoId: string, atributo: { tipoSelecao: "unica" | "multipla"; opcoes: readonly { id: string }[] }): string[] {
  if (selecionadas.includes(opcaoId)) return selecionadas.filter((id) => id !== opcaoId);
  if (atributo.tipoSelecao === "multipla") return [...selecionadas, opcaoId];
  const doAtributo = new Set(atributo.opcoes.map((opcao) => opcao.id));
  return [...selecionadas.filter((id) => !doAtributo.has(id)), opcaoId];
}

/**
 * Itens OBRIGATÓRIOS da atividade ainda sem nenhuma opção marcada (ex.: Veículo do Entregador). Quem
 * diz o que é obrigatório é o catálogo; o servidor confere de novo ao adicionar e ao salvar.
 */
export function atributosSemEscolha(servico: ServicoCatalogo | undefined, opcaoIds: readonly string[]): ServicoCatalogo["atributos"] {
  if (!servico) return [];
  return servico.atributos.filter((atributo) => atributo.obrigatorio && atributo.opcoes.length > 0 && !atributo.opcoes.some((opcao) => opcaoIds.includes(opcao.id)));
}

/** Nomes do que a atividade marcou (especialidades e opções), na ordem do catálogo. */
export function resumoEscolhas(atividade: Pick<AtividadeDoPerfil, "especialidadeIds" | "opcaoIds">, servico: ServicoCatalogo | undefined): string[] {
  if (!servico) return [];
  const especialidades = servico.especialidades.filter((item) => atividade.especialidadeIds.includes(item.id)).map((item) => item.nome);
  const opcoes = servico.atributos.flatMap((atributo) => atributo.opcoes).filter((item) => atividade.opcaoIds.includes(item.id)).map((item) => item.nome);
  return [...especialidades, ...opcoes];
}

export function alternarId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

/* ---------- Situação ---------- */

export const ROTULO_SITUACAO: Record<SituacaoPerfilProfissional, string> = {
  ativo: "Ativo",
  incompleto: "Incompleto",
  inativo: "Pausado",
};

const ROTULO_PENDENCIA: Record<PendenciaPerfilProfissional, string> = {
  atividade: "uma atividade",
  base: "sua base no mapa",
  area: "uma área de atuação",
};

export function textoPendencias(pendencias: readonly PendenciaPerfilProfissional[]): string | null {
  if (pendencias.length === 0) return null;
  return `Falta: ${pendencias.map((pendencia) => ROTULO_PENDENCIA[pendencia]).join(", ")}.`;
}

/* ---------- Áreas ---------- */

export const metrosParaKm = (metros: number) => Math.round(metros / 100) / 10;
export const kmParaMetros = (km: number) => Math.round(km * 1000);

export function descricaoArea(area: AreaAtuacaoDoDono): string {
  if (area.modalidade === "raio") return `Até ${String(metrosParaKm(area.raioMetros ?? 0)).replace(".", ",")} km da base`;
  if (area.modalidade === "municipio") return area.municipio ? `${area.municipio.nome} – ${area.municipio.uf}` : "Município";
  return "Área desenhada";
}

export function aplicacaoArea(area: AreaAtuacaoDoDono, atividades: readonly AtividadeDoPerfil[]): string {
  if (area.todasAtividades) return "Todas as atividades";
  const nomes = atividades.filter((atividade) => area.atividadeIds.includes(atividade.id)).map((atividade) => atividade.nome);
  return nomes.length > 0 ? nomes.join(", ") : "Nenhuma atividade";
}

export function podeAtivarMaisAreas(areas: readonly AreaAtuacaoDoDono[]): boolean {
  return areas.filter((area) => area.ativa).length < LIMITES_PERFIL_PROFISSIONAL.maximoAreas;
}

/* ---------- Só do app: digitação de hora e do raio (a Web usa os controles do navegador) ---------- */

/** Máscara "HH:MM" enquanto a pessoa digita (só dígitos entram). */
export function mascararHora(texto: string): string {
  const digitos = texto.replace(/\D/g, "").slice(0, 4);
  return digitos.length <= 2 ? digitos : `${digitos.slice(0, 2)}:${digitos.slice(2)}`;
}

export const RAIO_MINIMO_KM = 1;
export const RAIO_MAXIMO_KM = LIMITES_PERFIL_PROFISSIONAL.raioMaximoMetros / 1000;
export const PASSO_RAIO_KM = 0.5;

/** Raio depois de tocar em − ou +: passo de 0,5 km, sempre dentro de 1 km e do máximo da versão. */
export function ajustarRaioKm(km: number, sentido: 1 | -1): number {
  const novo = Math.round((km + sentido * PASSO_RAIO_KM) * 2) / 2;
  return Math.min(Math.max(novo, RAIO_MINIMO_KM), RAIO_MAXIMO_KM);
}

/** Desenho pronto para enviar: polígono precisa de pelo menos 3 cantos (o servidor valida a forma). */
export const desenhoPronto = (vertices: readonly unknown[]) => vertices.length >= 3;


/* ---------- Alterações não salvas da atividade em edição ---------- */

/*
 * Cada parte da atividade salva sozinha (escolhas, serviços oferecidos, horários) e "Concluir" não
 * salva nada. Para sair da etapa com algo pendente, a tela precisa dizer ONDE agir — não só "salve".
 */
export type BlocoPendente = "escolhas" | "servicos" | "horarios";

const ORDEM_BLOCOS: readonly BlocoPendente[] = ["escolhas", "servicos", "horarios"];

export const ROTULO_BLOCO_PENDENTE: Record<BlocoPendente, string> = { escolhas: "Especialidades e opções", servicos: "Serviços oferecidos", horarios: "Horários" };

// Os botões que resolvem cada bloco, com os nomes que aparecem na tela.
const ACOES_DO_BLOCO: Record<BlocoPendente, string> = {
  escolhas: "“Salvar” ou “Descartar”",
  servicos: "“Salvar” (ou “Adicionar”) ou “Cancelar” no serviço aberto",
  horarios: "“Salvar horários” ou “Descartar”",
};

export interface PendenciasAtividade {
  atividade: string;
  blocos: readonly BlocoPendente[];
}

/** Os blocos com alteração não salva, na ordem em que aparecem na tela; null = nada pendente. */
export function pendenciasDaAtividade(atividade: string, alterados: Record<BlocoPendente, boolean>): PendenciasAtividade | null {
  const blocos = ORDEM_BLOCOS.filter((bloco) => alterados[bloco]);
  return blocos.length > 0 ? { atividade, blocos } : null;
}

const listaDeNomes = (nomes: readonly string[]) => (nomes.length <= 1 ? (nomes[0] ?? "") : `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`);

/** Aviso ao tentar sair: "Diarista: salve ou descarte as alterações em Horários para continuar." */
export function avisoPendenciasAtividade({ atividade, blocos }: PendenciasAtividade): string {
  return `${atividade}: salve ou descarte as alterações em ${listaDeNomes(blocos.map((bloco) => ROTULO_BLOCO_PENDENTE[bloco]))} para continuar.`;
}

/** O que aparece no próprio bloco destacado: o que falta e qual botão usar. */
export function orientacaoDoBloco(bloco: BlocoPendente): string {
  return `Alterações não salvas em ${ROTULO_BLOCO_PENDENTE[bloco]}. Use ${ACOES_DO_BLOCO[bloco]} para continuar.`;
}

/** Junto do "Concluir" desabilitado: o mesmo motivo, com os blocos. */
export const motivoConcluirBloqueado = (pendencias: PendenciasAtividade) => `Salve ou descarte as alterações em ${listaDeNomes(pendencias.blocos.map((bloco) => ROTULO_BLOCO_PENDENTE[bloco]))}.`;
