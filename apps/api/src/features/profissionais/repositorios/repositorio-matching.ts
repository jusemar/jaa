import type { Banco } from "@jaa/banco";
import { pontoGeografico, type PontoGeografico } from "@jaa/banco/geoespacial";
import {
  areasAtuacao,
  areasAtuacaoServicos,
  basesProfissionais,
  especialidadesServico,
  especialidadesServicoPerfil,
  identidades,
  malhasMunicipio,
  opcoesServicoPerfil,
  palavrasChavePerfil,
  perfisProfissionais,
  periodosAtendimento,
  servicosOferecidos,
  servicosPerfil,
  servicosProfissionais,
  termosBuscaServico,
} from "@jaa/banco/schema";
import {
  LIMITES_PERFIL_PROFISSIONAL,
  diaSemanaSchema,
  distanciaPublicaMetros,
  horaSchema,
  type DiaSemana,
  type ProfissionalEncontrado,
} from "@jaa/contratos";
import { eq, inArray, sql, type SQL } from "drizzle-orm";
import { semBloqueioEntre } from "../../bloqueios/repositorios/repositorio-bloqueios.js";

/*
 * MATCHING GEOGRÁFICO DETERMINÍSTICO: "quem oferece este serviço (com estas especialidades/opções) e
 * atende este ponto?". Uma consulta só, filtrada no PostgreSQL/PostGIS — nada de carregar profissionais
 * para o Node e medir um a um.
 *
 * A cobertura é a UNIÃO de três caminhos, cada um com o SEU índice:
 * - raio: bases perto do ponto (GiST em `ponto::geography`, com o raio máximo da versão como pré-filtro
 *   constante) e então o raio exato de cada área;
 * - polígono: `ST_Covers` na GiST parcial das áreas desenhadas (borda conta como dentro);
 * - município: o município do ponto pela MALHA OFICIAL vigente (GiST, PostGIS local — nada de IBGE,
 *   ViaCEP ou Mapbox em runtime) contra o índice de `codigo_ibge` das áreas. Com malha carregada, a
 *   GEOMETRIA é a autoridade: um código informado pelo chamador só vale quando nenhuma malha cobre o
 *   ponto (UF ainda não importada) — nunca para contradizer a coordenada.
 * Só entram perfis ATIVOS, serviços de catálogo ativos e áreas ativas; área restrita só vale para os
 * serviços ligados a ela.
 *
 * HORÁRIO é regra independente da geografia: cada SERVIÇO do perfil tem a sua grade semanal. Um
 * INSTANTE é convertido para dia/hora LOCAIS pelo fuso do perfil (nunca comparado em UTC); um horário
 * SEMANAL ("terça às 15:00") já é local. Início ≤ hora < fim.
 *
 * TEXTO LIVRE (`termoLivre`, no lugar de `servicoId`): a atividade do perfil entra se o texto
 * corresponder a QUALQUER uma de quatro fontes — termo do dicionário da atividade (nome/sinônimo), de
 * uma ESPECIALIDADE/OPÇÃO que o perfil escolheu, ao nome de um SERVIÇO OFERECIDO ATIVO dela, ou a uma
 * PALAVRA-CHAVE do perfil (que vale para todas as atividades dele). Comparação sempre por
 * `jaa_normalizar` (sem acento/caixa). Relevância em três níveis, iguais para todas as fontes:
 * 0 = igual (inclusive grafia compacta), 1 = começo de palavra ("corte" → "Corte + Barba"),
 * 2 = parecido (trigramas: erro de digitação).
 *
 * UM PROFISSIONAL POR LINHA: com várias atividades correspondendo, fica a de melhor relevância. Ordem
 * final: relevância e, dentro dela, a de sempre (distância, id). Com `servicoId` a relevância é sempre
 * 0, então a ordem continua exatamente a anterior.
 *
 * O resultado INTERNO traz a distância exata; o PÚBLICO passa por `paraResultadosPublicos`.
 */

