import { criarConexaoBanco } from "@jaa/banco";
import { criarAplicacao } from "./aplicacao.js";
import { criarAutenticacao } from "./features/autenticacao/autenticacao.js";
import { criarEntregadorOtp } from "./features/autenticacao/entrega-otp/entregador-otp.js";
import { criarEntregadorOtpEmail } from "./features/autenticacao/entrega-otp/entregador-otp-email.js";
import { criarAvisoSessoesEncerradas } from "./features/autenticacao/lib/sessoes-encerradas.js";
import { criarCanalEventosMensagens } from "./features/mensagens/lib/eventos-mensagens.js";
import { criarGeocodificadorMapbox } from "./features/enderecos/lib/geocodificador-mapbox.js";
import { geocodificadorIndisponivel } from "./features/enderecos/lib/geocodificador.js";
import { criarCanalEventosEntregas } from "./features/entregas/lib/eventos-entregas.js";
import { criarMotorDeRotas } from "./features/entregas/lib/motor-rotas.js";
import { criarProvedorMapbox } from "./features/entregas/lib/provedores/provedor-mapbox.js";
import { iniciarRotinaDespacho } from "./features/entregas/lib/rotina-despacho.js";
import { iniciarRotinaVisitantes } from "./features/visitantes/lib/rotina-visitantes.js";
import { iniciarRotinaLembretes } from "./features/agendamentos/lib/rotina-lembretes.js";
import { iniciarRotinaRetencaoNotificacoes } from "./features/notificacoes/lib/rotina-retencao-notificacoes.js";
import { criarCanalEventosPedidos } from "./features/pedidos/lib/eventos-pedidos.js";
import { pixDiretoIndisponivel, somenteParaEmpresas } from "./features/pedidos/lib/pix-direto.js";
import { criarCifragem, lerChaveCifragem } from "./features/pagamentos/lib/cifragem.js";
import { criarClienteOauthMercadoPago } from "./features/pagamentos/provedores/mercado-pago/cliente-oauth-mercado-pago.js";
import { criarClienteOrdersMercadoPago } from "./features/pagamentos/provedores/mercado-pago/cliente-orders-mercado-pago.js";
import type { MercadoPagoNoServidor } from "./features/pagamentos/provedores/mercado-pago/mercado-pago-no-servidor.js";
import { iniciarRotinaPagamentos } from "./features/pagamentos/lib/rotina-pagamentos.js";
import { criarPixDireto } from "./features/pix/lib/pix-direto-banco.js";
import { NOMES_VARIAVEIS_ARMAZENAMENTO, carregarAmbiente, exigirBancoLocalForaDeProducao, situacaoArmazenamentoPrivado, situacaoArmazenamentoPublico } from "./lib/ambiente.js";
import { criarArmazenamento, criarArmazenamentoPrivado } from "./lib/armazenamento/criar-armazenamento.js";
import { criarRegistroAtividade } from "./lib/rotina-sob-demanda.js";
import { configurarRealtime } from "./realtime/configurar-realtime.js";
import { criarProvedorExpo } from "./features/push/lib/provedor-expo.js";
import { criarServicoPush } from "./features/push/lib/servico-push.js";
import { descreverErroSeguro } from "./lib/erro-seguro.js";

const ambiente = carregarAmbiente();
exigirBancoLocalForaDeProducao(ambiente);
const conexao = criarConexaoBanco(ambiente.DATABASE_URL);
const sessoesEncerradas = criarAvisoSessoesEncerradas();
// Sem atividade HTTP, as rotinas periódicas só consultam o banco quando algo vence (o Neon pode suspender).
const atividade = criarRegistroAtividade();
const eventosMensagens = criarCanalEventosMensagens();
const eventosPedidos = criarCanalEventosPedidos();
const eventosEntregas = criarCanalEventosEntregas();
// O mesmo token server-side das rotas atende a geocodificação; nunca é enviado ao navegador.
const geocodificador = ambiente.MAPBOX_TOKEN
  ? criarGeocodificadorMapbox({ token: ambiente.MAPBOX_TOKEN, urlBase: ambiente.MAPBOX_URL })
  : geocodificadorIndisponivel;

/*
 * Motor de rotas: com MAPBOX_TOKEN, o Jaa calcula sequência e percurso reais; sem ele, NENHUMA
 * chamada externa acontece e a operação segue na aproximação local determinística.
 */
const motorRotas = criarMotorDeRotas(
  ambiente.MAPBOX_TOKEN ? criarProvedorMapbox({ token: ambiente.MAPBOX_TOKEN, urlBase: ambiente.MAPBOX_URL }) : null,
);

const autenticacao = criarAutenticacao({
  banco: conexao.banco,
  ambiente,
  entregadorOtp: criarEntregadorOtp(ambiente),
  entregadorOtpEmail: criarEntregadorOtpEmail(ambiente),
  sessoesEncerradas,
});

