import {
  MOTIVO_PADRAO_AJUSTE,
  divisaoDepoisDoAjuste,
  ehAjusteDeRemuneracao,
  sinalDoAjusteNoExtrato,
  tituloDoAjusteNoExtrato,
  NOME_FORMA_ACERTO,
  NOME_FORMA_PAGAMENTO_CLIENTE,
  dataLocalDoInstante,
  formatarCentavos,
  horarioLocal,
  type DemonstrativoFinanceiro,
  type LadoFinanceiro,
  type LancamentoFinanceiro,
  type TotaisFinanceiros,
} from "@jaa/contratos";

/*
 * O DEMONSTRATIVO EM PDF: reflete exatamente o que a tela mostra (recebe os mesmos objetos já calculados, não refaz
 * conta nenhuma) e fala a mesma língua do extrato (recebido, pago, ganho apurado, ajuste). Gerado à mão para não
 * trazer uma dependência só para isto: fontes Helvetica do próprio formato, retângulos e filetes vetoriais, sem
 * imagem nem compressão. WinAnsi cobre o português; o que não couber vira "?".
 */

const LARGURA = 595;
const ALTURA = 842;
const MARGEM = 40;
const CONTEUDO = LARGURA - MARGEM * 2;
const LIMITE_INFERIOR = 64;

type Cor = readonly [number, number, number];
const COR = {
  tinta: [0.17, 0.2, 0.22],
  suave: [0.42, 0.47, 0.5],
  borda: [0.886, 0.906, 0.918],
  fundo: [0.957, 0.965, 0.969],
  marca: [0.12, 0.62, 0.48],
  marcaForte: [0.176, 0.416, 0.31],
  marcaSuave: [0.91, 0.96, 0.89],
  perigo: [0.75, 0.16, 0.16],
  aviso: [0.54, 0.42, 0],
  avisoSuave: [1, 0.965, 0.86],
} satisfies Record<string, Cor>;

type Fonte = "normal" | "negrito" | "italico";
const NOME_FONTE: Record<Fonte, string> = { normal: "F1", negrito: "F2", italico: "F3" };

/* ---------- Texto: WinAnsi e larguras da Helvetica (para alinhar à direita e cortar sem estourar) ---------- */

const LARGURAS_NORMAL =
  "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584"
    .split(" ")
    .map(Number);
const LARGURAS_NEGRITO =
  "278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584"
    .split(" ")
    .map(Number);

// Pontuação tipográfica que o WinAnsi tem fora do latim-1 (o sinal de menos vira o travessão curto).
const WIN_ANSI: Record<string, { byte: number; largura: number }> = {
  "–": { byte: 0x96, largura: 556 },
  "−": { byte: 0x96, largura: 556 },
  "—": { byte: 0x97, largura: 1000 },
  "•": { byte: 0x95, largura: 350 },
  "…": { byte: 0x85, largura: 1000 },
  "‘": { byte: 0x91, largura: 222 },
  "’": { byte: 0x92, largura: 222 },
  "“": { byte: 0x93, largura: 333 },
  "”": { byte: 0x94, largura: 333 },
};

const paraWinAnsi = (texto: string) =>
  [...texto.normalize("NFC")]
    .map((letra) => {
      const especial = WIN_ANSI[letra];
      if (especial) return String.fromCharCode(especial.byte);
      return (letra.codePointAt(0) ?? 0) <= 0xff ? letra : "?";
    })
    .join("");

function larguraDaLetra(letra: string, fonte: Fonte): number {
  const tabela = fonte === "negrito" ? LARGURAS_NEGRITO : LARGURAS_NORMAL;
  const especial = WIN_ANSI[letra];
  if (especial) return especial.largura;
  const codigo = letra.codePointAt(0) ?? 0;
  if (codigo >= 32 && codigo <= 126) return tabela[codigo - 32] ?? 556;
  // Letra acentuada: a largura da letra base (é assim nas métricas da Helvetica).
  const base = letra.normalize("NFD")[0] ?? "";
  const codigoBase = base.codePointAt(0) ?? 0;
  if (base !== letra && codigoBase >= 32 && codigoBase <= 126) return tabela[codigoBase - 32] ?? 556;
  return 556;
}

