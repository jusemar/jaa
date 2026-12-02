import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useState } from "react";
import { PREFERENCIAS_SERVICOS_PADRAO, gravarPreferenciasServicos, lerPreferenciasServicos, type PreferenciasServicos } from "../lib/preferencias-servicos";

/**
 * Preferências da tela de Serviços NESTE aparelho (regras em `lib/preferencias-servicos.ts`, as mesmas da Web),
 * no SecureStore — o armazenamento local que o app já usa para conveniências como a última escolha de local da
 * busca. A chave já vem por conta + identidade atuante. Sem chave ou sem armazenamento: tudo aberto, só nesta visita.
 * `prontas` = já tentou ler (a lista espera esse instante para não abrir e logo fechar).
 */
export function usePreferenciasServicos(chave: string | null, gruposExistentes: readonly string[]) {
  const [preferencias, setPreferencias] = useState<PreferenciasServicos>(PREFERENCIAS_SERVICOS_PADRAO);
  const [prontas, setProntas] = useState(chave === null);

  useEffect(() => {
    if (!chave) return;
    let ativo = true;
    SecureStore.getItemAsync(chave)
      .then((texto) => ativo && setPreferencias(lerPreferenciasServicos(texto)))
      .catch(() => undefined)
      .finally(() => ativo && setProntas(true));
    return () => {
      ativo = false;
    };
  }, [chave]);

  const existentes = gruposExistentes.join(",");
  const guardar = useCallback(
    (nova: PreferenciasServicos) => {
      setPreferencias(nova);
      if (chave) void SecureStore.setItemAsync(chave, gravarPreferenciasServicos(nova, existentes.split(","))).catch(() => undefined);
    },
    [chave, existentes],
  );

  return { preferencias, prontas, guardar };
}
