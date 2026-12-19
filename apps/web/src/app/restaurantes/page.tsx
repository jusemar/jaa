import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ContatoWhatsapp } from "@/features/landing/components/contato-whatsapp";
import { origemPublica } from "@/features/landing/solucoes/catalogo";
import { DemonstracaoRestaurante } from "@/features/restaurantes/demonstracao-restaurante";
import { HeroEcossistema } from "@/features/restaurantes/hero-ecossistema";
import { PrimeirosPassos } from "@/features/restaurantes/primeiros-passos";
import { SimuladorEconomia } from "@/features/restaurantes/simulador-economia";

const titulo = "Jaaa para restaurantes | Cardápio, pedidos e entregas";
const descricao = "Veja como organizar seu cardápio, atender clientes e coordenar suas entregas no Jaaa. Experimente a demonstração e cadastre seu restaurante gratuitamente.";
const pagina = new URL("/restaurantes", origemPublica);
const imagem = new URL("/restaurantes/jaaa-restaurantes-social.webp", origemPublica);

export const metadata: Metadata = {
  title: titulo,
  description: descricao,
  alternates: { canonical: pagina },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "Jaaa",
    url: pagina,
    title: titulo,
    description: descricao,
    images: [{ url: imagem, width: 1200, height: 630, alt: "Jaaa para restaurantes, com uma foto da feijoada do Sabor da Casa" }],
  },
  twitter: { card: "summary_large_image", title: titulo, description: descricao, images: [imagem] },
};

const cadastro = "Cadastrar meu restaurante gratuitamente";
const botaoVerde = "inline-flex min-h-12 items-center justify-center rounded-full bg-[#b7f36e] px-6 py-3 text-center text-sm font-extrabold text-[#142c1f] transition-colors hover:bg-[#d3ffa5] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white";
const linkClaro = "inline-flex min-h-12 items-center justify-center rounded-full border border-white/40 px-5 py-3 text-center text-sm font-bold text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white";

const perguntas = [
  ["O Jaaa cobra mensalidade ou comissão?", "Não. O Jaaa é gratuito, sem mensalidade e sem comissão sobre os pedidos. Custos de operação, entrega e serviços financeiros dependem do seu negócio e dos serviços que você usa."],
  ["Preciso ter experiência com sistemas de restaurante?", "Você pode começar pelo perfil e pelo cardápio. A demonstração acima permite praticar a montagem de um prato, o atendimento e o fluxo do pedido antes de configurar seu negócio."],
  ["Posso ter pratos diferentes em cada dia?", "Sim. Em Produtos, selecione os dias de disponibilidade dos pratos. Você também pode editar preços, marcar itens indisponíveis e configurar opções de montagem."],
  ["Como meus clientes fazem e acompanham pedidos?", "Eles abrem o Link do Jaa do seu restaurante, acessam o cardápio na conversa e montam o pedido. Com a modalidade habilitada, o cliente confirma o pedido e acompanha o andamento na conversa."],
  ["Posso trabalhar com meus próprios motoboys?", "Sim. Convide os entregadores pelo @usuário. Com a base e a operação configuradas, o Jaaa organiza a fila dos entregadores aptos e ajuda a distribuir as saídas."],
  ["Meu cliente consegue ver a posição da entrega?", "Quando o pedido está numa saída organizada, o cliente acompanha a posição do próprio pedido na sequência de entregas. A fila dos motoboys na base é da operação do restaurante."],
  ["Preciso deixar de usar o WhatsApp?", "Você pode continuar usando o WhatsApp e divulgar por lá o link do restaurante. No Jaaa, o cliente encontra a conversa, o cardápio e o acompanhamento do pedido no mesmo lugar."],
  ["Como recebo o pagamento?", "No pedido de entrega pela conversa, o cliente indica dinheiro ou cartão e acerta o pagamento com o estabelecimento na entrega. Eventuais tarifas de maquininha dependem do seu contrato."],
];