export interface ConsultaMatching {
  // Exatamente um dos dois: atividade do catálogo OU texto livre.
  servicoId?: string | undefined;
  termoLivre?: string | undefined;
  ponto: PontoGeografico;
  // Todas exigidas (E): "eletricista QUE instala chuveiro".
  especialidadeIds?: string[] | undefined;
  opcaoIds?: string[] | undefined;
  // Horário de referência. Sem ele, horário não entra na consulta (atendeNoHorario = null).
  horario?: HorarioConsulta | undefined;
  // true = só quem atende nesse horário; ausente/false = todos, informando atendeNoHorario.
  somenteNoHorario?: boolean | undefined;
  // Distância máxima da BASE do profissional ("mototáxi em até 3 km").
  raioBuscaMetros?: number | undefined;
  // Código IBGE do ponto conhecido pelo chamador (ex.: CEP). Só é usado se NENHUMA malha cobrir o ponto.
  codigoIbgeDoPonto?: string | null | undefined;
  excluirIdentidadeId?: string | undefined;
  limite?: number | undefined;
  // Paginação da busca (ordem estável: distância e id). O chamador limita quantas páginas existem.
  deslocamento?: number | undefined;
  // Texto livre também pelo NOME/@usuario do profissional (só a busca unificada pede).
  incluirNome?: boolean | undefined;
  // Quem pesquisa: identidades com bloqueio (em qualquer sentido) com ela não aparecem.
  semBloqueioCom?: string | undefined;
}

// "Agora" = { instante: new Date() }; "terça às 15:00" = { diaSemana: 2, hora: "15:00" }.
export type HorarioConsulta = { instante: Date } | { diaSemana: DiaSemana; hora: string };

export interface ProfissionalCompativel {
  perfilId: string;
  identidadeId: string;
  nomeExibicao: string;
  nomeUsuario: string;
  servicoPerfilId: string;
  servicoId: string;
  servicoNome: string;
  cidade: string;
  uf: string;
  // Coberto por área de RAIO (a base é a referência): só então a distância é confiável para exibir.
  cobertoPorRaio: boolean;
  // Distância EXATA da base ao ponto — dado interno, nunca público.
  distanciaBaseMetros: number | null;
  // Dentro da grade DESTE serviço no horário consultado; null = nenhum horário consultado.
  atendeNoHorario: boolean | null;
  // Quantos resultados a consulta tem ao todo, além desta página. Dado interno.
  totalDaConsulta: number;
}

const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 50;

const lista = (ids: string[]) => sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);

/*
 * Atividades de perfil (servico_perfil_id) em que o TEXTO aparece, com a relevância (0, 1 ou 2).
 * `c.padrao` é o texto normalizado com %, _ e \ escapados para LIKE.
 */
function correspondenciasDoTexto(termo: string, fontes: "todas" | "do-profissional" = "todas", comNome = false): SQL {
  const nivel = (igual: SQL, comecoDePalavra: SQL) => sql`case when ${igual} then 0 when ${comecoDePalavra} then 1 else 2 end`;
  // Termo do dicionário da atividade, de especialidade ou de opção — esta só para quem a ESCOLHEU.
  const doCatalogo = sql`
    select sp.id as servico_perfil_id,
           ${nivel(sql`t.termo_normalizado = c.n or (c.compacto <> '' and t.termo_compacto = c.compacto)`, sql`t.termo_normalizado like c.padrao || '%'`)} as relevancia
      from ${termosBuscaServico} t
      cross join consulta c
      join ${servicosPerfil} sp on sp.servico_id = t.servico_id
     where (t.termo_normalizado = c.n or (c.compacto <> '' and t.termo_compacto = c.compacto)
            or t.termo_normalizado like c.padrao || '%' or t.termo_normalizado % c.n)
       and (t.especialidade_id is null or exists (
             select 1 from ${especialidadesServicoPerfil} e where e.servico_perfil_id = sp.id and e.especialidade_id = t.especialidade_id))
       and (t.opcao_id is null or exists (
             select 1 from ${opcoesServicoPerfil} o where o.servico_perfil_id = sp.id and o.opcao_id = t.opcao_id))
    union all`;
  // Só a busca unificada procura pelo NOME: a busca por atividade continua sendo por atividade.
  const peloNome = sql`
    union all
    select sp.id,
           ${nivel(sql`jaa_normalizar(i.nome_exibicao) = c.n or i.nome_usuario = c.n`, sql`jaa_normalizar(i.nome_exibicao) like c.padrao || '%' or jaa_normalizar(i.nome_exibicao) like '% ' || c.padrao || '%' or i.nome_usuario like c.padrao || '%'`)}
      from ${identidades} i
      cross join consulta c
      join ${perfisProfissionais} p on p.identidade_id = i.id
      join ${servicosPerfil} sp on sp.perfil_id = p.id
     where jaa_normalizar(i.nome_exibicao) = c.n or i.nome_usuario = c.n
        or jaa_normalizar(i.nome_exibicao) like c.padrao || '%' or jaa_normalizar(i.nome_exibicao) like '% ' || c.padrao || '%'
        or i.nome_usuario like c.padrao || '%' or c.n <% jaa_normalizar(i.nome_exibicao)`;
  return sql`
    with consulta as (
      select n, regexp_replace(n, '[^a-z0-9]', '', 'g') as compacto,
             replace(replace(replace(n, '\\', '\\\\'), '%', '\\%'), '_', '\\_') as padrao
        from (select jaa_normalizar(${termo}) as n) as normalizado
    )
    ${fontes === "todas" ? doCatalogo : sql``}
    select so.servico_perfil_id,
           ${nivel(sql`so.nome_normalizado = c.n`, sql`(' ' || so.nome_normalizado) like '% ' || c.padrao || '%'`)} as relevancia
      from ${servicosOferecidos} so
      cross join consulta c
     where so.ativo
       -- Começo de palavra escrito sobre a própria coluna: é a forma que o GIN de trigramas consegue usar.
       and (so.nome_normalizado = c.n or so.nome_normalizado like c.padrao || '%' or so.nome_normalizado like '% ' || c.padrao || '%' or c.n <% so.nome_normalizado)
    union all
    -- Palavra-chave é do PERFIL: vale para todas as atividades dele.
    select sp.id,
           ${nivel(sql`k.termo_normalizado = c.n or (c.compacto <> '' and k.termo_compacto = c.compacto)`, sql`(' ' || k.termo_normalizado) like '% ' || c.padrao || '%'`)}
      from ${palavrasChavePerfil} k
      cross join consulta c
      join ${servicosPerfil} sp on sp.perfil_id = k.perfil_id
     where k.termo_normalizado = c.n or (c.compacto <> '' and k.termo_compacto = c.compacto)
        or k.termo_normalizado like c.padrao || '%' or k.termo_normalizado like '% ' || c.padrao || '%' or c.n <% k.termo_normalizado
    ${comNome ? peloNome : sql``}`;
}

