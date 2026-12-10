import Image from "next/image";
import Link from "next/link";
import { IconeCheck, IconeEmpresa, IconeSeta } from "@/components/ui/icones";
import { pilula, rotulo, tituloSecao } from "./aparencia";

const passos = [
  {
    titulo: "Cadastre seu estabelecimento",
    texto:
      "Crie sua conta gratuita e use Criar empresa para cadastrar o seu negócio.",
  },
  {
    titulo: "Monte o cardápio",
    texto:
      "Em Produtos, adicione nome, foto e preço. Marque para a Compra Rápida os itens que você vende por quantidade.",
  },
  {
    titulo: "Configure o recebimento",
    texto:
      "Ative a Compra Rápida em Recursos e configure um meio de receber por Pix na Central de Pagamentos, conforme as opções da sua empresa.",
  },
  {
    titulo: "Disponibilize o QR Code",
    texto:
      "Em QR Code e autoatendimento, baixe o código do balcão. Imprima e deixe à vista dos clientes.",
  },
] as const;

const campo =
  "rounded-md border border-borda bg-superficie-suave px-2.5 py-1.5 text-xs";

const miniaturas = [
  <>
    <b className="flex items-center gap-2 text-sm">
      <IconeEmpresa className="size-4" />
      Criar empresa
    </b>
    <span className={campo}>
      Nome da empresa <b className="block text-conteudo">Marmitaria da Rua</b>
    </span>
    <span className={campo}>
      @usuario da empresa{" "}
      <b className="block text-conteudo">@marmitaria_da_rua</b>
    </span>
  </>,
  <>
    <b className="text-sm">Novo produto</b>
    <div className="flex items-center gap-2">
      <Image
        alt=""
        src="/landing/marmitaria-da-rua-marmita-da-casa.webp"
        width={52}
        height={52}
        className="rounded-lg"
      />
      <div>
        <b className="block text-xs">Marmita da casa</b>
        <span className="text-xs">Preço base · R$ 10,00</span>
      </div>
    </div>
    <span className="flex items-center gap-1.5 text-xs font-bold text-[#247254]">
      <IconeCheck className="size-4" />
      Compra Rápida
    </span>
  </>,
  <>
    <b className="text-sm">Central de Pagamentos</b>
    <span className={campo}>Recebimento via Pix</span>
    <span className="self-start rounded-full bg-marca-suave px-3 py-1 text-xs font-bold text-marca-suave-conteudo">
      Gerenciar
    </span>
  </>,
  <>
    <b className="text-sm">QR Code e autoatendimento</b>
    <div className="flex items-center gap-2">
      <Image alt="" src="/landing/qr-demo.svg" width={54} height={54} />
      <span className="text-xs">
        <b className="block">QR Code do balcão</b>Abre o cardápio da loja
      </span>
    </div>
  </>,
];

export function JornadaDeConfiguracao() {
  return (
    <section
      aria-labelledby="titulo-configuracao"
      className="border-t border-borda py-8"
    >
      <p className={rotulo}>Como começar</p>
      <h2 id="titulo-configuracao" className={tituloSecao + " mt-2"}>
        Seu negócio pronto para vender
      </h2>
      <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {passos.map(({ titulo, texto }, indice) => (
          <li
            key={titulo}
            className="relative grid content-start gap-3 rounded-2xl border border-borda bg-white p-4"
          >
            <div className="flex items-center gap-3">
              <span
                className="grid size-8 shrink-0 place-items-center rounded-full bg-(--ink) text-sm font-bold text-white"
                aria-hidden="true"
              >
                {indice + 1}
              </span>
              <h3 className="font-display text-base leading-snug font-bold">
                {titulo}
              </h3>
            </div>
            {indice < passos.length - 1 && (
              <IconeSeta
                aria-hidden="true"
                className="absolute top-1/2 -right-4 z-1 hidden size-6 -translate-y-1/2 rounded-full border border-borda bg-superficie p-1 text-(--ink) lg:block"
              />
            )}
            <div
              aria-hidden="true"
              className="grid min-h-33 content-center gap-2 rounded-xl border border-borda bg-superficie p-3 text-conteudo motion-safe:transition-transform motion-safe:hover:-translate-y-0.5"
            >
              {miniaturas[indice]}
            </div>
            <p className="text-sm leading-relaxed">{texto}</p>
          </li>
        ))}
      </ol>
      <Link href="/cadastro" className={pilula + " mt-5"}>
        Criar minha conta no Jaaa ↗
      </Link>
    </section>
  );
}
