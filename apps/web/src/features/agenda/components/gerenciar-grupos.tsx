"use client";

import { LIMITES_ATIVIDADES_AGENDA, nomeAtividadeAgendaSchema, type AgendaDaIdentidade, type AtividadeDaAgenda } from "@jaa/contratos";
import { useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { IconeLapis, IconeLixeira, IconeMais, IconeRelogio } from "@/components/ui/icones";
import { Janela } from "@/components/ui/janela";
import { Aviso, Botao, BotaoIcone, Selo } from "@/components/ui/primitivos";
import type { PropsAgenda } from "@/features/profissional/components/secao-agenda";
import { criarAtividade, editarAtividade, removerAtividade } from "../lib/api-agenda";
import { motivoParaNaoCriarGrupo, motivoParaNaoRemover, nomeDeGrupoRepetido, quantosServicos, traduzirErro } from "../lib/servicos-da-agenda";

/**
 * GERENCIAR GRUPOS — os grupos de serviços são as ATIVIDADES da agenda (não há outra estrutura): cada um tem os
 * próprios horários e o "Permitir agendamento". Aqui só a ORGANIZAÇÃO: ver, criar, renomear e remover, pelas rotas
 * de sempre (`/agenda/atividades`). Um campo aberto por vez (criar OU renomear).
 * - criar: o grupo nasce como a API o cria — SEM horários e com agendamento DESLIGADO (dito na tela); nada é ligado
 *   ou inventado. Depois, "Horários" leva à página de configuração;
 * - remover: só o grupo próprio e VAZIO (no banco, remover a atividade levaria os serviços junto);
 * - do Perfil Profissional: só leitura aqui.
 */
type Edicao = { tipo: "criar" } | { tipo: "renomear"; atividadeId: string } | null;

export function GerenciarGrupos({
  agenda,
  aplicar,
  pendente,
  erroAcao,
  aoFechar,
  aoConfigurarHorarios,
}: PropsAgenda & { erroAcao: string | null; aoFechar: () => void; aoConfigurarHorarios: (atividadeId: string) => void }) {
  const [edicao, setEdicao] = useState<Edicao>(null);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<AtividadeDaAgenda | null>(null);
  const [criadoId, setCriadoId] = useState<string | null>(null);
  const [descartando, setDescartando] = useState(false);
  const semEspaco = motivoParaNaoCriarGrupo(agenda);
  const digitado = edicao !== null && nome.trim() !== (edicao.tipo === "renomear" ? (agenda.atividades.find((atividade) => atividade.id === edicao.atividadeId)?.nome ?? "") : "");

  function abrir(nova: Edicao, inicial = "") {
    setEdicao(nova);
    setNome(inicial);
    setErro(null);
  }

  async function salvar() {
    if (!edicao) return;
    const lido = nomeAtividadeAgendaSchema.safeParse(nome);
    if (!lido.success) return setErro(lido.error.issues[0]?.message.replace("à atividade", "ao grupo") ?? "Nome inválido.");
    const exceto = edicao.tipo === "renomear" ? edicao.atividadeId : null;
    if (nomeDeGrupoRepetido(agenda, lido.data, exceto)) return setErro("Já existe um grupo com esse nome.");
    if (edicao.tipo === "renomear") {
      if (await aplicar(editarAtividade(edicao.atividadeId, { nome: lido.data }).then(traduzirErro), { sucesso: "Grupo renomeado", chave: "grupo-salvar" })) abrir(null);
      return;
    }
    const antes = new Set(agenda.atividades.map((atividade) => atividade.id));
    const nova = await aplicar(criarAtividade(lido.data).then(traduzirErro), { sucesso: "Grupo criado", chave: "grupo-salvar" });
    if (nova) {
      setCriadoId(nova.atividades.find((atividade) => !antes.has(atividade.id))?.id ?? null);
      abrir(null);
    }
  }

  const fechar = () => (digitado ? setDescartando(true) : aoFechar());

  const campo = (
    <form
      data-campo-grupo
      className="flex flex-col gap-2"
      onSubmit={(evento) => {
        evento.preventDefault();
        void salvar();
      }}
    >
      <div className="flex items-center gap-2">
        <label htmlFor="nome-grupo" className="sr-only">
          Nome do grupo
        </label>
        <input
          id="nome-grupo"
          autoFocus
          maxLength={LIMITES_ATIVIDADES_AGENDA.nomeMaximo}
          placeholder="Nome do grupo"
          value={nome}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? "nome-grupo-erro" : undefined}
          onChange={(evento) => {
            setNome(evento.target.value);
            setErro(null);
          }}
          className={`min-h-11 min-w-0 flex-1 rounded-jaa-compacto border bg-superficie px-3 text-base text-conteudo placeholder:text-conteudo-suave/60 sm:min-h-9 sm:text-sm ${erro ? "border-perigo" : "border-borda"}`}
        />
        <Botao type="submit" data-salvar-grupo carregando={pendente === "grupo-salvar"} disabled={pendente !== null}>
          {edicao?.tipo === "renomear" ? "Salvar" : "Criar"}
        </Botao>
        <Botao aparencia="discreto" onClick={() => abrir(null)}>
          Cancelar
        </Botao>
      </div>
      {erro && (
        <p id="nome-grupo-erro" role="alert" className="text-xs text-perigo">
          {erro}
        </p>
      )}
    </form>
  );

  return (
    <Janela
      rotulo="Gerenciar grupos"
      titulo="Gerenciar grupos"
      subtitulo="Grupos organizam a lista e cada um tem os próprios horários de atendimento."
      largura="compacta"
      aoFechar={removendo || descartando ? () => undefined : fechar}
      rodape={
        <div className="flex justify-end">
          <Botao aparencia="secundario" onClick={fechar}>
            Concluir
          </Botao>
        </div>
      }
    >
      <div data-painel-grupos className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y divide-borda rounded-jaa border border-borda">
          {agenda.atividades.map((atividade) => {
            const n = atividade.servicosOferecidos.length;
            const livre = atividade.origem === "livre";
            const podeRemover = motivoParaNaoRemover(atividade) === null;
            if (edicao?.tipo === "renomear" && edicao.atividadeId === atividade.id) {
              return (
                <li key={atividade.id} className="p-3">
                  {campo}
                </li>
              );
            }
            return (
              <li key={atividade.id} data-grupo={atividade.id} className={`flex items-center gap-2 py-2 pl-3 pr-2 ${criadoId === atividade.id ? "bg-marca-suave/40" : ""}`}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-2 font-medium text-conteudo [overflow-wrap:anywhere]">
                    {atividade.nome}
                    {!livre && <Selo>Perfil profissional</Selo>}
                  </span>
                  <span className="text-xs text-conteudo-suave">
                    {quantosServicos(n)}
                    {atividade.periodos.length === 0 && " · sem horários"}
                    {atividade.periodos.length > 0 && !atividade.permiteAgendamento && " · agendamento desligado"}
                  </span>
                </div>
                {criadoId === atividade.id && (
                  <Botao aparencia="discreto" className="!px-2 text-marca-forte" onClick={() => aoConfigurarHorarios(atividade.id)}>
                    <IconeRelogio className="h-4 w-4" /> Horários
                  </Botao>
                )}
                {livre && (
                  <BotaoIcone data-renomear-grupo={atividade.id} aria-label={`Renomear ${atividade.nome}`} title="Renomear" disabled={pendente !== null} onClick={() => abrir({ tipo: "renomear", atividadeId: atividade.id }, atividade.nome)}>
                    <IconeLapis className="h-4 w-4" />
                  </BotaoIcone>
                )}
                {podeRemover && (
                  <BotaoIcone data-remover-grupo={atividade.id} aria-label={`Remover ${atividade.nome}`} title="Remover" disabled={pendente !== null} onClick={() => setRemovendo(atividade)}>
                    <IconeLixeira className="h-4 w-4" />
                  </BotaoIcone>
                )}
              </li>
            );
          })}
          {agenda.atividades.length === 0 && edicao?.tipo !== "criar" && <li className="px-3 py-4 text-sm text-conteudo-suave">Nenhum grupo ainda. Ao cadastrar o primeiro serviço, ele entra em “Serviços”.</li>}
          {edicao?.tipo === "criar" && (
            <li className="flex flex-col gap-2 p-3">
              {campo}
              <p className="text-xs text-conteudo-suave">O grupo começa sem horários e com o agendamento desligado. Depois, configure em “Horários”.</p>
            </li>
          )}
        </ul>

        {edicao?.tipo !== "criar" &&
          (semEspaco ? (
            <p className="text-sm text-conteudo-suave">{semEspaco}</p>
          ) : (
            <div>
              <Botao data-criar-grupo aparencia="secundario" disabled={pendente !== null} onClick={() => abrir({ tipo: "criar" })}>
                <IconeMais className="h-4 w-4" /> Novo grupo
              </Botao>
            </div>
          ))}
        <p className="text-xs text-conteudo-suave">Só grupos sem serviços podem ser removidos: nenhum serviço é apagado junto com o grupo.</p>
        {erroAcao && pendente === null && edicao !== null && <Aviso tom="erro">{erroAcao}</Aviso>}
      </div>

      {removendo && (
        <DialogoConfirmacao
          titulo={`Remover o grupo ${removendo.nome}?`}
          texto="O grupo está vazio. Os horários dele também deixam de existir."
          rotuloConfirmar="Remover grupo"
          perigosa
          ocupado={pendente === `grupo-remover-${removendo.id}`}
          erro={pendente === null ? erroAcao : null}
          aoCancelar={() => setRemovendo(null)}
          aoConfirmar={() =>
            void aplicar(removerAtividade(removendo.id).then(traduzirErro), { sucesso: "Grupo removido", chave: `grupo-remover-${removendo.id}` }).then((nova: AgendaDaIdentidade | null) => {
              if (nova) setRemovendo(null);
            })
          }
        />
      )}
      {descartando && (
        <DialogoConfirmacao
          titulo="Descartar o nome digitado?"
          texto="O grupo ainda não foi salvo."
          rotuloConfirmar="Descartar"
          rotuloCancelar="Continuar editando"
          aoCancelar={() => setDescartando(false)}
          aoConfirmar={aoFechar}
        />
      )}
    </Janela>
  );
}
