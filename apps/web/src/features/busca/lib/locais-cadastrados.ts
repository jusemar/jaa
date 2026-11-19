import type { LocalBusca } from "@jaa/contratos";
import type { LocalSalvo } from "@/features/busca-profissionais/lib/apresentacao-busca";

/*
 * "SEUS LOCAIS" da janela Onde buscar. Só o que é ENDEREÇO da agenda pessoal pode ser excluído dali
 * (`DELETE /enderecos/:id`, que arquiva: pedidos e entregas antigos guardam o próprio snapshot). Bases
 * (do perfil profissional ou da empresa) são configuradas nas telas delas e nunca ganham o X.
 */

export interface LocalCadastrado extends LocalBusca {
  // Id do endereço da agenda pessoal; null = base, que não se exclui por aqui.
  enderecoId: string | null;
}

const PREFIXO_ENDERECO = "endereco-";

export function paraLocalCadastrado(local: LocalSalvo): LocalCadastrado {
  const enderecoId = local.chave.startsWith(PREFIXO_ENDERECO) ? local.chave.slice(PREFIXO_ENDERECO.length) || null : null;
  return { descricao: local.descricao, latitude: local.coordenadas.latitude, longitude: local.coordenadas.longitude, enderecoId };
}

// Depois que o servidor confirmou a exclusão: some só aquele endereço, o resto fica como estava.
export function semOEndereco(locais: readonly LocalCadastrado[], enderecoId: string): LocalCadastrado[] {
  return locais.filter((local) => local.enderecoId !== enderecoId);
}

// Cidade ou GPS não têm endereço por trás; o que vem de "Seus locais" já traz o id.
export function comoLocalCadastrado(local: LocalBusca | LocalCadastrado): LocalCadastrado {
  return { descricao: local.descricao, latitude: local.latitude, longitude: local.longitude, enderecoId: "enderecoId" in local ? local.enderecoId : null };
}

/**
 * LOCAL EFETIVO da busca. Sem escolha: o primeiro cadastrado (o principal vem antes). Escolha explícita
 * sempre vence — inclusive "Buscar sem local" (null). Escolha que era endereço salvo usa as coordenadas
 * ATUAIS dele; se ele foi excluído, a escolha antiga perde a validade e volta a sugestão.
 */
export function localEfetivo(escolha: { local: LocalCadastrado | null } | null, cadastrados: readonly LocalCadastrado[] | null): LocalCadastrado | null {
  const sugestao = cadastrados?.[0] ?? null;
  if (!escolha) return sugestao;
  const local = escolha.local;
  if (!local?.enderecoId || cadastrados === null) return local;
  return cadastrados.find((candidato) => candidato.enderecoId === local.enderecoId) ?? sugestao;
}
