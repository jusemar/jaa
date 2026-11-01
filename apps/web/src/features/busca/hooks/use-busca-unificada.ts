"use client";

import { TERMO_BUSCA_TAMANHO_MINIMO, criarAgendadorDeBusca, juntarPaginaDoBloco, parametrosDaBusca, type BlocoBusca, type FiltroTipoBusca, type FiltrosBusca, type LocalBusca, type RespostaBuscaUnificada } from "@jaa/contratos";
import { useCallback, useEffect, useRef, useState } from "react";
import { buscarPorParametros, buscarUnificado } from "../lib/api-busca";

type Respondida = { ok: true; dados: RespostaBuscaUnificada } | { ok: false; mensagem: string; abortada: boolean };

export function useBuscaUnificada({ termo, tipo, local, filtros }: { termo: string; tipo: FiltroTipoBusca; local: LocalBusca | null; filtros: FiltrosBusca }) {
  const [resposta, setResposta] = useState<RespostaBuscaUnificada | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [agendador] = useState(() =>
    criarAgendadorDeBusca<Respondida>({
      // A chave é a própria query string: a mesma consulta nunca sai duas vezes.
      consultar: async (parametros, sinal) => {
        const lida = await buscarPorParametros(parametros, sinal);
        return lida.ok ? { ok: true, dados: lida.dados } : { ok: false, mensagem: lida.mensagem, abortada: sinal.aborted };
      },
      aoIniciar: () => setBuscando(true),
      aoResponder: (lida) => {
        if (!lida.ok && lida.abortada) return;
        setBuscando(false);
        if (lida.ok) {
          setResposta(lida.dados);
          setErro(null);
          return;
        }
        setErro(lida.mensagem);
        return false;
      },
    }),
  );

  const termoLimpo = termo.trim();
  const valido = termoLimpo.length >= TERMO_BUSCA_TAMANHO_MINIMO;
  const ultimoTermo = useRef(termoLimpo);

  useEffect(() => {
    if (!valido) {
      agendador.cancelar();
      const limpeza = setTimeout(() => {
        setResposta(null);
        setBuscando(false);
        setErro(null);
      }, 0);
      return () => clearTimeout(limpeza);
    }
    // Só a digitação espera: trocar de aba, filtro ou local responde na hora.
    const digitando = ultimoTermo.current !== termoLimpo;
    ultimoTermo.current = termoLimpo;
    agendador.pedir(parametrosDaBusca({ termo: termoLimpo, tipo, local, filtros }), { imediato: !digitando });
    return undefined;
  }, [agendador, termoLimpo, valido, tipo, local, filtros]);

  useEffect(() => () => agendador.cancelar(), [agendador]);

  const blocoUnico = tipo !== "todos" ? resposta?.blocos.find((bloco) => bloco.tipo === tipo) : undefined;

  const carregarMais = useCallback(async () => {
    // Durante uma troca de aba o bloco ainda é o da resposta anterior: não pagina em cima dele.
    if (!blocoUnico?.temMais || carregandoMais || buscando) return;
    setCarregandoMais(true);
    // A próxima página fica no MESMO raio: o automático já decidiu, e o total não pode mudar no meio da lista.
    const fixos: FiltrosBusca = blocoUnico.raioKm !== null ? { ...filtros, raioKm: blocoUnico.raioKm } : filtros;
    const lida = await buscarUnificado({ termo: termoLimpo, tipo, local, filtros: fixos, pagina: blocoUnico.pagina + 1 });
    setCarregandoMais(false);
    if (!lida.ok) {
      setErro(lida.mensagem);
      return;
    }
    const nova = lida.dados.blocos[0];
    if (!nova) return;
    setResposta((atual): RespostaBuscaUnificada | null => (atual ? { ...atual, blocos: atual.blocos.map((bloco): BlocoBusca => (bloco.tipo === nova.tipo ? juntarPaginaDoBloco(bloco, nova) : bloco)) } : atual));
  }, [blocoUnico, buscando, carregandoMais, filtros, local, termoLimpo, tipo]);

  return { resposta: valido ? resposta : null, buscando, carregandoMais, erro, carregarMais, valido };
}