export function larguraDoTexto(texto: string, fonte: Fonte, tamanho: number, espacamento = 0): number {
  const letras = [...texto.normalize("NFC")];
  return (letras.reduce((soma, letra) => soma + larguraDaLetra(letra, fonte), 0) * tamanho) / 1000 + espacamento * letras.length;
}

/** Corta com reticências para caber na largura. */
export function caber(texto: string, fonte: Fonte, tamanho: number, largura: number): string {
  if (larguraDoTexto(texto, fonte, tamanho) <= largura) return texto;
  let letras = [...texto];
  while (letras.length > 0 && larguraDoTexto(`${letras.join("").trimEnd()}…`, fonte, tamanho) > largura) letras = letras.slice(0, -1);
  return `${letras.join("").trimEnd()}…`;
}

const escapar = (texto: string) => paraWinAnsi(texto).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const num = (valor: number) => (Number.isInteger(valor) ? String(valor) : valor.toFixed(2));
const cor = ([r, g, b]: Cor) => `${num(r)} ${num(g)} ${num(b)}`;

/* ---------- Páginas ---------- */

interface Desenho {
  texto(x: number, y: number, conteudo: string, opcoes?: { fonte?: Fonte; tamanho?: number; cor?: Cor; alinhar?: "esquerda" | "direita"; espacamento?: number }): void;
  retangulo(x: number, y: number, largura: number, altura: number, preenchimento: Cor): void;
  filete(x1: number, y1: number, x2: number, y2: number, traco?: Cor, espessura?: number): void;
}

