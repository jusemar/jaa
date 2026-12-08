/*
 * ROLAGEM HORIZONTAL de uma fileira de produtos: o que a tela precisa saber a partir das medidas do
 * elemento (posição, largura visível e largura total). Puro, para ser testado sem navegador.
 */
export interface EstadoDaRolagem {
  // Há conteúdo fora da área visível? Sem isso, nenhuma seta nem indicador aparece.
  transborda: boolean;
  podeVoltar: boolean;
  podeAvancar: boolean;
  // Indicador: quanto da fileira está à vista (0–1) e onde a parte visível começa (0–1 do espaço livre).
  fracaoVisivel: number;
  posicao: number;
}

// Folga de 2 px: arredondamento de zoom e de subpixel não deixa uma seta acesa no fim da fileira.
const FOLGA = 2;

export function estadoDaRolagem(inicio: number, visivel: number, total: number): EstadoDaRolagem {
  const sobra = Math.max(0, total - visivel);
  const transborda = sobra > FOLGA;
  const posicaoAbsoluta = Math.min(Math.max(Math.abs(inicio), 0), sobra);
  return {
    transborda,
    podeVoltar: transborda && posicaoAbsoluta > FOLGA,
    podeAvancar: transborda && posicaoAbsoluta < sobra - FOLGA,
    fracaoVisivel: total > 0 ? Math.min(1, visivel / total) : 1,
    posicao: transborda ? posicaoAbsoluta / sobra : 0,
  };
}

// Arrasto com o mouse: só vira ARRASTO (e engole o clique) depois deste deslocamento.
export const LIMIAR_DE_ARRASTO_PX = 6;

export function passoDaSeta(visivel: number): number {
  return Math.max(120, Math.round(visivel * 0.8));
}
