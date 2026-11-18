import type { CategoriaPush, PreferenciasPush } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { buscarPreferenciasPush, salvarPreferenciasPush } from "../lib/api-preferencias-push";
import { lerEstadoCanal } from "../lib/registro-push";
import { CHAVE_DE_SOM, canalEmUso, comSom, type EstadoCanal } from "../lib/regras-push";

const CATEGORIAS: readonly CategoriaPush[] = ["mensagens", "agendamentos"];

/**
 * Som dos avisos no Perfil: a escolha vem do SERVIDOR (é da conta) e o estado dos canais vem do ANDROID,
 * relido ao voltar das configurações — o que a pessoa mudou lá aparece aqui, nunca é desfeito.
 */
export function useSomDosAvisos() {
  const [preferencias, setPreferencias] = useState<PreferenciasPush | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [canais, setCanais] = useState<Partial<Record<CategoriaPush, EstadoCanal | null>>>({});
  // A última escolha confirmada pela API: é para ela que a tela volta se a gravação falhar.
  const confirmadas = useRef<PreferenciasPush | null>(null);

  // Cada "Tentar de novo" é uma nova leitura (o efeito roda de novo).
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    void (async () => {
      const resposta = await buscarPreferenciasPush();
      setCarregando(false);
      if (!resposta.ok) return setErro("Não foi possível carregar o som dos avisos.");
      setErro(null);
      confirmadas.current = resposta.dados;
      setPreferencias(resposta.dados);
    })();
  }, [tentativa]);

  const tentarDeNovo = useCallback(() => {
    setCarregando(true);
    setTentativa((atual) => atual + 1);
  }, []);

  useEffect(() => {
    if (!preferencias) return;
    const lerCanais = async () => {
      const estados = await Promise.all(CATEGORIAS.map(async (categoria) => [categoria, await lerEstadoCanal(canalEmUso(categoria, preferencias))] as const));
      setCanais(Object.fromEntries(estados));
    };
    void lerCanais();
    // Voltou das configurações do Android: o canal pode ter mudado lá.
    const estado = AppState.addEventListener("change", (situacao) => {
      if (situacao === "active") void lerCanais();
    });
    return () => estado.remove();
  }, [preferencias]);

  const mudar = useCallback(async (categoria: CategoriaPush, valor: boolean) => {
    if (!confirmadas.current) return;
    setErro(null);
    setPreferencias((atuais) => (atuais ? comSom(atuais, categoria, valor) : atuais));
    const resposta = await salvarPreferenciasPush({ [CHAVE_DE_SOM[categoria]]: valor });
    if (resposta.ok) {
      confirmadas.current = resposta.dados;
      setPreferencias(resposta.dados);
    } else {
      setPreferencias(confirmadas.current);
      setErro("Não foi possível salvar. Tente de novo.");
    }
  }, []);

  return { preferencias, carregando, erro, canais, mudar, tentarDeNovo };
}
