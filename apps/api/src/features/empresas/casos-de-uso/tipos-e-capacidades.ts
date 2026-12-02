import type { Banco } from "@jaa/banco";
import { agendas, gruposOpcoesProduto, identidades, pedidos, produtos, saidasEntrega, vinculosProfissionais } from "@jaa/banco/schema";
import {
  capacidadesNaCriacao,
  comDependencias,
  NOME_SEGMENTO,
  planejarDesativacao,
  ROTULO_CAPACIDADE,
  SEGMENTOS_EMPRESA,
  type CapacidadeEmpresa,
  type CatalogoTiposEmpresa,
  type ModalidadePedido,
} from "@jaa/contratos";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { autorizarEmpresa } from "../lib/autorizacao-empresas.js";
import { buscarEmpresaDoUsuario, type EmpresaDoMembroRegistro } from "../repositorios/repositorio-empresas.js";
import {
  buscarTipoAtivo,
  capacidadesDaEmpresa,
  gravarTipoDaEmpresa,
  inserirCapacidades,
  listarTiposAtivos,
  removerCapacidades,
  travarEmpresa,
  type TipoEmpresaRegistro,
} from "../repositorios/repositorio-tipos-empresa.js";

/*
 * TIPO E CAPACIDADES DA EMPRESA — regras do servidor (Web e Mobile só apresentam):
 * - CRIAR: capacidades = padrão do tipo + extras marcadas (pergunta híbrida), fechadas pelas
 *   dependências. Sem tipo (cliente antigo): `CAPACIDADES_SEM_TIPO`. "Outro" exige descrição.
 * - TROCAR O TIPO: NUNCA remove capacidade; ACRESCENTA as padrão do novo tipo que faltam (origem
 *   "padrao"). Quem não quer uma delas desliga depois, com as mesmas validações.
 * - LIGAR: entra a capacidade + o que ela exige (origem "manual").
 * - DESLIGAR: sai a capacidade + o seu grupo (pedidos ⇄ entrega); recusado se outra ligada depende
 *   dela (409 CAPACIDADE_COM_DEPENDENTES) ou se o recurso está EM USO (409 CAPACIDADE_EM_USO). Desligar
 *   nunca apaga dado (produtos, pedidos, agenda): só fecha a área.
 */

export async function catalogoDeTipos(banco: Banco): Promise<CatalogoTiposEmpresa> {
  const tipos = await listarTiposAtivos(banco);
  return {
    segmentos: SEGMENTOS_EMPRESA.map((segmento) => ({
      segmento,
      nome: NOME_SEGMENTO[segmento],
      tipos: tipos
        .filter((tipo) => tipo.segmento === segmento)
        .map((tipo) => ({ id: tipo.id, segmento: tipo.segmento, codigo: tipo.codigo, nome: tipo.nome, descricao: tipo.descricao, exigeDescricao: tipo.exigeDescricao, capacidadesPadrao: tipo.capacidadesPadrao })),
    })),
  };
}

export type ResolucaoDoTipo =
  | { tipo: "ok"; tipoEmpresaId: string | null; tipoDescricao: string | null; capacidades: { capacidade: CapacidadeEmpresa; origem: "padrao" | "manual" }[] }
  | { tipo: "tipo-nao-encontrado" }
  | { tipo: "descricao-obrigatoria" };

// Da entrada da criação ao que será gravado (tipo, descrição e capacidades com a origem de cada uma).
export async function resolverTipoNaCriacao(
  banco: Banco,
  entrada: { tipoEmpresaId?: string | undefined; tipoDescricao?: string | undefined; capacidadesExtras?: CapacidadeEmpresa[] | undefined; modalidades?: ModalidadePedido[] | undefined },
): Promise<ResolucaoDoTipo> {
  if (!entrada.tipoEmpresaId) {
    return { tipo: "ok", tipoEmpresaId: null, tipoDescricao: null, capacidades: capacidadesNaCriacao(null).map((capacidade) => ({ capacidade, origem: "padrao" })) };
  }
  const tipo = await buscarTipoAtivo(banco, entrada.tipoEmpresaId);
  if (!tipo) return { tipo: "tipo-nao-encontrado" };
  const descricao = descricaoDoTipo(tipo, entrada.tipoDescricao);
  if (descricao === undefined) return { tipo: "descricao-obrigatoria" };
  const padrao = comDependencias(tipo.capacidadesPadrao);
  return {
    tipo: "ok",
    tipoEmpresaId: tipo.id,
    tipoDescricao: descricao,
    capacidades: capacidadesNaCriacao(tipo.capacidadesPadrao, entrada.capacidadesExtras ?? [], entrada.modalidades).map((capacidade) => ({ capacidade, origem: padrao.includes(capacidade) ? "padrao" : "manual" })),
  };
}

