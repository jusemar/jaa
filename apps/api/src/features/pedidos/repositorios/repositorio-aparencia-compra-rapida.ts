import type { Banco } from "@jaa/banco";
import { empresas } from "@jaa/banco/schema";
import type { LayoutCompraRapida } from "@jaa/contratos";
import { eq } from "drizzle-orm";

/*
 * APARÊNCIA da Compra Rápida: como os produtos aparecem (lista ou grade), escolhida pelo gestor e guardada
 * na própria empresa (`empresas.layout_compra_rapida`, migration 0088). null = empresa inexistente.
 */
export async function lerLayoutCompraRapida(banco: Banco, empresaId: string): Promise<LayoutCompraRapida | null> {
  const [linha] = await banco.select({ layout: empresas.layoutCompraRapida }).from(empresas).where(eq(empresas.id, empresaId)).limit(1);
  return linha?.layout ?? null;
}

export async function definirLayoutCompraRapida(banco: Banco, empresaId: string, layout: LayoutCompraRapida): Promise<LayoutCompraRapida | null> {
  const [linha] = await banco.update(empresas).set({ layoutCompraRapida: layout }).where(eq(empresas.id, empresaId)).returning({ layout: empresas.layoutCompraRapida });
  return linha?.layout ?? null;
}
