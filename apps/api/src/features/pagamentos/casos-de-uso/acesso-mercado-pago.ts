import type { Banco } from "@jaa/banco";
import { conexoesProvedorPagamento, eventosProvedorPagamento } from "@jaa/banco/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Cifragem } from "../lib/cifragem.js";
import { ErroOauthMercadoPago } from "../provedores/mercado-pago/cliente-oauth-mercado-pago.js";
import type { MercadoPagoNoServidor } from "../provedores/mercado-pago/mercado-pago-no-servidor.js";
import { buscarConexaoProvedor } from "../repositorios/repositorio-pagamentos.js";

/*
 * ACESSO À CONTA MERCADO PAGO DE UMA EMPRESA: o access token DELA (OAuth), nunca uma credencial do Jaaa.
 *
 * Renovação (o token vale 180 dias; o refresh token é TROCADO a cada renovação):
 * - renova 7 dias antes de vencer, ou quando o provedor recusou o token em uso (`tokenRecusado`);
 * - CONCORRÊNCIA: a renovação acontece com a linha da conexão travada (`for update`) e relê o estado
 *   depois da trava — duas requisições ao mesmo tempo nunca gastam o mesmo refresh token duas vezes (o
 *   segundo usaria um refresh já invalidado e derrubaria a conexão);
 * - `invalid_grant` = autorização revogada/vencida no provedor: a conexão é marcada `revogada` (a Central
 *   pede para reconectar) e nada mais é cobrado com ela;
 * - falha transitória (rede, 5xx): segue com o token atual enquanto ele ainda vale.
 */
export const RENOVAR_ANTES_DE_VENCER_MS = 7 * 24 * 60 * 60 * 1000;

export interface AcessoMercadoPago {
  accessToken: string;
  contaExternaId: string;
  modoTeste: boolean;
}

export interface DependenciasAcessoMercadoPago {
  banco: Banco;
  cifragem: Cifragem;
  mercadoPago: MercadoPagoNoServidor;
  agora?: () => number;
}

export async function obterAcessoMercadoPago(dependencias: DependenciasAcessoMercadoPago, empresaId: string, opcoes: { tokenRecusado?: string } = {}): Promise<AcessoMercadoPago | null> {
  const { banco, cifragem, mercadoPago } = dependencias;
  const agora = dependencias.agora?.() ?? Date.now();
  const conexao = await buscarConexaoProvedor(banco, empresaId, "mercado_pago");
  if (!conexao || conexao.revogadaEm || conexao.modoTeste !== mercadoPago.modoTeste) return null;
  const accessToken = cifragem.decifrar(conexao.accessTokenCifrado);
  const acesso = { accessToken, contaExternaId: conexao.contaExternaId, modoTeste: conexao.modoTeste };
  const vencido = conexao.expiraEm !== null && conexao.expiraEm.getTime() <= agora;
  const perto = conexao.expiraEm !== null && conexao.expiraEm.getTime() - agora <= RENOVAR_ANTES_DE_VENCER_MS;

  if (opcoes.tokenRecusado !== undefined && opcoes.tokenRecusado !== accessToken) return vencido ? null : acesso; // outro já renovou
  if (opcoes.tokenRecusado === undefined && !perto) return acesso;
  return renovarComTrava(dependencias, empresaId, accessToken, agora);
}

async function renovarComTrava(dependencias: DependenciasAcessoMercadoPago, empresaId: string, tokenLido: string, agora: number): Promise<AcessoMercadoPago | null> {
  const { banco, cifragem, mercadoPago } = dependencias;
  return banco.transaction(async (tx) => {
    const [conexao] = await tx
      .select()
      .from(conexoesProvedorPagamento)
      .where(and(eq(conexoesProvedorPagamento.empresaId, empresaId), eq(conexoesProvedorPagamento.provedor, "mercado_pago")))
      .for("update");
    if (!conexao || conexao.revogadaEm || conexao.modoTeste !== mercadoPago.modoTeste) return null;
    const atual = cifragem.decifrar(conexao.accessTokenCifrado);
    const vencido = conexao.expiraEm !== null && conexao.expiraEm.getTime() <= agora;
    const acessoAtual = vencido ? null : { accessToken: atual, contaExternaId: conexao.contaExternaId, modoTeste: conexao.modoTeste };
    // Outra requisição renovou enquanto esperávamos a trava: usa o token novo.
    if (atual !== tokenLido) return acessoAtual;
    if (!conexao.refreshTokenCifrado) return acessoAtual;

    try {
      const novas = await mercadoPago.oauth.renovar(cifragem.decifrar(conexao.refreshTokenCifrado));
      // A renovação nunca pode trocar a conta que recebe.
      if (novas.contaExternaId !== conexao.contaExternaId) return acessoAtual;
      await tx
        .update(conexoesProvedorPagamento)
        .set({
          accessTokenCifrado: cifragem.cifrar(novas.accessToken),
          // Rotação: o refresh antigo não vale mais; sem um novo na resposta, o atual continua.
          refreshTokenCifrado: novas.refreshToken ? cifragem.cifrar(novas.refreshToken) : conexao.refreshTokenCifrado,
          escopo: novas.escopo ?? conexao.escopo,
          expiraEm: novas.expiraEm,
          atualizadoEm: sql`now()`,
        })
        .where(and(eq(conexoesProvedorPagamento.empresaId, empresaId), eq(conexoesProvedorPagamento.provedor, "mercado_pago")));
      await tx.insert(eventosProvedorPagamento).values({ empresaId, provedor: "mercado_pago", acao: "renovado" });
      return { accessToken: novas.accessToken, contaExternaId: conexao.contaExternaId, modoTeste: conexao.modoTeste };
    } catch (erro) {
      if (erro instanceof ErroOauthMercadoPago && erro.revogada) {
        await tx
          .update(conexoesProvedorPagamento)
          .set({ revogadaEm: sql`now()`, atualizadoEm: sql`now()` })
          .where(and(eq(conexoesProvedorPagamento.empresaId, empresaId), eq(conexoesProvedorPagamento.provedor, "mercado_pago")));
        await tx.insert(eventosProvedorPagamento).values({ empresaId, provedor: "mercado_pago", acao: "revogado" });
        return null;
      }
      return acessoAtual;
    }
  });
}
