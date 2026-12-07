import type { Banco } from "@jaa/banco";
import { buscarIdentidadeContatavelPorNomeUsuario } from "../../identidades/repositorios/repositorio-identidades.js";
import {
  listarParticipantesDaConversa,
  obterOuCriarConversaDireta,
  reabrirConversaPara,
  type ParticipanteRegistro,
} from "../repositorios/repositorio-conversas.js";

type ResultadoAbrirConversaDireta =
  | { tipo: "criada" | "existente"; conversaId: string; participantes: ParticipanteRegistro[] }
  | { tipo: "identidade-nao-encontrada" }
  | { tipo: "consigo-mesmo" }
  | { tipo: "limite-de-conversas" };

/**
 * A identidade de origem é a ATUANTE autorizada (pessoa ou empresa operada); a de destino é localizada
 * pelo @usuario público e pode ser pessoa ou empresa ativa. O par canônico de identidades garante uma
 * única conversa: Pessoa→Empresa e Empresa→Pessoa resolvem para a mesma. O visitante fala com
 * qualquer identidade contatável, inclusive o Suporte oficial, dentro do teto de conversas.
 */
export async function abrirConversaDireta(
  banco: Banco,
  identidadeOrigemId: string,
  nomeUsuarioDestino: string,
  // Visitante do Link do Jaa: teto de conversas diferentes (anti-spam). Ausente = sem teto.
  limiteDeConversas?: number,
): Promise<ResultadoAbrirConversaDireta> {
  const destino = await buscarIdentidadeContatavelPorNomeUsuario(banco, nomeUsuarioDestino);

  if (!destino) {
    return { tipo: "identidade-nao-encontrada" };
  }

  if (destino.id === identidadeOrigemId) {
    return { tipo: "consigo-mesmo" };
  }

  const resultado = await obterOuCriarConversaDireta(banco, identidadeOrigemId, destino.id, limiteDeConversas);
  if ("limiteAtingido" in resultado) return { tipo: "limite-de-conversas" };
  const { conversaId, criada } = resultado;
  // Iniciar de novo uma conversa APAGADA a traz de volta para a lista de quem abriu (só dela).
  if (!criada) await reabrirConversaPara(banco, conversaId, identidadeOrigemId);
  const participantes = await listarParticipantesDaConversa(banco, conversaId);

  return { tipo: criada ? "criada" : "existente", conversaId, participantes };
}
