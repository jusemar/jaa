import * as z from "zod";

/*
 * PIX DIRETO — RECEBIMENTO DA EMPRESA (Pix Estático / BR Code). A empresa cadastra a PRÓPRIA chave Pix e o
 * dinheiro cai direto na conta dela: o Jaaa não é intermediário, não usa gateway nem API bancária, não
 * cobra taxa e não confirma pagamento (quem confirma é a empresa, conferindo o banco dela).
 *
 * VALIDAR O FORMATO ≠ CONFIRMAR A CHAVE: o Jaaa confere só se a chave está bem escrita (CPF/CNPJ com
 * dígitos verificadores, celular brasileiro, e-mail, chave aleatória). Se ela existe no DICT e se é da
 * empresa, só o banco do pagador descobre — e o nome que ele mostra é o do DICT, não o do QR Code.
 *
 * Regras do Manual de Padrões para Iniciação do Pix (BCB, v2.10.0, seções 2.5.1 e 2.6) + EMV QRCPS.
 */

// Mantido em sincronia com o enum `tipo_chave_pix` (migration 0083).
export const TIPOS_CHAVE_PIX = ["cpf", "cnpj", "telefone", "email", "aleatoria"] as const;

export const tipoChavePixSchema = z.enum(TIPOS_CHAVE_PIX);

export type TipoChavePix = z.infer<typeof tipoChavePixSchema>;

export const ROTULO_TIPO_CHAVE_PIX: Readonly<Record<TipoChavePix, string>> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  telefone: "Celular",
  email: "E-mail",
  aleatoria: "Chave aleatória",
};

/*
 * Limites do BR Code: chave até 77 (sem infoAdicional, manual 2.6.1); nome do recebedor (ID 59) até 25 e
 * cidade (ID 60) até 15 (EMV). Nome e cidade são gravados JÁ no formato do QR Code — a empresa vê
 * exatamente o que vai no código.
 */
export const LIMITES_RECEBIMENTO_PIX = { chaveMaxima: 77, nomeMaximo: 25, cidadeMaxima: 15 } as const;

function digitosVerificadoresCpfValidos(cpf: string): boolean {
  if (/^(\d)\1{10}$/.test(cpf)) return false;
  const calcular = (base: string, pesoInicial: number) => {
    const soma = [...base].reduce((total, digito, posicao) => total + Number(digito) * (pesoInicial - posicao), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return calcular(cpf.slice(0, 9), 10) === Number(cpf[9]) && calcular(cpf.slice(0, 10), 11) === Number(cpf[10]);
}

/*
 * CNPJ numérico OU ALFANUMÉRICO (o manual já traz "12ABC34501DE35"): 12 posições [0-9A-Z] + 2 dígitos
 * verificadores. O valor de cada posição é o código ASCII − 48 (para dígitos, o próprio número), com os
 * pesos de sempre — a mesma conta vale para os dois formatos.
 */
function digitosVerificadoresCnpjValidos(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const valor = (caractere: string) => caractere.charCodeAt(0) - 48;
  const calcular = (base: string) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const resto = [...base].reduce((total, caractere, posicao) => total + valor(caractere) * (pesos[posicao] ?? 0), 0) % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return calcular(cnpj.slice(0, 12)) === Number(cnpj[12]) && calcular(cnpj.slice(0, 13)) === Number(cnpj[13]);
}

export type ChavePixNormalizada = { ok: true; chave: string } | { ok: false; mensagem: string };

/**
 * A chave como a pessoa digita → o formato do DICT exigido no BR Code (manual 2.5.1). O TIPO é escolhido
 * pela pessoa: "31987654321" pode ser CPF ou celular, e adivinhar seria gravar a chave errada.
 */
export function normalizarChavePix(tipo: TipoChavePix, texto: string): ChavePixNormalizada {
  const valor = texto.trim();
  switch (tipo) {
    case "cpf": {
      const cpf = valor.replace(/[.\-\s]/g, "");
      if (!/^\d{11}$/.test(cpf) || !digitosVerificadoresCpfValidos(cpf)) return { ok: false, mensagem: "CPF inválido. Confira os 11 dígitos." };
      return { ok: true, chave: cpf };
    }
    case "cnpj": {
      const cnpj = valor.replace(/[./\-\s]/g, "").toUpperCase();
      if (!digitosVerificadoresCnpjValidos(cnpj)) return { ok: false, mensagem: "CNPJ inválido. Confira os 14 caracteres." };
      return { ok: true, chave: cnpj };
    }
    case "telefone": {
      // Chave de telefone é CELULAR brasileiro, em formato internacional: +55 + DDD + 9 + 8 dígitos.
      const digitos = valor.replace(/\D/g, "");
      const nacional = digitos.length === 13 && digitos.startsWith("55") ? digitos.slice(2) : digitos;
      if (!/^[1-9]{2}9\d{8}$/.test(nacional)) return { ok: false, mensagem: "Celular inválido. Informe DDD e número, como (31) 98765-4321." };
      return { ok: true, chave: `+55${nacional}` };
    }
    case "email": {
      const email = valor.toLowerCase();
      if (email.length > LIMITES_RECEBIMENTO_PIX.chaveMaxima || !z.email().safeParse(email).success || !/^[\x21-\x7e]+$/.test(email)) {
        return { ok: false, mensagem: "E-mail inválido (até 77 caracteres, sem acentos)." };
      }
      return { ok: true, chave: email };
    }
    case "aleatoria": {
      // Com a pontuação, em minúsculas (manual 2.5.1). Não exige a versão do UUID: o exemplo oficial não a segue.
      const aleatoria = valor.toLowerCase();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(aleatoria)) {
        return { ok: false, mensagem: "Chave aleatória inválida. Ela tem 36 caracteres, com hífens." };
      }
      return { ok: true, chave: aleatoria };
    }
  }
}

/*
 * Texto do BR Code (nome e cidade): sem acentos e só ASCII imprimível — o CRC é calculado sobre os bytes,
 * e leitores de QR tratam mal o que foge disso. Espaços repetidos colapsam; o corte respeita o limite.
 */
export function textoParaBrCode(texto: string, maximo: number): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximo)
    .trim();
}

