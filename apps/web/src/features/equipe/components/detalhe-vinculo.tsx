"use client";

import { NOME_MODELO_VINCULO, ROTULO_STATUS_PROPOSTA, type CondicoesFinanceiras, type DetalheVinculo, type PropostaVinculo, type ServicoParaProposta } from "@jaa/contratos";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, Carregando, Cartao, CampoTexto, Selo } from "@/components/ui/primitivos";
import { frasesDasCondicoes } from "@/features/financeiro/lib/financeiro";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { encerrarVinculo, obterVinculo, proporCondicoes, responderProposta, servicosParaProposta, type LadoDaTela } from "../lib/api-equipe";
import { alteracoesDaProposta, avisoDaMinhaProposta, linhasDaGrade, outraParteDoVinculo, propostaSoDeHorarios, rascunhoInicial, situacaoDoVinculo } from "../lib/equipe";
import { AlteracoesPropostas } from "./alteracoes-propostas";
import { DemonstrativoServicos } from "./demonstrativo-servicos";
import { ProporHorarios } from "./propor-horarios";
import { EditorProposta } from "./editor-proposta";
import { ServicosDaEmpresa } from "./servicos-da-empresa";
import { useAvisosDaEquipe } from "../hooks/use-avisos-da-equipe";

const quando = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

