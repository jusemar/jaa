"use client";

import { NOME_MODELO_VINCULO, ROTULO_STATUS_PROPOSTA, formatarDuracaoMinutos, type DetalheVinculo, type PropostaVinculo, type ServicoParaProposta } from "@jaa/contratos";
import { useCallback, useEffect, useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, Carregando, Cartao, CampoTexto, Selo } from "@/components/ui/primitivos";
import { frasesDasCondicoes } from "@/features/financeiro/lib/financeiro";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { encerrarVinculo, obterVinculo, proporCondicoes, responderProposta, servicosParaProposta, type LadoDaTela } from "../lib/api-equipe";
import { outraParteDoVinculo, rascunhoInicial, situacaoDoVinculo, textoDaGrade } from "../lib/equipe";
import { EditorProposta } from "./editor-proposta";

const quando = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** As condições de UMA versão: modelo, serviços com preço/duração deste vínculo e a grade. */
export function CondicoesDaProposta({ proposta, titulo }: { proposta: PropostaVinculo; titulo: string }) {
  return (
    <Cartao className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-conteudo">{titulo}</h3>
        <span className="text-xs text-conteudo-suave">
          Versão {proposta.versao} · {NOME_MODELO_VINCULO[proposta.modelo]}
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-borda">
        {proposta.servicos.map((servico) => (
          <li key={servico.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 [overflow-wrap:anywhere] text-conteudo">
              {servico.nome} <span className="text-xs text-conteudo-suave">· {servico.origem === "empresa" ? "da empresa" : "do profissional"}</span>
            </span>
            <span className="shrink-0 text-conteudo-suave">
              {formatarPrecoCentavos(servico.precoCentavos)} · {formatarDuracaoMinutos(servico.duracaoMinutos)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-conteudo">
        <span className="text-conteudo-suave">Horários: </span>
        {textoDaGrade(proposta.periodos)}
      </p>
      {proposta.financeiro && (
        <ul data-condicoes-financeiras className="flex flex-col gap-0.5 rounded-jaa-compacto bg-superficie-suave p-2 text-sm text-conteudo">
          {frasesDasCondicoes(proposta.financeiro, proposta.servicos).map((frase) => (
            <li key={frase}>{frase}</li>
          ))}
        </ul>
      )}
      {proposta.mensagem && <p className="whitespace-pre-line rounded-jaa-compacto bg-superficie-suave p-2 text-sm text-conteudo">“{proposta.mensagem}”</p>}
    </Cartao>
  );
}

/**
 * UM VÍNCULO, de qualquer lado: a situação (de quem é a vez), as condições VIGENTES, a proposta na mesa com
 * as respostas que o servidor permite (aceitar, recusar, contrapropor, retirar), o histórico de versões e o
 * encerramento. Nada é decidido aqui: as ações vêm prontas em `vinculo.acoes`.
 */
export function DetalheVinculoTela({ lado, vinculoId, aoVoltar, aoMudar }: { lado: LadoDaTela; vinculoId: string; aoVoltar: () => void; aoMudar: () => void }) {
  const [detalhe, setDetalhe] = useState<DetalheVinculo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [servicos, setServicos] = useState<ServicoParaProposta[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [encerrando, setEncerrando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);

  const buscar = useCallback(() => obterVinculo(lado, vinculoId), [lado, vinculoId]);
  const adotar = useCallback(
    (resposta: Awaited<ReturnType<typeof buscar>>) => {
      if (resposta.ok) {
        setDetalhe(resposta.dados);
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

  async function abrirEditor() {
    setErroAcao(null);
    setEditando(true);
    if (servicos) return;
    const resposta = await servicosParaProposta(lado, { vinculoId });
    if (resposta.ok) setServicos(resposta.dados.servicos);
    else setErroAcao(resposta.mensagem);
  }

  async function executar(acao: () => ReturnType<typeof obterVinculo>, sucesso: string) {
    setOcupado(true);
    setErroAcao(null);
    const resposta = await acao();
    setOcupado(false);
    if (!resposta.ok) {
      setErroAcao(resposta.mensagem);
      // Mudou enquanto a tela estava aberta: relê para mostrar a versão atual.
      if (resposta.codigo === "PROPOSTA_DESATUALIZADA") void carregar();
      return false;
    }
    setDetalhe(resposta.dados);
    setEditando(false);
    setAviso(sucesso);
    aoMudar();
    return true;
  }

  if (erro) return <Aviso tom="erro">{erro}</Aviso>;
  if (!detalhe) return <Carregando texto="Carregando vínculo…" />;
  const { vinculo, propostas } = detalhe;
  const outro = outraParteDoVinculo(vinculo);
  const situacao = situacaoDoVinculo(vinculo);
  const pode = (acao: (typeof vinculo.acoes)[number]) => vinculo.acoes.includes(acao);
  const pendente = vinculo.pendente;
  const daOutraParte = pendente && pendente.autor !== vinculo.lado;

  return (
    <div data-detalhe-vinculo={vinculo.id} data-status={vinculo.status} className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Botao aparencia="discreto" onClick={aoVoltar} className="-ml-2 !px-2" data-voltar-vinculos>
          <IconeVoltar className="h-4 w-4" /> Voltar
        </Botao>
      </div>
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-bold text-conteudo [overflow-wrap:anywhere]">{outro.nomeExibicao}</h2>
        <p className="text-sm text-conteudo-suave">@{outro.nomeUsuario}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Selo tom={situacao.suaVez ? "atencao" : vinculo.status === "ativo" ? "marca" : "neutro"}>{situacao.texto}</Selo>
          {vinculo.ativadoEm && <span className="text-xs text-conteudo-suave">Ativo desde {quando(vinculo.ativadoEm)}</span>}
          {vinculo.finalizadoEm && <span className="text-xs text-conteudo-suave">Finalizado em {quando(vinculo.finalizadoEm)}</span>}
        </div>
        {vinculo.motivo && <p className="text-sm text-conteudo-suave">Motivo: {vinculo.motivo}</p>}
      </header>

      {aviso && <Aviso>{aviso}</Aviso>}
      {erroAcao && !editando && <Aviso tom="erro">{erroAcao}</Aviso>}

      {vinculo.vigente && <CondicoesDaProposta proposta={vinculo.vigente} titulo={vinculo.status === "ativo" ? "Condições em vigor" : "Últimas condições"} />}

      {pendente && !editando && (
        <section aria-label="Proposta em aberto" className="flex flex-col gap-2">
          <CondicoesDaProposta proposta={pendente} titulo={daOutraParte ? "Proposta para você responder" : "Sua proposta (aguardando resposta)"} />
          {vinculo.status === "ativo" && <p className="text-xs text-conteudo-suave">Enquanto esta proposta não for aceita, valem as condições em vigor.</p>}
          <div className="flex flex-wrap gap-2">
            {pode("aceitar") && (
              <Botao data-aceitar-proposta carregando={ocupado} onClick={() => void executar(() => responderProposta(lado, vinculo.id, "aceitar", pendente.id), "Proposta aceita. As condições já valem.")}>
                Aceitar
              </Botao>
            )}
            {pode("aceitar") && (
              <Botao aparencia="secundario" data-contrapropor onClick={() => void abrirEditor()}>
                Contrapropor
              </Botao>
            )}
            {pode("recusar") && (
              <Botao aparencia="discreto" data-recusar-proposta disabled={ocupado} onClick={() => void executar(() => responderProposta(lado, vinculo.id, "recusar", pendente.id), "Proposta recusada.")}>
                Recusar
              </Botao>
            )}
            {pode("retirar") && (
              <Botao aparencia="discreto" data-retirar-proposta disabled={ocupado} onClick={() => void executar(() => responderProposta(lado, vinculo.id, "retirar", pendente.id), "Proposta retirada.")}>
                Retirar proposta
              </Botao>
            )}
          </div>
        </section>
      )}

      {editando && (
        <Cartao className="p-4">
          {servicos ? (
            <EditorProposta
              servicos={servicos}
              modelosPermitidos={vinculo.modelosPermitidos}
              inicial={rascunhoInicial(pendente ?? vinculo.vigente, vinculo.modelosPermitidos)}
              textoEnviar={daOutraParte ? "Enviar contraproposta" : "Enviar proposta"}
              enviando={ocupado}
              erro={erroAcao}
              aoEnviar={(condicoes) => void executar(() => proporCondicoes(lado, vinculo.id, { ...condicoes, emRespostaA: pendente?.id ?? null }), "Proposta enviada. Aguardando resposta.")}
              aoCancelar={() => setEditando(false)}
            />
          ) : erroAcao ? (
            <Aviso tom="erro">{erroAcao}</Aviso>
          ) : (
            <Carregando texto="Carregando serviços…" />
          )}
        </Cartao>
      )}

      {!editando && (pode("propor") || pode("encerrar")) && (
        <div className="flex flex-wrap gap-2 border-t border-borda pt-3">
          {pode("propor") && !daOutraParte && (
            <Botao aparencia="secundario" data-propor-condicoes onClick={() => void abrirEditor()}>
              {pendente ? "Alterar minha proposta" : "Propor novas condições"}
            </Botao>
          )}
          {pode("encerrar") && (
            <Botao aparencia="discreto" data-encerrar-vinculo onClick={() => setEncerrando(true)}>
              {vinculo.status === "ativo" ? "Encerrar vínculo" : "Encerrar negociação"}
            </Botao>
          )}
        </div>
      )}

      <section aria-labelledby="historico-vinculo" className="flex flex-col gap-2">
        <h3 id="historico-vinculo" className="text-sm font-bold text-conteudo">
          Histórico de propostas
        </h3>
        <ol className="flex flex-col gap-1 text-sm">
          {propostas.map((proposta) => (
            <li key={proposta.id} className="flex flex-wrap justify-between gap-2 rounded-jaa-compacto bg-superficie-suave px-3 py-2">
              <span className="text-conteudo">
                v{proposta.versao} · {proposta.autor === "empresa" ? "Empresa" : "Profissional"} · {NOME_MODELO_VINCULO[proposta.modelo]}
              </span>
              <span className="text-conteudo-suave">
                {ROTULO_STATUS_PROPOSTA[proposta.status]} · {quando(proposta.criadoEm)}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {encerrando && (
        <DialogoConfirmacao
          titulo={vinculo.status === "ativo" ? "Encerrar vínculo?" : "Encerrar negociação?"}
          texto={
            <div className="flex flex-col gap-3">
              <p>{vinculo.status === "ativo" ? "Ninguém mais agenda por este vínculo. Os atendimentos já marcados continuam — decidam o que fazer com eles. O histórico fica guardado." : "A negociação termina sem acordo. O histórico fica guardado."}</p>
              <CampoTexto id="motivo-encerramento" rotulo="Motivo (opcional)" value={motivo} maxLength={200} onChange={(evento) => setMotivo(evento.target.value)} />
            </div>
          }
          rotuloConfirmar="Encerrar"
          perigosa
          ocupado={ocupado}
          erro={erroAcao}
          dados={{ "data-confirmar-encerrar": true }}
          aoConfirmar={() => void executar(() => encerrarVinculo(lado, vinculo.id, motivo), "Encerrado.").then((feito) => feito && setEncerrando(false))}
          aoCancelar={() => setEncerrando(false)}
        />
      )}
    </div>
  );
}
