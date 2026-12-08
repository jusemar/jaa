import { SimboloBloqueio } from "./bloqueio-conversa";
import type { IdentidadeVisivel } from "@jaa/contratos";
import type { ReactNode } from "react";
import { AvatarIdentidade } from "@/components/avatar-identidade";
import { IconeVoltar } from "@/components/ui/icones";
import { seloDaIdentidade, useSuporte } from "@/features/suporte/lib/suporte";

/**
 * Cabeçalho da conversa: voltar (no celular), avatar, nome e a atividade atual.
 *
 * PRESENÇA é discreta — uma bolinha no avatar e uma linha curta abaixo do nome, não a palavra
 * "Online" gritando na tela. Como cor sozinha não comunica nada para quem usa leitor de tela (nem
 * para quem não distingue cores), a bolinha carrega o texto equivalente.
 *
 * Quando a presença não é conhecida (a outra pessoa pode tê-la restringido nas configurações de
 * privacidade), NADA é afirmado: sem bolinha e sem linha. Dizer "Off-line" nesse caso seria
 * mentira, e é exatamente o que a privacidade quer evitar.
 */
export function CabecalhoConversa({
  outraIdentidade,
  presenca,
  digitando,
  acoes,
  aoVoltar,
  rotuloVoltar = "Voltar para conversas",
  aoAbrirPerfil,
  inicio,
  bloqueada = false,
  subtitulo,
  situacaoComercial,
  priorizarNome = false,
}: {
  // Conversa com Compra Rápida (Modelo 1): no celular estreito o selo "Empresa" cede o espaço ao nome.
  priorizarNome?: boolean;
  /*
   * Cardápio da Compra Rápida à vista: a linha mostra o FUNCIONAMENTO comercial ("Aberto até 14h",
   * "Fechado agora"), não a presença de quem atende — são coisas diferentes. Na conversa, presença.
   */
  situacaoComercial?: { aberto: boolean; texto: string } | undefined;
  // Uma linha fixa no lugar da atividade (ex.: o segmento da empresa durante o agendamento).
  subtitulo?: string | undefined;
  // Tocar no nome ou na foto abre o perfil daquela identidade. Ausente = cabeçalho só informativo.
  aoAbrirPerfil?: (() => void) | undefined;
  // Antes do avatar, só na janela larga (ex.: reabrir o painel lateral recolhido).
  inicio?: ReactNode;
  outraIdentidade: IdentidadeVisivel;
  // Comunicação bloqueada (qualquer sentido): 🚫 discreto junto ao nome, sem aviso textual.
  bloqueada?: boolean;
  presenca: "online" | "offline" | null;
  digitando: boolean;
  acoes?: ReactNode;
  // Só na janela estreita: a conversa ocupa a tela toda e precisa de um caminho de volta para a lista.
  aoVoltar?: () => void;
  // Veio de um resultado da busca: o mesmo botão volta para a pesquisa.
  rotuloVoltar?: string;
}) {
  // O Suporte oficial aparece como tal (nunca como "Empresa").
  const selo = seloDaIdentidade(outraIdentidade, useSuporte());
  const descricaoPresenca =
    presenca === "online"
      ? "Disponível agora"
      : presenca === "offline"
        ? "Off-line agora"
        : null;

  return (
    <header
      aria-label="Cabeçalho da conversa"
      /*
       * 72px e a MESMA superfície clara da navegação e das demais áreas (`bg-superficie`): o cinza
       * próprio daqui destacava esta barra como se fosse de outro sistema. Quem separa a barra do
       * papel de parede da conversa é a borda de baixo, não um tom diferente.
       */
      className="grid min-h-[4.5rem] shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 border-b border-borda bg-superficie px-2 py-2 min-[380px]:gap-3 min-[380px]:px-3 md:px-5"
      style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
    >
      {/* Espaços menores no celular estreito: cada pixel vai para o nome. */}
      <div className="flex min-w-0 items-center gap-1.5 min-[380px]:gap-3">
        {aoVoltar && (
          <button
            type="button"
            data-voltar-conversas
            aria-label={rotuloVoltar}
            onClick={aoVoltar}
            className="-ml-1 grid h-10 w-10 shrink-0 place-items-center rounded-jaa-compacto text-conteudo-suave hover:bg-realce md:hidden"
          >
            <IconeVoltar className="h-5 w-5" />
          </button>
        )}
        {inicio}

        {/*
          Foto + nome são UM alvo: tocar abre o perfil. Sem `aoAbrirPerfil` continuam texto comum
          (um botão que não faz nada seria mentira para quem usa teclado ou leitor de tela).
        */}
        <Identificacao aoAbrirPerfil={aoAbrirPerfil} nome={outraIdentidade.nomeExibicao}>
        <span className="relative shrink-0">
          <AvatarIdentidade identidade={outraIdentidade} tamanho="medio" />
          {presenca && (
            <span
              data-presenca={presenca}
              title={descricaoPresenca ?? undefined}
              className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-superficie ${presenca === "online" ? "bg-marca" : "bg-conteudo-suave/50"}`}
            >
              <span className="sr-only">{descricaoPresenca}</span>
            </span>
          )}
        </span>

        <div className="flex min-w-0 flex-col">
          {/* O nome tem prioridade: até duas linhas antes de cortar (em tela estreita "R…" não identifica ninguém). */}
          <h2 className="flex min-w-0 items-center gap-2">
            <span className="fonte-display line-clamp-2 text-sm font-bold leading-tight [overflow-wrap:anywhere] sm:text-base">
              {outraIdentidade.nomeExibicao}
            </span>
            {bloqueada && <SimboloBloqueio />}
            {selo && (
              <span
                data-tipo-participante={selo.tipo}
                // Com o funcionamento na linha de baixo, "Empresa" é redundante: sai no celular estreito para dar espaço ao nome.
                className={`${(situacaoComercial || priorizarNome) && selo.tipo !== "oficial" ? "hidden sm:inline-block" : ""} shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${selo.tipo === "oficial" ? "bg-marca-suave text-marca" : "bg-ouro/20 text-aviso"}`}
              >
                {selo.texto}
              </span>
            )}
          </h2>
          {/*
            Atividade em uma linha com a bolinha da referência. Quando a presença não é conhecida
            (privacidade), nada é afirmado: aparece só o @usuario, sem bolinha.
          */}
          {situacaoComercial ? (
            <p data-situacao-comercial={situacaoComercial.aberto ? "aberta" : "fechada"} className={`flex min-h-4 items-start gap-1.5 text-xs font-medium leading-tight ${situacaoComercial.aberto ? "text-marca" : "text-aviso"}`}>
              <span aria-hidden className={`mt-[0.3rem] h-1.5 w-1.5 shrink-0 rounded-full ${situacaoComercial.aberto ? "bg-marca" : "bg-aviso"}`} />
              {situacaoComercial.texto}
            </p>
          ) : (
          <p
            data-atividade={
              subtitulo ? "subtitulo" : digitando ? "digitando" : (presenca ?? "desconhecida")
            }
            aria-live="polite"
            className={`flex min-h-4 items-center gap-1.5 truncate text-xs ${!subtitulo && (digitando || presenca === "online") ? "text-marca" : "text-conteudo-suave"}`}
          >
            {!subtitulo && (digitando || presenca === "online") && (
              <span
                aria-hidden
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-marca"
              />
            )}
            {subtitulo
              ? subtitulo
              : digitando
              ? "digitando…"
              : descricaoPresenca
                ? presenca === "online"
                  ? "online agora"
                  : "Off-line"
                : `@${outraIdentidade.nomeUsuario}`}
          </p>
          )}
        </div>
        </Identificacao>
      </div>

      {acoes && <div className="flex shrink-0 items-center min-[380px]:gap-1">{acoes}</div>}
    </header>
  );
}

function Identificacao({ aoAbrirPerfil, nome, children }: { aoAbrirPerfil: (() => void) | undefined; nome: string; children: ReactNode }) {
  const classes = "flex min-w-0 items-center gap-2 min-[380px]:gap-3";
  if (!aoAbrirPerfil) return <div className={classes}>{children}</div>;
  return (
    /*
     * `div` com papel de botão, e não <button>: aqui dentro há um título (h2) e a linha de atividade
     * anunciada ao vivo, que um <button> não pode conter. Enter e Espaço acionam, como num botão.
     */
    <div
      role="button"
      tabIndex={0}
      data-abrir-perfil
      title={`Ver perfil de ${nome}`}
      onClick={aoAbrirPerfil}
      onKeyDown={(evento) => {
        if (evento.key !== "Enter" && evento.key !== " ") return;
        evento.preventDefault();
        aoAbrirPerfil();
      }}
      className={`${classes} -m-1 cursor-pointer rounded-jaa-compacto p-1 hover:bg-realce`}
    >
      {children}
    </div>
  );
}