// "Outro" exige descrição (undefined = falta); nos demais tipos a descrição é descartada (null).
function descricaoDoTipo(tipo: TipoEmpresaRegistro, descricao: string | undefined): string | null | undefined {
  if (!tipo.exigeDescricao) return null;
  return descricao ?? undefined;
}

type SemAcesso = { tipo: "empresa-nao-encontrada" };
type Atualizada = { tipo: "atualizada"; empresa: EmpresaDoMembroRegistro };

async function empresaAtualizada(banco: Banco, usuarioId: string, empresaId: string): Promise<Atualizada | SemAcesso> {
  const empresa = await buscarEmpresaDoUsuario(banco, usuarioId, empresaId);
  return empresa ? { tipo: "atualizada", empresa } : { tipo: "empresa-nao-encontrada" };
}

export async function definirTipoDaEmpresa(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  entrada: { tipoEmpresaId: string; tipoDescricao?: string | undefined },
): Promise<Atualizada | SemAcesso | { tipo: "tipo-nao-encontrado" } | { tipo: "descricao-obrigatoria" }> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "editar-empresa"))) return { tipo: "empresa-nao-encontrada" };
  const tipo = await buscarTipoAtivo(banco, entrada.tipoEmpresaId);
  if (!tipo) return { tipo: "tipo-nao-encontrado" };
  const descricao = descricaoDoTipo(tipo, entrada.tipoDescricao);
  if (descricao === undefined) return { tipo: "descricao-obrigatoria" };

  await banco.transaction(async (transacao) => {
    await travarEmpresa(transacao, empresaId);
    await gravarTipoDaEmpresa(transacao, empresaId, tipo.id, descricao);
    // Só ACRESCENTA (as que já existem ficam como estão, inclusive a origem).
    await inserirCapacidades(transacao, empresaId, comDependencias(tipo.capacidadesPadrao).map((capacidade) => ({ capacidade, origem: "padrao" })));
  });
  return empresaAtualizada(banco, usuarioId, empresaId);
}

export type ResultadoAlterarCapacidade =
  | Atualizada
  | SemAcesso
  | { tipo: "com-dependentes"; mensagem: string }
  | { tipo: "em-uso"; mensagem: string };

export async function alterarCapacidade(banco: Banco, usuarioId: string, empresaId: string, capacidade: CapacidadeEmpresa, ativa: boolean): Promise<ResultadoAlterarCapacidade> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "editar-empresa"))) return { tipo: "empresa-nao-encontrada" };

  const recusa = await banco.transaction(async (transacao) => {
    await travarEmpresa(transacao, empresaId);
    const atuais = await capacidadesDaEmpresa(transacao, empresaId);
    if (ativa) {
      await inserirCapacidades(transacao, empresaId, comDependencias([capacidade]).map((item) => ({ capacidade: item, origem: "manual" })));
      return null;
    }
    const { saem, bloqueadaPor } = planejarDesativacao(atuais, capacidade);
    if (bloqueadaPor.length > 0) {
      return { tipo: "com-dependentes" as const, mensagem: `Antes, desative: ${bloqueadaPor.map((item) => ROTULO_CAPACIDADE[item]).join(", ")}.` };
    }
    for (const item of saem) {
      const uso = await usoDaCapacidade(transacao, empresaId, item);
      if (uso) return { tipo: "em-uso" as const, mensagem: uso };
    }
    await removerCapacidades(transacao, empresaId, saem);
    return null;
  });
  return recusa ?? empresaAtualizada(banco, usuarioId, empresaId);
}

type Executor = Parameters<Parameters<Banco["transaction"]>[0]>[0];

const existe = async (consulta: Promise<unknown[]>) => (await consulta).length > 0;