// Central de Pagamentos. Chave inválida derruba a subida (melhor que gravar token que ninguém decifra).
const cifragemPagamentos = ambiente.PAGAMENTOS_CHAVE_CIFRAGEM ? criarCifragem(lerChaveCifragem(ambiente.PAGAMENTOS_CHAVE_CIFRAGEM)) : null;
const variaveisMercadoPago = [ambiente.MERCADO_PAGO_CLIENT_ID, ambiente.MERCADO_PAGO_CLIENT_SECRET, ambiente.MERCADO_PAGO_REDIRECT_URI];
// O ambiente já garante: teste só fora de produção, produção só em produção (MERCADO_PAGO_AMBIENTE).
const mercadoPago: MercadoPagoNoServidor | null =
  ambiente.MERCADO_PAGO_CLIENT_ID && ambiente.MERCADO_PAGO_CLIENT_SECRET && ambiente.MERCADO_PAGO_REDIRECT_URI && ambiente.MERCADO_PAGO_AMBIENTE && cifragemPagamentos
    ? {
        oauth: criarClienteOauthMercadoPago({
          clientId: ambiente.MERCADO_PAGO_CLIENT_ID,
          clientSecret: ambiente.MERCADO_PAGO_CLIENT_SECRET,
          redirectUri: ambiente.MERCADO_PAGO_REDIRECT_URI,
          credenciaisDeTeste: ambiente.MERCADO_PAGO_AMBIENTE === "teste",
        }),
        orders: criarClienteOrdersMercadoPago(),
        modoTeste: ambiente.MERCADO_PAGO_AMBIENTE === "teste",
        liberacaoGeral: ambiente.MERCADO_PAGO_LIBERACAO === "todas",
        empresasLiberadas: new Set(ambiente.MERCADO_PAGO_EMPRESAS),
        empresasBloqueadas: new Set(ambiente.MERCADO_PAGO_EMPRESAS_BLOQUEADAS),
        novasCobrancas: ambiente.MERCADO_PAGO_NOVAS_COBRANCAS === "ativas",
        segredoWebhook: ambiente.MERCADO_PAGO_WEBHOOK_SECRET ?? null,
      }
    : null;

const servidor = await criarAplicacao({
  ambiente,
  banco: conexao.banco,
  autenticacao,
  eventosMensagens,
  eventosPedidos,
  eventosEntregas,
  geocodificador,
  motorRotas,
  armazenamento: criarArmazenamento(ambiente),
  armazenamentoPrivado: criarArmazenamentoPrivado(ambiente),
  atividade,
  // Compra Rápida só abre com o Pix direto ligado de propósito; o padrão (produção) é fechada.
  pixDireto: ambiente.COMPRA_RAPIDA_PIX === "direto" ? somenteParaEmpresas(criarPixDireto(conexao.banco), ambiente.COMPRA_RAPIDA_PIX_EMPRESAS) : pixDiretoIndisponivel,
  cifragemPagamentos,
  mercadoPago,
  logger: true,
});

// Só NOMES, nunca valores: Mercado Pago configurado pela metade fica fora da Central.
if (!mercadoPago && variaveisMercadoPago.some(Boolean)) {
  servidor.log.warn("Mercado Pago configurado pela metade: preencha MERCADO_PAGO_CLIENT_ID, MERCADO_PAGO_CLIENT_SECRET, MERCADO_PAGO_REDIRECT_URI, MERCADO_PAGO_AMBIENTE e PAGAMENTOS_CHAVE_CIFRAGEM. Até lá ele não aparece na Central.");
}
if (mercadoPago) {
  // Só a situação (quantas empresas, interruptores), nunca ids nem segredos.
  servidor.log.info(
    { ambiente: mercadoPago.modoTeste ? "teste" : "producao", liberacao: mercadoPago.liberacaoGeral ? "todas" : "lista", empresasLiberadas: mercadoPago.empresasLiberadas.size, empresasBloqueadas: mercadoPago.empresasBloqueadas.size, novasCobrancas: mercadoPago.novasCobrancas, webhook: mercadoPago.segredoWebhook !== null },
    "Mercado Pago montado",
  );
}

// Só NOMES de variáveis no aviso, nunca valores. (Em produção, configuração parcial nem chega aqui.)
if (situacaoArmazenamentoPublico(ambiente) === "parcial") {
  servidor.log.warn(
    `Armazenamento R2 PÚBLICO configurado pela metade: preencha ${NOMES_VARIAVEIS_ARMAZENAMENTO.publico.join(", ")}. Até lá o envio de imagens responde 503.`,
  );
}
if (situacaoArmazenamentoPrivado(ambiente) === "parcial") {
  servidor.log.warn(
    `Armazenamento R2 PRIVADO configurado pela metade: preencha ${NOMES_VARIAVEIS_ARMAZENAMENTO.privado.join(", ")}. Até lá ele fica indisponível.`,
  );
}

configurarRealtime(servidor, {
  autenticacao,
  banco: conexao.banco,
  sessoesEncerradas,
  eventosMensagens,
  eventosPedidos,
  eventosEntregas,
  origensPermitidas: ambiente.ORIGENS_WEB_PERMITIDAS,
});

