import type { Banco } from "@jaa/banco";
import { contatos, identidades, preferenciasIdentidade, users } from "@jaa/banco/schema";
import { termoParecePelefone, type ResultadoBusca } from "@jaa/contratos";
import { sql, type SQL } from "drizzle-orm";
import { normalizarCelularBrasileiro } from "../../autenticacao/lib/telefone.js";
import { casaTexto, comLimiaresDeTexto, nivelTexto } from "../lib/texto-busca.js";
import { fotosParaObservador, naoVisitanteSql, visivelParaObservador, type ConsultaBusca, type PaginaProvedor } from "./provedor.js";

/*
 * PESSOAS: nome, @usuario, apelido que EU dei (só na minha agenda) e telefone só de quem optou por isso (nunca
 * para visitante nem sem sessão). O telefone participa só da comparação, dentro do banco, e nunca sai.
 * Ordem: meus contatos, relevância, nome, id.
 */
export async function buscarPessoas(banco: Banco, consulta: ConsultaBusca): Promise<PaginaProvedor<ResultadoBusca>> {
  const { texto, observador, limite, deslocamento } = consulta;
  const nome = sql`jaa_normalizar(i.nome_exibicao)`;
  const usuario = sql`i.nome_usuario`;
  const ramos: SQL[] = [
    sql`select i.id as identidade_id, ${nivelTexto(nome, texto)} as relevancia from ${identidades} i where i.tipo = 'pessoal' and ${casaTexto(nome, texto)}`,
    sql`select i.id, ${nivelTexto(usuario, texto)} from ${identidades} i where i.tipo = 'pessoal' and (${casaTexto(usuario, texto)} or ${usuario} = ${texto.compacto})`,
  ];
  if (observador) {
    const apelido = sql`jaa_normalizar(ct.apelido)`;
    // Dentro da agenda o conjunto é pequeno: pode procurar "contém" mesmo com 2 letras (como sempre foi).
    ramos.push(sql`select ct.contato_identidade_id, ${nivelTexto(apelido, texto)} from ${contatos} ct
      join ${identidades} i on i.id = ct.contato_identidade_id and i.tipo = 'pessoal'
      where ct.identidade_id = ${observador.identidadeId}::uuid and ct.apelido is not null and ${apelido} like ${`%${texto.literal}%`}`);
    ramos.push(sql`select ct.contato_identidade_id, ${nivelTexto(nome, texto)} from ${contatos} ct
      join ${identidades} i on i.id = ct.contato_identidade_id and i.tipo = 'pessoal'
      where ct.identidade_id = ${observador.identidadeId}::uuid and ${nome} like ${`%${texto.literal}%`}`);
    const telefone = !observador.visitante && termoParecePelefone(consulta.termo) ? normalizarCelularBrasileiro(consulta.termo) : null;
    if (telefone) {
      ramos.push(sql`select i.id, 0 from ${users} u
        join ${identidades} i on i.usuario_id = u.id and i.tipo = 'pessoal'
        join ${preferenciasIdentidade} pr on pr.identidade_id = i.id and pr.buscavel_por_telefone
        where u.phone_number = ${telefone}`);
    }
  }

  const contato = observador
    ? sql`left join ${contatos} c on c.identidade_id = ${observador.identidadeId}::uuid and c.contato_identidade_id = i.id`
    : sql`left join (select null::uuid as contato_identidade_id, null::text as apelido) c on false`;

  const linhas = await comLimiaresDeTexto(banco, (transacao) =>
    transacao.execute<{ id: string; tipo: "pessoal"; nome_exibicao: string; nome_usuario: string; apelido: string | null; eh_contato: boolean; total: string }>(sql`
      with candidatos as (${sql.join(ramos, sql` union all `)}),
      melhores as (select identidade_id, min(relevancia) as relevancia from candidatos group by identidade_id)
      select i.id, i.tipo, i.nome_exibicao, i.nome_usuario, c.apelido, (c.contato_identidade_id is not null) as eh_contato, count(*) over () as total
        from melhores m
        join ${identidades} i on i.id = m.identidade_id
        ${contato}
       where ${naoVisitanteSql(sql`i.id`)} and ${visivelParaObservador(sql`i.id`, observador)}
       order by eh_contato desc, m.relevancia, i.nome_exibicao, i.id
       limit ${limite} offset ${deslocamento}`),
  );

  const fotos = await fotosParaObservador(banco, consulta, linhas.rows.map((linha) => linha.id));
  return {
    total: Number(linhas.rows[0]?.total ?? 0),
    itens: linhas.rows.map((linha) => ({
      identidade: { identidadeId: linha.id, tipo: linha.tipo, nomeExibicao: linha.nome_exibicao, nomeUsuario: linha.nome_usuario, fotoUrl: fotos.get(linha.id) ?? null },
      ehContato: linha.eh_contato,
      apelido: linha.apelido,
    })),
  };
}
