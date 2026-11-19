import { enderecoPrincipalConfirmado, type EnderecoCliente } from "@jaa/contratos";
import { useEffect, useRef } from "react";
import { listarEnderecos, validarCoberturaEntrega } from "../lib/api-enderecos";

/*
 * (Cópia do hook da Web: mudou lá, muda aqui.)
 * Pedido com ENTREGA começa com o ENDEREÇO PRINCIPAL — só se ele tem ponto confirmado e o SERVIDOR diz
 * que esta empresa entrega ali (a mesma conferência de "Usar este"). Uma tentativa por empresa: se a
 * pessoa escolher outro, trocar ou limpar, nada é reaplicado por cima da escolha dela.
 */
export function useEnderecoPrincipalNoPedido({
  empresaIdentidadeId,
  ativo,
  temEndereco,
  aoPropor,
}: {
  empresaIdentidadeId: string;
  ativo: boolean;
  temEndereco: boolean;
  aoPropor: (endereco: EnderecoCliente) => void;
}) {
  const tentadoPara = useRef<string | null>(null);
  const propor = useRef(aoPropor);
  useEffect(() => {
    propor.current = aoPropor;
  });

  useEffect(() => {
    if (!ativo || temEndereco || tentadoPara.current === empresaIdentidadeId) return;
    tentadoPara.current = empresaIdentidadeId;
    let vivo = true;
    void (async () => {
      const lista = await listarEnderecos();
      if (!vivo || !lista.ok) return;
      const principal = enderecoPrincipalConfirmado(lista.dados.enderecos);
      if (!principal || principal.latitude === null || principal.longitude === null) return;
      const cobertura = await validarCoberturaEntrega(empresaIdentidadeId, { latitude: principal.latitude, longitude: principal.longitude });
      // Escolha feita enquanto esperava (vivo = false) sempre vence a sugestão.
      if (vivo && cobertura.ok && cobertura.dados.atendida) propor.current(principal);
    })();
    return () => {
      vivo = false;
    };
  }, [ativo, temEndereco, empresaIdentidadeId]);
}
