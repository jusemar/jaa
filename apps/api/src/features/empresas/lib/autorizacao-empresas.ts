import type { Banco } from "@jaa/banco";
import { papelMembroEmpresaSchema, type PapelMembroEmpresa } from "@jaa/contratos";
import { empresaEhOficial } from "../../oficiais/repositorios/repositorio-identidades-oficiais.js";
import { buscarEmpresaDaIdentidade, buscarPapelDoUsuarioNaEmpresa } from "../repositorios/repositorio-empresas.js";

/**
 * Ponto ÚNICO de autorização empresarial: "esta conta pode fazer X nesta empresa?".
 * Rotas e casos de uso pedem uma PERMISSÃO; nunca comparam dono/usuarioId diretamente.
 * Novos papéis (administrador, atendente, funcionário, entregador) só acrescentam linhas à tabela
 * abaixo. O cliente não informa papel, dono nem slug para autorizar: tudo vem do vínculo persistido.
 */
export type PermissaoEmpresa =
  | "ver-empresa"
  | "editar-empresa"
  | "operar-identidade-empresarial"
  // Produtos: ver/gerenciar dados comerciais; disponibilidade separada (ex.: futuro atendente).
  | "ver-produtos"
  | "gerenciar-produtos"
  | "alterar-disponibilidade-produto"
  // Pedidos: ver a operação e conduzi-la (avançar status, cancelar). Um futuro atendente poderá
  // receber só "ver-pedidos" sem operar.
  | "ver-pedidos"
  | "gerenciar-pedidos"
  // Quadro de entregadores e atribuição das entregas. NÃO é o que autoriza ENTREGAR: quem entrega
  // tem vínculo de entregador (features/entregas), que não dá nenhuma permissão administrativa.
  | "gerenciar-entregadores"
  // Zonas de entrega e automação do despacho (quantidade, tempo, combinação). Separadas de
  // "gerenciar-entregadores": um futuro supervisor pode configurar a logística sem mexer em vínculos.
  | "ver-logistica"
  | "gerenciar-logistica";

const PERMISSOES_POR_PAPEL: Record<PapelMembroEmpresa, ReadonlySet<PermissaoEmpresa>> = {
  proprietario: new Set([
    "ver-empresa",
    "editar-empresa",
    "operar-identidade-empresarial",
    "ver-produtos",
    "gerenciar-produtos",
    "alterar-disponibilidade-produto",
    "ver-pedidos",
    "gerenciar-pedidos",
    "gerenciar-entregadores",
    "ver-logistica",
    "gerenciar-logistica",
  ]),
};

export function papelPermite(papel: PapelMembroEmpresa, permissao: PermissaoEmpresa): boolean {
  return PERMISSOES_POR_PAPEL[papel].has(permissao);
}

// Papéis que têm a permissão (para consultas em massa no banco, ex.: quem recebe o push de uma empresa).
export function papeisComPermissao(permissao: PermissaoEmpresa): PapelMembroEmpresa[] {
  return papelMembroEmpresaSchema.options.filter((papel) => papelPermite(papel, permissao));
}

export type AcessoEmpresa = { empresaId: string; papel: PapelMembroEmpresa };

/*
 * IDENTIDADE OFICIAL (ex.: Suporte): a empresa técnica por trás dela só serve para OPERAR a identidade
 * (conversar). Nenhum papel ganha comércio, logística ou edição dela — é aqui, no ponto único, que
 * produtos, pedidos, entregadores e zonas ficam recusados mesmo para quem contorna a interface.
 */
const PERMISSOES_EM_EMPRESA_OFICIAL: ReadonlySet<PermissaoEmpresa> = new Set(["ver-empresa", "operar-identidade-empresarial"]);

// null = sem acesso OU empresa inexistente (quem chama responde 404, sem revelar a diferença).
export async function autorizarEmpresa(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  permissao: PermissaoEmpresa,
): Promise<AcessoEmpresa | null> {
  const papel = await buscarPapelDoUsuarioNaEmpresa(banco, usuarioId, empresaId);
  if (!papel || !papelPermite(papel, permissao)) return null;
  if (!PERMISSOES_EM_EMPRESA_OFICIAL.has(permissao) && (await empresaEhOficial(banco, empresaId))) return null;
  return { empresaId, papel };
}

// A conta pode agir como esta identidade EMPRESARIAL? (identidade pessoal: ver autorizacao-identidades)
export async function autorizarIdentidadeEmpresarial(banco: Banco, usuarioId: string, identidadeId: string): Promise<AcessoEmpresa | null> {
  const empresaId = await buscarEmpresaDaIdentidade(banco, identidadeId);
  return empresaId ? autorizarEmpresa(banco, usuarioId, empresaId, "operar-identidade-empresarial") : null;
}
