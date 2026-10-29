"use client";

import { NOME_SEGMENTO, ROTULO_CAPACIDADE, type CatalogoTiposEmpresa, type Empresa, type ModalidadePedido, type SegmentoEmpresa, type TipoEmpresa } from "@jaa/contratos";
import { useEffect, useState, type FormEvent } from "react";
import { Botao, Carregando, CampoTexto } from "@/components/ui/primitivos";
import { IconeCheck, IconeVoltar } from "@/components/ui/icones";
import { criarEmpresa, listarTiposEmpresa } from "../lib/api-empresas";
import {
  alternarModalidade,
  capacidadesDaEscolha,
  entradaDeCriacao,
  erroDaDescricao,
  itensDoQueVaiUsar,
  MODALIDADES_INICIAIS,
  perguntaHibrida,
  perguntaModalidades,
  type PassoCriacao,
} from "../lib/criacao-empresa";

/*
 * CRIAR EMPRESA: segmento → tipo (com "O que você vai usar" e a pergunta híbrida) → nome, @usuario e
 * endereço da loja. Rápido de propósito: três toques até os dados de sempre. O tipo só SUGERE os
 * recursos; depois, em Perfil → Recursos, a empresa liga ou desliga cada um.
 */

const DICA_SEGMENTO: Record<SegmentoEmpresa, string> = {
  alimentacao: "Restaurante, marmitaria, lanches, doces, bebidas…",
  comercio: "Roupas, pet shop, agropecuária, mercado, eletrônicos…",
  servicos: "Salão, barbearia, estética, manicure, oficina…",
};

