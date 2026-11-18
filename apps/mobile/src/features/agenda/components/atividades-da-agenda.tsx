import { LIMITES_ATIVIDADES_AGENDA, nomeAtividadeAgendaSchema, type AtividadeDaAgenda } from "@jaa/contratos";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Cartao, EstadoVazio, Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Espaco } from "@/constants/theme";
import { EditorHorarios } from "@/features/profissional/components/etapa-atividades";
import type { PropsAgenda } from "@/features/profissional/components/etapa-agenda";
import { LinhaInterruptor } from "@/features/profissional/components/pecas";
import { ServicosOferecidos } from "@/features/profissional/components/servicos-oferecidos";
import { OPERACOES_DA_AGENDA, criarAtividade, editarAtividade, removerAtividade } from "../lib/api-agenda";

/**
 * ATIVIDADES DA AGENDA no app — as mesmas regras da Web:
 * - LIVRES ("Aulas particulares"): nome próprio, criadas aqui, sem profissão nem catálogo;
 * - do PERFIL PROFISSIONAL (catálogo): selo discreto; aqui não se renomeia nem se remove, mas horários,
 *   serviços e "Permitir agendamento" se ajustam daqui também.
 * Horários e serviços são as MESMAS telas do Perfil Profissional, gravando pela porta da agenda.
 */
export function AtividadesDaAgenda({ agenda, aplicar, pendente, recemAtivada = false }: PropsAgenda & { recemAtivada?: boolean }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const atividades = agenda.atividades;
  const noLimite = atividades.filter((atividade) => atividade.origem === "livre").length >= LIMITES_ATIVIDADES_AGENDA.maximoLivres;

  async function criar(nome: string) {
    const antes = new Set(atividades.map((atividade) => atividade.id));
    const nova = await aplicar(criarAtividade(nome), { sucesso: "Atividade criada", chave: "atividade-criar" });
    if (!nova) return;
    // Criada: abre para configurar (horários e serviços).
    setCriando(false);
    setAberta(nova.atividades.find((atividade) => !antes.has(atividade.id))?.id ?? null);
  }

  const formulario = <NovaAtividade pendente={pendente} aoCriar={(nome) => void criar(nome)} aoCancelar={() => setCriando(false)} />;

  if (atividades.length === 0) {
    if (criando) return formulario;
    return (
      <EstadoVazio
        titulo={recemAtivada ? "Sua Agenda está pronta" : "Crie sua primeira atividade"}
        descricao={recemAtivada ? "Crie sua primeira atividade para começar a receber agendamentos." : "Defina o que você oferece, os horários e os serviços disponíveis."}
        acao={<Botao rotulo="Criar atividade" centralizado onPress={() => setCriando(true)} />}
      />
    );
  }

  return (
    <View style={estilos.lista}>
      <Texto cor="conteudoSuave">O que você oferece na agenda: horários, serviços e se recebe agendamentos.</Texto>
      {!criando && !noLimite && <Botao rotulo="+ Nova atividade" aparencia="secundario" compacto onPress={() => setCriando(true)} />}
      {criando && formulario}
      {noLimite && <Texto cor="conteudoSuave">Você chegou ao máximo de {LIMITES_ATIVIDADES_AGENDA.maximoLivres} atividades próprias.</Texto>}
      {atividades.map((atividade) => (
        <Cartao key={atividade.id} style={estilos.cartao}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: aberta === atividade.id }}
            accessibilityLabel={`${atividade.nome}${atividade.origem === "catalogo" ? ", do Perfil profissional" : ""}`}
            onPress={() => setAberta(aberta === atividade.id ? null : atividade.id)}
            style={estilos.cabecalho}
          >
            <View style={estilos.flex}>
              <View style={estilos.linha}>
                <Texto variante="corpoForte">{atividade.nome}</Texto>
                {atividade.origem === "catalogo" && <Selo rotulo="Perfil profissional" />}
              </View>
              <Texto variante="pequeno" cor="conteudoSuave">
                {resumoDaAtividade(atividade)}
              </Texto>
            </View>
            <Icone nome={aberta === atividade.id ? "recolher" : "expandir"} tamanho={18} cor="conteudoSuave" />
          </Pressable>
          {aberta === atividade.id && <EdicaoAtividade atividade={atividade} aplicar={aplicar} pendente={pendente} />}
        </Cartao>
      ))}
    </View>
  );
}

export function resumoDaAtividade(atividade: AtividadeDaAgenda): string {
  const ativos = atividade.servicosOferecidos.filter((servico) => servico.ativo).length;
  return [atividade.permiteAgendamento ? "Recebendo agendamentos" : "Agendamento desligado", ativos === 1 ? "1 serviço" : `${ativos} serviços`, ...(atividade.periodos.length === 0 ? ["defina os horários"] : [])].join(" · ");
}

