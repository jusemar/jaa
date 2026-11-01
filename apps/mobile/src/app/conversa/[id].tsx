import { tipoIdentidadeSchema } from "@jaa/contratos";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { TelaConversa } from "@/features/conversas/components/tela-conversa";
import { previaDaRota } from "@/features/conversas/lib/identidade-da-conversa";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";

/** A conversa aberta, em tela cheia sobre a lista (o painel da direita da Web, no formato de celular). */
export default function ConversaScreen() {
  const router = useRouter();
  const { ativa } = useIdentidadeAtiva();
  const params = useLocalSearchParams<{ id: string; identidadeId?: string; tipo?: string; nomeExibicao?: string; nomeUsuario?: string; previaFotoUrl?: string; rascunho?: string; abrirCardapio?: string; produtoId?: string; agendar?: string }>();
  const tipo = tipoIdentidadeSchema.safeParse(params.tipo);
  const valida = Boolean(params.id && params.identidadeId && params.nomeExibicao && params.nomeUsuario && tipo.success);

  // Rota aberta sem os dados públicos de quem está do outro lado: volta para a lista.
  useEffect(() => {
    if (!valida) router.back();
  }, [valida, router]);

  if (!ativa || !valida || !tipo.success) return null;
  return (
    <TelaConversa
      // Trocar de identidade com a conversa aberta recomeça tudo como a nova identidade.
      key={ativa.identidadeId}
      identidadeId={ativa.identidadeId}
      tipoIdentidade={ativa.tipo}
      conversa={{
        id: params.id,
        outraIdentidade: { identidadeId: params.identidadeId as string, tipo: tipo.data, nomeExibicao: params.nomeExibicao as string, nomeUsuario: params.nomeUsuario as string },
        // Só para a primeira pintura; a foto definitiva vem da API (`useIdentidadeDaConversa`).
        previaFotoUrl: previaDaRota(params.previaFotoUrl),
        // Texto sugerido para o campo de mensagem (nunca enviado sozinho), limitado ao tamanho de uma mensagem.
        ...(typeof params.rascunho === "string" && params.rascunho ? { rascunho: params.rascunho.slice(0, 4000) } : {}),
        // Vindo de um resultado da busca: abre já no contexto certo. Quem autoriza continua sendo a API.
        ...(params.abrirCardapio === "1" ? { abrirCardapio: true } : {}),
        ...(typeof params.produtoId === "string" && params.produtoId ? { produtoId: params.produtoId } : {}),
        ...(params.agendar === "agenda" || params.agendar === "equipe" ? { agendar: params.agendar } : {}),
      }}
    />
  );
}
