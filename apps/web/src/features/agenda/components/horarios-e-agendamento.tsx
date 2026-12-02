"use client";

import type { AtividadeDaAgenda } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { IconeCheck, IconeCopiar, IconeVoltar } from "@/components/ui/icones";
import { Aviso, Botao, BotaoIcone, Interruptor, Selo } from "@/components/ui/primitivos";
import { CopiarHorarios, origemSugerida } from "@/features/profissional/components/editor-horarios";
import type { PropsAgenda } from "@/features/profissional/components/secao-agenda";
import { copiarHorariosDoDia, gradeDosPeriodos, gradeTemErro, periodosDaGrade, type FaixaHorario, type GradeSemanal } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import { protegerSaida } from "@/lib/saida-protegida";
import { OPERACOES_DA_AGENDA, editarAtividade } from "../lib/api-agenda";
import { TabelaHorariosSemanais } from "./tabela-horarios-semanais";

/**
 * HORÁRIOS E AGENDAMENTO de um grupo de serviços (atividade da agenda) — uma PÁGINA dentro da Agenda, não uma
 * folha estreita: cabeçalho com voltar e "Salvar", a semana em linhas compactas (dia, liga/desliga, períodos com
 * início–fim e remover na mesma linha, "+ Período" ao lado) e o agendamento pelos clientes. Nome e remoção do
 * grupo NÃO moram aqui: são de "Gerenciar grupos" (organização ≠ horários). Tudo fica
 * num RASCUNHO e "Salvar" grava pelas MESMAS rotas de sempre (horários `PUT .../horarios`, agendamento
 * `PATCH .../atividades/:id`) — nenhuma regra nova de persistência.
 * Com alteração não salva, voltar, Esc, trocar de área/identidade e fechar a aba pedem confirmação.
 */
