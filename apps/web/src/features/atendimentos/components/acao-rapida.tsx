"use client";

/** O próximo passo do dia, a um toque, ao lado do atendimento (na lista do dia e na agenda da equipe). */
export function AcaoRapida({ rotulo, ocupado, aoTocar }: { rotulo: string; ocupado: boolean; aoTocar: () => void }) {
  return (
    <button type="button" data-acao-rapida={rotulo} disabled={ocupado} onClick={aoTocar} className="inline-flex min-h-11 items-center justify-center self-start rounded-full bg-marca px-3 text-xs font-semibold text-marca-conteudo disabled:opacity-60 sm:min-h-8">
      {rotulo}
    </button>
  );
}
