"use client";

import { NOME_SEGMENTO, ROTULO_CAPACIDADE, type CatalogoTiposEmpresa, type Empresa, type ModalidadePedido, type SegmentoEmpresa, type TipoEmpresa } from "@jaa/contratos";
import { useEffect, useState, type FormEvent } from "react";
import { Botao, Carregando, CampoTexto } from "@/components/ui/primitivos";
import { IconeCheck, IconeVoltar } from "@/components/ui/icones";
import { useDisponibilidadeNomeUsuario, type EstadoNomeUsuario } from "../hooks/use-disponibilidade-nome-usuario";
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
 * CRIAR EMPRESA: segmento → tipo (com "O que você vai usar" e a pergunta híbrida) → nome e @usuario.
 * Rápido de propósito: três toques até os dados de sempre. O tipo só SUGERE os recursos; depois, em
 * Configurações → Recursos, a empresa liga ou desliga cada um.
 *
 * ENDEREÇO PÚBLICO = o LINK DO JAA (`<site>/@usuario`), que já abre a conversa com a empresa (e o cardápio,
 * se houver). A rota `/loja/...` não existe — loja pública é etapa futura —, então a tela não pede mais o
 * "endereço da loja": o servidor guarda um identificador derivado do @usuario. A disponibilidade do @usuario
 * aparece enquanto se digita; a palavra final é do banco ao criar.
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
  // O @usuario é ESCOLHA de quem cria: começa vazio e nada o deriva do nome.
  const disponibilidade = useDisponibilidadeNomeUsuario(nomeUsuario);
  const [origem, setOrigem] = useState<string | null>(null);
  useEffect(() => {
    void Promise.resolve().then(() => setOrigem(window.location.origin));
  }, []);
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
      const resultado = await criarEmpresa(entradaDeCriacao({ nome, nomeUsuario }, { tipo, descricao, hibrido, modalidades }));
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
                  {itensDoQueVaiUsar(capacidadesDaEscolha(tipo, hibrido, modalidades), tipo.segmento).map((item) => (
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
                <p className="mt-2 text-xs text-conteudo-suave">Depois você pode ligar ou desligar recursos em Configurações → Recursos.</p>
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
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              Nome da empresa
              <input name="nomeEmpresa" value={nome} required maxLength={50} onChange={(evento) => setNome(evento.target.value)} className="rounded-jaa border border-borda px-2 py-1.5" />
              <span className="text-xs text-conteudo-suave">Como os clientes veem a empresa nas conversas e na busca.</span>
            </label>
            <label className="flex flex-col gap-1">
              @usuario da empresa
              <input
                name="nomeUsuarioEmpresa"
                value={nomeUsuario}
                required
                maxLength={31}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="link-da-empresa situacao-usuario-empresa"
                onChange={(evento) => setNomeUsuario(evento.target.value)}
                placeholder="Usuário da empresa"
                className="rounded-jaa border border-borda px-2 py-1.5"
              />
              <SituacaoDoUsuario estado={disponibilidade} />
            </label>
          </div>
          {/* O endereço DIGITAL da empresa no Jaaa — não o endereço físico (esse fica na Logística ou na Agenda). */}
          <div id="link-da-empresa" data-link-da-empresa className="flex flex-col gap-1 rounded-jaa bg-superficie-suave px-3 py-2">
            <span className="text-xs font-semibold text-conteudo">Link da empresa no Jaaa</span>
            <span className="break-all font-medium text-marca">
              {origem ? origem.replace(/^https?:\/\//, "") : "jaaa.com.br"}/@{disponibilidade.situacao === "vazio" ? "seu_usuario" : disponibilidade.nomeUsuario}
            </span>
            <span className="text-xs text-conteudo-suave">
              É o endereço digital da empresa, não o endereço físico. Quem abrir o link conversa com a empresa (e vê o cardápio ou os serviços). Você poderá copiá-lo depois de criar.
            </span>
          </div>
          <button type="submit" disabled={enviando || disponibilidade.situacao === "em-uso" || disponibilidade.situacao === "invalido"} className="rounded bg-marca px-3 py-2 text-white disabled:opacity-50">
            {enviando ? "Criando…" : "Criar empresa"}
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

/** Situação do @usuario enquanto se digita: disponível, em uso, formato inválido ou conferindo. */
function SituacaoDoUsuario({ estado }: { estado: EstadoNomeUsuario }) {
  if (estado.situacao === "vazio") return <span id="situacao-usuario-empresa" className="text-xs text-conteudo-suave">Letras sem acento, números ou _, começando com uma letra.</span>;
  if (estado.situacao === "verificando") return <span id="situacao-usuario-empresa" data-situacao-usuario="verificando" className="text-xs text-conteudo-suave">Conferindo…</span>;
  if (estado.situacao === "disponivel") return <span id="situacao-usuario-empresa" data-situacao-usuario="disponivel" className="text-xs font-medium text-marca">@{estado.nomeUsuario} está disponível.</span>;
  if (estado.situacao === "desconhecido") return <span id="situacao-usuario-empresa" data-situacao-usuario="desconhecido" className="text-xs text-conteudo-suave">Não foi possível conferir agora; conferimos ao criar.</span>;
  return (
    <span id="situacao-usuario-empresa" role="alert" data-situacao-usuario={estado.situacao} className="text-xs font-medium text-perigo">
      {estado.mensagem}
    </span>
  );
}
