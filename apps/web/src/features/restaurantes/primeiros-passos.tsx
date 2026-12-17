import Image from "next/image";
import Link from "next/link";
import { IconeCopiar, IconeMais, IconeSeta } from "@/components/ui/icones";
import { EXEMPLOS_ENTRADA, TEXTOS_ENTRADA } from "@/features/autenticacao/lib/textos-entrada";
import { imagens } from "./dados-da-demonstracao";

const campo = "rounded-lg border border-borda bg-superficie px-2.5 py-1.5 text-xs text-conteudo";
const acao = "flex w-fit items-center gap-1.5 rounded-lg bg-marca-suave px-2.5 py-1.5 text-xs font-bold text-marca-suave-conteudo";

const passos = [
  {
    titulo: "Crie sua conta",
    texto: "No cadastro, informe seu celular e toque em Receber código. Siga as instruções para confirmar a conta.",
    interface: (
      <>
        <p className="text-sm font-extrabold">{TEXTOS_ENTRADA.celular.criar.titulo}</p>
        <p className={campo}>{EXEMPLOS_ENTRADA.celular}</p>
        <p className={acao}>{TEXTOS_ENTRADA.celular.acao}</p>
      </>
    ),
  },
  {
    titulo: "Cadastre seu restaurante",
    texto: "Abra Perfil → Minhas empresas, toque em Criar empresa e preencha os dados do estabelecimento.",
    interface: (
      <>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="text-sm font-extrabold">Minhas empresas</p>
          <p className={acao}><IconeMais className="size-3" /> Criar empresa</p>
        </div>
        <p className={campo}><span className="block text-[0.65rem] text-conteudo-suave">Nome da empresa</span>Sabor da Casa</p>
      </>
    ),
  },
  {
    titulo: "Monte seu cardápio",
    texto: "Em Produtos, toque no botão de adição. Cadastre pratos com nome, foto e preço e selecione os dias de disponibilidade.",
    interface: (
      <>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <p className="text-sm font-extrabold">Produtos</p>
          <p className={acao}><IconeMais className="size-3" /> Novo produto</p>
        </div>
        <div className={`flex items-center gap-2 ${campo}`}>
          <Image src={imagens.feijoada} alt="" width={38} height={38} className="size-9 rounded object-cover" />
          <p><b className="block">Feijoada</b>R$ 10,00</p>
        </div>
      </>
    ),
  },
  {
    titulo: "Divulgue e receba pedidos",
    texto: "Copie o Link do Jaaa da empresa. Compartilhe o endereço e acompanhe os pedidos no painel depois de configurar seus recursos.",
    interface: (
      <>
        <p className="text-sm font-extrabold">Link do Jaaa</p>
        <p className={`break-all ${campo}`}>jaaa.com.br/@sabordacasa</p>
        <p className={acao}><IconeCopiar className="size-3" /> Copiar link</p>
      </>
    ),
  },
];

export function PrimeirosPassos() {
  return (
    <section id="como-comecar" className="scroll-mt-6 border-t border-borda py-16 sm:py-24" aria-labelledby="titulo-comecar">
      <h2 id="titulo-comecar" className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Como começar a usar o Jaaa</h2>
      <ol className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {passos.map(({ titulo, texto, interface: previa }, indice) => (
          <li key={titulo} className="grid min-w-0 content-start gap-3 rounded-2xl border border-borda bg-superficie p-4 sm:p-5">
            <div className="flex min-h-10 items-center gap-2.5">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-marca-suave text-sm font-extrabold text-marca-suave-conteudo">{indice + 1}</span>
              <h3 className="font-display text-sm font-bold sm:text-base">{titulo}</h3>
            </div>
            <div aria-hidden="true" className="grid min-h-32 content-center gap-2 rounded-xl border border-borda bg-superficie-suave p-3">
              {previa}
            </div>
            <p className="text-sm leading-relaxed text-conteudo-suave">{texto}</p>
          </li>
        ))}
      </ol>
      <Link href="/cadastro" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-marca px-5 py-2 text-sm leading-snug font-extrabold text-marca-conteudo transition-colors hover:bg-marca/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marca">
        Cadastrar meu restaurante gratuitamente
        <IconeSeta aria-hidden="true" className="size-4 shrink-0" />
      </Link>
    </section>
  );
}
