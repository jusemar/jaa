"use client";

import { nomeUsuarioSchema } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { verificarNomeUsuarioEmpresa } from "../lib/api-empresas";

export type EstadoNomeUsuario =
  | { situacao: "vazio" }
  | { situacao: "verificando"; nomeUsuario: string }
  | { situacao: "disponivel"; nomeUsuario: string }
  | { situacao: "em-uso" | "invalido"; nomeUsuario: string; mensagem: string }
  // Sem resposta (rede): não impede criar; a criação confere de novo.
  | { situacao: "desconhecido"; nomeUsuario: string };

// Espera a pessoa parar de digitar; formato inválido nem vai ao servidor.
const ESPERA_MS = 400;

/** O @usuario (Link do Jaa) digitado para a nova empresa está livre? Orientação ao vivo; o servidor decide ao criar. */
export function useDisponibilidadeNomeUsuario(digitado: string): EstadoNomeUsuario {
  const [resposta, setResposta] = useState<{ chave: string; estado: EstadoNomeUsuario } | null>(null);
  const limpo = digitado.trim().replace(/^@/, "");
  const lido = nomeUsuarioSchema.safeParse(limpo);
  const chave = lido.success ? lido.data : null;

  useEffect(() => {
    if (!chave) return undefined;
    const controlador = new AbortController();
    const espera = setTimeout(() => {
      void verificarNomeUsuarioEmpresa(chave, controlador.signal).then((lida) => {
        if (controlador.signal.aborted) return;
        const estado: EstadoNomeUsuario = !lida.ok
          ? { situacao: "desconhecido", nomeUsuario: chave }
          : lida.dados.situacao === "disponivel"
            ? { situacao: "disponivel", nomeUsuario: lida.dados.nomeUsuario }
            : { situacao: lida.dados.situacao, nomeUsuario: lida.dados.nomeUsuario, mensagem: lida.dados.mensagem ?? "Este @usuario não pode ser usado." };
        setResposta({ chave, estado });
      });
    }, ESPERA_MS);
    return () => {
      clearTimeout(espera);
      controlador.abort();
    };
  }, [chave]);

  if (limpo === "") return { situacao: "vazio" };
  if (!lido.success) return { situacao: "invalido", nomeUsuario: limpo, mensagem: lido.error.issues[0]?.message ?? "@usuario inválido." };
  return resposta && resposta.chave === chave ? resposta.estado : { situacao: "verificando", nomeUsuario: lido.data };
}
