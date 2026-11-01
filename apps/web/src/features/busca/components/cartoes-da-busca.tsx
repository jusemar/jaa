"use client";

import { formatarDuracaoMinutos, rotuloDistanciaBusca, rotuloEntregaBusca, rotuloFuncionamentoBusca, type ItemEmpresaBusca, type ItemProdutoBusca, type ItemProfissionalBusca, type ItemServicoBusca, type ResultadoBusca } from "@jaa/contratos";
import { type ReactNode } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { formatarPrecoCentavos } from "@/features/produtos/lib/precos";

/*
 * CARDS da busca: simples, só o que ajuda a escolher. Tocar no card é a ação (sem botão "Abrir"). Sem estrelas,
 * avaliação, ranking patrocinado ou publicidade. Preço é informação: fica à direita, nunca ordena nada.
 */
function Cartao({ dados, inicio, titulo, selo, linhas, direita, aoTocar, acao }: { dados: Record<`data-${string}`, string>; inicio: ReactNode; titulo: string; selo?: string | null | undefined; linhas: (string | null | undefined)[]; direita?: ReactNode; aoTocar: () => void; acao?: ReactNode }) {
  const visiveis = linhas.filter(Boolean);
  return (
    <li {...dados} className="flex items-center gap-2 border-b border-borda px-2 last:border-b-0">
      <button type="button" onClick={aoTocar} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-1 py-2 text-left hover:bg-superficie-suave focus-visible:bg-superficie-suave focus-visible:outline-2">
        {inicio}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-conteudo">
            <span className="truncate">{titulo}</span>
            {selo && <span className="shrink-0 rounded-full bg-marca-suave px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-marca-suave-conteudo">{selo}</span>}
          </span>
          {visiveis.map((linha) => (
            <span key={linha} className="truncate text-xs text-conteudo-suave">
              {linha}
            </span>
          ))}
        </span>
        {direita && <span className="shrink-0 text-right text-sm font-medium text-conteudo">{direita}</span>}
      </button>
      {acao}
    </li>
  );
}

const juntar = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(" · ") || null;

export function CartaoPessoa({ item, aoTocar, acao }: { item: ResultadoBusca; aoTocar: () => void; acao?: ReactNode }) {
  return <Cartao dados={{ "data-cartao-pessoa": item.identidade.identidadeId }} inicio={<AvatarIdentidade identidade={item.identidade} />} titulo={item.apelido ?? item.identidade.nomeExibicao} selo={item.ehContato ? "Contato" : null} linhas={[`@${item.identidade.nomeUsuario}`]} aoTocar={aoTocar} acao={acao} />;
}

export function CartaoEmpresa({ item, aoTocar, acao }: { item: ItemEmpresaBusca; aoTocar: () => void; acao?: ReactNode }) {
  return (
    <Cartao
      dados={{ "data-cartao-empresa": item.identidade.identidadeId }}
      inicio={<AvatarIdentidade identidade={item.identidade} />}
      titulo={item.apelido ?? item.identidade.nomeExibicao}
      selo={item.ehContato ? "Contato" : null}
      linhas={[juntar(item.tipo, rotuloDistanciaBusca(item.distanciaAproximadaMetros), rotuloFuncionamentoBusca(item.funcionamento)), rotuloEntregaBusca(item.entrega, item.retirada)]}
      aoTocar={aoTocar}
      acao={acao}
    />
  );
}

export function CartaoProfissional({ item, aoTocar }: { item: ItemProfissionalBusca; aoTocar: () => void }) {
  const horario = item.atendeNoHorario === null ? null : item.atendeNoHorario ? "Atendendo agora" : "Fora do horário";
  return (
    <Cartao
      dados={{ "data-cartao-profissional": item.identidadeId }}
      inicio={<AvatarIdentidade identidade={{ identidadeId: item.identidadeId, tipo: "pessoal", nomeExibicao: item.nomeExibicao, fotoUrl: item.fotoUrl }} />}
      titulo={item.nomeExibicao}
      linhas={[juntar(item.servico.nome, ...item.especialidades.map((especialidade) => especialidade.nome)), juntar(rotuloDistanciaBusca(item.distanciaAproximadaMetros) ?? "Atende sua região", horario)]}
      aoTocar={aoTocar}
    />
  );
}

export function CartaoServico({ item, aoTocar }: { item: ItemServicoBusca; aoTocar: () => void }) {
  return (
    <Cartao
      dados={{ "data-cartao-servico": item.chave }}
      inicio={<AvatarIdentidade identidade={item.prestador} />}
      titulo={item.nome}
      linhas={[juntar(item.prestador.nomeExibicao, item.profissional?.nomeExibicao), juntar(formatarDuracaoMinutos(item.duracaoMinutos), rotuloDistanciaBusca(item.distanciaAproximadaMetros), item.disponivelAgora === null ? null : item.disponivelAgora ? "Atendendo agora" : "Fora do horário")]}
      direita={formatarPrecoCentavos(item.precoCentavos)}
      aoTocar={aoTocar}
    />
  );
}

export function CartaoProduto({ item, aoTocar }: { item: ItemProdutoBusca; aoTocar: () => void }) {
  return (
    <Cartao
      dados={{ "data-cartao-produto": item.produtoId }}
      inicio={
        item.imagemUrl ? (
          // Imagem pública do catálogo, em tamanho de miniatura.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.imagemUrl} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-jaa-compacto object-cover" />
        ) : (
          <AvatarIdentidade identidade={item.empresa} />
        )
      }
      titulo={item.nome}
      linhas={[juntar(item.empresa.nomeExibicao, rotuloDistanciaBusca(item.distanciaAproximadaMetros), rotuloFuncionamentoBusca(item.funcionamento)), rotuloEntregaBusca(item.entrega, item.retirada)]}
      direita={formatarPrecoCentavos(item.precoCentavos)}
      aoTocar={aoTocar}
    />
  );
}
