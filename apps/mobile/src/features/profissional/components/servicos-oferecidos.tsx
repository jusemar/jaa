import { LIMITES_SERVICOS_OFERECIDOS, type ServicoOferecido, type UnidadeDuracao } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Switch, TextInput, View } from "react-native";
import { Botao } from "@/components/ui/botao";
import { CampoTexto } from "@/components/ui/campo-texto";
import { Icone } from "@/components/ui/icone";
import { Selo } from "@/components/ui/superficies";
import { Texto } from "@/components/ui/texto";
import { ALTURA_TOQUE, Cores, Espaco, Raio } from "@/constants/theme";
import {
  RASCUNHO_SERVICO_VAZIO,
  interpretarRascunhoServico,
  moverServico,
  precoArrumado,
  precoEDuracao,
  rascunhoAlterado,
  rascunhoDoServico,
  resumoDuracaoDigitada,
  type ErrosRascunhoServico,
  type RascunhoServico,
} from "../lib/oferta-profissional";
import { Escolha, LinhaInterruptor, type AplicarMutacao, type AtividadeOperavel, type OperacoesAtividade } from "./pecas";

/**
 * SERVIÇOS OFERECIDOS de UMA atividade ("Corte — R$ 40,00 — 1 h") — as mesmas regras da Web. Uma linha
 * por serviço; "Editar" abre o formulário no lugar da linha. Um formulário aberto por vez, e alteração
 * não salva segura o "Concluir" da atividade. Os mesmos no Perfil Profissional e na Agenda: `operacoes`
 * diz por qual porta gravar.
 */
