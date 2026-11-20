import { agendarPelaBusca, formatarEnderecoResumido, rotuloEndereco, type AgendarPelaBusca, type BaseEmpresa, type BaseProfissionalDoDono, type EnderecoCliente, type ItemServicoBusca, type LocalBusca } from "@jaa/contratos";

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

export type DestinoDaBusca = { tipo: "conversa"; nomeUsuario: string } | { tipo: "cardapio"; nomeUsuario: string; produtoId?: string };

/*
 * SERVIÇO agendável, agindo como PESSOA (empresa não é cliente): o fluxo de agendar de sempre abre SOBRE a
 * busca, já no serviço tocado (dias e horários; voltar deixa trocar). Fechar devolve a busca como estava —
 * texto, aba e lista. Nada é confirmado sozinho. Pelo perfil/conversa, "Agendar" continua pedindo o serviço.
 * Sem poder agendar (ou serviço não agendável), o toque abre a conversa com o prestador. (Cópia da Web.)
 */
export function aoTocarServico(item: Pick<ItemServicoBusca, "chave" | "origem" | "agendavel" | "prestador">, podeAgendar: boolean): { tipo: "agendar"; agendar: AgendarPelaBusca } | DestinoDaBusca {
  const agendar = podeAgendar ? agendarPelaBusca(item) : null;
  return agendar ? { tipo: "agendar", agendar } : { tipo: "conversa", nomeUsuario: item.prestador.nomeUsuario };
}

/** Local que a busca pode usar; `enderecoId` só quando é ENDEREÇO da agenda pessoal (bases: null). */
export type LocalCadastrado = LocalBusca & { enderecoId: string | null };

const localDoEndereco = (endereco: EnderecoCliente, latitude: number, longitude: number): LocalCadastrado => ({
  descricao: `${rotuloEndereco(endereco)}${endereco.principal ? " (principal)" : ""} · ${formatarEnderecoResumido(endereco)}`,
  latitude,
  longitude,
  enderecoId: endereco.id,
});

/** Lugares da PESSOA com ponto já confirmado: o endereço PRINCIPAL primeiro, a base do perfil profissional e os demais endereços. */
export function locaisDaPessoa(enderecos: readonly EnderecoCliente[], base: BaseProfissionalDoDono | null): LocalCadastrado[] {
  const locais: LocalCadastrado[] = [];
  const principal = enderecos.find((endereco) => endereco.principal && endereco.latitude !== null && endereco.longitude !== null);
  if (principal && principal.latitude !== null && principal.longitude !== null) locais.push(localDoEndereco(principal, principal.latitude, principal.longitude));
  if (base?.coordenadas) locais.push({ descricao: `${formatarEnderecoResumido(base)} – ${base.cidade}`, ...base.coordenadas, enderecoId: null });
  for (const endereco of enderecos) {
    if (endereco === principal || endereco.latitude === null || endereco.longitude === null) continue;
    locais.push(localDoEndereco(endereco, endereco.latitude, endereco.longitude));
  }
  return locais;
}

/** Agindo como EMPRESA, o lugar é a base dela, nunca os locais pessoais de quem opera. */
export function localDaEmpresa(base: BaseEmpresa | null): LocalCadastrado[] {
  if (!base || base.latitude === null || base.longitude === null || base.localizacaoConfirmadaEm === null) return [];
  return [{ descricao: `${formatarEnderecoResumido(base)} – ${base.cidade}/${base.uf}`, latitude: base.latitude, longitude: base.longitude, enderecoId: null }];
}

// Cidade ou GPS não têm endereço por trás; o que vem de "Seus locais" já traz o id.
// Depois que o servidor confirmou a exclusão: some só aquele endereço, o resto fica como estava. (Cópia da Web.)
export function semOEndereco(locais: readonly LocalCadastrado[], enderecoId: string): LocalCadastrado[] {
  return locais.filter((local) => local.enderecoId !== enderecoId);
}

export function comoLocalCadastrado(local: LocalBusca | LocalCadastrado): LocalCadastrado {
  return { descricao: local.descricao, latitude: local.latitude, longitude: local.longitude, enderecoId: "enderecoId" in local ? local.enderecoId : null };
}

/**
 * LOCAL EFETIVO (cópia da regra da Web): sem escolha, o primeiro cadastrado; escolha explícita vence,
 * inclusive "Buscar sem local"; endereço salvo usa o ponto ATUAL e, se excluído, volta a sugestão.
 */
export function localEfetivo(escolha: { local: LocalCadastrado | null } | null, cadastrados: readonly LocalCadastrado[] | null): LocalCadastrado | null {
  const sugestao = cadastrados?.[0] ?? null;
  if (!escolha) return sugestao;
  const local = escolha.local;
  if (!local?.enderecoId || cadastrados === null) return local;
  return cadastrados.find((candidato) => candidato.enderecoId === local.enderecoId) ?? sugestao;
}
