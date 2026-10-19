import type { CategoriaPush } from "@jaa/contratos";
import { StyleSheet, Switch, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Icone } from "@/components/ui/icone";
import { Aviso, Carregando, Cartao, Secao } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";
import { useSomDosAvisos } from "../hooks/use-som-dos-avisos";
import { abrirConfiguracoesDoCanal } from "../lib/registro-push";
import { CHAVE_DE_SOM, alertaDoSistema, canalEmUso } from "../lib/regras-push";
import { usePush } from "./provedor-push";

/**
 * "Ativar avisos no celular" — oferecido onde faz sentido (Conversas, Agenda), nunca na abertura do app
 * sem contexto. "Agora não" encerra a oferta; o Perfil continua tendo o caminho para ativar.
 */
export function CartaoAvisosNoCelular() {
  const { oferta, ativar, abrirConfiguracoes, dispensar } = usePush();
  if (oferta === "nenhuma") return null;
  const pedir = oferta === "pedir";
  return (
    <Cartao accessibilityLabel="Avisos no celular" style={estilos.cartao}>
      <View style={estilos.linha}>
        <Icone nome="sino" tamanho={20} cor="marca" />
        <View style={estilos.texto}>
          <Texto variante="corpoMedio">{pedir ? "Ativar avisos no celular" : "Avisos do Jaaa desligados"}</Texto>
          <Texto variante="pequeno" cor="conteudoSuave">
            {pedir ? "Saiba de mensagens e agendamentos mesmo com o Jaaa fechado." : "Para receber mensagens e agendamentos com o Jaaa fechado, permita as notificações nas configurações do Android."}
          </Texto>
        </View>
      </View>
      <View style={estilos.acoes}>
        <Botao rotulo={pedir ? "Ativar" : "Abrir configurações"} compacto onPress={() => (pedir ? void ativar() : abrirConfiguracoes())} />
        <Botao rotulo="Agora não" aparencia="discreto" compacto onPress={dispensar} />
      </View>
    </Cartao>
  );
}

/** No Perfil: a situação dos avisos e o caminho para mudar — sempre disponível, mesmo depois de "Agora não". */
export function SecaoAvisosNoCelular() {
  const { permissao, ativar, abrirConfiguracoes } = usePush();
  if (!permissao) return null;
  const ativos = permissao.status === "granted";
  return (
    <Secao titulo="Avisos no celular" descricao="Mensagens e agendamentos chegam mesmo com o Jaaa fechado. O que aparece é decidido por você no Android.">
      <Cartao style={estilos.cartao}>
        <Texto>{ativos ? "Ativados neste aparelho." : "Desligados neste aparelho."}</Texto>
        <View style={estilos.acoes}>
          {!ativos && permissao.podePerguntar ? (
            <Botao rotulo="Ativar avisos" compacto onPress={() => void ativar()} />
          ) : (
            <Botao rotulo="Configurar no Android" aparencia="secundario" compacto onPress={abrirConfiguracoes} />
          )}
        </View>
      </Cartao>
      <SomDosAvisos />
    </Secao>
  );
}

const ROTULO_SOM: Record<CategoriaPush, { titulo: string; detalhe: string }> = {
  mensagens: { titulo: "Mensagens", detalhe: "Tocar som quando chegar uma mensagem." },
  agendamentos: { titulo: "Agendamentos", detalhe: "Tocar som em agendamentos e lembretes." },
};

/**
 * Som por categoria: a escolha é da conta (servidor) e vale em todos os aparelhos. Quando o Android
 * contradiz o Jaaa (canal silenciado ou bloqueado lá), a tela conta e leva às configurações — nunca
 * tenta desfazer o que a pessoa escolheu no sistema.
 */
function SomDosAvisos() {
  const { preferencias, carregando, erro, canais, mudar, tentarDeNovo } = useSomDosAvisos();
  return (
    <Cartao accessibilityLabel="Som dos avisos" style={estilos.cartao}>
      <Texto variante="corpoForte">Som</Texto>
      {!preferencias && carregando && <Carregando />}
      {!preferencias && !carregando && (
        <View style={estilos.acoes}>
          <Botao rotulo="Tentar de novo" aparencia="secundario" compacto onPress={tentarDeNovo} />
        </View>
      )}
      {preferencias &&
        (["mensagens", "agendamentos"] as const).map((categoria) => {
          const ligado = preferencias[CHAVE_DE_SOM[categoria]];
          const alerta = alertaDoSistema(ligado, canais[categoria] ?? null);
          const { titulo, detalhe } = ROTULO_SOM[categoria];
          return (
            <View key={categoria} style={estilos.categoria}>
              <View style={estilos.linhaSom}>
                <Switch
                  value={ligado}
                  onValueChange={(valor) => void mudar(categoria, valor)}
                  trackColor={{ true: Cores.marca, false: Cores.borda }}
                  thumbColor={Cores.superficie}
                  accessibilityLabel={`Som de ${titulo.toLowerCase()}`}
                />
                <View style={estilos.texto}>
                  <Texto variante="corpoMedio">{titulo}</Texto>
                  <Texto variante="pequeno" cor="conteudoSuave">
                    {ligado ? detalhe : "Sem som: o aviso chega em silêncio."}
                  </Texto>
                </View>
              </View>
              {alerta !== "nenhum" && (
                <View style={estilos.alerta}>
                  <Aviso tom="atencao">
                    {alerta === "bloqueado"
                      ? `As notificações de ${titulo.toLowerCase()} estão bloqueadas no Android deste aparelho.`
                      : `O Android está com o som de ${titulo.toLowerCase()} desligado neste aparelho, então não toca.`}
                  </Aviso>
                  <View style={estilos.acoes}>
                    <Botao rotulo="Ajustar no Android" aparencia="secundario" compacto onPress={() => void abrirConfiguracoesDoCanal(canalEmUso(categoria, preferencias))} />
                  </View>
                </View>
              )}
            </View>
          );
        })}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <Texto variante="pequeno" cor="conteudoSuave">
        Vale para os avisos com o Jaaa fechado ou em segundo plano, em todos os seus aparelhos. O Android vem antes: se ele silenciar o Jaaa (nas configurações, no modo silencioso ou no Não perturbe), não toca.
      </Texto>
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  cartao: { gap: Espaco.tres, padding: Espaco.quatro },
  linha: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.tres },
  texto: { flex: 1, gap: Espaco.um, minWidth: 0 },
  acoes: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  categoria: { gap: Espaco.dois },
  linhaSom: { alignItems: "flex-start", backgroundColor: Cores.superficieSuave, borderRadius: Raio.bloco, flexDirection: "row", gap: Espaco.tres, padding: Espaco.tres },
  alerta: { gap: Espaco.dois },
});
