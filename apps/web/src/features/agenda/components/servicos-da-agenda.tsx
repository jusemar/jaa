"use client";

import { LIMITES_ATIVIDADES_AGENDA, UNIDADES_DURACAO, formatarDuracaoMinutos, nomeAtividadeAgendaSchema, type AgendaDaIdentidade, type AtividadeDaAgenda, type ServicoOferecido } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { IconeBusca, IconeLapis, IconeMais, IconeRelogio, IconeSeta, IconeSetaBaixo, IconeVoltar } from "@/components/ui/icones";
import { Janela } from "@/components/ui/janela";
import { Aviso, Botao, BotaoIcone, CampoSelecao, CampoTexto, CampoTextoLongo, Interruptor, Selo } from "@/components/ui/primitivos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import type { PropsAgenda } from "@/features/profissional/components/secao-agenda";
import { resumoHorarios } from "@/features/profissional/lib/apresentacao-perfil-profissional";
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
} from "@/features/profissional/lib/oferta-profissional";
import { protegerSaida } from "@/lib/saida-protegida";
import { OPERACOES_DA_AGENDA, criarAtividade, editarAtividade, removerAtividade } from "../lib/api-agenda";
import {
  MINIMO_PARA_PESQUISA,
  TEXTO_SITUACAO_CATEGORIA,
  cadastrarServico,
  categoriaSugerida,
  chaveDaOrigem,
  destinoDoServico,
  gruposDeServicos,
  mostrarCategorias,
  motivoSemEspaco,
  opcoesDeHorarios,
  periodosDaOrigem,
  situacaoDaCategoria,
  quantosServicos,
  totalDeServicos,
  type OrigemHorarios,
} from "../lib/servicos-da-agenda";
import { GerenciarGrupos } from "./gerenciar-grupos";
import { HorariosEAgendamento } from "./horarios-e-agendamento";
import {
  algumRecolhido,
  alternarGrupo,
  definirTodos,
  gravarPreferenciasServicos,
  grupoAberto,
  lerPreferenciasServicos,
  type EstadoDaPesquisa,
  type PreferenciasServicos,
} from "../lib/preferencias-servicos";

// Preferências de tela no navegador (só conveniência: sem armazenamento, a tela abre tudo).
function lerPreferenciasLocais(chave: string | null): PreferenciasServicos {
  if (!chave) return lerPreferenciasServicos(null);
  try {
    return lerPreferenciasServicos(window.localStorage.getItem(chave));
  } catch {
    return lerPreferenciasServicos(null);
  }
}
function gravarPreferenciasLocais(chave: string | null, texto: string): void {
  if (!chave) return;
  try {
    window.localStorage.setItem(chave, texto);
  } catch {
    // Navegador sem armazenamento: vale só nesta visita.
  }
}

/**
 * SERVIÇOS DA AGENDA — o que a agenda vende, com o SERVIÇO como item principal (regras em
 * `lib/servicos-da-agenda.ts`). Cada interação no componente que combina com ela:
 * - lista gerencial (tabela no desktop, linhas compactas no celular) sob o título "Serviços oferecidos";
 * - cadastrar/editar: MODAL compacto (`Janela` compacta; no celular ela vira a tela);
 * - horários e agendamento de uma categoria: PÁGINA ampla (`HorariosEAgendamento`) no lugar da lista;
 * - os horários aparecem numa seção própria, uma linha por categoria — nunca como linha da tabela.
 * A ATIVIDADE do banco aparece como CATEGORIA. Abrir os horários a partir do formulário não perde o que foi
 * digitado: o formulário continua montado (só a janela some) e volta ao terminar.
 *
 * `dentroDeFolha` (convite de profissional, já numa folha): formulário e página trocam de lugar com a lista na
 * MESMA folha — nunca janela sobre folha.
 */
type Formulario = { tipo: "novo"; atividadeId: string | null } | { tipo: "editar"; servicoId: string } | null;

