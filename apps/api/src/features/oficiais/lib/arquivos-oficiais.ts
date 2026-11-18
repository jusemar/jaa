import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import type { ArmazenamentoDeArquivos } from "../../../lib/armazenamento/armazenamento-arquivos.js";

/*
 * ARQUIVOS OFICIAIS do Jaaa (ex.: o avatar do Suporte): vêm COM o projeto (apps/api/assets/oficial) e
 * são servidos pela própria API — nada vai para o bucket. A foto de uma identidade oficial guarda uma
 * chave reservada (`jaa-oficial/<arquivo>`); o mesmo `urlPublica` de sempre a transforma no endereço
 * daqui, então todo lugar que já mostra avatar mostra este sem mudança. Chaves de upload nunca usam
 * esse prefixo (são geradas pelo servidor).
 */
export const PREFIXO_CHAVE_OFICIAL = "jaa-oficial/";

const ARQUIVOS: Record<string, { caminho: URL; tipo: string }> = {
  "suporte.png": { caminho: new URL("../../../../assets/oficial/suporte.png", import.meta.url), tipo: "image/png" },
};

export const CHAVE_FOTO_SUPORTE = `${PREFIXO_CHAVE_OFICIAL}suporte.png`;

/** O armazenamento de sempre, entendendo também as chaves oficiais. */
export function comArquivosOficiais(armazenamento: ArmazenamentoDeArquivos, urlBaseApi: string): ArmazenamentoDeArquivos {
  const base = urlBaseApi.replace(/\/+$/, "");
  return {
    ...armazenamento,
    urlPublica(chave) {
      if (!chave.startsWith(PREFIXO_CHAVE_OFICIAL)) return armazenamento.urlPublica(chave);
      const nome = chave.slice(PREFIXO_CHAVE_OFICIAL.length);
      return ARQUIVOS[nome] ? `${base}/arquivos-oficiais/${nome}` : null;
    },
  };
}

export function registrarRotasArquivosOficiais(servidor: FastifyInstance) {
  servidor.get("/arquivos-oficiais/:nome", async (requisicao, resposta) => {
    const { nome } = requisicao.params as { nome?: string };
    const arquivo = nome ? ARQUIVOS[nome] : undefined;
    if (!arquivo) return resposta.code(404).send({ codigo: "ARQUIVO_NAO_ENCONTRADO", mensagem: "Arquivo não encontrado." });
    return resposta
      .header("content-type", arquivo.tipo)
      .header("cache-control", "public, max-age=86400")
      .header("cross-origin-resource-policy", "cross-origin")
      .send(await readFile(arquivo.caminho));
  });
}
