import type { ReactNode } from "react";
import {
  IconeQrCode,
  IconePedidos,
  IconeCliente,
  IconeCartao,
  IconeCheckDuplo,
  IconeCesta,
  IconeSino,
  IconeSacola,
} from "@/components/ui/icones";
import { FilaNaMaquininha } from "./cenario-marmitaria";
import { rotulo, tituloSecao } from "./aparencia";

function RetiradaNoBalcao() {
  return (
    <svg
      viewBox="0 88 600 273"
      role="img"
      aria-label="Na mesma marmitaria, duas pessoas compram pelo celular enquanto um cliente retira a marmita na janela."
      className="block w-full rounded-xl"
    >
      <image href="/landing/marmitaria-fachada.webp" width="600" height="400" />
      <image
        href="/landing/marmitaria-047-clientes.webp"
        x="40"
        y="143"
        width="87"
        height="174"
      />
      <image
        href="/landing/marmitaria-046-clientes.webp"
        x="134"
        y="146"
        width="94.5"
        height="189"
      />
      <image
        href="/landing/marmitaria-045-entrega.webp"
        x="348"
        y="139"
        width="96.5"
        height="193"
      />
    </svg>
  );
}

const passos = [
  [IconeQrCode, "Lê o QR ou entra pelo Jaaa"],
  [IconeCesta, "Escolhe os itens"],
  [IconeCartao, "Paga pelo celular"],
  [IconeCheckDuplo, "Pagamento confirmado"],
  [IconeSino, "Equipe chama o número"],
  [IconeSacola, "Cliente retira"],
] as const;

export function OperacaoNoBalcao({ children }: { children?: ReactNode }) {
  return (
    <>
      <section className="grid overflow-hidden rounded-3xl border border-[#d3e0d4] bg-white lg:grid-cols-[.8fr_1.3fr]">
        <div className="bg-[#174d40] p-6 text-white sm:p-8">
          <p className={rotulo + " text-[#c5eaa6]"}>Antes · Fila para pagar</p>
          <h2 className={tituloSecao + " mt-3"}>
            A marmita está pronta.
            <br />O caixa ainda está ocupado.
          </h2>
          <p className="mt-4 max-w-prose leading-relaxed text-[#ecf5ee]">
            Digitar o valor, passar a maquininha e esperar a confirmação prende
            a atendente a uma venda. Quem chegou depois espera até para
            escolher.
          </p>
          <div className="mt-4">
            <FilaNaMaquininha />
          </div>
        </div>
        <div className="p-6 sm:p-8">
          <p className={rotulo}>Com a Compra Rápida</p>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
            A fila passa a ser para retirar
          </h2>
          <p className="mt-3 max-w-prose leading-relaxed">
            Cada pessoa escolhe e paga no celular. Enquanto isso, a equipe
            acompanha os pagamentos confirmados e chama quem pode retirar.
          </p>
          <div className="mt-4 max-w-[430px]">
            <RetiradaNoBalcao />
          </div>
          <ol className="mt-5 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
            {passos.map(([Icone, acao], i) => (
              <li key={acao} className="border-t border-[#c9dccf] pt-3">
                <div className="flex items-center gap-2 text-[#36735a]">
                  <span className="font-mono text-xs">0{i + 1}</span>
                  <Icone aria-hidden="true" className="size-5" />
                </div>
                <p className="mt-1 text-sm font-bold">{acao}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      {children}
      <section className="grid items-start gap-6 py-8 md:grid-cols-2">
        <div>
          <p className={rotulo}>Para começar</p>
          <h2 className={tituloSecao + " mt-3"}>
            Uma placa no balcão.
            <br />O celular que já está na mão.
          </h2>
          <p className="mt-3 max-w-md leading-relaxed">
            Aproveite o atendimento que você já tem. Dá para começar sem
            instalar totem ou comprar equipamento caro.
          </p>
        </div>
        <ul className="divide-y divide-[#cfdfd4]">
          {(
            [
              [
                IconeQrCode,
                "Placa com QR Code",
                "Deixe o código no balcão, na parede ou em outro ponto visível do atendimento.",
              ],
              [
                IconeCliente,
                "Celular do cliente",
                "O cliente pode abrir o cardápio com a câmera ou entrar na loja pelo Jaaa no navegador.",
              ],
              [
                IconePedidos,
                "Equipe acompanhando os pedidos",
                "No seu estabelecimento, alguém acompanha os pagamentos e entrega os pedidos liberados pelo número.",
              ],
            ] as const
          ).map(([Icone, nome, descricao]) => (
            <li key={nome} className="flex items-start gap-3 py-3 first:pt-0">
              <Icone
                aria-hidden="true"
                className="size-10 shrink-0 rounded-xl bg-white p-2 text-[#247254]"
              />
              <div>
                <h3 className="font-bold">{nome}</h3>
                <p className="text-sm leading-relaxed">{descricao}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