function NovaAtividade({ pendente, aoCriar, aoCancelar }: { pendente: string | null; aoCriar: (nome: string) => void; aoCancelar: () => void }) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  function enviar() {
    const lido = nomeAtividadeAgendaSchema.safeParse(nome);
    if (!lido.success) return setErro(lido.error.issues[0]?.message ?? "Nome inválido.");
    aoCriar(lido.data);
  }
  return (
    <Cartao style={estilos.cartaoInterno}>
      <CampoTexto
        rotulo="Nome da atividade"
        placeholder="Ex.: Aulas particulares, Consultoria, Mentoria"
        maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
        value={nome}
        erro={erro}
        onChangeText={(valor) => {
          setNome(valor);
          setErro(null);
        }}
        onSubmitEditing={enviar}
      />
      <View style={estilos.linha}>
        <Botao rotulo="Criar atividade" compacto carregando={pendente === "atividade-criar"} textoCarregando="Criando…" disabled={pendente !== null} onPress={enviar} />
        <Botao rotulo="Cancelar" aparencia="discreto" compacto onPress={aoCancelar} />
      </View>
    </Cartao>
  );
}

/** Atividade aberta: renomear e remover SÓ se for livre; agendamento, horários e serviços em todas. */
export function EdicaoAtividade({ atividade, aplicar, pendente }: Omit<PropsAgenda, "agenda"> & { atividade: AtividadeDaAgenda }) {
  const livre = atividade.origem === "livre";
  const [nome, setNome] = useState(atividade.nome);
  const [erroNome, setErroNome] = useState<string | null>(null);

  function renomear() {
    const lido = nomeAtividadeAgendaSchema.safeParse(nome);
    if (!lido.success) return setErroNome(lido.error.issues[0]?.message ?? "Nome inválido.");
    void aplicar(editarAtividade(atividade.id, { nome: lido.data }), { sucesso: "Atividade renomeada", chave: `atividade-nome-${atividade.id}` });
  }

  function remover() {
    Alert.alert(`Remover ${atividade.nome}?`, "Saem juntos os serviços e os horários desta atividade. Atividade com agendamentos não pode ser removida.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Remover", style: "destructive", onPress: () => void aplicar(removerAtividade(atividade.id), { sucesso: `${atividade.nome} removida`, chave: `atividade-remover-${atividade.id}` }) },
    ]);
  }

  return (
    <View style={estilos.edicao}>
      {livre ? (
        <View style={estilos.bloco}>
          <CampoTexto
            rotulo="Nome da atividade"
            maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
            value={nome}
            erro={erroNome}
            onChangeText={(valor) => {
              setNome(valor);
              setErroNome(null);
            }}
          />
          {nome.trim() !== atividade.nome && <Botao rotulo="Salvar nome" aparencia="secundario" compacto carregando={pendente === `atividade-nome-${atividade.id}`} disabled={pendente !== null} onPress={renomear} />}
        </View>
      ) : (
        <Texto cor="conteudoSuave">O nome e as especialidades desta atividade são do seu Perfil Profissional. Horários, serviços e agendamento você ajusta aqui.</Texto>
      )}
      <LinhaInterruptor
        rotulo="Permitir agendamento"
        descricao="Clientes podem marcar horário nesta atividade pelo Jaaa, dentro dos horários dela."
        ligado={atividade.permiteAgendamento}
        desabilitado={pendente !== null}
        aoMudar={(ligado) => void aplicar(editarAtividade(atividade.id, { permiteAgendamento: ligado }), { sucesso: ligado ? "Agendamento ativado" : "Agendamento desativado", chave: `agendamento-${atividade.id}` })}
      />
      {atividade.periodos.length === 0 && <Texto cor="aviso">Ainda sem horários: defina quando você atende para a agenda oferecer horários.</Texto>}
      <EditorHorarios key={JSON.stringify(atividade.periodos)} atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DA_AGENDA} pendente={pendente} aoMudarPendencia={() => undefined} />
      <ServicosOferecidos atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DA_AGENDA} pendente={pendente} aoMudarPendencia={() => undefined} />
      {livre && <Botao rotulo="Remover atividade" aparencia="discreto" compacto disabled={pendente !== null} onPress={remover} />}
    </View>
  );
}

const estilos = StyleSheet.create({
  lista: { gap: Espaco.tres },
  cartao: { padding: 0 },
  cartaoInterno: { gap: Espaco.tres, padding: Espaco.quatro },
  cabecalho: { alignItems: "center", flexDirection: "row", gap: Espaco.tres, minHeight: ALTURA_TOQUE, padding: Espaco.quatro },
  flex: { flex: 1, gap: Espaco.um },
  linha: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  edicao: { gap: Espaco.quatro, paddingBottom: Espaco.quatro, paddingHorizontal: Espaco.quatro },
  bloco: { gap: Espaco.dois },
});
