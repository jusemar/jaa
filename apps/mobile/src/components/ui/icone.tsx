import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { Cores, type Cor } from "@/constants/theme";

/*
 * Conjunto ÚNICO de ícones do Jaa no Mobile — os mesmos papéis do `icones.tsx` da Web (conversa, loja,
 * cesta, pedidos, enviar…), desenhados com os símbolos do sistema: Material Symbols no Android e
 * SF Symbols no iOS. Sempre por NOME SEMÂNTICO, nunca emoji.
 */
const SIMBOLOS = {
  conversa: { ios: "bubble.left.fill", android: "chat", web: "chat" },
  pessoas: { ios: "person.2.fill", android: "group", web: "group" },
  entrega: { ios: "shippingbox.fill", android: "local_shipping", web: "local_shipping" },
  perfil: { ios: "person.fill", android: "person", web: "person" },
  busca: { ios: "magnifyingglass", android: "search", web: "search" },
  voltar: { ios: "chevron.left", android: "arrow_back", web: "arrow_back" },
  enviar: { ios: "paperplane.fill", android: "send", web: "send" },
  loja: { ios: "storefront.fill", android: "storefront", web: "storefront" },
  cesta: { ios: "basket.fill", android: "shopping_basket", web: "shopping_basket" },
  sacola: { ios: "bag", android: "shopping_bag", web: "shopping_bag" },
  pedidos: { ios: "list.bullet.rectangle", android: "receipt_long", web: "receipt_long" },
  fechar: { ios: "xmark", android: "close", web: "close" },
  mais: { ios: "plus", android: "add", web: "add" },
  menos: { ios: "minus", android: "remove", web: "remove" },
  lixeira: { ios: "trash", android: "delete", web: "delete" },
  local: { ios: "mappin.and.ellipse", android: "location_on", web: "location_on" },
  localizacao: { ios: "location.fill", android: "my_location", web: "my_location" },
  check: { ios: "checkmark", android: "check", web: "check" },
  checkDuplo: { ios: "checkmark.circle", android: "done_all", web: "done_all" },
  cartao: { ios: "creditcard", android: "credit_card", web: "credit_card" },
  dinheiro: { ios: "banknote", android: "payments", web: "payments" },
  imagem: { ios: "photo", android: "image", web: "image" },
  camera: { ios: "camera.fill", android: "photo_camera", web: "photo_camera" },
  seta: { ios: "arrow.right", android: "arrow_forward", web: "arrow_forward" },
  microfone: { ios: "mic.fill", android: "mic", web: "mic" },
  tocar: { ios: "play.fill", android: "play_arrow", web: "play_arrow" },
  pausar: { ios: "pause.fill", android: "pause", web: "pause" },
  parar: { ios: "stop.fill", android: "stop", web: "stop" },
  lapis: { ios: "pencil", android: "edit", web: "edit" },
  responder: { ios: "arrowshape.turn.up.left", android: "reply", web: "reply" },
  maisAcoes: { ios: "ellipsis", android: "more_vert", web: "more_vert" },
  expandir: { ios: "chevron.down", android: "expand_more", web: "expand_more" },
  recolher: { ios: "chevron.up", android: "expand_less", web: "expand_less" },
  bloqueio: { ios: "nosign", android: "block", web: "block" },
  ferramenta: { ios: "wrench.and.screwdriver.fill", android: "build", web: "build" },
  anexo: { ios: "paperclip", android: "attach_file", web: "attach_file" },
  olho: { ios: "eye", android: "visibility", web: "visibility" },
  olhoFechado: { ios: "eye.slash", android: "visibility_off", web: "visibility_off" },
  etiqueta: { ios: "tag", android: "sell", web: "sell" },
  calendario: { ios: "calendar", android: "calendar_month", web: "calendar_month" },
  // Horário e duração (card do agendamento), como o IconeRelogio da Web.
  relogio: { ios: "clock", android: "schedule", web: "schedule" },
  ajuda: { ios: "questionmark.circle", android: "help", web: "help" },
  copiar: { ios: "doc.on.doc", android: "content_copy", web: "content_copy" },
  grade: { ios: "square.grid.2x2", android: "grid_view", web: "grid_view" },
  camadas: { ios: "square.stack.3d.up", android: "layers", web: "layers" },
  informacao: { ios: "info.circle", android: "info", web: "info" },
  sair: { ios: "rectangle.portrait.and.arrow.right", android: "logout", web: "logout" },
  sino: { ios: "bell", android: "notifications", web: "notifications" },
  // Área Profissional (o que a pessoa oferece) e "Mais" (áreas que não couberam na barra).
  maleta: { ios: "briefcase.fill", android: "work", web: "work" },
  // O que é DA EMPRESA num número (a comissão no financeiro): o prédio, como o building-2 da Web.
  empresa: { ios: "building.2", android: "domain", web: "domain" },
  // Serviço de cabelo e barba no "O que vamos fazer hoje?".
  tesoura: { ios: "scissors", android: "content_cut", web: "content_cut" },
  maisAreas: { ios: "ellipsis.circle", android: "more_horiz", web: "more_horiz" },
  /*
   * LOGÍSTICA — os três papéis de uma entrega, sempre com o MESMO desenho (mapa, rota, pedido):
   * a BASE de onde a rota sai, o ENTREGADOR (moto) e o CLIENTE (destino).
   */
  base: { ios: "storefront.fill", android: "storefront", web: "storefront" },
  entregador: { ios: "scooter", android: "two_wheeler", web: "two_wheeler" },
  cliente: { ios: "person.fill", android: "person_pin_circle", web: "person_pin_circle" },
} as const satisfies Record<string, SymbolViewProps["name"]>;

export type NomeIcone = keyof typeof SIMBOLOS;

export function Icone({ nome, tamanho = 20, cor = "conteudoSuave" }: { nome: NomeIcone; tamanho?: number; cor?: Cor }) {
  return <SymbolView name={SIMBOLOS[nome]} size={tamanho} tintColor={Cores[cor]} />;
}
