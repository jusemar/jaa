"use client";

import { dataLocalDoInstante, formatarDuracaoMinutos, horarioLocal, somarDias, type Agendamento, type AgendaEquipe, type PapelNoAgendamento, type ProfissionalNaAgendaEquipe } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { avisar } from "@/components/ui/avisos";
import { IconeSeta, IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, Carregando, CampoSelecao, EstadoVazio } from "@/components/ui/primitivos";
import { ListaAgenda } from "@/features/agenda/components/lista-agenda";
import { AbasAgenda, CartaoAgenda } from "@/features/agenda/components/visual-agenda";
import { useAgendaAtualizada } from "@/features/agenda/hooks/use-agenda-atualizada";
import { FolhaAgendamento } from "@/features/agendamentos/components/area-agendamentos";
import { mudarAgendamento } from "@/features/agendamentos/lib/api-agendamentos";
import { rotuloMes, semanasDoMes } from "@/features/agendar/lib/fluxo-agendar";
import { AcaoRapida } from "@/features/atendimentos/components/acao-rapida";
import { FluxoEncaixe, FluxoImprevisto } from "@/features/atendimentos/components/ferramentas-do-dia";
import { executarAcaoPrincipal } from "@/features/atendimentos/components/operacao-do-atendimento";
import { SeloEstado } from "@/features/atendimentos/components/selo-estado";
import { AVISO_DA_ACAO, ROTULO_ACAO_PRINCIPAL, acaoRapida, textoAtraso, type AcaoPrincipal } from "@/features/atendimentos/lib/apresentacao-atendimento";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { agendaDaEquipe } from "../lib/api-equipe";
import { datasDaVisao, faixaDoItem, gradeDoDia, itensDoDia, rotuloDiaCurto, textoDaGrade } from "../lib/equipe";
import { useAvisosDaEquipe } from "../hooks/use-avisos-da-equipe";

type Visao = "dia" | "semana" | "mes" | "proximos" | "anteriores";

const VISOES: ReadonlyArray<readonly [Visao, string]> = [
  ["dia", "Dia"],
  ["semana", "Semana"],
  ["mes", "Mês"],
  ["proximos", "Próximos"],
  ["anteriores", "Histórico"],
];

type Aberto = { id: string; papel: PapelNoAgendamento; fotoUrl: string | null };

const doisDigitos = (numero: number) => String(numero).padStart(2, "0");
const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const contar = (quantos: number) => (quantos === 0 ? "Nenhum agendamento" : quantos === 1 ? "1 agendamento" : `${quantos} agendamentos`);
const ativo = (agendamento: Agendamento) => agendamento.status !== "cancelado";

/** O período que cada visão lê do servidor: o dia, os 7 dias a partir dele, ou o mês inteiro. */
function periodoDaVisao(visao: Visao, de: string): { inicio: string; dias: number } {
  if (visao === "semana") return { inicio: de, dias: 7 };
  if (visao === "mes") {
    const ano = Number(de.slice(0, 4));
    const mes = Number(de.slice(5, 7));
    return { inicio: `${ano}-${doisDigitos(mes)}-01`, dias: diasNoMes(ano, mes) };
  }
  return { inicio: de, dias: 1 };
}

/**
 * AGENDA UNIFICADA da empresa (menu Agenda): TODOS os atendimentos feitos por meio dela, organizados por
 * profissional, com "Todos os profissionais" ou um só. A empresa é o contexto e nunca aparece como mais um
 * profissional; atendimentos DIRETOS da agenda dela (sem profissional da equipe) aparecem num bloco à parte, com
 * a administração de sempre. Privacidade decidida no servidor: de cada profissional, só o que é DESTA empresa —
 * o resto do tempo ocupado chega como "Indisponível", sem cliente, serviço nem valor.
 * Sincroniza sem F5: avisos de vínculo/agendamento (`notificacao:equipe`) e mudanças de estado dos atendimentos
 * (`agenda:atualizada`), além de reler ao reconectar.
 */
