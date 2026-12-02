"use client";

import type { IdentidadeVisivel, ServicoParaProposta, VinculoProfissional } from "@jaa/contratos";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { Aviso, Botao, Carregando, Cartao, Secao } from "@/components/ui/primitivos";
import { AreaFinanceiro } from "@/features/financeiro/components/area-financeiro";
import { convidarProfissional, listarVinculos, servicosParaProposta } from "../lib/api-equipe";
import { rascunhoInicial } from "../lib/equipe";
import { DetalheVinculoTela } from "./detalhe-vinculo";
import { EditorProposta } from "./editor-proposta";
import { EscolherProfissional } from "./escolher-profissional";
import { ServicosDaEmpresa } from "./servicos-da-empresa";
import { ListaVinculos } from "./lista-vinculos";
import { useAvisosDaEquipe } from "../hooks/use-avisos-da-equipe";

type Aba = "profissionais" | "financeiro";

/**
 * EQUIPE da empresa (capacidade `equipe`): os Profissionais (convites, propostas, vínculos ativos e finalizados) e
 * o Financeiro. Os ATENDIMENTOS não moram aqui: ficam todos na Agenda da empresa (unificada, por profissional),
 * para a operação não se dividir em dois lugares. Uma coisa por vez — lista, convite ou um vínculo.
 */
export function AreaEquipe({ empresaId, empresaIdentidadeId }: { empresaId: string; empresaIdentidadeId: string }) {
  // Estável entre renders: o detalhe relê o vínculo quando o LADO muda, não a cada pintura.
  const lado = useMemo(() => ({ lado: "empresa" as const, empresaId }), [empresaId]);
  const [aba, setAba] = useState<Aba>("profissionais");
  const [alvoDoPeriodo, setAlvoDoPeriodo] = useState<HTMLDivElement | null>(null);
  const [vinculos, setVinculos] = useState<VinculoProfissional[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [convidando, setConvidando] = useState(false);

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
  // Aceite, recusa, contraproposta ou encerramento do outro lado: a lista acompanha sem F5.
  useAvisosDaEquipe(() => void carregar());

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
    <Secao titulo="Equipe" descricao="Profissionais que atendem pela empresa e o financeiro com cada um. Os atendimentos ficam na Agenda.">
      {/* As abas e, no Financeiro, o período na mesma linha (no celular, logo abaixo). */}
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 sm:border-b sm:border-borda">
      <div role="tablist" aria-label="Equipe" className="flex w-full gap-1 overflow-x-auto border-b border-borda sm:w-auto sm:border-b-0">
        {(
          [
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
        {aba === "financeiro" && <div ref={setAlvoDoPeriodo} data-lugar-periodo className="w-full pb-1 sm:ml-auto sm:w-auto" />}
      </div>

      {aba === "financeiro" && <AreaFinanceiro lado={lado} alvoDoPeriodo={alvoDoPeriodo} />}

      {aba === "profissionais" && aberto && (
        <DetalheVinculoTela
          lado={lado}
          vinculoId={aberto}
          aoVoltar={() => setAberto(null)}
          aoMudar={() => void carregar()}
        />
      )}

      {aba === "profissionais" && !aberto && convidando && (
        <ConviteProfissional
          empresaId={empresaId}
          empresaIdentidadeId={empresaIdentidadeId}
          vinculos={vinculos}
          aoAbrirVinculo={(vinculoId) => {
            setConvidando(false);
            setAberto(vinculoId);
          }}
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

    </Secao>
  );
}

/**
 * CONVITE: quem vai atender (busca com sugestões por nome ou @usuario) e a primeira proposta (o vínculo só vale
 * quando a pessoa aceitar). Faltou serviço? "Serviços da empresa" abre o mesmo cadastro da Agenda por cima do
 * convite, sem perder o que já foi preenchido; ao voltar, a lista de serviços é relida.
 */
function ConviteProfissional({
  empresaId,
  empresaIdentidadeId,
  vinculos,
  aoCancelar,
  aoConvidar,
  aoAbrirVinculo,
}: {
  empresaId: string;
  empresaIdentidadeId: string;
  vinculos: readonly VinculoProfissional[] | null;
  aoCancelar: () => void;
  aoConvidar: (vinculoId: string) => void;
  aoAbrirVinculo: (vinculoId: string) => void;
}) {
  const [pessoa, setPessoa] = useState<IdentidadeVisivel | null>(null);
  const [servicos, setServicos] = useState<{ para: string; lista: ServicoParaProposta[] } | null>(null);
  const [gerenciandoServicos, setGerenciandoServicos] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregarServicos = useCallback(
    async (nomeUsuario: string) => {
      const resposta = await servicosParaProposta({ lado: "empresa", empresaId }, { nomeUsuario });
      if (resposta.ok) setServicos({ para: nomeUsuario, lista: resposta.dados.servicos });
      else setErro(resposta.mensagem);
    },
    [empresaId],
  );

  function escolher(escolhida: IdentidadeVisivel) {
    setErro(null);
    setPessoa(escolhida);
    setServicos(null);
    void carregarServicos(escolhida.nomeUsuario);
  }

  return (
    <Cartao className="flex flex-col gap-4 p-4">
      <h3 className="font-bold text-conteudo">Convidar profissional</h3>
      {!pessoa ? (
        <EscolherProfissional euIdentidadeId={empresaIdentidadeId} vinculos={vinculos} aoEscolher={escolher} aoAbrirVinculo={aoAbrirVinculo} />
      ) : (
        <div data-profissional-escolhido={pessoa.nomeUsuario} className="flex flex-wrap items-center gap-3 rounded-jaa-compacto bg-superficie-suave px-3 py-2">
          <AvatarIdentidade identidade={pessoa} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium text-conteudo">{pessoa.nomeExibicao}</span>
            <span className="truncate text-xs text-conteudo-suave">@{pessoa.nomeUsuario}</span>
          </span>
          <Botao aparencia="discreto" onClick={() => setPessoa(null)} disabled={enviando}>
            Trocar
          </Botao>
        </div>
      )}
      {erro && !servicos && <Aviso tom="erro">{erro}</Aviso>}
      {pessoa && !servicos && !erro && <Carregando texto="Carregando os serviços…" />}
      {pessoa && servicos && servicos.para === pessoa.nomeUsuario && (
        <EditorProposta
          servicos={servicos.lista}
          modelosPermitidos={["empresa", "negociado"]}
          inicial={rascunhoInicial(null, ["empresa", "negociado"])}
          textoEnviar="Enviar convite"
          enviando={enviando}
          erro={erro}
          aoGerenciarServicos={() => setGerenciandoServicos(true)}
          aoCancelar={aoCancelar}
          aoEnviar={(condicoes) => {
            setEnviando(true);
            void convidarProfissional(empresaId, { nomeUsuario: pessoa.nomeUsuario, ...condicoes }).then((resposta) => {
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
      {gerenciandoServicos && pessoa && (
        <ServicosDaEmpresa
          aoFechar={() => {
            setGerenciandoServicos(false);
            void carregarServicos(pessoa.nomeUsuario);
          }}
        />
      )}
    </Cartao>
  );
}
