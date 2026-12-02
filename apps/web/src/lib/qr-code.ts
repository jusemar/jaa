import { toQR } from "toqr";

/*
 * QR CODE gerado no próprio navegador (biblioteca `toqr`, sem serviço externo): o conteúdo nunca sai do
 * aparelho para ser desenhado. Usado pelos DOIS QR Codes do Jaa, que não se confundem:
 * - o PERMANENTE do estabelecimento, que abre o link público (`/@usuario`);
 * - o do PIX de cada pedido, desenhado a partir do Pix Copia e Cola que o módulo de Pix direto devolve.
 */

// Margem branca de 4 módulos em volta: o mínimo que os leitores esperam.
const MARGEM = 4;

export interface MatrizQr {
  tamanho: number;
  escuro: (x: number, y: number) => boolean;
}

export function matrizDoQr(conteudo: string): MatrizQr {
  const modulos = toQR(conteudo);
  const tamanho = Math.round(Math.sqrt(modulos.length));
  return { tamanho, escuro: (x, y) => modulos[y * tamanho + x] === 1 };
}

// Um único caminho com um quadradinho por módulo escuro: SVG pequeno e nítido em qualquer escala.
export function caminhoSvgDoQr({ tamanho, escuro }: MatrizQr): string {
  const partes: string[] = [];
  for (let y = 0; y < tamanho; y++) for (let x = 0; x < tamanho; x++) if (escuro(x, y)) partes.push(`M${x + MARGEM} ${y + MARGEM}h1v1h-1z`);
  return partes.join("");
}

export function ladoDoQr(matriz: MatrizQr): number {
  return matriz.tamanho + MARGEM * 2;
}

/** SVG completo (fundo branco), para baixar e imprimir. */
export function svgDoQr(conteudo: string): string {
  const matriz = matrizDoQr(conteudo);
  const lado = ladoDoQr(matriz);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges"><rect width="${lado}" height="${lado}" fill="#fff"/><path d="${caminhoSvgDoQr(matriz)}" fill="#000"/></svg>`;
}
