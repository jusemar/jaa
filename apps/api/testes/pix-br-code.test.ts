import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { campoEmv, comCrc, crc16, ErroBrCode, montarBrCodeEstatico, txidDoPedido, valorBrCode } from "../src/features/pix/lib/br-code.js";

// Lê um payload EMV de volta em pares ID → valor (só o nível de cima), para conferir a estrutura gerada.
function lerEmv(payload: string): Map<string, string> {
  const campos = new Map<string, string>();
  for (let i = 0; i < payload.length; ) {
    const id = payload.slice(i, i + 2);
    const tamanho = Number(payload.slice(i + 2, i + 4));
    campos.set(id, payload.slice(i + 4, i + 4 + tamanho));
    i += 4 + tamanho;
  }
  return campos;
}

describe("CRC16 (vetores do manual do Pix do BCB, v2.10.0)", () => {
  it("QR estático da seção 2.6.3 termina em 1D3D", () => {
    const semCrc = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***";
    assert.equal(comCrc(semCrc), `${semCrc}63041D3D`);
  });

  it("QR composto com valor 100.50 da seção 2.8.5.2 termina em 2875", () => {
    const semCrc =
      campoEmv("00", "01") +
      campoEmv("26", campoEmv("00", "br.gov.bcb.pix") + campoEmv("01", "123e4567-e12b-12d1-a456-426655440000")) +
      campoEmv("52", "0000") +
      campoEmv("53", "986") +
      campoEmv("54", valorBrCode(10050)) +
      campoEmv("58", "BR") +
      campoEmv("59", "Fulano de Tal") +
      campoEmv("60", "BRASILIA") +
      campoEmv("62", campoEmv("05", "***")) +
      campoEmv("80", campoEmv("00", "br.gov.bcb.pix") + campoEmv("25", "pix.example.com/rec/2353c790eefb11eaadc10242ac120002"));
    assert.equal(crc16(`${semCrc}6304`), "2875");
  });

  it("vetor clássico do CRC-16/CCITT-FALSE ('123456789' → 29B1)", () => {
    assert.equal(crc16("123456789"), "29B1");
  });
});

describe("valor e TxId", () => {
  it("centavos viram o valor do ID 54 sem ponto flutuante", () => {
    assert.equal(valorBrCode(1), "0.01");
    assert.equal(valorBrCode(1050), "10.50");
    assert.equal(valorBrCode(999_999_999), "9999999.99");
    assert.throws(() => valorBrCode(0), ErroBrCode);
    assert.throws(() => valorBrCode(12.5), ErroBrCode);
  });

  it("TxId alfanumérico, até 25, ligado ao número do pedido", () => {
    const loja = "019a7e00-0000-4000-8000-00009f3c21ab";
    assert.equal(txidDoPedido(loja, 42), "JAAA0000429F3C21AB");
    assert.equal(txidDoPedido(loja, 1234567), "JAAA12345679F3C21AB");
    assert.match(txidDoPedido(loja, 999_999_999), /^[A-Za-z0-9]{1,25}$/);
    // Duas empresas na MESMA chave Pix, mesmo número de pedido: TxIds diferentes.
    assert.notEqual(txidDoPedido(loja, 42), txidDoPedido("019a7e00-0000-4000-8000-0000aa11bb22", 42));
    assert.throws(() => txidDoPedido("nao-e-uuid", 42), ErroBrCode);
  });
});

describe("BR Code estático do pedido", () => {
  const base = { chave: "+5531987654321", nomeRecebedor: "Pastelaria do Ze", cidade: "Belo Horizonte", valorCentavos: 2500, txid: "JAAA000042", infoAdicional: "Pedido 0042" };

  it("traz os campos obrigatórios na ordem dos IDs, o valor exato, o TxId e um CRC válido", () => {
    const codigo = montarBrCodeEstatico(base);
    const campos = lerEmv(codigo);
    assert.deepEqual([...campos.keys()], ["00", "01", "26", "52", "53", "54", "58", "59", "60", "62", "63"]);
    assert.equal(campos.get("00"), "01");
    assert.equal(campos.get("01"), "12");
    assert.deepEqual([...lerEmv(campos.get("26") ?? "")], [["00", "br.gov.bcb.pix"], ["01", "+5531987654321"], ["02", "Pedido 0042"]]);
    assert.equal(campos.get("53"), "986");
    assert.equal(campos.get("54"), "25.00");
    assert.equal(campos.get("58"), "BR");
    assert.equal(campos.get("59"), "Pastelaria do Ze");
    assert.equal(campos.get("60"), "Belo Horizonte");
    assert.deepEqual([...lerEmv(campos.get("62") ?? "")], [["05", "JAAA000042"]]);
    assert.equal(campos.get("63"), crc16(codigo.slice(0, -4)));
  });

  it("chave longa: o infoAdicional sai para o campo 26 não passar de 99", () => {
    const chave = `${"a".repeat(65)}@exemplo.com`;
    const campos = lerEmv(montarBrCodeEstatico({ ...base, chave }));
    const conta = campos.get("26") ?? "";
    assert.ok(conta.length <= 99);
    assert.deepEqual([...lerEmv(conta).keys()], ["00", "01"]);
  });

  it("recusa dado fora do padrão em vez de gerar código que o banco rejeitaria", () => {
    assert.throws(() => montarBrCodeEstatico({ ...base, nomeRecebedor: "Nome com mais de vinte e cinco letras" }), ErroBrCode);
    assert.throws(() => montarBrCodeEstatico({ ...base, cidade: "São Paulo" }), ErroBrCode);
    assert.throws(() => montarBrCodeEstatico({ ...base, txid: "Pedido #42" }), ErroBrCode);
    assert.throws(() => montarBrCodeEstatico({ ...base, chave: "x".repeat(78) }), ErroBrCode);
  });
});
