import type { ReactNode, SVGProps } from "react";

/*
 * ÍCONES DO JAA — um único conjunto, desenhado com as mesmas regras (seção 17 do CLAUDE.md), em vez
 * de SVGs soltos com traços e tamanhos diferentes espalhados pelos componentes:
 *
 * - grade de 24×24 e traço 2, o mesmo peso visual da referência de UI/UX aprovada;
 * - `currentColor`: a cor vem do texto ao redor, então os tokens continuam mandando;
 * - `aria-hidden` por padrão: ícone é decoração. Quem precisa de significado põe texto ao lado ou
 *   `aria-label` no botão — nunca um ícone sozinho carregando a informação.
 *
 * Sem biblioteca de ícones: o conjunto usado é pequeno e previsível, e uma dependência a mais para
 * duas dezenas de desenhos não se justifica (seção 27).
 */

type PropsIcone = Omit<SVGProps<SVGSVGElement>, "children" | "viewBox"> & { titulo?: string };

function Icone({ titulo, className = "h-4 w-4", children, ...resto }: PropsIcone & { children: ReactNode }) {
  return (
    <svg
      {...resto}
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(titulo ? { role: "img" } : { "aria-hidden": true })}
    >
      {titulo && <title>{titulo}</title>}
      {children}
    </svg>
  );
}

export const IconeBusca = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Icone>
);

export const IconeConversa = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.9 8.9 0 0 1-3.9-.9L3 20.5l1.5-4.6A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z" />
  </Icone>
);

export const IconeSacola = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 8h12l-1 12H7L6 8Z" />
    <path d="M9 8V6a3 3 0 0 1 6 0v2" />
  </Icone>
);

export const IconeCesta = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M3 9h18l-1.8 10.2A2 2 0 0 1 17.2 21H6.8a2 2 0 0 1-2-1.8L3 9Z" />
    <path d="m8 9 3-6M16 9l-3-6M9.5 13.5v3M14.5 13.5v3" />
  </Icone>
);

export const IconeLoja = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M4 4h16l1.2 4.6A3 3 0 0 1 18.3 12 3 3 0 0 1 12 11a3 3 0 0 1-6.3 1 3 3 0 0 1-2.9-3.4L4 4Z" />
    <path d="M5 12v8h14v-8M10 20v-5h4v5" />
  </Icone>
);

export const IconePedidos = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
    <path d="M9.5 8h5M9.5 12h5" />
  </Icone>
);

export const IconeCaixa = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="m12 3 8 4v10l-8 4-8-4V7l8-4Z" />
    <path d="m4 7 8 4 8-4M12 11v10" />
  </Icone>
);

export const IconeMapa = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="m9 4-6 3v13l6-3 6 3 6-3V4l-6 3-6-3Z" />
    <path d="M9 4v13M15 7v13" />
  </Icone>
);

export const IconeEntrega = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M3 16V7h10v9M13 10h4l3 3.5V16" />
    <circle cx="7" cy="18" r="2" />
    <circle cx="17" cy="18" r="2" />
  </Icone>
);

// ENTREGADOR (moto): o mesmo papel do ícone "entregador" do app — é quem aparece no mapa do cliente.
export const IconeMoto = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="5.5" cy="17" r="3" />
    <circle cx="18.5" cy="17" r="3" />
    <path d="M8.5 17h5l2.5-6h-3.5M16 11l2.5 6M13.5 8H16l1 3M5.5 17l3-5h4" />
  </Icone>
);

// CLIENTE (destino da entrega): pessoa dentro do marcador de local.
export const IconeCliente = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
    <circle cx="12" cy="8.6" r="1.9" />
    <path d="M8.9 13.2a3.3 3.3 0 0 1 6.2 0" />
  </Icone>
);

export const IconePessoas = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 20a6.5 6.5 0 0 0-2.2-4.9" />
  </Icone>
);

export const IconePerfil = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="10" r="3.2" />
    <path d="M6.2 19a6.2 6.2 0 0 1 11.6 0" />
  </Icone>
);

