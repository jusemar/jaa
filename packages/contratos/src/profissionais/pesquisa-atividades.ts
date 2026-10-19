import * as z from "zod";

/*
 * PESQUISA DE ATIVIDADES do catálogo oficial do Jaaa, para o profissional ESCOLHER a sua (Perfil
 * Profissional). O catálogo é grande demais para ser uma lista: digita-se e o servidor devolve as mais
 * próximas — pelo nome, sinônimos e termos das especialidades, sem acento nem caixa. Não cria atividade:
 * faltou a do profissional, o caminho é o Suporte.
 */

// Nunca uma lista longa: no máximo estas sugestões por vez.
export const LIMITE_SUGESTOES_ATIVIDADE = 5;
// Menos que isto não pesquisa (o campo vazio só orienta).
export const TAMANHO_MINIMO_PESQUISA_ATIVIDADE = 2;

export const pesquisaAtividadesEntradaSchema = z.object({ termo: z.string().trim().min(TAMANHO_MINIMO_PESQUISA_ATIVIDADE).max(80) });

export const atividadeSugeridaSchema = z.object({
  // Id da atividade no catálogo (o mesmo de `servicoCatalogoSchema`).
  id: z.uuid(),
  nome: z.string(),
  categoriaNome: z.string(),
  // O termo do catálogo que correspondeu ("pedicure", "corte masculino"); igual ao nome quando foi ele.
  termoEncontrado: z.string(),
});

export type AtividadeSugerida = z.infer<typeof atividadeSugeridaSchema>;

export const respostaPesquisaAtividadesSchema = z.object({ atividades: z.array(atividadeSugeridaSchema).max(LIMITE_SUGESTOES_ATIVIDADE) });

export type RespostaPesquisaAtividades = z.infer<typeof respostaPesquisaAtividadesSchema>;