/**
 * O texto aparece em algum SERVIÇO OFERECIDO ATIVO ou PALAVRA-CHAVE de um perfil ATIVO? Decide se a
 * intenção de texto livre é oferecida (sem isso ela repetiria as intenções do catálogo). Não olha
 * geografia: é só "existe quem fale disso", nenhum dado de perfil sai daqui.
 */
export async function textoApareceEmPerfisAtivos(banco: Banco, termo: string): Promise<boolean> {
  const resultado = await banco.execute<{ existe: boolean }>(sql`
    select exists (
      select 1 from (${correspondenciasDoTexto(termo, "do-profissional")}) as x
        join ${servicosPerfil} sp on sp.id = x.servico_perfil_id
        join ${perfisProfissionais} p on p.id = sp.perfil_id and p.ativo
    ) as existe`);
  return resultado.rows[0]?.existe === true;
}

// Expressão booleana "o serviço sp atende no horário", avaliada no fuso do perfil p.
export function atendeNoHorarioSql(horario: HorarioConsulta): SQL {
  if ("instante" in horario) {
    if (Number.isNaN(horario.instante.getTime())) throw new RangeError("Instante inválido.");
    const local = sql`(${horario.instante.toISOString()}::timestamptz at time zone p.fuso_horario)`;
    return sql`exists (select 1 from ${periodosAtendimento} pa
      where pa.servico_perfil_id = sp.id
        and pa.dia_semana = extract(isodow from ${local})::int
        and pa.inicio <= ${local}::time and ${local}::time < pa.fim)`;
  }
  const diaSemana = diaSemanaSchema.parse(horario.diaSemana);
  const hora = horaSchema.parse(horario.hora);
  return sql`exists (select 1 from ${periodosAtendimento} pa
    where pa.servico_perfil_id = sp.id
      and pa.dia_semana = ${diaSemana}
      and pa.inicio <= ${hora}::time and ${hora}::time < pa.fim)`;
}

/*
 * CTEs `municipio_pela_malha`, `municipio_do_ponto` e `cobertura`: quais ÁREAS ATIVAS cobrem o ponto, pelos
 * três caminhos indexados. É A definição de cobertura: o matching e a busca de serviços usam esta mesma.
 */
