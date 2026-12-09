"use client";

import type { CapacidadeEmpresa } from "@jaa/contratos";
import { useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import {
  IconeCalendario,
  IconeCamadas,
  IconeDinheiro,
  IconeEmpresa,
  IconeGrade,
  IconeMapa,
  IconeOlho,
  IconePessoas,
  IconeQrCode,
  IconeRelogio,
  IconeSeta,
  IconeVoltar,
} from "@/components/ui/icones";
import { Secao } from "@/components/ui/primitivos";
import { sairComProtecao } from "@/lib/saida-protegida";
import { EntradaAgenda } from "@/features/agenda/components/entrada-agenda";
import { EscolhaDoLayout } from "@/features/compra-rapida/components/escolha-do-layout";
import { QrCodeDoEstabelecimento } from "@/features/compra-rapida/components/qr-code-do-estabelecimento";
import { AreaZonasEmpresa } from "@/features/entregas/components/area-zonas-empresa";
import { CentralDePagamentos } from "@/features/pagamentos/components/central-de-pagamentos";
import { AreaPerfil } from "@/features/perfil/components/area-perfil";
import { ATALHO_PARA_AREA, DESCRICAO_SECAO, ROTULO_SECAO, gruposDasConfiguracoes, secaoValida, type SecaoConfiguracao } from "../lib/configuracoes";
import { HorariosDeFuncionamento } from "./horarios-de-funcionamento";
import { RecursosDaEmpresa } from "./recursos-da-empresa";

/*
 * CONFIGURAÇÕES DA EMPRESA (menu "Configurações", antes "Perfil"): o lugar onde o gestor prepara a empresa.
 * As seções e a origem de cada uma estão em `lib/configuracoes.ts`; aqui só a apresentação:
 * - desktop e tablet largo (md+): título, a empresa atual discreta, o menu interno por grupos à esquerda e
 *   SÓ a seção escolhida à direita;
 * - celular: primeiro a LISTA das configurações (ícone, nome e o que se resolve ali); tocar abre a página da
 *   seção, com título e Voltar — nada de menu lateral espremido.
 * A seção escolhida fica guardada NA ABA, por empresa: recarregar volta a ela. Trocar de seção respeita a
 * saída protegida (ex.: Horários com alteração não salva pergunta antes).
 */

const ICONE_SECAO: Readonly<Record<SecaoConfiguracao, ComponentType<SVGProps<SVGSVGElement>>>> = {
  dados: IconeEmpresa,
  privacidade: IconeOlho,
  horarios: IconeRelogio,
  recursos: IconeCamadas,
  entrega: IconeMapa,
  agenda: IconeCalendario,
  pagamentos: IconeDinheiro,
  aparencia: IconeGrade,
  "qr-code": IconeQrCode,
  equipe: IconePessoas,
};

const chaveDaSecao = (empresaId: string) => `jaa:configuracoes:${empresaId}`;

function lerSecaoGuardada(empresaId: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(chaveDaSecao(empresaId));
  } catch {
    return null;
  }
}

function guardarSecao(empresaId: string, secao: SecaoConfiguracao | null) {
  try {
    if (secao) window.sessionStorage.setItem(chaveDaSecao(empresaId), secao);
    else window.sessionStorage.removeItem(chaveDaSecao(empresaId));
  } catch {
    // Navegação privada sem armazenamento: só não guarda.
  }
}

