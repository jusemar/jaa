import type { AgendaDaIdentidade } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Aviso, Cartao, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Espaco } from "@/constants/theme";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { useAreas } from "@/features/navegacao/components/provedor-areas";
import { ativarAgenda, buscarAgenda } from "../lib/api-agenda";

/**
 * A AGENDA dentro do Perfil pessoal (a mesma da Web): só descoberta e acesso — a gestão é a aba Agenda.
 * Independe do Perfil Profissional: nada aqui fala de profissão, empresa ou plano.
 * - sem agenda: "Ativar Agenda" (ativa e já abre a aba, pronta para a primeira atividade);
 * - ativa: "Abrir Agenda"; desativada: "Reativar Agenda".
 */
export function EntradaAgenda() {
  const { abrirArea } = useAreas();
  const { recarregar } = useContextoConta();
  // undefined = carregando; null = sem agenda.
  const [agenda, setAgenda] = useState<AgendaDaIdentidade | null | undefined>(undefined);
  const [erro, setErro] = useState<string | null>(null);
  const [ativando, setAtivando] = useState(false);

  useEffect(() => {
    let ativo = true;
    void buscarAgenda().then((resposta) => ativo && resposta.ok && setAgenda(resposta.dados.agenda));
    return () => {
      ativo = false;
    };
  }, []);

  async function ativar() {
    setAtivando(true);
    setErro(null);
    const resposta = await ativarAgenda();
    setAtivando(false);
    if (!resposta.ok) return setErro(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
    setAgenda(resposta.dados.agenda);
    // A aba Agenda e o "Agendar" dependem do contexto: relido; a aba abre já (sem esperar a releitura).
    void recarregar();
    abrirArea("agenda", (resposta.dados.agenda?.atividades.length ?? 0) === 0 ? { secao: "pronta" } : {});
  }

  return <CartaoEntradaAgenda agenda={agenda} ativando={ativando} erro={erro} aoAtivar={() => void ativar()} aoAbrir={() => abrirArea("agenda")} />;
}

/** O card em si, por estado (sem buscar nada). `agenda` undefined = carregando. */
export function CartaoEntradaAgenda({
  agenda,
  ativando = false,
  erro = null,
  aoAtivar,
  aoAbrir,
}: {
  agenda: AgendaDaIdentidade | null | undefined;
  ativando?: boolean;
  erro?: string | null;
  aoAtivar: () => void;
  aoAbrir: () => void;
}) {
  return (
    <Secao titulo="Agenda">
      <Cartao style={estilos.cartao}>
        {agenda && (
          <View style={estilos.linha}>
            <Texto variante="corpoForte" style={estilos.flex}>
              Sua Agenda
            </Texto>
            <Selo rotulo={agenda.ativa ? "Ativa" : "Desativada"} tom={agenda.ativa ? "marca" : "neutro"} />
          </View>
        )}
        <Texto cor="conteudoSuave">
          {agenda && !agenda.ativa ? "Novos agendamentos não estão disponíveis. Seus compromissos e histórico continuam na Agenda." : "Organize seus horários e receba agendamentos diretamente pelo Jaaa."}
        </Texto>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {agenda === null && <Botao rotulo="Ativar Agenda" compacto carregando={ativando} textoCarregando="Ativando…" onPress={aoAtivar} />}
        {agenda?.ativa === true && <Botao rotulo="Abrir Agenda" aparencia="secundario" compacto onPress={aoAbrir} />}
        {agenda?.ativa === false && (
          <View style={estilos.linha}>
            <Botao rotulo="Reativar Agenda" compacto carregando={ativando} textoCarregando="Reativando…" onPress={aoAtivar} />
            <Botao rotulo="Abrir Agenda" aparencia="discreto" compacto onPress={aoAbrir} />
          </View>
        )}
      </Cartao>
    </Secao>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cartao: { alignItems: "flex-start", gap: Espaco.tres, padding: Espaco.quatro },
  linha: { alignItems: "center", alignSelf: "stretch", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
});