export const IconeMais = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M12 5v14M5 12h14" />
  </Icone>
);

export const IconeMenos = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M5 12h14" />
  </Icone>
);

export const IconeLixeira = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M4 7h16M10 7V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2" />
    <path d="M6 7l1 13h10l1-13" />
    <path d="M10.5 11v5M13.5 11v5" />
  </Icone>
);

export const IconeImagem = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="8.5" cy="10" r="1.5" />
    <path d="m4 17 4.5-4.2a2 2 0 0 1 2.7 0L16 17M15 13.6l1.3-1.1a2 2 0 0 1 2.6 0L21 14.2" />
  </Icone>
);

export const IconeVideo = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="2.5" y="6" width="13" height="12" rx="2.5" />
    <path d="m15.5 11.5 5-3v7l-5-3z" />
  </Icone>
);

export const IconeMicrofone = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
  </Icone>
);

// Controles do player e da gravação de áudio.
export const IconeTocar = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
  </Icone>
);

export const IconePausar = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M8.5 5.5v13M15.5 5.5v13" />
  </Icone>
);

export const IconeParar = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" />
  </Icone>
);

export const IconeAnexo = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M20 11.5 12.2 19a4.6 4.6 0 0 1-6.5-6.5l7.6-7.6a3 3 0 0 1 4.3 4.3l-7.6 7.6a1.5 1.5 0 0 1-2.1-2.1l7-7" />
  </Icone>
);

export const IconeEnviar = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 9.8 21 3Z" />
  </Icone>
);

export const IconeCheck = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icone>
);

export const IconeCheckDuplo = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="m2 12.5 4 4L14 8M10.5 15.5l1.5 1.5L22 7" />
  </Icone>
);

export const IconeSeta = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M4 12h15M13 6l6 6-6 6" />
  </Icone>
);

export const IconeVoltar = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M20 12H5M11 6l-6 6 6 6" />
  </Icone>
);

export const IconeFechar = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icone>
);

export const IconeSetaBaixo = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="m6 9 6 6 6-6" />
  </Icone>
);

// Responder (seta que volta), editar (lápis) e painel lateral (recolher/abrir a lista).
export const IconeResponder = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 6 6v4" />
  </Icone>
);

export const IconeCopiar = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Icone>
);

export const IconeLapis = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Icone>
);

export const IconePainelLateral = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
  </Icone>
);

export const IconeMenu = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="12" cy="5" r="1.2" />
    <circle cx="12" cy="12" r="1.2" />
    <circle cx="12" cy="19" r="1.2" />
  </Icone>
);

export const IconeLocal = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
    <circle cx="12" cy="10" r="2.6" />
  </Icone>
);

export const IconeRelogio = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5.2l3.2 2" />
  </Icone>
);

export const IconeDinheiro = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="2.5" y="6.5" width="19" height="11" rx="2" />
    <circle cx="12" cy="12" r="2.6" />
    <path d="M6 12h.01M18 12h.01" />
  </Icone>
);

export const IconeCartao = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
    <path d="M2.5 10h19M6.5 14.5h3.5" />
  </Icone>
);

export const IconeOlho = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.75" />
  </Icone>
);

// Olho riscado: senha visível (o toque seguinte oculta). Mesma geometria do IconeOlho.
export const IconeOlhoRiscado = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M10.4 5.6A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.6 16.6 0 0 1-2.4 3.2" />
    <path d="M6.6 6.9C4 8.6 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.9-1.4" />
    <path d="M10.1 10.1a2.75 2.75 0 0 0 3.8 3.8" />
    <path d="m3 3 18 18" />
  </Icone>
);

export const IconeAjuda = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01" />
  </Icone>
);

export const IconeSino = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" />
    <path d="M10.3 20a2 2 0 0 0 3.4 0" />
  </Icone>
);

/* Categorias da vitrine (Compra Rápida): comida e bebida, no mesmo traço do conjunto. */
export const IconePrato = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M4 15a8 8 0 0 1 16 0" />
    <path d="M2.5 18.5h19M12 7V5.5M10.5 5.5h3" />
  </Icone>
);

