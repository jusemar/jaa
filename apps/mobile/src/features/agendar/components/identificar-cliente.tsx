import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";
import { lerClienteExterno, mascararTelefone } from "../lib/agendar-cliente";
import type { ClienteDoAgendar } from "../lib/fluxo-agendar";
import { EscolherCliente } from "./escolher-cliente";

export type ClienteExternoEscolhido = { nome: string; telefone: string | null };

/**
 * IDENTIFICAR CLIENTE (como na Web): alguém COM conta no Jaaa (Contatos e busca de sempre) OU SEM conta — só nome
 * (obrigatório) e telefone (opcional), sem criar conta, identidade ou cadastro. Sem conta, `aoEscolher` recebe o
 * nome como `nomeExibicao` (identidade vazia) e os dados em `externo`: quem confirma manda `clienteExterno`.
 */
export function IdentificarCliente({ euIdentidadeId, aoEscolher }: { euIdentidadeId: string; aoEscolher: (cliente: ClienteDoAgendar, externo: ClienteExternoEscolhido | null) => void }) {
  const [modo, setModo] = useState<"conta" | "externo">("conta");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [tocado, setTocado] = useState(false);
  const leitura = lerClienteExterno(nome, telefone);

  function continuar() {
    setTocado(true);
    if (!leitura.ok) return;
    aoEscolher({ identidadeId: "", nomeExibicao: leitura.cliente.nome, nomeUsuario: "" }, leitura.cliente);
  }

  const opcao = (valor: "conta" | "externo", rotulo: string, icone: "perfil" | "cliente") => (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: modo === valor }} onPress={() => setModo(valor)} style={[estilos.opcao, modo === valor && estilos.opcaoAtiva]}>
      <Icone nome={icone} tamanho={20} cor={modo === valor ? "marcaForte" : "conteudoSuave"} />
      <Texto variante="corpoForte" style={estilos.flex}>
        {rotulo}
      </Texto>
    </Pressable>
  );

  return (
    <View style={estilos.bloco}>
      <Texto variante="subtitulo">Identificar cliente</Texto>
      <View accessibilityRole="radiogroup" style={estilos.bloco}>
        {opcao("conta", "Cliente cadastrado no Jaaa", "perfil")}
        {opcao("externo", "Cliente sem conta no Jaaa", "cliente")}
      </View>
      {modo === "conta" ? (
        <EscolherCliente euIdentidadeId={euIdentidadeId} aoEscolher={(cliente) => aoEscolher(cliente, null)} />
      ) : (
        <View style={estilos.bloco}>
          <CampoTexto rotulo="Nome do cliente *" value={nome} maxLength={80} onChangeText={setNome} onBlur={() => setTocado(true)} erro={tocado && !leitura.ok ? (leitura.erros.nome ?? null) : null} />
          <CampoTexto
            rotulo="Telefone (opcional)"
            keyboardType="phone-pad"
            placeholder="(00) 00000-0000"
            value={telefone}
            onChangeText={(valor) => setTelefone(mascararTelefone(valor))}
            erro={tocado && !leitura.ok ? (leitura.erros.telefone ?? null) : null}
          />
          <Texto variante="pequeno" cor="conteudoSuave">
            Não é necessário criar uma conta no Jaaa.
          </Texto>
          <Botao rotulo="Continuar" onPress={continuar} />
        </View>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  bloco: { gap: Espaco.tres },
  flex: { flex: 1 },
  opcao: { alignItems: "center", backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.bloco, borderWidth: 1, flexDirection: "row", gap: Espaco.dois, minHeight: 48, paddingHorizontal: Espaco.tres },
  opcaoAtiva: { borderColor: Cores.marca },
});
