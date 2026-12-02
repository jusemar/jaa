"use client";

import { useEffect, useMemo, useState } from "react";
import { IconeCliente, IconePerfil } from "@/components/ui/icones";
import { Botao, CampoTexto } from "@/components/ui/primitivos";
import { lerClienteExterno, mascararTelefone, type ClienteEscolhido } from "../lib/agendar-cliente";
import { EscolherCliente } from "./escolher-cliente";

/*
 * IDENTIFICAR CLIENTE de um agendamento interno (agendar cliente, encaixe): alguém COM conta no Jaaa (Contatos e
 * busca de sempre) OU SEM conta — só nome (obrigatório) e telefone (opcional), sem criar conta, identidade ou
 * cadastro. `aoMudar(null)` = ainda não há cliente válido.
 */
export function IdentificarCliente({ euIdentidadeId, cliente, aoMudar }: { euIdentidadeId: string; cliente: ClienteEscolhido | null; aoMudar: (cliente: ClienteEscolhido | null) => void }) {
  const [modo, setModo] = useState<"conta" | "externo">(cliente?.tipo ?? "conta");
  const [nome, setNome] = useState(cliente?.tipo === "externo" ? cliente.nome : "");
  const [telefone, setTelefone] = useState(cliente?.tipo === "externo" && cliente.telefone ? mascararTelefone(cliente.telefone.replace(/^\+55/, "")) : "");
  const [tocado, setTocado] = useState(false);
  const leitura = useMemo(() => lerClienteExterno(nome, telefone), [nome, telefone]);

  // Sem conta: o cliente vale enquanto os campos são válidos (nome obrigatório; telefone opcional).
  useEffect(() => {
    if (modo !== "externo") return;
    aoMudar(leitura.ok ? { tipo: "externo", nome: leitura.cliente.nome, telefone: leitura.cliente.telefone } : null);
    // `aoMudar` é estável (setState de quem chama).
  }, [modo, leitura, aoMudar]);

  const cartao = (ativo: boolean) => `flex flex-col gap-3 rounded-jaa border p-4 transition-colors ${ativo ? "border-marca bg-marca-suave/20" : "border-borda bg-superficie"}`;
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-bold text-conteudo">Identificar cliente</h3>
      <div role="radiogroup" aria-label="Tipo de cliente" className="grid max-w-3xl gap-3 lg:grid-cols-2">
        <div data-cliente-com-conta className={cartao(modo === "conta")} onFocusCapture={() => modo !== "conta" && (setModo("conta"), aoMudar(null))}>
          <button type="button" role="radio" aria-checked={modo === "conta"} onClick={() => modo !== "conta" && (setModo("conta"), aoMudar(null))} className="flex items-center gap-2 text-left font-semibold text-conteudo">
            <IconePerfil aria-hidden="true" className="h-5 w-5 text-marca-forte" />
            Cliente cadastrado no Jaaa
          </button>
          {cliente?.tipo === "conta" ? (
            <div className="flex items-center justify-between gap-2 rounded-jaa-compacto bg-superficie px-3 py-2">
              <span className="flex min-w-0 flex-col">
                <span className="font-medium text-conteudo">{cliente.nome}</span>
                <span className="text-sm text-conteudo-suave">@{cliente.nomeUsuario}</span>
              </span>
              <Botao aparencia="discreto" className="!px-2" onClick={() => aoMudar(null)}>
                Trocar
              </Botao>
            </div>
          ) : (
            <EscolherCliente
              euIdentidadeId={euIdentidadeId}
              aoEscolher={(escolhido) => {
                setModo("conta");
                aoMudar({ tipo: "conta", identidadeId: escolhido.identidadeId, nome: escolhido.nomeExibicao, nomeUsuario: escolhido.nomeUsuario });
              }}
            />
          )}
        </div>
        <div data-cliente-sem-conta className={cartao(modo === "externo")} onFocusCapture={() => modo !== "externo" && setModo("externo")}>
          <button type="button" role="radio" aria-checked={modo === "externo"} onClick={() => setModo("externo")} className="flex items-center gap-2 text-left font-semibold text-conteudo">
            <IconeCliente aria-hidden="true" className="h-5 w-5 text-marca-forte" />
            Cliente sem conta no Jaaa
          </button>
          <CampoTexto
            id="cliente-externo-nome"
            rotulo="Nome do cliente *"
            autoComplete="off"
            maxLength={80}
            value={nome}
            onChange={(evento) => setNome(evento.target.value)}
            onBlur={() => setTocado(true)}
            erro={modo === "externo" && tocado && !leitura.ok ? (leitura.erros.nome ?? null) : null}
          />
          <CampoTexto
            id="cliente-externo-telefone"
            rotulo="Telefone (opcional)"
            inputMode="tel"
            autoComplete="off"
            placeholder="(00) 00000-0000"
            value={telefone}
            onChange={(evento) => setTelefone(mascararTelefone(evento.target.value))}
            erro={modo === "externo" && tocado && !leitura.ok ? (leitura.erros.telefone ?? null) : null}
          />
          <p className="text-xs text-conteudo-suave">Não é necessário criar uma conta no Jaaa.</p>
        </div>
      </div>
    </div>
  );
}