/*
 * O recurso está EM USO? Desligar não pode deixar pedido sem quem o conduza, rota sem gestão nem
 * cliente marcando horário numa agenda sem dono. A pessoa resolve antes (entrega os pedidos, desativa a
 * agenda, tira os produtos de venda) e depois desliga. null = pode desligar.
 */
async function usoDaCapacidade(banco: Executor, empresaId: string, capacidade: CapacidadeEmpresa): Promise<string | null> {
  switch (capacidade) {
    case "catalogo":
      return (await existe(banco.select({ id: produtos.id }).from(produtos).where(and(eq(produtos.empresaId, empresaId), eq(produtos.disponibilidade, "disponivel"))).limit(1)))
        ? "Há produtos à venda. Marque-os como indisponíveis antes de desligar."
        : null;
    case "pedidos":
      return (await existe(banco.select({ id: pedidos.id }).from(pedidos).where(and(eq(pedidos.empresaId, empresaId), notInArray(pedidos.status, ["entregue", "cancelado"]))).limit(1)))
        ? "Há pedidos em andamento. Conclua ou cancele-os antes de desligar."
        : null;
    case "entrega":
      // Sem a entrega some a Logística: um pedido de entrega em andamento ficaria sem quem o leve.
      if (
        await existe(
          banco
            .select({ id: pedidos.id })
            .from(pedidos)
            .where(and(eq(pedidos.empresaId, empresaId), eq(pedidos.modalidade, "entrega"), notInArray(pedidos.status, ["entregue", "cancelado"])))
            .limit(1),
        )
      ) {
        return "Há pedidos de entrega em andamento. Conclua ou cancele-os antes de desligar.";
      }
      return (await existe(banco.select({ id: saidasEntrega.id }).from(saidasEntrega).where(and(eq(saidasEntrega.empresaId, empresaId), sql`${saidasEntrega.status} <> 'concluida'`)).limit(1)))
        ? "Há saídas de entrega em aberto. Conclua-as antes de desligar."
        : null;
    case "retirada":
      /*
       * Desligar a retirada não atrapalha os pedidos de retirada já feitos: eles continuam em Pedidos e a
       * empresa os conclui (marcar "retirado" é ação de Pedidos, não da capacidade). Só novos param de
       * entrar. Quando ela é a ÚLTIMA modalidade, `pedidos` sai junto e é ele que confere o que está em uso.
       */
      return null;
    case "compra_rapida":
      // Como a retirada: os pedidos da Compra Rápida já feitos seguem em Pedidos (confirmar pagamento e
      // entregar são ações de Pedidos); desligar só fecha a página de compra para pedidos novos.
      return null;
    case "opcoes_produto":
      return (await existe(banco.select({ id: gruposOpcoesProduto.id }).from(gruposOpcoesProduto).where(eq(gruposOpcoesProduto.empresaId, empresaId)).limit(1)))
        ? "Há produtos com grupos de opções. Remova os grupos antes de desligar."
        : null;
    case "programacao_semanal":
      return (await existe(
        banco
          .select({ id: gruposOpcoesProduto.id })
          .from(gruposOpcoesProduto)
          .where(and(eq(gruposOpcoesProduto.empresaId, empresaId), eq(gruposOpcoesProduto.programacaoSemanal, true)))
          .limit(1),
      ))
        ? "Há grupos com opções por dia da semana ligadas. Desligue-as antes."
        : null;
    case "agenda":
      return (await existe(
        banco
          .select({ id: agendas.id })
          .from(agendas)
          .innerJoin(identidades, eq(identidades.id, agendas.identidadeId))
          .where(and(eq(identidades.empresaId, empresaId), eq(agendas.ativa, true)))
          .limit(1),
      ))
        ? "A agenda da empresa está ativa. Desative a agenda antes de desligar."
        : null;
    case "equipe":
      // Desligar a equipe não pode deixar profissional em negociação ou atendendo sem a área que os administra.
      return (await existe(
        banco
          .select({ id: vinculosProfissionais.id })
          .from(vinculosProfissionais)
          .where(and(eq(vinculosProfissionais.empresaId, empresaId), inArray(vinculosProfissionais.status, ["em_negociacao", "ativo"])))
          .limit(1),
      ))
        ? "Há profissionais com vínculo ativo ou em negociação. Encerre os vínculos antes de desligar."
        : null;
  }
}
