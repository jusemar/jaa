"use client";

import { LIMITES_PERFIL_PROFISSIONAL, rotuloAntecedencia, rotuloIntervalo, rotuloPassoHorarios, textoJanelaAgendamento, type AgendaDoDono, type AtividadeDoPerfil, type CatalogoServicos, type ServicoCatalogo } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconeCheck, IconeInformacao, IconeMaleta, IconeMais, IconeSeta, IconeVoltar } from "@/components/ui/icones";
import { Janela } from "@/components/ui/janela";
import { MenuMais } from "@/components/ui/menu-mais";
import { Botao, Cartao, EstadoVazio, Interruptor, Selo } from "@/components/ui/primitivos";
import { OPERACOES_DO_PERFIL, adicionarAtividade, removerAtividade, salvarEscolhasAtividade, salvarPermiteAgendamento } from "../lib/api-perfil-profissional";
import {
  ABAS_ATIVIDADE,
  ABA_DO_BLOCO,
  TEXTO_SITUACAO_AGENDAMENTO,
  alternarId,
  alternarOpcao,
  atividadesParaAdicionar,
  atributosSemEscolha,
  motivoConcluirBloqueado,
  orientacaoDoBloco,
  pendenciasDaAtividade,
  resumoEscolhas,
  resumoHorarios,
  resumoServicosAtivos,
  servicosDoCatalogo,
  situacaoAgendamentoDaAtividade,
  situacaoComAlerta,
  type AbaAtividade,
  type BlocoPendente,
  type PendenciasAtividade,
} from "../lib/apresentacao-perfil-profissional";
import { EditorHorarios } from "./editor-horarios";
import { PesquisaAtividade } from "./pesquisa-atividade";
import { ServicosOferecidos } from "./servicos-oferecidos";
import type { PropsEtapa } from "./tipos";

/**
 * ATIVIDADES — na composição do protótipo aprovado:
 * - LISTA: um cartão por atividade (o essencial numa olhada: serviços ativos, especialidades, horários,
 *   "Aceita agendamento" e o que isso significa agora) e "Nova atividade" no cabeçalho, que abre a
 *   PESQUISA no catálogo oficial (`PesquisaAtividade`, até 5 sugestões da API);
 * - DETALHE: uma página da atividade — cabeçalho com voltar e "⋯ Remover", o cartão do agendamento e
 *   as abas Serviços · Horários · Detalhes (especialidades e opções).
 * Cada parte tem a SUA persistência (escolhas, serviços, horários, agendamento): voltar não salva nada
 * e fica bloqueado enquanto houver alteração não salva — nada se perde em silêncio.
 */
