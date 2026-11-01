import { createHash } from "node:crypto";
import type { Banco } from "@jaa/banco";
import { pontoGeografico } from "@jaa/banco/geoespacial";
import { malhasMunicipio, municipios } from "@jaa/banco/schema";
import { CABECALHO_IDENTIDADE_ATUANTE, coordenadasSchema, type ErroApi, type ListaLocaisBusca, type RegiaoDoPonto } from "@jaa/contratos";
import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { ArmazenamentoDeArquivos } from "../../../lib/armazenamento/armazenamento-arquivos.js";
import { consumirLimiteDeUso } from "../../../lib/limite-de-uso.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { autenticarIdentidade } from "../../autenticacao/casos-de-uso/autenticar-identidade.js";
import { buscarUnificado } from "../casos-de-uso/buscar-unificado.js";
import { LIMITE_BUSCA_POR_CONTA, LIMITE_BUSCA_POR_IP } from "../lib/limites-busca.js";
import type { ObservadorBusca } from "../provedores/provedor.js";

/*
 * BUSCA UNIFICADA. DESCOBRIR É LIVRE: as rotas aceitam sessão de conta, de visitante ou NENHUMA. A sessão só
 * personaliza (agenda de contatos, bloqueios, telefone por opt-in); sem ela valem os dados públicos, e nada
 * aqui executa ação privada: pedir, agendar e salvar continuam exigindo conta nas rotas de sempre.
 *
 * Um pedido de identidade atuante que a conta não opera é recusado, como em toda rota: nunca vira sem sessão.
 * Abertas ao público, têm limite de uso: por conta, ou por IP (só o hash vai para a tabela de limites).
 */

export function registrarRotasBusca(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; armazenamento: ArmazenamentoDeArquivos }) {
  const { banco, armazenamento } = dependencias;

  async function observadorDa(requisicao: FastifyRequest): Promise<{ recusada: true } | { recusada: false; observador: ObservadorBusca | null }> {
    const valor = requisicao.headers[CABECALHO_IDENTIDADE_ATUANTE];
    const resultado = await autenticarIdentidade(dependencias, requisicao.headers, Array.isArray(valor) ? "invalido" : valor, { permitirVisitante: true });
    if (resultado.ok) {
      const { identidadeId, identidadePessoalId, usuarioId, visitante } = resultado.contexto;
      return { recusada: false, observador: { identidadeId, identidadePessoalId, usuarioId, visitante: visitante === true } };
    }
    return resultado.codigo === "IDENTIDADE_NAO_AUTORIZADA" ? { recusada: true } : { recusada: false, observador: null };
  }

  /** Confere o limite de uso; devolve false depois de responder 429. */
  async function dentroDoLimite(requisicao: FastifyRequest, resposta: FastifyReply, observador: ObservadorBusca | null): Promise<boolean> {
    const chave = observador && !observador.visitante ? `busca:conta:${observador.usuarioId}` : `busca:ip:${createHash("sha256").update(requisicao.ip).digest("hex")}`;
    const limite = await consumirLimiteDeUso(banco, chave, observador && !observador.visitante ? LIMITE_BUSCA_POR_CONTA : LIMITE_BUSCA_POR_IP);
    if (limite.permitido) return true;
    const erro: ErroApi = { codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas pesquisas em pouco tempo. Aguarde um pouco." };
    await resposta.code(429).header("Retry-After", String(limite.tenteNovamenteEmSegundos)).send(erro);
    return false;
  }

  async function porta(requisicao: FastifyRequest, resposta: FastifyReply): Promise<{ observador: ObservadorBusca | null } | null> {
    const quem = await observadorDa(requisicao);
    if (quem.recusada) {
      const erro: ErroApi = { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: "Você não pode agir como esta identidade." };
      await resposta.code(403).send(erro);
      return null;
    }
    return (await dentroDoLimite(requisicao, resposta, quem.observador)) ? { observador: quem.observador } : null;
  }

  servidor.get("/busca/unificada", async (requisicao, resposta) => {
    const entrada = await porta(requisicao, resposta);
    if (!entrada) return resposta;
    const resultado = await buscarUnificado(banco, requisicao.query, { observador: entrada.observador, urlPublica: (chave) => armazenamento.urlPublica(chave), aoFalhar: (tipo, falha) => requisicao.log.error({ err: falha, bloco: tipo }, "Falha num bloco da busca unificada.") });
    if (resultado.tipo === "dados-invalidos") {
      const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem };
      return resposta.code(400).send(erro);
    }
    return resultado.resposta;
  });

  // Cidades para "Buscando em": só municípios com malha oficial carregada, porque é dela que sai o ponto.
  servidor.get("/busca/locais", async (requisicao, resposta) => {
    const entrada = await porta(requisicao, resposta);
    if (!entrada) return resposta;
    const consulta = z.object({ termo: z.string().trim().min(2).max(80) }).safeParse(requisicao.query);
    if (!consulta.success) {
      const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: "Digite ao menos 2 letras." };
      return resposta.code(400).send(erro);
    }
    const linhas = await banco.execute<{ nome: string; uf: string; latitude: number; longitude: number }>(sql`
      with consulta as (select jaa_normalizar(${consulta.data.termo}) as n)
      select m.nome, m.uf, ST_Y(ST_PointOnSurface(g.geometria)) as latitude, ST_X(ST_PointOnSurface(g.geometria)) as longitude
        from ${municipios} m
        cross join consulta c
        join ${malhasMunicipio} g on g.codigo_ibge = m.codigo_ibge and g.vigente
       where m.ativo and strpos(jaa_normalizar(m.nome), c.n) > 0
       order by (strpos(jaa_normalizar(m.nome), c.n) = 1) desc, m.nome, m.uf
       limit 8`);
    const lista: ListaLocaisBusca = {
      locais: linhas.rows.map((linha) => ({ descricao: `${linha.nome}/${linha.uf}`, latitude: Number(Number(linha.latitude).toFixed(6)), longitude: Number(Number(linha.longitude).toFixed(6)) })),
    };
    return lista;
  });

  // GPS → nome da cidade, para o "Buscando em" dizer algo que a pessoa reconhece. Não grava nada.
  servidor.get("/busca/regiao", async (requisicao, resposta) => {
    const entrada = await porta(requisicao, resposta);
    if (!entrada) return resposta;
    const ponto = z.object({ latitude: z.coerce.number().pipe(coordenadasSchema.shape.latitude), longitude: z.coerce.number().pipe(coordenadasSchema.shape.longitude) }).safeParse(requisicao.query);
    if (!ponto.success) {
      const erro: ErroApi = { codigo: "DADOS_INVALIDOS", mensagem: "Local inválido." };
      return resposta.code(400).send(erro);
    }
    const linhas = await banco.execute<{ nome: string; uf: string }>(sql`
      select m.nome, m.uf from ${malhasMunicipio} g join ${municipios} m on m.codigo_ibge = g.codigo_ibge
       where g.vigente and ST_Covers(g.geometria, (${pontoGeografico(ponto.data)})::geometry) limit 1`);
    const linha = linhas.rows[0];
    const regiao: RegiaoDoPonto = { descricao: linha ? `${linha.nome}/${linha.uf}` : null };
    return regiao;
  });
}
