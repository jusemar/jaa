"use client";

import { formatarDuracaoMinutos, rotuloData, type Agendamento, type EquipePublica, type HorarioDisponivel, type OfertaPublica } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { Folha } from "@/components/ui/folha";
import { IconeCheck } from "@/components/ui/icones";
import { Aviso, Botao, Carregando, CampoTextoLongo } from "@/components/ui/primitivos";
import { Calendario } from "@/features/agendar/components/calendario";
import { EscolherCliente } from "@/features/agendar/components/escolher-cliente";
import { AVISO_HORARIO_OCUPADO, chaveDoMes, mesesDoCalendario, type ClienteDoAgendar, type DiasComHorario } from "@/features/agendar/lib/fluxo-agendar";
import { entrarNaFila } from "@/features/atendimentos/lib/api-atendimentos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { agendarClienteNaEquipe, agendarNaEmpresa, buscarEquipePublica, diasDaOferta, horariosDaOferta, type QuemAgenda } from "../lib/api-equipe";

type Escolhida = OfertaPublica & { profissional: { nomeExibicao: string } };
type Etapa = "caminho" | "servicos" | "profissionais" | "dia" | "cliente" | "revisao" | "confirmado";

const precoEDuracao = (oferta: Pick<OfertaPublica, "precoCentavos" | "duracaoMinutos">) => `${formatarPrecoCentavos(oferta.precoCentavos)} · ${formatarDuracaoMinutos(oferta.duracaoMinutos)}`;

/**
 * AGENDAR NA EMPRESA pela equipe, pelos DOIS caminhos: serviço → profissional → horário, ou profissional →
 * serviço → horário. O cliente marca (regras de quem marca online); a recepção da empresa (`quem.quem =
 * "empresa"`) escolhe o cliente e marca sem a antecedência mínima. Os horários são do servidor — que já
 * descontou tudo o que ocupa o profissional em qualquer lugar — e a confirmação confere de novo.
 */
