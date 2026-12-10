export const retiradas = {
  "045": { chamado: 20, chegada: 21.6, entrega: 22.7, saida: 23, fim: 25.4 },
  "047": {
    chamado: 25.4,
    chegada: 27.4,
    entrega: 28.4,
    saida: 28.7,
    fim: 31.1,
  },
  "046": { chamado: 36.1, chegada: 38, entrega: 39, saida: 39.3, fim: 41.8 },
} as const;

export type NumeroPedido = keyof typeof retiradas;

type Cena = {
  id: string;
  inicio: number;
  quadro: number;
  titulo: string;
  descricao: string;
  confirmar?: NumeroPedido;
  retirar?: NumeroPedido;
};

export const roteiro: readonly Cena[] = [
  {
    id: "acesso",
    inicio: 0,
    quadro: 2.2,
    titulo: "Dois caminhos para o cardápio",
    descricao:
      "Leia o QR Code no balcão ou abra a Compra Rápida da loja pelo Jaaa no navegador.",
  },
  {
    id: "cardapio",
    inicio: 3.8,
    quadro: 4.8,
    titulo: "Cada cliente monta seu pedido",
    descricao:
      "Enquanto um escolhe a marmita, outro já pode pedir pelo Jaaa no navegador. Ajuste as quantidades para ver o total.",
  },
  {
    id: "pix",
    inicio: 8.2,
    quadro: 9.2,
    titulo: "O pagamento acontece no celular",
    descricao:
      "O cliente usa o Pix Copia e Cola no aplicativo do banco. A loja recebe o valor na própria conta.",
  },
  {
    id: "conferencia",
    inicio: 12,
    quadro: 13,
    titulo: "A equipe confere o recebimento",
    descricao:
      "A atendente verifica o crédito na conta da loja. Só então confirma o Pix do pedido #045 no painel.",
    confirmar: "045",
  },
  {
    id: "liberado",
    inicio: 17,
    quadro: 18,
    titulo: "Pedido conferido e liberado",
    descricao:
      "O #045 pode ser entregue. O #046 continua aguardando confirmação e o #047 já está liberado.",
  },
  {
    id: "retirada45",
    inicio: retiradas["045"].chamado,
    quadro: retiradas["045"].entrega + 0.25,
    titulo: "Pedido 45, pode retirar!",
    descricao:
      "O cliente de terracota chega à janela, mostra o número e recebe a marmita.",
    retirar: "045",
  },
  {
    id: "retirada47",
    inicio: retiradas["047"].chamado,
    quadro: retiradas["047"].entrega + 0.25,
    titulo: "Agora é a vez do 47",
    descricao:
      "O cliente de amarelo apresenta seu número, recebe a marmita e libera o balcão.",
    retirar: "047",
  },
  {
    id: "conferencia46",
    inicio: retiradas["047"].fim,
    quadro: 33,
    titulo: "A atendente confirma o Pix do #046",
    descricao:
      "Com os pedidos #045 e #047 entregues, a loja verifica o recebimento do #046. A cliente aguarda a chamada.",
    confirmar: "046",
  },
  {
    id: "retirada46",
    inicio: retiradas["046"].chamado,
    quadro: retiradas["046"].entrega + 0.25,
    titulo: "Pedido 46, pode retirar!",
    descricao:
      "Com o pagamento confirmado, a cliente de verde vai ao balcão, apresenta o #046 e sai com a marmita.",
    retirar: "046",
  },
  {
    id: "encerramento",
    inicio: retiradas["046"].fim,
    quadro: 42.1,
    titulo: "A janela fica livre para entregar",
    descricao:
      "Os três pedidos foram entregues pelo número. Pelo painel, a equipe acompanha as próximas retiradas.",
  },
];

export function situacaoDoPedido(numero: NumeroPedido, tempo: number) {
  if (tempo >= retiradas[numero].fim) return "Entregue";
  if (numero === "045" && tempo < 17) return "Aguardando confirmação";
  if (numero === "046" && tempo < retiradas["046"].chamado)
    return "Aguardando confirmação";
  return "Liberado";
}
