import Image from "next/image";
import { rotuloStatusPedido, type StatusPedido } from "@jaa/contratos";
import { IconeCheck, IconeCesta, IconeConversa, IconeMoto, IconePedidos, IconePrato, IconeSeta } from "@/components/ui/icones";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { imagens, pratos } from "./dados-da-demonstracao";

const menu = [
  { nome: "Conversas", Icone: IconeConversa },
  { nome: "Pedidos", Icone: IconePedidos },
  { nome: "Produtos", detalhe: "Cardápio", Icone: IconePrato },
  { nome: "Logística", detalhe: "Entregadores", Icone: IconeMoto },
];

const pedidos: { numero: number; item: string; status: StatusPedido; destaque: string }[] = [
  { numero: 42, item: "Feijoada", status: "recebido", destaque: "bg-marca-suave text-marca-suave-conteudo" },
  { numero: 41, item: "Filé de peixe", status: "em_preparacao", destaque: "bg-aviso/10 text-aviso" },
  { numero: 40, item: "Feijoada", status: "pronto", destaque: "bg-superficie-suave text-conteudo" },
];

export function HeroEcossistema() {
  return (
    <figure className="relative isolate min-w-0">
      <div aria-hidden="true" className="absolute inset-x-4 inset-y-7 -z-10 rounded-full bg-[#b7f36e]/15 blur-3xl" />

      <div className="relative grid min-w-0 items-start gap-3 min-[440px]:grid-cols-[minmax(0,1fr)_minmax(8rem,35%)] min-[440px]:gap-0">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-white/25 bg-superficie text-conteudo shadow-xl min-[440px]:-mr-3 min-[440px]:mt-3 min-[440px]:rounded-3xl">
          <div className="flex items-center gap-3 border-b border-borda bg-superficie-suave px-3 py-2.5 sm:px-4">
            <div aria-hidden="true" className="hidden gap-1 min-[560px]:flex">
              <span className="size-1.5 rounded-full bg-borda" />
              <span className="size-1.5 rounded-full bg-borda" />
              <span className="size-1.5 rounded-full bg-borda" />
            </div>
            <Image src={imagens.logo} alt="" width={28} height={28} className="rounded-full" />
            <div className="min-w-0">
              <p className="text-xs font-extrabold">Sabor da Casa</p>
              <p className="text-[0.65rem] text-conteudo-suave">Painel do restaurante</p>
            </div>
          </div>
          <div className="grid min-h-[13.5rem] grid-cols-[minmax(5.25rem,30%)_1fr] sm:min-h-[16rem]">
            <ul aria-label="Áreas do painel" className="space-y-1 border-r border-borda bg-superficie-suave/55 p-1.5 min-[540px]:p-2.5">
              {menu.map(({ nome, detalhe, Icone }) => (
                <li key={nome} className={`flex min-h-8 items-center gap-1.5 rounded-lg p-1.5 text-[0.64rem] font-bold sm:text-xs ${nome === "Pedidos" ? "bg-marca-suave text-marca-suave-conteudo" : "text-conteudo"}`}>
                  <Icone aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{nome}{detalhe && <small className="block text-[0.56rem] font-normal sm:text-[0.66rem]">{detalhe}</small>}</span>
                </li>
              ))}
            </ul>
            <div className="min-w-0 px-2.5 py-3 sm:px-4">
              <p className="mb-2 font-display text-sm font-extrabold sm:text-lg">Pedidos</p>
              <ul className="divide-y divide-borda/80">
                {pedidos.map(({ numero, item, status, destaque }) => (
                  <li key={numero} className={`flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-2.5 ${status === "recebido" ? "motion-safe:animate-demo-abrir motion-safe:[animation-delay:180ms] motion-safe:[animation-fill-mode:both]" : ""}`}>
                    <div className="min-w-0">
                      <p className="text-[0.66rem] font-extrabold sm:text-xs">Pedido #{numero}</p>
                      <p className="text-[0.6rem] leading-tight text-conteudo-suave sm:text-[0.7rem]">{item}</p>
                    </div>
                    <span className={`max-w-full rounded-md px-1.5 py-0.5 text-[0.58rem] font-bold sm:text-[0.66rem] ${destaque}`}>{rotuloStatusPedido(status)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="relative z-10 mx-auto w-full max-w-[15.5rem] rounded-[1.65rem] border-[5px] border-[#1f4737] bg-superficie text-conteudo shadow-xl max-[439px]:-mt-9 max-[439px]:mr-4 min-[440px]:max-w-none">
          <div className="mx-auto mt-1 h-1 w-8 rounded-full bg-borda" aria-hidden="true" />
          <div className="px-2.5 pb-2.5 pt-2">
            <div className="mb-2 flex items-center gap-1.5">
              <Image src={imagens.logo} alt="" width={25} height={25} className="rounded-full" />
              <div className="min-w-0">
                <p className="text-[0.65rem] font-extrabold sm:text-xs">Sabor da Casa</p>
                <p className="text-[0.6rem] text-conteudo-suave">Cardápio</p>
              </div>
            </div>
            <ul className="space-y-1.5">
              {pratos.slice(0, 2).map((prato) => (
                <li key={prato.id} className="overflow-hidden rounded-lg border border-borda bg-superficie">
                  {prato.imagemUrl && <Image src={prato.imagemUrl} alt="" width={200} height={115} sizes="(max-width: 440px) 240px, 190px" className="aspect-[2.25] w-full object-cover min-[440px]:aspect-[2.5]" />}
                  <div className="flex flex-wrap items-center justify-between gap-x-1 px-1.5 py-1">
                    <p className="text-xs font-bold">{prato.nome}</p>
                    <p className="text-[0.7rem] font-bold text-marca">{formatarPrecoCentavos(prato.precoCentavos)}</p>
                  </div>
                </li>
              ))}
            </ul>
            <a href="#montagem" className="mt-2 flex min-h-11 items-center justify-center gap-1 rounded-lg bg-marca px-1 text-center text-[0.65rem] font-bold text-marca-conteudo hover:bg-marca/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca sm:text-xs">
              <IconeCesta aria-hidden="true" className="size-3.5 shrink-0" /> Monte seu prato
            </a>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto mt-3 flex w-fit max-w-full items-center gap-3 rounded-2xl border border-white/30 bg-[#e8f8e1] px-3.5 py-2.5 text-[#142c1f] shadow-lg motion-safe:animate-demo-abrir motion-safe:[animation-delay:460ms] motion-safe:[animation-fill-mode:both] min-[440px]:-mt-4 min-[440px]:ml-[11%]">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#b7f36e]">
          <IconeCheck aria-hidden="true" className="size-4" />
        </span>
        <div>
          <p className="text-xs font-extrabold sm:text-sm">Pedido confirmado.</p>
          <p className="text-[0.68rem] sm:text-xs">Restaurante e cliente conectados.</p>
        </div>
        <IconeSeta aria-hidden="true" className="ml-1 size-3 shrink-0" />
      </div>
      <figcaption className="mt-2 text-center text-xs text-[#dceae0]">Demonstração do Jaaa com o catálogo do Sabor da Casa</figcaption>
    </figure>
  );
}
