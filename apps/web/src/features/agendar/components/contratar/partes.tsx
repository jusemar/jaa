import type { ReactNode } from "react";
import { IconeCheck } from "@/components/ui/icones";

/** Uma etapa do "contratar": título, linha de apoio opcional e o conteúdo. */
export function Etapa({ titulo, auxiliar, acao, children, dados }: { titulo: string; auxiliar?: string; acao?: ReactNode; children: ReactNode; dados?: Record<`data-${string}`, string> }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-3" {...dados}>
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="fonte-display text-base font-semibold text-conteudo">{titulo}</h3>
          {auxiliar && <p className="text-sm text-conteudo-suave">{auxiliar}</p>}
        </div>
        {acao}
      </div>
      {children}
    </section>
  );
}

/** O círculo de seleção dos cards (vazio ou com o check na cor da marca). */
export function Indicador({ ativo }: { ativo: boolean }) {
  return (
    <span aria-hidden data-indicador-selecao={ativo} className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${ativo ? "border-marca bg-marca text-marca-conteudo" : "border-borda bg-superficie"}`}>
      {ativo && <IconeCheck className="h-3 w-3" />}
    </span>
  );
}
