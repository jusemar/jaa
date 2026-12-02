import type { Banco } from "@jaa/banco";
import {
  AVISO_ENCAIXE_COM_RISCO,
  agendaEquipeSchema,
  agendamentoSchema,
  detalheAgendamentoSchema,
  detalheVinculoSchema,
  diasDisponiveisServicoSchema,
  diasParaReagendarSchema,
  disponibilidadeServicoSchema,
  equipePublicaSchema,
  listaVinculosSchema,
  servicosParaPropostaSchema,
  type ErroApi,
  listaAgendamentosPaginadaSchema,
  type VinculoProfissional,
} from "@jaa/contratos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as z from "zod";
import type { Autenticacao } from "../../autenticacao/autenticacao.js";
import { exigirIdentidadeAtuante, exigirIdentidadeAutenticada, obterIdentidadeExigida } from "../../autenticacao/lib/exigir-identidade-autenticada.js";
import {
  cancelarAgendamento,
  diasParaReagendar,
  encerrarAgendamento,
  horariosParaReagendar,
  obterAgendamento,
  reagendarAgendamento,
  type ResultadoGestao,
  listarAgendamentosUnificados,
} from "../../agendamentos/casos-de-uso/gerir-agendamento.js";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import type { CanalEventosMensagens } from "../../mensagens/lib/eventos-mensagens.js";
import { agendaDaEquipe, diasDaOferta, equipePublica, horariosDaOferta } from "../casos-de-uso/agenda-da-equipe.js";
import { agendarClienteNaEquipe, agendarNaEmpresa, type ResultadoAgendarNaEquipe } from "../casos-de-uso/agendar-na-equipe.js";
import {
  convidarProfissional,
  encerrarVinculo,
  listarVinculos,
  obterVinculo,
  proporCondicoes,
  responderPropostaVinculo,
  servicosParaProposta,
  type Contexto,
  type ResultadoVinculo,
} from "../casos-de-uso/negociar-vinculo.js";
import { empresaDaIdentidade, identidadeDaEmpresa } from "../repositorios/repositorio-vinculos.js";
import { resolverFotosVisiveis, type MontarUrlPublica } from "../../perfil/lib/visibilidade-foto.js";

function responder(resposta: FastifyReply, status: number, erro: ErroApi) {
  return resposta.code(status).send(erro);
}

const NAO_ENCONTRADO: ErroApi = { codigo: "VINCULO_NAO_ENCONTRADO", mensagem: "Vínculo não encontrado." };
const AGENDAMENTO_NAO_ENCONTRADO: ErroApi = { codigo: "AGENDAMENTO_NAO_ENCONTRADO", mensagem: "Agendamento não encontrado." };
const OFERTA_NAO_ENCONTRADA: ErroApi = { codigo: "OFERTA_NAO_ENCONTRADA", mensagem: "Este serviço não está disponível para agendamento." };

const parametrosEmpresa = z.object({ empresaId: z.uuid() });
const parametrosVinculoEmpresa = z.object({ empresaId: z.uuid(), vinculoId: z.uuid() });
const parametrosVinculo = z.object({ vinculoId: z.uuid() });
const parametrosOfertaEmpresa = z.object({ empresaId: z.uuid(), ofertaId: z.uuid() });
const parametrosOfertaPublica = z.object({ identidadeId: z.uuid(), ofertaId: z.uuid() });

