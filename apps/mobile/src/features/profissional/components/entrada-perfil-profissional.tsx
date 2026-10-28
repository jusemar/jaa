import type { PerfilProfissionalDoDono } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { Cartao, Secao, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Espaco } from "@/constants/theme";
import { useAreas } from "@/features/navegacao/components/provedor-areas";
import { buscarPerfilProfissional } from "../lib/api-perfil-profissional";
import { ROTULO_SITUACAO, textoPendencias } from "../lib/apresentacao-perfil-profissional";

/**
 * A CAPACIDADE Perfil Profissional dentro do Perfil pessoal (a mesma da Web): só descoberta e acesso.
 * A gestão completa é a aba Profissional — aqui nunca se repete.
 * - sem perfil: o que é e "Ativar perfil profissional" (o fluxo real de criação, na aba Profissional);
 * - incompleto: o que falta, dito pelo servidor, e "Continuar configuração";
 * - ativo ou pausado: um resumo e "Abrir Perfil Profissional".
 */
export function EntradaPerfilProfissional() {
  const { abrirArea } = useAreas();
  // undefined = carregando (ou falhou: a entrada continua útil para abrir e tentar de novo lá dentro).
  const [perfil, setPerfil] = useState<PerfilProfissionalDoDono | null | undefined>(undefined);

  useEffect(() => {
    let ativo = true;
    void buscarPerfilProfissional().then((resposta) => ativo && resposta.ok && setPerfil(resposta.dados.perfil));
    return () => {
      ativo = false;
    };
  }, []);

  const abrir = () => abrirArea("profissional");
  const pendencias = perfil ? textoPendencias(perfil.pendencias) : null;

  return (
    <Secao titulo="Perfil Profissional">
      <Cartao style={estilos.cartao}>
        {perfil ? (
          <>
            <View style={estilos.linha}>
              <Texto variante="corpoForte" style={estilos.flex}>
                {perfil.atividades.map((atividade) => atividade.nome).join(", ") || "Sem atividades"}
              </Texto>
              <Selo rotulo={ROTULO_SITUACAO[perfil.situacao]} tom={perfil.situacao === "ativo" ? "marca" : perfil.situacao === "incompleto" ? "atencao" : "neutro"} />
            </View>
            {perfil.situacao === "incompleto" ? (
              <Texto cor="conteudoSuave">
                A configuração ainda não está completa. {pendencias && <Texto cor="aviso">{pendencias}</Texto>}
              </Texto>
            ) : (
              <Texto cor="conteudoSuave">{perfil.situacao === "ativo" ? "Clientes já podem encontrar você no Jaaa." : "Seu perfil está pausado: ninguém encontra você até reativar."}</Texto>
            )}
            <Botao rotulo={perfil.situacao === "incompleto" ? "Continuar configuração" : "Abrir Perfil Profissional"} aparencia={perfil.situacao === "incompleto" ? "principal" : "secundario"} compacto onPress={abrir} />
          </>
        ) : perfil === null ? (
          <>
            <Texto cor="conteudoSuave">Ofereça seus serviços e permita que outras pessoas encontrem você no Jaaa.</Texto>
            <Botao rotulo="Ativar perfil profissional" compacto onPress={abrir} />
          </>
        ) : (
          <Botao rotulo="Abrir Perfil Profissional" aparencia="secundario" compacto onPress={abrir} />
        )}
      </Cartao>
    </Secao>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  cartao: { alignItems: "flex-start", gap: Espaco.tres, padding: Espaco.quatro },
  linha: { alignItems: "center", alignSelf: "stretch", flexDirection: "row", gap: Espaco.dois },
});
