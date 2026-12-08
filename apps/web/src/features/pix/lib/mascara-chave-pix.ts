import type { TipoChavePix } from "@jaa/contratos";

/*
 * MÁSCARA da chave Pix enquanto a pessoa digita (e para exibir a chave salva). Só APRESENTAÇÃO: quem decide
 * o formato gravado é `normalizarChavePix` (no formulário e de novo no servidor). E-mail e chave aleatória
 * não têm máscara: são digitados como o banco mostrou.
 */
function aplicar(caracteres: string, modelo: string): string {
  let saida = "";
  let i = 0;
  for (const simbolo of modelo) {
    if (i >= caracteres.length) break;
    if (simbolo === "#") saida += caracteres[i++];
    else saida += simbolo;
  }
  return saida;
}

export function mascararChavePix(tipo: TipoChavePix, texto: string): string {
  switch (tipo) {
    case "cpf":
      return aplicar(texto.replace(/\D/g, "").slice(0, 11), "###.###.###-##");
    case "cnpj": {
      // CNPJ alfanumérico (a partir de 2026): 12 primeiros letras ou números, 2 últimos números.
      const limpo = texto.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 14);
      return aplicar(limpo, "##.###.###/####-##");
    }
    case "telefone": {
      // Aceita colar com +55; mostra no formato nacional, que é como a pessoa conhece o próprio número.
      let digitos = texto.replace(/\D/g, "");
      if (digitos.length > 11 && digitos.startsWith("55")) digitos = digitos.slice(2);
      return aplicar(digitos.slice(0, 11), "(##) #####-####");
    }
    default:
      return texto;
  }
}

/** A chave GRAVADA (já normalizada: CPF só números, telefone +55…) mostrada de forma legível. */
export function exibirChavePix(tipo: TipoChavePix, chave: string): string {
  if (tipo === "telefone") return `+55 ${mascararChavePix("telefone", chave)}`;
  return mascararChavePix(tipo, chave);
}

/** Só o final da chave ("••••4725"), para confirmar a troca sem repetir a chave inteira na tela. */
export function finalDaChavePix(chave: string): string {
  return `••••${chave.slice(-4)}`;
}
