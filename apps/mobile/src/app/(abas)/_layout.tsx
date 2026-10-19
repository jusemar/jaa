import { NativeTabs } from "expo-router/unstable-native-tabs";

import { Cores } from "@/constants/theme";
import { useSomMensagens } from "@/features/conversas/hooks/use-som-mensagens";
import { useTotalNaoLidas } from "@/features/conversas/hooks/use-total-nao-lidas";
import { rotuloTotalNaoLidas } from "@/features/conversas/lib/nao-lidas-globais";
import { useAvisoNovaRota } from "@/features/entregas/hooks/use-aviso-nova-rota";
import { useContextoConta } from "@/features/conta/components/provedor-contexto-conta";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { usePedidosAguardando } from "@/features/pedidos/hooks/use-pedidos-aguardando";

/*
 * NAVEGAÇÃO INFERIOR — as áreas da Web para a identidade atuante (`components/navegacao/areas.ts`):
 * agindo como PESSOA, o Jaa é um mensageiro (Conversas, Contatos, Entregas, [Agenda], Perfil); agindo como EMPRESA
 * ficam Conversas, Pedidos, Produtos, Logística e Perfil — as mesmas cinco áreas da Web.
 *
 * Não é filtro de permissão: a API autoriza cada chamada de qualquer forma.
 */
export default function LayoutAbas() {
  const { ativa } = useIdentidadeAtiva();
  const ehEmpresa = ativa?.tipo === "empresarial";
  // Identidade OFICIAL (ex.: Suporte): empresarial por baixo, mas só conversa — sem pedidos, produtos,
  // logística nem perfil editável (o servidor também recusa).
  const ehOficial = ativa?.tipo === "empresarial" && Boolean(ativa.oficial);
  // Navegação apenas: as rotas da agenda autorizam sozinhas.
  const { capacidades } = useContextoConta();
  const temAgenda = capacidades.some((capacidade) => capacidade.tipo === "agenda_profissional");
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
      <NativeTabs.Trigger name="pedidos" hidden={!ehEmpresa || ehOficial}>
        <NativeTabs.Trigger.Label>Pedidos</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="bag.fill" md="receipt_long" />
        {pedidosAguardando > 0 && <NativeTabs.Trigger.Badge>{pedidosAguardando > 99 ? "99+" : String(pedidosAguardando)}</NativeTabs.Trigger.Badge>}
      </NativeTabs.Trigger>

      {/* Catálogo da empresa: produtos, categorias, grupos de opções e programação semanal. */}
      <NativeTabs.Trigger name="produtos" hidden={!ehEmpresa || ehOficial}>
        <NativeTabs.Trigger.Label>Produtos</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="shippingbox.fill" md="inventory_2" />
      </NativeTabs.Trigger>

      {/* Rotas, entregadores/base/fila e zonas com automação: uma área só, com as subáreas dentro. */}
      <NativeTabs.Trigger name="logistica" hidden={!ehEmpresa || ehOficial}>
        <NativeTabs.Trigger.Label>Logística</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="map.fill" md="map" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="contatos" hidden={ehEmpresa}>
        <NativeTabs.Trigger.Label>Contatos</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.2.fill" md="group" />
      </NativeTabs.Trigger>

      {/* Área operacional do entregador (saída em andamento + localização): só da identidade pessoal. */}
      <NativeTabs.Trigger name="entrega" hidden={ehEmpresa}>
        <NativeTabs.Trigger.Label>Entregas</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="shippingbox.fill" md="local_shipping" />
      </NativeTabs.Trigger>

      {/*
        Agenda do profissional: só com a capacidade `agenda_profissional` do contexto da conta. Com ela, a
        pessoa chega a 5 abas (o limite da barra inferior); uma 6ª área pediria reorganizar (ex.: Entregas
        só com a capacidade de entregador, que já existe).
      */}
      <NativeTabs.Trigger name="agenda" hidden={ehEmpresa || !temAgenda}>
        <NativeTabs.Trigger.Label>Agenda</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="perfil" hidden={ehOficial}>
        <NativeTabs.Trigger.Label>Perfil</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.fill" md="person" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