export function ServicosDaAgenda({
  agenda,
  aplicar,
  pendente,
  erroAcao = null,
  recemAtivada = false,
  dentroDeFolha = false,
  aoMudarPagina,
  aoMudarEdicao,
  aoAbrirRegras,
  chavePreferencias = null,
}: PropsAgenda & {
  // Onde guardar quais grupos estão recolhidos (por conta e identidade atuante); null = só nesta visita.
  chavePreferencias?: string | null;
  erroAcao?: string | null;
  recemAtivada?: boolean;
  dentroDeFolha?: boolean;
  // A página de horários está aberta (a área esconde o próprio cabeçalho e as abas enquanto isso).
  aoMudarPagina?: ((aberta: boolean) => void) | undefined;
  // Algo em edição (formulário embutido ou página): quem hospeda esconde as próprias ações enquanto isso.
  aoMudarEdicao?: ((emEdicao: boolean) => void) | undefined;
  aoAbrirRegras?: (() => void) | undefined;
}) {
  const [pesquisa, setPesquisa] = useState("");
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [paginaCategoria, setPaginaCategoria] = useState<string | null>(null);
  const [gerenciandoGrupos, setGerenciandoGrupos] = useState(false);
  const total = totalDeServicos(agenda);
  const agrupar = mostrarCategorias(agenda);
  const grupos = gruposDeServicos(agenda, pesquisa);
  const idsGrupos = agenda.atividades.map((atividade) => atividade.id);
  const [preferencias, setPreferencias] = useState<PreferenciasServicos>(() => lerPreferenciasLocais(chavePreferencias));
  const [recolhidosNaPesquisa, setRecolhidosNaPesquisa] = useState<EstadoDaPesquisa>([]);
  const pesquisando = pesquisa.trim() !== "";
  // A preferência só muda por gesto da pessoa FORA da pesquisa; na pesquisa, tudo é passageiro.
  const guardar = (nova: PreferenciasServicos) => {
    setPreferencias(nova);
    gravarPreferenciasLocais(chavePreferencias, gravarPreferenciasServicos(nova, idsGrupos));
  };
  const aberto = (grupoId: string) => grupoAberto(grupoId, preferencias, pesquisando, recolhidosNaPesquisa);
  const alternar = (grupoId: string) =>
    pesquisando ? setRecolhidosNaPesquisa((atual) => (atual.includes(grupoId) ? atual.filter((id) => id !== grupoId) : [...atual, grupoId])) : guardar(alternarGrupo(preferencias, grupoId));
  const visiveis = grupos.map((grupo) => grupo.atividade.id);
  const todos = (recolher: boolean) => (pesquisando ? setRecolhidosNaPesquisa(recolher ? visiveis : []) : guardar(definirTodos(preferencias, idsGrupos, recolher)));

  const categoria = paginaCategoria ? (agenda.atividades.find((atividade) => atividade.id === paginaCategoria) ?? null) : null;
  const emEdicao = formulario?.tipo === "editar" ? linhaDoServico(agenda, formulario.servicoId) : null;
  const formularioAberto = formulario?.tipo === "novo" || emEdicao !== null;

  useEffect(() => {
    aoMudarPagina?.(categoria !== null);
  }, [categoria, aoMudarPagina]);
  useEffect(() => () => aoMudarPagina?.(false), [aoMudarPagina]);
  const emEdicaoNaFolha = categoria !== null || (dentroDeFolha && formularioAberto);
  useEffect(() => {
    aoMudarEdicao?.(emEdicaoNaFolha);
  }, [emEdicaoNaFolha, aoMudarEdicao]);

  const novo = (atividadeId: string | null = null) => setFormulario({ tipo: "novo", atividadeId });
  const abrirPagina = (atividadeId: string) => setPaginaCategoria(atividadeId);
  const fecharPagina = () => setPaginaCategoria(null);

  // O formulário fica num lugar fixo da árvore: some enquanto a página de horários está aberta, sem perder o rascunho.
  const elementoFormulario = formularioAberto ? (
    <FormularioServico
      key={emEdicao ? emEdicao.servico.id : `novo-${formulario?.tipo === "novo" ? (formulario.atividadeId ?? "") : ""}`}
      agenda={agenda}
      aplicar={aplicar}
      pendente={pendente}
      erroAcao={erroAcao}
      linha={emEdicao}
      atividadeInicial={formulario?.tipo === "novo" ? formulario.atividadeId : null}
      oculto={categoria !== null}
      embutido={dentroDeFolha}
      aoConfigurarHorarios={abrirPagina}
      aoFechar={() => setFormulario(null)}
    />
  ) : null;

  // UM contêiner só, com o formulário sempre no mesmo lugar: trocar lista ↔ página não o remonta (o rascunho fica).
  return (
    <div data-servicos-agenda={categoria ? "horarios" : "lista"} className="flex flex-col gap-8">
      {categoria ? (
        <HorariosEAgendamento key={categoria.id} atividade={categoria} agrupar={agrupar} aplicar={aplicar} pendente={pendente} erroAcao={erroAcao} aoVoltar={fecharPagina} aoAbrirRegras={dentroDeFolha ? undefined : aoAbrirRegras} tratarEsc={!dentroDeFolha} />
      ) : dentroDeFolha && formularioAberto ? null : (
        <>
      <section aria-labelledby="titulo-servicos-oferecidos" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id="titulo-servicos-oferecidos" className="fonte-display text-lg font-bold text-conteudo">
              Serviços oferecidos
            </h2>
            <p className="text-sm text-conteudo-suave">O que os clientes podem agendar, com preço e duração.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Organização é secundária: grupos são opcionais (o serviço entra direto, sem administrar nada). */}
            {!dentroDeFolha && (
              <Botao data-gerenciar-grupos aparencia="secundario" disabled={pendente !== null} onClick={() => setGerenciandoGrupos(true)}>
                Gerenciar grupos
              </Botao>
            )}
            {/* Sem nenhum serviço, "Novo serviço" fica no estado vazio — nunca dois botões iguais na tela. */}
            {total > 0 && (
              <Botao data-novo-servico disabled={pendente !== null} onClick={() => novo()}>
                <IconeMais className="h-4 w-4" /> Novo serviço
              </Botao>
            )}
          </div>
        </div>

        {total === 0 ? (
          <div data-servicos-vazio className="flex flex-col items-center gap-3 rounded-jaa border border-dashed border-borda px-6 py-10 text-center">
            <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-full bg-marca-suave text-marca">
              <IconeMais className="h-6 w-6" />
            </span>
            <div className="flex max-w-md flex-col gap-1">
              <p className="text-base font-bold text-conteudo">{recemAtivada ? "Sua Agenda está pronta" : "Nenhum serviço cadastrado"}</p>
              <p className="text-sm text-conteudo-suave">Cadastre o que você oferece com nome, preço e duração. Os clientes agendam dentro dos horários de atendimento.</p>
            </div>
            <Botao data-novo-servico disabled={pendente !== null} onClick={() => novo()}>
              <IconeMais className="h-4 w-4" /> Novo serviço
            </Botao>
          </div>
        ) : (
          <>
            {(total >= MINIMO_PARA_PESQUISA || agrupar) && (
              <div data-barra-servicos className="flex flex-wrap items-center gap-2">
            {total >= MINIMO_PARA_PESQUISA && (
              <label className="relative min-w-0 basis-full sm:max-w-sm sm:flex-1 sm:basis-auto">
                <span className="sr-only">Pesquisar serviço</span>
                <IconeBusca className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-conteudo-suave" aria-hidden="true" />
                <input
                  type="search"
                  data-pesquisa-servicos
                  value={pesquisa}
                  onChange={(evento) => {
                    setPesquisa(evento.target.value);
                    // Limpou: volta a preferência (o que se abriu/recolheu na pesquisa é esquecido).
                    if (evento.target.value.trim() === "") setRecolhidosNaPesquisa([]);
                  }}
                  placeholder="Pesquisar serviço"
                  className="min-h-11 w-full rounded-jaa-compacto border border-borda bg-superficie pl-9 pr-3 text-base text-conteudo placeholder:text-conteudo-suave/60 sm:min-h-9 sm:text-sm"
                />
              </label>
            )}
            {agrupar && (
              <div className="ml-auto flex items-center gap-1" role="group" aria-label="Todos os grupos">
                <Botao data-expandir-todos aparencia="discreto" className="!px-2 text-xs" disabled={!algumRecolhido(visiveis, aberto)} onClick={() => todos(false)}>
                  <IconeSetaBaixo className="h-4 w-4" aria-hidden="true" /> Expandir todos
                </Botao>
                <Botao data-recolher-todos aparencia="discreto" className="!px-2 text-xs" disabled={visiveis.every((id) => !aberto(id))} onClick={() => todos(true)}>
                  <IconeSetaBaixo className="h-4 w-4 rotate-180" aria-hidden="true" /> Recolher todos
                </Botao>
              </div>
            )}
              </div>
            )}
            <TabelaDeServicos
              grupos={grupos}
              agrupar={agrupar}
              pesquisa={pesquisa}
              aplicar={aplicar}
              pendente={pendente}
              aberto={aberto}
              aoAlternar={alternar}
              aoEditar={(id) => setFormulario({ tipo: "editar", servicoId: id })}
              aoNovoNaCategoria={novo}
              aoHorariosDoGrupo={abrirPagina}
            />
            <PreviaDoCliente agenda={agenda} />
          </>
        )}
      </section>

      {agenda.atividades.length > 0 && (
        <SecaoHorarios
          agenda={agenda}
          agrupar={agrupar}
          aoConfigurar={abrirPagina}
          recolhida={preferencias.horariosRecolhidos}
          aoAlternar={() => guardar({ ...preferencias, horariosRecolhidos: !preferencias.horariosRecolhidos })}
        />
      )}
        </>
      )}

      {elementoFormulario}
      {gerenciandoGrupos && !categoria && (
        <GerenciarGrupos
          agenda={agenda}
          aplicar={aplicar}
          pendente={pendente}
          erroAcao={erroAcao}
          aoFechar={() => setGerenciandoGrupos(false)}
          aoConfigurarHorarios={(atividadeId) => {
            setGerenciandoGrupos(false);
            abrirPagina(atividadeId);
          }}
        />
      )}
    </div>
  );
}

