import type { Banco } from "@jaa/banco";
import { identidadeSuporteSchema, type ErroApi } from "@jaa/contratos";
import type { FastifyInstance } from "fastify";
import type { ArmazenamentoDeArquivos } from "../../../lib/armazenamento/armazenamento-arquivos.js";
import { buscarIdentidadeOficial } from "../repositorios/repositorio-identidades-oficiais.js";

/**
 * `GET /suporte` — QUEM é o Suporte oficial do Jaaa, para o botão "Ajuda" (e para os apps
 * reconhecerem a identidade sem nenhum id fixo). Só o que já é público (nome, @usuario, foto): nada da
 * empresa técnica nem de quem opera. Abrir a conversa continua exigindo conta (rota de conversas).
 */
export function registrarRotasSuporte(servidor: FastifyInstance, { banco, armazenamento }: { banco: Banco; armazenamento: ArmazenamentoDeArquivos }) {
  servidor.get("/suporte", async (_requisicao, resposta) => {
    const suporte = await buscarIdentidadeOficial(banco, "suporte");
    if (!suporte) {
      const erro: ErroApi = { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "O Suporte não está disponível no momento." };
      return resposta.code(404).send(erro);
    }
    return identidadeSuporteSchema.parse({
      identidadeId: suporte.identidadeId,
      nomeExibicao: suporte.nomeExibicao,
      nomeUsuario: suporte.nomeUsuario,
      fotoUrl: suporte.fotoChave ? armazenamento.urlPublica(suporte.fotoChave) : null,
    });
  });
}
