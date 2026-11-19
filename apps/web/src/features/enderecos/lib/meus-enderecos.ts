import { enderecoTemLocalizacaoConfirmada, type EnderecoCliente } from "@jaa/contratos";

/*
 * Regras de TELA de Perfil → Meus endereços (cópia em apps/mobile/src/features/enderecos/lib/meus-enderecos.ts:
 * mudou aqui, muda lá). Quem decide dono, principal e arquivamento é o servidor; aqui só se apresenta.
 */

export type SituacaoPonto = "confirmado" | "pendente";

export function situacaoDoPonto(endereco: EnderecoCliente): SituacaoPonto {
  return enderecoTemLocalizacaoConfirmada(endereco) ? "confirmado" : "pendente";
}

export const TEXTO_SITUACAO_PONTO: Record<SituacaoPonto, string> = {
  confirmado: "Ponto confirmado",
  pendente: "Confirmar localização",
};

// Depois de salvar o TEXTO: se o servidor apagou o ponto (campo estrutural mudou) ou o endereço é novo,
// a próxima etapa é o mapa. Ajuste de apelido/complemento sem mudança estrutural não reabre o mapa.
export function precisaConfirmarNoMapa(salvo: EnderecoCliente): boolean {
  return !enderecoTemLocalizacaoConfirmada(salvo);
}

// O servidor já devolve o principal primeiro; a tela repete a regra para nunca depender da ordem.
export function ordenarParaExibir(enderecos: readonly EnderecoCliente[]): EnderecoCliente[] {
  return [...enderecos].sort((a, b) => Number(b.principal) - Number(a.principal));
}

export const TEXTO_EXCLUIR_ENDERECO = "Ele sai dos seus endereços. Pedidos já feitos continuam com o endereço que foi usado neles.";
