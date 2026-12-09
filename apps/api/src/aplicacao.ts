import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import type { Banco } from "@jaa/banco";
import { MAXIMO_EMPRESAS_CRIADAS_POR_CONTA, TAMANHO_MAXIMO_IMAGEM_BYTES } from "@jaa/contratos";
import Fastify, { type FastifyError, type FastifyServerOptions } from "fastify";
import { STATUS_CODES } from "node:http";
import type { Autenticacao } from "./features/autenticacao/autenticacao.js";
import { registrarRotasBetterAuth } from "./features/autenticacao/rotas/rotas-better-auth.js";
import { registrarRotasCredenciais } from "./features/autenticacao/rotas/rotas-credenciais.js";
import { registrarRotaTesteProtegido } from "./features/autenticacao/rotas/rotas-teste-protegido.js";
import { registrarRotasCatalogoPublico } from "./features/catalogo/rotas/rotas-catalogo-publico.js";
import { registrarRotasBloqueios } from "./features/bloqueios/rotas/rotas-bloqueios.js";
import { registrarRotasContatos } from "./features/contatos/rotas/rotas-contatos.js";
import { registrarRotasConversas } from "./features/conversas/rotas/rotas-conversas.js";
import { registrarRotasEmpresas } from "./features/empresas/rotas/rotas-empresas.js";
import { registrarRotasFuncionamento } from "./features/empresas/rotas/rotas-funcionamento.js";
import {
  geocodificadorIndisponivel,
  type GeocodificadorEndereco,
} from "./features/enderecos/lib/geocodificador.js";
import {
  criarCanalEventosEntregas,
  type CanalEventosEntregas,
} from "./features/entregas/lib/eventos-entregas.js";
import {
  criarMotorDeRotas,
  type MotorDeRotas,
} from "./features/entregas/lib/motor-rotas.js";
import { registrarRotasEntregas } from "./features/entregas/rotas/rotas-entregas.js";
import {
  alterarStatusPedidoAutorizado,
  executarAlteracaoStatusPedido,
} from "./features/pedidos/casos-de-uso/gerir-pedidos-empresa.js";
import { registrarRotasEnderecos } from "./features/enderecos/rotas/rotas-enderecos.js";
import {
  criarCanalEventosPedidos,
  type CanalEventosPedidos,
} from "./features/pedidos/lib/eventos-pedidos.js";
import { registrarRotasPedidos } from "./features/pedidos/rotas/rotas-pedidos.js";
import { registrarRotasPedidosEmpresa } from "./features/pedidos/rotas/rotas-pedidos-empresa.js";
import { registrarRotasCompraRapida } from "./features/pedidos/rotas/rotas-compra-rapida.js";
import { pixDiretoIndisponivel, type PixDireto } from "./features/pedidos/lib/pix-direto.js";
import { registrarRotasRecebimentoPix } from "./features/pix/rotas/rotas-recebimento-pix.js";
import type { Cifragem } from "./features/pagamentos/lib/cifragem.js";
import type { MercadoPagoNoServidor } from "./features/pagamentos/provedores/mercado-pago/mercado-pago-no-servidor.js";
import { criarRecebimentoCompraRapida } from "./features/pagamentos/casos-de-uso/recebimento-compra-rapida.js";
import type { DependenciasCobrancaMercadoPago } from "./features/pagamentos/casos-de-uso/cobranca-mercado-pago.js";
import { registrarRotasWebhooksPagamentos } from "./features/pagamentos/rotas/rotas-webhooks-pagamentos.js";
import { criarProvedorMercadoPago } from "./features/pagamentos/provedores/mercado-pago/provedor-mercado-pago.js";
import { comAtivacaoDaCentral } from "./features/pagamentos/provedores/pix-direto/ativacao-pix-direto.js";
import { criarProvedorPixDireto } from "./features/pagamentos/provedores/pix-direto/provedor-pix-direto.js";
import { criarRegistroProvedoresPagamento } from "./features/pagamentos/registro-provedores.js";
import { registrarRotasCentralPagamentos } from "./features/pagamentos/rotas/rotas-central-pagamentos.js";
import { registrarRotasCategorias } from "./features/produtos/rotas/rotas-categorias.js";
import { registrarRotasPersonalizacao } from "./features/produtos/rotas/rotas-personalizacao.js";
import { registrarRotasVisitantes } from "./features/visitantes/rotas/rotas-visitantes.js";
import { registrarRotasProdutosAdministracao } from "./features/produtos/rotas/rotas-produtos-administracao.js";
import { registrarRotasIdentidadePublica } from "./features/perfil/rotas/rotas-identidade-publica.js";
import { registrarRotasPerfil } from "./features/perfil/rotas/rotas-perfil.js";
import { registrarRotasAgendamentos } from "./features/agendamentos/rotas/rotas-agendamentos.js";
import { registrarRotasAgenda } from "./features/agendas/rotas/rotas-agenda.js";
import { registrarRotasEquipe } from "./features/equipe/rotas/rotas-equipe.js";
import { registrarRotasAtendimentos } from "./features/atendimentos/rotas/rotas-atendimentos.js";
import { registrarRotasFinanceiro } from "./features/financeiro/rotas/rotas-financeiro.js";
import { registrarRotasNotificacoes } from "./features/notificacoes/rotas/rotas-notificacoes.js";
import { registrarRotasDispositivosPush } from "./features/push/rotas/rotas-dispositivos-push.js";
import { registrarRotasPreferenciasPush } from "./features/push/rotas/rotas-preferencias-push.js";
import { comArquivosOficiais, registrarRotasArquivosOficiais } from "./features/oficiais/lib/arquivos-oficiais.js";
import { registrarRotasSuporte } from "./features/oficiais/rotas/rotas-suporte.js";
import { registrarRotasBusca } from "./features/busca/rotas/rotas-busca.js";
import { registrarRotasBuscaProfissionais } from "./features/profissionais/rotas/rotas-busca-profissionais.js";
import { registrarRotasPerfilProfissional } from "./features/profissionais/rotas/rotas-perfil-profissional.js";
import { registrarRotasIdentidades } from "./features/identidades/rotas/rotas-identidades.js";
import type { CanalEventosMensagens } from "./features/mensagens/lib/eventos-mensagens.js";
import { registrarRotasMensagens } from "./features/mensagens/rotas/rotas-mensagens.js";
import { registrarRotasUsuarios } from "./features/usuarios/rotas/rotas-usuarios.js";
import { confiancaNoProxy, type Ambiente } from "./lib/ambiente.js";
import type { RegistroAtividade } from "./lib/rotina-sob-demanda.js";
import { descreverErroSeguro } from "./lib/erro-seguro.js";
import {
  armazenamentoIndisponivel,
  armazenamentoPrivadoIndisponivel,
  type ArmazenamentoDeArquivos,
  type ArmazenamentoPrivado,
} from "./lib/armazenamento/armazenamento-arquivos.js";

