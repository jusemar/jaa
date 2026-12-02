"use client";

import { formatarDuracaoMinutos, percentuaisDaRegra, previsaoPorServico, rotuloRegraComissao, type CondicoesFinanceiras, type RegraComissao } from "@jaa/contratos";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";

type ServicoComPreco = { id: string; nome: string; precoCentavos: number; duracaoMinutos: number; comissao: RegraComissao | null; origem?: "empresa" | "profissional" };

/**
 * DEMONSTRATIVO POR SERVIÇO de uma proposta ou das condições em vigor: quanto a EMPRESA e o PROFISSIONAL recebem em
 * cada atendimento, pela MESMA regra da conclusão (`previsaoPorServico` em `@jaa/contratos`). É previsão sem
 * descontos nem extras; o que vale de cada atendimento é o registrado ao concluir (nunca muda depois).
 * Desktop: tabela. Celular: um bloco por serviço, sem rolagem horizontal. Sem condições financeiras: só preço e
 * duração (a versão não trata de dinheiro).
 */
export function DemonstrativoServicos({ servicos, condicoes, herdadas = false }: { servicos: readonly ServicoComPreco[]; condicoes: CondicoesFinanceiras | null; herdadas?: boolean }) {
  const linhas = previsaoPorServico(servicos, condicoes);
  if (!linhas || !condicoes) {
    return (
      <ul className="flex flex-col divide-y divide-borda">
        {servicos.map((servico) => (
          <li key={servico.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 text-conteudo [overflow-wrap:anywhere]">
              {servico.nome}
              {servico.origem && <span className="text-xs text-conteudo-suave"> · {servico.origem === "empresa" ? "da empresa" : "do profissional"}</span>}
            </span>
            <span className="shrink-0 text-conteudo-suave">
              {formatarPrecoCentavos(servico.precoCentavos)} · {formatarDuracaoMinutos(servico.duracaoMinutos)}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  // Uma regra só para todos (o caso comum): o percentual vai no cabeçalho ("Empresa (40%)").
  const unica = linhas.every((linha) => !linha.excecao) ? percentuaisDaRegra(condicoes.comissao) : null;
  const cabecalhoEmpresa = unica ? `Empresa (${unica.empresa})` : "Empresa";
  const cabecalhoProfissional = unica ? `Profissional (${unica.profissional})` : "Profissional";

  return (
    <div data-demonstrativo-servicos className="flex flex-col gap-2">
      <div role="table" aria-label="Quanto cada parte recebe por serviço" className="overflow-hidden rounded-jaa border border-borda text-sm">
        <div role="row" className="hidden grid-cols-[minmax(0,1fr)_6.5rem_8rem_8.5rem] gap-3 border-b border-borda bg-superficie-suave px-3 py-2 text-xs font-medium uppercase tracking-wide text-conteudo-suave sm:grid">
          <span role="columnheader">Serviço</span>
          <span role="columnheader" className="text-right">
            Preço
          </span>
          <span role="columnheader" className="text-right">
            {cabecalhoEmpresa}
          </span>
          <span role="columnheader" className="text-right">
            {cabecalhoProfissional}
          </span>
        </div>
        {linhas.map((linha, indice) => {
          const servico = servicos[indice];
          return (
            <div key={servico?.id ?? indice} role="row" data-linha-demonstrativo className="grid grid-cols-2 gap-x-3 gap-y-1 border-b border-borda px-3 py-2 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_6.5rem_8rem_8.5rem] sm:items-center">
              <span role="cell" className="col-span-2 flex min-w-0 flex-col sm:col-span-1">
                <span className="font-medium text-conteudo [overflow-wrap:anywhere]">{linha.nome}</span>
                <span className="text-xs text-conteudo-suave">
                  {servico ? formatarDuracaoMinutos(servico.duracaoMinutos) : ""}
                  {/* Regra diferente da padrão (ou várias regras): dita na própria linha. */}
                  {!unica && ` · comissão ${rotuloRegraComissao(linha.regra).toLowerCase()}${linha.excecao ? " (só este serviço)" : ""}`}
                </span>
              </span>
              <span role="cell" className="col-span-2 text-conteudo sm:col-span-1 sm:text-right">
                <span className="text-conteudo-suave sm:hidden">Preço: </span>
                {formatarPrecoCentavos(linha.precoCentavos)}
              </span>
              <span role="cell" className="tabular-nums text-conteudo sm:text-right">
                <span className="block text-xs text-conteudo-suave sm:hidden">{cabecalhoEmpresa}</span>
                {formatarPrecoCentavos(linha.empresaCentavos)}
              </span>
              <span role="cell" className="tabular-nums font-medium text-conteudo sm:text-right">
                <span className="block text-xs font-normal text-conteudo-suave sm:hidden">{cabecalhoProfissional}</span>
                {formatarPrecoCentavos(linha.profissionalCentavos)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-conteudo-suave">
        Previsão por atendimento, sem descontos ou serviços extras.{" "}
        {condicoes.recebedor === "empresa" ? "O cliente paga à empresa, que repassa a parte do profissional." : "O cliente paga ao profissional, que repassa a parte da empresa."}
        {herdadas && " Condições financeiras das que estão em vigor (esta proposta não as altera)."}
      </p>
    </div>
  );
}
