import type { Banco } from "@jaa/banco";
import { pontoGeografico } from "@jaa/banco/geoespacial";
import {
  agendas,
  areasAtuacaoServicos,
  basesEmpresa,
  basesProfissionais,
  empresas,
  identidades,
  perfisProfissionais,
  servicosOferecidos,
  servicosPerfil,
  servicosProfissionais,
  servicosPropostaVinculo,
  vinculosProfissionais,
} from "@jaa/banco/schema";
import { distanciaPublicaMetros, type ItemServicoBusca } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";
import { atendeNoHorarioSql, coberturaDoPontoSql } from "../../profissionais/repositorios/repositorio-matching.js";
import { empresaTemCapacidadeSql } from "../lib/dados-comerciais.js";
import { distanciaDaBaseSql, empresasNoRaioCte } from "../lib/geografia-busca.js";
import { casaTexto, comLimiaresDeTexto, nivelTexto } from "../lib/texto-busca.js";
import { fotosParaObservador, naoOficialSql, visivelParaObservador, type ConsultaBusca, type PaginaProvedor } from "./provedor.js";

/*
 * SERVIÇOS: o resultado é a OFERTA, sem duplicar serviço nenhum. Três origens, cada uma com o seu prestador:
 * - PROFISSIONAL: serviço ativo de perfil ATIVO. Usa a COBERTURA real (`coberturaDoPontoSql`, a do matching),
 *   então sem local não há como responder (o bloco avisa). Distância só com cobertura por raio, arredondada;
 * - EMPRESA: serviço ativo da agenda da empresa, com a capacidade `agenda`. Herda a localização da empresa;
 * - EQUIPE: oferta da versão VIGENTE de um vínculo ATIVO, com preço e duração efetivos do vínculo.
 *
 * Ordem: relevância, distância do prestador, origem, chave. Preço é informação, nunca critério.
 */
