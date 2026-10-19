"use client";

import { type AtividadeDoPerfil, type CatalogoServicos, type ServicoCatalogo } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { IconeCheck, IconeInformacao, IconeMais } from "@/components/ui/icones";
import { Botao, Cartao, EstadoVazio, Interruptor, Secao, Selo } from "@/components/ui/primitivos";
import { adicionarAtividade, removerAtividade, salvarEscolhasAtividade, salvarPermiteAgendamento } from "../lib/api-perfil-profissional";
import {
  alternarId,
  alternarOpcao,
  atividadesParaAdicionar,
  atributosSemEscolha,
  motivoConcluirBloqueado,
  orientacaoDoBloco,
  pendenciasDaAtividade,
  resumoEscolhas,
  resumoHorarios,
  servicosDoCatalogo,
  type BlocoPendente,
  type PendenciasAtividade,
} from "../lib/apresentacao-perfil-profissional";
import { resumoServicosOferecidos } from "../lib/oferta-profissional";
import { EditorHorarios } from "./editor-horarios";
import { PesquisaAtividade } from "./pesquisa-atividade";
import { ServicosOferecidos } from "./servicos-oferecidos";
import type { PropsEtapa } from "./tipos";

/**
 * ATIVIDADES: cada uma é um cartão COMPACTO (o essencial numa olhada). "Editar" abre a configuração
 * no próprio cartão; "Concluir" o recolhe — e não deixa sair com alteração não salva.
 */
export function SecaoAtividades({
  perfil,
  catalogo,
  aplicar,
  pendente,
  aoMudarPendencias,
  revelarPendencia,
}: PropsEtapa & {
  catalogo: CatalogoServicos;
  aoMudarPendencias: (pendencias: PendenciasAtividade | null) => void;
  // Contador de pedidos para mostrar ONDE está a alteração não salva (0 = nenhum pedido).
  revelarPendencia: number;
}) {
  const [editandoIdEscolhido, setEditandoId] = useState<string | null>(null);
  const [pendenciasRegistradas, setPendencias] = useState<PendenciasAtividade | null>(null);
  // Derivado: se a atividade em edição foi removida, nada está aberto nem pendente.
  const editandoId = perfil.atividades.some((atividade) => atividade.id === editandoIdEscolhido) ? editandoIdEscolhido : null;
  const pendencias = editandoId !== null ? pendenciasRegistradas : null;
  const edicaoPendente = pendencias !== null;
  const [escolhendo, setEscolhendo] = useState(false);
  const disponiveis = atividadesParaAdicionar(catalogo, perfil.atividades);
  const doCatalogo = new Map(servicosDoCatalogo(catalogo).map((servico) => [servico.id, servico]));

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
    setPreparando(null);
    setEscolhendo(false);
    setEditandoId(atualizado.atividades.find((atividade) => atividade.atividadeId === servico.id)?.id ?? null);
  }

  const podeAdicionar = disponiveis.length > 0 && !edicaoPendente;

  return (
    <Secao
      titulo="Suas atividades"
      descricao={perfil.atividades.length >= 3 ? "Máximo de 3 atividades" : `${perfil.atividades.length} de 3`}
      acoes={
        disponiveis.length > 0 &&
        !escolhendo && (
          <Botao aparencia="secundario" disabled={!podeAdicionar} onClick={() => setEscolhendo(true)}>
            <IconeMais className="h-4 w-4" /> Adicionar atividade
          </Botao>
        )
      }
    >
      {escolhendo && preparando && (
        <div data-escolha-obrigatoria className="flex flex-col gap-3 rounded-jaa-compacto border border-borda bg-superficie-suave p-3">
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
      )}

      {escolhendo && !preparando && <PesquisaAtividade catalogo={doCatalogo} pendente={pendente} aoEscolher={(servico) => void adicionar(servico)} aoCancelar={() => setEscolhendo(false)} />}

      {perfil.atividades.length === 0 && !escolhendo && (
        <EstadoVazio
          titulo="Nenhuma atividade"
          descricao="Escolha o que você oferece."
          acao={
            <Botao onClick={() => setEscolhendo(true)}>
              <IconeMais className="h-4 w-4" /> Adicionar atividade
            </Botao>
          }
        />
      )}

      <ul className="flex flex-col gap-3">
        {perfil.atividades.map((atividade) => (
          <li key={atividade.id}>
            {editandoId === atividade.id ? (
              <EditorAtividade
                atividade={atividade}
                servico={doCatalogo.get(atividade.atividadeId)}
                aplicar={aplicar}
                pendente={pendente}
                aoMudarPendencia={setPendencias}
                revelar={revelarPendencia}
                aoConcluir={() => {
                  setPendencias(null);
                  setEditandoId(null);
                }}
              />
            ) : (
              <CartaoAtividade
                atividade={atividade}
                servico={doCatalogo.get(atividade.atividadeId)}
                // Com outra atividade em edição e alterações não salvas, não se abre uma segunda.
                bloqueado={edicaoPendente}
                aoEditar={() => setEditandoId(atividade.id)}
              />
            )}
          </li>
        ))}
      </ul>
    </Secao>
  );
}

