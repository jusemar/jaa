import * as z from "zod";

/*
 * CLIENTE SEM CONTA NO JAAA (0078): quem chegou presencialmente ou ligou. Quem administra a agenda (o
 * profissional ou a recepção da empresa) registra só NOME e, se quiser, TELEFONE — que ficam no próprio
 * agendamento, como o resto do que foi contratado. Nenhuma conta, identidade ou cadastro é criado; nada de
 * conversa, aviso ou contato com ele pelo Jaaa. Arquivo próprio: usado pelo agendamento e pelo encaixe.
 */

export const LIMITES_CLIENTE_EXTERNO = { nomeMaximo: 80 } as const;

// Espaços repetidos colapsam; o banco confere 1–80 caracteres sem espaço nas pontas.
export const nomeClienteExternoSchema = z
  .string()
  .transform((valor) => valor.normalize("NFC").replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(2, "Informe o nome do cliente.")
      .max(LIMITES_CLIENTE_EXTERNO.nomeMaximo, `O nome deve ter no máximo ${LIMITES_CLIENTE_EXTERNO.nomeMaximo} caracteres.`)
      .refine((valor) => !/[\p{Cc}]/u.test(valor), "O nome contém caracteres inválidos."),
  );

/**
 * Telefone opcional, como a pessoa digita ("(31) 99999-9999"); vira E.164 (+55 + DDD + número, fixo ou celular).
 * Vazio = sem telefone. Só para contato de quem administra: nunca vira conta, login ou busca.
 */
export function normalizarTelefoneClienteExterno(texto: string): string | null | "invalido" {
  const digitos = texto.replace(/\D/g, "");
  if (digitos === "") return null;
  const nacional = digitos.length > 11 && digitos.startsWith("55") ? digitos.slice(2) : digitos;
  if (!/^[1-9]{2}[2-9][0-9]{7,8}$/.test(nacional)) return "invalido";
  return `+55${nacional}`;
}

export const clienteExternoEntradaSchema = z
  .object({
    nome: nomeClienteExternoSchema,
    telefone: z
      .string()
      .max(30)
      .optional()
      .transform((valor, contexto) => {
        const normalizado = normalizarTelefoneClienteExterno(valor ?? "");
        if (normalizado === "invalido") {
          contexto.addIssue({ code: "custom", message: "Telefone inválido. Use DDD e número, como (31) 99999-9999." });
          return z.NEVER;
        }
        return normalizado;
      }),
  })
  .strict();

export type ClienteExternoEntrada = z.input<typeof clienteExternoEntradaSchema>;

export const clienteExternoSchema = z.object({ nome: z.string(), telefone: z.string().nullable() }).strict();

export type ClienteExterno = z.infer<typeof clienteExternoSchema>;

/** "+5531999998888" → "(31) 99999-8888" (fixo: "(31) 3333-4444"). */
export function formatarTelefoneClienteExterno(e164: string): string {
  const nacional = e164.replace(/^\+55/, "");
  const ddd = nacional.slice(0, 2);
  const numero = nacional.slice(2);
  return numero.length === 9 ? `(${ddd}) ${numero.slice(0, 5)}-${numero.slice(5)}` : `(${ddd}) ${numero.slice(0, 4)}-${numero.slice(4)}`;
}
