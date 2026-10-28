import * as z from "zod";

/*
 * IDENTIDADES OFICIAIS do Jaaa (ex.: Suporte). Por baixo, uma identidade EMPRESARIAL comum (o tipo
 * continua fechado), operada por contas autorizadas; a marca oficial tira dela o comércio e a vitrine.
 * Para quem conversa, é só "Suporte": nunca aparece quem opera.
 */
// Mantido em sincronia com o enum `papel_identidade_oficial` do banco.
export const papelIdentidadeOficialSchema = z.enum(["suporte"]);

export type PapelIdentidadeOficial = z.infer<typeof papelIdentidadeOficialSchema>;

/** `GET /suporte`: quem é o Suporte (só o que já é público). Os apps não guardam id fixo nenhum. */
export const identidadeSuporteSchema = z
  .object({
    identidadeId: z.uuid(),
    nomeExibicao: z.string(),
    nomeUsuario: z.string(),
    fotoUrl: z.url().nullable(),
  })
  .strict();

export type IdentidadeSuporte = z.infer<typeof identidadeSuporteSchema>;

// Rascunho sugerido quando a pessoa não encontra a atividade no Perfil profissional (nunca enviado sozinho).
export const RASCUNHO_ATIVIDADE_NAO_ENCONTRADA = "Não encontrei minha atividade profissional.";