interface DependenciasAplicacao {
  ambiente: Ambiente;
  banco: Banco;
  autenticacao: Autenticacao;
  eventosMensagens: CanalEventosMensagens;
  // Opcional: sem realtime de pedidos (ex.: teste focado em HTTP), os eventos caem num canal sem ouvintes.
  eventosPedidos?: CanalEventosPedidos;
  eventosEntregas?: CanalEventosEntregas;
  // Fronteira de geocodificação (endereço → coordenada SUGERIDA). Sem provedor configurado, o mapa
  // abre sem palpite: a confirmação do ponto continua sendo do cliente.
  geocodificador?: GeocodificadorEndereco;
  // Motor de rotas do Jaa. Sem provedor configurado, ele já cai na aproximação local (sem rede).
  motorRotas?: MotorDeRotas;
  // Fronteira com o storage. Sem credenciais, o upload é recusado com aviso claro (nunca "salvou" falso).
  armazenamento?: ArmazenamentoDeArquivos;
  // Bucket PRIVADO (imagens de conversa): leitura só por URL assinada.
  armazenamentoPrivado?: ArmazenamentoPrivado;
  // Quantas empresas uma conta pode CRIAR. Padrão = a regra do produto (`@jaa/contratos`); só os
  // testes de integração que montam várias empresas da mesma conta informam outro valor.
  maximoEmpresasCriadasPorConta?: number;
  // Atividade HTTP que as rotinas periódicas usam para deixar o banco dormir quando ninguém usa o Jaaa.
  atividade?: RegistroAtividade;
  // Fronteira com o Pix direto (Compra Rápida). Padrão: indisponível — a Compra Rápida fica fechada.
  pixDireto?: PixDireto;
  // Central de Pagamentos: cifragem dos tokens e o Mercado Pago montado no servidor (variáveis MERCADO_PAGO_*).
  // Sem os dois, o Mercado Pago não é registrado e não aparece.
  cifragemPagamentos?: Cifragem | null;
  mercadoPago?: MercadoPagoNoServidor | null;
  logger: FastifyServerOptions["logger"];
}

