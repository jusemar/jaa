/*
 * BR CODE DO PIX ESTÁTICO — gerador próprio, pequeno e sem dependência.
 *
 * Fonte: Manual de Padrões para Iniciação do Pix (BCB, v2.10.0), seção 2.6, e EMV QRCPS-MPM. A biblioteca
 * sugerida (gustavonpco/pix-br-code) foi avaliada e recusada: põe o TxId dentro do campo 26 (fora do
 * padrão), omite o 62-05 quando não há TxId (o padrão exige "***"), não valida nome, cidade nem chave,
 * trunca o TxId em silêncio e está sem manutenção.
 *
 * Payload (EMV TLV: ID de 2 dígitos + tamanho de 2 dígitos + valor), na ordem dos IDs:
 *   00 "01" · 01 "12" (não pagar mais de uma vez: um código por pedido) ·
 *   26 { 00 "br.gov.bcb.pix" · 01 chave · 02 infoAdicional, se couber } ·
 *   52 "0000" · 53 "986" (R$) · 54 valor ("12.50") · 58 "BR" · 59 nome · 60 cidade ·
 *   62 { 05 txid } · 63 CRC16 (CCITT-FALSE: polinômio 0x1021, inicial 0xFFFF, sobre tudo + "6304").
 */

const GUI_PIX = "br.gov.bcb.pix";

export class ErroBrCode extends Error {}

/** Um objeto EMV: ID + tamanho (2 dígitos) + valor. Valor acima de 99 caracteres não cabe no padrão. */
export function campoEmv(id: string, valor: string): string {
  if (!/^\d{2}$/.test(id)) throw new ErroBrCode(`ID EMV inválido: ${id}`);
  if (valor.length < 1 || valor.length > 99) throw new ErroBrCode(`campo ${id} com tamanho ${valor.length} (permitido 1..99)`);
  return `${id}${String(valor.length).padStart(2, "0")}${valor}`;
}

/** CRC-16/CCITT-FALSE sobre os bytes do texto (o payload é sempre ASCII), em 4 dígitos hexadecimais maiúsculos. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(texto, "utf8")) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Fecha o payload com o ID 63: o CRC cobre tudo, inclusive o próprio "6304". */
export function comCrc(payloadSemCrc: string): string {
  const base = `${payloadSemCrc}6304`;
  return `${base}${crc16(base)}`;
}

/** Centavos inteiros → valor do ID 54 ("1250" → "12.50"), sem passar por número de ponto flutuante. */
export function valorBrCode(centavos: number): string {
  if (!Number.isSafeInteger(centavos) || centavos < 1 || centavos > 999_999_999) throw new ErroBrCode("valor fora do intervalo do pedido");
  const texto = String(centavos).padStart(3, "0");
  return `${texto.slice(0, -2)}.${texto.slice(-2)}`;
}

/*
 * TxId do pedido: "JAAA" + número do pedido com 6 dígitos + os 8 últimos caracteres do id da EMPRESA
 * ("JAAA000042" + "9F3C21AB"). Alfanumérico e até 25 (manual 2.6.2). O número só é único DENTRO da
 * empresa: sem o trecho da empresa, duas empresas que recebem na MESMA chave Pix (ex.: duas lojas do
 * mesmo dono) gerariam o mesmo TxId para o pedido 42. O fim do id é a parte aleatória do UUID.
 * Legível de propósito (o número vem primeiro), mas nem todo banco mostra o TxId no extrato, e nada
 * no Jaaa depende disso. Pedidos já emitidos guardam o TxId com que nasceram (`cobrancas_pix`).
 */
export function txidDoPedido(empresaId: string, numero: number): string {
  if (!Number.isSafeInteger(numero) || numero < 1) throw new ErroBrCode("número de pedido inválido");
  const empresa = empresaId.replaceAll("-", "").slice(-8).toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(empresa)) throw new ErroBrCode("empresa inválida para o TxId");
  return `JAAA${String(numero).padStart(6, "0")}${empresa}`;
}

export interface DadosBrCodeEstatico {
  chave: string;
  nomeRecebedor: string;
  cidade: string;
  valorCentavos: number;
  txid: string;
  // Texto curto mostrado ao pagador ao ler o código (ex.: "Pedido 0042"). Entra só se couber no campo 26.
  infoAdicional?: string | undefined;
}

const ASCII_IMPRIMIVEL = /^[\x20-\x7e]+$/;

/** Monta o Pix Copia e Cola. Recusa dado fora do padrão em vez de gerar um código que o banco rejeitaria. */
export function montarBrCodeEstatico(dados: DadosBrCodeEstatico): string {
  const { chave, nomeRecebedor, cidade, txid, infoAdicional } = dados;
  if (chave.length < 1 || chave.length > 77 || !/^[\x21-\x7e]+$/.test(chave)) throw new ErroBrCode("chave Pix fora do padrão");
  if (nomeRecebedor.length < 1 || nomeRecebedor.length > 25 || !ASCII_IMPRIMIVEL.test(nomeRecebedor)) throw new ErroBrCode("nome do recebedor fora do padrão");
  if (cidade.length < 1 || cidade.length > 15 || !ASCII_IMPRIMIVEL.test(cidade)) throw new ErroBrCode("cidade fora do padrão");
  if (!/^[A-Za-z0-9]{1,25}$/.test(txid)) throw new ErroBrCode("txid fora do padrão");

  const contaBase = campoEmv("00", GUI_PIX) + campoEmv("01", chave);
  const info = infoAdicional && ASCII_IMPRIMIVEL.test(infoAdicional) ? campoEmv("02", infoAdicional) : "";
  // Chave e infoAdicional disputam os 99 caracteres do campo 26 (manual 2.6.1): sem espaço, fica só a chave.
  const conta = contaBase.length + info.length <= 99 ? contaBase + info : contaBase;

  const payload =
    campoEmv("00", "01") +
    campoEmv("01", "12") +
    campoEmv("26", conta) +
    campoEmv("52", "0000") +
    campoEmv("53", "986") +
    campoEmv("54", valorBrCode(dados.valorCentavos)) +
    campoEmv("58", "BR") +
    campoEmv("59", nomeRecebedor) +
    campoEmv("60", cidade) +
    campoEmv("62", campoEmv("05", txid));
  return comCrc(payload);
}
