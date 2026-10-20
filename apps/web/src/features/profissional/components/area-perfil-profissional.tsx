"use client";

import type { CatalogoServicos, ServicoCatalogo } from "@jaa/contratos";
import { useCallback, useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { avisar } from "@/components/ui/avisos";
import { IconeBusca, IconeInformacao, IconeLocal, IconeMaleta, IconeMapa, IconeSeta } from "@/components/ui/icones";
import { Aviso, Botao, Cartao, Carregando, Interruptor, Secao, Selo } from "@/components/ui/primitivos";
import { usePerfilProfissionalDoDono } from "../hooks/use-perfil-profissional-do-dono";
import { ativarPerfilProfissional, buscarCatalogoProfissional, pausarPerfil, salvarPreferencias, tornarPerfilAtivo } from "../lib/api-perfil-profissional";
import {
  ROTULO_SITUACAO,
  SECOES_PROFISSIONAL,
  avisoPendenciasAtividade,
  descricaoArea,
  pendenciasPorSecao,
  resumoEscolhas,
  resumoHorarios,
  secaoComPendencia,
  servicosDoCatalogo,
  type PendenciasAtividade,
  type SecaoProfissional,
} from "../lib/apresentacao-perfil-profissional";
import { SecaoAreas } from "./secao-areas";
import { SecaoAtividades } from "./secao-atividades";
import { SecaoPalavrasChave } from "./secao-palavras-chave";
import { SecaoBase } from "./secao-base";
import type { PropsEtapa } from "./tipos";

/*
 * ÁREA PROFISSIONAL — o Perfil Profissional do próprio usuário (capacidade da identidade PESSOAL),
 * organizado pelo que ele responde, uma seção por vez:
 *   Visão geral          → situação, o que falta e um resumo de cada parte;
 *   Atividades           → o que faço: cada atividade com especialidades, serviços e horários;
 *   Onde atende          → base privada, áreas de atendimento e oportunidades de outras regiões;
 *   Como encontram você  → o que a busca usa (catálogo, serviços) e as palavras de busca do perfil.
 * Regras, bloqueios e lembretes da Agenda NÃO moram aqui: são da área Agenda.
 *
 * Os dados e as rotas são os de sempre (`/profissional/perfil*`); o servidor segue sendo a autoridade —
 * a tela sempre passa a mostrar o que ele devolveu.
 */

const TOM_SITUACAO = { ativo: "marca", incompleto: "atencao", inativo: "neutro" } as const;

/*
 * `etapaInicial` é o nome antigo (Perfil → Perfil profissional abria um assistente em etapas): ainda
 * aceito, cada etapa vai para a seção que a substituiu — "agenda" e "resumo" caem na Visão geral (as
 * regras da Agenda são da área Agenda).
 */
type EtapaAntiga = "base" | "atividades" | "areas" | "agenda" | "resumo";
const SECAO_DA_ETAPA_ANTIGA: Record<EtapaAntiga, SecaoProfissional> = { base: "atendimento", atividades: "atividades", areas: "atendimento", agenda: "geral", resumo: "geral" };

// Quem é a pessoa (a identidade pessoal dona do perfil): nome e @usuario do topo e da prévia.
export interface PessoaDoPerfil {
  nomeExibicao: string;
  nomeUsuario: string;
}

export function AreaPerfilProfissional({
  secaoInicial = "geral",
  etapaInicial,
  pessoa,
  aoAbrirRegrasAgenda,
}: {
  secaoInicial?: SecaoProfissional | undefined;
  etapaInicial?: EtapaAntiga | undefined;
  pessoa?: PessoaDoPerfil | undefined;
  // Leva às regras da área Agenda (antecedência, janela…). Ausente = a conta ainda não tem a área.
  aoAbrirRegrasAgenda?: (() => void) | undefined;
}) {
  const { perfil, erroCarga, erroAcao, pendente, aplicar, limparErroAcao } = usePerfilProfissionalDoDono();
  const [catalogo, setCatalogo] = useState<CatalogoServicos | null>(null);
  const [erroCatalogo, setErroCatalogo] = useState<string | null>(null);
  const [secao, setSecao] = useState<SecaoProfissional>(etapaInicial ? SECAO_DA_ETAPA_ANTIGA[etapaInicial] : secaoInicial);
  const [atividadesPendentes, setAtividadesPendentes] = useState<PendenciasAtividade | null>(null);
  // Sobe a cada tentativa de sair com alteração não salva: o bloco pendente se destaca e a página rola até ele.
  const [pedidoRevelar, setPedidoRevelar] = useState(0);

  useEffect(() => {
    let ativo = true;
    void buscarCatalogoProfissional().then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) setCatalogo(resposta.dados);
      else setErroCatalogo(resposta.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, []);

  const aoMudarPendenciasAtividades = useCallback((pendencias: PendenciasAtividade | null) => {
    setAtividadesPendentes(pendencias);
    if (!pendencias) setPedidoRevelar(0);
  }, []);

  const cabecalho = (
    <header className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="fonte-display text-xl font-bold text-conteudo">Profissional</h1>
        {perfil && <Selo tom={TOM_SITUACAO[perfil.situacao]}>{ROTULO_SITUACAO[perfil.situacao]}</Selo>}
      </div>
      <p className="text-sm text-conteudo-suave">O que você faz, onde atende e como clientes encontram você.</p>
    </header>
  );

  const erro = erroCarga ?? erroCatalogo;
  if (perfil === undefined || !catalogo) {
    return (
      <div className="flex flex-col gap-4">
        {cabecalho}
        {erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />}
      </div>
    );
  }

  if (perfil === null) {
    return (
      <div className="flex flex-col gap-4">
        {cabecalho}
        {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}
        <Cartao className="flex flex-col items-start gap-3 p-6">
          <p className="fonte-display text-lg font-bold text-conteudo">Ofereça seus serviços pelo Jaaa</p>
          <p className="text-sm text-conteudo-suave">Até 3 atividades, com seus serviços, horários de atendimento e onde você atende. Clientes encontram você pela busca e conversam com você aqui mesmo.</p>
          <Botao carregando={pendente !== null} textoCarregando="Ativando…" onClick={() => void aplicar(ativarPerfilProfissional(), { sucesso: "Perfil criado" })}>
            Ativar perfil
          </Botao>
        </Cartao>
      </div>
    );
  }

  function irPara(destino: SecaoProfissional) {
    if (destino === secao) return;
    // Sair de Atividades com alteração não salva perderia o que foi feito: avisa em vez de sair.
    // Diz ONDE agir: o aviso nomeia o bloco, e a página leva até ele (nada é salvo nem descartado sozinho).
    if (secao === "atividades" && atividadesPendentes) {
      avisar.alerta(avisoPendenciasAtividade(atividadesPendentes));
      setPedidoRevelar((atual) => atual + 1);
      return;
    }
    limparErroAcao();
    setSecao(destino);
  }

  const props: PropsEtapa = { perfil, aplicar, pendente };

  return (
    <div data-area-profissional className="flex flex-col gap-5">
      {cabecalho}

      <div role="tablist" aria-label="Seções do Perfil Profissional" className="-mx-1 flex overflow-x-auto border-b border-borda">
        {SECOES_PROFISSIONAL.map((item) => {
          const falta = secaoComPendencia(perfil, item.id);
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              data-secao-profissional={item.id}
              aria-selected={secao === item.id}
              onClick={() => irPara(item.id)}
              className={`flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm ${
                secao === item.id ? "border-marca font-bold text-conteudo" : "border-transparent text-conteudo-suave hover:text-conteudo"
              }`}
            >
              {item.rotulo}
              {falta && (
                <>
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-ouro" />
                  <span className="sr-only">(falta configurar)</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}

      <div role="tabpanel" aria-label={SECOES_PROFISSIONAL.find((item) => item.id === secao)?.rotulo}>
        {secao === "geral" && <VisaoGeral {...props} catalogo={catalogo} pessoa={pessoa} aoIrPara={irPara} />}
        {secao === "atividades" && <SecaoAtividades {...props} catalogo={catalogo} aoMudarPendencias={aoMudarPendenciasAtividades} revelarPendencia={pedidoRevelar} aoAbrirRegrasAgenda={aoAbrirRegrasAgenda} />}
        {secao === "atendimento" && (
          <div className="flex flex-col gap-6">
            <SecaoBase {...props} />
            <SecaoAreas {...props} />
            <OportunidadesOutrasRegioes {...props} />
          </div>
        )}
        {secao === "encontrar" && <ComoEncontram {...props} catalogo={catalogo} aoIrPara={irPara} />}
      </div>
    </div>
  );
}

/* ---------- Visão geral ---------- */

/*
 * VISÃO GERAL — só o Perfil Profissional (quem sou, o que faço, onde atendo, como me encontram), na
 * composição do protótipo: quem é e a situação, o que falta, as partes públicas e a privada (base),
 * e a prévia de como aparece na busca. A Agenda é outra área: não tem bloco aqui.
 */
function VisaoGeral({ perfil, aplicar, pendente, catalogo, pessoa, aoIrPara }: PropsEtapa & { catalogo: CatalogoServicos; pessoa: PessoaDoPerfil | undefined; aoIrPara: (secao: SecaoProfissional) => void }) {
  const pendencias = pendenciasPorSecao(perfil);
  const areasAtivas = perfil.areas.filter((area) => area.ativa);
  const doCatalogo = catalogoPorId(catalogo);
  const especialidades = perfil.atividades.flatMap((atividade) => resumoEscolhas(atividade, doCatalogo.get(atividade.atividadeId)));

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Situação do perfil" className="flex flex-wrap items-center gap-4 rounded-jaa border border-borda bg-superficie p-4 shadow-cartao">
        <span aria-hidden="true" className="fonte-display grid h-14 w-14 shrink-0 place-items-center rounded-full bg-marca-suave text-xl font-bold text-marca-suave-conteudo">
          {(pessoa?.nomeExibicao.trim()[0] ?? "?").toUpperCase()}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="fonte-display truncate text-lg font-bold text-conteudo">{pessoa?.nomeExibicao ?? "Seu perfil profissional"}</span>
          {pessoa?.nomeUsuario && <span className="truncate text-sm text-conteudo-suave">@{pessoa.nomeUsuario}</span>}
        </div>
        <div className="flex items-center gap-3">
          <Selo tom={TOM_SITUACAO[perfil.situacao]}>{ROTULO_SITUACAO[perfil.situacao]}</Selo>
          {perfil.ativo ? (
            <Botao aparencia="secundario" carregando={pendente === "situacao"} textoCarregando="Pausando…" disabled={pendente !== null} onClick={() => void aplicar(pausarPerfil(), { sucesso: "Perfil pausado", chave: "situacao" })}>
              Pausar perfil
            </Botao>
          ) : (
            <Botao
              carregando={pendente === "situacao"}
              textoCarregando="Ativando…"
              disabled={pendente !== null || perfil.pendencias.length > 0}
              onClick={() => void aplicar(tornarPerfilAtivo(), { sucesso: "Perfil ativo", chave: "situacao" })}
            >
              Ativar perfil
            </Botao>
          )}
        </div>
      </section>

      {pendencias.length > 0 && (
        <section data-pendencias-profissional aria-label="O que falta" className="flex flex-col gap-2 rounded-jaa border border-aviso/40 bg-ouro/10 p-4">
          <p className="flex items-center gap-2 font-semibold text-conteudo">
            <IconeInformacao className="h-4 w-4 text-aviso" aria-hidden="true" /> Falta pouco para clientes encontrarem você
          </p>
          <ul className="flex flex-col divide-y divide-aviso/20">
            {pendencias.map((item) => (
              <li key={item.pendencia} className="flex items-center justify-between gap-3 py-1.5 text-sm text-conteudo">
                {item.rotulo}
                <Botao aparencia="discreto" onClick={() => aoIrPara(item.secao)}>
                  Resolver
                </Botao>
              </li>
            ))}
          </ul>
        </section>
      )}
      {perfil.situacao === "inativo" && pendencias.length === 0 && <Aviso>Pausado: ninguém encontra você até reativar. Nada do que você configurou se perde.</Aviso>}

      <GrupoDestinos titulo="Onde e como encontram você">
        <LinhaDestino
          titulo="Atividades"
          Icone={IconeMaleta}
          aviso={perfil.atividades.length === 0}
          resumo={perfil.atividades.length === 0 ? ["Nenhuma ainda"] : perfil.atividades.map((atividade) => `${atividade.nome} · ${atividade.periodos.length === 0 ? "sem horários" : (resumoHorarios(atividade.periodos)[0] ?? "")}`)}
          aoAbrir={() => aoIrPara("atividades")}
        />
        <LinhaDestino
          titulo="Área de atendimento"
          Icone={IconeMapa}
          aviso={areasAtivas.length === 0}
          resumo={[areasAtivas.length > 0 ? areasAtivas.map(descricaoArea).join(" · ") : "Nenhuma área ligada"]}
          aoAbrir={() => aoIrPara("atendimento")}
        />
        <LinhaDestino
          titulo="Como encontram você"
          Icone={IconeBusca}
          aviso={false}
          resumo={[
            [especialidades.slice(0, 4).join(" · "), perfil.palavrasChave.length > 0 ? `palavras: ${perfil.palavrasChave.slice(0, 4).join(", ")}${perfil.palavrasChave.length > 4 ? "…" : ""}` : ""].filter(Boolean).join(" · ") || "Pelas suas atividades",
          ]}
          aoAbrir={() => aoIrPara("encontrar")}
        />
      </GrupoDestinos>

      <GrupoDestinos titulo="Privado">
        <LinhaDestino
          titulo="Sua base"
          Icone={IconeLocal}
          aviso={!perfil.base?.coordenadas}
          resumo={[perfil.base ? `${perfil.base.logradouro}, ${perfil.base.numero} · ${perfil.base.coordenadas ? "confirmada no mapa" : "falta confirmar no mapa"}` : "Endereço de referência — só você vê"]}
          aoAbrir={() => aoIrPara("atendimento")}
        />
      </GrupoDestinos>

      <PreviaPublica perfil={perfil} pessoa={pessoa} />
    </div>
  );
}

function GrupoDestinos({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <h2 className="text-xs font-bold uppercase tracking-wide text-conteudo-suave">{titulo}</h2>
      <ul className="flex flex-col divide-y divide-borda overflow-hidden rounded-jaa border border-borda bg-superficie shadow-cartao">{children}</ul>
    </section>
  );
}

function LinhaDestino({ titulo, Icone, resumo, aviso, aoAbrir }: { titulo: string; Icone: ComponentType<SVGProps<SVGSVGElement>>; resumo: string[]; aviso: boolean; aoAbrir: () => void }) {
  return (
    <li>
      <button type="button" data-destino-profissional={titulo} onClick={aoAbrir} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-superficie-suave">
        <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-jaa-compacto ${aviso ? "bg-ouro/20 text-aviso" : "bg-marca-suave text-marca"}`}>
          <Icone className="h-5 w-5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold text-conteudo">
            {titulo}
            {aviso && <span className="sr-only"> (falta configurar)</span>}
          </span>
          {resumo.map((linha) => (
            <span key={linha} className="truncate text-sm text-conteudo-suave">
              {linha}
            </span>
          ))}
        </span>
        <IconeSeta className="h-5 w-5 shrink-0 text-conteudo-suave" aria-hidden="true" />
      </button>
    </li>
  );
}

/** Como o perfil aparece em público: nunca endereço nem ponto exato — no máximo cidade e UF. */
function PreviaPublica({ perfil, pessoa }: { perfil: PropsEtapa["perfil"]; pessoa: PessoaDoPerfil | undefined }) {
  return (
    <section aria-label="Prévia na busca" className="flex flex-col gap-2 rounded-jaa bg-conversa-fundo p-4">
      <p className="text-xs font-medium text-conteudo">Prévia: como você aparece na busca do Jaaa</p>
      {perfil.situacao === "ativo" ? (
        <div className="flex max-w-sm items-center gap-3 rounded-jaa bg-superficie p-3 shadow-cartao">
          <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-marca-suave font-semibold text-marca-suave-conteudo">
            {(pessoa?.nomeExibicao.trim()[0] ?? "?").toUpperCase()}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="font-semibold text-conteudo">{pessoa?.nomeExibicao ?? "Você"}</span>
            <span className="truncate text-sm text-conteudo-suave">{perfil.atividades.map((atividade) => atividade.nome).join(" · ")}</span>
            {perfil.base && (
              <span className="flex items-center gap-1 text-xs text-conteudo-suave">
                <IconeLocal className="h-3 w-3" aria-hidden="true" /> {perfil.base.cidade} – {perfil.base.uf}
              </span>
            )}
          </span>
        </div>
      ) : (
        <p className="text-sm text-conteudo-suave">{perfil.situacao === "inativo" ? "Perfil pausado: você não aparece na busca." : "Complete o perfil para aparecer na busca."}</p>
      )}
      <p className="text-xs text-conteudo-suave">Seu endereço e o desenho das áreas nunca aparecem para clientes.</p>
    </section>
  );
}

/* ---------- Onde atende ---------- */

// Só vale para OPORTUNIDADES de empresas; solicitações normais sempre respeitam as áreas acima.
function OportunidadesOutrasRegioes({ perfil, aplicar, pendente }: PropsEtapa) {
  return (
    <Secao titulo="Fora das suas áreas">
      <Cartao className="p-4">
        <Interruptor
          id="oportunidades-outras-regioes"
          rotulo="Oportunidades de outras regiões"
          descricao="Empresas de fora da sua área podem te chamar."
          ligado={perfil.recebeOportunidadesOutrasRegioes}
          disabled={pendente !== null}
          aoMudar={(ligado) => void aplicar(salvarPreferencias(ligado), { sucesso: "Preferência salva", chave: "oportunidades" })}
        />
      </Cartao>
    </Secao>
  );
}

/* ---------- Como encontram você ---------- */

function ComoEncontram({ perfil, aplicar, pendente, catalogo, aoIrPara }: PropsEtapa & { catalogo: CatalogoServicos; aoIrPara: (secao: SecaoProfissional) => void }) {
  const doCatalogo = catalogoPorId(catalogo);
  return (
    <div className="flex flex-col gap-6">
      <Aviso>
        Quem procura no Jaaa encontra você pela atividade, pelas especialidades e opções que você marcou, pelos nomes dos seus serviços e pelas suas palavras de busca — sempre dentro de onde você
        atende e só com o perfil ativo.
      </Aviso>

      <Secao titulo="Pelas suas atividades" descricao="Especialidades e opções são marcadas em cada atividade.">
        {perfil.atividades.length === 0 ? (
          <p className="text-sm text-conteudo-suave">Adicione uma atividade para aparecer na busca.</p>
        ) : (
          <Cartao>
            <ul className="flex flex-col divide-y divide-borda">
              {perfil.atividades.map((atividade) => (
                <LinhaEncontrar key={atividade.id} titulo={atividade.nome}>
                  {resumoEscolhas(atividade, doCatalogo.get(atividade.atividadeId)).join(" · ") || "Sem especialidades marcadas"}
                  {atividade.servicosOferecidos.length > 0 && <span className="block">Serviços: {atividade.servicosOferecidos.map((servico) => servico.nome).join(", ")}</span>}
                </LinhaEncontrar>
              ))}
            </ul>
            <div className="border-t border-borda px-4 py-3">
              <Botao aparencia="discreto" onClick={() => aoIrPara("atividades")}>
                Alterar nas atividades
              </Botao>
            </div>
          </Cartao>
        )}
      </Secao>

      <SecaoPalavrasChave perfil={perfil} aplicar={aplicar} pendente={pendente} />
    </div>
  );
}

function LinhaEncontrar({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <li className="flex flex-col gap-0.5 px-4 py-3">
      <span className="text-sm font-bold text-conteudo">{titulo}</span>
      <span className="text-sm text-conteudo-suave">{children}</span>
    </li>
  );
}

function catalogoPorId(catalogo: CatalogoServicos): Map<string, ServicoCatalogo> {
  return new Map(servicosDoCatalogo(catalogo).map((servico) => [servico.id, servico]));
}

