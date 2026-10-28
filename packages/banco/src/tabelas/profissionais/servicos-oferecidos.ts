import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { servicosPerfil } from "./perfis-profissionais.js";

/**
 * SERVIÇO OFERECIDO: o que o profissional VENDE dentro de uma atividade do perfil ("Corte — R$ 40,00 —
 * 60 min" na atividade Barbeiro). Criado pelo próprio profissional, com nome livre: NÃO é catálogo do
 * Jaa (`servicos_profissionais` = atividade; `especialidades_servico` = especialidade) e nunca altera
 * o catálogo.
 *
 * Pertence a UMA atividade do perfil (FK composta com o perfil: nunca aponta para atividade alheia).
 * Remover a atividade remove os serviços dela — hoje nada depende deles. HISTÓRICO FUTURO: reservas
 * deverão referenciar esta tabela com ON DELETE RESTRICT (e guardar snapshot de nome/preço/duração);
 * aí a cascata PARA na reserva e nada do histórico some — o caminho para tirar de vista é `ativo`.
 *
 * Dinheiro em centavos inteiros, como Produto. `nome_normalizado` (sem acento, minúsculo) existe para a
 * busca futura ("corte" → quem oferece Corte), com GIN de trigramas como o dicionário de termos.
 */
export const servicosOferecidos = pgTable(
  "servicos_oferecidos",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    // Opcional (0068): o mesmo perfil da atividade (ou nenhum, se ela não tem).
    perfilId: uuid(),
    servicoPerfilId: uuid().notNull(),
    // A agenda da atividade (obrigatória): é por ela que o domínio da agenda lê e confere.
    agendaId: uuid().notNull(),
    nome: text().notNull(),
    nomeNormalizado: text()
      .notNull()
      .generatedAlwaysAs(sql`jaa_normalizar(nome)`),
    descricao: text(),
    precoCentavos: integer().notNull(),
    duracaoMinutos: integer().notNull(),
    ativo: boolean().notNull().default(true),
    // Ordem de exibição dentro da atividade (menor primeiro; empate pelo id, que é cronológico).
    ordem: integer().notNull().default(0),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    foreignKey({
      name: "servicos_oferecidos_atividade_do_perfil_fk",
      columns: [tabela.servicoPerfilId, tabela.perfilId],
      foreignColumns: [servicosPerfil.id, servicosPerfil.perfilId],
    }).onDelete("cascade"),
    // A atividade é da MESMA agenda (vale quando agenda_id está preenchido).
    foreignKey({
      name: "servicos_oferecidos_atividade_da_agenda_fk",
      columns: [tabela.servicoPerfilId, tabela.agendaId],
      foreignColumns: [servicosPerfil.id, servicosPerfil.agendaId],
    }).onDelete("cascade"),
    // Na mesma atividade, o mesmo nome (sem acento/maiúsculas) não se repete.
    uniqueIndex("servicos_oferecidos_nome_por_atividade_unico").on(tabela.servicoPerfilId, tabela.nomeNormalizado),
    // Alvo da FK composta dos agendamentos: o serviço reservado é sempre do MESMO perfil.
    uniqueIndex("servicos_oferecidos_id_perfil_unico").on(tabela.id, tabela.perfilId),
    // Alvo da FK composta dos agendamentos pela agenda.
    uniqueIndex("servicos_oferecidos_id_agenda_unico").on(tabela.id, tabela.agendaId),
    index("servicos_oferecidos_atividade_ordem_idx").on(tabela.servicoPerfilId, tabela.ordem),
    index("servicos_oferecidos_nome_trgm").using("gin", tabela.nomeNormalizado.op("gin_trgm_ops")),
    check("servicos_oferecidos_nome_valido", sql`char_length(${tabela.nome}) between 1 and 60 and ${tabela.nome} = btrim(${tabela.nome})`),
    check("servicos_oferecidos_descricao_valida", sql`${tabela.descricao} is null or (char_length(${tabela.descricao}) between 1 and 300 and ${tabela.descricao} = btrim(${tabela.descricao}))`),
    // Limites do preço espelham `precoCentavosSchema` (o teto exato é do servidor).
    check("servicos_oferecidos_preco_positivo", sql`${tabela.precoCentavos} > 0`),
    check("servicos_oferecidos_duracao_valida", sql`${tabela.duracaoMinutos} between 5 and 720`),
    check("servicos_oferecidos_ordem_valida", sql`${tabela.ordem} >= 0`),
  ],
);
