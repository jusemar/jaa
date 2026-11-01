import type { Banco } from "@jaa/banco";
import { basesEmpresa, contatos, empresas, identidades, termosBuscaTipoEmpresa, tiposEmpresa } from "@jaa/banco/schema";
import { distanciaPublicaMetros, type ItemEmpresaBusca } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";
import { dadosComerciaisDasEmpresas, empresaAbertaSql, empresaTemCapacidadeSql } from "../lib/dados-comerciais.js";
import { distanciaDaBaseSql, empresasNoRaioCte } from "../lib/geografia-busca.js";
import { casaTexto, comLimiaresDeTexto, nivelTexto } from "../lib/texto-busca.js";
import { fotosParaObservador, naoOficialSql, visivelParaObservador, type ConsultaBusca, type PaginaProvedor } from "./provedor.js";

/*
 * EMPRESAS: nome, @usuario, apelido na minha agenda, TIPO (nome e termos de `termos_busca_tipo_empresa`) e a
 * descrição do "Outro". CAPACIDADE não é palavra de descoberta: "agenda" não acha empresa por ter agenda.
 * O tipo "Outro" em si também não: procurar "outro" não lista todas elas; vale a descrição de cada uma.
 *
 * Ordem: relevância, distância (sem base por último), nome, id. Aberta/fechada não entra na ordem.
 *
 * GEOGRAFIA: com local, valem as do raio (e as sem base confirmada, sem distância). Nome ou @ EXATOS passam
 * do raio: quem digita o nome inteiro está procurando AQUELA empresa. `foraDoRaio: "pelo-nome"` é o último
 * degrau do raio automático: nada perto, então vale qualquer correspondência de nome/@ em qualquer distância.
 */
