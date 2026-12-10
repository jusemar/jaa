import type { Ref } from "react";
import { retiradas, type NumeroPedido } from "./roteiro-balcao";

const base = "/landing/marmitaria-";

function Balcao({
  pose,
}: {
  pose: "caixa" | "conferencia" | "chamada" | null;
}) {
  return (
    <>
      <image href={base + "fachada.webp"} width="600" height="400" />
      {pose && (
        <image
          href={base + pose + ".webp"}
          x="257.8125"
          y="125.390625"
          width="269.53125"
          height="96.484375"
          preserveAspectRatio="none"
        />
      )}
    </>
  );
}

export function FilaNaMaquininha() {
  return (
    <svg
      viewBox="0 88 600 273"
      role="img"
      aria-label="Dois clientes aguardam enquanto a atendente cobra uma marmita na maquininha."
      className="block w-full rounded-xl"
    >
      <Balcao pose="caixa" />
      {(
        [
          ["047", 45, 143, 174],
          ["046", 143, 146, 189],
          ["045", 296, 139, 193],
        ] as const
      ).map(([id, x, y, h]) => (
        <image
          key={id}
          href={base + id + "-antes.webp"}
          x={x}
          y={y}
          width={h / 2}
          height={h}
        />
      ))}
    </svg>
  );
}

function Placa({ lendo }: { lendo: boolean }) {
  return (
    <g transform="translate(276 180) rotate(-2)">
      <path d="M0 38 3 0h30l9 38z" fill="#825734" />
      <rect width="34" height="38" rx="2" fill="#fff6df" stroke="#ad8258" />
      <image href="/landing/qr-demo.svg" x="2" y="2" width="30" height="30" />
      <text
        x="17"
        y="36"
        textAnchor="middle"
        fontSize="4.6"
        fill="#254838"
        fontWeight="bold"
      >
        PEÇA AQUI
      </text>
      {lendo && (
        <rect x="2" y="8" width="30" height="2" fill="#14946b">
          <animate
            attributeName="y"
            values="7;27;7"
            dur="1.8s"
            repeatCount="2"
          />
        </rect>
      )}
    </g>
  );
}

type ClienteProps = {
  id: NumeroPedido;
  x: number;
  y: number;
  altura: number;
  janela: number;
  cena: string;
};

function Passadas({
  inicio,
  duracao,
  sentido,
  passos,
}: {
  inicio: number;
  duracao: number;
  sentido: number;
  passos: number;
}) {
  const angulo = 7 * sentido;
  return (
    <animateTransform
      attributeName="transform"
      type="rotate"
      begin={inicio + "s"}
      dur={duracao / passos + "s"}
      values={`0;${angulo};0;${-angulo};0`}
      repeatCount={passos}
    />
  );
}

function Deslocamento({
  inicio,
  duracao,
  de,
  ate,
}: {
  inicio: number;
  duracao: number;
  de: string;
  ate: string;
}) {
  return (
    <animateTransform
      attributeName="transform"
      type="translate"
      begin={inicio + "s"}
      dur={duracao + "s"}
      from={de}
      to={ate}
      calcMode="spline"
      keySplines=".35 .05 .65 1"
      fill="freeze"
    />
  );
}

