/*
 * Classes Tailwind repetidas das páginas de SOLUÇÕES (hoje, Compra Rápida). As cores ficam nas variáveis
 * declaradas no contêiner da página (`--ink`, `--paper`, `--lime`), como na referência visual aprovada.
 * Cada base deixa de fora o que as variações trocam (cor, tamanho, espaçamento entre letras): duas
 * classes da mesma propriedade no mesmo elemento não têm vencedor garantido.
 */
const fonteTitulo = "font-display font-[650] leading-[1.06]";
export const titulo = `${fonteTitulo} tracking-[-0.055em]`;
export const tituloFaixa = `${fonteTitulo} tracking-[-0.03em] text-[1.2rem]`;
export const tituloSecao = `${titulo} text-[clamp(1.65rem,2.6vw,2.35rem)]`;
export const rotuloBase = "font-sans font-bold leading-[1.5] uppercase tracking-[0.13em]";
export const rotulo = `${rotuloBase} text-[0.74rem]`;
export const texto = "leading-[1.65] max-w-[51ch]";
export const pilulaBase =
  "inline-flex items-center justify-center rounded-[30px] text-center font-[750] cursor-pointer hover:bg-[#295a47] disabled:cursor-default disabled:opacity-45";
export const pilulaEspaco = "px-[22px] py-[14px]";
export const pilula = `${pilulaBase} ${pilulaEspaco} bg-(--ink) text-white`;
// Duas colunas no desktop, uma até 760 px (o mesmo corte da referência).
export const duasColunas = "grid grid-cols-2 items-center gap-[clamp(24px,5vw,75px)] py-[clamp(40px,6vw,88px)] max-[760px]:grid-cols-1";
