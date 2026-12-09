import * as z from "zod";
import type { CredenciaisOauth } from "../provedor.js";

/*
 * CLIENTE OAUTH DO MERCADO PAGO (authorization code + PKCE), conforme a documentação oficial:
 * - autorização: https://auth.mercadopago.com/authorization (client_id, response_type=code, platform_id=mp,
 *   state, redirect_uri, code_challenge, code_challenge_method=S256);
 * - troca do código: POST https://api.mercadopago.com/oauth/token (JSON), `test_token: "true"` pede
 *   credenciais do ambiente de TESTE (token `TEST-…`, só valem no sandbox).
 * - renovação: o MESMO endpoint com `grant_type=refresh_token`; o Mercado Pago devolve um refresh_token
 *   NOVO a cada renovação (o anterior deve ser substituído). `invalid_grant` = autorização revogada/vencida.
 * O PKCE precisa estar HABILITADO na aplicação do Mercado Pago (Detalhes da aplicação → Editar).
 * O `client_secret` só existe aqui, no servidor; nenhum token ou corpo de resposta vai a log.
 */
export interface ConfiguracaoMercadoPago {
  clientId: string;
  clientSecret: string;
  // Endereço de retorno CADASTRADO na aplicação do Mercado Pago (tem de bater exatamente).
  redirectUri: string;
  // Pedir credenciais de TESTE (sandbox): `MERCADO_PAGO_AMBIENTE=teste`. Produção: false.
  credenciaisDeTeste: boolean;
  urlAutorizacao?: string;
  urlApi?: string;
}

export interface ClienteOauthMercadoPago {
  urlAutorizacao(parametros: { estado: string; codeChallenge: string }): string;
  trocarCodigo(parametros: { codigo: string; codeVerifier: string }): Promise<CredenciaisOauth>;
  renovar(refreshToken: string): Promise<CredenciaisOauth>;
}

const respostaTokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().int().positive().optional(),
  scope: z.string().optional(),
  user_id: z.union([z.number().int(), z.string().min(1)]),
  live_mode: z.boolean().optional(),
});

export class ErroOauthMercadoPago extends Error {
  // `revogada`: o provedor disse que a autorização não vale mais (invalid_grant) — reconectar.
  constructor(
    readonly status: number,
    readonly revogada = false,
  ) {
    // Sem corpo da resposta: pode conter dado da conta.
    super(`Mercado Pago recusou o pedido de token (HTTP ${status}).`);
  }
}

const erroOauthSchema = z.object({ error: z.string().optional() }).catch({});

async function lerCredenciais(resposta: Response): Promise<CredenciaisOauth> {
  if (!resposta.ok) {
    const corpo = erroOauthSchema.parse(await resposta.json().catch(() => ({})));
    throw new ErroOauthMercadoPago(resposta.status, corpo.error === "invalid_grant");
  }
  const dados = respostaTokenSchema.parse(await resposta.json());
  return {
    contaExternaId: String(dados.user_id),
    accessToken: dados.access_token,
    refreshToken: dados.refresh_token ?? null,
    escopo: dados.scope ?? null,
    modoTeste: dados.access_token.startsWith("TEST-") || dados.live_mode === false,
    expiraEm: dados.expires_in ? new Date(Date.now() + dados.expires_in * 1000) : null,
  };
}

export function criarClienteOauthMercadoPago(configuracao: ConfiguracaoMercadoPago, buscar: typeof fetch = fetch): ClienteOauthMercadoPago {
  const urlAutorizacao = configuracao.urlAutorizacao ?? "https://auth.mercadopago.com/authorization";
  const urlApi = configuracao.urlApi ?? "https://api.mercadopago.com";
  return {
    urlAutorizacao({ estado, codeChallenge }) {
      const url = new URL(urlAutorizacao);
      url.search = new URLSearchParams({
        client_id: configuracao.clientId,
        response_type: "code",
        platform_id: "mp",
        state: estado,
        redirect_uri: configuracao.redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url.toString();
    },
    async trocarCodigo({ codigo, codeVerifier }) {
      const resposta = await buscar(`${urlApi}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_id: configuracao.clientId,
          client_secret: configuracao.clientSecret,
          grant_type: "authorization_code",
          code: codigo,
          redirect_uri: configuracao.redirectUri,
          code_verifier: codeVerifier,
          test_token: configuracao.credenciaisDeTeste ? "true" : "false",
        }),
        signal: AbortSignal.timeout(15_000),
      });
      return lerCredenciais(resposta);
    },
    async renovar(refreshToken) {
      const resposta = await buscar(`${urlApi}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_id: configuracao.clientId,
          client_secret: configuracao.clientSecret,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      return lerCredenciais(resposta);
    },
  };
}
