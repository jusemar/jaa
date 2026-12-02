import type { Empresa } from "@jaa/contratos";

const ROTULO_PAPEL: Record<Empresa["papel"], string> = { proprietario: "Proprietário" };

/**
 * Empresas que a conta opera. "Administrar" troca para a empresa (agir como ela) — o mesmo que escolher a
 * empresa no seu nome, no menu. O endereço público mostrado é o Link do Jaa (@usuario): a `/loja/...` não existe.
 */
export function ListaEmpresas({ empresas, aoAbrir, aoAdministrar }: { empresas: Empresa[]; aoAbrir: (empresa: Empresa) => void; aoAdministrar?: ((empresa: Empresa) => void) | undefined }) {
  if (empresas.length === 0) return <p className="text-sm text-conteudo-suave">Você ainda não tem empresas.</p>;

  return (
    <ol aria-label="Empresas" className="flex flex-col divide-y divide-borda rounded-jaa border border-borda text-sm">
      {empresas.map((empresa) => (
        <li key={empresa.id} data-empresa-id={empresa.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate font-medium">{empresa.nome}</span>
            <span data-endereco-publico className="block truncate text-conteudo-suave">
              @{empresa.nomeUsuario}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="rounded bg-marca-suave px-1.5 py-0.5 text-xs text-marca">{ROTULO_PAPEL[empresa.papel]}</span>
            <button type="button" onClick={() => aoAbrir(empresa)} className="min-h-9 rounded-jaa border px-2 py-1 text-xs">
              Detalhes
            </button>
            {aoAdministrar && (
              <button type="button" data-administrar-empresa={empresa.id} onClick={() => aoAdministrar(empresa)} className="min-h-9 rounded-jaa bg-marca px-2 py-1 text-xs font-medium text-marca-conteudo">
                Administrar
              </button>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
