import { formatarEnderecoResumido, type Coordenadas, type EnderecoCliente } from "@jaa/contratos";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Espaco } from "@/constants/theme";
import { CENTRO_PADRAO } from "../lib/mapa-ponto";
import { MapaPonto } from "./mapa-ponto";
import { MapaPontoMapbox, useMapboxDoMapaDePonto } from "./mapa-ponto-mapbox";

/*
 * PONTO de um endereço PESSOAL, fora do pedido (Perfil → Meus endereços). Sem empresa não há cobertura
 * a validar — no carrinho isso continua com ConfirmarPontoEntrega. O ponto só existe a partir de algo
 * real (ponto já confirmado, palpite da geocodificação ou o toque/arraste da pessoa); o CENTRO_PADRAO só
 * abre o mapa. Mapbox nativo quando o binário e o token permitem; senão, o mapa de blocos de sempre.
 */
export function ConfirmarPontoDoEndereco({
  endereco,
  sugestao,
  enviando,
  erro,
  aoConfirmar,
  aoCancelar,
}: {
  endereco: Pick<EnderecoCliente, "apelido" | "logradouro" | "numero" | "complemento" | "bairro" | "cidade" | "uf">;
  sugestao: Coordenadas | null;
  enviando: boolean;
  erro: string | null;
  aoConfirmar: (coordenadas: Coordenadas) => void;
  aoCancelar: () => void;
}) {
  const mapbox = useMapboxDoMapaDePonto();
  const [centro] = useState<Coordenadas>(sugestao ?? CENTRO_PADRAO);
  const [ponto, setPonto] = useState<Coordenadas | null>(sugestao);
  const moverCentro = useCallback((novo: Coordenadas) => setPonto(novo), []);

  return (
    <View accessibilityLabel="Confirmar ponto do endereço" style={estilos.etapa}>
      <Texto variante="corpoForte">Confirme onde fica este endereço</Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        {endereco.apelido ? `${endereco.apelido} · ` : ""}
        {formatarEnderecoResumido(endereco)} — {endereco.bairro}, {endereco.cidade}/{endereco.uf}
      </Texto>
      <Texto variante="pequeno" cor="conteudoSuave">
        {mapbox ? "Toque no local exato ou arraste o marcador até a porta." : "Arraste o mapa até o marcador ficar no local exato."} O endereço digitado não muda.
      </Texto>

      {mapbox ? <MapaPontoMapbox mapbox={mapbox} centro={centro} ponto={ponto} aoMoverPonto={setPonto} /> : <MapaPonto centro={centro} aoMover={moverCentro} />}

      {!ponto && (
        <Texto variante="pequeno" cor="aviso">
          Marque o local exato no mapa para liberar a confirmação.
        </Texto>
      )}
      {erro && <Aviso tom="erro">{erro}</Aviso>}

      <View style={estilos.acoes}>
        <View style={estilos.principal}>
          <Botao rotulo="Confirmar ponto" larguraTotal carregando={enviando} textoCarregando="Salvando…" disabled={!ponto} onPress={() => ponto && aoConfirmar(ponto)} />
        </View>
        <Botao rotulo="Voltar" aparencia="secundario" disabled={enviando} onPress={aoCancelar} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  etapa: { gap: Espaco.dois },
  acoes: { alignItems: "center", flexDirection: "row", gap: Espaco.dois },
  principal: { flex: 1 },
});