export function HorariosEAgendamento({
  atividade,
  agrupar,
  aplicar,
  pendente,
  erroAcao,
  aoVoltar,
  aoAbrirRegras,
  tratarEsc = true,
}: Omit<PropsAgenda, "agenda"> & {
  atividade: AtividadeDaAgenda;
  agrupar: boolean;
  erroAcao: string | null;
  aoVoltar: () => void;
  aoAbrirRegras?: (() => void) | undefined;
  // Dentro de uma folha, o Esc é da folha (que pergunta pela saída protegida).
  tratarEsc?: boolean;
}) {
  const [grade, setGrade] = useState<GradeSemanal>(() => gradeDosPeriodos(atividade.periodos));
  const [permite, setPermite] = useState(atividade.permiteAgendamento);
  const [copiando, setCopiando] = useState<{ origem: number; destinos: number[] } | null>(null);
  const [saindo, setSaindo] = useState<(() => void) | null>(null);
  const [salvo, setSalvo] = useState(false);
  const [falhou, setFalhou] = useState(false);

  const periodos = periodosDaGrade(grade);
  const horariosMudaram = JSON.stringify(periodos) !== JSON.stringify(periodosDaGrade(gradeDosPeriodos(atividade.periodos)));
  const permiteMudou = permite !== atividade.permiteAgendamento;
  const alterado = horariosMudaram || permiteMudou;
  const invalida = gradeTemErro(grade);
  const salvando = pendente === `categoria-${atividade.id}-salvar`;

  // Proteção de saída: navegação do app, Esc e fechar/recarregar a aba.
  useEffect(() => {
    if (!alterado) return;
    const tirar = protegerSaida((continuar) => setSaindo(() => continuar));
    const aoSairDaPagina = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", aoSairDaPagina);
    return () => {
      tirar();
      window.removeEventListener("beforeunload", aoSairDaPagina);
    };
  }, [alterado]);

  const voltar = () => (alterado ? setSaindo(() => aoVoltar) : aoVoltar());
  useEffect(() => {
    if (!tratarEsc) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      // Esc numa janela por cima (copiar horários, confirmação) é dela.
      if (evento.key === "Escape" && !copiando && !saindo) {
        if (alterado) setSaindo(() => aoVoltar);
        else aoVoltar();
      }
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [alterado, aoVoltar, copiando, saindo, tratarEsc]);

  const mudarDia = (dia: number, faixas: FaixaHorario[]) => {
    setSalvo(false);
    setGrade((atual) => ({ ...atual, [dia]: faixas }));
  };

  async function salvar() {
    setFalhou(false);
    if (invalida) return;
    const chave = `categoria-${atividade.id}-salvar`;
    // Sem aviso flutuante (cobriria os campos): o resultado aparece ao lado do "Salvar".
    if (horariosMudaram && !(await aplicar(OPERACOES_DA_AGENDA.salvarHorarios(atividade.id, { periodos }), { chave }))) return setFalhou(true);
    if (permiteMudou && !(await aplicar(editarAtividade(atividade.id, { permiteAgendamento: permite }), { chave })))
      return setFalhou(true);
    setSalvo(true);
  }

  const situacaoSalvar = invalida ? (
    <span className="text-sm text-perigo">Corrija os horários marcados</span>
  ) : alterado ? (
    <span className="text-sm font-medium text-aviso">Alterações não salvas</span>
  ) : salvo ? (
    <span className="flex items-center gap-1 text-sm text-marca">
      <IconeCheck className="h-4 w-4" /> Alterações salvas
    </span>
  ) : null;

  return (
    <div data-horarios-e-agendamento={atividade.id} className="flex flex-col gap-6">
      <header className="sticky -top-4 z-10 -mx-1 flex items-center gap-2 border-b border-borda bg-superficie px-1 py-2 sm:gap-3">
        <BotaoIcone data-voltar-servicos aria-label="Voltar aos serviços" title="Voltar aos serviços" onClick={voltar}>
          <IconeVoltar className="h-5 w-5" />
        </BotaoIcone>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="fonte-display text-lg font-bold leading-tight text-conteudo sm:text-xl">Horários e agendamento</h2>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-conteudo-suave">
            <span className="truncate">{agrupar ? `Grupo ${atividade.nome}` : "Valem para todos os seus serviços"}</span>
            {atividade.origem === "catalogo" && <Selo>Perfil profissional</Selo>}
          </p>
          {/* No celular, a situação fica sob o título (o "Salvar" cabe na mesma linha). */}
          <p aria-live="polite" className="sm:hidden">
            {situacaoSalvar}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <p className="hidden sm:block">{situacaoSalvar}</p>
          <Botao data-salvar-horarios carregando={salvando} disabled={pendente !== null || !alterado || invalida} onClick={() => void salvar()}>
            Salvar
          </Botao>
        </div>
      </header>

      {falhou && erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}

      <section aria-labelledby="titulo-horarios-semanais" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <h3 id="titulo-horarios-semanais" className="text-base font-bold text-conteudo">
              Horários semanais
            </h3>
            <p className="text-sm text-conteudo-suave">{agrupar ? "Valem para todos os serviços deste grupo." : "Quando você atende."} Use mais de um período para pausas.</p>
          </div>
          <Botao aparencia="secundario" data-copiar-horarios onClick={() => setCopiando({ origem: origemSugerida(grade), destinos: [] })}>
            <IconeCopiar className="h-4 w-4" /> Copiar horários
          </Botao>
        </div>

        <TabelaHorariosSemanais grade={grade} aoMudarDia={mudarDia} />
        <p className="text-xs text-conteudo-suave">Passa da meia-noite? Termine em 00:00 e continue no dia seguinte.</p>
      </section>

      <section aria-labelledby="titulo-agendamento-clientes" className="flex flex-col gap-3 border-t border-borda pt-5">
        <h3 id="titulo-agendamento-clientes" className="text-base font-bold text-conteudo">
          Agendamento pelos clientes
        </h3>
        <div className="max-w-2xl">
          <Interruptor
            id={`categoria-agendamento-${atividade.id}`}
            rotulo="Clientes podem agendar"
            descricao={`Pelo Jaaa, dentro dos horários acima${agrupar ? ", para todos os serviços deste grupo" : ""}.`}
            ligado={permite}
            aoMudar={(ligado) => {
              setSalvo(false);
              setPermite(ligado);
            }}
          />
        </div>
        {aoAbrirRegras && (
          <p className="text-sm text-conteudo-suave">
            Antecedência, prazo para marcar e intervalo entre atendimentos valem para toda a agenda:{" "}
            <button type="button" onClick={() => (alterado ? setSaindo(() => aoAbrirRegras) : aoAbrirRegras())} className="font-medium text-marca-forte underline-offset-2 hover:underline">
              Regras da agenda
            </button>
          </p>
        )}
      </section>


      {copiando && (
        <CopiarHorarios
          grade={grade}
          copiando={copiando}
          aoMudar={setCopiando}
          aoCancelar={() => setCopiando(null)}
          aoAplicar={() => {
            setSalvo(false);
            setGrade((atual) => copiarHorariosDoDia(atual, copiando.origem, copiando.destinos));
            setCopiando(null);
          }}
        />
      )}
      {saindo && (
        <DialogoConfirmacao
          titulo="Sair sem salvar?"
          texto="As alterações nos horários e no agendamento ainda não foram salvas."
          rotuloConfirmar="Sair sem salvar"
          rotuloCancelar="Continuar editando"
          perigosa
          dados={{ "data-confirmar-saida": true }}
          aoCancelar={() => setSaindo(null)}
          aoConfirmar={() => {
            const continuar = saindo;
            setSaindo(null);
            continuar();
          }}
        />
      )}
    </div>
  );
}
