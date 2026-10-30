import type { CapacidadeConta } from "@jaa/contratos";
import { useRouter } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Cores } from "@/constants/theme";
import { useSomMensagens } from "@/features/conversas/hooks/use-som-mensagens";
import { useTotalNaoLidas } from "@/features/conversas/hooks/use-total-nao-lidas";
import { rotuloTotalNaoLidas } from "@/features/conversas/lib/nao-lidas-globais";
import { useAvisoNovaRota } from "@/features/entregas/hooks/use-aviso-nova-rota";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { ContextoAreas, type ValorAreas } from "@/features/navegacao/components/provedor-areas";
import { areasDaIdentidade, capacidadesDeNavegacao, dividirBarraInferior, rotuloDaArea, type IdArea } from "@/features/navegacao/lib/areas";
import { destinoDaArea } from "@/features/navegacao/lib/destino-da-area";
import { usePedidosAguardando } from "@/features/pedidos/hooks/use-pedidos-aguardando";

/*
 * NAVEGAÇÃO INFERIOR — as áreas da Web para a identidade atuante (`features/navegacao/lib/areas.ts`):
 * agindo como PESSOA, o Jaa é um mensageiro (Conversas, Contatos, Perfil) e as outras áreas vêm das
 * CAPACIDADES da conta (Entregas, Profissional, Agenda); agindo como EMPRESA ficam Conversas, Pedidos,
 * Produtos, Logística e Perfil — as mesmas cinco áreas da Web.
 *
 * A barra tem no máximo 5 posições: com mais áreas, as excedentes vão para "Mais" (a aba `mais`, com a
 * própria pilha). Aba escondida não pode ser aberta, então ir de uma área para outra é sempre por
 * `abrirArea` (contexto das áreas), que sabe se ela está na barra ou no "Mais".
 *
 * Não é filtro de permissão: a API autoriza cada chamada de qualquer forma.
 */
const AINDA_LENDO: readonly CapacidadeConta[] = [];

