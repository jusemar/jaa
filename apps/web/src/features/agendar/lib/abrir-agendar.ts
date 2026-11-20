import type { ClienteDoAgendar, ProfissionalDoAgendar } from "./fluxo-agendar";

/*
 * "Agendar" pode ser tocado em qualquer lugar (cabeçalho da conversa, perfil); o FLUXO mora no app
 * (AppJaa), que continua montado quando o visitante entra ou cria a conta — assim o que ele escolheu
 * não se perde. Mesmo padrão do aviso de conta necessária: um evento da janela.
 */
const EVENTO = "jaa:abrir-agendar";

// `servicoId`: o serviço já escolhido (resultado de SERVIÇO na busca). Sem ele, o fluxo começa escolhendo.
type PedidoAgendar = { profissional: ProfissionalDoAgendar; servicoId: string | null };

export function abrirAgendar(profissional: ProfissionalDoAgendar, { servicoId = null }: { servicoId?: string | null } = {}): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<PedidoAgendar>(EVENTO, { detail: { profissional, servicoId } }));
}

export function ouvirAbrirAgendar(aoAbrir: (profissional: ProfissionalDoAgendar, servicoId: string | null) => void): () => void {
  const ouvinte = (evento: Event) => {
    if (!(evento instanceof CustomEvent) || !evento.detail) return;
    const pedido = evento.detail as PedidoAgendar;
    aoAbrir(pedido.profissional, pedido.servicoId);
  };
  window.addEventListener(EVENTO, ouvinte);
  return () => window.removeEventListener(EVENTO, ouvinte);
}

/*
 * O PROFISSIONAL agenda um cliente na própria Agenda: pela conversa (o cliente já vem escolhido) ou pela
 * área Agenda (`null`: o fluxo começa escolhendo o cliente). Também mora no AppJaa.
 */
const EVENTO_CLIENTE = "jaa:agendar-cliente";

export function abrirAgendarCliente(cliente: ClienteDoAgendar | null): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ cliente: ClienteDoAgendar | null }>(EVENTO_CLIENTE, { detail: { cliente } }));
}

export function ouvirAgendarCliente(aoAbrir: (cliente: ClienteDoAgendar | null) => void): () => void {
  const ouvinte = (evento: Event) => {
    if (evento instanceof CustomEvent && evento.detail) aoAbrir((evento.detail as { cliente: ClienteDoAgendar | null }).cliente);
  };
  window.addEventListener(EVENTO_CLIENTE, ouvinte);
  return () => window.removeEventListener(EVENTO_CLIENTE, ouvinte);
}

/* O profissional acabou de agendar alguém: telas abertas da própria Agenda se atualizam. */
const EVENTO_CRIADO = "jaa:agendamento-criado-pelo-profissional";

export function avisarAgendamentoCriado(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_CRIADO));
}

export function ouvirAgendamentoCriado(aoCriar: () => void): () => void {
  window.addEventListener(EVENTO_CRIADO, aoCriar);
  return () => window.removeEventListener(EVENTO_CRIADO, aoCriar);
}
