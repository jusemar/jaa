import type { Banco } from "@jaa/banco";
import type { ItemProfissionalBusca } from "@jaa/contratos";
import { intencaoDoCatalogoValida } from "../../profissionais/casos-de-uso/buscar-profissionais.js";
import { buscarProfissionaisCompativeis, paraResultadosPublicos } from "../../profissionais/repositorios/repositorio-matching.js";
import { fotosParaObservador, type ConsultaBusca, type PaginaProvedor } from "./provedor.js";

/*
 * PROFISSIONAIS: NÃO é outra busca. É o motor de sempre (`buscarProfissionaisCompativeis`): cobertura real,
 * privacidade geográfica, relevância, distância, id. Com atividade escolhida vai pela intenção do catálogo;
 * sem ela, pelo texto livre (as quatro fontes de sempre + o nome do profissional, só aqui). "Disponível agora"
 * é informação, a menos que a pessoa ligue o filtro.
 */
export async function buscarProfissionaisDaBusca(banco: Banco, consulta: ConsultaBusca, raioKm: number): Promise<PaginaProvedor<ItemProfissionalBusca>> {
  const { filtros, observador, limite, deslocamento, agora, termo } = consulta;
  const ponto = consulta.ponto;
  if (!ponto) return { total: 0, itens: [] };

  const { servicoId, especialidadeId, opcaoId } = filtros;
  if (servicoId && !(await intencaoDoCatalogoValida(banco, { servicoId, especialidadeId, opcaoId }))) return { total: 0, itens: [] };

  const comum = {
    ponto,
    raioBuscaMetros: raioKm * 1000,
    horario: { instante: agora },
    somenteNoHorario: filtros.disponivelAgora === true,
    excluirIdentidadeId: observador?.identidadePessoalId,
    semBloqueioCom: observador?.identidadeId,
    limite,
  };
  const consultar = (deslocamentoDaVez: number, limiteDaVez = limite) =>
    buscarProfissionaisCompativeis(
      banco,
      servicoId
        ? { ...comum, limite: limiteDaVez, deslocamento: deslocamentoDaVez, servicoId, especialidadeIds: especialidadeId ? [especialidadeId] : undefined, opcaoIds: opcaoId ? [opcaoId] : undefined }
        : { ...comum, limite: limiteDaVez, deslocamento: deslocamentoDaVez, termoLivre: termo, incluirNome: true },
    );

  const compativeis = await consultar(deslocamento);
  // Página além do fim não traz linha nenhuma, e com ela o total: pergunta de novo só o total.
  const total = compativeis[0]?.totalDaConsulta ?? (deslocamento > 0 ? ((await consultar(0, 1))[0]?.totalDaConsulta ?? 0) : 0);
  const [publicos, fotos] = await Promise.all([paraResultadosPublicos(banco, compativeis), fotosParaObservador(banco, consulta, compativeis.map((item) => item.identidadeId))]);
  return { total, itens: publicos.map((item) => ({ ...item, fotoUrl: fotos.get(item.identidadeId) ?? null })) };
}
