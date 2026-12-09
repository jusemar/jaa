import { ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO, type ProvedorPagamentoDisponivel } from "@jaa/contratos";

/*
 * O que o cartão compacto de um provedor mostra, decidido sem React (testável). Três coisas distintas:
 * - CONFIGURAÇÃO (selo): chave cadastrada / conta conectada, expirada ou revogada;
 * - ATIVAÇÃO: só o interruptor (sem selo repetindo o que ele já mostra), e só com o provedor configurado;
 * - DISPONIBILIDADE: decidida no servidor (o provedor nem chega aqui quando não está disponível).
 * Conhece tipos de conexão, nunca provedores.
 */
export type TomSelo = "neutro" | "marca" | "atencao";

export interface EstadoDoProvedor {
  configuracao: { texto: string; tom: TomSelo };
  teste: boolean;
  // Ação que leva ao próximo passo; null = em dia (o resto fica em "Gerenciar").
  acaoPrincipal: { tipo: "configurar" | "conectar" | "reconectar"; texto: string } | null;
  podeAlternar: boolean;
  // Lista mostrada dentro de "Gerenciar" (o cartão fica curto).
  recursos: string[];
}

export function estadoDoProvedor(provedor: ProvedorPagamentoDisponivel): EstadoDoProvedor {
  const { situacao, modoTeste } = provedor.conexao;
  const oauth = provedor.tipoConexao === "oauth";
  const precisaReconectar = situacao === "expirada" || situacao === "revogada";
  return {
    configuracao:
      situacao === "configurada"
        ? { texto: oauth ? "Conectado" : "Configurado", tom: "marca" }
        : situacao === "expirada"
          ? { texto: "Expirado", tom: "atencao" }
          : situacao === "revogada"
            ? { texto: "Autorização desfeita", tom: "atencao" }
            : { texto: oauth ? "Não conectado" : "Não configurado", tom: "atencao" },
    teste: modoTeste === true,
    acaoPrincipal:
      situacao === "nao_configurada"
        ? oauth
          ? { tipo: "conectar", texto: "Conectar" }
          : { tipo: "configurar", texto: "Configurar" }
        : precisaReconectar
          ? { tipo: "reconectar", texto: "Reconectar" }
          : null,
    podeAlternar: situacao !== "nao_configurada",
    recursos: provedor.capacidades.map((capacidade) => ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO[capacidade]),
  };
}
