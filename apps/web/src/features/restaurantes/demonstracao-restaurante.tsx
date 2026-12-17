"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { precoUnitarioComEscolhas } from "@jaa/contratos";
import { MontagemProduto } from "@/features/catalogo/components/montagem-produto";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { AtendimentoDemo } from "./atendimento-demo";
import { CardapioSemanalDemo } from "./cardapio-semanal-demo";
import { gruposDeMontagem, imagens, pratoPersonalizavel } from "./dados-da-demonstracao";
import { GestaoDePedidos } from "./gestao-de-pedidos";
import { JornadaDoPedido } from "./jornada-do-pedido";
import { PerfilPublicoDemo } from "./perfil-publico-demo";

const botao = "inline-flex min-h-11 items-center justify-center rounded-full bg-marca px-5 py-2 text-sm font-bold text-marca-conteudo motion-safe:transition-colors hover:bg-marca/90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marca";

type Item = { resumo: string; totalCentavos: number; observacao?: string | null };
type Pedido = Item & { numero: number; veioDoChat: boolean };

function ResumoDoPedido({ item, aoSimular }: { item: Item; aoSimular: () => void }) {
  return (
    <div className="mt-5 rounded-2xl border border-marca bg-marca-suave p-4 text-marca-suave-conteudo">
      <div role="status">
        <p className="text-sm font-extrabold">Resumo do pedido demonstrativo</p>
        <p className="mt-1 text-sm">{item.resumo} · {formatarPrecoCentavos(item.totalCentavos)}</p>
        {item.observacao && <p className="mt-1 text-sm wrap-break-word">{item.observacao}</p>}
      </div>
      <button type="button" className={`mt-3 ${botao}`} onClick={aoSimular}>Simular pedido de entrega</button>
    </div>
  );
}