// Monta a aplicação HTTP sem abrir porta, para ser usada pelo servidor e pelos testes.
export async function criarAplicacao({
  ambiente,
  banco,
  autenticacao,
  eventosMensagens,
  eventosPedidos = criarCanalEventosPedidos(),
  eventosEntregas = criarCanalEventosEntregas(),
  geocodificador = geocodificadorIndisponivel,
  motorRotas = criarMotorDeRotas(null),
  armazenamento: armazenamentoRecebido = armazenamentoIndisponivel,
  armazenamentoPrivado = armazenamentoPrivadoIndisponivel,
  maximoEmpresasCriadasPorConta = MAXIMO_EMPRESAS_CRIADAS_POR_CONTA,
  atividade,
  pixDireto: pixDiretoRecebido = pixDiretoIndisponivel,
  cifragemPagamentos = null,
  mercadoPago = null,
  logger,
}: DependenciasAplicacao) {
  // A ATIVAÇÃO da Central vale em todo lugar que usa o Pix direto (Compra Rápida, página pública, pedidos).
  const pixDireto = comAtivacaoDaCentral(pixDiretoRecebido, banco);
  // Fotos OFICIAIS do Jaaa (ex.: avatar do Suporte) vêm com o projeto e são servidas por esta API.
  const armazenamento = comArquivosOficiais(armazenamentoRecebido, ambiente.BETTER_AUTH_URL);
  // Atrás do proxy da hospedagem, o IP do cliente vem de X-Forwarded-For — só do trecho confiável.
  const opcoes: FastifyServerOptions = { logger, trustProxy: confiancaNoProxy(ambiente) };
  const servidor = Fastify(opcoes);

  /*
   * Erro INESPERADO (5xx) nunca leva detalhe ao cliente nem dado ao log: o padrão do Fastify devolveria
   * `error.message`, que numa falha do Drizzle é o SQL com os PARÂMETROS (telefone, nome, token…) — e
   * com o banco fora do ar isso acontece em toda rota. Erros 4xx (validação, corpo grande demais…)
   * seguem o tratamento padrão, inalterados.
   */
  servidor.setErrorHandler((erro: FastifyError, requisicao, resposta) => {
    const status = typeof erro.statusCode === "number" && erro.statusCode >= 400 ? erro.statusCode : 500;
    if (status < 500) return resposta.send(erro);
    requisicao.log.error({ erro: descreverErroSeguro(erro) }, "Erro interno na requisição");
    return resposta.status(status).send({ statusCode: status, error: STATUS_CODES[status] ?? "Internal Server Error", message: "Erro interno." });
  });

  await servidor.register(cors, {
    origin: ambiente.ORIGENS_WEB_PERMITIDAS,
    credentials: true,
    // PUT é usado por rotas de substituição completa (base, ponto e horários do perfil profissional,
    // exceções de privacidade). Fora desta lista, o preflight do navegador bloqueia a chamada.
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  // Upload de imagens (foto de perfil, logo, imagem de produto). O limite de bytes é a primeira
  // barreira: o corpo nem é lido inteiro quando passa do teto.
  await servidor.register(multipart, {
    limits: { fileSize: TAMANHO_MAXIMO_IMAGEM_BYTES, files: 1 },
  });

  if (atividade) {
    /*
     * Na CHEGADA e no ENVIO da resposta (depois do commit do comando): a volta seguinte das rotinas já
     * enxerga o que ele criou. `onSend`, e não `onResponse`: se o cliente desiste no meio (rede móvel
     * instável), o Fastify termina o handler e o commit acontece, mas `onResponse` nunca dispara —
     * `onSend` dispara (verificado no Fastify 5). Healthchecks e preflight de CORS não tocam o banco nem
     * criam trabalho: não contam como atividade.
     */
    const contaComoAtividade = (requisicao: { method: string; routeOptions: { url?: string | undefined } }) => {
      const rota = requisicao.routeOptions.url;
      return requisicao.method !== "OPTIONS" && rota !== "/health" && rota !== "/saude";
    };
    servidor.addHook("onRequest", (requisicao, _resposta, concluir) => {
      if (contaComoAtividade(requisicao)) atividade.registrar();
      concluir();
    });
    servidor.addHook("onSend", (requisicao, _resposta, corpo, concluir) => {
      if (contaComoAtividade(requisicao)) atividade.registrar();
      concluir(null, corpo);
    });
  }

  servidor.decorateRequest("sessao", null);
  servidor.decorateRequest("identidadeAutenticada", null);

  servidor.get("/saude", async () => {
    return {
      status: "ok",
      servico: "jaa-api",
    };
  });

  // Healthcheck da hospedagem: diz só que o processo responde. Sem banco, sem segredo, sem versão.
  servidor.get("/health", async () => ({ status: "ok" }));

  registrarRotasBetterAuth(servidor, autenticacao, ambiente.BETTER_AUTH_URL);
  registrarRotasCredenciais(servidor, {
    banco,
    autenticacao,
    urlBase: ambiente.BETTER_AUTH_URL,
    otpPorEmailDisponivel: ambiente.OTP_EMAIL_ENTREGA === "desenvolvimento" || ambiente.OTP_EMAIL_ENTREGA === "resend",
  });
  registrarRotaTesteProtegido(servidor, autenticacao);
  registrarRotasUsuarios(servidor, { banco, autenticacao, armazenamento });
  /*
   * Central de Pagamentos → Compra Rápida: a mesma fronteira `PixDireto`, juntando o Pix direto (com a
   * ativação) e o Mercado Pago (liberação controlada, confirmação automática). A Compra Rápida abre com
   * QUALQUER provedor pronto. As rotas do Pix direto (`recebimento-pix`) continuam só com o Pix direto.
   */
  const dependenciasMercadoPago: DependenciasCobrancaMercadoPago | null =
    mercadoPago && cifragemPagamentos
      ? { banco, cifragem: cifragemPagamentos, mercadoPago, eventosPedidos, aoAvisar: (mensagem, dados) => servidor.log.warn(dados, mensagem) }
      : null;
  const recebimentoCompraRapida = criarRecebimentoCompraRapida({ pixDireto, mercadoPago: dependenciasMercadoPago }, banco);
  registrarRotasVisitantes(servidor, { banco, autenticacao, pixDireto: recebimentoCompraRapida });
  registrarRotasIdentidades(servidor, { banco, autenticacao, armazenamento });
  registrarRotasEmpresas(servidor, { banco, autenticacao, maximoEmpresasCriadasPorConta });
  registrarRotasFuncionamento(servidor, { banco, autenticacao });
  registrarRotasProdutosAdministracao(servidor, {
    banco,
    autenticacao,
    armazenamento,
  });
  registrarRotasCategorias(servidor, { banco, autenticacao });
  registrarRotasPersonalizacao(servidor, { banco, autenticacao });
  registrarRotasPerfil(servidor, { banco, autenticacao, armazenamento });
  registrarRotasIdentidadePublica(servidor, { banco, armazenamento });
  registrarRotasCatalogoPublico(servidor, { banco, autenticacao, armazenamento });
  registrarRotasEnderecos(servidor, { banco, autenticacao, geocodificador });
  registrarRotasPerfilProfissional(servidor, { banco, autenticacao, geocodificador });
  registrarRotasBuscaProfissionais(servidor, { banco, autenticacao, geocodificador });
  registrarRotasBusca(servidor, { banco, autenticacao, armazenamento });
  registrarRotasAgendamentos(servidor, { banco, autenticacao, eventosMensagens });
  registrarRotasAgenda(servidor, { banco, autenticacao });
  registrarRotasEquipe(servidor, { banco, autenticacao, eventosMensagens, urlPublica: (chave) => armazenamento.urlPublica(chave) });
  registrarRotasAtendimentos(servidor, { banco, autenticacao, eventosMensagens });
  registrarRotasFinanceiro(servidor, { banco, autenticacao, eventosMensagens });
  registrarRotasNotificacoes(servidor, { banco, autenticacao });
  registrarRotasDispositivosPush(servidor, { banco, autenticacao });
  registrarRotasPreferenciasPush(servidor, { banco, autenticacao });
  registrarRotasSuporte(servidor, { banco, armazenamento });
  registrarRotasArquivosOficiais(servidor);
  registrarRotasPedidos(servidor, {
    banco,
    autenticacao,
    eventosMensagens,
    eventosPedidos,
    eventosEntregas,
    urlPublica: (chave) => armazenamento.urlPublica(chave),
  });
  registrarRotasPedidosEmpresa(servidor, { banco, autenticacao, eventosPedidos, eventosEntregas, pixDireto: recebimentoCompraRapida });
  registrarRotasCompraRapida(servidor, { banco, autenticacao, eventosPedidos, pixDireto: recebimentoCompraRapida, armazenamento });
  registrarRotasRecebimentoPix(servidor, { banco, autenticacao, pixDireto });
  // Central de Pagamentos: só os provedores implementados — o Pix direto (mesma fronteira `PixDireto`) e,
  // com a aplicação configurada no servidor, o Mercado Pago (visível só às empresas liberadas).
  const provedoresPagamento = criarRegistroProvedoresPagamento([
    criarProvedorPixDireto({ banco, pixDireto }),
    ...(dependenciasMercadoPago ? [criarProvedorMercadoPago({ banco, mercadoPago: dependenciasMercadoPago.mercadoPago })] : []),
  ]);
  registrarRotasCentralPagamentos(servidor, { banco, autenticacao, provedoresPagamento, cifragem: cifragemPagamentos });
  if (dependenciasMercadoPago) registrarRotasWebhooksPagamentos(servidor, { ...dependenciasMercadoPago, autenticacao });
  registrarRotasEntregas(servidor, {
    banco,
    autenticacao,
    eventosEntregas,
    urlPublica: (chave) => armazenamento.urlPublica(chave),
    geocodificador,
    motorRotas,
    // Iniciar a saída avança cada pedido pronto pela MESMA máquina de estados da empresa (com
    // histórico, realtime e as validações de sempre) — nunca por atalho.
    avancarPedidoParaEntrega: async (usuarioId, empresaId, pedidoId) => {
      await alterarStatusPedidoAutorizado(
        { banco, eventosPedidos, eventosEntregas },
        usuarioId,
        empresaId,
        pedidoId,
        { tipo: "avancar", statusAtual: "pronto" },
      );
    },
    // Início pelo entregador: a saída já foi autorizada para ele; o pedido passa pela mesma máquina.
    avancarPedidoPeloEntregador: async (usuarioId, empresaId, pedidoId) => {
      await executarAlteracaoStatusPedido(
        { banco, eventosPedidos, eventosEntregas },
        usuarioId,
        empresaId,
        pedidoId,
        { tipo: "avancar", statusAtual: "pronto" },
      );
    },
    // Conclusão pelo entregador reutiliza integralmente a máquina de estados e seus efeitos.
    concluirPedidoPeloEntregador: async (
      usuarioId,
      empresaId,
      pedidoId,
      statusAtual,
    ) => {
      const resultado = await executarAlteracaoStatusPedido(
        { banco, eventosPedidos, eventosEntregas },
        usuarioId,
        empresaId,
        pedidoId,
        { tipo: "avancar", statusAtual },
      );
      return resultado.tipo === "alterado";
    },
  });
  registrarRotasContatos(servidor, { banco, autenticacao, armazenamento });
  registrarRotasConversas(servidor, { banco, autenticacao, armazenamento, eventosMensagens });
  registrarRotasMensagens(servidor, { banco, autenticacao, eventosMensagens, armazenamentoPrivado });
  registrarRotasBloqueios(servidor, { banco, autenticacao, eventosMensagens });

  return servidor;
}
