/*
 * Textos e a checagem mínima do formulário de "Minhas empresas". Papel e status vêm do servidor: aqui
 * só viram palavras. Valor que o app ainda não conhece é mostrado como veio.
 */
export const ROTULO_PAPEL: Record<string, string> = { proprietario: "Proprietário" };

export const ROTULO_STATUS_EMPRESA: Record<string, string> = { ativa: "Ativa" };

/**
 * Nome e @usuario preenchidos: o formato e a disponibilidade quem confere é o servidor. Não há mais "endereço
 * da loja": o endereço público da empresa é o Link do Jaa (@usuario) e o servidor deriva o identificador interno.
 */
export function formularioEmpresaPronto({ nome, nomeUsuario }: { nome: string; nomeUsuario: string }): boolean {
  return nome.trim() !== "" && nomeUsuario.trim() !== "";
}
