import type { Banco } from "@jaa/banco";
import type { PontoGeografico } from "@jaa/banco/geoespacial";
import { capacidadesEmpresa, empresas, periodosFuncionamentoEmpresa, produtos } from "@jaa/banco/schema";
import { calcularFuncionamento, classificarPonto, type DiaSemana, type SituacaoEntregaBusca } from "@jaa/contratos";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { listarZonasAtivasDasEmpresas } from "../../entregas/repositorios/repositorio-zonas.js";

/*
 * O que um resultado comercial mostra da empresa, para as empresas DA PÁGINA, em lote (sem N+1). As
 * regras são as de sempre, não cópias: aberto/fechado é `calcularFuncionamento`, com o relógio do servidor;
 * entrega é a ZONA do ponto (`classificarPonto`), a mesma pergunta que a criação do pedido faz. Sem zona
 * configurada a empresa segue o fluxo manual e atende, como em `avaliarCoberturaDoPonto`.
 */

export interface DadosComerciais {
  funcionamento: { abertoAgora: boolean; controlado: boolean; resumo: string | null };
  entrega: SituacaoEntregaBusca;
  retirada: boolean;
  temCatalogo: boolean;
}

const hora = (valor: string) => valor.slice(0, 5);

export async function dadosComerciaisDasEmpresas(banco: Banco, empresaIds: readonly string[], ponto: PontoGeografico | null, agora: Date): Promise<Map<string, DadosComerciais>> {
  const ids = [...new Set(empresaIds)];
  const dados = new Map<string, DadosComerciais>();
  if (ids.length === 0) return dados;

  const [configuracoes, periodos, capacidades, comProduto, zonas] = await Promise.all([
    banco.select({ id: empresas.id, ativo: empresas.horarioFuncionamentoAtivo, fuso: empresas.fusoHorario }).from(empresas).where(inArray(empresas.id, ids)),
    banco
      .select({ empresaId: periodosFuncionamentoEmpresa.empresaId, diaSemana: periodosFuncionamentoEmpresa.diaSemana, inicio: periodosFuncionamentoEmpresa.inicio, fim: periodosFuncionamentoEmpresa.fim })
      .from(periodosFuncionamentoEmpresa)
      .where(inArray(periodosFuncionamentoEmpresa.empresaId, ids)),
    banco.select({ empresaId: capacidadesEmpresa.empresaId, capacidade: capacidadesEmpresa.capacidade }).from(capacidadesEmpresa).where(inArray(capacidadesEmpresa.empresaId, ids)),
    banco.selectDistinct({ empresaId: produtos.empresaId }).from(produtos).where(and(inArray(produtos.empresaId, ids), eq(produtos.disponibilidade, "disponivel"))),
    // Sem ponto não há o que classificar: as zonas nem são lidas.
    ponto ? listarZonasAtivasDasEmpresas(banco, ids) : null,
  ]);
  const temProduto = new Set(comProduto.map((linha) => linha.empresaId));

  for (const configuracao of configuracoes) {
    const doHorario = periodos
      .filter((periodo) => periodo.empresaId === configuracao.id)
      .map((periodo) => ({ diaSemana: periodo.diaSemana as DiaSemana, inicio: hora(periodo.inicio), fim: hora(periodo.fim) }));
    const { estado } = calcularFuncionamento({ ativo: configuracao.ativo, periodos: doHorario }, agora, configuracao.fuso);
    const dela = new Set(capacidades.filter((linha) => linha.empresaId === configuracao.id).map((linha) => linha.capacidade));

    let entrega: SituacaoEntregaBusca = "nao_oferece";
    if (dela.has("entrega")) {
      if (!ponto) entrega = "desconhecida";
      else {
        const daEmpresa = zonas?.get(configuracao.id) ?? [];
        entrega = daEmpresa.length === 0 || classificarPonto(daEmpresa, ponto) !== null ? "disponivel" : "indisponivel";
      }
    }

    dados.set(configuracao.id, {
      funcionamento: { abertoAgora: estado.abertoAgora, controlado: estado.controlado, resumo: estado.resumo },
      entrega,
      retirada: dela.has("retirada"),
      temCatalogo: temProduto.has(configuracao.id),
    });
  }
  return dados;
}

/**
 * A empresa desta linha está aberta agora? Só para o FILTRO "Aberto agora", que precisa valer no banco para o
 * total e a paginação serem reais. É a tradução de `calcularFuncionamento` (a regra de exibição): um teste
 * compara os dois nos casos de borda (`busca-unificada-api.test.ts`), e mudou um, muda o outro.
 */
export function empresaAbertaSql(empresa: SQL, fuso: SQL, controla: SQL, agora: Date): SQL {
  const local = sql`(${agora.toISOString()}::timestamptz at time zone ${fuso})`;
  const dia = sql`extract(isodow from ${local})::int`;
  const horaLocal = sql`(${local})::time`;
  return sql`(not ${controla} or exists (
    select 1 from ${periodosFuncionamentoEmpresa} pf
     where pf.empresa_id = ${empresa}
       and (
         (pf.dia_semana = ${dia} and (
            (pf.fim <= pf.inicio and ${horaLocal} >= pf.inicio)
            or (pf.fim > pf.inicio and ${horaLocal} >= pf.inicio and ${horaLocal} < pf.fim)))
         or (pf.dia_semana = (case when ${dia} = 1 then 7 else ${dia} - 1 end) and pf.fim <= pf.inicio and ${horaLocal} < pf.fim)
       )))`;
}

export function empresaTemCapacidadeSql(empresa: SQL, capacidade: "entrega" | "retirada" | "agenda" | "equipe"): SQL {
  return sql`exists (select 1 from ${capacidadesEmpresa} ce where ce.empresa_id = ${empresa} and ce.capacidade = ${capacidade})`;
}