export default function LayoutAbas() {
  const router = useRouter();
  const { ativa } = useIdentidadeAtiva();
  const ehEmpresa = ativa?.tipo === "empresarial";
  // Navegação apenas: cada rota de domínio autoriza sozinha.
  const { contexto, capacidades, erro } = useContextoConta();
  // Sem contexto por FALHA (não por ainda estar lendo), Entregas continua à vista: nunca esconde um convite.
  const lidas = contexto ? capacidades : erro ? null : AINDA_LENDO;
  // Sem Perfil Profissional ainda, a área abre quando a pessoa pede ("Ativar" no Perfil): é lá que ele nasce.
  const [profissionalPedido, setProfissionalPedido] = useState(false);
  // Agenda recém-ativada no Perfil: a aba abre já, antes de o contexto relido chegar — só para QUEM pediu.
  const [agendaPedidaPor, setAgendaPedidaPor] = useState<string | null>(null);
  const areas = useMemo(() => {
    const pessoal = ativa?.tipo === "pessoal";
    // Quem pode ter Agenda: a pessoa ou uma empresa operada (a oficial, como o Suporte, não).
    const comAgenda = pessoal || (ativa?.tipo === "empresarial" && !ativa.oficial);
    // Só a agenda DA identidade atuante conta: a de outra identidade da conta nunca abre esta aba.
    const navegacao = capacidadesDeNavegacao(lidas, comAgenda ? ativa.identidadeId : null);
    return areasDaIdentidade(ativa, {
      ...navegacao,
      profissional: pessoal && (Boolean(navegacao.profissional) || profissionalPedido),
      agenda: comAgenda && (Boolean(navegacao.agenda) || agendaPedidaPor === ativa.identidadeId),
    });
  }, [ativa, lidas, profissionalPedido, agendaPedidaPor]);
  const { visiveis, excedentes } = useMemo(() => dividirBarraInferior(areas), [areas]);

  /*
   * Área pedida que ainda não existe na barra (a Profissional antes do perfil nascer): a navegação espera
   * a próxima renderização, quando a aba já não está escondida.
   */
  const aguardando = useRef<{ area: IdArea; parametros: Record<string, string> } | null>(null);
  useEffect(() => {
    const pedido = aguardando.current;
    if (!pedido) return;
    const destino = destinoDaArea(pedido.area, { visiveis, excedentes }, pedido.parametros);
    if (!destino) return;
    aguardando.current = null;
    router.navigate(destino);
  }, [visiveis, excedentes, router]);

  const abrirArea = useCallback(
    (area: IdArea, parametros: Record<string, string> = {}) => {
      const destino = destinoDaArea(area, { visiveis, excedentes }, parametros);
      if (destino) return router.navigate(destino);
      if ((area === "profissional" && ativa?.tipo === "pessoal") || (area === "agenda" && ativa && !(ativa.tipo === "empresarial" && ativa.oficial))) {
        aguardando.current = { area, parametros };
        if (area === "profissional") setProfissionalPedido(true);
        else setAgendaPedidaPor(ativa.identidadeId);
      }
    },
    [visiveis, excedentes, router, ativa],
  );
  const valorAreas = useMemo<ValorAreas>(() => ({ areas, visiveis, excedentes, abrirArea }), [areas, visiveis, excedentes, abrirArea]);
  const naBarra = (area: IdArea) => visiveis.includes(area);

  // Não lidas da identidade ATUANTE: indicador no item Conversas, visível em qualquer área.
  const naoLidas = useTotalNaoLidas(ativa?.identidadeId ?? null);
  // Som de mensagem recebida em qualquer área (este layout continua montado com a conversa aberta).
  // Agindo como empresa, o card de um pedido novo toca o som de PEDIDO (não o de mensagem).
  useSomMensagens(ativa?.identidadeId ?? null, ehEmpresa);
  // Som de NOVA ROTA em qualquer área: só agindo como pessoa (é a identidade pessoal que entrega).
  useAvisoNovaRota(ativa && !ehEmpresa ? ativa.identidadeId : null);
  // Pedido não é conversa: o que espera a empresa aparece no item Pedidos, nunca em Conversas.
  const pedidosAguardando = usePedidosAguardando(ativa?.tipo === "empresarial" ? ativa.empresa.id : null);

  return (
    <ContextoAreas.Provider value={valorAreas}>
      <NativeTabs
        backgroundColor={Cores.superficie}
        indicatorColor={Cores.marcaSuave}
        tintColor={Cores.marca}
        iconColor={{ default: Cores.conteudoSuave, selected: Cores.marca }}
        labelStyle={{ default: { color: Cores.conteudoSuave }, selected: { color: Cores.marca } }}
        badgeBackgroundColor={Cores.perigo}
        // Rótulo em TODAS as áreas, como na Web — não só na selecionada.
        labelVisibilityMode="labeled">
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Label>Conversas</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="bubble.left.fill" md="chat" />
          {naoLidas > 0 && <NativeTabs.Trigger.Badge>{rotuloTotalNaoLidas(naoLidas)}</NativeTabs.Trigger.Badge>}
        </NativeTabs.Trigger>

        {/* Operação da empresa: pedidos recebidos e a próxima ação de cada um. */}
        <NativeTabs.Trigger name="pedidos" hidden={!naBarra("pedidos")}>
          <NativeTabs.Trigger.Label>Pedidos</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="bag.fill" md="receipt_long" />
          {pedidosAguardando > 0 && <NativeTabs.Trigger.Badge>{pedidosAguardando > 99 ? "99+" : String(pedidosAguardando)}</NativeTabs.Trigger.Badge>}
        </NativeTabs.Trigger>

        {/* Catálogo da empresa: produtos, categorias, grupos de opções e programação semanal. */}
        <NativeTabs.Trigger name="produtos" hidden={!naBarra("produtos")}>
          <NativeTabs.Trigger.Label>{rotuloDaArea("produtos", ativa)}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="shippingbox.fill" md="inventory_2" />
        </NativeTabs.Trigger>

        {/* Rotas, entregadores/base/fila e zonas com automação: uma área só, com as subáreas dentro. */}
        <NativeTabs.Trigger name="logistica" hidden={!naBarra("logistica")}>
          <NativeTabs.Trigger.Label>Logística</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="map.fill" md="map" />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="contatos" hidden={!naBarra("contatos")}>
          <NativeTabs.Trigger.Label>Contatos</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
        </NativeTabs.Trigger>

        {/* Área operacional do entregador (saída em andamento + localização): com a capacidade entregador_empresa. */}
        <NativeTabs.Trigger name="entrega" hidden={!naBarra("entregas")}>
          <NativeTabs.Trigger.Label>Entregas</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="shippingbox.fill" md="local_shipping" />
        </NativeTabs.Trigger>

        {/* Perfil Profissional: com a capacidade perfil_profissional (ou pedido pelo "Ativar" do Perfil). */}
        <NativeTabs.Trigger name="profissional" hidden={!naBarra("profissional")}>
          <NativeTabs.Trigger.Label>Profissional</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="briefcase.fill" md="work" />
        </NativeTabs.Trigger>

        {/* Agenda: com a capacidade `agenda` da identidade atuante — pessoa (com ou sem Perfil Profissional) ou empresa. */}
        <NativeTabs.Trigger name="agenda" hidden={!naBarra("agenda")}>
          <NativeTabs.Trigger.Label>Agenda</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
        </NativeTabs.Trigger>

        {/* Equipe da empresa: profissionais vinculados e a Agenda da Equipe — com a capacidade `equipe`. Ícone já usado no app. */}
        <NativeTabs.Trigger name="equipe" hidden={!naBarra("equipe")}>
          <NativeTabs.Trigger.Label>Equipe</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
        </NativeTabs.Trigger>

        {/* Empresas em que a PESSOA atende (vínculo profissional ↔ empresa): convites, propostas e condições. */}
        <NativeTabs.Trigger name="vinculos" hidden={!naBarra("vinculos")}>
          <NativeTabs.Trigger.Label>Empresas</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="briefcase.fill" md="work" />
        </NativeTabs.Trigger>

        <NativeTabs.Trigger name="perfil" hidden={!naBarra("perfil")}>
          <NativeTabs.Trigger.Label>Perfil</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="person.fill" md="person" />
        </NativeTabs.Trigger>

        {/* Só quando há mais áreas do que posições na barra: as excedentes, numa lista. */}
        <NativeTabs.Trigger name="mais" hidden={excedentes.length === 0}>
          <NativeTabs.Trigger.Label>Mais</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </ContextoAreas.Provider>
  );
}
