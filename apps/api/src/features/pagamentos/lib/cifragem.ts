import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/*
 * CIFRAGEM dos segredos de provedores (tokens OAuth). AES-256-GCM com chave só do servidor
 * (`PAGAMENTOS_CHAVE_CIFRAGEM`, 32 bytes em base64): quem lê o banco (backup, réplica, console) não lê o
 * token. O GCM autentica: valor adulterado ou cifrado com outra chave não decifra — falha alto, nunca
 * devolve lixo. Formato versionado (`v1.iv.tag.cifrado`, base64url) para permitir trocar a chave depois.
 */
export interface Cifragem {
  cifrar(texto: string): string;
  decifrar(cifrado: string): string;
}

const VERSAO = "v1";

export function lerChaveCifragem(base64: string): Buffer {
  const chave = Buffer.from(base64, "base64");
  if (chave.length !== 32) throw new Error("PAGAMENTOS_CHAVE_CIFRAGEM deve ter 32 bytes em base64 (ex.: openssl rand -base64 32).");
  return chave;
}

export function criarCifragem(chave: Buffer): Cifragem {
  if (chave.length !== 32) throw new Error("Chave de cifragem precisa de 32 bytes.");
  return {
    cifrar(texto) {
      const iv = randomBytes(12);
      const cifra = createCipheriv("aes-256-gcm", chave, iv);
      const cifrado = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
      return [VERSAO, iv.toString("base64url"), cifra.getAuthTag().toString("base64url"), cifrado.toString("base64url")].join(".");
    },
    decifrar(valor) {
      const [versao, iv, tag, cifrado] = valor.split(".");
      if (versao !== VERSAO || !iv || !tag || cifrado === undefined) throw new Error("Segredo cifrado em formato desconhecido.");
      const decifra = createDecipheriv("aes-256-gcm", chave, Buffer.from(iv, "base64url"));
      decifra.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([decifra.update(Buffer.from(cifrado, "base64url")), decifra.final()]).toString("utf8");
    },
  };
}
