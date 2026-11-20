"use client";

import {
  FILTROS_POR_TIPO_BUSCA,
  FILTROS_TIPO_BUSCA,
  ROTULO_FILTRO_TIPO_BUSCA,
  TEXTO_BUSCA_AMPLIADA,
  TEXTO_SUGESTOES_ATIVIDADE,
  TITULO_SUGESTOES_ATIVIDADE,
  blocosComResultado as comResultadoReal,
  rotuloDoBloco,
  rotuloDoFiltro,
  sugestoesDeAtividade,
  textoBuscaSemLocal,
  textoBuscaSemResultados,
  type BlocoBusca,
  type FiltroTipoBusca,
  type FiltrosBusca,
  type IntencaoProfissional,
  type ItemServicoBusca,
  type LocalBusca,
  type ResultadoBusca,
  type TipoBlocoBusca,
} from "@jaa/contratos";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { IconeBusca, IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, Carregando } from "@/components/ui/primitivos";
import { abrirAgendar } from "@/features/agendar/lib/abrir-agendar";
import { BuscaProfissionais } from "@/features/busca-profissionais/components/busca-profissionais";
import { FluxoAgendarEquipe } from "@/features/equipe/components/fluxo-agendar-equipe";
import { salvarContato } from "@/features/contatos/lib/api-contatos";
import { useBuscaUnificada } from "../hooks/use-busca-unificada";
import { guardarEscolhaDoLocal, lerEscolhaDoLocal } from "../lib/local-da-busca";
import { aoTocarServico, type DestinoDaBusca } from "../lib/destino-da-busca";
import { comoLocalCadastrado, localEfetivo, type LocalCadastrado } from "../lib/locais-cadastrados";
import { CartaoEmpresa, CartaoPessoa, CartaoProduto, CartaoProfissional, CartaoServico } from "./cartoes-da-busca";
import { FiltrosDaBusca } from "./filtros-da-busca";
import { EscolherLocal, useLocaisCadastrados } from "./local-da-busca";

/*
 * RESULTADOS DA BUSCA, na área central (onde fica a conversa): a coluna lateral continua com o campo e a
 * navegação, sem espremer card nenhum. No celular esta área é a tela inteira e traz o próprio campo.
 *
 * Em "Todos": até 3 cards por bloco, o TOTAL real entre parênteses e "Ver todas"; categoria sem resultado não
 * aparece, e as atividades sugeridas têm seção própria (são atalho, não resultado). As abas mostram os totais
 * reais. Dentro de um tipo: a lista paginada e os filtros dele, fechados por padrão.
 */

export type { DestinoDaBusca };

