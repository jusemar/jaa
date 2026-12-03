import { DIAS_SEMANA, type DiaSemana } from "@jaa/contratos";

// Os sete dias marcados = "todos os dias" (null), a mesma normalização do contrato.
export function diasParaSalvar(dias: readonly DiaSemana[]): DiaSemana[] | null {
  const ordenados = DIAS_SEMANA.filter((dia) => dias.includes(dia));
  return ordenados.length === DIAS_SEMANA.length ? null : ordenados;
}

export function mesmosDias(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((dia, indice) => dia === b[indice]);
}
