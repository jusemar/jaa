import type { Banco } from "@jaa/banco";
import { agendamentos, agendas, vinculosProfissionais } from "@jaa/banco/schema";
import {
  consultaAgendaEquipeSchema,
  consultaDiasDisponiveisSchema,
  consultaDisponibilidadeSchema,
  inicioDoDia,
  instanteDoHorarioLocal,
  minutosDoDia,
  somarDias,
  type AgendaEquipe,
  type DiasDisponiveisServico,
  type DisponibilidadeServico,
  type EquipePublica,
  type ItemAgendaEquipe,
  type OfertaPublica,
  type PapelNoAgendamento,
} from "@jaa/contratos";
import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { autorizarEmpresa } from "../../empresas/lib/autorizacao-empresas.js";
import { serializarAgendamento } from "../../agendamentos/lib/serializar-agendamento.js";
import { buscarAgendaDaIdentidade } from "../../agendas/repositorios/repositorio-agendas.js";
import { fimOcupado, listarAgendamentosComPartes, listarBloqueiosEntre } from "../../agendamentos/repositorios/repositorio-agendamentos.js";
import { diasComHorarioNoMes, horariosLivresDoServico } from "../../profissionais/casos-de-uso/consultar-disponibilidade.js";
import { janelaDeDatas } from "../../profissionais/lib/motor-disponibilidade.js";
import { lerConfiguracaoAgenda } from "../../profissionais/repositorios/repositorio-agenda.js";
import {
  buscarOfertaVigente,
  identidadeDaEmpresa,
  listarOfertasVigentesDaEmpresa,
  listarPropostasDosVinculos,
  listarVinculosDaEmpresa,
  type OfertaVigenteRegistro,
} from "../repositorios/repositorio-vinculos.js";
import { empresaQueAgendaPelaEquipe, motorDaOferta } from "./agendar-na-equipe.js";
import { resolverFotosVisiveis, type MontarUrlPublica } from "../../perfil/lib/visibilidade-foto.js";

/*
 * AGENDA DA EQUIPE (empresa com `equipe`, permissão `ver-equipe`) e a EQUIPE PÚBLICA (quem agenda).
 *
 * PRIVACIDADE, garantida AQUI (o cliente só desenha o que vem): a empresa recebe completos apenas os
 * atendimentos marcados POR ELA. O resto do tempo ocupado do profissional — atendimento próprio, outra
 * empresa, bloqueio — sai como `{ tipo: "indisponivel", inicio, fim }`, sem cliente, serviço, preço, motivo
 * nem de quem é. A consulta desses trechos nem lê essas colunas.
 */

type SemAcesso = { tipo: "nao-encontrado" };
type DadosInvalidos = { tipo: "dados-invalidos"; mensagem: string };

