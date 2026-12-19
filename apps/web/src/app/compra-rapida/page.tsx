import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  IconeCesta,
  IconeCheckDuplo,
  IconeLoja,
  IconeLanche,
  IconeTigela,
  IconeSorvete,
  IconeSacola,
  IconeEntrega,
  IconePrato,
} from "@/components/ui/icones";
import {
  pilula,
  pilulaBase,
  pilulaEspaco,
  rotulo,
  texto,
  titulo,
  tituloSecao,
} from "@/features/landing/solucoes/aparencia";
import { ContatoWhatsapp } from "@/features/landing/components/contato-whatsapp";
import { DemonstracaoBalcao } from "@/features/landing/solucoes/demonstracao-balcao";

import { PerguntasCompraRapida } from "@/features/landing/solucoes/perguntas-compra-rapida";
import { SimuladorDeEconomia } from "@/features/landing/solucoes/simulador-de-economia";
import { OperacaoNoBalcao } from "@/features/landing/solucoes/operacao-no-balcao";

import { DemonstracaoTablet } from "@/features/landing/solucoes/demonstracao-tablet";
import { SimuladorDeAgilidade } from "@/features/landing/solucoes/simulador-de-agilidade";
import { JornadaDeConfiguracao } from "@/features/landing/solucoes/jornada-de-configuracao";

import {
  compraRapidaPublica,
  origemPublica,
} from "@/features/landing/solucoes/catalogo";

const url = origemPublica + compraRapidaPublica.href;
const title = "Compra Rápida Jaaa | Pedidos pelo celular e autoatendimento";
const description =
  "Seus clientes escolhem, pagam pelo celular e retiram pelo número do pedido. Conheça a Compra Rápida do Jaaa, sem mensalidade nem comissão do Jaaa.";
const imagem = {
  url: origemPublica + "/landing/compra-rapida-social.jpg",
  width: 1200,
  height: 630,
  alt: "Compra Rápida do Jaaa e a janela de atendimento da Marmitaria da Rua",
};

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: {
    type: "website",
    siteName: "Jaaa",
    locale: "pt_BR",
    url,
    title,
    description,
    images: [imagem],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [imagem],
  },
};

const beneficios = [
  [
    IconeLoja,
    "Cobranças em paralelo",
    "Vários clientes podem pagar ao mesmo tempo. A equipe ganha tempo para atender e entregar sem passar a maquininha em cada venda.",
  ],
  [
    IconeCesta,
    "Cada item por escrito",
    "Produtos e quantidades chegam juntos. A atendente pode conferir o que separar sem repetir o pedido.",
  ],
  [
    IconeCheckDuplo,
    "Retirada pelo número",
    "Depois que o pagamento é confirmado, a equipe confere o número que aparece no celular e entrega o pedido.",
  ],
] as const;

