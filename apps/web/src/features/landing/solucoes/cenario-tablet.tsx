import type { Ref } from "react";

const base = "/landing/marmitaria-";
const aposInicio = (segundos: number) => `relogio-tablet.begin+${segundos}s`;

const percursos = [
  { de: "45 370", ate: "150 346", inicio: 0.15, duracao: 2.8 },
  { de: "150 346", ate: "211 326", inicio: 3.55, duracao: 1.45 },
  { de: "211 326", ate: "355 327", inicio: 24.55, duracao: 2.3 },
  { de: "355 327", ate: "665 351", inicio: 28.25, duracao: 2.5 },
] as const;

function Passadas({ sentido, altura }: { sentido: number; altura: number }) {
  return percursos.map(({ inicio, duracao }, i) => (
    <animateTransform
      key={inicio}
      attributeName="transform"
      type="rotate"
      begin={aposInicio(inicio)}
      dur={duracao / (i === 1 ? 2 : 4) + "s"}
      repeatCount={i === 1 ? 2 : 4}
      values={`0 0 ${altura};${7 * sentido} 0 ${altura};0 0 ${altura};${-7 * sentido} 0 ${altura};0 0 ${altura}`}
    />
  ));
}

function ClienteDoTablet() {
  const poses = [
    {
      arquivo: "045-clientes.webp",
      visivel: 1,
      inicio: aposInicio(15.3),
      fim: aposInicio(27.9),
    },
    {
      arquivo: "045-tablet.webp",
      visivel: 0,
      inicio: aposInicio(5),
      fim: aposInicio(15.3),
    },
    {
      arquivo: "045-entrega.webp",
      visivel: 0,
      inicio: aposInicio(27.9),
      fim: undefined,
    },
  ];
  const corpo = { x: -47.5, y: -190, width: 95, height: 190 };
  return (
    <g data-cliente-tablet transform="translate(45 370)">
      {percursos.map(({ de, ate, inicio, duracao }) => (
        <animateTransform
          key={inicio}
          attributeName="transform"
          type="translate"
          from={de}
          to={ate}
          begin={aposInicio(inicio)}
          dur={duracao + "s"}
          fill="freeze"
          calcMode="spline"
          keySplines=".35 .04 .65 1"
        />
      ))}
      <ellipse rx="23" ry="4" fill="#59402b" opacity=".33" />
      <defs>
        <clipPath id="tablet-corpo">
          <rect x="-48" y="-191" width="96" height="129" />
        </clipPath>
        <clipPath id="tablet-perna-esquerda">
          <rect x="-48" y="-63" width="51" height="64" />
        </clipPath>
        <clipPath id="tablet-perna-direita">
          <rect x="3" y="-63" width="45" height="64" />
        </clipPath>
      </defs>
      {poses.map(({ arquivo, visivel, inicio, fim }) => (
        <g key={arquivo} opacity={visivel}>
          {visivel ? (
            <>
              <set
                attributeName="opacity"
                to="0"
                begin={aposInicio(5)}
                end={inicio}
              />
              <set attributeName="opacity" to="0" begin={fim} fill="freeze" />
            </>
          ) : (
            <set
              attributeName="opacity"
              to="1"
              begin={inicio}
              end={fim}
              fill={fim ? "remove" : "freeze"}
            />
          )}
          <image
            href={base + arquivo}
            {...corpo}
            clipPath="url(#tablet-corpo)"
          />
          {(["esquerda", "direita"] as const).map((lado, i) => (
            <g key={lado}>
              <Passadas sentido={i ? 1 : -1} altura={-61} />
              <image
                href={base + arquivo}
                {...corpo}
                clipPath={`url(#tablet-perna-${lado})`}
              />
            </g>
          ))}
        </g>
      ))}
    </g>
  );
}

export function CenarioTablet({
  etapa,
  relogio,
}: {
  etapa: number;
  relogio: Ref<SVGSVGElement>;
}) {
  const qr = etapa === 3 || etapa === 4;
  return (
    <svg
      ref={relogio}
      viewBox="0 0 600 400"
      className="block aspect-[3/2] w-full bg-[#e5ccb0]"
      role="img"
      aria-label="Na Marmitaria da Rua, um tablet fica preso à parede perto da janela de atendimento. O cliente monta o pedido, paga pelo celular e retira a marmita."
    >
      <set
        id="relogio-tablet"
        attributeName="opacity"
        to="1"
        begin="indefinite"
        dur=".01s"
      />
      <image href={base + "fachada.webp"} width="600" height="400" />
      <image
        href={base + "conferencia.webp"}
        x="257.8"
        y="125.4"
        width="269.5"
        height="96.5"
        preserveAspectRatio="none"
        opacity="0"
      >
        <set
          attributeName="opacity"
          to="1"
          begin={aposInicio(19.8)}
          end={aposInicio(24.3)}
        />
      </image>
      <image
        href={base + "chamada.webp"}
        x="257.8"
        y="125.4"
        width="269.5"
        height="96.5"
        preserveAspectRatio="none"
        opacity="0"
      >
        <set
          attributeName="opacity"
          to="1"
          begin={aposInicio(26.5)}
          end={aposInicio(27.9)}
        />
      </image>
      <g transform="translate(241 170)">
        <path d="M18 6h17v47H10v-7h8z" fill="#353c34" opacity=".68" />
        <rect
          x="4"
          y="3"
          width="49"
          height="36"
          rx="5"
          fill="#362e20"
          opacity=".25"
        />
        <rect
          width="48"
          height="34"
          rx="4"
          fill="#24332e"
          stroke="#5d7164"
          strokeWidth="1.5"
        />
        <rect x="3" y="3" width="42" height="28" rx="2" fill="#edf8ee" />
        <rect x="3" y="3" width="42" height="6" rx="1" fill="#247254" />
        {qr ? (
          <image
            href="/landing/qr-pix-exemplo.svg"
            x="14"
            y="10"
            width="21"
            height="21"
          />
        ) : (
          <>
            <rect x="7" y="12" width="11" height="10" rx="2" fill="#a97248" />
            <path
              d="M22 14h19m-19 5h14m-29 6h34"
              stroke="#92ad9b"
              strokeWidth="2"
            />
          </>
        )}
      </g>
      <ClienteDoTablet />
      {etapa === 1 && (
        <circle
          cx="241"
          cy="180"
          r="5"
          fill="none"
          stroke="#fffde0"
          strokeWidth="1.5"
        >
          <animate
            attributeName="r"
            values="3;9"
            begin={aposInicio(5)}
            dur=".65s"
            repeatCount="2"
          />
          <animate
            attributeName="opacity"
            values="1;0"
            begin={aposInicio(5)}
            dur=".65s"
            repeatCount="2"
          />
        </circle>
      )}
      {etapa === 4 && (
        <path
          d="M238 195l18-9"
          stroke="#fffde0"
          strokeWidth="2"
          strokeDasharray="3 3"
        />
      )}
      {etapa >= 5 && (
        <g transform="translate(469 185)">
          <path d="M13 26h9l3 8H9z" fill="#344740" />
          <rect width="38" height="27" rx="2" fill="#263a32" />
          <rect x="2" y="2" width="34" height="21" rx="1" fill="#ecf7e9" />
          <text
            x="19"
            y="16"
            textAnchor="middle"
            fontSize="9"
            fontWeight="bold"
            fill="#214637"
          >
            #0048
          </text>
        </g>
      )}
    </svg>
  );
}