function linhaDoServico(agenda: AgendaDaIdentidade, servicoId: string): { servico: ServicoOferecido; atividade: AtividadeDaAgenda; indice: number } | null {
  for (const atividade of agenda.atividades) {
    const indice = atividade.servicosOferecidos.findIndex((servico) => servico.id === servicoId);
    const servico = atividade.servicosOferecidos[indice];
    if (servico) return { servico, atividade, indice };
  }
  return null;
}

const textoHorarios = (atividade: AtividadeDaAgenda) => (atividade.periodos.length === 0 ? "Sem horários definidos" : resumoHorarios(atividade.periodos).join("; "));

/* ---------- Tabela ---------- */

const COLUNAS = "md:grid-cols-[minmax(0,1fr)_7.5rem_6.5rem_8rem_7.5rem]";

function TabelaDeServicos({
  grupos,
  agrupar,
  pesquisa,
  aplicar,
  pendente,
  aoEditar,
  aoNovoNaCategoria,
  aoHorariosDoGrupo,
  aberto,
  aoAlternar,
}: Omit<PropsAgenda, "agenda"> & {
  grupos: ReturnType<typeof gruposDeServicos>;
  agrupar: boolean;
  pesquisa: string;
  aberto: (grupoId: string) => boolean;
  aoAlternar: (grupoId: string) => void;
  aoEditar: (id: string) => void;
  aoNovoNaCategoria: (atividadeId: string) => void;
  aoHorariosDoGrupo: (atividadeId: string) => void;
}) {
  return (
    <div role="table" aria-label="Serviços" data-tabela-servicos className="overflow-hidden rounded-jaa border border-borda">
      <div role="row" className={`hidden gap-3 border-b border-borda bg-superficie-suave px-4 py-2 text-xs font-medium uppercase tracking-wide text-conteudo-suave md:grid ${COLUNAS}`}>
        <span role="columnheader">Serviço</span>
        <span role="columnheader" className="text-right">
          Preço
        </span>
        <span role="columnheader" className="text-right">
          Duração
        </span>
        <span role="columnheader">Situação</span>
        <span role="columnheader" className="sr-only">
          Ações
        </span>
      </div>
      {grupos.map((grupo) => {
        const id = grupo.atividade.id;
        const nome = grupo.atividade.nome;
        const vazio = grupo.atividade.servicosOferecidos.length === 0;
        const linhas = grupo.linhas.map((linha) => (
          <LinhaDoServico key={linha.servico.id} servico={linha.servico} atividade={linha.atividade} indice={linha.indice} podeOrdenar={pesquisa.trim() === ""} aplicar={aplicar} pendente={pendente} aoEditar={() => aoEditar(linha.servico.id)} />
        ));
        // Um grupo só: lista simples, sem cabeçalho nem recolher.
        if (!agrupar) {
          return (
            <div key={id} role="rowgroup" data-categoria-servicos={id}>
              {linhas}
            </div>
          );
        }
        const estaAberto = aberto(id);
        const idCorpo = `grupo-servicos-${id}`;
        return (
          <div key={id} role="rowgroup" data-categoria-servicos={id} data-aberto={estaAberto}>
            {/* O cabeçalho inteiro alterna; as ações à direita fazem só o que dizem (sem alternar). */}
            <div role="row" data-rotulo-grupo={id} onClick={() => aoAlternar(id)} className="flex cursor-pointer items-center gap-1 border-b border-borda bg-superficie-suave py-0.5 pl-1 pr-2 hover:bg-realce/70">
              <span role="cell" className="flex min-w-0 flex-1">
                <button
                  type="button"
                  data-alternar-grupo={id}
                  aria-expanded={estaAberto}
                  aria-controls={idCorpo}
                  title={estaAberto ? "Recolher grupo" : "Expandir grupo"}
                  onClick={(evento) => {
                    evento.stopPropagation();
                    aoAlternar(id);
                  }}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-jaa-compacto px-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-conteudo sm:min-h-10"
                >
                  <IconeSetaBaixo aria-hidden="true" className={`h-4 w-4 shrink-0 text-conteudo-suave transition-transform duration-200 motion-reduce:transition-none ${estaAberto ? "" : "-rotate-90"}`} />
                  <span className="min-w-0 font-semibold text-conteudo [overflow-wrap:anywhere]">{nome}</span>
                  <span className="shrink-0 text-xs text-conteudo-suave">{vazio ? "Vazio" : quantosServicos(grupo.atividade.servicosOferecidos.length)}</span>
                  {grupo.atividade.origem === "catalogo" && <Selo>Perfil profissional</Selo>}
                  <span className="sr-only">{estaAberto ? ", recolher grupo" : ", expandir grupo"}</span>
                </button>
              </span>
              <span role="cell" className="flex shrink-0 items-center" onClick={(evento) => evento.stopPropagation()}>
                <BotaoIcone data-horarios-do-grupo={id} aria-label={`Configurar horários de ${nome}`} title="Configurar horários" onClick={() => aoHorariosDoGrupo(id)}>
                  <IconeRelogio className="h-4 w-4" />
                </BotaoIcone>
                {/* Grupo vazio: o "adicionar" fica no corpo dele, uma vez só (o espaço fica, para os ícones alinharem). */}
                {vazio && <span aria-hidden="true" className="h-11 w-11 shrink-0 sm:h-9 sm:w-9" />}
                {!vazio && (
                  <BotaoIcone data-novo-na-categoria={id} aria-label={`Adicionar serviço ao grupo ${nome}`} title="Adicionar serviço ao grupo" disabled={pendente !== null} onClick={() => aoNovoNaCategoria(id)}>
                    <IconeMais className="h-4 w-4" />
                  </BotaoIcone>
                )}
              </span>
            </div>
            {/* Transição discreta pela altura (grid 0fr↔1fr); recolhido, o conteúdo sai do teclado e do leitor de tela. */}
            <div id={idCorpo} inert={!estaAberto} className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${estaAberto ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
              <div className="min-h-0 overflow-hidden">
                {linhas}
                {vazio && (
                  <div role="row" className="border-b border-borda px-4 py-1.5">
                    <span role="cell">
                      <Botao data-novo-na-categoria={id} aparencia="discreto" className="-ml-2 !px-2 text-marca-forte" disabled={pendente !== null} onClick={() => aoNovoNaCategoria(id)}>
                        <IconeMais className="h-4 w-4" /> Adicionar o primeiro serviço
                      </Botao>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {grupos.length === 0 && (
        <p data-sem-resultado-servicos role="status" className="px-4 py-6 text-center text-sm text-conteudo-suave">
          Nenhum serviço encontrado para “{pesquisa.trim()}”.
        </p>
      )}
    </div>
  );
}

function LinhaDoServico({
  servico,
  atividade,
  indice,
  podeOrdenar,
  aplicar,
  pendente,
  aoEditar,
}: Omit<PropsAgenda, "agenda"> & { servico: ServicoOferecido; atividade: AtividadeDaAgenda; indice: number; podeOrdenar: boolean; aoEditar: () => void }) {
  const ids = atividade.servicosOferecidos.map((item) => item.id);
  const mover = (passo: 1 | -1) => {
    const nova = moverServico(ids, indice, passo);
    if (nova) void aplicar(OPERACOES_DA_AGENDA.ordenarServicos(atividade.id, nova), { chave: `ordem-${atividade.id}` });
  };
  return (
    <div
      role="row"
      data-servico-oferecido={servico.id}
      className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 border-b border-borda px-4 py-1.5 last:border-b-0 md:gap-3 ${COLUNAS} ${servico.ativo ? "" : "bg-superficie-suave/50"}`}
    >
      <div role="cell" className="min-w-0">
        <button type="button" onClick={aoEditar} className="flex w-full min-w-0 flex-col items-start rounded-jaa-compacto py-1 text-left hover:underline focus-visible:underline">
          <span className={`font-medium [overflow-wrap:anywhere] ${servico.ativo ? "text-conteudo" : "text-conteudo-suave"}`}>{servico.nome}</span>
          {servico.descricao && <span className="hidden max-w-full truncate text-xs text-conteudo-suave md:block">{servico.descricao}</span>}
          <span className="text-sm text-conteudo-suave md:hidden">
            {precoEDuracao(servico)}
            {!servico.ativo && " · Inativo"}
          </span>
        </button>
      </div>
      <div role="cell" className="hidden text-right text-sm tabular-nums text-conteudo md:block">
        {formatarPrecoCentavos(servico.precoCentavos)}
      </div>
      <div role="cell" className="hidden text-right text-sm text-conteudo md:block">
        {formatarDuracaoMinutos(servico.duracaoMinutos)}
      </div>
      <div role="cell" className="flex items-center gap-2">
        <Interruptor
          id={`servico-${servico.id}-ativo`}
          rotulo={`${servico.nome}: ${servico.ativo ? "ativo" : "inativo"}`}
          somenteControle
          ligado={servico.ativo}
          disabled={pendente !== null}
          aoMudar={(ativo) => void aplicar(OPERACOES_DA_AGENDA.editarServico(atividade.id, servico.id, { ativo }), { sucesso: ativo ? "Serviço ativado" : "Serviço desativado", chave: `servico-${servico.id}-ativo` })}
        />
        <span className={`hidden text-sm md:inline ${servico.ativo ? "text-conteudo" : "text-conteudo-suave"}`}>{servico.ativo ? "Ativo" : "Inativo"}</span>
      </div>
      <div role="cell" className="flex items-center justify-end gap-1">
        {podeOrdenar && (
          <span className="hidden md:contents">
            <BotaoIcone aria-label={`Subir ${servico.nome}`} title="Subir" disabled={indice === 0 || pendente !== null} onClick={() => mover(-1)}>
              <IconeSetaBaixo className="h-4 w-4 rotate-180" />
            </BotaoIcone>
            <BotaoIcone aria-label={`Descer ${servico.nome}`} title="Descer" disabled={indice === ids.length - 1 || pendente !== null} onClick={() => mover(1)}>
              <IconeSetaBaixo className="h-4 w-4" />
            </BotaoIcone>
          </span>
        )}
        <BotaoIcone data-editar-servico={servico.id} aparencia="secundario" aria-label={`Editar ${servico.nome}`} title="Editar" onClick={aoEditar}>
          <IconeLapis className="h-4 w-4" />
        </BotaoIcone>
      </div>
    </div>
  );
}

/* ---------- Horários: seção própria, uma linha por categoria ---------- */

function SecaoHorarios({
  agenda,
  agrupar,
  aoConfigurar,
  recolhida,
  aoAlternar,
}: {
  agenda: AgendaDaIdentidade;
  agrupar: boolean;
  aoConfigurar: (atividadeId: string) => void;
  recolhida: boolean;
  aoAlternar: () => void;
}) {
  return (
    <section aria-labelledby="titulo-horarios-atendimento" data-secao-horarios data-aberta={!recolhida} className="flex flex-col gap-2">
      <h2 id="titulo-horarios-atendimento" className="text-base font-bold text-conteudo">
        <button
          type="button"
          data-alternar-horarios
          aria-expanded={!recolhida}
          aria-controls="painel-horarios-atendimento"
          title={recolhida ? "Mostrar horários" : "Ocultar horários"}
          onClick={aoAlternar}
          className="-ml-2 flex min-h-11 items-center gap-2 rounded-jaa-compacto px-2 text-left hover:bg-realce focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-conteudo sm:min-h-9"
        >
          <IconeSetaBaixo aria-hidden="true" className={`h-4 w-4 shrink-0 text-conteudo-suave transition-transform duration-200 motion-reduce:transition-none ${recolhida ? "-rotate-90" : ""}`} />
          Horários de atendimento
        </button>
      </h2>
      <div id="painel-horarios-atendimento" inert={recolhida} className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${recolhida ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
      <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
      <p className="text-sm text-conteudo-suave">{agrupar ? "Cada grupo tem os seus dias e horários." : "Quando os clientes podem agendar seus serviços."}</p>
      <ul className="flex flex-col divide-y divide-borda rounded-jaa border border-borda bg-superficie-suave/40">
        {agenda.atividades.map((atividade) => {
          const situacao = situacaoDaCategoria(atividade);
          return (
            <li key={atividade.id} data-horarios-categoria={atividade.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
              <IconeRelogio className="hidden h-5 w-5 shrink-0 text-conteudo-suave sm:block" aria-hidden="true" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {agrupar && (
                  <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-conteudo">
                    {atividade.nome}
                    {atividade.origem === "catalogo" && <Selo>Perfil profissional</Selo>}
                  </span>
                )}
                <span className="text-sm text-conteudo">{textoHorarios(atividade)}</span>
                <span className={`text-xs ${situacao === "recebendo" ? "text-marca-forte" : "font-medium text-aviso"}`}>{TEXTO_SITUACAO_CATEGORIA[situacao]}</span>
              </div>
              <Botao data-configurar-categoria={atividade.id} aparencia="secundario" className="self-start sm:self-auto" aria-label={`Configurar horários e agendamento${agrupar ? ` de ${atividade.nome}` : ""}`} onClick={() => aoConfigurar(atividade.id)}>
                Configurar
              </Botao>
            </li>
          );
        })}
      </ul>
      </div>
      </div>
    </section>
  );
}

/* ---------- Cadastro e edição (modal compacto) ---------- */

const NOVA_CATEGORIA = "__nova";

function rotuloOrigem(origem: OrigemHorarios): string {
  if (origem.tipo === "copiar") return `Iguais aos de ${origem.atividade.nome}`;
  if (origem.tipo === "padrao") return "Segunda a sexta, 08:00–18:00";
  return "Definir depois (ninguém agenda até lá)";
}

function FormularioServico({
  agenda,
  aplicar,
  pendente,
  erroAcao,
  linha,
  atividadeInicial,
  oculto,
  embutido,
  aoConfigurarHorarios,
  aoFechar,
}: PropsAgenda & {
  erroAcao: string | null;
  linha: { servico: ServicoOferecido; atividade: AtividadeDaAgenda; indice: number } | null;
  atividadeInicial: string | null;
  // Enquanto a página de horários está aberta: nada na tela, mas o rascunho continua aqui.
  oculto: boolean;
  // Dentro de uma folha (convite): o formulário no lugar da lista, sem janela por cima.
  embutido: boolean;
  aoConfigurarHorarios: (atividadeId: string) => void;
  aoFechar: () => void;
}) {
  const servico = linha?.servico ?? null;
  const [rascunho, setRascunho] = useState<RascunhoServico>(servico ? rascunhoDoServico(servico) : RASCUNHO_SERVICO_VAZIO);
  const [ativo, setAtivo] = useState(servico?.ativo ?? true);
  const [erros, setErros] = useState<ErrosRascunhoServico>({});
  const sugerida = atividadeInicial ?? agenda.atividades.find((atividade) => atividade.nome === categoriaSugerida(agenda))?.id ?? NOVA_CATEGORIA;
  const [categoria, setCategoria] = useState(sugerida);
  const [nomeCategoria, setNomeCategoria] = useState("");
  const opcoes = opcoesDeHorarios(agenda);
  const [origem, setOrigem] = useState(chaveDaOrigem(opcoes[0] ?? { tipo: "padrao" }));
  const [permitir, setPermitir] = useState(true);
  const [tentouSalvar, setTentouSalvar] = useState(false);
  const [confirmando, setConfirmando] = useState<"excluir" | "descartar" | null>(null);
  // Saída pedida de fora (fechar a folha do convite): depois de "Descartar", segue para onde ia.
  const [continuarSaida, setContinuarSaida] = useState<(() => void) | null>(null);
  const chave = servico ? `servico-${servico.id}-salvar` : "servico-novo";
  const chaveExcluir = servico ? `servico-${servico.id}-excluir` : "";

  const escolhida = agenda.atividades.find((atividade) => atividade.id === categoria);
  const destino = servico && linha ? ({ tipo: "existente", atividade: linha.atividade } as const) : escolhida ? ({ tipo: "existente", atividade: escolhida } as const) : destinoDoServico(agenda, nomeCategoria);
  const semEspaco = servico ? null : motivoSemEspaco(agenda, destino);
  const alterado = rascunhoAlterado(rascunho, servico) || (servico !== null && ativo !== servico.ativo) || (!servico && nomeCategoria.trim() !== "");
  const campo = (nome: keyof RascunhoServico) => (evento: { target: { value: string } }) => setRascunho({ ...rascunho, [nome]: evento.target.value });
  const escolhaHorarios = opcoes.find((opcao) => chaveDaOrigem(opcao) === origem);

  async function salvar() {
    setTentouSalvar(true);
    const lido = interpretarRascunhoServico(rascunho);
    setErros(lido.ok ? {} : lido.erros);
    if (!lido.ok || semEspaco) return;
    if (servico && linha) {
      if (await aplicar(OPERACOES_DA_AGENDA.editarServico(linha.atividade.id, servico.id, { ...lido.entrada, ativo }), { sucesso: "Serviço salvo", chave })) aoFechar();
      return;
    }
    const requisicao = cadastrarServico(
      { criarAtividade, editarAtividade, removerAtividade, salvarHorarios: OPERACOES_DA_AGENDA.salvarHorarios, adicionarServico: OPERACOES_DA_AGENDA.adicionarServico },
      { agenda, destino, servico: lido.entrada, periodos: periodosDaOrigem(escolhaHorarios ?? { tipo: "depois" }), permitirAgendamento: permitir },
    );
    if (await aplicar(requisicao, { sucesso: "Serviço adicionado", chave })) aoFechar();
  }

  const pedirFechar = () => (alterado ? setConfirmando("descartar") : aoFechar());
  useEffect(() => {
    if (!embutido || !alterado || oculto) return;
    return protegerSaida((continuar) => {
      setContinuarSaida(() => continuar);
      setConfirmando("descartar");
    });
  }, [embutido, alterado, oculto]);
  if (oculto) return null;

  const idFormulario = "formulario-servico";
  const corpo = (
    <form
      id={idFormulario}
      data-formulario-servico={servico?.id ?? "novo"}
      aria-label={servico ? `Editar ${servico.nome}` : "Novo serviço"}
      className="flex flex-col gap-4"
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      <CampoTexto id="servico-nome" rotulo="Nome do serviço" placeholder="Ex.: Corte" autoFocus={!servico} maxLength={60} value={rascunho.nome} onChange={campo("nome")} erro={erros.nome ?? null} />
      {/* Preço, duração e unidade numa linha, cada um do tamanho do que guarda. */}
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,0.8fr)_minmax(0,1.1fr)] gap-3">
        <CampoTexto
          id="servico-preco"
          rotulo="Preço (R$)"
          placeholder="0,00"
          inputMode="decimal"
          value={rascunho.preco}
          onChange={campo("preco")}
          onBlur={() => setRascunho({ ...rascunho, preco: precoArrumado(rascunho.preco) })}
          erro={erros.preco ?? null}
        />
        <CampoTexto
          id="servico-duracao"
          rotulo="Duração"
          inputMode="numeric"
          maxLength={3}
          value={rascunho.duracao}
          onChange={(evento) => setRascunho({ ...rascunho, duracao: evento.target.value.replace(/\D/g, "") })}
          erro={erros.duracao ?? null}
          {...(resumoDuracaoDigitada(rascunho) ? { dica: resumoDuracaoDigitada(rascunho) ?? "" } : {})}
        />
        <CampoSelecao id="servico-unidade" rotulo="Unidade" value={rascunho.unidadeDuracao} onChange={(evento) => setRascunho({ ...rascunho, unidadeDuracao: UNIDADES_DURACAO.find((unidade) => unidade === evento.target.value) ?? "minutos" })}>
          <option value="minutos">Minutos</option>
          <option value="horas">Horas</option>
        </CampoSelecao>
      </div>

      {!servico && agenda.atividades.length > 0 && (
        <CampoSelecao id="servico-categoria" rotulo="Grupo (opcional)" value={categoria} onChange={(evento) => setCategoria(evento.target.value)}>
          {agenda.atividades.map((atividade) => (
            <option key={atividade.id} value={atividade.id}>
              {atividade.nome}
            </option>
          ))}
          <option value={NOVA_CATEGORIA}>Novo grupo…</option>
        </CampoSelecao>
      )}
      {!servico && categoria === NOVA_CATEGORIA && (
        <CampoTexto
          id="servico-nova-categoria"
          rotulo={agenda.atividades.length > 0 ? "Nome do novo grupo" : "Grupo (opcional)"}
          placeholder="Ex.: Cabelo"
          dica={agenda.atividades.length > 0 ? undefined : "Sem grupo, o serviço entra em “Serviços”."}
          maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
          value={nomeCategoria}
          onChange={(evento) => setNomeCategoria(evento.target.value)}
          erro={tentouSalvar && nomeCategoria.trim() !== "" && !nomeAtividadeAgendaSchema.safeParse(nomeCategoria).success ? "Nome de grupo inválido." : null}
        />
      )}
      {servico && linha && mostrarCategorias(agenda) && (
        <p className="text-sm text-conteudo-suave">
          Grupo: <span className="text-conteudo">{linha.atividade.nome}</span>
        </p>
      )}
      <CampoTextoLongo id="servico-descricao" rotulo="Descrição (opcional)" compacto rows={2} maxLength={300} value={rascunho.descricao} onChange={campo("descricao")} erro={erros.descricao ?? null} />

      {destino.tipo === "existente" ? (
        // Na folha do convite não há página de horários: só o resumo.
        <ResumoHorarios atividade={destino.atividade} aoConfigurar={() => aoConfigurarHorarios(destino.atividade.id)} />
      ) : (
        <div data-agendamento-nova-categoria className="flex flex-col gap-3 rounded-jaa bg-superficie-suave/60 p-3">
          <CampoSelecao
            id="servico-horarios"
            rotulo="Horários de atendimento"
            dica={escolhaHorarios?.tipo === "copiar" ? textoHorarios(escolhaHorarios.atividade) : escolhaHorarios?.tipo === "padrao" ? "Sábado e domingo fechado. Dá para ajustar depois." : "O grupo fica sem horários até você definir."}
            value={origem}
            onChange={(evento) => setOrigem(evento.target.value)}
          >
            {opcoes.map((opcao) => (
              <option key={chaveDaOrigem(opcao)} value={chaveDaOrigem(opcao)}>
                {rotuloOrigem(opcao)}
              </option>
            ))}
          </CampoSelecao>
          <Interruptor id="servico-permitir" rotulo="Clientes podem agendar" ligado={permitir} aoMudar={setPermitir} />
        </div>
      )}

      {servico && <Interruptor id="servico-ativo" rotulo="Serviço ativo" descricao="Inativo, fica guardado e sai do que os clientes veem." ligado={ativo} aoMudar={setAtivo} />}

      {semEspaco && <Aviso tom="atencao">{semEspaco}</Aviso>}
      {tentouSalvar && erroAcao && pendente === null && <Aviso tom="erro">{erroAcao}</Aviso>}
    </form>
  );

  const rodape = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {servico ? (
        <button type="button" data-excluir-servico onClick={() => setConfirmando("excluir")} className="min-h-11 text-sm text-conteudo-suave underline-offset-2 hover:text-perigo hover:underline sm:min-h-9">
          Excluir serviço
        </button>
      ) : (
        <span />
      )}
      <div className="flex gap-2">
        <Botao aparencia="discreto" disabled={pendente === chave} onClick={pedirFechar}>
          Cancelar
        </Botao>
        <Botao type="submit" form={idFormulario} data-salvar-servico carregando={pendente === chave} disabled={pendente !== null || (servico !== null && !alterado)}>
          Salvar serviço
        </Botao>
      </div>
    </div>
  );

  const confirmacoes = (
    <>
      {confirmando === "excluir" && servico && linha && (
        <DialogoConfirmacao
          titulo={`Excluir ${servico.nome}?`}
          texto="O serviço some da agenda. Com agendamentos, propostas de profissionais ou fila de espera ele não pode ser excluído: desative-o."
          rotuloConfirmar="Excluir"
          perigosa
          ocupado={pendente === chaveExcluir}
          erro={pendente === null ? erroAcao : null}
          aoCancelar={() => setConfirmando(null)}
          aoConfirmar={() =>
            void aplicar(OPERACOES_DA_AGENDA.excluirServico(linha.atividade.id, servico.id), { sucesso: "Serviço excluído", chave: chaveExcluir }).then((nova) => {
              if (nova) aoFechar();
              else setTentouSalvar(true);
            })
          }
        />
      )}
      {confirmando === "descartar" && (
        <DialogoConfirmacao
          titulo="Descartar alterações?"
          texto="O que você digitou não foi salvo."
          rotuloConfirmar="Descartar"
          rotuloCancelar="Continuar editando"
          aoCancelar={() => {
            setConfirmando(null);
            setContinuarSaida(null);
          }}
          aoConfirmar={() => {
            aoFechar();
            continuarSaida?.();
          }}
        />
      )}
    </>
  );

  const titulo = servico ? "Editar serviço" : "Novo serviço";
  if (embutido) {
    return (
      <div data-painel-servicos className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <BotaoIcone aria-label="Voltar aos serviços" title="Voltar aos serviços" onClick={pedirFechar}>
            <IconeVoltar className="h-5 w-5" />
          </BotaoIcone>
          <h3 className="truncate text-base font-bold text-conteudo">{titulo}</h3>
        </div>
        {corpo}
        <div className="border-t border-borda pt-4">{rodape}</div>
        {confirmacoes}
      </div>
    );
  }
  return (
    // Com uma confirmação aberta, o Esc/fundo fecham a confirmação — não a janela.
    <Janela rotulo={titulo} titulo={titulo} subtitulo={servico ? servico.nome : undefined} largura="compacta" aoFechar={confirmando ? () => setConfirmando(null) : pedirFechar} rodape={rodape}>
      {corpo}
      {confirmacoes}
    </Janela>
  );
}

/** Os horários que valem para o serviço (os da categoria), com o caminho para configurar — destacado quando ninguém consegue agendar. */
function ResumoHorarios({ atividade, aoConfigurar }: { atividade: AtividadeDaAgenda; aoConfigurar: () => void }) {
  const situacao = situacaoDaCategoria(atividade);
  const recebe = situacao === "recebendo";
  return (
    <button
      type="button"
      data-horarios-do-servico
      aria-label={`Horários de atendimento: ${TEXTO_SITUACAO_CATEGORIA[situacao]}. Configurar horários e agendamento`}
      onClick={aoConfigurar}
      className={`flex w-full items-center gap-3 rounded-jaa border px-3 py-2.5 text-left hover:bg-realce ${recebe ? "border-borda" : "border-aviso/40 bg-aviso/5"}`}
    >
      <IconeRelogio className="h-5 w-5 shrink-0 text-conteudo-suave" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium text-conteudo">Horários de atendimento</span>
        <span className="line-clamp-2 text-xs text-conteudo-suave">{textoHorarios(atividade)}</span>
        <span className={`text-xs ${recebe ? "text-marca-forte" : "font-medium text-aviso"}`}>{TEXTO_SITUACAO_CATEGORIA[situacao]}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-marca-forte">
        Configurar
        <IconeSeta className="h-4 w-4" aria-hidden="true" />
      </span>
    </button>
  );
}

/** O que o cliente vê ao tocar em "Agendar": só serviços ativos de categorias que recebem agendamento. */
function PreviaDoCliente({ agenda }: { agenda: AgendaDaIdentidade }) {
  const visiveis = agenda.atividades.filter((atividade) => situacaoDaCategoria(atividade) === "recebendo").flatMap((atividade) => atividade.servicosOferecidos.filter((servico) => servico.ativo).map((servico) => ({ servico, atividade })));
  return (
    <details data-previa-servicos className="text-sm">
      <summary className="cursor-pointer text-conteudo-suave hover:text-conteudo">Como o cliente vê ao agendar</summary>
      <div className="mt-2 flex max-w-sm flex-col gap-2 rounded-jaa border border-borda p-3">
        {visiveis.map(({ servico, atividade }) => (
          <div key={servico.id} className="flex justify-between gap-2 border-b border-borda pb-2 last:border-0 last:pb-0">
            <span className="flex min-w-0 flex-col">
              <span className="text-conteudo">{servico.nome}</span>
              <span className="text-xs text-conteudo-suave">
                {formatarDuracaoMinutos(servico.duracaoMinutos)} · {atividade.nome}
              </span>
            </span>
            <span className="shrink-0 text-conteudo">{formatarPrecoCentavos(servico.precoCentavos)}</span>
          </div>
        ))}
        {visiveis.length === 0 && <p className="text-conteudo-suave">Nenhum serviço disponível para agendar ainda.</p>}
      </div>
    </details>
  );
}