export function ConfiguracoesDaEmpresa({
  empresa,
  capacidades,
  aoMudarRecursos,
  aoAbrirArea,
  aoAbrirAgenda,
}: {
  empresa: { id: string; nome: string; nomeUsuario: string };
  capacidades: readonly CapacidadeEmpresa[];
  // Ligar/desligar recurso ou trocar o tipo: o menu do app (e estas seções) acompanham.
  aoMudarRecursos: () => void;
  aoAbrirArea: (area: "agenda" | "equipe") => void;
  aoAbrirAgenda: (recemAtivada: boolean) => void;
}) {
  const grupos = gruposDasConfiguracoes(capacidades);
  // null = celular na LISTA; no desktop vale a primeira seção.
  const [escolhida, setEscolhida] = useState<SecaoConfiguracao | null>(() => {
    const guardada = lerSecaoGuardada(empresa.id);
    return guardada ? secaoValida(grupos, guardada) : null;
  });
  const ativa = secaoValida(grupos, escolhida);

  function abrir(secao: SecaoConfiguracao | null) {
    const atalho = secao ? ATALHO_PARA_AREA[secao] : undefined;
    sairComProtecao(() => {
      if (atalho) return aoAbrirArea(atalho);
      guardarSecao(empresa.id, secao);
      setEscolhida(secao);
    });
  }

  return (
    <div data-configuracoes-empresa className="flex flex-col gap-5">
      {/* No celular, com uma seção aberta, o cabeçalho da seção (com Voltar) toma o lugar deste. */}
      <header className={`flex-col gap-0.5 ${escolhida ? "hidden md:flex" : "flex"}`}>
        <h1 className="fonte-display text-2xl font-bold text-conteudo">Configurações</h1>
        <p className="truncate text-sm text-conteudo-suave">
          {empresa.nome} · @{empresa.nomeUsuario}
        </p>
      </header>

      <div className="md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Seções das configurações" className={`md:sticky md:top-0 ${escolhida ? "hidden md:block" : "block"}`}>
          <div className="flex flex-col gap-5">
            {grupos.map((grupo) => (
              <div key={grupo.titulo} className="flex flex-col gap-1">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-conteudo-suave md:px-3">{grupo.titulo}</h2>
                <ul className="flex flex-col divide-y divide-borda rounded-jaa border border-borda md:divide-y-0 md:rounded-none md:border-0">
                  {grupo.secoes.map((secao) => {
                    const Icone = ICONE_SECAO[secao];
                    const atual = secao === ativa;
                    const atalho = ATALHO_PARA_AREA[secao];
                    return (
                      <li key={secao}>
                        <button
                          type="button"
                          data-secao-configuracao={secao}
                          aria-current={atual && !atalho ? "page" : undefined}
                          onClick={() => abrir(secao)}
                          className={`flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left transition-colors md:min-h-10 md:rounded-jaa md:py-1.5 ${
                            atual && !atalho ? "md:bg-marca-suave md:text-marca-suave-conteudo" : "hover:bg-superficie-suave"
                          }`}
                        >
                          <Icone className={`h-5 w-5 shrink-0 ${atual && !atalho ? "md:text-marca" : "text-conteudo-suave"}`} />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className={`text-sm ${atual && !atalho ? "md:font-semibold" : ""} font-medium`}>{ROTULO_SECAO[secao]}</span>
                            {/* No celular a lista explica cada item; no menu lateral, só o nome. */}
                            <span className="truncate text-xs text-conteudo-suave md:hidden">{DESCRICAO_SECAO[secao]}</span>
                          </span>
                          {atalho ? (
                            <IconeSeta aria-label="Abre outra área" className="h-4 w-4 shrink-0 -rotate-45 text-conteudo-suave" />
                          ) : (
                            <IconeVoltar aria-hidden className="h-4 w-4 shrink-0 rotate-180 text-conteudo-suave md:hidden" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <section aria-label={ROTULO_SECAO[ativa]} data-secao-aberta={ativa} className={`min-w-0 ${escolhida ? "block" : "hidden md:block"}`}>
          {/* Celular: a página da seção, com título claro e Voltar para a lista. */}
          <div className="-mt-1 mb-4 flex items-center gap-1 md:hidden">
            <button
              type="button"
              data-voltar-configuracoes
              aria-label="Voltar para Configurações"
              onClick={() => abrir(null)}
              className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-conteudo-suave hover:bg-superficie-suave hover:text-conteudo"
            >
              <IconeVoltar className="h-5 w-5" />
            </button>
            <h1 className="fonte-display min-w-0 truncate text-xl font-bold text-conteudo">{ROTULO_SECAO[ativa]}</h1>
          </div>
          {/* `key`: cada seção começa do zero (avisos, rascunhos e leituras não passam de uma para outra). */}
          <div key={ativa} className="flex flex-col gap-6">
            <ConteudoDaSecao secao={ativa} empresa={empresa} aoMudarRecursos={aoMudarRecursos} aoAbrirArea={aoAbrirArea} aoAbrirAgenda={aoAbrirAgenda} />
          </div>
        </section>
      </div>
    </div>
  );
}

function ConteudoDaSecao({
  secao,
  empresa,
  aoMudarRecursos,
  aoAbrirArea,
  aoAbrirAgenda,
}: {
  secao: SecaoConfiguracao;
  empresa: { id: string; nome: string; nomeUsuario: string };
  aoMudarRecursos: () => void;
  aoAbrirArea: (area: "agenda" | "equipe") => void;
  aoAbrirAgenda: (recemAtivada: boolean) => void;
}): ReactNode {
  switch (secao) {
    case "dados":
      return <AreaPerfil ehEmpresa abaFixa="perfil" />;
    case "privacidade":
      return <AreaPerfil ehEmpresa abaFixa="privacidade" />;
    case "horarios":
      return <HorariosDeFuncionamento empresaId={empresa.id} />;
    case "recursos":
      return <RecursosDaEmpresa empresaId={empresa.id} aoMudar={aoMudarRecursos} aoAbrirArea={aoAbrirArea} />;
    case "entrega":
      return (
        <Secao titulo="Entrega" descricao="Onde a empresa entrega, a taxa de cada zona e a automação do despacho.">
          <AreaZonasEmpresa empresaId={empresa.id} nomeEmpresa={empresa.nome} />
        </Secao>
      );
    case "agenda":
      return <EntradaAgenda aoAbrir={aoAbrirAgenda} />;
    case "pagamentos":
      return <CentralDePagamentos empresaId={empresa.id} />;
    case "aparencia":
      return (
        <Secao titulo="Layout dos produtos" descricao="Como os produtos aparecem no balcão e no autoatendimento.">
          <EscolhaDoLayout empresaId={empresa.id} nomeUsuario={empresa.nomeUsuario} />
        </Secao>
      );
    case "qr-code":
      return (
        <Secao titulo="QR Code e autoatendimento" descricao="O QR Code do balcão abre a compra rápida da empresa. Escolha no cadastro de cada produto o que aparece nela.">
          <QrCodeDoEstabelecimento nome={empresa.nome} nomeUsuario={empresa.nomeUsuario} />
        </Secao>
      );
    case "equipe":
      // Atalho: abre o menu Equipe (nunca chega aqui como seção).
      return null;
  }
}