export async function agendaDaEquipe(
  banco: Banco,
  usuarioId: string,
  empresaId: string,
  consulta: unknown,
  agora = new Date(),
  urlPublica?: MontarUrlPublica,
): Promise<{ tipo: "ok"; agenda: AgendaEquipe } | SemAcesso | DadosInvalidos> {
  if (!(await autorizarEmpresa(banco, usuarioId, empresaId, "ver-equipe"))) return { tipo: "nao-encontrado" };
  const lida = consultaAgendaEquipeSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Consulta inválida." };
  const { de, dias, vinculoId } = lida.data;

  const empresa = await identidadeDaEmpresa(banco, empresaId);
  if (!empresa) return { tipo: "nao-encontrado" };
  const todos = await listarVinculosDaEmpresa(banco, empresaId);
  const fuso = todos[0]?.fusoHorario ?? "America/Sao_Paulo";
  const ate = somarDias(de, dias - 1);
  const inicio = inicioDoDia(de, fuso);
  const fim = inicioDoDia(somarDias(de, dias), fuso);

  // Os atendimentos DESTA empresa no período (todos os estados: a recepção vê cancelados e concluídos também).
  const proprios = await banco
    .select({ id: agendamentos.id, vinculoId: agendamentos.vinculoId })
    .from(agendamentos)
    .innerJoin(vinculosProfissionais, eq(vinculosProfissionais.id, agendamentos.vinculoId))
    .where(and(eq(vinculosProfissionais.empresaId, empresaId), lt(agendamentos.inicio, fim), gt(agendamentos.fim, inicio)));

  // Quem aparece: os vínculos ATIVOS e os já finalizados que ainda têm atendimento desta empresa no período.
  const comAtendimento = new Set(proprios.map((item) => item.vinculoId));
  const vinculos = todos.filter(
    (linha) => (linha.vinculo.status === "ativo" || comAtendimento.has(linha.vinculo.id)) && (!vinculoId || linha.vinculo.id === vinculoId) && linha.vinculo.status !== "em_negociacao",
  );
  if (vinculoId && vinculos.length === 0 && !todos.some((linha) => linha.vinculo.id === vinculoId)) return { tipo: "nao-encontrado" };

  const pessoas = [...new Set(vinculos.map((linha) => linha.profissional.identidadeId))];
  const [detalhados, outros, agendasDasPessoas, propostas] = await Promise.all([
    // Numa consulta só (o mês inteiro pode ter centenas): os ids já vêm escopados nesta empresa.
    proprios.length === 0 ? Promise.resolve([]) : listarAgendamentosComPartes(banco, inArray(agendamentos.id, proprios.map((item) => item.id)), proprios.length, 0, "asc"),
    // Só QUANDO está ocupado (nada sobre o quê): não cancelados, fora desta empresa.
    pessoas.length === 0
      ? Promise.resolve([])
      : banco
          .select({ identidadeId: agendas.identidadeId, inicio: agendamentos.inicio, fim: fimOcupado })
          .from(agendamentos)
          .innerJoin(agendas, eq(agendas.id, agendamentos.agendaId))
          .leftJoin(vinculosProfissionais, eq(vinculosProfissionais.id, agendamentos.vinculoId))
          .where(
            and(
              inArray(agendas.identidadeId, pessoas),
              ne(agendamentos.status, "cancelado"),
              lt(agendamentos.inicio, fim),
              gt(agendamentos.fim, inicio),
              or(isNull(agendamentos.vinculoId), sql`${vinculosProfissionais.empresaId} <> ${empresaId}`),
            ),
          ),
    pessoas.length === 0 ? Promise.resolve([]) : banco.select({ id: agendas.id, identidadeId: agendas.identidadeId, fusoHorario: agendas.fusoHorario }).from(agendas).where(inArray(agendas.identidadeId, pessoas)),
    listarPropostasDosVinculos(
      banco,
      vinculos.map((linha) => linha.vinculo.id),
    ),
  ]);
  const bloqueios = await Promise.all(
    agendasDasPessoas.map(async (agenda) => ({ identidadeId: agenda.identidadeId, fuso: agenda.fusoHorario, trechos: await listarBloqueiosEntre(banco, agenda.id, somarDias(de, -1), somarDias(ate, 1)) })),
  );

  // Imprevisto da EMPRESA (inteira ou de um profissional): aparece como o tempo em que aquela pessoa não atende por ela.
  const agendaDaEmpresa = await buscarAgendaDaIdentidade(banco, empresa.id);
  // Agenda UNIFICADA: os atendimentos DIRETOS da empresa (na agenda dela, sem vínculo) — nunca como "profissional".
  const diretos =
    agendaDaEmpresa && !vinculoId
      ? await listarAgendamentosComPartes(banco, and(eq(agendamentos.agendaId, agendaDaEmpresa.id), isNull(agendamentos.vinculoId), lt(agendamentos.inicio, fim), gt(agendamentos.fim, inicio)), 2000, 0, "asc")
      : [];
  const daEmpresa = new Map(
    await Promise.all(
      vinculos.map(async (linha) => [linha.vinculo.id, agendaDaEmpresa ? bloqueiosComoTrechos({ fuso: agendaDaEmpresa.fusoHorario, trechos: await listarBloqueiosEntre(banco, agendaDaEmpresa.id, somarDias(de, -1), somarDias(ate, 1), linha.vinculo.id) }) : []] as const),
    ),
  );

  // Fotos que a EMPRESA pode ver (mesma regra do perfil público), numa consulta só para todos.
  const fotos = urlPublica ? await resolverFotosVisiveis(banco, empresa.id, vinculos.map((linha) => linha.profissional.identidadeId), urlPublica) : new Map<string, string>();
  return {
    tipo: "ok",
    agenda: {
      de,
      ate,
      fusoHorario: fuso,
      ...(agendaDaEmpresa && !vinculoId ? { diretos: diretos.map((linha) => serializarAgendamento(linha, "profissional", agora)) } : {}),
      profissionais: vinculos.map((linha) => {
        const pessoa = linha.profissional.identidadeId;
        const meus: ItemAgendaEquipe[] = detalhados
          .filter((item): item is NonNullable<typeof item> => item !== null && item.agendamento.vinculoId === linha.vinculo.id)
          .map((item) => ({ tipo: "agendamento", agendamento: serializarAgendamento(item, "empresa", agora) }));
        const ocupado: ItemAgendaEquipe[] = [
          // Atendimentos da pessoa por OUTROS vínculos desta empresa também são da empresa — já estão em `meus` do vínculo dele.
          ...outros.filter((item) => item.identidadeId === pessoa).map((item) => ({ inicio: item.inicio, fim: item.fim })),
          ...bloqueiosComoTrechos(bloqueios.find((item) => item.identidadeId === pessoa)),
          ...(daEmpresa.get(linha.vinculo.id) ?? []),
        ]
          .filter((trecho) => trecho.inicio < fim && trecho.fim > inicio)
          .map((trecho) => ({ tipo: "indisponivel", inicio: trecho.inicio.toISOString(), fim: trecho.fim.toISOString() }));
        const vigente = propostas.find((item) => item.proposta.id === linha.vinculo.propostaVigenteId);
        // Em atendimento além do previsto: um aviso, sem remanejar nada (quem administra decide).
        const atrasos = meus.flatMap((item) => (item.tipo === "agendamento" && item.agendamento.operacao?.atrasoMinutos ? [item.agendamento.operacao.atrasoMinutos] : []));
        return {
          atrasoMinutos: atrasos.length > 0 ? Math.max(...atrasos) : null,
          vinculoId: linha.vinculo.id,
          status: linha.vinculo.status,
          profissional: linha.profissional,
          fotoUrl: fotos.get(linha.profissional.identidadeId) ?? null,
          periodos: vigente?.periodos ?? [],
          itens: [...meus, ...ocupado].sort((a, b) => inicioDoItem(a).localeCompare(inicioDoItem(b))),
        };
      }),
    },
  };
}

