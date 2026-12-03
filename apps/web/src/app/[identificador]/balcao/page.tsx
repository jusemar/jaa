import { notFound } from "next/navigation";
import { EntradaDoBalcao } from "@/features/compra-rapida/components/entrada-do-balcao";
import { ehModoAutoatendimento, nomeUsuarioDoSegmento } from "@/features/link/lib/link-do-jaa";

/*
 * COMPRA RÁPIDA: `/@usuario/balcao` (QR Code do balcão). `?modo=autoatendimento` liga o modo do tablet
 * da loja. O link de sempre (`/@usuario`) é outra página e não muda com a compra rápida.
 */
export default async function PaginaDoBalcao({ params, searchParams }: { params: Promise<{ identificador: string }>; searchParams: Promise<{ modo?: string | string[] }> }) {
  const [{ identificador }, { modo }] = await Promise.all([params, searchParams]);
  const nomeUsuario = nomeUsuarioDoSegmento(identificador);
  if (!nomeUsuario) notFound();
  return <EntradaDoBalcao nomeUsuario={nomeUsuario} autoatendimento={ehModoAutoatendimento(modo)} />;
}
