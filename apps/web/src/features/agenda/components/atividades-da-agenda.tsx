"use client";

import { LIMITES_ATIVIDADES_AGENDA, nomeAtividadeAgendaSchema, type AtividadeDaAgenda } from "@jaa/contratos";
import { useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { IconeMais, IconeSetaBaixo } from "@/components/ui/icones";
import { Botao, CampoTexto, Cartao, EstadoVazio, Interruptor, Selo } from "@/components/ui/primitivos";
import { EditorHorarios } from "@/features/profissional/components/editor-horarios";
import { ServicosOferecidos } from "@/features/profissional/components/servicos-oferecidos";
import type { PropsAgenda } from "@/features/profissional/components/secao-agenda";
import { resumoHorarios } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import { OPERACOES_DA_AGENDA, criarAtividade, editarAtividade, removerAtividade } from "../lib/api-agenda";
import { CartaoAgenda } from "./visual-agenda";

/**
 * ATIVIDADES DA AGENDA — tudo o que a agenda oferece, de onde quer que venha:
 * - LIVRES ("Aulas particulares"): nome próprio, criadas aqui, sem profissão nem catálogo;
 * - do PERFIL PROFISSIONAL (catálogo): o mesmo registro da área Profissional, com um selo discreto. Aqui
 *   não se renomeia nem se remove (é o perfil que decide), mas horários, serviços e "Permitir agendamento"
 *   são da agenda e se ajustam daqui também.
 * Horários e serviços são as MESMAS telas do Perfil Profissional, gravando pela porta da agenda.
 */
export function AtividadesDaAgenda({ agenda, aplicar, pendente, recemAtivada = false }: PropsAgenda & { recemAtivada?: boolean }) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const atividades = agenda.atividades;
  const livres = atividades.filter((atividade) => atividade.origem === "livre").length;
  const noLimite = livres >= LIMITES_ATIVIDADES_AGENDA.maximoLivres;

  async function criar(nome: string) {
    const antes = new Set(atividades.map((atividade) => atividade.id));
    const nova = await aplicar(criarAtividade(nome), { sucesso: "Atividade criada", chave: "atividade-criar" });
    if (!nova) return false;
    // Criada: abre para configurar (horários e serviços).
    setCriando(false);
    setAberta(nova.atividades.find((atividade) => !antes.has(atividade.id))?.id ?? null);
    return true;
  }

  const formulario = <NovaAtividade pendente={pendente} aoCriar={criar} aoCancelar={() => setCriando(false)} />;

  if (atividades.length === 0) {
    return (
      <div data-atividades-agenda="vazio" className="flex flex-col gap-4">
        {criando ? (
          formulario
        ) : (
          <EstadoVazio
            titulo={recemAtivada ? "Sua Agenda está pronta" : "Crie sua primeira atividade"}
            descricao={
              recemAtivada ? "Crie sua primeira atividade para começar a receber agendamentos." : "Defina o que você oferece, os horários e os serviços disponíveis."
            }
            acao={
              <Botao data-criar-atividade onClick={() => setCriando(true)}>
                <IconeMais className="h-4 w-4" /> Criar atividade
              </Botao>
            }
          />
        )}
      </div>
    );
  }

  return (
    <div data-atividades-agenda className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-conteudo-suave">O que você oferece na agenda: horários, serviços e se recebe agendamentos.</p>
        {!criando && !noLimite && (
          <Botao data-nova-atividade aparencia="secundario" onClick={() => setCriando(true)}>
            <IconeMais className="h-4 w-4" /> Nova atividade
          </Botao>
        )}
      </div>
      {criando && formulario}
      {noLimite && <p className="text-sm text-conteudo-suave">Você chegou ao máximo de {LIMITES_ATIVIDADES_AGENDA.maximoLivres} atividades próprias.</p>}
      <ul className="flex flex-col gap-3">
        {atividades.map((atividade) => (
          <li key={atividade.id}>
            <CartaoAtividade
              atividade={atividade}
              aberta={aberta === atividade.id}
              aoAlternar={() => setAberta(aberta === atividade.id ? null : atividade.id)}
              agenda={agenda}
              aplicar={aplicar}
              pendente={pendente}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function NovaAtividade({ pendente, aoCriar, aoCancelar }: { pendente: string | null; aoCriar: (nome: string) => Promise<boolean>; aoCancelar: () => void }) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Cartao>
      <form
        aria-label="Nova atividade"
        data-form-nova-atividade
        className="flex flex-col gap-3 p-4"
        onSubmit={(evento) => {
          evento.preventDefault();
          const lido = nomeAtividadeAgendaSchema.safeParse(nome);
          if (!lido.success) return setErro(lido.error.issues[0]?.message ?? "Nome inválido.");
          void aoCriar(lido.data);
        }}
      >
        <CampoTexto
          id="nova-atividade-nome"
          rotulo="Nome da atividade"
          placeholder="Ex.: Aulas particulares, Consultoria, Mentoria"
          maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
          value={nome}
          erro={erro ?? undefined}
          onChange={(evento) => {
            setNome(evento.target.value);
            setErro(null);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Botao type="submit" carregando={pendente === "atividade-criar"} textoCarregando="Criando…" disabled={pendente !== null}>
            Criar atividade
          </Botao>
          <Botao aparencia="discreto" onClick={aoCancelar}>
            Cancelar
          </Botao>
        </div>
      </form>
    </Cartao>
  );
}

function CartaoAtividade({ atividade, aberta, aoAlternar, aplicar, pendente }: PropsAgenda & { atividade: AtividadeDaAgenda; aberta: boolean; aoAlternar: () => void }) {
  const livre = atividade.origem === "livre";
  const semHorarios = atividade.periodos.length === 0;
  const ativos = atividade.servicosOferecidos.filter((servico) => servico.ativo).length;
  return (
    <CartaoAgenda className="flex flex-col">
      <button type="button" data-atividade-agenda={atividade.id} aria-expanded={aberta} onClick={aoAlternar} className="flex w-full items-start justify-between gap-3 p-4 text-left">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-conteudo [overflow-wrap:anywhere]">{atividade.nome}</span>
            {!livre && <Selo>Perfil profissional</Selo>}
          </span>
          <span className="text-sm text-conteudo-suave">
            {atividade.permiteAgendamento ? "Recebendo agendamentos" : "Agendamento desligado"} · {ativos === 1 ? "1 serviço" : `${ativos} serviços`}
            {semHorarios ? " · " : ""}
            {semHorarios && <span className="text-aviso">defina os horários</span>}
          </span>
        </span>
        <IconeSetaBaixo className={`mt-1 h-4 w-4 shrink-0 text-conteudo-suave transition-transform ${aberta ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {aberta && <EdicaoAtividade atividade={atividade} aplicar={aplicar} pendente={pendente} />}
    </CartaoAgenda>
  );
}

/** O que se faz numa atividade aberta: renomear e remover SÓ se for livre; agendamento, horários e serviços em todas. */
export function EdicaoAtividade({ atividade, aplicar, pendente }: Omit<PropsAgenda, "agenda"> & { atividade: AtividadeDaAgenda }) {
  const livre = atividade.origem === "livre";
  const [nome, setNome] = useState(atividade.nome);
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);
  const nomeMudou = nome.trim() !== atividade.nome;

  async function renomear() {
    const lido = nomeAtividadeAgendaSchema.safeParse(nome);
    if (!lido.success) return setErroNome(lido.error.issues[0]?.message ?? "Nome inválido.");
    await aplicar(editarAtividade(atividade.id, { nome: lido.data }), { sucesso: "Atividade renomeada", chave: `atividade-nome-${atividade.id}` });
  }

  return (
    <div data-edicao-atividade={atividade.id} className="flex flex-col gap-5 border-t border-borda p-4">
      {livre ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(evento) => {
            evento.preventDefault();
            void renomear();
          }}
        >
          <div className="min-w-0 flex-1">
            <CampoTexto
              id={`atividade-nome-${atividade.id}`}
              rotulo="Nome da atividade"
              maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
              value={nome}
              erro={erroNome ?? undefined}
              onChange={(evento) => {
                setNome(evento.target.value);
                setErroNome(null);
              }}
            />
          </div>
          {nomeMudou && (
            <Botao type="submit" aparencia="secundario" carregando={pendente === `atividade-nome-${atividade.id}`} disabled={pendente !== null}>
              Salvar nome
            </Botao>
          )}
        </form>
      ) : (
        <p className="text-sm text-conteudo-suave">O nome e as especialidades desta atividade são do seu Perfil Profissional. Horários, serviços e agendamento você ajusta aqui.</p>
      )}

      <Interruptor
        id={`agenda-permite-${atividade.id}`}
        rotulo="Permitir agendamento"
        descricao="Clientes podem marcar horário nesta atividade pelo Jaaa, dentro dos horários dela."
        ligado={atividade.permiteAgendamento}
        disabled={pendente !== null}
        aoMudar={(ligado) =>
          void aplicar(editarAtividade(atividade.id, { permiteAgendamento: ligado }), { sucesso: ligado ? "Agendamento ativado" : "Agendamento desativado", chave: `agendamento-${atividade.id}` })
        }
      />

      <section aria-label="Horários" className="flex flex-col gap-2">
        <h3 className="text-base font-bold text-conteudo">Horários</h3>
        {atividade.periodos.length === 0 ? (
          <p className="text-sm text-aviso">Ainda sem horários: defina quando você atende para a agenda oferecer horários.</p>
        ) : (
          <p className="text-sm text-conteudo-suave">{resumoHorarios(atividade.periodos).join(" · ")}</p>
        )}
        <EditorHorarios key={JSON.stringify(atividade.periodos)} atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DA_AGENDA} pendente={pendente} aoMudarPendencia={() => undefined} />
      </section>

      <ServicosOferecidos atividade={atividade} aplicar={aplicar} operacoes={OPERACOES_DA_AGENDA} pendente={pendente} aoMudarPendencia={() => undefined} />

      {livre && (
        <div>
          <Botao data-remover-atividade aparencia="discreto" disabled={pendente !== null} onClick={() => setConfirmandoRemocao(true)}>
            Remover atividade
          </Botao>
        </div>
      )}
      {confirmandoRemocao && (
        <DialogoConfirmacao
          titulo={`Remover ${atividade.nome}?`}
          texto="Saem juntos os serviços e os horários desta atividade. Atividade com agendamentos não pode ser removida."
          rotuloConfirmar="Remover"
          perigosa
          ocupado={pendente === `atividade-remover-${atividade.id}`}
          aoCancelar={() => setConfirmandoRemocao(false)}
          aoConfirmar={() =>
            void aplicar(removerAtividade(atividade.id), { sucesso: `${atividade.nome} removida`, chave: `atividade-remover-${atividade.id}` }).then(() => setConfirmandoRemocao(false))
          }
        />
      )}
    </div>
  );
}