export function coberturaDoPontoSql(pontoConsulta: PontoGeografico, codigoInformado: string | null = null): SQL {
  const ponto = pontoGeografico(pontoConsulta);
  const geometriaPonto = sql`(${ponto})::geometry`;
  return sql`municipio_pela_malha as (
      select m.codigo_ibge from ${malhasMunicipio} m
       where m.vigente and ST_Covers(m.geometria, ${geometriaPonto})
    ),
    municipio_do_ponto as (
      select codigo_ibge from municipio_pela_malha
      union all
      select ${codigoInformado}::text
       where ${codigoInformado}::text is not null and not exists (select 1 from municipio_pela_malha)
    ),
    cobertura as (
      select a.id as area_id, a.perfil_id, a.todos_os_servicos, true as por_raio
        from ${basesProfissionais} bp
        join ${areasAtuacao} a on a.perfil_id = bp.perfil_id and a.modalidade = 'raio' and a.ativa
       where bp.ponto is not null
         and ST_DWithin((bp.ponto)::geography, ${ponto}, ${LIMITES_PERFIL_PROFISSIONAL.raioMaximoMetros}::double precision)
         and ST_DWithin((bp.ponto)::geography, ${ponto}, a.raio_metros::double precision)
      union all
      select a.id, a.perfil_id, a.todos_os_servicos, false
        from ${areasAtuacao} a
       where a.modalidade = 'poligono' and a.ativa and ST_Covers(a.cobertura, ${geometriaPonto})
      union all
      select a.id, a.perfil_id, a.todos_os_servicos, false
        from ${areasAtuacao} a
       where a.modalidade = 'municipio' and a.ativa and a.codigo_ibge in (select codigo_ibge from municipio_do_ponto)
    )`;
}

export async function buscarProfissionaisCompativeis(banco: Banco, consulta: ConsultaMatching): Promise<ProfissionalCompativel[]> {
  if ((consulta.servicoId === undefined) === (consulta.termoLivre === undefined)) throw new Error("Informe servicoId OU termoLivre.");
  const ponto = pontoGeografico(consulta.ponto);
  const especialidades = consulta.especialidadeIds ?? [];
  const opcoes = consulta.opcaoIds ?? [];
  const limite = Math.min(Math.max(consulta.limite ?? LIMITE_PADRAO, 1), LIMITE_MAXIMO);
  const deslocamento = Math.max(Math.trunc(consulta.deslocamento ?? 0), 0);
  const codigoInformado = consulta.codigoIbgeDoPonto ?? null;

  const filtros: SQL[] = [];
  if (especialidades.length > 0) {
    filtros.push(
      sql`(select count(*) from ${especialidadesServicoPerfil} e where e.servico_perfil_id = sp.id and e.especialidade_id in (${lista(especialidades)})) = ${especialidades.length}`,
    );
  }
  if (opcoes.length > 0) {
    filtros.push(sql`(select count(*) from ${opcoesServicoPerfil} o where o.servico_perfil_id = sp.id and o.opcao_id in (${lista(opcoes)})) = ${opcoes.length}`);
  }
  const atende = consulta.horario ? atendeNoHorarioSql(consulta.horario) : null;
  if (atende && consulta.somenteNoHorario) filtros.push(atende);
  if (consulta.raioBuscaMetros !== undefined) {
    filtros.push(sql`ST_DWithin((b.ponto)::geography, ${ponto}, ${consulta.raioBuscaMetros}::double precision)`);
  }
  if (consulta.excluirIdentidadeId) filtros.push(sql`p.identidade_id <> ${consulta.excluirIdentidadeId}::uuid`);
  if (consulta.semBloqueioCom) filtros.push(semBloqueioEntre(sql`p.identidade_id`, consulta.semBloqueioCom));
  const filtrosExtras = filtros.length > 0 ? sql` and ${sql.join(filtros, sql` and `)}` : sql``;

  // Qual atividade do perfil entra, e com que relevância: a do catálogo pedida (0) ou as do texto.
  const atividades =
    consulta.servicoId !== undefined
      ? sql`join ${servicosPerfil} sp on sp.perfil_id = p.id and sp.servico_id = ${consulta.servicoId}::uuid
            cross join (select 0 as relevancia) m`
      : sql`join ${servicosPerfil} sp on sp.perfil_id = p.id
            join (select servico_perfil_id, min(relevancia) as relevancia
                    from (${correspondenciasDoTexto(consulta.termoLivre ?? "", "todas", consulta.incluirNome === true)}) as todas
                   group by servico_perfil_id) m on m.servico_perfil_id = sp.id`;

  const resultado = await banco.execute<{
    perfil_id: string;
    identidade_id: string;
    nome_exibicao: string;
    nome_usuario: string;
    servico_perfil_id: string;
    servico_id: string;
    servico_nome: string;
    cidade: string;
    uf: string;
    coberto_por_raio: boolean;
    distancia_base_metros: number | null;
    atende_no_horario: boolean | null;
    total_da_consulta: string;
  }>(sql`
    with ${coberturaDoPontoSql(consulta.ponto, codigoInformado)}
    select *, count(*) over () as total_da_consulta from (
      select p.id as perfil_id, p.identidade_id, i.nome_exibicao, i.nome_usuario,
             sp.id as servico_perfil_id, s.id as servico_id, s.nome as servico_nome,
             b.cidade, b.uf,
             bool_or(c.por_raio) as coberto_por_raio,
             ST_Distance((b.ponto)::geography, ${ponto}) as distancia_base_metros,
             ${atende ?? sql`null::boolean`} as atende_no_horario,
             m.relevancia,
             -- Um profissional uma vez só: fica a atividade de melhor relevância.
             row_number() over (partition by p.id order by m.relevancia, sp.id) as ordem_no_perfil
        from cobertura c
        join ${perfisProfissionais} p on p.id = c.perfil_id and p.ativo
        join ${identidades} i on i.id = p.identidade_id
        ${atividades}
        join ${servicosProfissionais} s on s.id = sp.servico_id and s.ativo
        join ${basesProfissionais} b on b.perfil_id = p.id
       where (c.todos_os_servicos or exists (
               select 1 from ${areasAtuacaoServicos} l where l.area_id = c.area_id and l.servico_perfil_id = sp.id))
             ${filtrosExtras}
       group by p.id, i.id, sp.id, s.id, b.perfil_id, m.relevancia
    ) as candidatos
     where ordem_no_perfil = 1
     order by relevancia, distancia_base_metros asc nulls last, perfil_id
     limit ${limite} offset ${deslocamento}`);

  return resultado.rows.map((linha) => ({
    perfilId: linha.perfil_id,
    identidadeId: linha.identidade_id,
    nomeExibicao: linha.nome_exibicao,
    nomeUsuario: linha.nome_usuario,
    servicoPerfilId: linha.servico_perfil_id,
    servicoId: linha.servico_id,
    servicoNome: linha.servico_nome,
    cidade: linha.cidade,
    uf: linha.uf,
    cobertoPorRaio: linha.coberto_por_raio,
    distanciaBaseMetros: linha.distancia_base_metros === null ? null : Number(linha.distancia_base_metros),
    atendeNoHorario: linha.atende_no_horario,
    totalDaConsulta: Number(linha.total_da_consulta),
  }));
}