export function SecaoAtividades({
  perfil,
  catalogo,
  aplicar,
  pendente,
  aoMudarPendencias,
  revelarPendencia,
  aoAbrirRegrasAgenda,
}: PropsEtapa & {
  catalogo: CatalogoServicos;
  aoMudarPendencias: (pendencias: PendenciasAtividade | null) => void;
  // Contador de pedidos para mostrar ONDE está a alteração não salva (0 = nenhum pedido).
  revelarPendencia: number;
  // Leva às regras da Agenda (só quando a conta já tem a área Agenda).
  aoAbrirRegrasAgenda?: (() => void) | undefined;
}) {
  const [aberta, setAberta] = useState<{ id: string; aba: AbaAtividade } | null>(null);
  const [pendenciasRegistradas, setPendencias] = useState<PendenciasAtividade | null>(null);
  // Derivado: se a atividade aberta foi removida, nada está aberto nem pendente.
  const atividadeAberta = aberta ? perfil.atividades.find((atividade) => atividade.id === aberta.id) : undefined;
  const pendencias = atividadeAberta ? pendenciasRegistradas : null;
  const [escolhendo, setEscolhendo] = useState(false);
  const disponiveis = atividadesParaAdicionar(catalogo, perfil.atividades);
  const doCatalogo = new Map(servicosDoCatalogo(catalogo).map((servico) => [servico.id, servico]));
  const cheio = perfil.atividades.length >= LIMITES_PERFIL_PROFISSIONAL.maximoServicos;

  useEffect(() => aoMudarPendencias(pendencias), [pendencias, aoMudarPendencias]);

  // Atividade com item obrigatório (ex.: Veículo do Entregador): escolhe-se ANTES de adicionar.
  const [preparando, setPreparando] = useState<{ servico: ServicoCatalogo; opcoes: string[] } | null>(null);

  async function adicionar(servico: ServicoCatalogo, opcaoIds: string[] = []) {
    if (atributosSemEscolha(servico, opcaoIds).length > 0) {
      setPreparando({ servico, opcoes: opcaoIds });
      return;
    }
    const atualizado = await aplicar(adicionarAtividade(servico.id, opcaoIds), { sucesso: `${servico.nome} adicionado`, chave: `adicionar-${servico.id}` });
    if (!atualizado) return;
    fecharNova();
    // Como no protótipo: a atividade nova abre direto nos Serviços (o próximo passo natural).
    const nova = atualizado.atividades.find((atividade) => atividade.atividadeId === servico.id);
    if (nova) setAberta({ id: nova.id, aba: "servicos" });
  }

  function fecharNova() {
    setPreparando(null);
    setEscolhendo(false);
  }

  // Detalhe de UMA atividade: a lista sai da frente (uma coisa de cada vez).
  if (atividadeAberta && aberta) {
    return (
      <EditorAtividade
        key={atividadeAberta.id}
        atividade={atividadeAberta}
        servico={doCatalogo.get(atividadeAberta.atividadeId)}
        perfilAtivo={perfil.ativo}
        agenda={perfil.agenda}
        abaInicial={aberta.aba}
        aplicar={aplicar}
        pendente={pendente}
        aoMudarPendencia={setPendencias}
        revelar={revelarPendencia}
        aoAbrirRegrasAgenda={aoAbrirRegrasAgenda}
        aoConcluir={() => {
          setPendencias(null);
          setAberta(null);
        }}
      />
    );
  }

  const novaAtividade = (
    <Botao aparencia="secundario" data-nova-atividade disabled={cheio || pendente !== null} onClick={() => setEscolhendo(true)}>
      <IconeMais className="h-4 w-4" /> Nova atividade
    </Botao>
  );

  return (
    <section aria-label="Suas atividades" className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="fonte-display text-lg font-bold text-conteudo">Atividades</h2>
          <p className="text-sm text-conteudo-suave">Cada atividade tem seus serviços, seus horários de atendimento e decide se aceita agendamento.</p>
        </div>
        {perfil.atividades.length > 0 && novaAtividade}
      </header>

      {perfil.atividades.length === 0 ? (
        <EstadoVazio titulo="Nenhuma atividade" descricao="Pesquise no catálogo do Jaaa o que você oferece: faxina, unhas, corte, elétrica…" acao={novaAtividade} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {perfil.atividades.map((atividade) => (
            <li key={atividade.id} className="flex">
              <CartaoAtividade
                atividade={atividade}
                servico={doCatalogo.get(atividade.atividadeId)}
                perfilAtivo={perfil.ativo}
                aplicar={aplicar}
                pendente={pendente}
                aoAbrir={(aba) => setAberta({ id: atividade.id, aba })}
              />
            </li>
          ))}
        </ul>
      )}

      {cheio && (
        <p data-limite-atividades className="text-sm text-conteudo-suave">
          Você já tem {LIMITES_PERFIL_PROFISSIONAL.maximoServicos} atividades, o máximo nesta versão. Remova uma (no ⋯ dela) para adicionar outra.
        </p>
      )}

      {escolhendo && (
        <Janela rotulo="Nova atividade" titulo="Nova atividade" subtitulo="Escolha no catálogo do Jaaa. Serviços, preços e horários você define depois." largura="estreita" aoFechar={fecharNova}>
          {preparando ? (
            <div data-escolha-obrigatoria className="flex flex-col gap-3">
              <p className="text-sm font-bold text-conteudo">{preparando.servico.nome}</p>
              {preparando.servico.atributos
                .filter((atributo) => atributo.obrigatorio)
                .map((atributo) => (
                  <fieldset key={atributo.id} className="flex flex-col gap-2">
                    <legend className="mb-1 text-sm text-conteudo">
                      {atributo.nome} <span className="text-conteudo-suave">— escolha pelo menos uma opção</span>
                    </legend>
                    <div role={atributo.tipoSelecao === "unica" ? "radiogroup" : "group"} aria-label={atributo.nome} className="flex flex-wrap gap-2">
                      {atributo.opcoes.map((opcao) => (
                        <Escolha
                          key={opcao.id}
                          papel={atributo.tipoSelecao === "unica" ? "radio" : "checkbox"}
                          marcada={preparando.opcoes.includes(opcao.id)}
                          rotulo={opcao.nome}
                          aoAlternar={() => setPreparando({ servico: preparando.servico, opcoes: alternarOpcao(preparando.opcoes, opcao.id, atributo) })}
                        />
                      ))}
                    </div>
                  </fieldset>
                ))}
              <div className="flex flex-wrap gap-2">
                <Botao
                  carregando={pendente === `adicionar-${preparando.servico.id}`}
                  textoCarregando="Adicionando…"
                  disabled={pendente !== null || atributosSemEscolha(preparando.servico, preparando.opcoes).length > 0}
                  onClick={() => void adicionar(preparando.servico, preparando.opcoes)}
                >
                  Adicionar {preparando.servico.nome}
                </Botao>
                <Botao aparencia="discreto" disabled={pendente !== null} onClick={() => setPreparando(null)}>
                  Voltar
                </Botao>
              </div>
            </div>
          ) : disponiveis.length > 0 ? (
            <PesquisaAtividade catalogo={doCatalogo} pendente={pendente} aoEscolher={(servico) => void adicionar(servico)} aoCancelar={fecharNova} />
          ) : (
            <p className="text-sm text-conteudo-suave">Nenhuma atividade pode ser adicionada agora.</p>
          )}
        </Janela>
      )}
    </section>
  );
}