export async function buscarServicos(banco: Banco, consulta: ConsultaBusca, raioKm: number | null): Promise<PaginaProvedor<ItemServicoBusca>> {
  const { texto, observador, ponto, filtros, limite, deslocamento, agora } = consulta;
  const nome = sql`so.nome_normalizado`;

  const filtrosComuns = (precoCol: SQL, duracaoCol: SQL, agendavelCol: SQL): SQL[] => {
    const condicoes: SQL[] = [];
    if (filtros.precoMaxCentavos !== undefined) condicoes.push(sql`${precoCol} <= ${filtros.precoMaxCentavos}`);
    if (filtros.duracaoMaxMinutos !== undefined) condicoes.push(sql`${duracaoCol} <= ${filtros.duracaoMaxMinutos}`);
    if (filtros.agendavel) condicoes.push(agendavelCol);
    return condicoes;
  };
  const e = (condicoes: SQL[]) => (condicoes.length > 0 ? sql` and ${sql.join(condicoes, sql` and `)}` : sql``);

  const daEmpresa = (): SQL[] => {
    const condicoes = [sql`e.status = 'ativa'`, naoOficialSql(sql`i.id`), visivelParaObservador(sql`i.id`, observador)];
    if (ponto && raioKm !== null) condicoes.push(sql`e.id in (select id from empresas_no_raio)`);
    return condicoes;
  };

  const ramos: SQL[] = [];
  if (ponto && raioKm !== null) {
    const pontoSql = pontoGeografico(ponto);
    // A pessoa não aparece como prestadora para si mesma, nem agindo como empresa.
    const naoEuMesmo = observador ? sql` and i.id <> ${observador.identidadePessoalId}::uuid` : sql``;
    ramos.push(sql`
      select 'profissional', so.id::text, so.nome, so.descricao, so.preco_centavos, so.duracao_minutos, sp.permite_agendamento,
             i.id, i.tipo, i.nome_exibicao, i.nome_usuario, null::text, null::text, c.relevancia,
             ST_Distance((b.ponto)::geography, ${pontoSql}), cob.por_raio, ${atendeNoHorarioSql({ instante: agora })}
        from casados c
        join ${servicosOferecidos} so on so.id = c.id
        join ${servicosPerfil} sp on sp.id = so.servico_perfil_id
        join ${perfisProfissionais} p on p.id = sp.perfil_id and p.ativo
        join ${servicosProfissionais} s on s.id = sp.servico_id and s.ativo
        join ${identidades} i on i.id = p.identidade_id
        join ${basesProfissionais} b on b.perfil_id = p.id
        join lateral (
          select bool_or(cv.por_raio) as por_raio from cobertura cv
           where cv.perfil_id = p.id
             and (cv.todos_os_servicos or exists (select 1 from ${areasAtuacaoServicos} l where l.area_id = cv.area_id and l.servico_perfil_id = sp.id))
        ) cob on cob.por_raio is not null
       where ST_DWithin((b.ponto)::geography, ${pontoSql}, ${raioKm * 1000}::double precision)
         and ${visivelParaObservador(sql`i.id`, observador)}${naoEuMesmo}${e(filtrosComuns(sql`so.preco_centavos`, sql`so.duracao_minutos`, sql`sp.permite_agendamento`))}`);
  }

  ramos.push(sql`
    select 'empresa', so.id::text, so.nome, so.descricao, so.preco_centavos, so.duracao_minutos, sp.permite_agendamento,
           i.id, i.tipo, i.nome_exibicao, i.nome_usuario, null::text, null::text, c.relevancia,
           ${distanciaDaBaseSql(ponto)}, true, null::boolean
      from casados c
      join ${servicosOferecidos} so on so.id = c.id
      join ${servicosPerfil} sp on sp.id = so.servico_perfil_id
      join ${agendas} ag on ag.id = so.agenda_id and ag.ativa
      join ${identidades} i on i.id = ag.identidade_id and i.tipo = 'empresarial'
      join ${empresas} e on e.id = i.empresa_id
      left join ${basesEmpresa} b on b.empresa_id = e.id
     where ${sql.join(daEmpresa(), sql` and `)} and ${empresaTemCapacidadeSql(sql`e.id`, "agenda")}
       -- Oferecido pela equipe: o resultado é cada oferta dela (o ramo abaixo), sem repetir o serviço de base.
       and not exists (select 1 from ${servicosPropostaVinculo} o2
                         join ${vinculosProfissionais} v2 on v2.id = o2.vinculo_id and v2.proposta_vigente_id = o2.proposta_id and v2.status = 'ativo'
                        where o2.servico_oferecido_id = so.id)${e(filtrosComuns(sql`so.preco_centavos`, sql`so.duracao_minutos`, sql`sp.permite_agendamento`))}`);

  ramos.push(sql`
    select 'equipe', o.id::text, so.nome, so.descricao, o.preco_centavos, o.duracao_minutos, true,
           i.id, i.tipo, i.nome_exibicao, i.nome_usuario, pi.nome_exibicao, pi.nome_usuario, c.relevancia,
           ${distanciaDaBaseSql(ponto)}, true, null::boolean
      from casados c
      join ${servicosOferecidos} so on so.id = c.id
      join ${servicosPropostaVinculo} o on o.servico_oferecido_id = so.id
      join ${vinculosProfissionais} v on v.id = o.vinculo_id and v.proposta_vigente_id = o.proposta_id and v.status = 'ativo'
      join ${empresas} e on e.id = v.empresa_id
      join ${identidades} i on i.empresa_id = e.id and i.tipo = 'empresarial'
      join ${identidades} pi on pi.id = v.profissional_identidade_id
      left join ${basesEmpresa} b on b.empresa_id = e.id
     where ${sql.join(daEmpresa(), sql` and `)} and ${empresaTemCapacidadeSql(sql`e.id`, "equipe")}
       and ${visivelParaObservador(sql`pi.id`, observador)}${e(filtrosComuns(sql`o.preco_centavos`, sql`o.duracao_minutos`, sql`true`))}`);

  const cobertura = ponto && raioKm !== null ? sql`${coberturaDoPontoSql(ponto)}, ${empresasNoRaioCte(ponto, raioKm)},` : sql``;

  const linhas = await comLimiaresDeTexto(banco, (transacao) =>
    transacao.execute<{
      origem: ItemServicoBusca["origem"];
      chave: string;
      nome: string;
      descricao: string | null;
      preco_centavos: number;
      duracao_minutos: number;
      agendavel: boolean;
      prestador_id: string;
      prestador_tipo: "pessoal" | "empresarial";
      nome_exibicao: string;
      nome_usuario: string;
      profissional_nome: string | null;
      profissional_usuario: string | null;
      distancia: number | null;
      distancia_publica: boolean;
      disponivel_agora: boolean | null;
      total: string;
    }>(sql`
      with ${cobertura}
      casados as (select so.id, ${nivelTexto(nome, texto)} as relevancia from ${servicosOferecidos} so where so.ativo and ${casaTexto(nome, texto)})
      select *, count(*) over () as total from (${sql.join(ramos, sql` union all `)})
        as ofertas (origem, chave, nome, descricao, preco_centavos, duracao_minutos, agendavel, prestador_id, prestador_tipo, nome_exibicao, nome_usuario, profissional_nome, profissional_usuario, relevancia, distancia, distancia_publica, disponivel_agora)
       order by relevancia, distancia asc nulls last, origem, chave
       limit ${limite} offset ${deslocamento}`),
  );

  const fotos = await fotosParaObservador(banco, consulta, linhas.rows.map((linha) => linha.prestador_id));
  return {
    total: Number(linhas.rows[0]?.total ?? 0),
    itens: linhas.rows.map((linha) => ({
      chave: `${linha.origem}:${linha.chave}`,
      origem: linha.origem,
      nome: linha.nome,
      descricao: linha.descricao,
      precoCentavos: linha.preco_centavos,
      duracaoMinutos: linha.duracao_minutos,
      agendavel: linha.agendavel,
      prestador: { identidadeId: linha.prestador_id, tipo: linha.prestador_tipo, nomeExibicao: linha.nome_exibicao, nomeUsuario: linha.nome_usuario, fotoUrl: fotos.get(linha.prestador_id) ?? null },
      profissional: linha.profissional_nome && linha.profissional_usuario ? { nomeExibicao: linha.profissional_nome, nomeUsuario: linha.profissional_usuario } : null,
      distanciaAproximadaMetros: linha.distancia !== null && linha.distancia_publica ? distanciaPublicaMetros(Number(linha.distancia)) : null,
      disponivelAgora: linha.disponivel_agora,
    })),
  };
}
