import type { RespostaApi } from "@/lib/api";

/*
 * Cópia da Web (`busca-profissionais/lib/enviar-para-selecionados.ts`). Mensagem para os profissionais
 * selecionados pelo mensageiro de sempre: N conversas diretas independentes, nada de grupo ou broadcast.
 * Cada destinatário tem o SEU `idCliente` por tentativa: reenviar não duplica para quem já recebeu.
 */
export interface Destinatario {
  identidadeId: string;
  nomeUsuario: string;
}

export type SituacaoEnvio = { tipo: "enviada"; conversaId: string } | { tipo: "erro"; mensagem: string };

export interface DependenciasEnvio {
  abrirConversa: (nomeUsuario: string) => Promise<RespostaApi<{ id: string }>>;
  enviarMensagem: (conversaId: string, entrada: { idCliente: string; conteudo: string }) => Promise<RespostaApi<unknown>>;
  novoIdCliente: () => string;
}

export async function enviarParaSelecionados(
  destinatarios: readonly Destinatario[],
  conteudo: string,
  idsCliente: Map<string, string>,
  dependencias: DependenciasEnvio,
  jaEnviadas: ReadonlyMap<string, SituacaoEnvio> = new Map(),
): Promise<Map<string, SituacaoEnvio>> {
  const situacoes = new Map<string, SituacaoEnvio>();
  for (const destinatario of destinatarios) {
    const anterior = jaEnviadas.get(destinatario.identidadeId);
    if (anterior?.tipo === "enviada") {
      situacoes.set(destinatario.identidadeId, anterior);
      continue;
    }
    const conversa = await dependencias.abrirConversa(destinatario.nomeUsuario);
    if (!conversa.ok) {
      situacoes.set(destinatario.identidadeId, { tipo: "erro", mensagem: conversa.mensagem });
      continue;
    }
    let idCliente = idsCliente.get(destinatario.identidadeId);
    if (!idCliente) {
      idCliente = dependencias.novoIdCliente();
      idsCliente.set(destinatario.identidadeId, idCliente);
    }
    const envio = await dependencias.enviarMensagem(conversa.dados.id, { idCliente, conteudo });
    situacoes.set(destinatario.identidadeId, envio.ok ? { tipo: "enviada", conversaId: conversa.dados.id } : { tipo: "erro", mensagem: envio.mensagem });
  }
  return situacoes;
}