function CartaoAtividade({
  atividade,
  servico,
  bloqueado,
  aoEditar,
}: {
  atividade: AtividadeDoPerfil;
  servico: ServicoCatalogo | undefined;
  bloqueado: boolean;
  aoEditar: () => void;
}) {
  const escolhas = resumoEscolhas(atividade, servico);
  const oferecidos = resumoServicosOferecidos(atividade.servicosOferecidos);
  // Perfil gravado antes de o item ser obrigatório: nada muda sozinho, a tela só avisa o que falta.
  const faltando = atributosSemEscolha(servico, atividade.opcaoIds);
  const temHorario = atividade.periodos.length > 0;
  return (
    <Cartao className="flex items-start justify-between gap-3 p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold text-conteudo">{atividade.nome}</h3>
          {temHorario ? <IconeCheck className="h-4 w-4 text-marca" aria-label="Configurada" /> : <Selo tom="atencao">Sem horários</Selo>}
        </div>
        {escolhas.length > 0 && <p className="text-sm text-conteudo">{escolhas.join(" · ")}</p>}
        {oferecidos && (
          <p className="text-sm text-conteudo">
            <span className="text-conteudo-suave">Serviços:</span> {oferecidos}
          </p>
        )}
        {faltando.map((atributo) => (
          <div key={atributo.id} data-falta-escolha={atributo.slug}>
            <Selo tom="atencao">Falta escolher: {atributo.nome}</Selo>
          </div>
        ))}
        <p className="text-sm text-conteudo-suave">{resumoHorarios(atividade.periodos).join(" · ")}</p>
        {atividade.permiteAgendamento && (
          <div>
            <Selo tom="marca">Agendamento ativo</Selo>
          </div>
        )}
      </div>
      <Botao aparencia="secundario" disabled={bloqueado} onClick={aoEditar}>
        Editar
      </Botao>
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
 * Configuração de UMA atividade, no próprio cartão. Cada parte tem a SUA persistência (escolhas,
 * serviços oferecidos, horários, agendamento) — "Concluir" não salva nada: só fecha, e fica bloqueado enquanto houver
 * alteração não salva (nada se perde em silêncio).
 */
function EditorAtividade({
  atividade,
  servico,
  aplicar,
  pendente,
  aoMudarPendencia,
  revelar,
  aoConcluir,
}: {
  atividade: AtividadeDoPerfil;
  servico: ServicoCatalogo | undefined;
  aplicar: PropsEtapa["aplicar"];
  pendente: string | null;
  aoMudarPendencia: (pendencias: PendenciasAtividade | null) => void;
  revelar: number;
  aoConcluir: () => void;
}) {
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

  useEffect(() => aoMudarPendencia(pendencias), [pendencias, aoMudarPendencia]);
  // A cada pedido, rola até a orientação do bloco (e leva o foco a ela): efeito só de página, nada de estado.
  useEffect(() => {
    const alvo = refOrientacao.current;
    if (revelar === 0 || !alvo) return;
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alvo.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "center" });
    alvo.focus({ preventScroll: true });
  }, [revelar]);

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

  return (
    <Cartao className="flex flex-col gap-5 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-conteudo">{atividade.nome}</h3>
        <span className="text-xs text-conteudo-suave">Editando</span>
      </div>

      {temEscolhas &&
        servico &&
        bloco(
          "escolhas",
          <section className="flex flex-col gap-4">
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
        )}

      {/* Hierarquia da atividade: especialidades (catálogo) → serviços oferecidos (do profissional) → horários. */}
      {bloco("servicos", <ServicosOferecidos atividade={atividade} aplicar={aplicar} pendente={pendente} aoMudarPendencia={aoMudarServicos} />, "border-t border-borda pt-4")}

      {bloco(
        "horarios",
        <EditorHorarios key={JSON.stringify(atividade.periodos)} atividade={atividade} aplicar={aplicar} pendente={pendente} aoMudarPendencia={aoMudarHorarios} />,
        "border-t border-borda pt-4",
      )}

      <div className="border-t border-borda pt-4">
        <Interruptor
          id={`agendamento-${atividade.id}`}
          rotulo="Permitir agendamento"
          descricao="Quando a reserva online chegar, clientes poderão marcar horário nesta atividade."
          ligado={atividade.permiteAgendamento}
          disabled={pendente !== null}
          aoMudar={(ligado) =>
            void aplicar(salvarPermiteAgendamento(atividade.id, ligado), { sucesso: ligado ? "Agendamento ativado" : "Agendamento desativado", chave: `agendamento-${atividade.id}` })
          }
        />
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-borda pt-4 sm:flex-row sm:items-center sm:justify-between">
        {confirmandoRemocao ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Remover ${atividade.nome}`}>
            <span className="text-sm text-conteudo">Remover {atividade.nome}?</span>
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
        ) : (
          <button type="button" onClick={() => setConfirmandoRemocao(true)} className="min-h-11 self-start text-sm text-conteudo-suave underline-offset-2 hover:text-perigo hover:underline sm:min-h-9 sm:self-auto">
            Remover atividade
          </button>
        )}
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          <Botao disabled={haPendencia || pendente !== null} aria-describedby={haPendencia ? idAvisoConcluir : undefined} onClick={aoConcluir}>
            Concluir
          </Botao>
          {haPendencia && (
            <p id={idAvisoConcluir} className="text-xs text-aviso">
              {pendencias && motivoConcluirBloqueado(pendencias)}
            </p>
          )}
        </div>
      </div>
    </Cartao>
  );
}
