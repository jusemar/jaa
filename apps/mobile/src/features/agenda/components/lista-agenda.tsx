import { POR_PAGINA_PADRAO_AGENDAMENTOS, rotuloData, type ListaAgendamentosPaginada } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Aviso } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { Cores, Espaco } from "@/constants/theme";
import { Detalhe } from "@/features/agendamentos/components/area-agendamentos";
import { listarAgendamentosPaginados } from "@/features/agendamentos/lib/api-agendamentos";
import { listarAgendamentosUnificados } from "@/features/equipe/lib/api-equipe";
import { useAgendaAtualizada } from "../hooks/use-agenda-atualizada";
import { agruparPorDia, paginaValida } from "../lib/apresentacao-agenda";
import { LinhaAgendamento, PaginacaoAgenda, VazioAgenda } from "./visual-agenda";

/**
 * LISTA DA AGENDA no app (Próximos ou Histórico) — a mesma da Web: paginada DE VERDADE no servidor, do
 * mais tarde/recente ao mais cedo/antigo (o id desempata), agrupada por dia na mesma ordem. Itens por
 * página 10/20/50 (padrão 10); mudar volta à página 1; página que deixou de existir vai para a última.
 * Tocar num agendamento abre o detalhe (histórico e ações do servidor) no próprio cartão, como no dia.
 */
export function ListaAgenda({ situacao, empresaId }: { situacao: "proximos" | "anteriores"; empresaId?: string }) {
  const [porPagina, setPorPagina] = useState<number>(POR_PAGINA_PADRAO_AGENDAMENTOS);
  const [pagina, setPagina] = useState(0);
  const [lista, setLista] = useState<ListaAgendamentosPaginada | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const chave = `${situacao}|${porPagina}|${pagina}|${versao}`;
  const [lidaPara, setLidaPara] = useState<string | null>(null);
  // Mudou do outro lado (chegada, conclusão, cancelamento): relê a página aberta, sem puxar para atualizar.
  useAgendaAtualizada(() => setVersao((atual) => atual + 1));

  useEffect(() => {
    let ativo = true;
    // Empresa com equipe: a lista UNIFICADA (profissionais pela empresa + diretos da agenda dela).
    const buscar = empresaId ? listarAgendamentosUnificados(empresaId, situacao, pagina, porPagina, "desc") : listarAgendamentosPaginados("profissional", situacao, pagina, porPagina, "desc");
    void buscar.then((resposta) => {
      if (!ativo) return;
      if (!resposta.ok) {
        setErro(resposta.mensagem);
        return;
      }
      const { totalPaginas } = resposta.dados;
      if (totalPaginas > 0 && pagina > totalPaginas - 1) {
        setPagina(paginaValida(pagina, totalPaginas));
        return;
      }
      setErro(null);
      setLista(resposta.dados);
      setLidaPara(chave);
    });
    return () => {
      ativo = false;
    };
  }, [situacao, pagina, porPagina, chave, empresaId]);

  const carregando = lidaPara !== chave;

  return (
    <View style={estilos.lista}>
      {erro && (
        <Pressable accessibilityRole="button" onPress={() => setVersao((atual) => atual + 1)}>
          <Aviso tom="erro">{`${erro} Tocar para tentar de novo.`}</Aviso>
        </Pressable>
      )}
      {!erro && carregando && !lista && <ActivityIndicator color={Cores.marca} />}
      {lista && lista.total === 0 && (
        <VazioAgenda
          titulo={situacao === "proximos" ? "Nenhum compromisso futuro" : "Nada por aqui ainda"}
          texto={situacao === "proximos" ? "Quando um cliente marcar, o horário aparece aqui." : "Atendimentos passados, cancelados ou concluídos aparecem aqui."}
        />
      )}
      {lista &&
        lista.itens.length > 0 &&
        agruparPorDia(lista.itens).map((grupo) => (
          <View key={`${grupo.data}-${grupo.itens[0]?.id}`} style={[estilos.grupo, carregando && estilos.carregando]}>
            <Texto variante="pequenoForte" cor="conteudoSuave" accessibilityRole="header">
              {rotuloData(grupo.data).charAt(0).toUpperCase() + rotuloData(grupo.data).slice(1)}
            </Texto>
            {grupo.itens.map((agendamento) => (
              <LinhaAgendamento key={agendamento.id} agendamento={agendamento} aberto={abertoId === agendamento.id} aoTocar={() => setAbertoId(abertoId === agendamento.id ? null : agendamento.id)}>
                {/* Cada item abre pela porta de QUEM O ADMINISTRA: empresa (vínculo) ou dona da agenda. */}
                <Detalhe papel={agendamento.papel} agendamentoId={agendamento.id} aoMudar={() => setVersao((atual) => atual + 1)} />
              </LinhaAgendamento>
            ))}
          </View>
        ))}
      {lista && lista.total > 0 && (
        <PaginacaoAgenda
          pagina={lista.pagina}
          totalPaginas={lista.totalPaginas}
          total={lista.total}
          porPagina={lista.porPagina}
          quantosNaPagina={lista.itens.length}
          aoMudarPagina={(nova) => {
            setAbertoId(null);
            setPagina(nova);
          }}
          aoMudarPorPagina={(novo) => {
            setAbertoId(null);
            setPorPagina(novo);
            setPagina(0);
          }}
        />
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  lista: { gap: Espaco.cinco },
  grupo: { gap: Espaco.tres },
  carregando: { opacity: 0.6 },
});