function ClienteRetira({ id, x, y, altura, janela, cena }: ClienteProps) {
  const { chamado, chegada, entrega, saida, fim } = retiradas[id];
  const aproximar = chamado + 0.32;
  const passoInicial = id === "045" ? 0.05 : id === "047" ? 0.45 : 0.65;
  const corpo = {
    x: -altura / 4,
    y: -altura,
    width: altura / 2,
    height: altura,
  };
  const joelho = -altura * 0.32;
  const marca = "cliente-" + id;
  const origem = `${x} ${y}`;
  const destino = `${janela} ${y - 12}`;
  return (
    <g data-cliente={id} transform={`translate(${x - 23} ${y + 3})`}>
      <Deslocamento
        inicio={passoInicial}
        duracao={1.15}
        de={`${x - 23} ${y + 3}`}
        ate={origem}
      />
      <Deslocamento
        inicio={aproximar}
        duracao={chegada - aproximar}
        de={origem}
        ate={destino}
      />
      <Deslocamento
        inicio={saida}
        duracao={fim - saida}
        de={destino}
        ate={`675 ${y + 5}`}
      />
      <ellipse cx="3" cy="-2" rx="21" ry="4" fill="#644730" opacity=".32" />
      <defs>
        <clipPath id={marca + "-tronco"}>
          <rect
            x={-altura / 4}
            y={-altura}
            width={altura / 2}
            height={altura + joelho + 1}
          />
        </clipPath>
        {[-1, 1].map((lado) => (
          <clipPath key={lado} id={marca + "-perna" + lado}>
            <rect
              x={lado < 0 ? -altura / 4 : 0}
              y={joelho}
              width={altura / 4}
              height={-joelho + 1}
            />
          </clipPath>
        ))}
      </defs>
      {(["clientes", "entrega"] as const).map((pose, i) => {
        const imagem = base + id + "-" + pose + ".webp";
        return (
          <g key={pose} data-pose={pose} opacity={1 - i}>
            <animate
              attributeName="opacity"
              from={1 - i}
              to={i}
              begin={entrega + "s"}
              dur=".15s"
              fill="freeze"
            />
            <animateTransform
              attributeName="transform"
              type="rotate"
              begin={chamado + "s"}
              dur=".32s"
              values="0;-2;0"
            />
            {[-1, 1].map((lado) => (
              <g key={lado} transform={`translate(0 ${joelho})`}>
                <g>
                  {pose === "clientes" ? (
                    <>
                      <Passadas
                        inicio={passoInicial}
                        duracao={1.15}
                        sentido={lado}
                        passos={2}
                      />
                      <Passadas
                        inicio={aproximar}
                        duracao={chegada - aproximar}
                        sentido={lado}
                        passos={3}
                      />
                    </>
                  ) : (
                    <Passadas
                      inicio={saida}
                      duracao={fim - saida}
                      sentido={lado}
                      passos={4}
                    />
                  )}
                  <g transform={`translate(0 ${-joelho})`}>
                    <image
                      href={imagem}
                      {...corpo}
                      clipPath={`url(#${marca}-perna${lado})`}
                    />
                  </g>
                </g>
              </g>
            ))}
            <image
              href={imagem}
              {...corpo}
              clipPath={`url(#${marca}-tronco)`}
            />
          </g>
        );
      })}
      <g opacity="0" transform={`translate(17 ${-altura * 0.65})`}>
        <set
          attributeName="opacity"
          to="1"
          begin={chegada + "s"}
          end={entrega + "s"}
        />
        <rect width="39" height="23" rx="4" fill="#143c30" stroke="#f3f9e8" />
        <text
          x="19.5"
          y="16"
          textAnchor="middle"
          fontSize="13"
          fill="white"
          fontWeight="bold"
        >
          #{id}
        </text>
      </g>
      {id !== "046" &&
        (cena === "acesso" || cena === "cardapio" || cena === "pix") && (
          <g transform={`translate(16 ${-altura * 0.68})`}>
            <path
              d="M0 0 8-16h12"
              fill="none"
              stroke="#fffbea"
              strokeWidth="1.8"
            />
            <circle r="2.5" fill="#c4f791" />
            <rect x="16" y="-29" width="70" height="22" rx="4" fill="#163e32" />
            <text
              x="50"
              y="-14"
              textAnchor="middle"
              fontSize="12"
              fill="white"
              fontWeight="bold"
            >
              {cena === "pix"
                ? "Pix"
                : cena === "cardapio"
                  ? "Cardápio"
                  : id === "045"
                    ? "QR do balcão"
                    : "Jaaa Web"}
            </text>
          </g>
        )}
    </g>
  );
}

export function CenarioMarmitaria({
  cena,
  relogio,
  retirada,
}: {
  cena: string;
  retirada?: NumeroPedido;
  relogio: Ref<SVGSVGElement>;
}) {
  const monitor =
    cena === "conferencia" ||
    cena === "conferencia46" ||
    cena === "liberado" ||
    cena === "encerramento";
  return (
    <svg
      ref={relogio}
      viewBox="0 0 600 400"
      role="img"
      aria-label="Marmitaria com QR Code sobre o balcão. Os clientes pedem pelo celular e os chamados chegam à janela, recebem a marmita e saem."
      className="block aspect-[3/2] w-full bg-[#e6ccb0]"
    >
      <g>
        <animateTransform
          attributeName="transform"
          type="scale"
          values="1;1.045;1.045;1"
          keyTimes="0;.5;.7;1"
          dur="5s"
          fill="freeze"
        />
        <Balcao pose={monitor ? "conferencia" : null} />
        <image
          href={base + "chamada.webp"}
          x="257.8125"
          y="125.390625"
          width="269.53125"
          height="96.484375"
          preserveAspectRatio="none"
          opacity="0"
        >
          {Object.entries(retiradas).map(([numero, tempo]) => (
            <set
              key={numero}
              attributeName="opacity"
              to="1"
              begin={tempo.chegada + "s"}
              end={tempo.entrega + "s"}
            />
          ))}
        </image>
        <Placa lendo={cena === "acesso"} />
        <ClienteRetira
          cena={cena}
          id="047"
          x={91}
          y={325}
          altura={173}
          janela={360}
        />
        <ClienteRetira
          cena={cena}
          id="046"
          x={150}
          y={352}
          altura={190}
          janela={356}
        />
        <ClienteRetira
          cena={cena}
          id="045"
          x={248}
          y={341}
          altura={191}
          janela={354}
        />
        {cena === "acesso" && (
          <g fill="none" stroke="#eaf9dd" strokeWidth="2">
            <path d="m269 205 11-8" strokeDasharray="2 2" />
            <path d="M274 186v-8h9m20 0h9v8m0 21v8h-9m-20 0h-9v-8" />
          </g>
        )}
        {(monitor || retirada) && (
          <g transform="translate(467 185)">
            <path d="M13 26h9l3 8H9z" fill="#344740" />
            <rect width="38" height="27" rx="2" fill="#253a34" />
            <rect x="2" y="2" width="34" height="21" rx="1" fill="#eff8eb" />
            {retirada ? (
              <text
                x="18"
                y="16"
                fontSize="11"
                textAnchor="middle"
                fill="#214637"
                fontWeight="bold"
              >
                #{retirada}
              </text>
            ) : (
              [6, 11, 16].map((y) => (
                <path
                  key={y}
                  d={`M6 ${y}h11m7 0h6`}
                  stroke="#578d74"
                  strokeWidth="2"
                />
              ))
            )}
          </g>
        )}
      </g>
    </svg>
  );
}
