"use client";

import type { ModalidadePedido } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { obterModalidades } from "@/features/catalogo/lib/api-catalogo";
import { modalidadeVigente } from "../lib/modalidade-checkout";

/*
 * COMO RECEBER o pedido desta empresa: as modalidades que o SERVIDOR diz que ela oferece e a escolha
 * da pessoa. Uma só = já escolhida; duas = a pessoa escolhe. Lidas quando o carrinho existe (e de novo
 * ao trocar de empresa); a criação do pedido confere outra vez no servidor.
 */
export function useModalidadePedido(identidadeEmpresaId: string | null): {
  modalidades: ModalidadePedido[] | null;
  modalidade: ModalidadePedido | null;
  escolher: (modalidade: ModalidadePedido) => void;
  atualizar: () => void;
} {
  const [lidas, setLidas] = useState<{ identidadeId: string; modalidades: ModalidadePedido[] } | null>(null);
  const [escolhida, setEscolhida] = useState<ModalidadePedido | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!identidadeEmpresaId) return;
    let ativo = true;
    void obterModalidades(identidadeEmpresaId).then((resultado) => {
      if (ativo && resultado.ok) setLidas({ identidadeId: identidadeEmpresaId, modalidades: resultado.dados.modalidades });
    });
    return () => {
      ativo = false;
    };
  }, [identidadeEmpresaId, versao]);

  // As de OUTRA empresa nunca valem para esta.
  const modalidades = lidas && lidas.identidadeId === identidadeEmpresaId ? lidas.modalidades : null;
  return { modalidades, modalidade: modalidadeVigente(modalidades, escolhida), escolher: setEscolhida, atualizar: () => setVersao((atual) => atual + 1) };
}