export function DemonstracaoRestaurante() {
  const [limite, setLimite] = useState(2);
  const [itemDaVitrine, setItemDaVitrine] = useState<Item | null>(null);
  const [itemMontado, setItemMontado] = useState<Item | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [veioDoChat, setVeioDoChat] = useState(false);
  const tituloMontagem = useRef<HTMLHeadingElement>(null);
  const contador = useRef(0);
  const grupos = gruposDeMontagem.map((grupo) => grupo.nome === "Acompanhamentos"
    ? { ...grupo, maximoEscolhas: limite }
    : grupo);

  function simularPedido(item: Item, peloChat: boolean) {
    contador.current += 1;
    setPedido({ ...item, numero: contador.current, veioDoChat: peloChat });
    const secao = document.getElementById(peloChat ? "atendimento" : "gestao-pedidos");
    (secao?.querySelector<HTMLElement>("h2") ?? secao)?.focus();
  }

  return (
    <>
      <PerfilPublicoDemo />
      <CardapioSemanalDemo
        aoAdicionar={(produto) => setItemDaVitrine({ resumo: produto.nome, totalCentavos: produto.precoCentavos })}
        pedido={itemDaVitrine && <ResumoDoPedido item={itemDaVitrine} aoSimular={() => {
          simularPedido(itemDaVitrine, false);
          setItemDaVitrine(null);
        }} />}
      />

      <section id="montagem" className="scroll-mt-6 border-t border-borda py-16 sm:py-24" aria-labelledby="titulo-montagem">
        <div className="grid items-start gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
          <div>
            <p className="mb-3 text-sm font-extrabold tracking-wide text-marca">Personalização do pedido</p>
            <h2 id="titulo-montagem" ref={tituloMontagem} tabIndex={-1} className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Monte seu prato.</h2>
            <p className="mt-4 max-w-lg leading-relaxed text-conteudo-suave">O cliente escolhe tamanho, carne e acompanhamentos. O valor muda na hora e as escolhas vão para o restaurante com o pedido, ajudando a evitar recados trocados.</p>
            <Image src={imagens.feijoada} alt="Refeição do Sabor da Casa com arroz, couve e farofa" width={1024} height={768} sizes="(min-width: 1024px) 42vw, 93vw" className="mt-6 aspect-[4/3] w-full rounded-[1.75rem] object-cover" />
            <div className="mt-4 rounded-2xl border border-borda bg-superficie p-4">
              <h3 className="font-display text-base font-bold">Opções e regras do restaurante</h3>
              <p className="mt-1 text-sm text-conteudo-suave">Em Produtos → Grupos de opções, configure mínimos, máximos e acréscimos. Altere um limite para ver como a montagem responde.</p>
              <label className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                Máximo de acompanhamentos
                <select value={limite} onChange={(evento) => setLimite(Number(evento.target.value))} className="min-h-11 rounded-xl border border-borda bg-superficie px-3 text-conteudo">
                  <option value={1}>1 acompanhamento</option>
                  <option value={2}>2 acompanhamentos</option>
                  <option value={3}>3 acompanhamentos</option>
                </select>
              </label>
            </div>
          </div>

          <div className="min-w-0 rounded-[1.75rem] border border-borda bg-superficie-suave p-3 max-sm:[&_[data-opcao]:has(input[type=checkbox])]:gap-1.5 max-sm:[&_[data-opcao]:has(input[type=checkbox])]:px-2 sm:p-5">
            <div className="mb-4 px-1">
              <h3 className="font-display text-lg font-bold">Montagem no cardápio do cliente</h3>
              <p className="mt-1 text-sm text-conteudo-suave">Configuração de exemplo para experimentar a interface do Jaaa.</p>
            </div>
            <MontagemProduto key={limite} produto={pratoPersonalizavel} grupos={grupos} aoAdicionar={(ids, quantidade, observacao) => {
              const escolhas = grupos.flatMap((grupo) => grupo.opcoes.filter((opcao) => ids.includes(opcao.id)).map((opcao) => opcao.nome));
              setItemMontado({
                resumo: `${quantidade} × Monte seu prato · ${escolhas.join(", ")}`,
                totalCentavos: quantidade * precoUnitarioComEscolhas(pratoPersonalizavel.precoCentavos, grupos, ids),
                observacao,
              });
            }} />
            {itemMontado && (
              <ResumoDoPedido item={itemMontado} aoSimular={() => {
                simularPedido(itemMontado, veioDoChat);
                setItemMontado(null);
                setVeioDoChat(false);
              }} />
            )}
            {veioDoChat && <a className="mt-3 inline-flex min-h-11 items-center px-1 text-sm font-bold text-marca underline underline-offset-4" href="#atendimento" onClick={() => setVeioDoChat(false)}>Voltar à conversa</a>}
          </div>
        </div>
      </section>

      <AtendimentoDemo pedidoSimulado={pedido?.veioDoChat ?? false} aoAbrirMontagem={() => {
        setVeioDoChat(true);
        tituloMontagem.current?.focus();
      }} />
      <GestaoDePedidos key={pedido?.numero ?? 0} resumo={pedido?.resumo} totalCentavos={pedido?.totalCentavos} />
      <section id="entregas" className="scroll-mt-6 border-t border-borda py-16 sm:py-24" aria-labelledby="titulo-entregas">
        <p className="mb-3 text-sm font-extrabold tracking-wide text-marca">Motoboys e entregas</p>
        <h2 id="titulo-entregas" className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Uma entrega. Todos conectados.</h2>
        <p className="mb-8 mt-4 max-w-3xl leading-relaxed text-conteudo-suave">Organize quem está disponível na base, libere a saída e mostre ao cliente a posição do próprio pedido. Assim, ele pode acompanhar o andamento pela conversa.</p>
        <JornadaDoPedido key={pedido?.numero ?? 0} {...(pedido ? { resumo: pedido.resumo, totalCentavos: pedido.totalCentavos, aoReiniciar: () => {
          setPedido(null);
          tituloMontagem.current?.focus();
        } } : {})} />
      </section>
    </>
  );
}
