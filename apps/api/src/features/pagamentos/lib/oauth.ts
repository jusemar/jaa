import { createHash, randomBytes } from "node:crypto";

/*
 * Peças do OAuth (RFC 6749 + PKCE, RFC 7636) sem estado nem banco:
 * - `state`: 32 bytes aleatórios; o banco guarda só o HASH, então nem quem lê o banco consegue forjar o
 *   retorno de uma autorização em andamento;
 * - `code_verifier`: 32 bytes (43 caracteres base64url); `code_challenge` = BASE64URL(SHA256(verifier)).
 */
export const PRAZO_AUTORIZACAO_OAUTH_MS = 10 * 60 * 1000;

export function gerarSegredoOauth(): string {
  return randomBytes(32).toString("base64url");
}

export function hashDoEstado(estado: string): string {
  return createHash("sha256").update(estado, "utf8").digest("hex");
}

export function desafioPkce(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
}

// Formato do `state` que o servidor emite: qualquer outra coisa é recusada antes de ir ao banco.
export function estadoTemFormatoValido(estado: unknown): estado is string {
  return typeof estado === "string" && /^[A-Za-z0-9_-]{43}$/.test(estado);
}
