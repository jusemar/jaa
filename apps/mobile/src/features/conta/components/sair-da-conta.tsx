import { Botao } from "@/components/ui/botao";
import { Secao } from "@/components/ui/superficies";
import { useSairDaConta } from "../hooks/use-sair-da-conta";

/**
 * "Sair da conta" no fim do Perfil (o lugar de conta/configurações no celular), fora do cabeçalho. É da
 * CONTA: vale para pessoa e empresas, por isso aparece no Perfil de qualquer identidade. A confirmação e
 * o encerramento (rastreamento, push, sessão) são os do `useSairDaConta`, sem mudança.
 */
export function SairDaConta() {
  const { saindo, sair } = useSairDaConta();
  return (
    <Secao titulo="Sair" descricao="Encerra a sessão neste aparelho, para a sua pessoa e as empresas que você opera.">
      <Botao aparencia="perigo" rotulo={saindo ? "Saindo…" : "Sair da conta"} accessibilityLabel="Sair da conta" disabled={saindo} onPress={sair} />
    </Secao>
  );
}