function concluirVinculo(resposta: FastifyReply, resultado: ResultadoVinculo, criado = false) {
  switch (resultado.tipo) {
    case "ok":
      return resposta.code(criado ? 201 : 200).send(detalheVinculoSchema.parse(resultado.detalhe));
    case "nao-encontrado":
      return responder(resposta, 404, NAO_ENCONTRADO);
    case "profissional-nao-encontrado":
      return responder(resposta, 404, { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "Não encontramos uma pessoa com esse @usuario." });
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    case "proposta-invalida":
      return responder(resposta, 400, { codigo: "PROPOSTA_INVALIDA", mensagem: resultado.mensagem });
    case "proposta-desatualizada":
      return responder(resposta, 409, { codigo: "PROPOSTA_DESATUALIZADA", mensagem: "A proposta mudou enquanto você via. Confira a versão atual." });
    case "acao-invalida":
      return responder(resposta, 409, { codigo: "ACAO_DE_VINCULO_INVALIDA", mensagem: resultado.mensagem });
    case "vinculo-ja-existe":
      return responder(resposta, 409, { codigo: "VINCULO_JA_EXISTE", mensagem: "Já existe um vínculo em aberto com esta pessoa." });
  }
}

function concluirAgendamento(resposta: FastifyReply, resultado: ResultadoAgendarNaEquipe) {
  switch (resultado.tipo) {
    case "criado":
      return resposta.code(201).send(agendamentoSchema.parse(resultado.agendamento));
    case "ja-existente":
      return agendamentoSchema.parse(resultado.agendamento);
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    case "nao-encontrado":
      return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    case "oferta-nao-encontrada":
      return responder(resposta, 404, OFERTA_NAO_ENCONTRADA);
    case "horario-indisponivel":
      return responder(resposta, 409, { codigo: "HORARIO_INDISPONIVEL", mensagem: "Esse horário não está mais disponível. Escolha outro." });
    case "id-cliente-reutilizado":
      return responder(resposta, 409, { codigo: "ID_CLIENTE_REUTILIZADO", mensagem: "Essa confirmação já foi usada com outros dados." });
    case "comunicacao-bloqueada":
      return responder(resposta, 403, { codigo: "COMUNICACAO_BLOQUEADA", mensagem: "Não é possível agendar com esta empresa." });
    case "cliente-nao-encontrado":
      return responder(resposta, 404, { codigo: "IDENTIDADE_NAO_ENCONTRADA", mensagem: "Cliente não encontrado. Ele precisa ter conta no Jaaa." });
  }
}

function concluirGestao(resposta: FastifyReply, resultado: ResultadoGestao | Exclude<Awaited<ReturnType<typeof horariosParaReagendar>>, { tipo: "ok" }>) {
  switch (resultado.tipo) {
    case "ok":
      return detalheAgendamentoSchema.parse(resultado.detalhe);
    case "nao-encontrado":
      return responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
    case "transicao-invalida":
      return responder(resposta, 409, { codigo: "TRANSICAO_DE_AGENDAMENTO_INVALIDA", mensagem: "Este agendamento não permite mais essa ação." });
    case "prazo-encerrado":
      return responder(resposta, 409, { codigo: "PRAZO_ALTERACAO_AGENDAMENTO_ENCERRADO", mensagem: "O prazo para cancelar ou reagendar este agendamento já terminou." });
    case "ainda-nao-comecou":
      return responder(resposta, 409, { codigo: "AGENDAMENTO_AINDA_NAO_COMECOU", mensagem: "Só depois do horário marcado." });
    case "horario-indisponivel":
      return responder(resposta, 409, { codigo: "HORARIO_INDISPONIVEL", mensagem: resultado.mensagem ?? "Esse horário não está mais disponível. Escolha outro." });
    case "dados-invalidos":
      return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    case "fora-da-janela":
      return responder(resposta, 409, { codigo: "FORA_DA_JANELA_DE_CHEGADA", mensagem: "Avise que chegou perto do horário do atendimento." });
    case "risco":
      return responder(resposta, 409, { codigo: "ENCAIXE_COM_RISCO", mensagem: AVISO_ENCAIXE_COM_RISCO });
    case "recusado":
      return responder(resposta, 409, { codigo: resultado.codigo, mensagem: resultado.mensagem });
  }
}

