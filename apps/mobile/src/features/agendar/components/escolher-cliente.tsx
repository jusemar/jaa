import { TERMO_BUSCA_TAMANHO_MINIMO } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco, Raio } from "@/constants/theme";
import { listarContatos, pesquisarNoJaa } from "@/features/contatos/lib/api-contatos";
import { candidatosACliente, type ClienteDoAgendar } from "../lib/fluxo-agendar";

/**
 * O PROFISSIONAL escolhe quem vai agendar — o mesmo da Web: os Contatos dele primeiro e, digitando, a
 * busca do Jaaa. Só pessoas com conta aparecem; o servidor confere de novo na confirmação.
 */
export function EscolherCliente({ euIdentidadeId, aoEscolher }: { euIdentidadeId: string; aoEscolher: (cliente: ClienteDoAgendar) => void }) {
  const [termo, setTermo] = useState("");
  const [lista, setLista] = useState<{ termo: string; clientes: ClienteDoAgendar[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const busca = termo.trim().length >= TERMO_BUSCA_TAMANHO_MINIMO ? termo.trim() : "";

  useEffect(() => {
    let ativo = true;
    // Uma pausa curta enquanto a pessoa digita; sem termo, os Contatos na hora.
    const temporizador = setTimeout(
      () => {
        void (async () => {
          if (!busca) {
            const resposta = await listarContatos();
            if (!ativo) return;
            if (!resposta.ok) return setErro(resposta.mensagem);
            setErro(null);
            setLista({ termo: "", clientes: candidatosACliente(resposta.dados.contatos.map((contato) => contato.identidade), euIdentidadeId) });
            return;
          }
          const resposta = await pesquisarNoJaa(busca);
          if (!ativo) return;
          if (!resposta.ok) return setErro(resposta.mensagem);
          setErro(null);
          setLista({ termo: busca, clientes: candidatosACliente([...resposta.dados.contatos, ...resposta.dados.externos].map((resultado) => resultado.identidade), euIdentidadeId) });
        })();
      },
      busca ? 300 : 0,
    );
    return () => {
      ativo = false;
      clearTimeout(temporizador);
    };
  }, [busca, euIdentidadeId]);

  return (
    <View style={estilos.bloco}>
      <CampoTexto rotulo="Cliente" placeholder="Nome ou @usuario" autoCapitalize="none" autoCorrect={false} value={termo} onChangeText={setTermo} />
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {!erro && (!lista || lista.termo !== busca) && <ActivityIndicator color={Cores.marca} />}
      {!erro && lista && lista.termo === busca && lista.clientes.length === 0 && <Aviso>{busca ? "Ninguém encontrado. O cliente precisa ter conta no Jaaa." : "Seus contatos aparecem aqui. Procure pelo nome ou @usuario."}</Aviso>}
      {!erro &&
        lista &&
        lista.termo === busca &&
        lista.clientes.map((cliente) => (
          <Pressable
            key={cliente.identidadeId}
            accessibilityRole="button"
            accessibilityLabel={`${cliente.nomeExibicao}, @${cliente.nomeUsuario}`}
            onPress={() => aoEscolher(cliente)}
            style={({ pressed }) => [estilos.cliente, pressed && estilos.pressionado]}
          >
            <Texto variante="corpoForte">{cliente.nomeExibicao}</Texto>
            <Texto variante="pequeno" cor="conteudoSuave">
              @{cliente.nomeUsuario}
            </Texto>
          </Pressable>
        ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  bloco: { gap: Espaco.tres },
  cliente: { backgroundColor: Cores.superficie, borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: 2, padding: Espaco.quatro },
  pressionado: { opacity: 0.7 },
});
