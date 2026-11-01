import type { Banco } from "@jaa/banco";
import {
  TERMO_BUSCA_TAMANHO_MINIMO,
  salvarContatoEntradaSchema,
  termoParecePelefone,
  type Contato,
  type ErroApi,
  type ListaContatos,
  type RespostaBusca,
  type ResultadoBusca,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ArmazenamentoDeArquivos } from "../../../lib/armazenamento/armazenamento-arquivos.js";
import { comFotosVisiveis, resolverFotosVisiveis } from "../../perfil/lib/visibilidade-foto.js";
import * as z from "zod";
import { consumirLimiteDeUso } from "../../../lib/limite-de-uso.js";
import { LIMITE_BUSCA_POR_CONTA } from "../../busca/lib/limites-busca.js";
import { interpretarTexto } from "../../busca/lib/texto-busca.js";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import { normalizarCelularBrasileiro } from "../../autenticacao/lib/telefone.js";
import {
  buscarIdentidadePublica,
  buscarNoJaa,
  buscarNosContatos,
  contatoExiste,
  filtrarContatosConhecidos,
  listarContatos,
  removerContato,
  salvarContato,
  type ContatoRegistro,
  type IdentidadePublica,
} from "../repositorios/repositorio-contatos.js";

/*
 * CONTATOS e BUSCA ÚNICA.
 *
 * Tudo acontece na identidade ATUANTE (cabeçalho `x-jaa-identidade`, resolvido pelo servidor): a
 * agenda pessoal e a da empresa são separadas, e o cliente nunca escolhe "de quem" é a agenda.
 */

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

const serializarContato = (registro: ContatoRegistro, fotoUrl: string | null): Contato => ({
  identidade: { ...registro.identidade, fotoUrl },
  apelido: registro.apelido,
  favorito: registro.favorito,
  criadoEm: registro.criadoEm.toISOString(),
});

const paraResultado = (identidade: IdentidadePublica, fotoUrl: string | null, apelido: string | null, ehContato: boolean): ResultadoBusca => ({
  identidade: { ...identidade, fotoUrl },
  ehContato,
  apelido,
});