export default function PaginaRestaurantes() {
  return (
    <div className="min-h-screen bg-fundo text-conteudo">
      <a href="#conteudo" className="sr-only z-50 rounded-xl bg-superficie p-4 font-bold focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Ir para o conteúdo</a>
      <header className="border-b border-white/10 bg-[#122c23] text-white">
        <div className="mx-auto flex min-h-[4.5rem] max-w-7xl items-center justify-between gap-4 px-5 sm:px-9">
          <Link href="/" aria-label="Página inicial do Jaaa" className="inline-flex items-center gap-2 font-display text-xl font-extrabold">
            <Image src="/landing/jaaa-simbolo.webp" width={32} height={32} alt="" />
            Jaaa
          </Link>
          <nav aria-label="Navegação da página" className="flex items-center gap-4 text-sm font-bold sm:gap-8">
            <a href="#demonstracao" className="hidden py-3 text-[#dceae0] hover:underline sm:block">Demonstração</a>
            <a href="#economia" className="hidden py-3 text-[#dceae0] hover:underline sm:block">Economia</a>
            <a href="#como-comecar" className="inline-flex min-h-11 items-center text-[#dceae0] hover:underline">Como começar</a>
          </nav>
        </div>
      </header>

      <main id="conteudo">
        <section className="overflow-hidden bg-[#122c23] text-white">
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-14 sm:px-9 lg:grid-cols-[0.85fr_1.15fr] lg:gap-10 lg:py-24">
            <div>
              <p className="mb-5 text-sm font-extrabold tracking-wide text-[#b7f36e]">Jaaa para restaurantes</p>
              <h1 className="max-w-[18ch] font-display text-[clamp(2.15rem,7vw,4.5rem)] font-extrabold leading-[1.06] tracking-[-.06em] lg:text-[clamp(3rem,4.1vw,4.5rem)]">Você cuida da comida. <span className="block text-[#b7f36e]">O Jaaa simplifica o resto.</span></h1>
              <p className="mt-6 max-w-lg text-base leading-relaxed text-[#dceae0] sm:text-lg">Publique seu cardápio, converse direto com seus clientes e organize pedidos e entregas em um só lugar.</p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-bold text-[#ecf8e9]">
                <li><span aria-hidden="true" className="mr-1 text-[#b7f36e]">✓</span> Sem mensalidade do Jaaa</li>
                <li><span aria-hidden="true" className="mr-1 text-[#b7f36e]">✓</span> Sem comissão do Jaaa</li>
              </ul>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/cadastro" className={botaoVerde}>{cadastro}</Link>
                <a href="#demonstracao" className={linkClaro}>Veja como funciona <span aria-hidden="true" className="ml-2">↓</span></a>
              </div>
            </div>

            <HeroEcossistema />
          </div>
        </section>

        <div className="mx-auto max-w-7xl px-5 sm:px-9">
          <DemonstracaoRestaurante />
          <SimuladorEconomia />
          <PrimeirosPassos />
          <section className="grid gap-8 border-t border-borda py-16 sm:py-24 lg:grid-cols-[0.65fr_1.35fr]" aria-labelledby="titulo-perguntas">
            <h2 id="titulo-perguntas" className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Perguntas frequentes</h2>
            <div className="divide-y divide-borda border-y border-borda">
              {perguntas.map(([pergunta, resposta]) => (
                <details key={pergunta} className="group">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-4 font-bold [&::-webkit-details-marker]:hidden">{pergunta}<span aria-hidden="true" className="shrink-0 text-xl text-marca group-open:rotate-45">+</span></summary>
                  <p className="pb-4 pr-5 text-sm leading-relaxed text-conteudo-suave">{resposta}</p>
                </details>
              ))}
            </div>
          </section>
        </div>

        <section className="bg-[#122c23] px-5 py-16 text-center text-white sm:py-24">
          <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Seu restaurante. Seus clientes. Seu dinheiro.</h2>
          <p className="mx-auto mt-5 max-w-lg text-[#dceae0]">Atenda, venda e organize suas entregas sem mensalidade ou comissão do Jaaa.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/cadastro" className={botaoVerde}>{cadastro}</Link>
            <a href="#demonstracao" className={linkClaro}>Rever demonstração</a>
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-conteudo-suave sm:px-9">
        <Link href="/" className="font-bold hover:underline">Jaaa</Link>
        <div className="flex items-center gap-4">
          <Link href="/compra-rapida" className="hover:underline">Conheça também a Compra Rápida</Link>
          <ContatoWhatsapp />
        </div>
      </footer>
    </div>
  );
}
