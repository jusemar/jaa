import type { Banco } from "@jaa/banco";
import { identidades, membrosEmpresa } from "@jaa/banco/schema";
import { nomeUsuarioSchema, slugsCandidatosDoNomeUsuario } from "@jaa/contratos";
import { and, eq } from "drizzle-orm";
import { ErroViolacaoUnicaEmpresa, inserirEmpresaComProprietario } from "../repositorios/repositorio-empresas.js";

type ResultadoProvisionamento =
  | { tipo: "criada" | "existente"; identidadeId: string; empresaId: string }
  | { tipo: "nome-usuario-invalido"; mensagem: string }
  // O @usuario existe e NÃO é uma empresa desta conta: nunca se toma a identidade de outro.
  | { tipo: "nome-usuario-indisponivel" };

/*
 * EMPRESA DE ATENDIMENTO por procedimento controlado (script), nunca por rota — ex.: o suporte de
 * plataformas parceiras atendido pelo Jaaa. É uma empresa COMUM (empresa + identidade empresarial +
 * vínculo de PROPRIETÁRIO), igual à criada pela tela, com duas diferenças da operação: nasce SEM
 * capacidades (só conversa: sem catálogo, pedidos ou agenda) e não passa pelo teto de empresas criadas.
 * NÃO é identidade oficial: a marca oficial é só do Suporte do Jaaa e, nesta versão, impede visitantes.
 *
 * Idempotente: se a conta já é proprietária da empresa daquele @usuario, devolve a existente sem mudar
 * nada (nome e logo trocados depois pela tela continuam valendo).
 */
export async function provisionarEmpresaDeAtendimento(
  banco: Banco,
  usuarioId: string,
  entrada: { nome: string; nomeUsuario: string },
): Promise<ResultadoProvisionamento> {
  const validado = nomeUsuarioSchema.safeParse(entrada.nomeUsuario);
  if (!validado.success) return { tipo: "nome-usuario-invalido", mensagem: validado.error.issues[0]?.message ?? "@usuario inválido." };
  const nomeUsuario = validado.data;

  const existente = await empresaDaContaPeloNomeUsuario(banco, usuarioId, nomeUsuario);
  if (existente !== undefined) return existente ? { tipo: "existente", ...existente } : { tipo: "nome-usuario-indisponivel" };

  const candidatos = slugsCandidatosDoNomeUsuario(nomeUsuario);
  for (const [indice, slug] of candidatos.entries()) {
    try {
      await inserirEmpresaComProprietario(banco, { usuarioId, nome: entrada.nome, nomeUsuario, slug, capacidades: [] });
      const criada = await empresaDaContaPeloNomeUsuario(banco, usuarioId, nomeUsuario);
      if (!criada) throw new Error("Empresa de atendimento criada não encontrada.");
      return { tipo: "criada", ...criada };
    } catch (erro) {
      if (!(erro instanceof ErroViolacaoUnicaEmpresa)) throw erro;
      if (erro.violacao === "slug" && indice < candidatos.length - 1) continue;
      // @usuario tomado em corrida (ou slug esgotado): decide pelo que existe agora.
      const agora = await empresaDaContaPeloNomeUsuario(banco, usuarioId, nomeUsuario);
      return agora ? { tipo: "existente", ...agora } : { tipo: "nome-usuario-indisponivel" };
    }
  }
  return { tipo: "nome-usuario-indisponivel" };
}

/** undefined = @usuario livre; null = em uso por outra identidade; senão, a empresa desta conta. */
async function empresaDaContaPeloNomeUsuario(banco: Banco, usuarioId: string, nomeUsuario: string) {
  const [identidade] = await banco
    .select({ identidadeId: identidades.id, empresaId: identidades.empresaId, tipo: identidades.tipo })
    .from(identidades)
    .where(eq(identidades.nomeUsuario, nomeUsuario))
    .limit(1);
  if (!identidade) return undefined;
  if (identidade.tipo !== "empresarial" || !identidade.empresaId) return null;
  const [proprietario] = await banco
    .select({ empresaId: membrosEmpresa.empresaId })
    .from(membrosEmpresa)
    .where(and(eq(membrosEmpresa.empresaId, identidade.empresaId), eq(membrosEmpresa.usuarioId, usuarioId), eq(membrosEmpresa.papel, "proprietario")))
    .limit(1);
  return proprietario ? { identidadeId: identidade.identidadeId, empresaId: identidade.empresaId } : null;
}