/** As condições de UMA versão: modelo, serviços com preço/duração deste vínculo e a grade. */
export function CondicoesDaProposta({
  proposta,
  titulo,
  financeiroHerdado = null,
  acaoHorarios,
}: {
  proposta: PropostaVinculo;
  titulo: string;
  // Proposta sem condições financeiras HERDA as que estão em vigor (regra do vínculo): a previsão usa essas.
  financeiroHerdado?: CondicoesFinanceiras | null;
  // Condições em vigor: o caminho para propor horários novos (vira proposta; vale depois do aceite).
  acaoHorarios?: ReactNode;
}) {
  const financeiro = proposta.financeiro ?? financeiroHerdado;
  return (
    <Cartao className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-conteudo">{titulo}</h3>
        <span className="text-xs text-conteudo-suave">
          Versão {proposta.versao} · {NOME_MODELO_VINCULO[proposta.modelo]}
        </span>
      </div>
      {/* Quanto cada parte recebe por serviço (previsão pela regra da conclusão), para os dois lados, antes e depois do aceite. */}
      <DemonstrativoServicos servicos={proposta.servicos} condicoes={financeiro} herdadas={!proposta.financeiro && financeiro !== null} />
      <div data-horarios-do-vinculo className="flex flex-wrap items-start justify-between gap-2 rounded-jaa-compacto bg-superficie-suave/60 p-3">
        <div className="flex min-w-0 flex-col gap-1 text-sm text-conteudo">
          <span className="font-medium">Horários neste vínculo</span>
          {proposta.periodos.length === 0 && <span className="text-conteudo-suave">Sem horários combinados</span>}
          {/* Compacto: dias seguidos com os mesmos períodos juntos ("Seg–Sex · 09:00–18:00"). */}
          <ul className="flex flex-col gap-0.5">
            {linhasDaGrade(proposta.periodos).map((linha) => (
              <li key={linha.dias} data-linha-grade className="flex flex-wrap gap-x-2">
                <span className="min-w-16 font-semibold">{linha.dias}</span>
                <span className="text-conteudo-suave">· {linha.horarios}</span>
              </li>
            ))}
          </ul>
        </div>
        {acaoHorarios}
      </div>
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
  const [gerenciandoServicos, setGerenciandoServicos] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [encerrando, setEncerrando] = useState(false);
  const [motivo, setMotivo] = useState("");
  // Aviso de uma ação feita aqui; o da MINHA proposta é derivado do estado dela (muda com o realtime, sem F5).
  const [aviso, setAviso] = useState<{ tipo: "texto"; texto: string } | { tipo: "proposta"; propostaId: string } | null>(null);
  const [propondoHorarios, setPropondoHorarios] = useState(false);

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
  // O outro lado respondeu ESTE vínculo (ou a conexão voltou): o detalhe acompanha sem F5.
  useAvisosDaEquipe((id) => {
    if (id === null || id === vinculoId) void carregar();
  });

  useEffect(() => {
    let ativo = true;
    void buscar().then((resposta) => {
      if (ativo) adotar(resposta);
    });
    return () => {
      ativo = false;
    };
  }, [buscar, adotar]);

  async function abrirEditor(reler = false) {
    setErroAcao(null);
    setEditando(true);
    if (servicos && !reler) return;
    const resposta = await servicosParaProposta(lado, { vinculoId });
    if (resposta.ok) setServicos(resposta.dados.servicos);
    else setErroAcao(resposta.mensagem);
  }

  // Confirmações (aceita, recusada…) somem sozinhas; "aguardando" fica enquanto for verdade.
  const textoAviso = !aviso || !detalhe ? null : aviso.tipo === "texto" ? { texto: aviso.texto, final: true } : avisoDaMinhaProposta(detalhe, aviso.propostaId);
  const avisoFinal = textoAviso?.final ? textoAviso.texto : null;
  useEffect(() => {
    if (!avisoFinal) return;
    const relogio = setTimeout(() => setAviso(null), 6000);
    return () => clearTimeout(relogio);
  }, [avisoFinal]);

  async function executar(acao: () => ReturnType<typeof obterVinculo>, sucesso: string | "proposta") {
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
    setPropondoHorarios(false);
    const enviada = resposta.dados.vinculo.pendente?.id;
    setAviso(sucesso === "proposta" ? (enviada ? { tipo: "proposta", propostaId: enviada } : null) : { tipo: "texto", texto: sucesso });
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
  // Só horários: o lado precisa poder propor no MESMO modelo da versão em vigor (o resto não muda).
  const podeProporHorarios = vinculo.status === "ativo" && pode("propor") && !daOutraParte && vinculo.vigente !== null && vinculo.modelosPermitidos.includes(vinculo.vigente.modelo);

  if (propondoHorarios && vinculo.vigente) {
    return (
      <ProporHorarios
        vigente={vinculo.vigente}
        outraParte={lado.lado === "empresa" ? "o profissional" : "a empresa"}
        enviando={ocupado}
        erro={erroAcao}
        aoCancelar={() => {
          setPropondoHorarios(false);
          setErroAcao(null);
        }}
        aoEnviar={(periodos) => {
          const vigente = vinculo.vigente;
          if (vigente) void executar(() => proporCondicoes(lado, vinculo.id, { ...propostaSoDeHorarios(vigente, periodos), emRespostaA: pendente?.id ?? null }), "proposta");
        }}
      />
    );
  }

  const propostaNaMesa = pendente && !editando && (
    <section aria-label="Proposta em aberto" className="flex flex-col gap-2">
          {/* Vínculo ativo: primeiro O QUE MUDA em relação ao que vale hoje; a proposta inteira continua logo abaixo. */}
          {vinculo.status === "ativo" && vinculo.vigente && <AlteracoesPropostas alteracoes={alteracoesDaProposta(vinculo.vigente, pendente, formatarPrecoCentavos)} />}
          <CondicoesDaProposta proposta={pendente} titulo={daOutraParte ? "Proposta para você responder" : "Sua proposta (aguardando resposta)"} financeiroHerdado={vinculo.vigente?.financeiro ?? null} />
          {vinculo.status === "ativo" && <p className="text-xs text-conteudo-suave">Enquanto esta proposta não for aceita, valem as condições em vigor.</p>}
          <div className="flex flex-wrap gap-2">
            {pode("aceitar") && (
              <Botao data-aceitar-proposta carregando={ocupado} onClick={() => void executar(() => responderProposta(lado, vinculo.id, "aceitar", pendente.id), "Proposta aceita. As novas condições já estão em vigor.")}>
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
  );

  return (
    <div data-detalhe-vinculo={vinculo.id} data-status={vinculo.status} className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Botao aparencia="discreto" onClick={aoVoltar} className="-ml-2 !px-2" data-voltar-vinculos>
          <IconeVoltar className="h-4 w-4" /> Voltar
        </Botao>
      </div>
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          {/* A foto que quem vê pode ver (decidida no servidor); sem foto, as iniciais. */}
          <AvatarIdentidade identidade={{ identidadeId: outro.identidadeId, nomeExibicao: outro.nomeExibicao, tipo: lado.lado === "empresa" ? "pessoal" : "empresarial" }} fotoUrl={outro.fotoUrl ?? null} tamanho="medio" />
          <div className="flex min-w-0 flex-col">
            <h2 className="text-lg font-bold text-conteudo [overflow-wrap:anywhere]">{outro.nomeExibicao}</h2>
            <p className="text-sm text-conteudo-suave">@{outro.nomeUsuario}</p>
          </div>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Selo tom={situacao.suaVez ? "atencao" : vinculo.status === "ativo" ? "marca" : "neutro"}>{situacao.texto}</Selo>
          {vinculo.ativadoEm && <span className="text-xs text-conteudo-suave">Ativo desde {quando(vinculo.ativadoEm)}</span>}
          {vinculo.finalizadoEm && <span className="text-xs text-conteudo-suave">Finalizado em {quando(vinculo.finalizadoEm)}</span>}
        </div>
        {vinculo.motivo && <p className="text-sm text-conteudo-suave">Motivo: {vinculo.motivo}</p>}
      </header>

      {textoAviso && (
        <div data-aviso-vinculo role="status">
          <Aviso>{textoAviso.texto}</Aviso>
        </div>
      )}
      {erroAcao && !editando && <Aviso tom="erro">{erroAcao}</Aviso>}

      {/* Proposta PARA quem vê: primeiro o que mudou e as respostas; as condições em vigor ficam logo abaixo. */}
      {daOutraParte && propostaNaMesa}
      {vinculo.vigente && (
        <CondicoesDaProposta
          proposta={vinculo.vigente}
          titulo={vinculo.status === "ativo" ? "Condições em vigor" : "Últimas condições"}
          acaoHorarios={
            podeProporHorarios && !editando ? (
              <Botao
                data-propor-horarios
                aparencia="secundario"
                className="!min-h-9"
                onClick={() => {
                  setErroAcao(null);
                  setPropondoHorarios(true);
                }}
              >
                Propor novos horários
              </Botao>
            ) : null
          }
        />
      )}
      {vinculo.vigente && vinculo.status === "ativo" && (
        <p className="text-xs text-conteudo-suave">
          Mudar horários, serviços, preços ou comissão vira uma nova proposta: vale depois que {lado.lado === "empresa" ? "o profissional" : "a empresa"} aceitar, e os atendimentos já marcados
          não mudam. Para um dia específico (folga, imprevisto), use “Imprevisto” na {lado.lado === "empresa" ? "Agenda da empresa" : "sua Agenda"}.
        </p>
      )}

      {!daOutraParte && propostaNaMesa}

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
              aoEnviar={(condicoes) => void executar(() => proporCondicoes(lado, vinculo.id, { ...condicoes, emRespostaA: pendente?.id ?? null }), "proposta")}
              aoCancelar={() => setEditando(false)}
              aoGerenciarServicos={() => setGerenciandoServicos(true)}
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

      {gerenciandoServicos && (
        <ServicosDaEmpresa
          lado={lado.lado}
          aoFechar={() => {
            setGerenciandoServicos(false);
            void abrirEditor(true);
          }}
        />
      )}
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