export async function buscarEmpresas(banco: Banco, consulta: ConsultaBusca, geografia: { raioKm: number | null; foraDoRaio?: "pelo-nome" } = { raioKm: null }): Promise<PaginaProvedor<ItemEmpresaBusca>> {
  const { texto, observador, ponto, filtros, limite, deslocamento, agora } = consulta;
  const nome = sql`jaa_normalizar(i.nome_exibicao)`;
  const usuario = sql`i.nome_usuario`;
  const termo = sql`t.termo_normalizado`;
  const nomeTipo = sql`jaa_normalizar(te.nome)`;
  const descricao = sql`jaa_normalizar(e.tipo_descricao)`;

  // Pela IDENTIDADE (nome, @): o que pode passar do raio. Pelo TIPO: só o que está perto.
  const ramos: SQL[] = [
    sql`select i.id as identidade_id, ${nivelTexto(nome, texto)} as relevancia, true as pela_identidade from ${identidades} i where i.tipo = 'empresarial' and ${casaTexto(nome, texto)}`,
    sql`select i.id, ${nivelTexto(usuario, texto)}, true from ${identidades} i where i.tipo = 'empresarial' and (${casaTexto(usuario, texto)} or ${usuario} = ${texto.compacto})`,
  ];
  if (consulta.modo === "livre") {
    ramos.push(sql`select i.id, tc.relevancia, false from tipos_casados tc join ${empresas} e on e.tipo_empresa_id = tc.tipo_empresa_id join ${identidades} i on i.empresa_id = e.id and i.tipo = 'empresarial'`);
    ramos.push(sql`select i.id, ${nivelTexto(descricao, texto)}, false from ${empresas} e
      join ${tiposEmpresa} te on te.id = e.tipo_empresa_id and te.exige_descricao
      join ${identidades} i on i.empresa_id = e.id and i.tipo = 'empresarial'
      where e.tipo_descricao is not null and ${casaTexto(descricao, texto)}`);
  }
  if (observador) {
    const apelido = sql`jaa_normalizar(ct.apelido)`;
    ramos.push(sql`select ct.contato_identidade_id, ${nivelTexto(apelido, texto)}, true from ${contatos} ct
      join ${identidades} i on i.id = ct.contato_identidade_id and i.tipo = 'empresarial'
      where ct.identidade_id = ${observador.identidadeId}::uuid and ct.apelido is not null and ${apelido} like ${`%${texto.literal}%`}`);
  }

  const condicoes: SQL[] = [sql`e.status = 'ativa'`, naoOficialSql(sql`i.id`), visivelParaObservador(sql`i.id`, observador)];
  if (ponto && geografia.raioKm !== null) {
    const noRaio = sql`e.id in (select id from empresas_no_raio)`;
    if (geografia.foraDoRaio === "pelo-nome") condicoes.push(sql`(m.pela_identidade or ${noRaio})`);
    // Modo @: procura AQUELA identidade, em qualquer lugar.
    else if (consulta.modo === "livre") condicoes.push(sql`(m.exata or ${noRaio})`);
  }
  if (filtros.tipoEmpresaId) condicoes.push(sql`e.tipo_empresa_id = ${filtros.tipoEmpresaId}::uuid`);
  if (filtros.entrega) condicoes.push(empresaTemCapacidadeSql(sql`e.id`, "entrega"));
  if (filtros.retirada) condicoes.push(empresaTemCapacidadeSql(sql`e.id`, "retirada"));
  if (filtros.abertoAgora) condicoes.push(empresaAbertaSql(sql`e.id`, sql`e.fuso_horario`, sql`e.horario_funcionamento_ativo`, agora));

  const contato = observador
    ? sql`left join ${contatos} c on c.identidade_id = ${observador.identidadeId}::uuid and c.contato_identidade_id = i.id`
    : sql`left join (select null::uuid as contato_identidade_id, null::text as apelido) c on false`;

  const linhas = await comLimiaresDeTexto(banco, (transacao) =>
    transacao.execute<{
      id: string;
      empresa_id: string;
      nome_exibicao: string;
      nome_usuario: string;
      apelido: string | null;
      eh_contato: boolean;
      tipo_nome: string | null;
      tipo_exige_descricao: boolean | null;
      tipo_descricao: string | null;
      cidade: string | null;
      uf: string | null;
      distancia: number | null;
      total: string;
    }>(sql`
      with ${ponto && geografia.raioKm !== null ? sql`${empresasNoRaioCte(ponto, geografia.raioKm)},` : sql``} tipos_casados as (
        select tipo_empresa_id, min(relevancia) as relevancia from (
          select t.tipo_empresa_id, ${nivelTexto(termo, texto)} as relevancia from ${termosBuscaTipoEmpresa} t where ${casaTexto(termo, texto)} or replace(${termo}, ' ', '') = ${texto.compacto}
          union all
          select te.id, ${nivelTexto(nomeTipo, texto)} from ${tiposEmpresa} te where ${casaTexto(nomeTipo, texto)}
        ) as casados
        join ${tiposEmpresa} te2 on te2.id = casados.tipo_empresa_id and not te2.exige_descricao
        group by tipo_empresa_id
      ),
      candidatos as (${sql.join(ramos, sql` union all `)}),
      melhores as (
        select identidade_id, min(relevancia) as relevancia,
               bool_or(pela_identidade) as pela_identidade,
               bool_or(pela_identidade and relevancia = 0) as exata
          from candidatos group by identidade_id
      )
      select i.id, e.id as empresa_id, i.nome_exibicao, i.nome_usuario, c.apelido, (c.contato_identidade_id is not null) as eh_contato,
             te.nome as tipo_nome, te.exige_descricao as tipo_exige_descricao, e.tipo_descricao, b.cidade, b.uf,
             ${distanciaDaBaseSql(ponto)} as distancia, count(*) over () as total
        from melhores m
        join ${identidades} i on i.id = m.identidade_id
        join ${empresas} e on e.id = i.empresa_id
        left join ${tiposEmpresa} te on te.id = e.tipo_empresa_id
        left join ${basesEmpresa} b on b.empresa_id = e.id
        ${contato}
       where ${sql.join(condicoes, sql` and `)}
       order by m.relevancia, distancia asc nulls last, i.nome_exibicao, i.id
       limit ${limite} offset ${deslocamento}`),
  );

  const empresaIds = linhas.rows.map((linha) => linha.empresa_id);
  const [comerciais, fotos] = await Promise.all([dadosComerciaisDasEmpresas(banco, empresaIds, ponto, agora), fotosParaObservador(banco, consulta, linhas.rows.map((linha) => linha.id))]);

  return {
    total: Number(linhas.rows[0]?.total ?? 0),
    itens: linhas.rows.map((linha) => {
      const dados = comerciais.get(linha.empresa_id);
      return {
        identidade: { identidadeId: linha.id, tipo: "empresarial" as const, nomeExibicao: linha.nome_exibicao, nomeUsuario: linha.nome_usuario, fotoUrl: fotos.get(linha.id) ?? null },
        ehContato: linha.eh_contato,
        apelido: linha.apelido,
        tipo: linha.tipo_exige_descricao ? linha.tipo_descricao : linha.tipo_nome,
        temCatalogo: dados?.temCatalogo ?? false,
        regiao: linha.cidade && linha.uf ? { cidade: linha.cidade, uf: linha.uf } : null,
        funcionamento: dados?.funcionamento ?? { abertoAgora: true, controlado: false, resumo: null },
        entrega: dados?.entrega ?? "nao_oferece",
        retirada: dados?.retirada ?? false,
        distanciaAproximadaMetros: linha.distancia === null ? null : distanciaPublicaMetros(Number(linha.distancia)),
      };
    }),
  };
}
