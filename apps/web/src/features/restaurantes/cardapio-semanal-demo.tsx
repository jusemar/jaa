"use client";

import { DIAS_SEMANA, type Produto } from "@jaa/contratos";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import type { DadosFormularioProduto } from "@/features/produtos/components/formulario-produto";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";
import { dias, diasIniciais, pratos } from "./dados-da-demonstracao";

const FormularioProduto = dynamic(
  () => import("@/features/produtos/components/formulario-produto").then((modulo) => modulo.FormularioProduto),
  { loading: () => <p role="status" className="text-sm text-conteudo-suave">Abrindo edição…</p> },
);

const empresaDeExemplo = "d3000000-0000-4000-8000-000000000001";
const dataDeExemplo = "2026-12-11T00:00:00Z";

const produtosIniciais: Produto[] = pratos.map((prato, indice) => ({
  ...prato,
  empresaId: empresaDeExemplo,
  categoriaNome: null,
  diasSemana: DIAS_SEMANA.filter((_, dia) => diasIniciais[indice].has(dia)),
  criadoEm: dataDeExemplo,
  atualizadoEm: dataDeExemplo,
}));

export function CardapioSemanalDemo({ aoAdicionar, pedido }: {
  aoAdicionar: (produto: Produto) => void;
  pedido: ReactNode;
}) {
  const [dia, setDia] = useState<(typeof DIAS_SEMANA)[number]>(5);
  const [produtos, setProdutos] = useState(produtosIniciais);
  const [edicao, setEdicao] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");
  const editando = produtos.find((produto) => produto.id === edicao);
  const visiveis = produtos.filter((produto) => produto.disponibilidade === "disponivel" && (produto.diasSemana == null || produto.diasSemana.includes(dia)));

  function salvar(dados: DadosFormularioProduto) {
    if (!dados.nome.trim()) return;
    const alterado: Produto = {
      id: editando?.id ?? crypto.randomUUID(),
      empresaId: empresaDeExemplo,
      categoriaNome: null,
      imagemUrl: editando?.imagemUrl ?? null,
      criadoEm: editando?.criadoEm ?? dataDeExemplo,
      atualizadoEm: dataDeExemplo,
      ...dados,
      nome: dados.nome.trim(),
      descricao: dados.descricao?.trim() || null,
    };

    setProdutos((atuais) => editando
      ? atuais.map((produto) => produto.id === editando.id ? alterado : produto)
      : [...atuais, alterado]);
    setEdicao(alterado.id);
    setAviso(`${alterado.nome} salvo na demonstração.`);
  }

  return (
    <section id="cardapio" aria-labelledby="titulo-cardapio" className="scroll-mt-6 border-t border-borda py-16 sm:py-24">
      <div className="mb-8 grid gap-4 lg:grid-cols-[1fr_0.72fr] lg:items-end">
        <div>
          <p className="mb-3 text-sm font-extrabold tracking-wide text-marca">Cardápio semanal</p>
          <h2 id="titulo-cardapio" className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl">Seu cardápio de segunda a domingo.</h2>
        </div>
        <p className="max-w-lg leading-relaxed text-conteudo-suave">Organize seu cardápio uma vez. Facilite sua rotina todos os dias. Cada cliente encontra os pratos do dia no mesmo endereço.</p>
      </div>

      <div className="rounded-[1.75rem] border border-borda bg-superficie p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-display text-xl font-bold">Cardápio do Sabor da Casa</h3>
          <p className="text-xs text-conteudo-suave">Pratos reais · programação de exemplo</p>
        </div>
        <div role="group" aria-label="Dia do cardápio" className="my-5 grid grid-cols-3 gap-1.5 min-[440px]:grid-cols-4 md:grid-cols-7">
          {DIAS_SEMANA.map((valor, indice) => (
            <button key={valor} type="button" aria-pressed={valor === dia} onClick={() => setDia(valor)} className="min-h-11 rounded-xl border border-borda px-1 text-sm font-bold motion-safe:transition-colors hover:bg-realce aria-pressed:border-marca aria-pressed:bg-marca-suave aria-pressed:text-marca-suave-conteudo">
              {dias[indice]}
            </button>
          ))}
        </div>
        <ul aria-live="polite" aria-label={`Produtos de ${dias[dia - 1]}`} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visiveis.map((produto) => (
            <li key={produto.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-borda bg-superficie shadow-sm">
              {produto.imagemUrl && (
                <Image src={produto.imagemUrl} alt="" width={1024} height={768} sizes="(min-width: 1024px) 31vw, (min-width: 640px) 46vw, 92vw" className="aspect-[16/10] w-full object-cover" />
              )}
              <div className="flex flex-1 flex-col p-4">
                <h4 className="font-display text-base font-bold wrap-break-word sm:text-lg">{produto.nome}</h4>
                {produto.descricao && <p className="mt-1 text-sm leading-relaxed text-conteudo-suave wrap-break-word">{produto.descricao}</p>}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
                  <p className="font-display font-bold text-marca">{formatarPrecoCentavos(produto.precoCentavos)}</p>
                  <button type="button" onClick={() => aoAdicionar(produto)} aria-label={`Adicionar ${produto.nome} ao pedido demonstrativo`} className="min-h-11 rounded-full border border-borda px-4 text-sm font-bold hover:bg-realce">Adicionar</button>
                </div>
              </div>
            </li>
          ))}
          {visiveis.length === 0 && <li className="text-sm text-conteudo-suave">Sem produtos programados para este dia na demonstração.</li>}
        </ul>
        {pedido}
      </div>

      <div className="mt-6 rounded-[1.75rem] border border-borda bg-superficie-suave p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-xl font-bold">Administração do cardápio</h3>
            <p className="mt-1 max-w-xl text-sm text-conteudo-suave">Cadastre um prato ou selecione um produto para mudar o preço, a disponibilidade e os dias à venda. O resultado aparece na vitrine acima.</p>
          </div>
          <button type="button" aria-expanded={edicao === "novo"} aria-controls="editor-do-cardapio" onClick={() => { setEdicao("novo"); setAviso(""); }} className="min-h-11 rounded-full bg-marca px-5 text-sm font-bold text-marca-conteudo hover:bg-marca/90">+ Novo produto</button>
        </div>
        <ul aria-label="Produtos no painel" className="mt-4 divide-y divide-borda overflow-hidden rounded-xl border border-borda bg-superficie">
          {produtos.map((produto) => (
            <li key={produto.id}>
              <button type="button" aria-expanded={produto.id === edicao} aria-controls="editor-do-cardapio" onClick={() => { setEdicao(produto.id); setAviso(""); }} className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-left hover:bg-realce aria-expanded:bg-marca-suave aria-expanded:text-marca-suave-conteudo">
                <span className="min-w-0 text-sm font-bold wrap-break-word">{produto.nome}</span>
                <span className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  {produto.disponibilidade === "indisponivel" && <span>Indisponível</span>}
                  <span>{formatarPrecoCentavos(produto.precoCentavos)}</span>
                  <span className="underline">Editar<span className="sr-only"> {produto.nome}</span></span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p role="status" className="mt-2 text-sm font-semibold text-marca">{aviso}</p>
        <div id="editor-do-cardapio" className={edicao ? "mt-5 overflow-hidden rounded-2xl border border-borda bg-superficie px-4 pb-8 pt-4 sm:p-6" : undefined}>
          {edicao && (
            // A edição demonstrativa recebe apenas dados locais e callbacks em memória.
            <FormularioProduto key={edicao} produto={editando ?? null} categorias={[]} enviando={false} aoSalvar={salvar}
              aoCancelar={() => setEdicao(null)} recursos={{ opcoes: false, programacaoSemanal: false }} />
          )}
        </div>
      </div>
    </section>
  );
}
