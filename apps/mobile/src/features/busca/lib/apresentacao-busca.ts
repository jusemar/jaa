import { formatarEnderecoResumido, rotuloEndereco, type BaseEmpresa, type BaseProfissionalDoDono, type EnderecoCliente, type ItemServicoBusca, type LocalBusca } from "@jaa/contratos";

/*
 * Regras de tela da busca no app (puras). Cópia das da Web quando há equivalente: os apps não importam
 * código um do outro. Textos e parâmetros comuns ficam em `@jaa/contratos`.
 */

export const MAXIMO_SELECIONADOS = 10;

export function alternarSelecionado(selecionados: readonly string[], identidadeId: string): string[] {
  if (selecionados.includes(identidadeId)) return selecionados.filter((id) => id !== identidadeId);
  if (selecionados.length >= MAXIMO_SELECIONADOS) return [...selecionados];
  return [...selecionados, identidadeId];
}

export type DestinoDaBusca =
  | { tipo: "conversa"; nomeUsuario: string }
  | { tipo: "cardapio"; nomeUsuario: string; produtoId?: string }
  | { tipo: "agendar"; nomeUsuario: string; modo: "agenda" | "equipe" };

export const destinoDoServico = (item: ItemServicoBusca): DestinoDaBusca =>
  item.agendavel ? { tipo: "agendar", nomeUsuario: item.prestador.nomeUsuario, modo: item.origem === "equipe" ? "equipe" : "agenda" } : { tipo: "conversa", nomeUsuario: item.prestador.nomeUsuario };

/** Lugares da PESSOA com ponto já confirmado: a base do perfil profissional e os endereços da agenda. */
export function locaisDaPessoa(enderecos: readonly EnderecoCliente[], base: BaseProfissionalDoDono | null): LocalBusca[] {
  const locais: LocalBusca[] = [];
  if (base?.coordenadas) locais.push({ descricao: `${formatarEnderecoResumido(base)} – ${base.cidade}`, ...base.coordenadas });
  for (const endereco of enderecos) {
    if (endereco.latitude === null || endereco.longitude === null) continue;
    locais.push({ descricao: `${rotuloEndereco(endereco)} · ${formatarEnderecoResumido(endereco)}`, latitude: endereco.latitude, longitude: endereco.longitude });
  }
  return locais;
}

/** Agindo como EMPRESA, o lugar é a base dela, nunca os locais pessoais de quem opera. */
export function localDaEmpresa(base: BaseEmpresa | null): LocalBusca[] {
  if (!base || base.latitude === null || base.longitude === null || base.localizacaoConfirmadaEm === null) return [];
  return [{ descricao: `${formatarEnderecoResumido(base)} – ${base.cidade}/${base.uf}`, latitude: base.latitude, longitude: base.longitude }];
}
