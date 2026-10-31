"use client";

import type { ServicoParaProposta, VinculoProfissional } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Aviso, Botao, Carregando, CampoTexto, Cartao, Secao } from "@/components/ui/primitivos";
import { FilaDeEspera } from "@/features/atendimentos/components/ferramentas-do-dia";
import { AreaFinanceiro } from "@/features/financeiro/components/area-financeiro";
import { convidarProfissional, listarVinculos, servicosParaProposta } from "../lib/api-equipe";
import { rascunhoInicial } from "../lib/equipe";
import { AgendaDaEquipe } from "./agenda-equipe";
import { DetalheVinculoTela } from "./detalhe-vinculo";
import { EditorProposta } from "./editor-proposta";
import { FluxoAgendarEquipe } from "./fluxo-agendar-equipe";
import { ListaVinculos } from "./lista-vinculos";

type Aba = "agenda" | "fila" | "profissionais" | "financeiro";

/**
 * EQUIPE da empresa (capacidade `equipe`): a Agenda da Equipe e os Profissionais (convites, propostas,
 * vínculos ativos e finalizados). Uma coisa por vez — lista, convite ou um vínculo — nunca tudo numa tela.
 */
export function AreaEquipe({ empresaId, empresaIdentidadeId, fusoHorario }: { empresaId: string; empresaIdentidadeId: string; fusoHorario: string }) {
  // Estável entre renders: o detalhe relê o vínculo quando o LADO muda, não a cada pintura.
  const lado = useMemo(() => ({ lado: "empresa" as const, empresaId }), [empresaId]);
  const [aba, setAba] = useState<Aba>("agenda");
  const [vinculos, setVinculos] = useState<VinculoProfissional[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [convidando, setConvidando] = useState(false);
  const [agendando, setAgendando] = useState(false);
  const [versao, setVersao] = useState(0);

  const buscar = useCallback(() => listarVinculos({ lado: "empresa", empresaId }), [empresaId]);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (resposta.ok) {
        setVinculos(resposta.dados.itens);
        setErro(null);
      } else setErro(resposta.mensagem);
    },
    [],
  );
  const carregar = useCallback(async () => adotar(await buscar()), [buscar, adotar]);

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  return (
    <Secao titulo="Equipe" descricao="Profissionais que atendem pela empresa e a agenda de todos eles.">
      <div role="tablist" aria-label="Equipe" className="flex gap-1 overflow-x-auto border-b border-borda">
        {(
          [
            ["agenda", "Agenda da equipe"],
            ["fila", "Fila"],
            ["profissionais", "Profissionais"],
            ["financeiro", "Financeiro"],
          ] as const
        ).map(([id, rotulo]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={aba === id}
            data-aba-equipe={id}
            onClick={() => {
              setAba(id);
              setAberto(null);
              setConvidando(false);
            }}
            className={`min-h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-sm font-medium ${aba === id ? "border-marca text-conteudo" : "border-transparent text-conteudo-suave hover:text-conteudo"}`}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {aba === "agenda" && <AgendaDaEquipe key={versao} empresaId={empresaId} empresaIdentidadeId={empresaIdentidadeId} fusoPadrao={fusoHorario} aoAgendarCliente={() => setAgendando(true)} />}

      {aba === "fila" && <FilaDeEspera porta="equipe" empresaIdentidadeId={empresaIdentidadeId} euIdentidadeId={empresaIdentidadeId} aoAtender={() => setVersao((atual) => atual + 1)} />}

      {aba === "financeiro" && <AreaFinanceiro lado={lado} />}

      {aba === "profissionais" && aberto && (
        <DetalheVinculoTela
          lado={lado}
          vinculoId={aberto}
          aoVoltar={() => setAberto(null)}
          aoMudar={() => {
            void carregar();
            setVersao((atual) => atual + 1);
          }}
        />
      )}

      {aba === "profissionais" && !aberto && convidando && (
        <ConviteProfissional
          empresaId={empresaId}
          aoCancelar={() => setConvidando(false)}
          aoConvidar={(vinculoId) => {
            setConvidando(false);
            void carregar();
            setAberto(vinculoId);
          }}
        />
      )}

      {aba === "profissionais" && !aberto && !convidando && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <Botao data-convidar-profissional onClick={() => setConvidando(true)}>
              Convidar profissional
            </Botao>
          </div>
          {erro && <Aviso tom="erro">{erro}</Aviso>}
          {!vinculos && !erro && <Carregando texto="Carregando profissionais…" />}
          {vinculos && (
            <ListaVinculos itens={vinculos} vazio={{ titulo: "Nenhum profissional ainda", descricao: "Convide quem atende pela empresa pela @usuario. O vínculo só começa quando os dois aceitarem as condições." }} aoAbrir={setAberto} />
          )}
        </div>
      )}

      {agendando && (
        <FluxoAgendarEquipe
          empresaIdentidadeId={empresaIdentidadeId}
          quem={{ quem: "empresa", empresaId }}
          euIdentidadeId={empresaIdentidadeId}
          aoFechar={() => {
            setAgendando(false);
            setVersao((atual) => atual + 1);
          }}
        />
      )}
    </Secao>
  );
}

/** CONVITE: a @usuario de quem vai atender e a primeira proposta (o vínculo só vale quando a pessoa aceitar). */
function ConviteProfissional({ empresaId, aoCancelar, aoConvidar }: { empresaId: string; aoCancelar: () => void; aoConvidar: (vinculoId: string) => void }) {
  const [nomeUsuario, setNomeUsuario] = useState("");
  const [servicos, setServicos] = useState<{ para: string; lista: ServicoParaProposta[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const usuario = nomeUsuario.trim().replace(/^@/, "");

  async function continuar() {
    setErro(null);
    const resposta = await servicosParaProposta({ lado: "empresa", empresaId }, { nomeUsuario: usuario });
    if (resposta.ok) setServicos({ para: usuario, lista: resposta.dados.servicos });
    else setErro(resposta.mensagem);
  }

  return (
    <Cartao className="flex flex-col gap-4 p-4">
      <h3 className="font-bold text-conteudo">Convidar profissional</h3>
      <form
        onSubmit={(evento) => {
          evento.preventDefault();
          void continuar();
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <div className="min-w-48 flex-1">
          <CampoTexto id="convite-usuario" rotulo="@usuario do profissional" placeholder="@usuario" autoComplete="off" value={nomeUsuario} onChange={(evento) => setNomeUsuario(evento.target.value)} />
        </div>
        <Botao type="submit" aparencia="secundario" disabled={usuario.length < 3} data-continuar-convite>
          Continuar
        </Botao>
      </form>
      {erro && !servicos && <Aviso tom="erro">{erro}</Aviso>}
      {servicos && servicos.para === usuario && (
        <EditorProposta
          servicos={servicos.lista}
          modelosPermitidos={["empresa", "negociado"]}
          inicial={rascunhoInicial(null, ["empresa", "negociado"])}
          textoEnviar="Enviar convite"
          enviando={enviando}
          erro={erro}
          aoCancelar={aoCancelar}
          aoEnviar={(condicoes) => {
            setEnviando(true);
            void convidarProfissional(empresaId, { nomeUsuario: usuario, ...condicoes }).then((resposta) => {
              setEnviando(false);
              if (resposta.ok) aoConvidar(resposta.dados.vinculo.id);
              else setErro(resposta.mensagem);
            });
          }}
        />
      )}
      {!servicos && (
        <div className="flex justify-end">
          <Botao aparencia="discreto" onClick={aoCancelar}>
            Cancelar
          </Botao>
        </div>
      )}
    </Cartao>
  );
}
