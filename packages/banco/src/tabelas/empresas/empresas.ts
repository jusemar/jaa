import { sql } from "drizzle-orm";
import { boolean, check, index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tiposEmpresa } from "./tipos-empresa.js";

// Estados de operação da empresa. Novos estados (ex.: suspensa, encerrada) entram como novos valores.
export const statusEmpresa = pgEnum("status_empresa", ["ativa"]);

// Como a Compra Rápida mostra os produtos (escolha do gestor). Mantido em sincronia com LAYOUTS_COMPRA_RAPIDA em @jaa/contratos.
export const layoutCompraRapida = pgEnum("layout_compra_rapida", ["lista", "grade"]);

/**
 * Empresa = unidade de isolamento comercial (tenant lógico) em banco compartilhado.
 * Quem fala nas conversas é a IDENTIDADE EMPRESARIAL dela (identidades.empresa_id); o nome público
 * (nomeExibicao) e o @usuario vivem na identidade, sem cópia aqui, para não existirem duas fontes.
 * Quem pode operar a empresa está em membros_empresa; nunca em uma coluna "dono" nesta tabela.
 * Criação: empresa, identidade empresarial e proprietário na MESMA transação (garantido por trigger
 * de constraint diferido; ver migration 0007).
 */
export const empresas = pgTable(
  "empresas",
  {
    id: uuid().primaryKey().defaultRandom(),
    // Identificador PÚBLICO da futura loja (/loja/<slug>). Não autoriza nada: acesso usa ids e vínculos.
    slug: text().notNull(),
    status: statusEmpresa().notNull().default("ativa"),
    /*
     * Fuso (IANA) em que a OPERAÇÃO da empresa acontece: é por ele que um instante vira o "dia de
     * hoje" da empresa (ex.: qual programação semanal do cardápio vale agora) — nunca pelo relógio de
     * quem está comprando. O horário de funcionamento usa o mesmo fuso.
     */
    // Mantido em sincronia com FUSO_HORARIO_PADRAO em @jaa/contratos.
    fusoHorario: text().notNull().default("America/Sao_Paulo"),
    /*
     * A empresa CONTROLA horário de funcionamento? Falso (padrão) = recebe pedidos a qualquer hora —
     * é o comportamento de toda empresa que nunca configurou horário, e de todas as que existiam
     * antes desta coluna. Ligado, valem os períodos de `periodos_funcionamento_empresa` (sem período
     * nenhum = sempre fechada). Desligar não apaga os períodos.
     */
    horarioFuncionamentoAtivo: boolean().notNull().default(false),
    /*
     * TIPO principal (Pizzaria, Salão…). Nulo = empresa anterior aos tipos (ou criada por cliente
     * antigo): o proprietário escolhe depois. Não decide recurso nenhum — isso é `capacidades_empresa`.
     */
    tipoEmpresaId: uuid().references(() => tiposEmpresa.id, { onDelete: "restrict" }),
    // Descrição curta da atividade quando o tipo é "Outro" (exigida pela API nesse caso).
    tipoDescricao: text(),
    /*
     * APRESENTAÇÃO dos produtos na Compra Rápida e no Autoatendimento: "lista" (cartões largos, foto ao
     * lado) ou "grade" (duas colunas no celular). Só aparência: não muda preço, oferta nem pagamento.
     * Padrão "lista" — o layout de referência (Sabor da Casa); nunca deduzido do tipo da empresa.
     */
    layoutCompraRapida: layoutCompraRapida().notNull().default("lista"),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (tabela) => [
    uniqueIndex("empresas_slug_unico").on(tabela.slug),
    index("empresas_tipo_empresa_id_idx").on(tabela.tipoEmpresaId),
    // Busca unificada (0076): a atividade descrita quando o tipo é "Outro".
    index("empresas_tipo_descricao_busca_trgm").using("gin", sql`jaa_normalizar(${tabela.tipoDescricao}) gin_trgm_ops`).where(sql`${tabela.tipoDescricao} is not null`),
    check("empresas_tipo_descricao_valida", sql`${tabela.tipoDescricao} is null or (${tabela.tipoEmpresaId} is not null and char_length(${tabela.tipoDescricao}) between 3 and 60)`),
    // Mantido em sincronia com slugEmpresaSchema em @jaa/contratos.
    check("empresas_fuso_horario_valido", sql`char_length(${tabela.fusoHorario}) between 1 and 64`),
    check("empresas_slug_formato", sql`${tabela.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${tabela.slug}) between 3 and 60`),
  ],
);
