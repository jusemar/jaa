import type { Banco } from "@jaa/banco";
import { papelMembroEmpresaSchema, type CapacidadeEmpresa, type ErroApi, type PapelMembroEmpresa } from "@jaa/contratos";
import type { FastifyReply, FastifyRequest } from "fastify";
import { obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { empresaEhOficial } from "../../oficiais/repositorios/repositorio-identidades-oficiais.js";
import { buscarEmpresaDaIdentidade, buscarPapelDoUsuarioNaEmpresa } from "../repositorios/repositorio-empresas.js";
import { empresaTemCapacidade } from "../repositorios/repositorio-tipos-empresa.js";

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
  | "gerenciar-logistica"
  // Equipe (0072): ver a Agenda da Equipe e os vínculos; convidar, negociar, encerrar vínculos e
  // administrar os atendimentos marcados pela empresa. Futuros papéis (recepção) poderão ter só "ver-equipe".
  | "ver-equipe"
  | "gerenciar-equipe"
  // Financeiro com os profissionais (0074): ver a conta e o demonstrativo; registrar acerto, ajuste e estorno.
  // Sem capacidade associada de propósito: desligar `equipe` não pode esconder o que ainda está pendente.
  | "ver-financeiro"
  | "gerenciar-financeiro"
  // Recebimento Pix (0083): a chave Pix PRÓPRIA da empresa. Gerenciar é trocar para onde vai o dinheiro dos
  // clientes — por isso permissão própria. Sem capacidade associada: a estrutura serve a qualquer recurso.
  | "ver-recebimento-pix"
  | "gerenciar-recebimento-pix"
  // Central de Pagamentos (docs/pagamentos.md): ver os provedores disponíveis e a situação de cada um. Sem
  // capacidade associada: quem decide se um provedor existe para a empresa é o adaptador dele. Gerenciar é
  // ativar/desativar provedores e conectar contas externas (para onde vai o dinheiro): só o proprietário.
  | "ver-pagamentos"
  | "gerenciar-pagamentos";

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
    "ver-equipe",
    "gerenciar-equipe",
    "ver-financeiro",
    "gerenciar-financeiro",
    "ver-recebimento-pix",
    "gerenciar-recebimento-pix",
    "ver-pagamentos",
    "gerenciar-pagamentos",
  ]),
};

export function papelPermite(papel: PapelMembroEmpresa, permissao: PermissaoEmpresa): boolean {
  return PERMISSOES_POR_PAPEL[papel].has(permissao);
}

// Papéis que têm a permissão (para consultas em massa no banco, ex.: quem recebe o push de uma empresa).
export function papeisComPermissao(permissao: PermissaoEmpresa): PapelMembroEmpresa[] {
  return papelMembroEmpresaSchema.options.filter((papel) => papelPermite(papel, permissao));
}

/*
 * PERMISSÃO × CAPACIDADE — duas perguntas diferentes, respondidas AQUI, juntas:
 * - permissão: o PAPEL deste membro pode fazer a ação? (tabela acima);
 * - capacidade: a EMPRESA tem o recurso? (`capacidades_empresa`).
 * Proprietário de empresa sem `catalogo` não gerencia produtos; sem `entrega`, não mexe em
 * entregadores, zonas nem saídas. Nada de `tipo === "restaurante"` espalhado: o tipo só sugere
 * capacidades na criação. Permissão sem capacidade associada (ver/editar a empresa, operar a
 * identidade) vale para qualquer empresa.
 */
const CAPACIDADE_DA_PERMISSAO: Partial<Record<PermissaoEmpresa, CapacidadeEmpresa>> = {
  "ver-produtos": "catalogo",
  "gerenciar-produtos": "catalogo",
  "alterar-disponibilidade-produto": "catalogo",
  "ver-pedidos": "pedidos",
  "gerenciar-pedidos": "pedidos",
  "gerenciar-entregadores": "entrega",
  "ver-logistica": "entrega",
  "gerenciar-logistica": "entrega",
  // `equipe` exige `agenda` (dependência conferida no banco): sem agenda não há equipe.
  "ver-equipe": "equipe",
  "gerenciar-equipe": "equipe",
};

export function capacidadeExigidaPor(permissao: PermissaoEmpresa): CapacidadeEmpresa | null {
  return CAPACIDADE_DA_PERMISSAO[permissao] ?? null;
}

export type AcessoEmpresa = { empresaId: string; papel: PapelMembroEmpresa };

/*
 * IDENTIDADE OFICIAL (ex.: Suporte): a empresa técnica por trás dela só serve para OPERAR a identidade
 * (conversar). Nenhum papel ganha comércio, logística ou edição dela — é aqui, no ponto único, que
 * produtos, pedidos, entregadores e zonas ficam recusados mesmo para quem contorna a interface.
 */
const PERMISSOES_EM_EMPRESA_OFICIAL: ReadonlySet<PermissaoEmpresa> = new Set(["ver-empresa", "operar-identidade-empresarial"]);

/*
 * null = sem acesso, empresa inexistente OU empresa sem a capacidade (quem chama responde 404, sem
 * revelar a diferença — a interface nem oferece a área). `capacidadeAdicional`: recurso mais específico
 * que a permissão (ex.: grupos de opções = `opcoes_produto`, além do `catalogo` de "gerenciar-produtos").
 */
export async function autorizarEmpresa(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  permissao: PermissaoEmpresa,
  capacidadeAdicional?: CapacidadeEmpresa,
): Promise<AcessoEmpresa | null> {
  const papel = await buscarPapelDoUsuarioNaEmpresa(banco, usuarioId, empresaId);
  if (!papel || !papelPermite(papel, permissao)) return null;
  if (!PERMISSOES_EM_EMPRESA_OFICIAL.has(permissao) && (await empresaEhOficial(banco, empresaId))) return null;
  for (const capacidade of [capacidadeExigidaPor(permissao), capacidadeAdicional]) {
    if (capacidade && !(await empresaTemCapacidade(banco, empresaId, capacidade))) return null;
  }
  return { empresaId, papel };
}

/*
 * Rotas que agem pela IDENTIDADE ATUANTE (ex.: `/agenda/...`): agindo como EMPRESA, ela precisa ter a
 * capacidade; a identidade pessoal não tem capacidades de empresa e passa direto. Vem DEPOIS do
 * preHandler de identidade (`exigirIdentidadeAtuante`).
 */
export function exigirCapacidadeDaIdentidadeAtuante(banco: Banco, capacidade: CapacidadeEmpresa, mensagem: string) {
  return async (requisicao: FastifyRequest, resposta: FastifyReply) => {
    const { tipoIdentidade, identidadeId } = obterIdentidadeExigida(requisicao);
    if (tipoIdentidade !== "empresarial") return;
    const empresaId = await buscarEmpresaDaIdentidade(banco, identidadeId);
    if (empresaId && (await empresaTemCapacidade(banco, empresaId, capacidade))) return;
    const erro: ErroApi = { codigo: "RECURSO_NAO_HABILITADO", mensagem };
    return resposta.code(403).send(erro);
  };
}

// A conta pode agir como esta identidade EMPRESARIAL? (identidade pessoal: ver autorizacao-identidades)
export async function autorizarIdentidadeEmpresarial(banco: Banco, usuarioId: string, identidadeId: string): Promise<AcessoEmpresa | null> {
  const empresaId = await buscarEmpresaDaIdentidade(banco, identidadeId);
  return empresaId ? autorizarEmpresa(banco, usuarioId, empresaId, "operar-identidade-empresarial") : null;
}