const inicioDoItem = (item: ItemAgendaEquipe) => (item.tipo === "agendamento" ? item.agendamento.inicio : item.inicio);

function bloqueiosComoTrechos(agenda: { fuso: string; trechos: Awaited<ReturnType<typeof listarBloqueiosEntre>> } | undefined): Array<{ inicio: Date; fim: Date }> {
  if (!agenda) return [];
  const trechos: Array<{ inicio: Date; fim: Date }> = [];
  for (const bloqueio of agenda.trechos) {
    for (let data = bloqueio.dataInicio; data <= bloqueio.dataFim; data = somarDias(data, 1)) {
      trechos.push({
        inicio: bloqueio.horaInicio ? instanteDoHorarioLocal(data, minutosDoDia(bloqueio.horaInicio), agenda.fuso) : inicioDoDia(data, agenda.fuso),
        fim: bloqueio.horaFim ? instanteDoHorarioLocal(data, minutosDoDia(bloqueio.horaFim), agenda.fuso) : inicioDoDia(somarDias(data, 1), agenda.fuso),
      });
    }
  }
  return trechos;
}

/* ---------- Equipe pública ---------- */

const ofertaPublica = (oferta: OfertaVigenteRegistro): OfertaPublica => ({
  id: oferta.id,
  vinculoId: oferta.vinculoId,
  servicoId: oferta.servicoId,
  nome: oferta.nome,
  descricao: oferta.descricao,
  precoCentavos: oferta.precoCentavos,
  duracaoMinutos: oferta.duracaoMinutos,
});

// Ninguém em particular: só fotos com visibilidade "todos".
const OBSERVADOR_PUBLICO = "00000000-0000-0000-0000-000000000000";