/** O que o agendamento desta atividade significa agora, numa linha (alerta quando ninguém consegue marcar). */
function LinhaSituacao({ atividade, perfilAtivo }: { atividade: AtividadeDoPerfil; perfilAtivo: boolean }) {
  const situacao = situacaoAgendamentoDaAtividade(atividade, perfilAtivo);
  const alerta = situacaoComAlerta(situacao);
  return (
    <p data-situacao-agendamento={situacao} className={`flex items-start gap-1.5 text-xs ${alerta ? "font-medium text-aviso" : "text-conteudo-suave"}`}>
      {alerta ? <IconeInformacao className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : situacao === "ligado" ? <IconeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-marca" aria-hidden="true" /> : null}
      {TEXTO_SITUACAO_AGENDAMENTO[situacao]}
    </p>
  );
}

function IconeDaAtividade() {
  return (
    <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-jaa bg-marca-suave text-marca">
      <IconeMaleta className="h-6 w-6" />
    </span>
  );
}

function CartaoAtividade({
  atividade,
  servico,
  perfilAtivo,
  aplicar,
  pendente,
  aoAbrir,
}: {
  atividade: AtividadeDoPerfil;
  servico: ServicoCatalogo | undefined;
  perfilAtivo: boolean;
  aplicar: PropsEtapa["aplicar"];
  pendente: string | null;
  aoAbrir: (aba: AbaAtividade) => void;
}) {
  const escolhas = resumoEscolhas(atividade, servico);
  const horarios = resumoHorarios(atividade.periodos);
  // Perfil gravado antes de o item ser obrigatório: nada muda sozinho, a tela só avisa o que falta.
  const faltando = atributosSemEscolha(servico, atividade.opcaoIds);
  return (
    <Cartao className="flex w-full flex-col p-5">
      <button type="button" data-abrir-atividade={atividade.id} onClick={() => aoAbrir("servicos")} className="group flex items-start gap-3 text-left" aria-label={`Abrir ${atividade.nome}`}>
        <IconeDaAtividade />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-lg font-bold text-conteudo group-hover:underline">{atividade.nome}</span>
          <span className="text-sm text-conteudo-suave">
            {resumoServicosAtivos(atividade.servicosOferecidos)}
            {escolhas.length > 0 && ` · ${escolhas.join(", ")}`}
          </span>
          <span className="truncate text-sm text-conteudo-suave">
            {atividade.periodos.length === 0 ? "Sem horários de atendimento" : horarios[0]}
            {horarios.length > 1 && ` +${horarios.length - 1}`}
          </span>
        </span>
        <IconeSeta className="mt-3 h-5 w-5 shrink-0 text-conteudo-suave" aria-hidden="true" />
      </button>

      {faltando.map((atributo) => (
        <div key={atributo.id} data-falta-escolha={atributo.slug} className="mt-3">
          <Selo tom="atencao">Falta escolher: {atributo.nome}</Selo>
        </div>
      ))}

      <div className="mt-4 flex flex-col gap-1 rounded-jaa-compacto bg-superficie-suave p-3">
        <Interruptor
          id={`agendamento-lista-${atividade.id}`}
          rotulo="Aceita agendamento"
          ligado={atividade.permiteAgendamento}
          disabled={pendente !== null}
          aoMudar={(ligado) =>
            void aplicar(salvarPermiteAgendamento(atividade.id, ligado), { sucesso: ligado ? `Agendamento ligado para ${atividade.nome}` : `Agendamento desligado para ${atividade.nome}`, chave: `agendamento-${atividade.id}` })
          }
        />
        <LinhaSituacao atividade={atividade} perfilAtivo={perfilAtivo} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Botao aparencia="secundario" data-abrir-aba="servicos" onClick={() => aoAbrir("servicos")}>
          Serviços
        </Botao>
        <Botao aparencia="secundario" data-abrir-aba="horarios" onClick={() => aoAbrir("horarios")}>
          Horários
        </Botao>
      </div>
    </Cartao>
  );
}

// Escolha selecionável: chip compacto com o estado dito ao leitor de tela (aria-checked), não só pela cor.
function Escolha({ papel, marcada, rotulo, aoAlternar }: { papel: "checkbox" | "radio"; marcada: boolean; rotulo: string; aoAlternar: () => void }) {
  return (
    <button
      type="button"
      role={papel}
      aria-checked={marcada}
      onClick={aoAlternar}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-medium sm:min-h-9 ${
        marcada ? "border-marca bg-marca-suave text-marca" : "border-borda bg-superficie text-conteudo-suave hover:text-conteudo"
      }`}
    >
      {marcada && <IconeCheck className="h-3.5 w-3.5" aria-hidden="true" />}
      {rotulo}
    </button>
  );
}

function mesmoConjunto(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((item) => b.includes(item));
}

/**
 * A PÁGINA de uma atividade. Cada parte tem a SUA persistência (escolhas, serviços oferecidos,
 * horários, agendamento) — "Voltar" não salva nada: fica bloqueado enquanto houver alteração não salva.
 * As três abas ficam montadas (só a escolhida aparece), então trocar de aba nunca perde um rascunho.
 */
function EditorAtividade({
  atividade,
  servico,
  perfilAtivo,
  agenda,
  abaInicial,
  aplicar,
  pendente,
  aoMudarPendencia,
  revelar,
  aoAbrirRegrasAgenda,
  aoConcluir,
}: {
  atividade: AtividadeDoPerfil;
  servico: ServicoCatalogo | undefined;
  perfilAtivo: boolean;
  agenda: AgendaDoDono;
  abaInicial: AbaAtividade;
  aplicar: PropsEtapa["aplicar"];
  pendente: string | null;
  aoMudarPendencia: (pendencias: PendenciasAtividade | null) => void;
  revelar: number;
  aoAbrirRegrasAgenda: (() => void) | undefined;
  aoConcluir: () => void;
}) {
  const [abaEscolhida, setAba] = useState<AbaAtividade>(abaInicial);
  const [especialidades, setEspecialidades] = useState(atividade.especialidadeIds);
  const [opcoes, setOpcoes] = useState(atividade.opcaoIds);
  const [horariosPendentes, setHorariosPendentes] = useState(false);
  const [servicosPendentes, setServicosPendentes] = useState(false);
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);
  const faltando = atributosSemEscolha(servico, opcoes);
  const temEscolhas = Boolean(servico && (servico.especialidades.length > 0 || servico.atributos.length > 0));
  const escolhasAlteradas = !mesmoConjunto(especialidades, atividade.especialidadeIds) || !mesmoConjunto(opcoes, atividade.opcaoIds);
  const pendencias = useMemo(
    () => pendenciasDaAtividade(atividade.nome, { escolhas: escolhasAlteradas, servicos: servicosPendentes, horarios: horariosPendentes }),
    [atividade.nome, escolhasAlteradas, servicosPendentes, horariosPendentes],
  );
  const haPendencia = pendencias !== null;
  const chaveEscolhas = `escolhas-${atividade.id}`;
  const idAvisoConcluir = `concluir-${atividade.id}-aviso`;
  // Depois de um "Continuar" barrado: o PRIMEIRO bloco pendente fica destacado até ser salvo ou descartado.
  const destacado: BlocoPendente | null = revelar > 0 ? (pendencias?.blocos[0] ?? null) : null;
  const refOrientacao = useRef<HTMLParagraphElement>(null);

  // O bloco destacado pode estar noutra aba: ela fica à frente enquanto o destaque durar.
  const aba = destacado ? ABA_DO_BLOCO[destacado] : abaEscolhida;

  useEffect(() => aoMudarPendencia(pendencias), [pendencias, aoMudarPendencia]);
  // A cada pedido, rola até a orientação do bloco (e leva o foco a ela): efeito só de página, nada de estado.
  useEffect(() => {
    const alvo = refOrientacao.current;
    if (revelar === 0 || !alvo) return;
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alvo.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "center" });
    alvo.focus({ preventScroll: true });
  }, [revelar, aba]);

  const bloco = (id: BlocoPendente, conteudo: ReactNode, classe = "") => (
    <div data-bloco-atividade={id} data-destacado={destacado === id || undefined} className={destacado === id ? "-mx-2 rounded-jaa-compacto border-2 border-aviso bg-ouro/10 p-2 pb-3" : classe}>
      {conteudo}
      {destacado === id && (
        <p ref={refOrientacao} tabIndex={-1} role="alert" className="mt-3 flex items-start gap-2 text-sm font-medium text-aviso outline-none">
          <IconeInformacao className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {orientacaoDoBloco(id)}
        </p>
      )}
    </div>
  );
  const aoMudarHorarios = useCallback((valor: boolean) => setHorariosPendentes(valor), []);
  const aoMudarServicos = useCallback((valor: boolean) => setServicosPendentes(valor), []);
  const painel = (id: AbaAtividade) => ({ role: "tabpanel", id: `atividade-${atividade.id}-${id}`, "aria-label": ABAS_ATIVIDADE.find((item) => item.id === id)?.rotulo, hidden: aba !== id });

  return (
    <div data-detalhe-atividade={atividade.id} className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-1">
        <button
          type="button"
          onClick={aoConcluir}
          disabled={haPendencia || pendente !== null}
          aria-describedby={haPendencia ? idAvisoConcluir : undefined}
          className="inline-flex min-h-10 items-center gap-1 text-sm text-conteudo-suave hover:text-conteudo disabled:cursor-not-allowed disabled:opacity-60"
        >
          <IconeVoltar className="h-4 w-4" /> Atividades
        </button>
        {haPendencia && (
          <p id={idAvisoConcluir} className="text-xs text-aviso">
            {pendencias && motivoConcluirBloqueado(pendencias)}
          </p>
        )}
      </div>

      <header className="flex items-center gap-3">
        <IconeDaAtividade />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="fonte-display text-2xl font-bold text-conteudo">{atividade.nome}</h3>
          {faltando.length > 0 && (
            <div>
              <Selo tom="atencao">Falta escolher: {faltando.map((atributo) => atributo.nome).join(", ")}</Selo>
            </div>
          )}
        </div>
        <MenuMais rotulo={`Mais ações de ${atividade.nome}`} disabled={pendente !== null} itens={[{ id: "remover", rotulo: "Remover atividade", perigosa: true, aoEscolher: () => setConfirmandoRemocao(true) }]} />
      </header>

      {confirmandoRemocao && (
        <div className="flex flex-col gap-2 rounded-jaa-compacto border border-perigo/30 bg-perigo/5 p-3" role="group" aria-label={`Remover ${atividade.nome}`}>
          <p className="text-sm font-medium text-conteudo">Remover {atividade.nome}?</p>
          <p className="text-sm text-conteudo-suave">Saem juntos os serviços e os horários desta atividade, e você deixa de aparecer na busca por ela.</p>
          <div className="flex flex-wrap gap-2">
            <Botao
              aparencia="perigo"
              carregando={pendente === `remover-${atividade.id}`}
              textoCarregando="Removendo…"
              disabled={pendente !== null}
              onClick={() => void aplicar(removerAtividade(atividade.id), { sucesso: `${atividade.nome} removido`, chave: `remover-${atividade.id}` })}
            >
              Remover
            </Botao>
            <Botao aparencia="discreto" onClick={() => setConfirmandoRemocao(false)}>
              Cancelar
            </Botao>
          </div>
        </div>
      )}

      {/* "Aceita agendamento" NO CONTEXTO das regras que limitam o cliente (para ninguém achar que a agenda quebrou). */}
      <Cartao className="flex flex-col gap-1 p-4">
        <Interruptor
          id={`agendamento-${atividade.id}`}
          rotulo="Permitir agendamento"
          descricao="Clientes podem marcar horário nesta atividade pelo Jaaa, dentro dos horários de atendimento dela."
          ligado={atividade.permiteAgendamento}
          disabled={pendente !== null}
          aoMudar={(ligado) =>
            void aplicar(salvarPermiteAgendamento(atividade.id, ligado), { sucesso: ligado ? "Agendamento ativado" : "Agendamento desativado", chave: `agendamento-${atividade.id}` })
          }
        />
        <LinhaSituacao atividade={atividade} perfilAtivo={perfilAtivo} />
        {atividade.permiteAgendamento && (
          <p data-regras-da-atividade className="mt-2 border-t border-borda pt-3 text-sm text-conteudo-suave">
            Clientes marcam para <span className="font-bold text-conteudo">{textoJanelaAgendamento(agenda.janelaMaximaDias)}</span> · início {rotuloPassoHorarios(agenda.passoHorariosMinutos).toLowerCase()} · intervalo:{" "}
            {rotuloIntervalo(agenda.intervaloMinutos).toLowerCase()} · antecedência: {rotuloAntecedencia(agenda.antecedenciaMinimaMinutos).toLowerCase()}.{" "}
            {aoAbrirRegrasAgenda && (
              <button type="button" onClick={aoAbrirRegrasAgenda} className="font-medium text-marca-forte underline underline-offset-2">
                Regras da agenda
              </button>
            )}
          </p>
        )}
      </Cartao>

      <div role="tablist" aria-label={`Configuração de ${atividade.nome}`} className="flex w-full gap-1 rounded-jaa-compacto bg-superficie-suave p-1 sm:w-auto sm:self-start">
        {ABAS_ATIVIDADE.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            data-aba-atividade={item.id}
            aria-selected={aba === item.id}
            aria-controls={`atividade-${atividade.id}-${item.id}`}
            onClick={() => setAba(item.id)}
            className={`flex min-h-10 flex-1 items-center justify-center rounded-jaa-compacto px-4 text-sm sm:flex-none ${
              aba === item.id ? "bg-superficie font-bold text-conteudo shadow-suave" : "text-conteudo-suave hover:text-conteudo"
            }`}
          >
            {item.rotulo}
          </button>
        ))}
      </div>

      {/* Hierarquia da atividade: serviços oferecidos (do profissional) · horários · especialidades (catálogo). */}
      <div {...painel("servicos")}>{bloco("servicos", <ServicosOferecidos atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DO_PERFIL} pendente={pendente} aoMudarPendencia={aoMudarServicos} />)}</div>

      <div {...painel("horarios")}>
        {bloco("horarios", <EditorHorarios key={JSON.stringify(atividade.periodos)} atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DO_PERFIL} pendente={pendente} aoMudarPendencia={aoMudarHorarios} sempreEditando />)}
      </div>

      <div {...painel("detalhes")}>
        {temEscolhas && servico ? (
          bloco(
            "escolhas",
            <section className="flex flex-col gap-4" aria-label="Especialidades e opções">
              <div className="flex flex-col gap-0.5">
                <h4 className="font-semibold text-conteudo">Especialidades e opções</h4>
                <p className="text-sm text-conteudo-suave">Do catálogo do Jaaa: ajudam clientes a encontrar você pelo que você faz de verdade.</p>
              </div>
              {servico.especialidades.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-bold text-conteudo">
                    Especialidades <span className="font-normal text-conteudo-suave">— opcional: marque só as que você atende</span>
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {servico.especialidades.map((especialidade) => (
                      <Escolha
                        key={especialidade.id}
                        papel="checkbox"
                        marcada={especialidades.includes(especialidade.id)}
                        rotulo={especialidade.nome}
                        aoAlternar={() => setEspecialidades((atual) => alternarId(atual, especialidade.id))}
                      />
                    ))}
                  </div>
                </fieldset>
              )}
              {servico.atributos.map((atributo) => (
                <fieldset key={atributo.id} className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-bold text-conteudo">{atributo.nome}</legend>
                  <div role={atributo.tipoSelecao === "unica" ? "radiogroup" : "group"} aria-label={atributo.nome} className="flex flex-wrap gap-2">
                    {atributo.opcoes.map((opcao) => (
                      <Escolha
                        key={opcao.id}
                        papel={atributo.tipoSelecao === "unica" ? "radio" : "checkbox"}
                        marcada={opcoes.includes(opcao.id)}
                        rotulo={opcao.nome}
                        aoAlternar={() => setOpcoes((atual) => alternarOpcao(atual, opcao.id, atributo))}
                      />
                    ))}
                  </div>
                </fieldset>
              ))}
              {faltando.length > 0 && (
                <p role="status" data-falta-escolha className="text-sm text-aviso">
                  Escolha pelo menos uma opção em {faltando.map((atributo) => atributo.nome).join(", ")} para salvar. Sem isso você não aparece em buscas por essa opção.
                </p>
              )}
              {escolhasAlteradas && (
                <div className="flex flex-wrap gap-2">
                  <Botao
                    carregando={pendente === chaveEscolhas}
                    disabled={pendente !== null || faltando.length > 0}
                    onClick={() => void aplicar(salvarEscolhasAtividade(atividade.id, { especialidadeIds: especialidades, opcaoIds: opcoes }), { sucesso: "Atividade salva", chave: chaveEscolhas })}
                  >
                    Salvar
                  </Botao>
                  <Botao
                    aparencia="discreto"
                    disabled={pendente !== null}
                    onClick={() => {
                      setEspecialidades(atividade.especialidadeIds);
                      setOpcoes(atividade.opcaoIds);
                    }}
                  >
                    Descartar
                  </Botao>
                </div>
              )}
            </section>,
          )
        ) : (
          <p className="text-sm text-conteudo-suave">Esta atividade não tem especialidades nem opções no catálogo do Jaaa.</p>
        )}
      </div>
    </div>
  );
}