/**
 * EQUIPE — vínculo profissional ↔ empresa, Agenda da Equipe e agendar na empresa.
 *
 * - EMPRESA (`/empresas/:empresaId/equipe/...`): a conta precisa operar a empresa com `ver-equipe` /
 *   `gerenciar-equipe` E a empresa precisa da capacidade `equipe` (sem ela: 404, como sem acesso).
 * - PROFISSIONAL (`/vinculos/...`): sempre a identidade PESSOAL da sessão; vínculo de outra pessoa = 404.
 * - PÚBLICO (`/publico/empresas/:identidadeId/equipe...`): só ofertas de vínculos ativos, sem nada interno.
 * - CLIENTE (`POST /agendamentos/equipe`): a identidade pessoal da sessão marca.
 */
export function registrarRotasEquipe(
  servidor: FastifyInstance,
  // `urlPublica`: a foto do perfil (a mesma das demais telas), sem novo armazenamento.
  dependencias: { banco: Banco; autenticacao: Autenticacao; eventosMensagens: CanalEventosMensagens; urlPublica?: MontarUrlPublica },
) {
  const { banco } = dependencias;
  const daPessoa = exigirIdentidadeAutenticada(dependencias);
  const atuante = exigirIdentidadeAtuante(dependencias);
  const comCard = { banco, eventosMensagens: dependencias.eventosMensagens };

  // O contexto de cada lado vem da SESSÃO e da ROTA; nada do corpo escolhe quem age.
  const daEmpresa = (requisicao: FastifyRequest, empresaId: string): Contexto => ({ lado: "empresa", usuarioId: obterIdentidadeExigida(requisicao).usuarioId, empresaId });
  const doProfissional = (requisicao: FastifyRequest): Contexto => {
    const { usuarioId, identidadeId } = obterIdentidadeExigida(requisicao);
    return { lado: "profissional", usuarioId, identidadeId };
  };

  /*
   * FOTO da OUTRA parte em cada vínculo: a que QUEM VÊ pode ver (empresa observa o profissional, o profissional
   * observa a empresa), pela mesma regra de privacidade do perfil. Nada de upload nem cópia: só a URL da chave.
   */
  async function comFotos<T extends VinculoProfissional>(vinculos: readonly T[]): Promise<T[]> {
    const urlPublica = dependencias.urlPublica;
    if (!urlPublica || vinculos.length === 0) return [...vinculos];
    const porObservador = new Map<string, string[]>();
    for (const vinculo of vinculos) {
      const observador = vinculo.lado === "empresa" ? vinculo.empresa.identidadeId : vinculo.profissional.identidadeId;
      porObservador.set(observador, [...(porObservador.get(observador) ?? []), vinculo.lado === "empresa" ? vinculo.profissional.identidadeId : vinculo.empresa.identidadeId]);
    }
    const fotos = new Map<string, Map<string, string>>();
    for (const [observador, ids] of porObservador) fotos.set(observador, await resolverFotosVisiveis(banco, observador, ids, urlPublica));
    return vinculos.map((vinculo) => {
      const doObservador = fotos.get(vinculo.lado === "empresa" ? vinculo.empresa.identidadeId : vinculo.profissional.identidadeId);
      return vinculo.lado === "empresa"
        ? { ...vinculo, profissional: { ...vinculo.profissional, fotoUrl: doObservador?.get(vinculo.profissional.identidadeId) ?? null } }
        : { ...vinculo, empresa: { ...vinculo.empresa, fotoUrl: doObservador?.get(vinculo.empresa.identidadeId) ?? null } };
    });
  }

  async function concluirComFotos(resposta: FastifyReply, resultado: ResultadoVinculo, criado = false) {
    if (resultado.tipo !== "ok") return concluirVinculo(resposta, resultado, criado);
    const [vinculo] = await comFotos([resultado.detalhe.vinculo]);
    return concluirVinculo(resposta, vinculo ? { ...resultado, detalhe: { ...resultado.detalhe, vinculo } } : resultado, criado);
  }

  /* ---------- Empresa: vínculos ---------- */

  servidor.get("/empresas/:empresaId/equipe/vinculos", { preHandler: daPessoa }, async (requisicao, resposta) => {
    const parametros = parametrosEmpresa.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 404, NAO_ENCONTRADO);
    const resultado = await listarVinculos(banco, daEmpresa(requisicao, parametros.data.empresaId));
    if (resultado.tipo !== "ok") return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    return listaVinculosSchema.parse({ ...resultado.lista, itens: await comFotos(resultado.lista.itens) });
  });

  servidor.post("/empresas/:empresaId/equipe/vinculos", { preHandler: daPessoa }, async (requisicao, resposta) => {
    const parametros = parametrosEmpresa.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 404, NAO_ENCONTRADO);
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    return concluirComFotos(resposta, await convidarProfissional(comCard, usuarioId, parametros.data.empresaId, requisicao.body), true);
  });

  // Serviços para montar o CONVITE: os da empresa e, se a @usuario já é de alguém, os dessa pessoa.
  servidor.get("/empresas/:empresaId/equipe/servicos", { preHandler: daPessoa }, async (requisicao, resposta) => {
    const parametros = parametrosEmpresa.safeParse(requisicao.params);
    const consulta = z.object({ nomeUsuario: z.string().max(40).optional() }).safeParse(requisicao.query);
    if (!parametros.success || !consulta.success) return responder(resposta, 404, NAO_ENCONTRADO);
    const resultado = await servicosParaProposta(banco, daEmpresa(requisicao, parametros.data.empresaId), { nomeUsuario: consulta.data.nomeUsuario ?? null });
    if (resultado.tipo !== "ok") return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    return servicosParaPropostaSchema.parse(resultado.servicos);
  });

  /* ---------- Os dois lados: detalhe e negociação de UM vínculo ---------- */

  const lados: ReadonlyArray<{ prefixo: string; parametros: z.ZodType<{ vinculoId: string; empresaId?: string }>; contexto: (requisicao: FastifyRequest, empresaId?: string) => Contexto }> = [
    { prefixo: "/empresas/:empresaId/equipe/vinculos/:vinculoId", parametros: parametrosVinculoEmpresa, contexto: (requisicao, empresaId) => daEmpresa(requisicao, empresaId ?? "") },
    { prefixo: "/vinculos/:vinculoId", parametros: parametrosVinculo, contexto: (requisicao) => doProfissional(requisicao) },
  ];

  for (const lado of lados) {
    const ler = (requisicao: FastifyRequest) => {
      const parametros = lado.parametros.safeParse(requisicao.params);
      return parametros.success ? { vinculoId: parametros.data.vinculoId, contexto: lado.contexto(requisicao, parametros.data.empresaId) } : null;
    };

    servidor.get(lado.prefixo, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = ler(requisicao);
      if (!alvo) return responder(resposta, 404, NAO_ENCONTRADO);
      return concluirComFotos(resposta, await obterVinculo(banco, alvo.contexto, alvo.vinculoId));
    });

    servidor.get(`${lado.prefixo}/servicos`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = ler(requisicao);
      if (!alvo) return responder(resposta, 404, NAO_ENCONTRADO);
      const resultado = await servicosParaProposta(banco, alvo.contexto, { vinculoId: alvo.vinculoId });
      if (resultado.tipo !== "ok") return responder(resposta, 404, NAO_ENCONTRADO);
      return servicosParaPropostaSchema.parse(resultado.servicos);
    });

    servidor.post(`${lado.prefixo}/propostas`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = ler(requisicao);
      if (!alvo) return responder(resposta, 404, NAO_ENCONTRADO);
      return concluirComFotos(resposta, await proporCondicoes(comCard, alvo.contexto, alvo.vinculoId, requisicao.body), true);
    });

    for (const acao of ["aceitar", "recusar", "retirar"] as const) {
      servidor.post(`${lado.prefixo}/${acao}`, { preHandler: daPessoa }, async (requisicao, resposta) => {
        const alvo = ler(requisicao);
        if (!alvo) return responder(resposta, 404, NAO_ENCONTRADO);
        return concluirComFotos(resposta, await responderPropostaVinculo(comCard, alvo.contexto, alvo.vinculoId, acao, requisicao.body));
      });
    }

    servidor.post(`${lado.prefixo}/encerrar`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const alvo = ler(requisicao);
      if (!alvo) return responder(resposta, 404, NAO_ENCONTRADO);
      return concluirComFotos(resposta, await encerrarVinculo(comCard, alvo.contexto, alvo.vinculoId, requisicao.body));
    });
  }

  /* ---------- Profissional: os vínculos dele ---------- */

  servidor.get("/vinculos", { preHandler: daPessoa }, async (requisicao) => {
    const resultado = await listarVinculos(banco, doProfissional(requisicao));
    return listaVinculosSchema.parse(resultado.tipo === "ok" ? { ...resultado.lista, itens: await comFotos(resultado.lista.itens) } : { itens: [] });
  });

  /* ---------- Empresa: Agenda da Equipe e atendimentos ---------- */

  servidor.get("/empresas/:empresaId/equipe/agenda", { preHandler: daPessoa }, async (requisicao, resposta) => {
    const parametros = parametrosEmpresa.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const resultado = await agendaDaEquipe(banco, usuarioId, parametros.data.empresaId, requisicao.query, new Date(), dependencias.urlPublica);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    if (resultado.tipo === "nao-encontrado") return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    resposta.header("cache-control", "no-store");
    return agendaEquipeSchema.parse(resultado.agenda);
  });

  // Agenda UNIFICADA (Próximos/Histórico): os atendimentos dos profissionais pela empresa + os diretos da agenda dela.
  servidor.get("/empresas/:empresaId/equipe/agendamentos", { preHandler: daPessoa }, async (requisicao, resposta) => {
    const parametros = parametrosEmpresa.safeParse(requisicao.params);
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    const empresa = parametros.success && (await autorizarEmpresa(banco, usuarioId, parametros.data.empresaId, "ver-equipe")) ? await identidadeDaEmpresa(banco, parametros.data.empresaId) : null;
    if (!empresa) return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    const resultado = await listarAgendamentosUnificados(banco, empresa.id, requisicao.query);
    if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
    resposta.header("cache-control", "no-store");
    return listaAgendamentosPaginadaSchema.parse(resultado.lista);
  });

  // A recepção marca um cliente com conta (achado pela @usuario/Contatos).
  servidor.post("/empresas/:empresaId/equipe/agendamentos", { preHandler: daPessoa }, async (requisicao, resposta) => {
    const parametros = parametrosEmpresa.safeParse(requisicao.params);
    if (!parametros.success) return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Empresa não encontrada." });
    const { usuarioId } = obterIdentidadeExigida(requisicao);
    return concluirAgendamento(resposta, await agendarClienteNaEquipe(comCard, usuarioId, parametros.data.empresaId, requisicao.body));
  });

  for (const [caminho, consultar, schema] of [
    ["horarios", horariosDaOferta, disponibilidadeServicoSchema],
    ["dias", diasDaOferta, diasDisponiveisServicoSchema],
  ] as const) {
    // Horários para a RECEPÇÃO (sem a antecedência mínima, que é do cliente).
    servidor.get(`/empresas/:empresaId/equipe/ofertas/:ofertaId/${caminho}`, { preHandler: daPessoa }, async (requisicao, resposta) => {
      const parametros = parametrosOfertaEmpresa.safeParse(requisicao.params);
      if (!parametros.success) return responder(resposta, 404, OFERTA_NAO_ENCONTRADA);
      const { usuarioId } = obterIdentidadeExigida(requisicao);
      if (!(await autorizarEmpresa(banco, usuarioId, parametros.data.empresaId, "gerenciar-equipe"))) return responder(resposta, 404, OFERTA_NAO_ENCONTRADA);
      const resultado = await consultar(banco, { empresaId: parametros.data.empresaId }, parametros.data.ofertaId, requisicao.query, "empresa");
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      if (resultado.tipo === "oferta-nao-encontrada") return responder(resposta, 404, OFERTA_NAO_ENCONTRADA);
      resposta.header("cache-control", "no-store");
      return schema.parse("disponibilidade" in resultado ? resultado.disponibilidade : resultado.dias);
    });

    // Horários PÚBLICOS (todas as regras do cliente).
    servidor.get(`/publico/empresas/:identidadeId/equipe/ofertas/:ofertaId/${caminho}`, async (requisicao, resposta) => {
      const parametros = parametrosOfertaPublica.safeParse(requisicao.params);
      if (!parametros.success) return responder(resposta, 404, OFERTA_NAO_ENCONTRADA);
      const resultado = await consultar(banco, { empresaIdentidadeId: parametros.data.identidadeId }, parametros.data.ofertaId, requisicao.query, "cliente");
      if (resultado.tipo === "dados-invalidos") return responder(resposta, 400, { codigo: "DADOS_INVALIDOS", mensagem: resultado.mensagem });
      if (resultado.tipo === "oferta-nao-encontrada") return responder(resposta, 404, OFERTA_NAO_ENCONTRADA);
      resposta.header("cache-control", "no-store");
      return schema.parse("disponibilidade" in resultado ? resultado.disponibilidade : resultado.dias);
    });
  }

  /*
   * A empresa administra SÓ os atendimentos marcados por ela (o lado "empresa" no agendamento): ver,
   * cancelar, reagendar, concluir e "não compareceu". Atendimento de outra empresa ou do profissional = 404.
   * Duas portas, as mesmas regras: pelo id da empresa na rota (`/empresas/:empresaId/equipe/...`) ou pela
   * identidade EMPRESARIAL atuante (`/equipe/...`, a que os apps usam no detalhe e no card da conversa).
   */
  const portas: ReadonlyArray<{ prefixo: string; preHandler: typeof daPessoa; empresaDe: (requisicao: FastifyRequest) => Promise<string | null> }> = [
    {
      prefixo: "/empresas/:empresaId/equipe/agendamentos/:agendamentoId",
      preHandler: daPessoa,
      empresaDe: async (requisicao) => z.object({ empresaId: z.uuid() }).safeParse(requisicao.params).data?.empresaId ?? null,
    },
    {
      prefixo: "/equipe/agendamentos/:agendamentoId",
      preHandler: atuante,
      empresaDe: async (requisicao) => {
        const { identidadeId, tipoIdentidade } = obterIdentidadeExigida(requisicao);
        return tipoIdentidade === "empresarial" ? empresaDaIdentidade(banco, identidadeId) : null;
      },
    },
  ];

  for (const porta of portas) {
    async function ladoDaEmpresa(requisicao: FastifyRequest, resposta: FastifyReply, permissao: "ver-equipe" | "gerenciar-equipe") {
      const agendamento = z.object({ agendamentoId: z.uuid() }).safeParse(requisicao.params);
      const empresaId = await porta.empresaDe(requisicao);
      const { usuarioId } = obterIdentidadeExigida(requisicao);
      const empresa = agendamento.success && empresaId && (await autorizarEmpresa(banco, usuarioId, empresaId, permissao)) ? await identidadeDaEmpresa(banco, empresaId) : null;
      if (!agendamento.success || !empresa) {
        responder(resposta, 404, AGENDAMENTO_NAO_ENCONTRADO);
        return null;
      }
      return { lado: { papel: "empresa" as const, identidadeId: empresa.id }, agendamentoId: agendamento.data.agendamentoId };
    }

    servidor.get(porta.prefixo, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const alvo = await ladoDaEmpresa(requisicao, resposta, "ver-equipe");
      return alvo ? concluirGestao(resposta, await obterAgendamento(banco, alvo.lado, alvo.agendamentoId)) : resposta;
    });

    servidor.get(`${porta.prefixo}/horarios`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const alvo = await ladoDaEmpresa(requisicao, resposta, "gerenciar-equipe");
      if (!alvo) return resposta;
      const resultado = await horariosParaReagendar(banco, alvo.lado, alvo.agendamentoId, requisicao.query);
      if (resultado.tipo !== "ok") return concluirGestao(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return disponibilidadeServicoSchema.parse(resultado.disponibilidade);
    });

    servidor.get(`${porta.prefixo}/dias`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const alvo = await ladoDaEmpresa(requisicao, resposta, "gerenciar-equipe");
      if (!alvo) return resposta;
      const resultado = await diasParaReagendar(banco, alvo.lado, alvo.agendamentoId, requisicao.query);
      if (resultado.tipo !== "ok") return concluirGestao(resposta, resultado);
      resposta.header("cache-control", "no-store");
      return diasParaReagendarSchema.parse(resultado.dias);
    });

    servidor.post(`${porta.prefixo}/cancelar`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const alvo = await ladoDaEmpresa(requisicao, resposta, "gerenciar-equipe");
      return alvo ? concluirGestao(resposta, await cancelarAgendamento(comCard, alvo.lado, alvo.agendamentoId, new Date(), requisicao.body)) : resposta;
    });

    servidor.post(`${porta.prefixo}/reagendar`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
      const alvo = await ladoDaEmpresa(requisicao, resposta, "gerenciar-equipe");
      return alvo ? concluirGestao(resposta, await reagendarAgendamento(comCard, alvo.lado, alvo.agendamentoId, requisicao.body)) : resposta;
    });

    for (const [caminho, final] of [
      ["concluir", "concluido"],
      ["nao-compareceu", "nao_compareceu"],
    ] as const) {
      servidor.post(`${porta.prefixo}/${caminho}`, { preHandler: porta.preHandler }, async (requisicao, resposta) => {
        const alvo = await ladoDaEmpresa(requisicao, resposta, "gerenciar-equipe");
        return alvo ? concluirGestao(resposta, await encerrarAgendamento(comCard, alvo.lado, alvo.agendamentoId, final, new Date(), { entrada: requisicao.body, operadorUsuarioId: obterIdentidadeExigida(requisicao).usuarioId })) : resposta;
      });
    }
  }

  /* ---------- Público e cliente ---------- */

  servidor.get("/publico/empresas/:identidadeId/equipe", async (requisicao, resposta) => {
    const parametros = z.object({ identidadeId: z.uuid() }).safeParse(requisicao.params);
    const equipe = parametros.success ? await equipePublica(banco, parametros.data.identidadeId, new Date(), dependencias.urlPublica) : null;
    if (!equipe) return responder(resposta, 404, { codigo: "EMPRESA_NAO_ENCONTRADA", mensagem: "Esta empresa não agenda pela equipe." });
    return equipePublicaSchema.parse(equipe);
  });

  servidor.post("/agendamentos/equipe", { preHandler: atuante }, async (requisicao, resposta) => {
    const { identidadeId, usuarioId, tipoIdentidade } = obterIdentidadeExigida(requisicao);
    if (tipoIdentidade !== "pessoal") return responder(resposta, 403, { codigo: "IDENTIDADE_NAO_AUTORIZADA", mensagem: "Para agendar, use sua conta pessoal." });
    return concluirAgendamento(resposta, await agendarNaEmpresa(comCard, identidadeId, requisicao.body, { operadorUsuarioId: usuarioId }));
  });
}