const textoBrCodeSchema = (maximo: number, campo: string) =>
  z
    .string()
    .max(200)
    .transform((valor) => textoParaBrCode(valor, maximo))
    .pipe(z.string().min(2, `Informe ${campo}.`));

export const definirRecebimentoPixEntradaSchema = z
  .object({
    tipoChave: tipoChavePixSchema,
    chave: z.string().max(120),
    nomeRecebedor: textoBrCodeSchema(LIMITES_RECEBIMENTO_PIX.nomeMaximo, "o nome do recebedor"),
    cidade: textoBrCodeSchema(LIMITES_RECEBIMENTO_PIX.cidadeMaxima, "a cidade"),
  })
  .strict()
  .transform((entrada, contexto) => {
    const chave = normalizarChavePix(entrada.tipoChave, entrada.chave);
    if (!chave.ok) {
      contexto.addIssue({ code: "custom", path: ["chave"], message: chave.mensagem });
      return z.NEVER;
    }
    return { ...entrada, chave: chave.chave };
  });

export type DefinirRecebimentoPixEntrada = z.input<typeof definirRecebimentoPixEntradaSchema>;

export const recebimentoPixSchema = z
  .object({
    tipoChave: tipoChavePixSchema,
    chave: z.string(),
    nomeRecebedor: z.string(),
    cidade: z.string(),
    atualizadoEm: z.iso.datetime(),
  })
  .strict();

export type RecebimentoPix = z.infer<typeof recebimentoPixSchema>;

/*
 * O que a área de configuração recebe: o cadastro (ou null) e a SUGESTÃO tirada dos dados da empresa
 * (nome e cidade já no formato do QR Code) para preencher o formulário da primeira vez.
 */
export const situacaoRecebimentoPixSchema = z
  .object({
    recebimento: recebimentoPixSchema.nullable(),
    sugestao: z.object({ nomeRecebedor: z.string(), cidade: z.string() }).strict(),
    /*
     * O Pix direto já está liberado para esta empresa? Liberação gradual (decidida no servidor): com a
     * chave cadastrada mas sem liberação, a Compra Rápida continua fechada ao público. Opcional.
     */
    liberado: z.boolean().optional(),
  })
  .strict();

export type SituacaoRecebimentoPix = z.infer<typeof situacaoRecebimentoPixSchema>;