export function FluxoCriarEmpresa({ aoCriada }: { aoCriada: (empresa: Empresa) => void }) {
  const [catalogo, setCatalogo] = useState<CatalogoTiposEmpresa | null>(null);
  const [passo, setPasso] = useState<PassoCriacao>("segmento");
  const [segmento, setSegmento] = useState<SegmentoEmpresa | null>(null);
  const [tipo, setTipo] = useState<TipoEmpresa | null>(null);
  const [descricao, setDescricao] = useState("");
  const [hibrido, setHibrido] = useState(false);
  const [modalidades, setModalidades] = useState<readonly ModalidadePedido[]>(MODALIDADES_INICIAIS);
  const [nome, setNome] = useState("");
  const [nomeUsuario, setNomeUsuario] = useState("");
  // @usuario e endereço da loja são ESCOLHA de quem cria: começam vazios e nada os deriva do nome.
  const [slug, setSlug] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let ativo = true;
    void listarTiposEmpresa().then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setCatalogo(resultado.dados);
      else setErro(resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  const tiposDoSegmento = catalogo?.segmentos.find((item) => item.segmento === segmento)?.tipos ?? [];
  const hibrida = tipo ? perguntaHibrida(tipo) : null;
  const erroDescricao = tipo && descricao.trim() !== "" ? erroDaDescricao(tipo, descricao) : null;
  const tipoPronto = tipo !== null && erroDaDescricao(tipo, descricao) === null;

  function escolherTipo(novo: TipoEmpresa) {
    setTipo(novo);
    setHibrido(false);
    setModalidades(MODALIDADES_INICIAIS);
    setDescricao("");
  }

  async function aoCriar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!tipo) return;
    setErro(null);
    setEnviando(true);
    try {
      const resultado = await criarEmpresa(entradaDeCriacao({ nome, nomeUsuario, slug }, { tipo, descricao, hibrido, modalidades }));
      if (resultado.ok) aoCriada(resultado.dados);
      else setErro(resultado.mensagem);
    } finally {
      setEnviando(false);
    }
  }

  if (!catalogo) return erro ? <p role="alert" className="text-sm text-perigo">{erro}</p> : <Carregando texto="Carregando tipos de empresa…" />;

  return (
    <div data-fluxo-criar-empresa data-passo={passo} className="flex flex-col gap-4 rounded-jaa border border-borda p-3 text-sm sm:p-4">
      {passo === "segmento" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-base font-semibold">Qual é o seu negócio?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {catalogo.segmentos.map((item) => (
              <button
                key={item.segmento}
                type="button"
                data-segmento={item.segmento}
                onClick={() => {
                  setSegmento(item.segmento);
                  setTipo(null);
                  setPasso("tipo");
                }}
                className="flex min-h-11 flex-col items-start gap-1 rounded-jaa border border-borda bg-superficie px-3 py-3 text-left hover:border-marca hover:bg-marca-suave"
              >
                <span className="font-semibold">{item.nome}</span>
                <span className="text-xs text-conteudo-suave">{DICA_SEGMENTO[item.segmento]}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {passo === "tipo" && segmento && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Botao aparencia="discreto" data-voltar-segmento onClick={() => setPasso("segmento")} className="-ml-2 !px-2">
              <IconeVoltar className="h-4 w-4" />
              {NOME_SEGMENTO[segmento]}
            </Botao>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-base font-semibold">Escolha o tipo</legend>
            <div role="radiogroup" aria-label="Tipo de empresa" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {tiposDoSegmento.map((item) => {
                const escolhido = tipo?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={escolhido}
                    data-tipo={item.codigo}
                    onClick={() => escolherTipo(item)}
                    className={`min-h-11 rounded-jaa border px-3 py-2 text-left [overflow-wrap:anywhere] ${escolhido ? "border-marca bg-marca-suave font-semibold text-marca-suave-conteudo" : "border-borda bg-superficie hover:border-marca"}`}
                  >
                    {item.nome}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {tipo && (
            <div className="flex flex-col gap-3">
              {tipo.exigeDescricao && (
                <CampoTexto
                  id="tipo-descricao"
                  rotulo="Qual é a sua atividade?"
                  dica="Em poucas palavras, ex.: Loja de bicicletas."
                  name="tipoDescricao"
                  value={descricao}
                  maxLength={60}
                  erro={erroDescricao}
                  onChange={(evento) => setDescricao(evento.target.value)}
                />
              )}
              <section aria-label="O que você vai usar" data-o-que-vai-usar className="rounded-jaa bg-superficie-suave p-3">
                <h3 className="mb-2 font-semibold">O que você vai usar</h3>
                <ul className="flex flex-col gap-1.5">
                  {itensDoQueVaiUsar(capacidadesDaEscolha(tipo, hibrido, modalidades)).map((item) => (
                    <li key={item.capacidade} data-capacidade={item.capacidade} className="flex items-center gap-2">
                      <IconeCheck className="h-4 w-4 shrink-0 text-marca" />
                      <span>
                        {item.rotulo}
                        {item.emBreve && <span className="text-conteudo-suave"> (em breve)</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                {perguntaModalidades(tipo, hibrido) && (
                  <fieldset data-modalidades-criacao className="mt-3 flex flex-col gap-1 border-t border-borda pt-3">
                    <legend className="mb-1 font-medium">Como o cliente recebe o pedido?</legend>
                    {(["entrega", "retirada"] as const).map((modalidade) => (
                      <label key={modalidade} className="flex min-h-11 items-center gap-2">
                        <input
                          type="checkbox"
                          data-modalidade-criacao={modalidade}
                          checked={modalidades.includes(modalidade)}
                          // A última marcada não desmarca: pedido precisa de ao menos uma forma de chegar ao cliente.
                          onChange={() => setModalidades((atuais) => alternarModalidade(atuais, modalidade))}
                          className="h-5 w-5 accent-marca"
                        />
                        <span>{ROTULO_CAPACIDADE[modalidade]}</span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {hibrida && (
                  <label className="mt-3 flex min-h-11 items-center gap-2 border-t border-borda pt-3">
                    <input type="checkbox" data-pergunta-hibrida checked={hibrido} onChange={(evento) => setHibrido(evento.target.checked)} className="h-5 w-5 accent-marca" />
                    <span>{hibrida.pergunta}</span>
                  </label>
                )}
                <p className="mt-2 text-xs text-conteudo-suave">Depois você pode ligar ou desligar recursos em Perfil → Recursos.</p>
              </section>
              <Botao data-continuar-criacao disabled={!tipoPronto} onClick={() => setPasso("dados")}>
                Continuar
              </Botao>
            </div>
          )}
        </div>
      )}

      {passo === "dados" && tipo && (
        <form aria-label="Criar empresa" onSubmit={(evento) => void aoCriar(evento)} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-jaa bg-superficie-suave px-3 py-2">
            <span data-tipo-escolhido={tipo.codigo}>
              <span className="text-conteudo-suave">Tipo: </span>
              <span className="font-medium">{tipo.exigeDescricao ? descricao.trim() : tipo.nome}</span>
            </span>
            <Botao aparencia="discreto" data-alterar-tipo onClick={() => setPasso("tipo")} className="!min-h-9 !px-2">
              Alterar
            </Botao>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              Nome da empresa
              <input name="nomeEmpresa" value={nome} required maxLength={50} onChange={(evento) => setNome(evento.target.value)} className="rounded-jaa border border-borda px-2 py-1.5" />
            </label>
            <label className="flex flex-col gap-1">
              @usuario da empresa
              <input name="nomeUsuarioEmpresa" value={nomeUsuario} required maxLength={31} autoComplete="off" onChange={(evento) => setNomeUsuario(evento.target.value)} placeholder="Usuário da empresa" className="rounded-jaa border border-borda px-2 py-1.5" />
            </label>
            <label className="flex flex-col gap-1">
              Endereço da loja (/loja/…)
              <input name="slugEmpresa" value={slug} required maxLength={60} autoComplete="off" onChange={(evento) => setSlug(evento.target.value)} placeholder="Endereço da loja" className="rounded-jaa border border-borda px-2 py-1.5" />
            </label>
          </div>
          <button type="submit" disabled={enviando} className="rounded bg-marca px-3 py-2 text-white disabled:opacity-50">
            Criar empresa
          </button>
        </form>
      )}

      {erro && (
        <p role="alert" className="text-sm text-perigo">
          {erro}
        </p>
      )}
    </div>
  );
}