export function ServicosOferecidos<R>({
  atividade,
  aplicar,
  operacoes,
  pendente,
  aoMudarPendencia,
}: {
  atividade: AtividadeOperavel;
  aplicar: AplicarMutacao<R>;
  operacoes: OperacoesAtividade<R>;
  pendente: string | null;
  aoMudarPendencia: (pendente: boolean) => void;
}) {
  const [abertoEscolhido, setAberto] = useState<string | null>(null);
  // Prévia do Agendar (o que o cliente vê): fechada por padrão, para não alongar a página.
  const [previaAberta, setPreviaAberta] = useState(false);
  const [rascunho, setRascunho] = useState<RascunhoServico>(RASCUNHO_SERVICO_VAZIO);
  const servicos = atividade.servicosOferecidos;
  // Derivado: serviço excluído (ou que sumiu na releitura) fecha o formulário sozinho.
  const aberto = abertoEscolhido === "novo" || servicos.some((servico) => servico.id === abertoEscolhido) ? abertoEscolhido : null;
  const emEdicao = servicos.find((servico) => servico.id === aberto) ?? null;
  const alterado = aberto !== null && rascunhoAlterado(rascunho, emEdicao);
  const noLimite = servicos.length >= LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade;

  useEffect(() => aoMudarPendencia(alterado), [alterado, aoMudarPendencia]);

  function abrir(servico: ServicoOferecido | null) {
    setRascunho(servico ? rascunhoDoServico(servico) : RASCUNHO_SERVICO_VAZIO);
    setAberto(servico ? servico.id : "novo");
  }

  async function mover(indice: number, passo: 1 | -1) {
    const ids = moverServico(
      servicos.map((servico) => servico.id),
      indice,
      passo,
    );
    if (ids) await aplicar(operacoes.ordenarServicos(atividade.id, ids), { chave: `ordem-${atividade.id}` });
  }

  const formulario = (servico: ServicoOferecido | null) => (
    <FormularioServico atividadeId={atividade.id} servico={servico} rascunho={rascunho} aoMudar={setRascunho} aplicar={aplicar} operacoes={operacoes} pendente={pendente} aoFechar={() => setAberto(null)} />
  );

  const ativos = servicos.filter((servico) => servico.ativo);

  return (
    <View style={estilos.bloco}>
      <View style={estilos.cabecalho}>
        <View style={estilos.flex}>
          <Texto variante="corpoForte">Serviços oferecidos</Texto>
          <Texto cor="conteudoSuave">O que você faz nesta atividade, com preço e duração. O cliente vê esta lista, nesta ordem.</Texto>
        </View>
        {aberto === null && !noLimite && <Botao rotulo="Novo serviço" compacto disabled={pendente !== null} onPress={() => abrir(null)} />}
      </View>

      {aberto === "novo" && <View style={[estilos.item, estilos.itemAberto]}>{formulario(null)}</View>}

      {servicos.length === 0 && aberto !== "novo" && (
        <View style={estilos.vazio}>
          <Texto variante="corpoForte">Nenhum serviço ainda</Texto>
          <Texto cor="conteudoSuave">Cadastre o que você vende nesta atividade: nome, preço e duração. Exemplo: Corte — R$ 40,00 — 1 h.</Texto>
        </View>
      )}

      {servicos.map((servico, indice) => (
        <View key={servico.id} style={[estilos.item, aberto === servico.id && estilos.itemAberto, !servico.ativo && aberto !== servico.id && estilos.itemInativo]}>
          {aberto === servico.id ? (
            formulario(servico)
          ) : (
            <View style={estilos.linha}>
              <View>
                <BotaoMover nome={servico.nome} sentido="subir" desabilitado={indice === 0 || pendente !== null || aberto !== null} aoTocar={() => void mover(indice, -1)} />
                <BotaoMover nome={servico.nome} sentido="descer" desabilitado={indice === servicos.length - 1 || pendente !== null || aberto !== null} aoTocar={() => void mover(indice, 1)} />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Editar ${servico.nome}`} disabled={aberto !== null} onPress={() => abrir(servico)} style={estilos.flex}>
                <View style={estilos.nome}>
                  <Texto variante="corpoForte" cor={servico.ativo ? "conteudo" : "conteudoSuave"}>
                    {servico.nome}
                  </Texto>
                  {!servico.ativo && <Selo rotulo="Desativado" />}
                </View>
                {servico.descricao && (
                  <Texto variante="pequeno" cor="conteudoSuave" numberOfLines={1}>
                    {servico.descricao}
                  </Texto>
                )}
                <Texto>{precoEDuracao(servico)}</Texto>
              </Pressable>
              <Switch
                value={servico.ativo}
                disabled={pendente !== null || aberto !== null}
                onValueChange={(ativo) => void aplicar(operacoes.editarServico(atividade.id, servico.id, { ativo }), { sucesso: ativo ? `${servico.nome} ativado` : `${servico.nome} desativado`, chave: `servico-${servico.id}-ativo` })}
                trackColor={{ true: Cores.marca, false: Cores.borda }}
                thumbColor={Cores.superficie}
                accessibilityLabel={`${servico.nome} ativo`}
              />
            </View>
          )}
        </View>
      ))}

      {aberto === null && noLimite && <Texto cor="conteudoSuave">Máximo de {LIMITES_SERVICOS_OFERECIDOS.maximoPorAtividade} serviços nesta atividade.</Texto>}

      {/* Prévia com os dados de verdade: o que aparece ao tocar em "Agendar" na conversa. */}
      {servicos.length > 0 && (
        <View style={estilos.previa}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: previaAberta }} onPress={() => setPreviaAberta((atual) => !atual)} style={estilos.linha}>
            <Texto variante="corpoMedio" style={estilos.flex}>
              Prévia: o que o cliente vê ao tocar em Agendar
            </Texto>
            <Icone nome={previaAberta ? "recolher" : "expandir"} tamanho={18} />
          </Pressable>
          {previaAberta && (
            <View style={estilos.previaCartao}>
              {ativos.map((servico) => (
                <View key={servico.id} style={estilos.linha}>
                  <Texto style={estilos.flex}>{servico.nome}</Texto>
                  <Texto cor="conteudoSuave">{precoEDuracao(servico)}</Texto>
                </View>
              ))}
              {ativos.length === 0 && <Texto cor="conteudoSuave">Nenhum serviço ativo.</Texto>}
              {!atividade.permiteAgendamento && (
                <Texto variante="pequeno" cor="aviso">
                  Agendamento desligado nesta atividade: o cliente não vê estes serviços no Agendar.
                </Texto>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function BotaoMover({ nome, sentido, desabilitado, aoTocar }: { nome: string; sentido: "subir" | "descer"; desabilitado: boolean; aoTocar: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${sentido === "subir" ? "Subir" : "Descer"} ${nome}`}
      accessibilityState={{ disabled: desabilitado }}
      disabled={desabilitado}
      hitSlop={4}
      onPress={aoTocar}
      style={[estilos.botaoIcone, desabilitado && estilos.desabilitado]}
    >
      <Icone nome={sentido === "subir" ? "recolher" : "expandir"} tamanho={20} />
    </Pressable>
  );
}

function FormularioServico<R>({
  atividadeId,
  servico,
  rascunho,
  aoMudar,
  aplicar,
  operacoes,
  pendente,
  aoFechar,
}: {
  atividadeId: string;
  servico: ServicoOferecido | null;
  rascunho: RascunhoServico;
  aoMudar: (rascunho: RascunhoServico) => void;
  aplicar: AplicarMutacao<R>;
  operacoes: OperacoesAtividade<R>;
  pendente: string | null;
  aoFechar: () => void;
}) {
  // Erros só depois de tentar salvar: ninguém leva bronca por um campo que ainda nem preencheu.
  const [erros, setErros] = useState<ErrosRascunhoServico>({});
  const [confirmandoExclusao, setConfirmandoExclusao] = useState(false);
  const prefixo = `servico-${servico?.id ?? `novo-${atividadeId}`}`;
  const chaveSalvar = `${prefixo}-salvar`;
  const campo = (nome: keyof RascunhoServico) => (valor: string) => aoMudar({ ...rascunho, [nome]: valor });

  async function salvar() {
    const lido = interpretarRascunhoServico(rascunho);
    setErros(lido.ok ? {} : lido.erros);
    if (!lido.ok) return;
    const requisicao = servico ? operacoes.editarServico(atividadeId, servico.id, lido.entrada) : operacoes.adicionarServico(atividadeId, lido.entrada);
    if (await aplicar(requisicao, { sucesso: servico ? "Serviço salvo" : "Serviço adicionado", chave: chaveSalvar })) aoFechar();
  }

  return (
    <View style={estilos.formulario}>
      <CampoTexto rotulo="Nome do serviço" placeholder="Ex.: Corte" maxLength={60} value={rascunho.nome} onChangeText={campo("nome")} erro={erros.nome ?? null} />
      <CampoTexto
        rotulo="Preço (R$)"
        placeholder="Ex.: 40,00"
        keyboardType="decimal-pad"
        value={rascunho.preco}
        onChangeText={campo("preco")}
        // Ao sair do campo, "40" vira "40,00": o valor fica escrito como dinheiro, sem máscara durante a digitação.
        onBlur={() => aoMudar({ ...rascunho, preco: precoArrumado(rascunho.preco) })}
        erro={erros.preco ?? null}
      />
      <CampoDuracao
        quantidade={rascunho.duracao}
        unidade={rascunho.unidadeDuracao}
        erro={erros.duracao ?? null}
        aoMudarQuantidade={campo("duracao")}
        aoMudarUnidade={(unidadeDuracao) => aoMudar({ ...rascunho, unidadeDuracao })}
      />
      <CampoTexto
        rotulo="Descrição (opcional)"
        multiline
        maxLength={300}
        value={rascunho.descricao}
        onChangeText={campo("descricao")}
        erro={erros.descricao ?? null}
        style={estilos.descricao}
      />

      {servico && (
        <LinhaInterruptor
          rotulo="Serviço disponível"
          descricao="Desativado, fica guardado e some do que você oferece."
          ligado={servico.ativo}
          desabilitado={pendente !== null}
          aoMudar={(ativo) => void aplicar(operacoes.editarServico(atividadeId, servico.id, { ativo }), { sucesso: ativo ? "Serviço ativado" : "Serviço desativado", chave: `${prefixo}-ativo` })}
        />
      )}

      <View style={estilos.acoes}>
        <Botao rotulo={servico ? "Salvar" : "Adicionar"} carregando={pendente === chaveSalvar} textoCarregando="Salvando…" disabled={pendente !== null} onPress={() => void salvar()} />
        <Botao rotulo="Cancelar" aparencia="discreto" disabled={pendente === chaveSalvar} onPress={aoFechar} />
      </View>

      {servico &&
        (confirmandoExclusao ? (
          <View style={estilos.acoes} accessibilityLabel={`Excluir ${servico.nome}`}>
            <Botao
              rotulo={`Excluir ${servico.nome}`}
              aparencia="perigo"
              carregando={pendente === `${prefixo}-excluir`}
              textoCarregando="Excluindo…"
              disabled={pendente !== null}
              onPress={() => void aplicar(operacoes.excluirServico(atividadeId, servico.id), { sucesso: "Serviço excluído", chave: `${prefixo}-excluir` })}
            />
            <Botao rotulo="Cancelar" aparencia="discreto" onPress={() => setConfirmandoExclusao(false)} />
          </View>
        ) : (
          <Botao rotulo="Excluir serviço" aparencia="discreto" compacto onPress={() => setConfirmandoExclusao(true)} />
        ))}
    </View>
  );
}

const UNIDADES: { valor: UnidadeDuracao; rotulo: string }[] = [
  { valor: "minutos", rotulo: "Minutos" },
  { valor: "horas", rotulo: "Horas" },
];

/**
 * DURAÇÃO como quantidade + unidade ("6" + Horas): ninguém converte hora em minuto de cabeça. Só números
 * inteiros; a API recebe minutos (`interpretarRascunhoServico`). O campo e as unidades quebram linha
 * sozinhos em tela estreita ou com fonte ampliada.
 */
export function CampoDuracao({
  quantidade,
  unidade,
  erro,
  aoMudarQuantidade,
  aoMudarUnidade,
}: {
  quantidade: string;
  unidade: UnidadeDuracao;
  erro: string | null;
  aoMudarQuantidade: (texto: string) => void;
  aoMudarUnidade: (unidade: UnidadeDuracao) => void;
}) {
  const resumo = resumoDuracaoDigitada({ duracao: quantidade, unidadeDuracao: unidade });
  return (
    <View style={estilos.grupoCampo}>
      <Texto variante="corpoMedio">Duração</Texto>
      <View style={estilos.linhaDuracao}>
        <TextInput
          accessibilityLabel={`Duração, em ${unidade}`}
          value={quantidade}
          keyboardType="number-pad"
          maxLength={3}
          onChangeText={(texto) => aoMudarQuantidade(texto.replace(/\D/g, ""))}
          style={[estilos.quantidade, erro !== null && estilos.quantidadeComErro]}
        />
        <View accessibilityRole="radiogroup" accessibilityLabel="Unidade da duração" style={estilos.unidades}>
          {UNIDADES.map((opcao) => (
            <Escolha key={opcao.valor} papel="radio" marcada={unidade === opcao.valor} rotulo={opcao.rotulo} aoAlternar={() => aoMudarUnidade(opcao.valor)} />
          ))}
        </View>
      </View>
      {erro ? (
        <Texto variante="pequeno" cor="perigo" accessibilityRole="alert">
          {erro}
        </Texto>
      ) : (
        resumo && (
          <Texto variante="pequeno" cor="conteudoSuave" accessibilityLiveRegion="polite">
            {resumo}
          </Texto>
        )
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  bloco: { alignItems: "stretch", gap: Espaco.dois },
  cabecalho: { alignItems: "flex-start", flexDirection: "row", gap: Espaco.dois },
  itemAberto: { borderColor: Cores.marca },
  itemInativo: { backgroundColor: Cores.superficieSuave },
  vazio: { alignItems: "center", borderColor: Cores.borda, borderRadius: Raio.bloco, borderStyle: "dashed", borderWidth: 1, gap: Espaco.um, padding: Espaco.cinco },
  previa: { backgroundColor: Cores.conversaFundo, borderRadius: Raio.bloco, gap: Espaco.dois, padding: Espaco.tres },
  previaCartao: { backgroundColor: Cores.superficie, borderRadius: Raio.bloco, gap: Espaco.dois, padding: Espaco.tres },
  item: { alignItems: "flex-start", borderColor: Cores.borda, borderRadius: Raio.compacto, borderWidth: 1, gap: Espaco.dois, padding: Espaco.tres },
  linha: { alignItems: "center", alignSelf: "stretch", flexDirection: "row", gap: Espaco.um },
  nome: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  botaoIcone: { alignItems: "center", height: ALTURA_TOQUE, justifyContent: "center", width: ALTURA_TOQUE },
  desabilitado: { opacity: 0.4 },
  formulario: { alignSelf: "stretch", gap: Espaco.tres },
  grupoCampo: { gap: 6 },
  linhaDuracao: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  unidades: { flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
  // Mesma aparência do `CampoTexto`; estreito porque leva no máximo 3 dígitos.
  quantidade: {
    backgroundColor: Cores.superficie,
    borderColor: Cores.borda,
    borderRadius: Raio.compacto,
    borderWidth: 1,
    color: Cores.conteudo,
    fontSize: 16,
    minHeight: ALTURA_TOQUE,
    minWidth: 88,
    paddingHorizontal: Espaco.tres,
    paddingVertical: 0,
    textAlign: "center",
  },
  quantidadeComErro: { borderColor: Cores.perigo },
  descricao: { minHeight: 88, paddingVertical: Espaco.dois, textAlignVertical: "top" },
  acoes: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: Espaco.dois },
});
