"use client";

import { RAIOS_BUSCA_PROFISSIONAIS_KM, type CatalogoTiposEmpresa, type FiltrosBusca, type TipoBlocoBusca } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { listarTiposParaFiltro } from "../lib/api-busca";
import { interpretarPrecoDigitado } from "@/features/produtos/lib/precos";

/*
 * FILTROS OPCIONAIS: fechados por padrão e só os do tipo aberto. A busca funciona sem tocar em nada; o raio
 * aqui é o único jeito de tirar o automático. Disponível/aberto agora só restringem quando a pessoa liga.
 */
const interruptores: Record<TipoBlocoBusca, { campo: keyof FiltrosBusca; rotulo: string }[]> = {
  pessoas: [],
  empresas: [
    { campo: "abertoAgora", rotulo: "Aberto agora" },
    { campo: "entrega", rotulo: "Faz entrega" },
    { campo: "retirada", rotulo: "Retirada" },
  ],
  profissionais: [{ campo: "disponivelAgora", rotulo: "Disponível agora" }],
  servicos: [{ campo: "agendavel", rotulo: "Agendável" }],
  produtos: [
    { campo: "entrega", rotulo: "Faz entrega" },
    { campo: "retirada", rotulo: "Retirada" },
  ],
};

export function FiltrosDaBusca({ tipo, filtros, aoMudar }: { tipo: TipoBlocoBusca; filtros: FiltrosBusca; aoMudar: (filtros: FiltrosBusca) => void }) {
  const [catalogo, setCatalogo] = useState<CatalogoTiposEmpresa["segmentos"][number]["tipos"] | null>(null);
  useEffect(() => {
    if (tipo !== "empresas") return;
    let ativo = true;
    void listarTiposParaFiltro().then((resposta) => {
      if (ativo && resposta.ok) setCatalogo(resposta.dados.segmentos.flatMap((segmento) => segmento.tipos).filter((item) => !item.exigeDescricao));
    });
    return () => {
      ativo = false;
    };
  }, [tipo]);

  const alterar = <C extends keyof FiltrosBusca>(campo: C, valor: FiltrosBusca[C] | undefined) => {
    const novos = { ...filtros };
    if (valor === undefined || valor === false) delete novos[campo];
    else novos[campo] = valor;
    aoMudar(novos);
  };
  const classeCampo = "min-h-10 rounded-jaa-compacto border border-borda bg-superficie px-2 text-sm text-conteudo";

  return (
    <div data-filtros-da-busca className="flex flex-wrap items-end gap-3 rounded-jaa-compacto border border-borda bg-superficie-suave p-3">
      <label className="flex flex-col gap-1 text-xs font-medium text-conteudo-suave">
        Distância
        <select value={filtros.raioKm ?? ""} onChange={(evento) => alterar("raioKm", evento.target.value ? Number(evento.target.value) : undefined)} className={classeCampo}>
          <option value="">Automática</option>
          {RAIOS_BUSCA_PROFISSIONAIS_KM.map((km) => (
            <option key={km} value={km}>
              Até {km} km
            </option>
          ))}
        </select>
      </label>
      {tipo === "empresas" && catalogo && (
        <label className="flex flex-col gap-1 text-xs font-medium text-conteudo-suave">
          Tipo
          <select value={filtros.tipoEmpresaId ?? ""} onChange={(evento) => alterar("tipoEmpresaId", evento.target.value || undefined)} className={classeCampo}>
            <option value="">Todos</option>
            {catalogo.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nome}
              </option>
            ))}
          </select>
        </label>
      )}
      {(tipo === "servicos" || tipo === "produtos") && (
        <label className="flex flex-col gap-1 text-xs font-medium text-conteudo-suave">
          Até (R$)
          <input
            inputMode="decimal"
            defaultValue=""
            placeholder="Qualquer"
            onBlur={(evento) => {
              const lido = interpretarPrecoDigitado(evento.target.value);
              alterar("precoMaxCentavos", lido ?? undefined);
            }}
            className={`${classeCampo} w-28`}
          />
        </label>
      )}
      {tipo === "servicos" && (
        <label className="flex flex-col gap-1 text-xs font-medium text-conteudo-suave">
          Duração até
          <select value={filtros.duracaoMaxMinutos ?? ""} onChange={(evento) => alterar("duracaoMaxMinutos", evento.target.value ? Number(evento.target.value) : undefined)} className={classeCampo}>
            <option value="">Qualquer</option>
            {[30, 60, 90, 120].map((minutos) => (
              <option key={minutos} value={minutos}>
                {minutos} min
              </option>
            ))}
          </select>
        </label>
      )}
      {interruptores[tipo].map(({ campo, rotulo }) => (
        <label key={campo} className="flex min-h-10 items-center gap-2 text-sm text-conteudo">
          <input type="checkbox" className="h-4 w-4" checked={filtros[campo] === true} onChange={(evento) => alterar(campo, evento.target.checked)} />
          {rotulo}
        </label>
      ))}
    </div>
  );
}