export function AgendaUnificada({ empresaId, empresaIdentidadeId, fusoPadrao }: { empresaId: string; empresaIdentidadeId: string; fusoPadrao: string }) {
  const hoje = dataLocalDoInstante(new Date(), fusoPadrao);
  const [visao, setVisao] = useState<Visao>("dia");
  const [de, setDe] = useState(hoje);
  const [vinculoId, setVinculoId] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<{ chave: string; dados: AgendaEquipe } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [profissionais, setProfissionais] = useState<Array<{ vinculoId: string; nome: string }>>([]);
  const [encaixando, setEncaixando] = useState(false);
  const [imprevisto, setImprevisto] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [versaoLista, setVersaoLista] = useState(0);

  const emLista = visao === "proximos" || visao === "anteriores";
  const periodo = periodoDaVisao(visao, de);
  const chave = `${periodo.inicio}|${periodo.dias}|${vinculoId ?? ""}`;

  const carregar = useCallback(async () => {
    if (emLista) return;
    const resposta = await agendaDaEquipe(empresaId, periodo.inicio, periodo.dias, vinculoId);
    if (!resposta.ok) return setErro(resposta.mensagem);
    setErro(null);
    setAgenda({ chave, dados: resposta.dados });
    // O filtro lembra quem já apareceu (filtrar por um não some com os outros da lista).
    if (!vinculoId) setProfissionais(resposta.dados.profissionais.map((pessoa) => ({ vinculoId: pessoa.vinculoId, nome: pessoa.profissional.nomeExibicao })));
  }, [emLista, empresaId, periodo.inicio, periodo.dias, vinculoId, chave]);

  // Vínculo aceito/encerrado, agendamento novo, chegada/início/conclusão do outro lado: relê na hora, sem F5.
  useAvisosDaEquipe(() => {
    void carregar();
    setVersaoLista((atual) => atual + 1);
  }, true);
  useAgendaAtualizada(() => {
    void carregar();
    setVersaoLista((atual) => atual + 1);
  });

  useEffect(() => {
    void Promise.resolve().then(carregar);
    // Só o DIA DE HOJE muda com o relógio (atraso de quem está em atendimento): relido a cada minuto, à vista.
    if (visao !== "dia" || de !== hoje) return;
    const relogio = setInterval(() => {
      if (document.visibilityState === "visible") void carregar();
    }, 60_000);
    return () => clearInterval(relogio);
  }, [carregar, visao, de, hoje]);

  async function agir(agendamento: Agendamento, acao: AcaoPrincipal) {
    setOcupado(agendamento.id);
    const papel = agendamento.papel;
    const resposta = await executarAcaoPrincipal(acao, papel, agendamento.id, () => mudarAgendamento(papel, agendamento.id, "concluir"));
    setOcupado(null);
    if (!resposta.ok) return avisar.erro(resposta.mensagem);
    avisar.sucesso(AVISO_DA_ACAO[acao]);
    void carregar();
  }

  const passo = visao === "semana" ? 7 : 1;
  const andar = (sentido: 1 | -1) => {
    if (visao === "mes") {
      const ano = Number(de.slice(0, 4));
      const mes = Number(de.slice(5, 7)) + sentido;
      const proximo = mes === 0 ? `${ano - 1}-12-01` : mes === 13 ? `${ano + 1}-01-01` : `${ano}-${doisDigitos(mes)}-01`;
      setDe(proximo);
    } else setDe((atual) => somarDias(atual, sentido * passo));
  };
  const titulo =
    visao === "mes" ? rotuloMes({ ano: Number(de.slice(0, 4)), mes: Number(de.slice(5, 7)) }) : visao === "semana" ? `${rotuloDiaCurto(de)} – ${rotuloDiaCurto(somarDias(de, 6))}` : rotuloDiaCurto(de);
  const dados = agenda && agenda.chave === chave ? agenda.dados : null;
  const fotoDe = (identidadeId: string) => dados?.profissionais.find((pessoa) => pessoa.profissional.identidadeId === identidadeId)?.fotoUrl ?? null;
  const abrir = (agendamento: Agendamento) => setAberto({ id: agendamento.id, papel: agendamento.papel, fotoUrl: fotoDe(agendamento.profissional.identidadeId) });

  return (
    <div data-agenda-unificada data-visao={visao} className="flex flex-col gap-4">
      <AbasAgenda rotulo="Como ver a agenda" opcoes={VISOES} valor={visao} aoMudar={setVisao} />

      {!emLista && (
        <CartaoAgenda className="flex flex-col gap-3 p-3 lg:flex-row lg:items-end">
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Anterior" onClick={() => andar(-1)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-conteudo hover:bg-superficie-suave sm:h-10 sm:w-10">
              <IconeVoltar className="h-4 w-4" />
            </button>
            <span data-titulo-periodo className="fonte-display min-w-36 flex-1 text-center text-base font-bold text-conteudo first-letter:uppercase">
              {titulo}
            </span>
            <button type="button" aria-label="Próximo" onClick={() => andar(1)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-conteudo hover:bg-superficie-suave sm:h-10 sm:w-10">
              <IconeSeta className="h-4 w-4" />
            </button>
            {de !== hoje && visao !== "mes" && (
              <Botao aparencia="discreto" className="!min-h-10" onClick={() => setDe(hoje)}>
                Hoje
              </Botao>
            )}
          </div>
          {profissionais.length > 0 && (
            <div className="min-w-0 lg:w-72">
              <CampoSelecao id="filtro-profissional" rotulo="Profissional" value={vinculoId ?? ""} onChange={(evento) => setVinculoId(evento.target.value || null)}>
                <option value="">Todos os profissionais</option>
                {profissionais.map((pessoa) => (
                  <option key={pessoa.vinculoId} value={pessoa.vinculoId}>
                    {pessoa.nome}
                  </option>
                ))}
              </CampoSelecao>
            </div>
          )}
          <div className="flex flex-wrap gap-2 lg:ml-auto">
            <Botao aparencia="discreto" data-imprevisto className="!min-h-10" onClick={() => setImprevisto(true)}>
              Imprevisto
            </Botao>
            <Botao aparencia="secundario" data-encaixar className="!min-h-10" onClick={() => setEncaixando(true)}>
              Encaixar
            </Botao>
          </div>
        </CartaoAgenda>
      )}

      {emLista && <ListaAgenda key={`${visao}-${versaoLista}`} situacao={visao} empresaId={empresaId} fotoDoProfissional={fotoDe} />}

      {!emLista && erro && <Aviso tom="erro">{erro}</Aviso>}
      {!emLista && !dados && !erro && <Carregando texto="Carregando a agenda…" />}

      {dados && visao === "mes" && (
        <MesUnificado
          agenda={dados}
          inicio={periodo.inicio}
          hoje={hoje}
          aoAbrirDia={(dia) => {
            setDe(dia);
            setVisao("dia");
          }}
        />
      )}

      {dados && (visao === "dia" || visao === "semana") && (
        <>
          {dados.profissionais.length === 0 && (dados.diretos ?? []).length === 0 && (
            <EstadoVazio titulo="Nenhum profissional ativo" descricao="Convide profissionais em Equipe → Profissionais. Quando um vínculo for aceito, os atendimentos dele aparecem aqui." />
          )}
          {dados.profissionais.length > 0 && (
            <div className={`grid gap-3 ${visao === "dia" ? "md:grid-cols-2 xl:grid-cols-3" : ""}`}>
              {dados.profissionais.map((pessoa) => (
                <CartaoProfissional key={pessoa.vinculoId} pessoa={pessoa} datas={datasDaVisao(de, visao === "dia" ? 1 : 7)} fuso={dados.fusoHorario} semana={visao === "semana"} ocupado={ocupado} aoAbrir={abrir} aoAgir={(agendamento, acao) => void agir(agendamento, acao)} />
              ))}
            </div>
          )}
          <Diretos agendamentos={dados.diretos ?? []} datas={datasDaVisao(de, visao === "dia" ? 1 : 7)} ocupado={ocupado} aoAbrir={abrir} aoAgir={(agendamento, acao) => void agir(agendamento, acao)} />
        </>
      )}

      {aberto && (
        <FolhaAgendamento
          papel={aberto.papel}
          agendamentoId={aberto.id}
          fotoProfissionalUrl={aberto.fotoUrl}
          aoFechar={() => setAberto(null)}
          aoMudar={() => {
            void carregar();
            setVersaoLista((atual) => atual + 1);
          }}
        />
      )}
      {encaixando && <FluxoEncaixe porta="equipe" empresaIdentidadeId={empresaIdentidadeId} euIdentidadeId={empresaIdentidadeId} aoFechar={() => setEncaixando(false)} aoCriar={() => void carregar()} />}
      {imprevisto && (
        <FluxoImprevisto
          porta="equipe"
          hoje={hoje}
          profissionais={profissionais}
          aoFechar={() => {
            setImprevisto(false);
            void carregar();
          }}
          aoAbrirAgendamento={(id) => {
            setImprevisto(false);
            setAberto({ id, papel: "empresa", fotoUrl: null });
          }}
        />
      )}
    </div>
  );
}

/** Um atendimento na agenda: horário e valor em destaque, serviço, cliente, o estado e a ação do momento. */
function ItemAgendamento({ agendamento, fuso, compacto, ocupado, aoAbrir, aoAgir }: { agendamento: Agendamento; fuso: string; compacto: boolean; ocupado: boolean; aoAbrir: () => void; aoAgir: (acao: AcaoPrincipal) => void }) {
  const faixa = `${horarioLocal(new Date(agendamento.inicio), fuso).hora}–${horarioLocal(new Date(agendamento.fim), fuso).hora}`;
  const acao = acaoRapida(agendamento);
  const cancelado = agendamento.status === "cancelado";
  return (
    <li className="flex flex-col gap-1.5">
      <button
        type="button"
        data-agendamento-equipe={agendamento.id}
        onClick={aoAbrir}
        className={`flex w-full flex-col gap-0.5 rounded-jaa-compacto border px-3 py-2 text-left hover:border-marca/40 hover:bg-realce/40 ${cancelado ? "border-borda bg-superficie-suave text-conteudo-suave" : "border-borda bg-superficie"}`}
      >
        <span className="flex items-start justify-between gap-2">
          <span className={`font-bold tabular-nums ${compacto ? "text-xs" : "text-sm"} ${cancelado ? "line-through" : "text-conteudo"}`}>{faixa}</span>
          {!compacto && <span className="text-sm font-semibold tabular-nums text-conteudo">{formatarPrecoCentavos(agendamento.servico.precoCentavos)}</span>}
        </span>
        <span className={`[overflow-wrap:anywhere] ${compacto ? "text-xs" : "text-sm"} text-conteudo`}>{agendamento.servico.nome}</span>
        <span className={`[overflow-wrap:anywhere] ${compacto ? "text-xs" : "text-sm"} text-conteudo-suave`}>
          {agendamento.cliente.nomeExibicao}
          {agendamento.clienteExterno ? " · sem conta" : ""}
          {!compacto && ` · ${formatarDuracaoMinutos(agendamento.servico.duracaoMinutos)}`}
        </span>
        <span className="mt-1">
          <SeloEstado agendamento={agendamento} />
        </span>
      </button>
      {acao && <AcaoRapida rotulo={ROTULO_ACAO_PRINCIPAL[acao]} ocupado={ocupado} aoTocar={() => aoAgir(acao)} />}
    </li>
  );
}

function CartaoProfissional({
  pessoa,
  datas,
  fuso,
  semana,
  ocupado,
  aoAbrir,
  aoAgir,
}: {
  pessoa: ProfissionalNaAgendaEquipe;
  datas: string[];
  fuso: string;
  semana: boolean;
  ocupado: string | null;
  aoAbrir: (agendamento: Agendamento) => void;
  aoAgir: (agendamento: Agendamento, acao: AcaoPrincipal) => void;
}) {
  const doPeriodo = datas.flatMap((data) => itensDoDia(pessoa, data, fuso)).flatMap((item) => (item.tipo === "agendamento" && ativo(item.agendamento) ? [item.agendamento] : []));
  const gradeHoje = semana ? null : gradeDoDia(pessoa.periodos, datas[0] ?? "");
  return (
    <section data-profissional-agenda={pessoa.vinculoId} aria-label={pessoa.profissional.nomeExibicao} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-borda bg-superficie p-4">
      <header className="flex items-start gap-3">
        {/* Foto do perfil que a empresa pode ver; sem foto, as iniciais (o mesmo avatar do app inteiro). */}
        <AvatarIdentidade identidade={{ identidadeId: pessoa.profissional.identidadeId, nomeExibicao: pessoa.profissional.nomeExibicao, tipo: "pessoal" }} fotoUrl={pessoa.fotoUrl ?? null} tamanho="medio" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-baseline justify-between gap-x-2">
            <h3 className="font-bold text-conteudo [overflow-wrap:anywhere]">{pessoa.profissional.nomeExibicao}</h3>
            <span data-contagem-agendamentos className="text-xs font-medium text-conteudo-suave">
              {contar(doPeriodo.length)}
            </span>
          </span>
          <p className="text-xs text-conteudo-suave">{semana ? (pessoa.periodos.length > 0 ? `Atende ${textoDaGrade(pessoa.periodos)}` : "Sem horários pela empresa") : gradeHoje ? `Atende ${gradeHoje}` : "Não atende pela empresa neste dia"}</p>
          {pessoa.status !== "ativo" && <span className="text-xs text-conteudo-suave">Vínculo encerrado</span>}
          {pessoa.atrasoMinutos ? (
            <span data-atraso-profissional className="text-xs font-medium text-aviso">
              {textoAtraso(pessoa.atrasoMinutos, "empresa")}
            </span>
          ) : null}
        </div>
      </header>
      <div className={semana ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7" : "flex flex-col gap-2"}>
        {datas.map((data) => {
          const itens = itensDoDia(pessoa, data, fuso);
          return (
            <div key={data} className="flex min-w-0 flex-col gap-1.5">
              {semana && <p className="text-xs font-semibold text-conteudo-suave">{rotuloDiaCurto(data)}</p>}
              {/* No dia, a contagem do cabeçalho já diz "Nenhum agendamento"; na semana, cada dia diz o seu. */}
              {semana && itens.length === 0 && (
                <p data-sem-agendamentos className="text-xs text-conteudo-suave">
                  Nenhum agendamento
                </p>
              )}
              <ul className="flex flex-col gap-2">
                {itens.map((item, indice) =>
                  item.tipo === "agendamento" ? (
                    <ItemAgendamento
                      key={item.agendamento.id}
                      agendamento={item.agendamento}
                      fuso={fuso}
                      compacto={semana}
                      ocupado={ocupado === item.agendamento.id}
                      aoAbrir={() => aoAbrir(item.agendamento)}
                      aoAgir={(acao) => aoAgir(item.agendamento, acao)}
                    />
                  ) : (
                    <li key={`ocupado-${indice}`} data-indisponivel className="rounded-jaa-compacto bg-superficie-suave px-3 py-1.5 text-xs text-conteudo-suave">
                      <span className="font-semibold">{faixaDoItem(item, fuso)}</span> · Indisponível
                    </li>
                  ),
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Atendimentos DIRETOS da empresa (agenda dela, sem profissional da equipe): à parte, nunca como "profissional". */
function Diretos({ agendamentos, datas, ocupado, aoAbrir, aoAgir }: { agendamentos: Agendamento[]; datas: string[]; ocupado: string | null; aoAbrir: (agendamento: Agendamento) => void; aoAgir: (agendamento: Agendamento, acao: AcaoPrincipal) => void }) {
  const noPeriodo = agendamentos.filter((agendamento) => datas.includes(agendamento.data));
  if (noPeriodo.length === 0) return null;
  return (
    <section data-atendimentos-diretos aria-labelledby="titulo-diretos" className="flex flex-col gap-3 rounded-2xl border border-dashed border-borda bg-superficie p-4">
      <div className="flex flex-col">
        <h3 id="titulo-diretos" className="font-bold text-conteudo">
          Atendimentos da agenda da empresa
        </h3>
        <p className="text-xs text-conteudo-suave">Marcados direto na agenda da empresa, sem um profissional da equipe. Continuam com as mesmas ações de sempre.</p>
      </div>
      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {noPeriodo.map((agendamento) => (
          <ItemAgendamento
            key={agendamento.id}
            agendamento={agendamento}
            fuso={agendamento.fusoHorario}
            compacto={false}
            ocupado={ocupado === agendamento.id}
            aoAbrir={() => aoAbrir(agendamento)}
            aoAgir={(acao) => aoAgir(agendamento, acao)}
          />
        ))}
      </ul>
    </section>
  );
}

/** O MÊS: quantos atendimentos (não cancelados) cada dia tem, somando profissionais e diretos. Tocar abre o dia. */
function MesUnificado({ agenda, inicio, hoje, aoAbrirDia }: { agenda: AgendaEquipe; inicio: string; hoje: string; aoAbrirDia: (data: string) => void }) {
  const porDia = useMemo(() => {
    const contagem = new Map<string, number>();
    const somar = (agendamento: Agendamento) => {
      if (ativo(agendamento)) contagem.set(agendamento.data, (contagem.get(agendamento.data) ?? 0) + 1);
    };
    for (const pessoa of agenda.profissionais) for (const item of pessoa.itens) if (item.tipo === "agendamento") somar(item.agendamento);
    for (const agendamento of agenda.diretos ?? []) somar(agendamento);
    return contagem;
  }, [agenda]);
  const semanas = semanasDoMes({ ano: Number(inicio.slice(0, 4)), mes: Number(inicio.slice(5, 7)) });
  return (
    <CartaoAgenda className="p-3">
      <div role="grid" aria-label="Atendimentos do mês" className="grid grid-cols-7 gap-1 text-center">
        {["D", "S", "T", "Q", "Q", "S", "S"].map((letra, indice) => (
          <span key={indice} className="py-1 text-xs font-semibold text-conteudo-suave">
            {letra}
          </span>
        ))}
        {semanas.flat().map((data, indice) => {
          if (!data) return <span key={`vazio-${indice}`} />;
          const quantos = porDia.get(data) ?? 0;
          return (
            <button
              key={data}
              type="button"
              data-dia-mes={data}
              aria-label={`${rotuloDiaCurto(data)}: ${contar(quantos)}`}
              onClick={() => aoAbrirDia(data)}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm hover:border-marca ${data === hoje ? "border-ouro" : "border-borda"} ${quantos > 0 ? "bg-marca-suave text-marca-suave-conteudo" : "bg-superficie text-conteudo"}`}
            >
              <span className="font-semibold">{Number(data.slice(8, 10))}</span>
              {quantos > 0 && <span className="text-[0.7rem] leading-none">{quantos}</span>}
            </button>
          );
        })}
      </div>
    </CartaoAgenda>
  );
}