export function AreaBusca({
  identidadeId,
  termo,
  aoMudarTermo,
  aoFechar,
  aoAbrir,
  aoSalvarContato,
  podeAgendar = false,
}: {
  identidadeId: string;
  // Agindo como PESSOA: serviço agendável abre o agendar direto (empresa não marca como cliente).
  podeAgendar?: boolean;
  termo: string;
  aoMudarTermo: (termo: string) => void;
  aoFechar: () => void;
  aoAbrir: (destino: DestinoDaBusca) => void;
  aoSalvarContato?: (() => void) | undefined;
}) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  const [tipo, setTipo] = useState<FiltroTipoBusca>("todos");
  const [filtrosPorTipo, setFiltrosPorTipo] = useState<Partial<Record<FiltroTipoBusca, FiltrosBusca>>>({});
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [escolhendoLocal, setEscolhendoLocal] = useState(false);
  // A escolha é DA IDENTIDADE que a fez: trocando de conta/identidade, vale a escolha guardada da nova.
  const [escolha, setEscolha] = useState<{ dono: string; valor: { local: LocalCadastrado | null } | null }>(() => ({ dono: identidadeId, valor: lerEscolhaDoLocal(identidadeId) }));
  const escolhido = escolha.dono === identidadeId ? escolha.valor : lerEscolhaDoLocal(identidadeId);
  const [vistosComoContato, setVistosComoContato] = useState<string[]>([]);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [envioEmGrupo, setEnvioEmGrupo] = useState<IntencaoProfissional | null>(null);
  const [agendandoEquipe, setAgendandoEquipe] = useState<{ empresaIdentidadeId: string; ofertaId: string | null } | null>(null);
  const { locais: cadastrados, removerEndereco } = useLocaisCadastrados();

  // Sem escolha ainda: o primeiro lugar cadastrado serve de sugestão. Nunca GPS sem a pessoa pedir.
  const local = localEfetivo(escolhido, cadastrados);
  const filtros = filtrosPorTipo[tipo] ?? VAZIO;

  const { resposta, buscando, carregandoMais, erro, carregarMais, valido, totais } = useBuscaUnificada({ termo, tipo, local, filtros });

  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Só no celular este campo existe na tela: é para ele que o foco vai ao abrir.
    if (campo.current && campo.current.offsetParent !== null) campo.current.focus();
  }, []);

  function escolherLocal(novo: LocalBusca | LocalCadastrado | null) {
    const local = novo ? comoLocalCadastrado(novo) : null;
    setEscolha({ dono: identidadeId, valor: { local } });
    guardarEscolhaDoLocal(identidadeId, local);
    setEscolhendoLocal(false);
  }

  function tocarServico(item: ItemServicoBusca) {
    const destino = aoTocarServico(item, podeAgendar);
    if (destino.tipo !== "agendar") return aoAbrir(destino);
    const { modo, prestador, servicoId } = destino.agendar;
    if (modo === "equipe") setAgendandoEquipe({ empresaIdentidadeId: prestador.identidadeId, ofertaId: servicoId });
    else abrirAgendar({ identidadeId: prestador.identidadeId, nomeExibicao: prestador.nomeExibicao, nomeUsuario: prestador.nomeUsuario }, { servicoId });
  }

  function trocarTipo(novo: FiltroTipoBusca) {
    setTipo(novo);
    setFiltrosAbertos(false);
  }

  function comoContato(item: ResultadoBusca): ResultadoBusca {
    return vistosComoContato.includes(item.identidade.identidadeId) ? { ...item, ehContato: true } : item;
  }

  async function salvar(identidadeAlvo: string) {
    if (visitante) {
      exigirConta("Para salvar contatos, você precisa de uma conta no Jaaa.");
      return;
    }
    setSalvando(identidadeAlvo);
    const resultado = await salvarContato(identidadeAlvo);
    setSalvando(null);
    if (!resultado.ok) {
      setErroSalvar(resultado.mensagem);
      return;
    }
    setErroSalvar(null);
    setVistosComoContato((atual) => [...atual, identidadeAlvo]);
    aoSalvarContato?.();
  }

  const botaoSalvar = (alvo: string, nome: string, ehContato: boolean) =>
    ehContato || vistosComoContato.includes(alvo) ? undefined : (
      <button
        type="button"
        data-salvar-contato={alvo}
        disabled={salvando === alvo}
        onClick={() => void salvar(alvo)}
        aria-label={`Salvar ${nome} nos contatos`}
        className="shrink-0 rounded-jaa-compacto border border-borda px-3 py-1.5 text-xs font-medium text-conteudo transition-colors hover:bg-realce disabled:opacity-50"
      >
        Salvar
      </button>
    );

  function cardsDe(bloco: BlocoBusca): ReactNode {
    switch (bloco.tipo) {
      case "pessoas":
        return bloco.itens.map((item) => {
          const visto = comoContato(item);
          return <CartaoPessoa key={item.identidade.identidadeId} item={visto} aoTocar={() => aoAbrir({ tipo: "conversa", nomeUsuario: item.identidade.nomeUsuario })} acao={botaoSalvar(item.identidade.identidadeId, item.identidade.nomeExibicao, visto.ehContato)} />;
        });
      case "empresas":
        return bloco.itens.map((item) => (
          <CartaoEmpresa
            key={item.identidade.identidadeId}
            item={item}
            aoTocar={() => aoAbrir(item.temCatalogo ? { tipo: "cardapio", nomeUsuario: item.identidade.nomeUsuario } : { tipo: "conversa", nomeUsuario: item.identidade.nomeUsuario })}
            acao={botaoSalvar(item.identidade.identidadeId, item.identidade.nomeExibicao, item.ehContato)}
          />
        ));
      case "profissionais":
        return bloco.itens.map((item) => <CartaoProfissional key={item.identidadeId} item={item} aoTocar={() => aoAbrir({ tipo: "conversa", nomeUsuario: item.nomeUsuario })} />);
      case "servicos":
        return bloco.itens.map((item) => <CartaoServico key={item.chave} item={item} aoTocar={() => tocarServico(item)} />);
      case "produtos":
        return bloco.itens.map((item) => <CartaoProduto key={item.produtoId} item={item} aoTocar={() => aoAbrir({ tipo: "cardapio", nomeUsuario: item.empresa.nomeUsuario, produtoId: item.produtoId })} />);
    }
  }

  const blocos = resposta?.blocos ?? [];
  const blocosComResultado = comResultadoReal(blocos);
  const sugestoes = tipo === "todos" ? sugestoesDeAtividade(blocos) : [];
  const faltaLocal = blocos.some((bloco) => bloco.precisaDeLocal);
  const ampliou = blocos.some((bloco) => bloco.ampliado);
  const oficiais = resposta?.oficiais ?? [];
  const indisponiveis = blocos.filter((bloco) => bloco.indisponivel);
  const nadaEncontrado = resposta !== null && !buscando && blocosComResultado.length === 0 && oficiais.length === 0 && indisponiveis.length === 0;
  const blocoUnico = tipo !== "todos" ? blocos.find((bloco) => bloco.tipo === tipo) : undefined;
  const semLocalNaAba = !local ? textoBuscaSemLocal(blocoUnico) : null;
  const aceitaFiltros = tipo !== "todos" && tipo !== "pessoas" && FILTROS_POR_TIPO_BUSCA[tipo].length > 0;

  function escolherIntencao(intencao: IntencaoProfissional) {
    setTipo("profissionais");
    setFiltrosPorTipo((atual) => {
      const novos = { ...atual.profissionais };
      if (intencao.servicoId) novos.servicoId = intencao.servicoId;
      if (intencao.especialidadeId) novos.especialidadeId = intencao.especialidadeId;
      else delete novos.especialidadeId;
      if (intencao.opcaoId) novos.opcaoId = intencao.opcaoId;
      else delete novos.opcaoId;
      return { ...atual, profissionais: novos };
    });
  }

  function limparIntencao() {
    setFiltrosPorTipo((atual) => {
      const novos = { ...atual.profissionais };
      delete novos.servicoId;
      delete novos.especialidadeId;
      delete novos.opcaoId;
      return { ...atual, profissionais: novos };
    });
  }

  const filtroDeAtividade = filtrosPorTipo.profissionais?.servicoId;

  function intencoesDe(intencoes: readonly IntencaoProfissional[]): ReactNode {
    if (intencoes.length === 0) return null;
    return (
      <div data-intencoes-profissionais className="flex flex-wrap gap-1.5">
        {intencoes.map((intencao) => {
          const ativa = filtroDeAtividade === intencao.servicoId && (filtrosPorTipo.profissionais?.especialidadeId ?? null) === intencao.especialidadeId && (filtrosPorTipo.profissionais?.opcaoId ?? null) === intencao.opcaoId;
          return (
            <button
              key={`${intencao.servicoId}|${intencao.especialidadeId ?? ""}|${intencao.opcaoId ?? ""}`}
              type="button"
              data-intencao-profissional={intencao.rotulo}
              aria-pressed={ativa}
              onClick={() => (ativa ? limparIntencao() : escolherIntencao(intencao))}
              className={`min-h-8 rounded-full border px-3 text-xs font-medium ${ativa ? "border-marca bg-marca-suave text-marca-suave-conteudo" : "border-borda text-conteudo-suave hover:bg-realce"}`}
            >
              {intencao.rotulo}
            </button>
          );
        })}
      </div>
    );
  }

  const listaDe = (bloco: BlocoBusca) =>
    bloco.itens.length > 0 ? (
      <ul aria-label={ROTULO_FILTRO_TIPO_BUSCA[bloco.tipo]} className="flex flex-col overflow-hidden rounded-xl border border-borda bg-superficie">
        {cardsDe(bloco)}
      </ul>
    ) : null;

  return (
    <section aria-label="Resultados da pesquisa" data-area-busca className="flex min-h-0 min-w-0 flex-1 flex-col bg-superficie">
      <div className="flex shrink-0 flex-col gap-3 border-b border-borda p-3 md:p-4">
        {/* No celular o painel lateral some: o campo e o "voltar" vêm para cá. */}
        <div className="flex items-center gap-2 md:hidden">
          <button type="button" aria-label="Fechar pesquisa" onClick={aoFechar} className="grid h-10 w-10 shrink-0 place-items-center rounded-jaa-compacto text-conteudo-suave hover:bg-realce">
            <IconeVoltar className="h-5 w-5" />
          </button>
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-jaa-compacto border border-borda bg-superficie px-3 text-conteudo-suave">
            <span className="sr-only">Pesquisar no Jaaa</span>
            <IconeBusca className="h-4 w-4 shrink-0" />
            <input ref={campo} type="search" value={termo} onChange={(evento) => aoMudarTermo(evento.target.value)} placeholder="Pesquisar no Jaaa" autoComplete="off" className="campo-sem-contorno min-w-0 flex-1 bg-transparent text-sm text-conteudo outline-none placeholder:text-conteudo-suave" />
          </label>
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p data-buscando-em className="min-w-0 truncate text-sm text-conteudo-suave">
            {local ? (
              <>
                Buscando em: <span className="font-medium text-conteudo">{local.descricao}</span>
              </>
            ) : (
              "Escolha onde buscar para ver o que há por perto"
            )}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            {aceitaFiltros && (
              <Botao aparencia="discreto" aria-expanded={filtrosAbertos} onClick={() => setFiltrosAbertos((aberto) => !aberto)}>
                Filtros
              </Botao>
            )}
            <Botao aparencia="discreto" onClick={() => setEscolhendoLocal(true)}>
              {local ? "Trocar" : "Escolher"}
            </Botao>
            <span className="hidden md:inline-flex">
              <Botao aparencia="discreto" onClick={aoFechar}>
                Fechar
              </Botao>
            </span>
          </div>
        </div>

        <div role="tablist" aria-label="Filtrar resultados da pesquisa" className="flex gap-1.5 overflow-x-auto pb-0.5">
          {FILTROS_TIPO_BUSCA.map((opcao) => (
            <button
              key={opcao}
              type="button"
              role="tab"
              aria-selected={tipo === opcao}
              data-filtro-pesquisa={opcao}
              onClick={() => trocarTipo(opcao)}
              className={`flex min-h-9 shrink-0 items-center rounded-full border px-3 text-xs font-medium transition-colors ${tipo === opcao ? "border-marca bg-marca-suave text-marca-suave-conteudo" : "border-borda text-conteudo-suave hover:bg-realce hover:text-conteudo"}`}
            >
              {rotuloDoFiltro(opcao, totais[opcao])}
            </button>
          ))}
        </div>

        {filtrosAbertos && tipo !== "todos" && <FiltrosDaBusca tipo={tipo} filtros={filtros} aoMudar={(novos) => setFiltrosPorTipo((atual) => ({ ...atual, [tipo]: novos }))} />}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3 pb-24 md:p-4">
        {!valido && <p className="text-sm text-conteudo-suave">Digite ao menos 2 letras para pesquisar pessoas, empresas, profissionais, serviços e produtos.</p>}
        {valido && buscando && resposta === null && <Carregando texto="Procurando…" />}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {erroSalvar && <Aviso tom="erro">{erroSalvar}</Aviso>}
        {indisponiveis.length > 0 && <Aviso tom="atencao">Não conseguimos consultar {indisponiveis.map((bloco) => ROTULO_FILTRO_TIPO_BUSCA[bloco.tipo]).join(", ")} agora. Tente de novo.</Aviso>}
        {nadaEncontrado && (
          <div data-busca-vazia className="flex flex-col items-center gap-1 py-8 text-center">
            {/* Aba que só responde com local (profissionais e os serviços deles): pedir o local, não "nada encontrado". */}
            {semLocalNaAba ? (
              <>
                <p className="text-sm font-medium text-conteudo">{semLocalNaAba}</p>
                <Botao aparencia="secundario" onClick={() => setEscolhendoLocal(true)}>
                  Escolher onde buscar
                </Botao>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-conteudo">{textoBuscaSemResultados(termo.trim(), tipo)}</p>
                {!local && <p className="text-sm text-conteudo-suave">Escolher onde buscar pode trazer mais resultados.</p>}
              </>
            )}
          </div>
        )}
        {ampliou && <p data-busca-ampliada className="text-xs text-conteudo-suave">{TEXTO_BUSCA_AMPLIADA}</p>}
        {faltaLocal && !nadaEncontrado && !local && <p className="text-xs text-conteudo-suave">Para ver profissionais e os serviços deles, escolha onde buscar.</p>}

        {tipo === "todos" && oficiais.length > 0 && (
          <div className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-conteudo-suave">Suporte oficial</h2>
            <ul className="flex flex-col overflow-hidden rounded-xl border border-borda bg-superficie">
              {oficiais.map((oficial) => (
                <li key={oficial.identidadeId} className="border-b border-borda px-2 last:border-b-0">
                  <button type="button" onClick={() => aoAbrir({ tipo: "conversa", nomeUsuario: oficial.nomeUsuario })} className="flex min-h-14 w-full items-center gap-3 px-1 text-left text-sm font-medium text-conteudo hover:bg-superficie-suave">
                    <AvatarIdentidade identidade={oficial} />
                    <span className="truncate">{oficial.nomeExibicao}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {sugestoes.length > 0 && (
          <div data-sugestoes-atividade className="flex flex-col gap-2">
            <div>
              <h2 className="text-sm font-bold text-conteudo">{TITULO_SUGESTOES_ATIVIDADE}</h2>
              <p className="text-xs text-conteudo-suave">{TEXTO_SUGESTOES_ATIVIDADE}</p>
            </div>
            {intencoesDe(sugestoes)}
          </div>
        )}

        {tipo === "todos" &&
          blocosComResultado.map((bloco) => (
            <div key={bloco.tipo} data-bloco-busca={bloco.tipo} className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-conteudo">{rotuloDoBloco(bloco.tipo, bloco.total)}</h2>
                {bloco.temMais && (
                  <button type="button" data-ver-todos={bloco.tipo} onClick={() => trocarTipo(bloco.tipo)} className="min-h-9 rounded-jaa-compacto px-2 text-xs font-medium text-marca hover:bg-realce">
                    {rotuloVerTodos(bloco.tipo)}
                  </button>
                )}
              </div>
              {listaDe(bloco)}
            </div>
          ))}

        {blocoUnico && (
          <div data-bloco-busca={blocoUnico.tipo} className="flex flex-col gap-3">
            {!nadaEncontrado && <h2 className="text-sm font-bold text-conteudo">{rotuloDoBloco(blocoUnico.tipo, blocoUnico.total)}</h2>}
            {blocoUnico.tipo === "profissionais" && blocoUnico.intencoes.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-conteudo-suave">{TITULO_SUGESTOES_ATIVIDADE}</p>
                {intencoesDe(blocoUnico.intencoes)}
              </div>
            )}
            {blocoUnico.tipo === "profissionais" && blocoUnico.total > 1 && local && !visitante && (
              <div>
                <Botao
                  aparencia="secundario"
                  onClick={() => {
                    const intencao = blocoUnico.intencoes.find((candidata) => candidata.servicoId === filtroDeAtividade && (filtrosPorTipo.profissionais?.especialidadeId ?? null) === candidata.especialidadeId && (filtrosPorTipo.profissionais?.opcaoId ?? null) === candidata.opcaoId);
                    setEnvioEmGrupo(intencao ?? { servicoId: null, especialidadeId: null, opcaoId: null, termoLivre: termo.trim(), rotulo: termo.trim(), exata: false });
                  }}
                >
                  Enviar mensagem para vários
                </Botao>
              </div>
            )}
            {listaDe(blocoUnico)}
            {blocoUnico.temMais && (
              <Botao aparencia="secundario" carregando={carregandoMais} textoCarregando="Carregando…" onClick={() => void carregarMais()}>
                Mostrar mais
              </Botao>
            )}
          </div>
        )}
      </div>

      {escolhendoLocal && <EscolherLocal cadastrados={cadastrados ?? []} aoEscolher={escolherLocal} aoFechar={() => setEscolhendoLocal(false)} aoRemoverEndereco={removerEndereco} />}
      {agendandoEquipe && (
        <FluxoAgendarEquipe
          key={`${agendandoEquipe.empresaIdentidadeId}:${agendandoEquipe.ofertaId ?? ""}`}
          empresaIdentidadeId={agendandoEquipe.empresaIdentidadeId}
          quem={{ quem: "cliente", empresaIdentidadeId: agendandoEquipe.empresaIdentidadeId }}
          euIdentidadeId={identidadeId}
          ofertaInicialId={agendandoEquipe.ofertaId}
          aoFechar={() => setAgendandoEquipe(null)}
        />
      )}
      {envioEmGrupo && local && (
        <BuscaProfissionais
          intencao={envioEmGrupo}
          localInicial={{ ponto: { latitude: local.latitude, longitude: local.longitude }, descricao: local.descricao }}
          {...(blocoUnico?.raioKm ? { raioInicial: blocoUnico.raioKm } : {})}
          aoFechar={() => setEnvioEmGrupo(null)}
          aoAbrirConversa={(nomeUsuario) => aoAbrir({ tipo: "conversa", nomeUsuario })}
        />
      )}
    </section>
  );
}

const VAZIO: FiltrosBusca = {};

function rotuloVerTodos(tipo: TipoBlocoBusca): string {
  return tipo === "empresas" || tipo === "pessoas" ? "Ver todas" : "Ver todos";
}