export default async function CompraRapida({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const abrirCardapio = (await searchParams).demo === "cardapio";
  return (
    <div className="bg-linear-to-b from-[#e2f7eb] via-[#fffdf6] to-[#f3faf4] font-sans text-(--ink) [--ink:#163e32] [--lime:#d9f780] [--paper:#faf8ef] [&_:focus-visible]:outline-3 [&_:focus-visible]:outline-offset-3 [&_:focus-visible]:outline-[#ae6418]">
      <a
        className="absolute -top-[100px] left-4 z-5 bg-white p-3 focus:top-[10px]"
        href="#principal"
      >
        Pular para o conteúdo
      </a>
      <header className="mx-auto flex min-h-[64px] whitespace-nowrap w-[min(1190px,92%)] items-center justify-between gap-6 border-b border-[#cad1bb]">
        <Link href="/">
          <Image
            src="/jaaa-logo-login.png"
            alt="Jaaa, página inicial"
            width={1020}
            height={275}
            className="h-auto w-[100px] max-[760px]:w-[64px]"
          />
        </Link>
        <nav
          aria-label="Navegação pública"
          className="flex items-center justify-between gap-6 text-[0.9rem] font-[750] max-[760px]:gap-2"
        >
          <Link href="/#empresas">Para empresas</Link>
          <Link
            className={`${pilulaBase} bg-(--ink) px-[22px] py-[14px] text-white max-[760px]:px-[14px] max-[760px]:py-[10px]`}
            href="/cadastro"
          >
            Criar conta ↗
          </Link>
        </nav>
      </header>
      <main id="principal" className="mx-auto w-[min(1190px,92%)]">
        <section className="grid items-center gap-4 pt-7 pb-6 lg:grid-cols-[1.55fr_1fr]">
          <div>
            <h1 className="font-display text-[clamp(2.5rem,5.3vw,4.5rem)] leading-[1.06] font-bold tracking-[-.065em] text-[#105f4c]">
              Compra Rápida
            </h1>
            <p className={titulo + " mt-2 text-[clamp(1.35rem,2.6vw,2.2rem)]"}>
              Escaneou. Escolheu. Pagou.{" "}
              <em className="text-[#48712b] not-italic">Retirou.</em>
            </p>
          </div>
          <div>
            <p className="max-w-lg leading-relaxed">
              Seus clientes entram pelo QR do balcão ou pelo Jaaa no navegador e
              pagam pelo próprio celular. Sua equipe acompanha a confirmação e
              chama o número para retirada.
            </p>
            <Link className={pilula + " mt-3"} href="/cadastro">
              Cadastrar meu negócio grátis ↗
            </Link>
            <a
              className="inline-flex min-h-11 items-center px-3 text-sm font-bold underline underline-offset-4"
              href="#economia"
            >
              Calcular economia ↓
            </a>
          </div>
        </section>
        <DemonstracaoBalcao abrirCardapio={abrirCardapio} />
        <p className="mt-2 text-sm text-conteudo-suave">
          As demonstrações usam pedidos fictícios e mostram um exemplo de
          conferência pela loja. O acesso e a confirmação dependem da modalidade
          de recebimento disponível e ativa na empresa.
        </p>
        <div className="mt-8">
          <OperacaoNoBalcao>
            <DemonstracaoTablet />
          </OperacaoNoBalcao>
        </div>
        <section className="mb-6 grid items-center gap-4 rounded-3xl bg-linear-to-r from-[#c8f0a1] to-[#e7f7d6] p-6 md:grid-cols-2">
          <div>
            <p className={rotulo}>Compra Rápida do Jaaa</p>
            <h2 className={titulo + " mt-2 text-2xl"}>
              Gratuito para o seu negócio.
              <br />
              Sem mensalidade. Sem comissão.
            </h2>
          </div>
          <p>
            O pagamento vai para a conta de recebimento do estabelecimento. A
            confirmação depende da modalidade configurada na Central de
            Pagamentos. Eventuais tarifas bancárias ou de serviços externos
            dependem do contrato do seu negócio.
          </p>
        </section>
        <SimuladorDeEconomia />
        <SimuladorDeAgilidade />
        <section className="border-t border-[#c4cdb8] py-6">
          <p className={rotulo}>Na rotina da equipe</p>
          <h2 className={`${tituloSecao} mt-4 mb-6`}>
            Mais tempo para atender.
          </h2>
          <div className="grid grid-cols-3 gap-3 max-[760px]:grid-cols-1">
            {beneficios.map(([Icone, title, body]) => (
              <article
                key={title}
                className="rounded-2xl border border-[#c9ded0] bg-white p-5"
              >
                <Icone
                  aria-hidden="true"
                  className="mb-3 size-10 rounded-xl bg-[#d9f4e3] p-2 text-[#17654c]"
                />
                <h3 className={`${titulo} text-[1.35rem]`}>{title}</h3>
                <p className={`${texto} mt-[10px]`}>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="grid gap-5 border-t border-[#c4cdb8] py-7 md:grid-cols-[.8fr_1.2fr]">
          <div>
            <p className={rotulo}>Para quem serve</p>
            <h2 className={tituloSecao + " mt-2"}>
              Seu negócio vende para retirada?
            </h2>
            <p className="mt-3 max-w-md">
              A marmitaria é um exemplo. O mesmo fluxo atende pequenos negócios
              que entregam produtos no balcão.
            </p>
          </div>
          <ul className="grid grid-cols-2 content-center gap-2 sm:grid-cols-3">
            {(
              [
                [IconePrato, "Marmitarias"],
                [IconeCesta, "Padarias"],
                [IconeLanche, "Lanchonetes"],
                [IconeTigela, "Açaiterias"],
                [IconeSorvete, "Sorveterias"],
                [IconeSacola, "Conveniências"],
                [IconeEntrega, "Food trucks"],
              ] as const
            ).map(([Icone, nome]) => (
              <li
                key={nome}
                className="flex items-center gap-2 rounded-xl border border-[#c9ded0] bg-white px-3 py-3 text-sm font-bold"
              >
                <Icone
                  aria-hidden="true"
                  className="size-5 shrink-0 text-[#327052]"
                />
                {nome}
              </li>
            ))}
          </ul>
        </section>
        <JornadaDeConfiguracao />
        <PerguntasCompraRapida />
        <section className="flex items-center justify-between gap-6 rounded-t-[22px] bg-(--ink) p-7 text-white max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-2">
          <h2 className={tituloSecao}>
            Leve a Compra Rápida
            <br />
            para o seu balcão.
          </h2>
          <Link
            className={`${pilulaBase} ${pilulaEspaco} bg-(--lime) text-(--ink) max-[760px]:mt-[10px]`}
            href="/cadastro"
          >
            Cadastrar gratuitamente ↗
          </Link>
        </section>
      </main>
      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm sm:px-9">
        <Link href="/" className="font-bold hover:underline">Jaaa</Link>
        <ContatoWhatsapp />
      </footer>
    </div>
  );
}
