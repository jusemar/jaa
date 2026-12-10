import Link from "next/link";
import { IconeMais } from "@/components/ui/icones";
import { tituloSecao } from "./aparencia";

const perguntas = [
  [
    "O que é a Compra Rápida?",
    "É o recurso do Jaaa para vender com retirada no balcão. O cliente escolhe os produtos e paga pelo celular. Sua equipe acompanha os pedidos e chama pelo número.",
  ],
  [
    "Como meu cliente faz o pedido?",
    "Ele aponta a câmera para o QR Code no atendimento ou abre a loja pelo Jaaa no navegador. No cardápio, escolhe os itens, confere o total e paga.",
  ],
  [
    "O cliente precisa instalar o aplicativo?",
    "Não. Pelo QR Code, o cardápio abre no navegador do celular. Quem já usa o Jaaa no navegador também pode abrir o cardápio pela conversa com a loja, quando a Compra Rápida está ativa.",
  ],
  [
    "Preciso comprar algum equipamento?",
    "Não precisa de totem. Deixe o QR Code visível no atendimento e acompanhe os pedidos em um aparelho da equipe. O cliente usa o próprio celular.",
  ],
  [
    "Como recebo os pagamentos?",
    "O valor vai para a conta de recebimento configurada pela empresa. As opções dependem da liberação na Central de Pagamentos. A modalidade ativa determina se a equipe confere o recebimento ou se o provedor confirma o pagamento.",
  ],
  [
    "O Jaaa cobra mensalidade ou comissão?",
    "O Jaaa oferece a Compra Rápida sem mensalidade e sem comissão. Eventuais tarifas do banco ou de serviços externos dependem do seu contrato.",
  ],
  [
    "Como funciona a retirada do pedido?",
    "Depois da confirmação, a equipe chama o número. O cliente mostra o mesmo número no celular e recebe o pedido no balcão.",
  ],
  [
    "Quais tipos de negócios podem usar a Compra Rápida?",
    "Marmitarias, padarias, lanchonetes, açaiterias, sorveterias, conveniências, food trucks e outros negócios que vendem para retirada.",
  ],
  [
    "Posso usar um tablet no balcão ou na parede?",
    "Com a Compra Rápida ativa e um meio de recebimento disponível, o tablet pode ficar em um suporte no balcão ou na parede. Também é possível atender pelo QR Code e pelos celulares dos clientes.",
  ],
  [
    "Como começo a usar?",
    <>
      {" "}
      <Link className="font-bold underline underline-offset-4" href="/cadastro">
        Crie sua conta no Jaaa
      </Link>
      , cadastre seu negócio e configure a Compra Rápida para os produtos que
      vende no balcão.
    </>,
  ],
] as const;

export function PerguntasCompraRapida() {
  return (
    <section
      className="grid gap-5 border-t border-borda py-8 md:grid-cols-[.65fr_1.35fr] md:gap-8"
      aria-labelledby="titulo-faq"
    >
      <div>
        <h2 className={tituloSecao} id="titulo-faq">
          Perguntas frequentes
        </h2>
        <p className="mt-3 max-w-xs leading-relaxed">
          O que você precisa saber para usar a Compra Rápida no seu balcão.
        </p>
      </div>
      <div className="overflow-hidden rounded-2xl border border-borda bg-superficie">
        {perguntas.map(([pergunta, resposta]) => (
          <details
            key={pergunta}
            name="faq-compra-rapida"
            className="group border-b border-borda last:border-0"
          >
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold hover:bg-superficie-suave focus-visible:-outline-offset-3 sm:px-5 sm:text-base [&::-webkit-details-marker]:hidden">
              {pergunta}
              <IconeMais
                aria-hidden="true"
                className="size-7 shrink-0 rounded-full bg-superficie-suave p-1.5 text-(--ink) motion-safe:transition-transform group-open:rotate-45"
              />
            </summary>
            <p className="max-w-prose px-4 pt-1 pb-4 text-sm leading-relaxed sm:px-5">
              {resposta}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