export function registrarRotasContatos(servidor: FastifyInstance, dependencias: { banco: Banco; autenticacao: Autenticacao; armazenamento: ArmazenamentoDeArquivos }) {
  const preHandler = exigirIdentidadeAtuante(dependencias);
  // A PESQUISA também serve ao visitante do Link do Jaa (encontrar alguém para conversar); a agenda não.
  const preHandlerBusca = exigirIdentidadeAtuante(dependencias, { permitirVisitante: true });
  const { banco, armazenamento } = dependencias;
  const urlPublica = (chave: string) => armazenamento.urlPublica(chave);
  // Foto de cada identidade listada, decidida pela privacidade DELA para quem está vendo (uma consulta).
  const fotosPara = (observadorId: string, identidades: readonly IdentidadePublica[]) =>
    resolverFotosVisiveis(banco, observadorId, identidades.map((identidade) => identidade.identidadeId), urlPublica);

  servidor.get("/contatos", { preHandler }, async (requisicao) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const registros = await listarContatos(banco, identidadeId);
    const fotos = await fotosPara(identidadeId, registros.map((registro) => registro.identidade));
    const lista: ListaContatos = { contatos: registros.map((registro) => serializarContato(registro, fotos.get(registro.identidade.identidadeId) ?? null)) };
    return lista;
  });

  /**
   * Salvar é UNILATERAL: entra na MINHA agenda e não me coloca na agenda da outra pessoa.
   * Repetir é idempotente (atualiza o apelido).
   */
  servidor.post("/contatos", { preHandler }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const entrada = salvarContatoEntradaSchema.safeParse(requisicao.body);
    if (!entrada.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Informe a identidade do contato." });
    if (entrada.data.identidadeId === identidadeId) {
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Você não pode salvar a si mesmo nos contatos." });
    }

    const identidade = await buscarIdentidadePublica(banco, entrada.data.identidadeId);
    if (!identidade) return responder(resposta, 404, { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "Identidade não encontrada." });

    await salvarContato(banco, identidadeId, identidade.identidadeId, entrada.data.apelido?.trim() || null);
    const [identidadeComFoto] = await comFotosVisiveis(banco, identidadeId, [identidade], urlPublica);
    const contato: Contato = {
      identidade: identidadeComFoto ?? { ...identidade, fotoUrl: null },
      apelido: entrada.data.apelido?.trim() || null,
      favorito: false,
      criadoEm: new Date().toISOString(),
    };
    return resposta.code(201).send(contato);
  });

  servidor.delete("/contatos/:identidadeId", { preHandler }, async (requisicao, resposta) => {
    const { identidadeId } = obterIdentidadeExigida(requisicao);
    const parametros = z.object({ identidadeId: z.uuid() }).safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: "Contato inválido." });

    const removido = await removerContato(banco, identidadeId, parametros.data.identidadeId);
    if (!removido) return responder(resposta, 404, { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "Este contato não está na sua agenda." });
    return { removido: true };
  });

  /**
   * BUSCA ÚNICA ("Pesquisar no Jaa"): meus CONTATOS primeiro, depois descoberta no Jaa (limitada).
   * Encontra por nome e @usuario; por telefone, só quem optou por ser encontrado assim.
   * O telefone NUNCA volta no resultado.
   */
  servidor.get("/busca", { preHandler: preHandlerBusca }, async (requisicao, resposta) => {
    const { identidadeId, visitante, usuarioId } = obterIdentidadeExigida(requisicao);
    // A mesma cota da busca unificada: é a mesma pessoa pesquisando.
    const limite = await consumirLimiteDeUso(banco, `busca:conta:${usuarioId}`, LIMITE_BUSCA_POR_CONTA);
    if (!limite.permitido) return resposta.code(429).header("Retry-After", String(limite.tenteNovamenteEmSegundos)).send({ codigo: "LIMITE_DE_TENTATIVAS_ATINGIDO", mensagem: "Muitas pesquisas em pouco tempo. Aguarde um pouco." } satisfies ErroApi);
    const consulta = z.object({ termo: z.string().optional() }).safeParse(requisicao.query);
    const digitado = consulta.success ? (consulta.data.termo ?? "").trim() : "";
    // "@joao" procura o @usuario joao: o @ é só a forma de dizer "pessoa/empresa", não faz parte do nome.
    const termo = digitado.startsWith("@") ? digitado.slice(1).trim() : digitado;
    if (termo.length < TERMO_BUSCA_TAMANHO_MINIMO) {
      const vazia: RespostaBusca = { contatos: [], externos: [] };
      return vazia;
    }

    const texto = await interpretarTexto(banco, termo);
    const daAgenda = await buscarNosContatos(banco, identidadeId, texto);
    // Telefone só entra na comparação quando o termo realmente parece um celular brasileiro.
    // Visitante (sessão anônima, descartável) nunca procura por telefone: seria enumeração de números.
    const telefone = !visitante && termoParecePelefone(termo) ? normalizarCelularBrasileiro(termo) : null;
    const externos = await buscarNoJaa(banco, {
      identidadeAtual: identidadeId,
      texto,
      telefoneNormalizado: telefone,
      excluir: daAgenda.map((contato) => contato.identidade.identidadeId),
    });

    const conhecidos = await filtrarContatosConhecidos(banco, identidadeId, externos.map((identidade) => identidade.identidadeId));
    const fotos = await fotosPara(identidadeId, [...daAgenda.map((contato) => contato.identidade), ...externos]);
    const foto = (identidade: IdentidadePublica) => fotos.get(identidade.identidadeId) ?? null;
    const busca: RespostaBusca = {
      contatos: daAgenda.map((contato) => paraResultado(contato.identidade, foto(contato.identidade), contato.apelido, true)),
      externos: externos.map((identidade) =>
        paraResultado(identidade, foto(identidade), conhecidos.get(identidade.identidadeId) ?? null, conhecidos.has(identidade.identidadeId)),
      ),
    };
    // Nada de telefone no payload, mesmo quando a busca foi feita por telefone.
    return busca;
  });
}
