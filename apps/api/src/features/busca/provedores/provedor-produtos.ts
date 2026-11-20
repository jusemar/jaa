import type { Banco } from "@jaa/banco";
import { basesEmpresa, categoriasProduto, empresas, identidades, produtos } from "@jaa/banco/schema";
import { distanciaPublicaMetros, type ItemProdutoBusca } from "@jaa/contratos";
import { sql } from "drizzle-orm";
import { dadosComerciaisDasEmpresas, empresaTemCapacidadeSql } from "../lib/dados-comerciais.js";
import { distanciaDaBaseSql, empresasNoRaioCte } from "../lib/geografia-busca.js";
import { casaTexto, comLimiaresDeTexto, nivelTexto } from "../lib/texto-busca.js";
import { fotosParaObservador, naoOficialSql, visivelParaObservador, type ConsultaBusca, type PaginaProvedor } from "./provedor.js";

/*
 * PRODUTOS: nome, descrição e categoria, só DISPONÍVEIS de empresa ATIVA (a mesma regra do catálogo público).
 * Cada produto é um resultado: "Pizza Calabresa" de duas empresas são dois resultados. Localização é a da
 * EMPRESA (o produto herda). Fora da zona de entrega o produto continua aparecendo, com a situação clara.
 *
 * Só o PRÓPRIO produto casa: nome, categoria ou descrição. O nome da empresa nunca traz os produtos dela (isso é
 * o bloco Empresas). A semelhança é a estrita (`parecido: "estrito"`), para "pizz" não achar "Picolé".
 *
 * Ordem: relevância (nome antes de categoria, categoria antes de descrição), distância, nome, id. Preço nunca
 * ordena: é informação (e filtro, se a pessoa pedir).
 */
const TAMANHO_MINIMO_PARA_DESCRICAO = 4;

export async function buscarProdutos(banco: Banco, consulta: ConsultaBusca, raioKm: number | null): Promise<PaginaProvedor<ItemProdutoBusca>> {
  const { texto, observador, ponto, filtros, limite, deslocamento, agora } = consulta;
  const nome = sql`jaa_normalizar(p.nome)`;
  const descricao = sql`jaa_normalizar(p.descricao)`;
  const categoria = sql`jaa_normalizar(cp.nome)`;

  const condicoes = [sql`e.status = 'ativa'`, naoOficialSql(sql`i.id`), visivelParaObservador(sql`i.id`, observador)];
  if (filtros.precoMaxCentavos !== undefined) condicoes.push(sql`p.preco_centavos <= ${filtros.precoMaxCentavos}`);
  if (filtros.entrega) condicoes.push(empresaTemCapacidadeSql(sql`e.id`, "entrega"));
  if (filtros.retirada) condicoes.push(empresaTemCapacidadeSql(sql`e.id`, "retirada"));

  // Com local, o texto só procura nas empresas alcançadas: o índice certo é escolhido pelo planejador.
  const comLocal = ponto && raioKm !== null;
  const noRaio = comLocal ? sql` and p.empresa_id in (select id from empresas_no_raio)` : sql``;

  const linhas = await comLimiaresDeTexto(banco, (transacao) =>
    transacao.execute<{
      id: string;
      nome: string;
      descricao: string | null;
      preco_centavos: number;
      imagem_chave: string | null;
      categoria: string | null;
      empresa_id: string;
      identidade_id: string;
      nome_exibicao: string;
      nome_usuario: string;
      distancia: number | null;
      total: string;
    }>(sql`
      with ${comLocal ? sql`${empresasNoRaioCte(ponto, raioKm)},` : sql``} candidatos as (
        select p.id as produto_id, ${nivelTexto(nome, texto)} as relevancia from ${produtos} p
         where p.disponibilidade = 'disponivel' and ${casaTexto(nome, texto, { parecido: "estrito" })}${noRaio}
        union all
        select p.id, greatest(${nivelTexto(categoria, texto)}, 2) from ${categoriasProduto} cp
          join ${produtos} p on p.empresa_id = cp.empresa_id and p.categoria_id = cp.id and p.disponibilidade = 'disponivel'
         where ${casaTexto(categoria, texto, { parecido: "estrito" })}${noRaio}
        ${
          // Descrição só com palavra já formada: "pi", "piz" enquanto digita não varrem texto longo.
          texto.normalizado.length >= TAMANHO_MINIMO_PARA_DESCRICAO
            ? sql`union all
        select p.id, 3 from ${produtos} p
         where p.disponibilidade = 'disponivel' and p.descricao is not null and ${casaTexto(descricao, texto, { parecido: false })}${noRaio}`
            : sql``
        }
      ),
      melhores as (select produto_id, min(relevancia) as relevancia from candidatos group by produto_id)
      select p.id, p.nome, p.descricao, p.preco_centavos, p.imagem_chave, cp2.nome as categoria,
             e.id as empresa_id, i.id as identidade_id, i.nome_exibicao, i.nome_usuario,
             ${distanciaDaBaseSql(ponto)} as distancia, count(*) over () as total
        from melhores m
        join ${produtos} p on p.id = m.produto_id
        join ${empresas} e on e.id = p.empresa_id
        join ${identidades} i on i.empresa_id = e.id and i.tipo = 'empresarial'
        left join ${categoriasProduto} cp2 on cp2.id = p.categoria_id
        left join ${basesEmpresa} b on b.empresa_id = e.id
       where ${sql.join(condicoes, sql` and `)}
       order by m.relevancia, distancia asc nulls last, p.nome, p.id
       limit ${limite} offset ${deslocamento}`),
  );

  const [comerciais, fotos] = await Promise.all([
    dadosComerciaisDasEmpresas(banco, linhas.rows.map((linha) => linha.empresa_id), ponto, agora),
    fotosParaObservador(banco, consulta, linhas.rows.map((linha) => linha.identidade_id)),
  ]);

  return {
    total: Number(linhas.rows[0]?.total ?? 0),
    itens: linhas.rows.map((linha) => {
      const dados = comerciais.get(linha.empresa_id);
      return {
        produtoId: linha.id,
        nome: linha.nome,
        descricao: linha.descricao,
        categoria: linha.categoria,
        precoCentavos: linha.preco_centavos,
        imagemUrl: linha.imagem_chave ? consulta.urlPublica(linha.imagem_chave) : null,
        empresa: { identidadeId: linha.identidade_id, tipo: "empresarial" as const, nomeExibicao: linha.nome_exibicao, nomeUsuario: linha.nome_usuario, fotoUrl: fotos.get(linha.identidade_id) ?? null },
        funcionamento: dados?.funcionamento ?? { abertoAgora: true, controlado: false, resumo: null },
        entrega: dados?.entrega ?? "nao_oferece",
        retirada: dados?.retirada ?? false,
        distanciaAproximadaMetros: linha.distancia === null ? null : distanciaPublicaMetros(Number(linha.distancia)),
      };
    }),
  };
}