function novaFolha(): { comandos: string[]; desenho: Desenho } {
  const comandos: string[] = [];
  return {
    comandos,
    desenho: {
      texto(x, y, conteudo, { fonte = "normal", tamanho = 10, cor: preenchimento = COR.tinta, alinhar = "esquerda", espacamento = 0 } = {}) {
        if (!conteudo) return;
        const inicio = alinhar === "direita" ? x - larguraDoTexto(conteudo, fonte, tamanho, espacamento) : x;
        comandos.push(`${cor(preenchimento)} rg BT /${NOME_FONTE[fonte]} ${num(tamanho)} Tf ${num(espacamento)} Tc ${num(inicio)} ${num(y)} Td (${escapar(conteudo)}) Tj ET`);
      },
      retangulo(x, y, largura, altura, preenchimento) {
        comandos.push(`${cor(preenchimento)} rg ${num(x)} ${num(y)} ${num(largura)} ${num(altura)} re f`);
      },
      filete(x1, y1, x2, y2, traco = COR.borda, espessura = 0.6) {
        comandos.push(`${cor(traco)} RG ${num(espessura)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
      },
    },
  };
}

/** Monta o arquivo PDF a partir do conteúdo de cada página (exportado para os testes de estrutura). */
export function montarPdf(paginas: readonly string[][]): Buffer {
  const folhas = paginas.length > 0 ? paginas : [[]];
  // Objetos: 1 catálogo, 2 árvore de páginas, 3 a 5 fontes; depois, página + conteúdo de cada folha.
  const objetos: string[] = [];
  const idPagina = (indice: number) => 6 + indice * 2;
  objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objetos[2] = `<< /Type /Pages /Count ${folhas.length} /Kids [${folhas.map((_, indice) => `${idPagina(indice)} 0 R`).join(" ")}] >>`;
  objetos[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objetos[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objetos[5] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>";
  folhas.forEach((comandos, indice) => {
    const fluxo = comandos.join("\n");
    objetos[idPagina(indice)] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LARGURA} ${ALTURA}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${idPagina(indice) + 1} 0 R >>`;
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

/* ---------- O que cada lançamento diz (a mesma leitura do extrato da tela) ---------- */

const dataBr = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}`;
const dataHora = (instante: string, fuso: string) => {
  const data = new Date(instante);
  return `${dataBr(dataLocalDoInstante(data, fuso))} ${horarioLocal(data, fuso).hora}`;
};

type TipoLinha = "recebido" | "pago" | "ganho" | "ajuste";
const ROTULO_TIPO: Record<TipoLinha, string> = { recebido: "Recebido", pago: "Pago", ganho: "Ganho apurado", ajuste: "Ajuste" };
const COR_TIPO: Record<TipoLinha, Cor> = { recebido: COR.marcaForte, pago: COR.perigo, ganho: COR.suave, ajuste: COR.tinta };

export interface LinhaDoPdf {
  quando: string;
  titulo: string;
  detalhe: string;
  tipo: TipoLinha;
  rotuloTipo: string;
  valor: string;
}

export function linhaDoPdf(item: LancamentoFinanceiro, meuLado: LadoFinanceiro, fuso: string): LinhaDoPdf {
  const real = (centavos: number) => formatarCentavos(Math.abs(centavos));
  const ajustado = item.estornadoCentavos > 0 ? ` · ajustado depois em ${real(item.estornadoCentavos)}` : "";
  switch (item.tipo) {
    case "atendimento": {
      const atendimento = item.atendimento;
      const servicos = atendimento ? atendimento.itens.map((servico) => servico.nome).join(" + ") : "Atendimento";
      const quando = dataHora(atendimento?.concluidoEm ?? item.em, fuso);
      if (atendimento && atendimento.recebedor === meuLado) {
        const forma = atendimento.formaPagamento ? NOME_FORMA_PAGAMENTO_CLIENTE[atendimento.formaPagamento] : "Forma não informada";
        const divisao = meuLado === "empresa" ? `comissão ${real(atendimento.comissaoCentavos)} · ${atendimento.profissionalNome} ${real(atendimento.profissionalCentavos)}` : `comissão da empresa ${real(atendimento.comissaoCentavos)}`;
        return { quando, titulo: servicos, detalhe: `${atendimento.clienteNome} · ${forma} · ${divisao}${ajustado}`, tipo: "recebido", rotuloTipo: ROTULO_TIPO.recebido, valor: `+ ${real(atendimento.cobradoCentavos)}` };
      }
      const servico = atendimento ? ` · serviço ${real(atendimento.cobradoCentavos)}` : "";
      return {
        quando,
        titulo: servicos,
        detalhe: `${item.outraParteNome}${atendimento ? ` · ${atendimento.clienteNome}` : ""}${servico}${ajustado}`,
        tipo: "ganho",
        rotuloTipo: meuLado === "empresa" ? "Comissão apurada" : ROTULO_TIPO.ganho,
        valor: real(Math.max(0, item.efeitoParaMimCentavos)),
      };
    }
    case "acerto": {
      // Pagamento informado em outro dia: só a data informada (nunca a data com a hora do registro).
      const mesmoDia = dataLocalDoInstante(new Date(item.em), fuso) === item.data;
      const quando = mesmoDia ? dataHora(item.em, fuso) : dataBr(item.data);
      const forma = item.forma ? NOME_FORMA_ACERTO[item.forma] : "Pagamento registrado";
      const detalhe = `${forma}${item.observacao ? ` · ${item.observacao}` : ""}${ajustado}`;
      return item.pagador === meuLado
        ? { quando, titulo: `Pagamento a ${item.outraParteNome}`, detalhe, tipo: "pago", rotuloTipo: ROTULO_TIPO.pago, valor: `− ${real(item.valorCentavos)}` }
        : { quando, titulo: `Pagamento de ${item.outraParteNome}`, detalhe, tipo: "recebido", rotuloTipo: ROTULO_TIPO.recebido, valor: `+ ${real(item.valorCentavos)}` };
    }
    case "ajuste":
    case "estorno": {
      const efeito = item.efeitoParaMimCentavos;
      const motivo = item.motivo && item.motivo !== MOTIVO_PADRAO_AJUSTE ? item.motivo : null;
      if (ehAjusteDeRemuneracao(item)) {
        // Pagamento (ou devolução) por fora que muda a divisão do atendimento: sai ou entra como um pagamento.
        const saiu = item.pagador === meuLado;
        const antes = item.atendimento;
        const depois = antes ? divisaoDepoisDoAjuste({ cobradoCentavos: antes.cobradoCentavos, remuneracaoCentavos: antes.profissionalCentavos }, item.aFavorDe === "profissional" ? "aumentar" : "reduzir", item.valorCentavos) : null;
        const divisao =
          antes && depois ? (meuLado === "empresa" ? `comissão de ${real(antes.comissaoCentavos)} para ${real(depois.comissaoCentavos)}` : `remuneração de ${real(antes.profissionalCentavos)} para ${real(depois.remuneracaoCentavos)}`) : "";
        return {
          quando: dataHora(item.em, fuso),
          titulo: tituloDoAjusteNoExtrato(item, meuLado),
          detalhe: [divisao, motivo].filter(Boolean).join(" · "),
          tipo: saiu ? "pago" : "recebido",
          rotuloTipo: ROTULO_TIPO.ajuste,
          valor: `${saiu ? "−" : "+"} ${real(item.valorCentavos)}`,
        };
      }
      const aFavor = efeito >= 0 ? "a seu favor" : `a favor de ${item.outraParteNome}`;
      const aceite = item.aceitoPor ? ` · aceito ${item.aceitoPor === meuLado ? "por você" : `por ${item.outraParteNome}`}` : "";
      return {
        quando: dataHora(item.em, fuso),
        titulo: tituloDoAjusteNoExtrato(item, meuLado),
        detalhe: `${aFavor}${motivo ? ` · ${motivo}` : ""}${aceite}`,
        tipo: "ajuste",
        rotuloTipo: ROTULO_TIPO.ajuste,
        valor: `${sinalDoAjusteNoExtrato(efeito)} ${real(efeito)}`,
      };
    }
  }
}

/** O resumo do período, com os mesmos nomes da faixa da tela. */
export function resumoDoPdf(totais: TotaisFinanceiros, meuLado: LadoFinanceiro): { rotulo: string; valor: string }[] {
  const real = formatarCentavos;
  const itens =
    meuLado === "empresa"
      ? [
          { rotulo: "Atendimentos concluídos", valor: String(totais.atendimentos) },
          { rotulo: "Recebido dos clientes", valor: real(totais.recebidoEmpresaCentavos) },
          { rotulo: "Comissão da empresa", valor: real(totais.comissaoCentavos) },
          { rotulo: "Remuneração da equipe", valor: real(totais.liquidoProfissionalCentavos) },
          { rotulo: "Já pago", valor: real(totais.acertadoCentavos) },
        ]
      : [
          { rotulo: "Atendimentos concluídos", valor: String(totais.atendimentos) },
          { rotulo: "Valor dos serviços", valor: real(totais.brutoCentavos) },
          { rotulo: "Ganhos apurados", valor: real(totais.liquidoProfissionalCentavos) },
          { rotulo: "Comissão da empresa", valor: real(totais.comissaoCentavos) },
          { rotulo: "Já recebido", valor: real(totais.acertadoCentavos) },
        ];
  if (meuLado === "empresa" && totais.descontosCentavos > 0) itens.splice(2, 0, { rotulo: "Valor dos serviços", valor: real(totais.brutoCentavos) });
  if (totais.descontosCentavos > 0) itens.push({ rotulo: "Descontos", valor: real(totais.descontosCentavos) });
  if (totais.recebidoProfissionalCentavos > 0) itens.push({ rotulo: meuLado === "empresa" ? "Profissionais receberam dos clientes" : "Você recebeu dos clientes", valor: real(totais.recebidoProfissionalCentavos) });
  if (totais.ajustesCentavos !== 0) itens.push({ rotulo: "Ajustes", valor: `${sinalDoAjusteNoExtrato(totais.ajustesCentavos)} ${real(Math.abs(totais.ajustesCentavos))}` });
  return itens;
}

/** A situação de hoje (todos os períodos) numa frase curta, e o tom da caixa. */
export function situacaoDoSaldo(saldo: TotaisFinanceiros["saldoTotal"]): { texto: string; emDia: boolean } {
  const partes = [...(saldo.aPagarCentavos > 0 ? [`${formatarCentavos(saldo.aPagarCentavos)} a pagar`] : []), ...(saldo.aReceberCentavos > 0 ? [`${formatarCentavos(saldo.aReceberCentavos)} a receber`] : [])];
  return partes.length === 0 ? { texto: "Contas em dia", emDia: true } : { texto: partes.join("  ·  "), emDia: false };
}

/* ---------- O documento ---------- */

export interface DadosDoPdf {
  demonstrativo: DemonstrativoFinanceiro;
  lancamentos: readonly LancamentoFinanceiro[];
  naoListados: number;
  // Com um profissional (ou empresa) escolhido no filtro: o nome dele.
  vinculoFiltrado: string | null;
  agora: Date;
}

const COLUNA = { data: MARGEM + 8, descricao: MARGEM + 86, tipo: MARGEM + 384, valor: LARGURA - MARGEM - 8 };
const LARGURA_DESCRICAO = COLUNA.tipo - COLUNA.descricao - 12;

export function gerarPdfDemonstrativo({ demonstrativo, lancamentos, naoListados, vinculoFiltrado, agora }: DadosDoPdf): Buffer {
  const { lado, titular, de, ate, totais, fusoHorario: fuso } = demonstrativo;
  const periodo = de === ate ? dataBr(de) : `${dataBr(de)} a ${dataBr(ate)}`;
  const folhas: string[][] = [];
  let desenho!: Desenho;
  let y = 0;

  const abrirFolha = (continuacao: boolean) => {
    const folha = novaFolha();
    folhas.push(folha.comandos);
    desenho = folha.desenho;
    desenho.retangulo(0, ALTURA - 5, LARGURA, 5, COR.marca);
    if (continuacao) {
      desenho.texto(MARGEM, ALTURA - 34, "Demonstrativo financeiro", { fonte: "negrito", tamanho: 10 });
      desenho.texto(LARGURA - MARGEM, ALTURA - 34, caber(`${titular} · ${periodo}`, "normal", 8.5, 300), { tamanho: 8.5, cor: COR.suave, alinhar: "direita" });
      desenho.filete(MARGEM, ALTURA - 44, LARGURA - MARGEM, ALTURA - 44);
      y = ALTURA - 62;
    }
  };
  const garantir = (altura: number, aoContinuar?: () => void) => {
    if (y - altura >= LIMITE_INFERIOR) return;
    abrirFolha(true);
    aoContinuar?.();
  };
  const tituloDeSecao = (texto: string, complemento?: string) => {
    desenho.texto(MARGEM, y, texto.toUpperCase(), { fonte: "negrito", tamanho: 8, cor: COR.suave, espacamento: 0.8 });
    if (complemento) desenho.texto(LARGURA - MARGEM, y, complemento, { tamanho: 8, cor: COR.suave, alinhar: "direita" });
    y -= 20;
  };

  /* Cabeçalho */
  abrirFolha(false);
  y = ALTURA - 44;
  desenho.texto(MARGEM, y, "Jaaa", { fonte: "negrito", tamanho: 13, cor: COR.marca });
  desenho.texto(LARGURA - MARGEM, y, `Emitido em ${dataHora(agora.toISOString(), fuso).replace(" ", " às ")}`, { tamanho: 8.5, cor: COR.suave, alinhar: "direita" });
  y -= 34;
  desenho.texto(MARGEM, y, "Demonstrativo financeiro", { fonte: "negrito", tamanho: 22 });
  y -= 18;
  const contexto = [titular, lado === "empresa" ? "visão da empresa" : "visão do profissional", ...(vinculoFiltrado ? [`com ${vinculoFiltrado}`] : [])].join("  ·  ");
  desenho.texto(MARGEM, y, caber(contexto, "normal", 10.5, CONTEUDO), { tamanho: 10.5, cor: COR.suave });
  y -= 26;
  const rotuloPeriodo = "PERÍODO";
  const larguraPeriodo = larguraDoTexto(rotuloPeriodo, "negrito", 7.5, 0.6) + larguraDoTexto(periodo, "negrito", 10.5) + 30;
  desenho.retangulo(MARGEM, y - 7, larguraPeriodo, 22, COR.fundo);
  desenho.texto(MARGEM + 10, y, rotuloPeriodo, { fonte: "negrito", tamanho: 7.5, cor: COR.suave, espacamento: 0.6 });
  desenho.texto(MARGEM + 20 + larguraDoTexto(rotuloPeriodo, "negrito", 7.5, 0.6), y - 0.5, periodo, { fonte: "negrito", tamanho: 10.5 });
  desenho.texto(MARGEM + larguraPeriodo + 12, y, "Controle entre as partes. Nenhum valor foi movimentado pelo Jaaa.", { fonte: "italico", tamanho: 8.5, cor: COR.suave });
  y -= 34;

  /* Situação de hoje: o destaque do documento */
  const situacao = situacaoDoSaldo(totais.saldoTotal);
  const altaCaixa = 58;
  desenho.retangulo(MARGEM, y - altaCaixa + 10, CONTEUDO, altaCaixa, situacao.emDia ? COR.marcaSuave : COR.avisoSuave);
  desenho.retangulo(MARGEM, y - altaCaixa + 10, 4, altaCaixa, situacao.emDia ? COR.marca : COR.aviso);
  desenho.texto(MARGEM + 18, y - 6, "SALDO EM ABERTO HOJE", { fonte: "negrito", tamanho: 7.5, cor: COR.suave, espacamento: 0.8 });
  desenho.texto(MARGEM + 18, y - 30, situacao.texto, { fonte: "negrito", tamanho: 18, cor: situacao.emDia ? COR.marcaForte : COR.tinta });
  const doPeriodo = totais.aPagarCentavos > 0 ? `${formatarCentavos(totais.aPagarCentavos)} a pagar` : totais.aReceberCentavos > 0 ? `${formatarCentavos(totais.aReceberCentavos)} a receber` : "nada pendente";
  desenho.texto(LARGURA - MARGEM - 16, y - 6, "Todos os períodos, até hoje", { tamanho: 8, cor: COR.suave, alinhar: "direita" });
  desenho.texto(LARGURA - MARGEM - 16, y - 30, `Gerado neste período: ${doPeriodo}`, { tamanho: 8.5, cor: COR.suave, alinhar: "direita" });
  y -= altaCaixa + 16;

  /* Resumo do período em blocos */
  tituloDeSecao("Resumo do período");
  const resumo = resumoDoPdf(totais, lado);
  const porLinha = 3;
  const vao = 8;
  const larguraBloco = (CONTEUDO - vao * (porLinha - 1)) / porLinha;
  const alturaBloco = 44;
  for (let inicio = 0; inicio < resumo.length; inicio += porLinha) {
    resumo.slice(inicio, inicio + porLinha).forEach((item, indice) => {
      const x = MARGEM + indice * (larguraBloco + vao);
      desenho.retangulo(x, y - alturaBloco + 4, larguraBloco, alturaBloco, COR.fundo);
      desenho.texto(x + 10, y - 10, caber(item.rotulo, "normal", 8, larguraBloco - 20), { tamanho: 8, cor: COR.suave });
      desenho.texto(x + 10, y - 29, item.valor, { fonte: "negrito", tamanho: 14 });
    });
    y -= alturaBloco + vao;
  }
  y -= 10;

  /* Por profissional/empresa: só quando o documento junta mais de um */
  if (demonstrativo.vinculos.length > 1) {
    const colunas = { nome: MARGEM + 8, atendimentos: MARGEM + 215, comissao: MARGEM + 300, acertado: MARGEM + 390, saldo: LARGURA - MARGEM - 8 };
    const cabecalhoVinculos = () => {
      desenho.retangulo(MARGEM, y - 6, CONTEUDO, 18, COR.fundo);
      for (const [rotulo, x, alinhar] of [
        [lado === "empresa" ? "Profissional" : "Empresa", colunas.nome, "esquerda"],
        ["Atend.", colunas.atendimentos, "direita"],
        ["Comissão", colunas.comissao, "direita"],
        [lado === "empresa" ? "Já pago" : "Já recebido", colunas.acertado, "direita"],
        ["Saldo hoje", colunas.saldo, "direita"],
      ] as const)
        desenho.texto(x, y, rotulo.toUpperCase(), { fonte: "negrito", tamanho: 7, cor: COR.suave, alinhar, espacamento: 0.5 });
      y -= 22;
    };
    garantir(70);
    tituloDeSecao(lado === "empresa" ? "Por profissional" : "Por empresa");
    cabecalhoVinculos();
    for (const conta of demonstrativo.vinculos) {
      garantir(20, cabecalhoVinculos);
      const saldo = conta.totais.saldoTotal;
      const textoSaldo = saldo.aPagarCentavos > 0 ? `${formatarCentavos(saldo.aPagarCentavos)} a pagar` : saldo.aReceberCentavos > 0 ? `${formatarCentavos(saldo.aReceberCentavos)} a receber` : "Em dia";
      desenho.texto(colunas.nome, y, caber(conta.outraParteNome, "negrito", 9, 160), { fonte: "negrito", tamanho: 9 });
      desenho.texto(colunas.atendimentos, y, String(conta.totais.atendimentos), { tamanho: 9, alinhar: "direita" });
      desenho.texto(colunas.comissao, y, formatarCentavos(conta.totais.comissaoCentavos), { tamanho: 9, alinhar: "direita" });
      desenho.texto(colunas.acertado, y, formatarCentavos(conta.totais.acertadoCentavos), { tamanho: 9, alinhar: "direita" });
      desenho.texto(colunas.saldo, y, textoSaldo, { fonte: "negrito", tamanho: 9, cor: textoSaldo === "Em dia" ? COR.marcaForte : COR.aviso, alinhar: "direita" });
      desenho.filete(MARGEM, y - 7, LARGURA - MARGEM, y - 7);
      y -= 20;
    }
    y -= 12;
  }

  /* Lançamentos: a sequência do período, do mais recente ao mais antigo */
  const cabecalhoLancamentos = () => {
    desenho.retangulo(MARGEM, y - 6, CONTEUDO, 18, COR.fundo);
    desenho.texto(COLUNA.data, y, "DATA", { fonte: "negrito", tamanho: 7, cor: COR.suave, espacamento: 0.5 });
    desenho.texto(COLUNA.descricao, y, "DESCRIÇÃO", { fonte: "negrito", tamanho: 7, cor: COR.suave, espacamento: 0.5 });
    desenho.texto(COLUNA.tipo, y, "TIPO", { fonte: "negrito", tamanho: 7, cor: COR.suave, espacamento: 0.5 });
    desenho.texto(COLUNA.valor, y, "VALOR", { fonte: "negrito", tamanho: 7, cor: COR.suave, alinhar: "direita", espacamento: 0.5 });
    y -= 24;
  };
  garantir(80);
  tituloDeSecao("Lançamentos", `${lancamentos.length + naoListados} no período · mais recentes primeiro`);
  cabecalhoLancamentos();
  if (lancamentos.length === 0) {
    desenho.texto(COLUNA.descricao, y, "Nenhum lançamento neste período.", { fonte: "italico", tamanho: 9, cor: COR.suave });
    y -= 20;
  }
  for (const item of lancamentos) {
    garantir(32, cabecalhoLancamentos);
    const linha = linhaDoPdf(item, lado, fuso);
    const corTipo = COR_TIPO[linha.tipo];
    desenho.texto(COLUNA.data, y, linha.quando, { tamanho: 8.5, cor: COR.suave });
    desenho.texto(COLUNA.descricao, y, caber(linha.titulo, "negrito", 9.5, LARGURA_DESCRICAO), { fonte: "negrito", tamanho: 9.5 });
    desenho.texto(COLUNA.descricao, y - 11.5, caber(linha.detalhe, "normal", 8, LARGURA_DESCRICAO), { tamanho: 8, cor: COR.suave });
    desenho.retangulo(COLUNA.tipo, y + 1, 5, 5, corTipo);
    desenho.texto(COLUNA.tipo + 9, y, linha.rotuloTipo, { fonte: "negrito", tamanho: 8, cor: corTipo });
    desenho.texto(COLUNA.valor, y, linha.valor, { fonte: "negrito", tamanho: 10, cor: linha.tipo === "ganho" ? COR.tinta : corTipo, alinhar: "direita" });
    desenho.filete(MARGEM, y - 19, LARGURA - MARGEM, y - 19);
    y -= 32;
  }
  if (naoListados > 0) {
    garantir(20);
    desenho.texto(COLUNA.descricao, y, `E mais ${naoListados} lançamentos: use um período menor para listá-los.`, { fonte: "italico", tamanho: 8.5, cor: COR.suave });
  }

  /* Rodapé de cada folha (agora que o total de páginas é conhecido) */
  folhas.forEach((comandos, indice) => {
    const { desenho: rodape, comandos: extras } = novaFolha();
    rodape.filete(MARGEM, 40, LARGURA - MARGEM, 40);
    rodape.texto(MARGEM, 28, caber(`Jaaa · Demonstrativo financeiro · ${titular} · ${periodo}`, "normal", 7.5, 380), { tamanho: 7.5, cor: COR.suave });
    rodape.texto(LARGURA - MARGEM, 28, `Página ${indice + 1} de ${folhas.length}`, { tamanho: 7.5, cor: COR.suave, alinhar: "direita" });
    comandos.push(...extras);
  });

  return montarPdf(folhas);
}
