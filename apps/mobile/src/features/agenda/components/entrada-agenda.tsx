import type { AgendaDaIdentidade } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Aviso, Cartao, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Espaco } from "@/constants/theme";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { useAreas } from "@/features/navegacao/components/provedor-areas";
import { ativarAgenda, buscarAgenda, desativarAgenda } from "../lib/api-agenda";
import { TEXTO_DESATIVAR_AGENDA } from "./configuracao-agenda";

/**
 * A AGENDA dentro do Perfil pessoal (a mesma da Web): só descoberta e acesso — a gestão é a aba Agenda.
 * Independe do Perfil Profissional: nada aqui fala de profissão, empresa ou plano.
 * UM controle de estado, no MESMO lugar em que se ativou (pessoa, profissional ou empresa):
 * - sem agenda: "Ativar Agenda" (ativa e já abre a aba, pronta para a primeira atividade);
 * - ativa: "Desativar Agenda" (com confirmação);
 * - desativada: "Reativar Agenda" (a MESMA agenda volta; o card passa a mostrar "Desativar").
 * Existindo a agenda, "Abrir Agenda" fica ao lado, como ação secundária.
 */
export function EntradaAgenda() {
  const { abrirArea } = useAreas();
  const { recarregar } = useContextoConta();
  // undefined = carregando; null = sem agenda.
  const [agenda, setAgenda] = useState<AgendaDaIdentidade | null | undefined>(undefined);
  const [erro, setErro] = useState<string | null>(null);
  const [ativando, setAtivando] = useState(false);
  const [desativando, setDesativando] = useState(false);

  useEffect(() => {
    let ativo = true;
    void buscarAgenda().then((resposta) => ativo && resposta.ok && setAgenda(resposta.dados.agenda));
    return () => {
      ativo = false;
    };
  }, []);

  async function ativar() {
    const primeiraVez = agenda === null;
    setAtivando(true);
    setErro(null);
    const resposta = await ativarAgenda();
    setAtivando(false);
    if (!resposta.ok) return setErro(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
    setAgenda(resposta.dados.agenda);
    // A aba Agenda e o "Agendar" dependem do contexto: relido; a aba abre já (sem esperar a releitura).
    void recarregar();
    // Ativar pela primeira vez já abre a Agenda; REATIVAR fica aqui (o card passa a mostrar "Desativar").
    if (primeiraVez) abrirArea("agenda", (resposta.dados.agenda?.atividades.length ?? 0) === 0 ? { secao: "pronta" } : {});
  }

  async function desativar() {
    setDesativando(true);
    setErro(null);
    const resposta = await desativarAgenda();
    setDesativando(false);
    if (!resposta.ok) return setErro(resposta.status === 0 ? "Sem conexão. Tente de novo." : resposta.mensagem);
    setAgenda(resposta.dados.agenda);
    void recarregar();
  }

  const confirmarDesativar = () =>
    Alert.alert("Desativar Agenda?", TEXTO_DESATIVAR_AGENDA, [
      { text: "Cancelar", style: "cancel" },
      { text: "Desativar Agenda", style: "destructive", onPress: () => void desativar() },
    ]);

  return (
    <CartaoEntradaAgenda agenda={agenda} ativando={ativando} desativando={desativando} erro={erro} aoAtivar={() => void ativar()} aoAbrir={() => abrirArea("agenda")} aoDesativar={confirmarDesativar} />
  );
}

/** O card em si, por estado (sem buscar nada). `agenda` undefined = carregando. */
export function CartaoEntradaAgenda({
  agenda,
  ativando = false,
  desativando = false,
  erro = null,
  aoAtivar,
  aoAbrir,
  aoDesativar,
}: {
  agenda: AgendaDaIdentidade | null | undefined;
  ativando?: boolean;
  desativando?: boolean;
  erro?: string | null;
  aoAtivar: () => void;
  aoAbrir: () => void;
  aoDesativar: () => void;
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
        {agenda && (
          <View style={estilos.linha}>
            {agenda.ativa ? (
              <Botao rotulo="Desativar Agenda" aparencia="secundario" compacto carregando={desativando} textoCarregando="Desativando…" onPress={aoDesativar} />
            ) : (
              <Botao rotulo="Reativar Agenda" compacto carregando={ativando} textoCarregando="Reativando…" onPress={aoAtivar} />
            )}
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