export const IconeCopo = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 8h12l-1.4 12.2a1.5 1.5 0 0 1-1.5 1.3H8.9a1.5 1.5 0 0 1-1.5-1.3Z" />
    <path d="M6.6 13h10.8M13 8l2-5.5h3" />
  </Icone>
);

export const IconePizza = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M12 21.5 3.2 6.8a14.5 14.5 0 0 1 17.6 0Z" />
    <path d="M4.9 9.6a11 11 0 0 1 14.2 0" />
    <circle cx="10" cy="12" r="1" />
    <circle cx="13.5" cy="15.5" r="1" />
    <circle cx="14" cy="11" r="1" />
  </Icone>
);

export const IconeSorvete = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M7 11h10l-5 11Z" />
    <path d="M7.2 11a5 5 0 1 1 9.6 0" />
  </Icone>
);

export const IconeTigela = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M3 11h18a9 9 0 0 1-18 0Z" />
    <path d="M9 20.5h6M9 8.5a2 2 0 0 1 3-1.7 2 2 0 0 1 3 1.7" />
  </Icone>
);

export const IconeMilkshake = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M7 9h10l-1.5 12.5h-7Z" />
    <path d="M6 9a6 4 0 0 1 12 0M12 5V2.5l3-1" />
  </Icone>
);

export const IconeLanche = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M4 10a8 6 0 0 1 16 0Z" />
    <path d="M3 13.5h18M4.5 17h15a0 0 0 0 1 0 0 3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3Z" />
  </Icone>
);

export const IconeDoce = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 12h12l-1.5 9h-9Z" />
    <path d="M5.5 12a6.5 6.5 0 0 1 13 0M12 5.5V3" />
  </Icone>
);

export const IconeCalendario = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" />
  </Icone>
);

export const IconeCamadas = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="m12 3.5 9 4.5-9 4.5L3 8l9-4.5Z" />
    <path d="m3 12 9 4.5 9-4.5M3 16l9 4.5 9-4.5" />
  </Icone>
);

export const IconeDocumento = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" />
    <path d="M14 3v5h5M9 13h6M9 17h6" />
  </Icone>
);

export const IconeInformacao = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5M12 7.5h.01" />
  </Icone>
);

export const IconeGrade = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
  </Icone>
);

export const IconeEtiqueta = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M3.5 12.2V5a1.5 1.5 0 0 1 1.5-1.5h7.2a1.5 1.5 0 0 1 1.06.44l6.8 6.8a1.5 1.5 0 0 1 0 2.12l-7.2 7.2a1.5 1.5 0 0 1-2.12 0l-6.8-6.8a1.5 1.5 0 0 1-.44-1.06Z" />
    <path d="M8 8h.01" />
  </Icone>
);

// Maleta: a área Profissional (o que a pessoa oferece como profissional).
export const IconeMaleta = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7" />
    <path d="M3 12.5h18" />
  </Icone>
);

// Prédio (building-2): o que é DA EMPRESA num número, como a comissão no financeiro.
export const IconeEmpresa = (props: PropsIcone) => (
  <Icone {...props}>
    <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
    <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
    <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
    <path d="M10 6h4M10 10h4M10 14h4M10 18h4" />
  </Icone>
);

// Tesoura: serviço de cabelo e barba no "O que vamos fazer hoje?".
export const IconeTesoura = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12" />
  </Icone>
);

// Configurações da empresa (engrenagem).
export const IconeEngrenagem = (props: PropsIcone) => (
  <Icone {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </Icone>
);

// QR Code do balcão (o desenho de sempre: três cantos e módulos).
export const IconeQrCode = (props: PropsIcone) => (
  <Icone {...props}>
    <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" />
    <rect x="14" y="3.5" width="6.5" height="6.5" rx="1" />
    <rect x="3.5" y="14" width="6.5" height="6.5" rx="1" />
    <path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 18.5v2M18.5 14h2" />
  </Icone>
);
