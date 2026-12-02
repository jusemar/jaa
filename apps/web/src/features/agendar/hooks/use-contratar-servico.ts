"use client";

import type { AgendaPublica, Agendamento, CodigoErroApi, DataLocal, EquipePublica } from "@jaa/contratos";
import { useEffect, useMemo, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { entrarNaFila } from "@/features/atendimentos/lib/api-atendimentos";
import { agendarNaEmpresa, buscarEquipePublica, diasDaOferta, horariosDaOferta, type QuemAgenda } from "@/features/equipe/lib/api-equipe";
import { buscarAgendaPublica, buscarDiasComHorario, buscarHorarios, confirmarAgendamento } from "../lib/api-agendar";
import {
  QUALQUER,
  confirmacaoDe,
  diasDaFaixa,
  escolhaInicial,
  filaDeHojeVisivel,
  horarioAindaValido,
  janelaDasOpcoes,
  mesesDaFaixa,
  opcoesDaEscolha,
  servicosParaContratar,
  unirDias,
  unirHorarios,
  type EscolhaProfissional,
  type HorarioParaContratar,
} from "../lib/contratar-servico";
import { AVISO_HORARIO_OCUPADO, AVISO_SERVICO_INDISPONIVEL, etapaAposRecusa } from "../lib/fluxo-agendar";

export interface PrestadorDaConversa {
  identidadeId: string;
  nomeExibicao: string;
  nomeUsuario: string;
  tipo: "pessoal" | "empresarial";
  fotoUrl?: string | null;
}

/**
 * ESTADO E DADOS do "contratar um serviço" (a tela só desenha). Lê as rotas públicas de sempre, une agenda própria e
 * equipe, descarta escolhas que deixaram de valer e confirma pelas rotas existentes — que revalidam horário e preço
 * e não duplicam (`idCliente` fixo por tentativa).
 */
export function useContratarServico(prestador: PrestadorDaConversa) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  const ehEmpresa = prestador.tipo === "empresarial";
  const quem: QuemAgenda = useMemo(() => ({ quem: "cliente", empresaIdentidadeId: prestador.identidadeId }), [prestador.identidadeId]);
  const [fontes, setFontes] = useState<{ agenda: AgendaPublica | null; equipe: EquipePublica | null } | null>(null);
  const [servicoId, setServicoId] = useState<string | null>(null);
  const [escolha, setEscolha] = useState<EscolhaProfissional | null>(null);
  const [dataEscolhida, setDataEscolhida] = useState<DataLocal | null>(null);
  const [inicio, setInicio] = useState<string | null>(null);
  const [dias, setDias] = useState<{ chave: string; dias: ReadonlySet<DataLocal> | "erro" } | null>(null);
  const [horarios, setHorarios] = useState<{ chave: string; lista: HorarioParaContratar[] } | null>(null);
  const [versao, setVersao] = useState(0);
  const [idCliente, setIdCliente] = useState(() => crypto.randomUUID());
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmado, setConfirmado] = useState<Agendamento | null>(null);
  const [naFila, setNaFila] = useState(false);

  useEffect(() => {
    let ativo = true;
    void Promise.all([buscarAgendaPublica(prestador.identidadeId), ehEmpresa ? buscarEquipePublica(prestador.identidadeId) : Promise.resolve(null)]).then(([agenda, equipe]) => {
      if (ativo) setFontes({ agenda: agenda.ok ? agenda.dados : null, equipe: equipe?.ok ? equipe.dados : null });
    });
    return () => {
      ativo = false;
    };
  }, [prestador.identidadeId, ehEmpresa, versao]);

  const servicos = useMemo(
    () => (fontes ? servicosParaContratar({ identidadeId: prestador.identidadeId, nomeExibicao: prestador.nomeExibicao, fotoUrl: prestador.fotoUrl ?? null, ehEmpresa }, fontes.agenda, fontes.equipe) : []),
    [fontes, prestador.identidadeId, prestador.nomeExibicao, prestador.fotoUrl, ehEmpresa],
  );
  const servico = servicos.find((item) => item.servicoId === servicoId) ?? null;
  const opcoes = useMemo(() => (servico ? opcoesDaEscolha(servico, escolha) : []), [servico, escolha]);
  const janela = useMemo(() => (fontes ? janelaDasOpcoes(opcoes, fontes.agenda, fontes.equipe) : null), [opcoes, fontes]);
  const faixa = useMemo(() => (janela ? diasDaFaixa(janela) : []), [janela]);
  const chaveDias = servico && escolha ? `${servico.servicoId}|${escolha}|${versao}` : null;
  const diasComHorario = dias && dias.chave === chaveDias ? dias.dias : null;
  const empresaComEquipe = Boolean(fontes?.equipe && fontes.equipe.profissionais.length > 0);
  // Hoje sem horário, mas com fila: o dia de hoje continua escolhível (intenção "quero hoje"), só para a fila.
  const hojeComFila = filaDeHojeVisivel({ servico, janela, diasComHorario, empresaComEquipe });
  const hoje = janela?.primeiraData ?? null;
  // Nada inválido fica selecionado: o dia some se a escolha nova não tem horário nele; o horário, se sumiu da lista.
  const data = dataEscolhida && diasComHorario instanceof Set && !diasComHorario.has(dataEscolhida) && !(hojeComFila && dataEscolhida === hoje) ? null : dataEscolhida;
  const chaveHorarios = chaveDias && data ? `${chaveDias}|${data}` : null;
  const listaHorarios = horarios && horarios.chave === chaveHorarios ? horarios.lista : null;
  const horario = horarioAindaValido(listaHorarios, inicio) ? (listaHorarios?.find((item) => item.inicio === inicio) ?? null) : null;
  // A fila aparece SÓ com hoje escolhido; qualquer outro dia a esconde na hora.
  const filaVisivel = hojeComFila && data !== null && data === hoje;

  useEffect(() => {
    if (!chaveDias || opcoes.length === 0 || faixa.length === 0) return;
    let ativo = true;
    const meses = mesesDaFaixa(faixa);
    void Promise.all(
      opcoes.map(async (opcao) => {
        const respostas = await Promise.all(meses.map((mes) => (opcao.tipo === "equipe" && opcao.ofertaId ? diasDaOferta(quem, opcao.ofertaId, mes) : buscarDiasComHorario(opcao.identidadeId, opcao.servicoId, mes))));
        return unirDias(respostas.map((resposta) => (resposta.ok ? new Set<DataLocal>(resposta.dados.datas) : "erro")));
      }),
    ).then((porOpcao) => {
      if (ativo) setDias({ chave: chaveDias, dias: unirDias(porOpcao) });
    });
    return () => {
      ativo = false;
    };
  }, [chaveDias, opcoes, faixa, quem]);

  useEffect(() => {
    if (!chaveHorarios || !data || opcoes.length === 0) return;
    let ativo = true;
    void Promise.all(
      opcoes.map(async (opcao) => {
        const resposta = opcao.tipo === "equipe" && opcao.ofertaId ? await horariosDaOferta(quem, opcao.ofertaId, data) : await buscarHorarios(opcao.identidadeId, opcao.servicoId, data);
        return { opcao, horarios: resposta.ok ? resposta.dados.horarios : [] };
      }),
    ).then((porOpcao) => {
      if (ativo) setHorarios({ chave: chaveHorarios, lista: unirHorarios(porOpcao) });
    });
    return () => {
      ativo = false;
    };
  }, [chaveHorarios, data, opcoes, quem]);

  function escolherServico(id: string) {
    const novo = servicos.find((item) => item.servicoId === id);
    if (!novo || id === servicoId) return;
    setServicoId(id);
    setEscolha(escolhaInicial(novo));
    setDataEscolhida(null);
    setInicio(null);
    setAviso(null);
    setNaFila(false);
  }

  function escolherProfissional(chave: EscolhaProfissional) {
    setEscolha(chave);
    setAviso(null);
  }

  function escolherDia(dia: DataLocal) {
    setDataEscolhida(dia);
    setInicio(null);
    setAviso(null);
  }

  function escolherHorario(novo: string) {
    setInicio(novo);
    setAviso(null);
  }

  async function confirmar(extras: { observacao: string; podeSerOutro: boolean }) {
    if (!horario || !data) return;
    if (visitante) return exigirConta("Para confirmar o agendamento, entre ou crie sua conta.");
    setEnviando(true);
    setAviso(null);
    const pedido = confirmacaoDe({ horario, prestadorIdentidadeId: prestador.identidadeId, idCliente, observacao: extras.observacao, aceitaOutro: escolha === QUALQUER || extras.podeSerOutro });
    const resposta = pedido.rota === "equipe" ? await agendarNaEmpresa(pedido.entrada) : await confirmarAgendamento(pedido.entrada);
    setEnviando(false);
    if (resposta.ok) return setConfirmado(resposta.dados);
    const destino = etapaAposRecusa((resposta.codigo ?? null) as CodigoErroApi | null);
    // Outro horário é OUTRA tentativa; serviço, profissional e dia ficam (nada de recomeçar).
    setIdCliente(crypto.randomUUID());
    setInicio(null);
    if (destino === "dia") {
      setAviso(AVISO_HORARIO_OCUPADO);
      setVersao((atual) => atual + 1);
    } else if (destino === "servico") {
      setAviso(AVISO_SERVICO_INDISPONIVEL);
      setServicoId(null);
      setVersao((atual) => atual + 1);
    } else setAviso(resposta.mensagem);
  }

  async function entrarNaFilaDeHoje() {
    if (!servico) return;
    if (visitante) return exigirConta("Para entrar na fila, entre ou crie sua conta.");
    const especifico = servico.opcoes.find((opcao) => opcao.chave === escolha && opcao.tipo === "equipe");
    setEnviando(true);
    const resposta = await entrarNaFila({ prestadorIdentidadeId: prestador.identidadeId, servicoId: servico.servicoId, vinculoId: especifico?.vinculoId ?? null });
    setEnviando(false);
    if (resposta.ok) setNaFila(true);
    else setAviso(resposta.mensagem);
  }

  return {
    carregado: fontes !== null,
    servicos,
    servico,
    escolha,
    janela,
    faixa,
    diasComHorario,
    data,
    listaHorarios,
    horario,
    filaVisivel,
    diaSoParaFila: hojeComFila ? hoje : null,
    naFila,
    enviando,
    aviso,
    confirmado,
    escolherServico,
    escolherProfissional,
    escolherDia,
    escolherHorario,
    confirmar,
    entrarNaFilaDeHoje,
  };
}
