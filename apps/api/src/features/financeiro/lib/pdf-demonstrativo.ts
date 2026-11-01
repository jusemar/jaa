import { NOME_FORMA_ACERTO, NOME_TIPO_LANCAMENTO, formatarCentavos, rotuloDoEfeito, type DemonstrativoFinanceiro, type LancamentoFinanceiro } from "@jaa/contratos";

/*
 * O DEMONSTRATIVO EM PDF: reflete exatamente o que a tela mostra (recebe os mesmos objetos já calculados, não refaz
 * conta nenhuma). PDF de texto, gerado à mão para não trazer uma dependência só para isto: fonte Helvetica do próprio
 * formato, sem imagem, sem compressão. Latim-1 cobre o português; o que não couber vira "?".
 */

const LARGURA = 595;
const ALTURA = 842;
const MARGEM = 48;
const LINHAS_POR_PAGINA = 54;
const ALTURA_LINHA = 13;

type Linha = { texto: string; negrito?: boolean; tamanho?: number; recuo?: number };

const paraLatin1 = (texto: string) => [...texto.normalize("NFC")].map((letra) => ((letra.codePointAt(0) ?? 0) <= 0xff ? letra : "?")).join("");

const escapar = (texto: string) => paraLatin1(texto).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const dataBr = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}`;

const limitar = (texto: string, maximo = 88) => (texto.length > maximo ? `${texto.slice(0, maximo - 3)}...` : texto);

/** As linhas do documento, em ordem. Exportado: é o que os testes comparam com o demonstrativo da tela. */
export function linhasDoDemonstrativo(demonstrativo: DemonstrativoFinanceiro, lancamentos: readonly LancamentoFinanceiro[], totalNaoListado: number): Linha[] {
  const { totais } = demonstrativo;
  const valor = (rotulo: string, centavos: number) => ({ texto: `${rotulo}: ${formatarCentavos(centavos)}` });
  const linhas: Linha[] = [
    { texto: "Demonstrativo financeiro", negrito: true, tamanho: 16 },
    { texto: demonstrativo.titular, negrito: true },
    { texto: `Período: ${dataBr(demonstrativo.de)} a ${dataBr(demonstrativo.ate)}` },
    { texto: "Controle entre as partes. Nenhum valor foi movimentado pelo Jaaa." },
    { texto: "" },
    { texto: `Atendimentos concluídos: ${totais.atendimentos}` },
    valor("Valor bruto", totais.brutoCentavos),
    valor("Descontos", totais.descontosCentavos),
    valor("Comissão da empresa", totais.comissaoCentavos),
    valor("Líquido do profissional", totais.liquidoProfissionalCentavos),
    valor("A empresa recebeu dos clientes", totais.recebidoEmpresaCentavos),
    valor("O profissional recebeu dos clientes", totais.recebidoProfissionalCentavos),
    valor("Já acertado", totais.acertadoCentavos),
    valor("Ajustes e estornos", totais.ajustesCentavos),
    valor("A receber no período", totais.aReceberCentavos),
    valor("A pagar no período", totais.aPagarCentavos),
    valor("Saldo total hoje, a receber", totais.saldoTotal.aReceberCentavos),
    valor("Saldo total hoje, a pagar", totais.saldoTotal.aPagarCentavos),
    { texto: "" },
  ];
  if (demonstrativo.vinculos.length > 1) {
    linhas.push({ texto: "Por vínculo", negrito: true });
    for (const conta of demonstrativo.vinculos) {
      linhas.push({ texto: limitar(`${conta.outraParteNome}: a receber ${formatarCentavos(conta.totais.aReceberCentavos)}, a pagar ${formatarCentavos(conta.totais.aPagarCentavos)}`) });
    }
    linhas.push({ texto: "" });
  }
  linhas.push({ texto: "Lançamentos", negrito: true });
  if (lancamentos.length === 0) linhas.push({ texto: "Nenhum lançamento neste período." });
  for (const item of lancamentos) {
    linhas.push({ texto: limitar(`${dataBr(item.data)} ${NOME_TIPO_LANCAMENTO[item.tipo]} - ${item.outraParteNome}: ${rotuloDoEfeito(item.tipo, item.efeitoParaMimCentavos)} ${formatarCentavos(item.valorCentavos)}`) });
    if (item.atendimento) {
      const { clienteNome, brutoCentavos, descontoCentavos, cobradoCentavos, comissaoCentavos } = item.atendimento;
      linhas.push({ texto: limitar(`${clienteNome}: bruto ${formatarCentavos(brutoCentavos)}, desconto ${formatarCentavos(descontoCentavos)}, cobrado ${formatarCentavos(cobradoCentavos)}, comissão ${formatarCentavos(comissaoCentavos)}`), recuo: 12 });
    }
    if (item.forma) linhas.push({ texto: `Forma: ${NOME_FORMA_ACERTO[item.forma]}`, recuo: 12 });
    if (item.motivo) linhas.push({ texto: limitar(`Motivo: ${item.motivo}`), recuo: 12 });
    if (item.aceitoPor) linhas.push({ texto: `Com o aceite ${item.aceitoPor === "empresa" ? "da empresa" : "do profissional"}`, recuo: 12 });
    if (item.observacao) linhas.push({ texto: limitar(`Observação: ${item.observacao}`), recuo: 12 });
  }
  if (totalNaoListado > 0) linhas.push({ texto: `E mais ${totalNaoListado} lançamentos: use um período menor para listá-los.` });
  return linhas;
}

export function gerarPdfDemonstrativo(linhas: readonly Linha[]): Buffer {
  const paginas: Linha[][] = [];
  for (let indice = 0; indice < linhas.length; indice += LINHAS_POR_PAGINA) paginas.push(linhas.slice(indice, indice + LINHAS_POR_PAGINA));
  if (paginas.length === 0) paginas.push([]);

  // Objetos: 1 catálogo, 2 árvore de páginas, 3 e 4 fontes; depois, página + conteúdo de cada folha.
  const objetos: string[] = [];
  const idPagina = (indice: number) => 5 + indice * 2;
  objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objetos[2] = `<< /Type /Pages /Count ${paginas.length} /Kids [${paginas.map((_, indice) => `${idPagina(indice)} 0 R`).join(" ")}] >>`;
  objetos[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objetos[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  paginas.forEach((pagina, indice) => {
    let y = ALTURA - MARGEM;
    const comandos = pagina.map((linha) => {
      const comando = linha.texto ? `BT /${linha.negrito ? "F2" : "F1"} ${linha.tamanho ?? 10} Tf ${MARGEM + (linha.recuo ?? 0)} ${y} Td (${escapar(linha.texto)}) Tj ET` : "";
      y -= linha.tamanho ? ALTURA_LINHA + 6 : ALTURA_LINHA;
      return comando;
    });
    const fluxo = comandos.filter(Boolean).join("\n");
    objetos[idPagina(indice)] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LARGURA} ${ALTURA}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${idPagina(indice) + 1} 0 R >>`;
    objetos[idPagina(indice) + 1] = `<< /Length ${Buffer.byteLength(fluxo, "latin1")} >>\nstream\n${fluxo}\nendstream`;
  });

  let saida = "%PDF-1.4\n";
  const posicoes: number[] = [];
  for (let id = 1; id < objetos.length; id += 1) {
    posicoes[id] = Buffer.byteLength(saida, "latin1");
    saida += `${id} 0 obj\n${objetos[id]}\nendobj\n`;
  }
  const inicioXref = Buffer.byteLength(saida, "latin1");
  saida += `xref\n0 ${objetos.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objetos.length; id += 1) saida += `${String(posicoes[id]).padStart(10, "0")} 00000 n \n`;
  saida += `trailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`;
  return Buffer.from(saida, "latin1");
}