/** Os dois caminhos de quem agenda: por PROFISSIONAL e por SERVIÇO. Só vínculos ativos, versão vigente. */
export async function equipePublica(banco: Banco, empresaIdentidadeId: string, agora = new Date(), urlPublica?: MontarUrlPublica): Promise<EquipePublica | null> {
  const empresa = await empresaQueAgendaPelaEquipe(banco, empresaIdentidadeId);
  if (!empresa) return null;
  const ofertas = await listarOfertasVigentesDaEmpresa(banco, empresa.empresaId);
  if (ofertas.length === 0) return null;
  const profissionais = new Map<string, EquipePublica["profissionais"][number]>();
  const servicos = new Map<string, EquipePublica["servicos"][number]>();
  // Foto: só a pública para qualquer um (observador desconhecido) — a mesma regra do perfil, sem expor nada a mais.
  const fotos = urlPublica ? await resolverFotosVisiveis(banco, OBSERVADOR_PUBLICO, ofertas.map((oferta) => oferta.profissional.identidadeId), urlPublica) : new Map<string, string>();
  for (const oferta of ofertas) {
    const pessoa = { vinculoId: oferta.vinculoId, ...oferta.profissional, fotoUrl: fotos.get(oferta.profissional.identidadeId) ?? null };
    const doProfissional = profissionais.get(oferta.vinculoId) ?? { ...pessoa, ofertas: [] };
    doProfissional.ofertas.push(ofertaPublica(oferta));
    profissionais.set(oferta.vinculoId, doProfissional);
    const doServico = servicos.get(oferta.servicoId) ?? { servicoId: oferta.servicoId, nome: oferta.nome, descricao: oferta.descricao, grupo: oferta.atividadeNome, ofertas: [] };
    doServico.ofertas.push({ ...ofertaPublica(oferta), profissional: pessoa });
    servicos.set(oferta.servicoId, doServico);
  }
  const primeira = ofertas[0];
  if (!primeira) return null;
  const { janelaMaximaDias } = await lerConfiguracaoAgenda(banco, primeira.agendaEmpresaId);
  return {
    empresa: { identidadeId: empresa.identidadeId, nomeExibicao: empresa.nomeExibicao },
    fusoHorario: primeira.fusoHorario,
    ...janelaDeDatas(agora, primeira.fusoHorario, janelaMaximaDias),
    profissionais: [...profissionais.values()],
    servicos: [...servicos.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  };
}

/* ---------- Horários de uma oferta ---------- */

/**
 * A oferta agendável numa empresa, pelo LADO de quem pergunta: o público/cliente pela identidade pública da
 * empresa; a recepção pelo id interno (rota já autorizada). Sempre pela versão VIGENTE de um vínculo ATIVO.
 */
async function ofertaDoPedido(banco: Banco, alvo: { empresaIdentidadeId: string } | { empresaId: string }, ofertaId: string) {
  const empresaId = "empresaId" in alvo ? alvo.empresaId : (await empresaQueAgendaPelaEquipe(banco, alvo.empresaIdentidadeId))?.empresaId;
  return empresaId ? buscarOfertaVigente(banco, empresaId, ofertaId) : null;
}

export async function horariosDaOferta(
  banco: Banco,
  alvo: { empresaIdentidadeId: string } | { empresaId: string },
  ofertaId: string,
  consulta: unknown,
  regras: PapelNoAgendamento,
  agora = new Date(),
): Promise<{ tipo: "ok"; disponibilidade: DisponibilidadeServico } | { tipo: "oferta-nao-encontrada" } | DadosInvalidos> {
  const lida = consultaDisponibilidadeSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Data inválida." };
  const oferta = await ofertaDoPedido(banco, alvo, ofertaId);
  if (!oferta) return { tipo: "oferta-nao-encontrada" };
  const horarios = await horariosLivresDoServico(banco, motorDaOferta(oferta), lida.data.data, agora, undefined, regras);
  return {
    tipo: "ok",
    disponibilidade: { data: lida.data.data, fusoHorario: oferta.fusoHorario, duracaoMinutos: oferta.duracaoMinutos, horarios: horarios.map((horario) => ({ hora: horario.hora, inicio: horario.inicio.toISOString() })) },
  };
}

export async function diasDaOferta(
  banco: Banco,
  alvo: { empresaIdentidadeId: string } | { empresaId: string },
  ofertaId: string,
  consulta: unknown,
  regras: PapelNoAgendamento,
  agora = new Date(),
): Promise<{ tipo: "ok"; dias: DiasDisponiveisServico } | { tipo: "oferta-nao-encontrada" } | DadosInvalidos> {
  const lida = consultaDiasDisponiveisSchema.safeParse(consulta);
  if (!lida.success) return { tipo: "dados-invalidos", mensagem: lida.error.issues[0]?.message ?? "Mês inválido." };
  const oferta = await ofertaDoPedido(banco, alvo, ofertaId);
  if (!oferta) return { tipo: "oferta-nao-encontrada" };
  const { datas } = await diasComHorarioNoMes(banco, motorDaOferta(oferta), lida.data.mes, agora, undefined, regras);
  return { tipo: "ok", dias: { mes: lida.data.mes, fusoHorario: oferta.fusoHorario, duracaoMinutos: oferta.duracaoMinutos, datas } };
}