export function FluxoAgendarEquipe({
  empresaIdentidadeId,
  quem,
  euIdentidadeId,
  retorno,
  ofertaInicialId = null,
  aoFechar,
}: {
  empresaIdentidadeId: string;
  quem: QuemAgenda;
  euIdentidadeId: string;
  // "Agendar retorno": já vem com o cliente e o serviço com o mesmo profissional (dá para trocar voltando).
  retorno?: { cliente: ClienteDoAgendar; ofertaId: string | null; retornoDeId: string } | undefined;
  // Resultado de SERVIÇO (oferta da equipe) na busca: já abre nos dias e horários dela; voltar deixa trocar.
  ofertaInicialId?: string | null | undefined;
  aoFechar: () => void;
}) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  const recepcao = quem.quem === "empresa";
  const retornoOfertaId = retorno?.ofertaId ?? ofertaInicialId;
  const [equipe, setEquipe] = useState<EquipePublica | null>(null);
  const [erroEquipe, setErroEquipe] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>("caminho");
  const [vinculoId, setVinculoId] = useState<string | null>(null);
  const [oferta, setOferta] = useState<Escolhida | null>(null);
  const [indiceMes, setIndiceMes] = useState(0);
  const [dias, setDias] = useState<{ chave: string; dias: Exclude<DiasComHorario, null> } | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [horarios, setHorarios] = useState<HorarioDisponivel[] | null>(null);
  const [horario, setHorario] = useState<HorarioDisponivel | null>(null);
  const [cliente, setCliente] = useState<ClienteDoAgendar | null>(retorno?.cliente ?? null);
  const [podeSerOutro, setPodeSerOutro] = useState(false);
  const [entrouNaFila, setEntrouNaFila] = useState(false);
  const [observacao, setObservacao] = useState("");
  const [idCliente, setIdCliente] = useState(() => crypto.randomUUID());
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmado, setConfirmado] = useState<Agendamento | null>(null);

  useEffect(() => {
    let ativo = true;
    void buscarEquipePublica(empresaIdentidadeId).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) {
        setEquipe(resposta.dados);
        const doRetorno = retornoOfertaId ? resposta.dados.servicos.flatMap((servico) => servico.ofertas).find((item) => item.id === retornoOfertaId) : null;
        if (doRetorno) {
          setOferta(doRetorno);
          setEtapa("dia");
        }
      } else setErroEquipe(resposta.status === 404 ? "Esta empresa não está agendando pela equipe no momento." : resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaIdentidadeId, retornoOfertaId]);

  const meses = equipe ? mesesDoCalendario(equipe.primeiraData, equipe.ultimaData) : [];
  const mesVisivel = meses[Math.min(indiceMes, meses.length - 1)];
  const chave = oferta && mesVisivel ? `${oferta.id}|${chaveDoMes(mesVisivel)}` : null;
  const diasDoMes: DiasComHorario = dias && dias.chave === chave ? dias.dias : null;

  useEffect(() => {
    if (etapa !== "dia" || !oferta || !mesVisivel || !chave) return;
    let ativo = true;
    void diasDaOferta(quem, oferta.id, chaveDoMes(mesVisivel)).then((resposta) => {
      if (ativo) setDias({ chave, dias: resposta.ok ? new Set(resposta.dados.datas) : "erro" });
    });
    return () => {
      ativo = false;
    };
  }, [etapa, oferta, mesVisivel, chave, quem]);

  function escolherOferta(escolhida: Escolhida) {
    setOferta(escolhida);
    setData(null);
    setHorarios(null);
    setHorario(null);
    setIndiceMes(0);
    setEtapa("dia");
  }

  async function escolherDia(dia: string) {
    if (!oferta) return;
    setData(dia);
    setHorario(null);
    setHorarios(null);
    const resposta = await horariosDaOferta(quem, oferta.id, dia);
    setHorarios(resposta.ok ? resposta.dados.horarios : []);
    if (!resposta.ok) setErro(resposta.mensagem);
  }

  async function confirmar() {
    if (!oferta || !horario) return;
    if (!recepcao && visitante) {
      exigirConta("Para confirmar o agendamento, entre ou crie sua conta.");
      return;
    }
    setEnviando(true);
    setErro(null);
    const observacaoFinal = observacao.trim() ? { observacao } : {};
    const resposta =
      quem.quem === "empresa"
        ? cliente
          ? await agendarClienteNaEquipe(quem.empresaId, { idCliente, clienteIdentidadeId: cliente.identidadeId, ofertaId: oferta.id, inicio: horario.inicio, ...observacaoFinal, ...(retorno ? { retornoDeId: retorno.retornoDeId } : {}) })
          : null
        : await agendarNaEmpresa({ idCliente, empresaIdentidadeId, ofertaId: oferta.id, inicio: horario.inicio, ...observacaoFinal, ...(podeSerOutro ? { aceitaOutroProfissional: true } : {}) });
    setEnviando(false);
    if (!resposta) return;
    if (resposta.ok) {
      setConfirmado(resposta.dados);
      setEtapa("confirmado");
      return;
    }
    if (resposta.codigo === "HORARIO_INDISPONIVEL") {
      // Uma tentativa nova (outro horário) e de volta aos horários do mesmo dia.
      setIdCliente(crypto.randomUUID());
      setErro(AVISO_HORARIO_OCUPADO);
      setEtapa("dia");
      if (data) void escolherDia(data);
      return;
    }
    setErro(resposta.mensagem);
  }

  async function entrarNaFilaDeEspera(vinculo: string | null) {
    if (!oferta) return;
    if (visitante) return exigirConta("Para entrar na fila, entre ou crie sua conta.");
    setEnviando(true);
    const resposta = await entrarNaFila({ prestadorIdentidadeId: empresaIdentidadeId, servicoId: oferta.servicoId, vinculoId: vinculo });
    setEnviando(false);
    if (resposta.ok) setEntrouNaFila(true);
    else setErro(resposta.mensagem);
  }

  const voltar: Partial<Record<Etapa, Etapa>> = {
    servicos: "caminho",
    profissionais: "caminho",
    dia: vinculoId ? "profissionais" : "servicos",
    cliente: "dia",
    revisao: recepcao ? "cliente" : "dia",
  };
  const anterior = voltar[etapa];

  return (
    <Folha rotulo="Agendar na empresa" titulo={equipe ? `Agendar · ${equipe.empresa.nomeExibicao}` : "Agendar"} aoFechar={aoFechar} {...(anterior ? { aoVoltar: () => setEtapa(anterior), rotuloVoltar: "Voltar" } : {})}>
      <div data-fluxo-agendar-equipe data-etapa={etapa} className="flex flex-col gap-4 pb-2">
        {erroEquipe && <Aviso tom="erro">{erroEquipe}</Aviso>}
        {!equipe && !erroEquipe && <Carregando texto="Carregando equipe…" />}
        {erro && etapa !== "confirmado" && <Aviso tom="atencao">{erro}</Aviso>}

        {equipe && etapa === "caminho" && (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-conteudo-suave">Como você prefere escolher?</p>
            <Botao aparencia="secundario" larguraTotal data-caminho="servico" onClick={() => setEtapa("servicos")}>
              Escolher pelo serviço
            </Botao>
            <Botao aparencia="secundario" larguraTotal data-caminho="profissional" onClick={() => setEtapa("profissionais")}>
              Escolher pelo profissional
            </Botao>
          </div>
        )}

        {equipe && etapa === "servicos" && (
          <ul className="flex flex-col gap-3" aria-label="Serviços">
            {equipe.servicos.map((servico) => (
              <li key={servico.servicoId} className="flex flex-col gap-1">
                <p className="font-bold text-conteudo">{servico.nome}</p>
                {servico.descricao && <p className="text-sm text-conteudo-suave">{servico.descricao}</p>}
                <div className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
                  {servico.ofertas.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-oferta={item.id}
                      onClick={() => {
                        setVinculoId(null);
                        escolherOferta(item);
                      }}
                      className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-left hover:bg-realce"
                    >
                      <span className="text-conteudo">com {item.profissional.nomeExibicao}</span>
                      <span className="shrink-0 text-sm text-conteudo-suave">{precoEDuracao(item)}</span>
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}

        {equipe && etapa === "profissionais" && (
          <ul className="flex flex-col gap-3" aria-label="Profissionais">
            {equipe.profissionais.map((pessoa) => (
              <li key={pessoa.vinculoId} className="flex flex-col gap-1">
                <p className="font-bold text-conteudo">
                  {pessoa.nomeExibicao} <span className="text-sm font-normal text-conteudo-suave">@{pessoa.nomeUsuario}</span>
                </p>
                <div className="flex flex-col divide-y divide-borda rounded-jaa-compacto border border-borda">
                  {pessoa.ofertas.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-oferta={item.id}
                      onClick={() => {
                        setVinculoId(pessoa.vinculoId);
                        escolherOferta({ ...item, profissional: { nomeExibicao: pessoa.nomeExibicao } });
                      }}
                      className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-left hover:bg-realce"
                    >
                      <span className="text-conteudo">{item.nome}</span>
                      <span className="shrink-0 text-sm text-conteudo-suave">{precoEDuracao(item)}</span>
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}

        {equipe && oferta && etapa === "dia" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-conteudo">
              <span className="font-bold">{oferta.nome}</span> com {oferta.profissional.nomeExibicao} · {precoEDuracao(oferta)}
            </p>
            {!recepcao && (entrouNaFila ? (
              <Aviso>Você entrou na fila de espera. Acompanhe em Seus agendamentos.</Aviso>
            ) : (
              <div className="flex flex-wrap gap-2 text-sm">
                <span className="w-full text-conteudo-suave">Quer atendimento hoje, sem horário marcado?</span>
                <Botao aparencia="discreto" data-fila-especifica disabled={enviando} onClick={() => void entrarNaFilaDeEspera(oferta.vinculoId)}>
                  Esperar por {oferta.profissional.nomeExibicao}
                </Botao>
                <Botao aparencia="discreto" data-fila-flexivel disabled={enviando} onClick={() => void entrarNaFilaDeEspera(null)}>
                  Qualquer profissional
                </Botao>
              </div>
            ))}
            <Calendario meses={meses} indice={Math.min(indiceMes, meses.length - 1)} aoMudarIndice={setIndiceMes} primeiraData={equipe.primeiraData} ultimaData={equipe.ultimaData} dias={diasDoMes} selecionada={data} aoEscolher={(dia) => void escolherDia(dia)} />
            {data && (
              <section aria-label="Horários" className="flex flex-col gap-2">
                <p className="text-sm font-bold text-conteudo">Horários de {rotuloData(data)}</p>
                {horarios === null && <Carregando texto="Consultando horários…" />}
                {horarios?.length === 0 && <p className="text-sm text-conteudo-suave">Sem horários neste dia.</p>}
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {horarios?.map((item) => (
                    <button
                      key={item.inicio}
                      type="button"
                      data-horario={item.hora}
                      onClick={() => {
                        setHorario(item);
                        setErro(null);
                        setEtapa(recepcao ? "cliente" : "revisao");
                      }}
                      className="min-h-11 rounded-jaa-compacto border border-borda bg-superficie text-sm font-semibold text-conteudo hover:border-marca"
                    >
                      {item.hora}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {etapa === "cliente" && (
          <EscolherCliente
            euIdentidadeId={euIdentidadeId}
            aoEscolher={(escolhido) => {
              setCliente(escolhido);
              setEtapa("revisao");
            }}
          />
        )}

        {oferta && horario && etapa === "revisao" && (
          <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-conteudo-suave">Serviço</dt>
              <dd className="text-conteudo">{oferta.nome}</dd>
              <dt className="text-conteudo-suave">Profissional</dt>
              <dd className="text-conteudo">{oferta.profissional.nomeExibicao}</dd>
              <dt className="text-conteudo-suave">Quando</dt>
              <dd className="text-conteudo">{data ? `${rotuloData(data)} às ${horario.hora}` : horario.hora}</dd>
              <dt className="text-conteudo-suave">Valor</dt>
              <dd className="text-conteudo">{precoEDuracao(oferta)}</dd>
              {cliente && (
                <>
                  <dt className="text-conteudo-suave">Cliente</dt>
                  <dd className="text-conteudo">{cliente.nomeExibicao}</dd>
                </>
              )}
            </dl>
            {!recepcao && (
              <label className="flex min-h-11 items-center gap-2 text-sm text-conteudo sm:min-h-9">
                <input data-pode-ser-outro type="checkbox" checked={podeSerOutro} onChange={(evento) => setPodeSerOutro(evento.target.checked)} /> Pode ser com outro profissional
              </label>
            )}
            <CampoTextoLongo id="observacao-equipe" rotulo="Observação (opcional)" value={observacao} maxLength={500} onChange={(evento) => setObservacao(evento.target.value)} />
            <Botao data-confirmar-agendamento-equipe larguraTotal carregando={enviando} textoCarregando="Confirmando…" onClick={() => void confirmar()}>
              Confirmar agendamento
            </Botao>
          </div>
        )}

        {confirmado && etapa === "confirmado" && (
          <div data-agendamento-equipe-confirmado className="flex flex-col items-center gap-3 py-4 text-center">
            <IconeCheck className="h-10 w-10 text-marca" />
            <p className="text-lg font-bold text-conteudo">Agendamento confirmado</p>
            <p className="text-sm text-conteudo-suave">
              {confirmado.servico.nome} com {confirmado.profissional.nomeExibicao} — {rotuloData(confirmado.data)} às {confirmado.hora}
            </p>
            <Botao onClick={aoFechar}>Fechar</Botao>
          </div>
        )}
      </div>
    </Folha>
  );
}