/**
 * Converte o resultado interno no que TERCEIROS podem ver: sem base, endereço, coordenada nem
 * geometria; distância só quando a cobertura veio de raio (referência confiável) e sempre
 * arredondada. Sem distância confiável → null ("Atende sua região").
 */
export async function paraResultadosPublicos(banco: Banco, compativeis: ProfissionalCompativel[]): Promise<ProfissionalEncontrado[]> {
  const ids = compativeis.map((item) => item.servicoPerfilId);
  const especialidades =
    ids.length === 0
      ? []
      : await banco
          .select({ servicoPerfilId: especialidadesServicoPerfil.servicoPerfilId, id: especialidadesServico.id, nome: especialidadesServico.nome })
          .from(especialidadesServicoPerfil)
          .innerJoin(especialidadesServico, eq(especialidadesServico.id, especialidadesServicoPerfil.especialidadeId))
          .where(inArray(especialidadesServicoPerfil.servicoPerfilId, ids));

  return compativeis.map((item) => ({
    identidadeId: item.identidadeId,
    nomeExibicao: item.nomeExibicao,
    nomeUsuario: item.nomeUsuario,
    servico: { id: item.servicoId, nome: item.servicoNome },
    especialidades: especialidades.filter((linha) => linha.servicoPerfilId === item.servicoPerfilId).map(({ id, nome }) => ({ id, nome })),
    regiao: { cidade: item.cidade, uf: item.uf },
    distanciaAproximadaMetros: item.cobertoPorRaio && item.distanciaBaseMetros !== null ? distanciaPublicaMetros(item.distanciaBaseMetros) : null,
    atendeNoHorario: item.atendeNoHorario,
  }));
}