/*
 * Fechamento por TEMPO das saídas em formação: o prazo vive no banco, esta rotina só processa o que
 * venceu. Na primeira volta ela também recupera o que venceu enquanto a API esteve fora do ar.
 */
const rotinaDespacho = iniciarRotinaDespacho({
  banco: conexao.banco,
  eventosEntregas,
  motorRotas,
  aoFalhar: (erro) => servidor.log.error({ erro: descreverErroSeguro(erro) }, "Falha na rotina de despacho"),
}, undefined, atividade);
void rotinaDespacho.executarAgora();

/*
 * Visitantes do Link do Jaa: 24 h sem atividade e a conta temporária expira (o histórico que outras
 * pessoas já receberam fica). O prazo vive no banco; esta rotina só limpa o que venceu.
 */
const rotinaVisitantes = iniciarRotinaVisitantes({
  banco: conexao.banco,
  sessoesEncerradas,
  aoFalhar: (erro) => servidor.log.error({ erro: descreverErroSeguro(erro) }, "Falha ao expirar visitantes"),
}, undefined, atividade);
void rotinaVisitantes.executarAgora();

/*
 * Lembretes de agendamento (24 h / 1 h antes, para o cliente): o momento vive no banco; esta rotina só
 * grava e entrega o que já está na hora — uma vez só por ocorrência, mesmo com retry.
 */
const rotinaLembretes = iniciarRotinaLembretes({
  banco: conexao.banco,
  eventosMensagens,
  aoFalhar: (erro) => servidor.log.error({ erro: descreverErroSeguro(erro) }, "Falha ao processar lembretes de agendamento"),
}, undefined, atividade);
void rotinaLembretes.executarAgora();

/*
 * Central de notificações = avisos recentes: 20 por destinatário, por até 30 dias. A gravação já mantém
 * as 20; esta rotina apaga o que passou dos 30 dias (no banco), mesmo sem ninguém abrir a central.
 */
const rotinaRetencaoNotificacoes = iniciarRotinaRetencaoNotificacoes({
  banco: conexao.banco,
  aoFalhar: (erro) => servidor.log.error({ erro: descreverErroSeguro(erro) }, "Falha ao aplicar a retenção das notificações"),
}, undefined, atividade);
void rotinaRetencaoNotificacoes.executarAgora();

/*
 * PAGAMENTOS POR PROVEDOR (Mercado Pago): retoma os webhooks pendentes (inclusive os gravados antes de uma
 * queda da API) e concilia as cobranças em aberto. Sob demanda: sem uso, só na próxima notificação a retentar.
 */
const rotinaPagamentos =
  mercadoPago && cifragemPagamentos
    ? iniciarRotinaPagamentos(
        {
          banco: conexao.banco,
          cifragem: cifragemPagamentos,
          mercadoPago,
          eventosPedidos,
          aoAvisar: (mensagem, dados) => servidor.log.warn(dados, mensagem),
          aoFalhar: (erro) => servidor.log.error({ erro: descreverErroSeguro(erro) }, "Falha na rotina de pagamentos"),
        },
        atividade,
      )
    : null;
void rotinaPagamentos?.executarAgora();

/*
 * PUSH no celular: outro assinante dos avisos que o Jaaa já dá (nova mensagem, agendamento, lembrete).
 * Desligado por padrão (PUSH_ENTREGA=desativado): nenhuma chamada externa até ser configurado.
 */
const servicoPush =
  ambiente.PUSH_ENTREGA === "expo"
    ? criarServicoPush({
        banco: conexao.banco,
        eventosMensagens,
        provedor: criarProvedorExpo({ tokenDeAcesso: ambiente.EXPO_ACCESS_TOKEN }),
        aoFalhar: (erro) => servidor.log.error({ erro: descreverErroSeguro(erro) }, "Falha ao enviar push"),
      })
    : null;
servidor.log.info(`Push no celular: ${servicoPush ? "Expo Push Service" : "desativado (PUSH_ENTREGA)"}.`);

servidor.addHook("onClose", async () => {
  rotinaDespacho.encerrar();
  rotinaVisitantes.encerrar();
  rotinaLembretes.encerrar();
  rotinaRetencaoNotificacoes.encerrar();
  rotinaPagamentos?.encerrar();
  await servicoPush?.encerrar();
  await conexao.encerrar();
});

// A hospedagem encerra o processo com SIGTERM a cada novo deploy: fecha conexões e o pool antes de sair.
for (const sinal of ["SIGTERM", "SIGINT"] as const) {
  process.once(sinal, () => {
    void servidor.close().finally(() => process.exit(0));
  });
}

const iniciar = async () => {
  try {
    await servidor.listen({
      port: ambiente.PORT ?? 3333,
      host: "0.0.0.0",
    });
  } catch (erro) {
    servidor.log.error(erro);
    process.exit(1);
  }
};

void iniciar();
