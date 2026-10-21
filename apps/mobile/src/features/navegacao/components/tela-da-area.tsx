import { TelaAgenda, type SecaoAgenda } from "@/features/agenda/components/tela-agenda";
import { TelaContatos } from "@/features/contatos/components/tela-contatos";
import { useAbrirConversa } from "@/features/conversas/hooks/use-abrir-conversa";
import { TelaEntrega } from "@/features/entregas/components/tela-entrega";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { TelaPerfil } from "@/features/perfil/components/tela-perfil";
import { TelaPerfilProfissional } from "@/features/profissional/components/tela-perfil-profissional";
import type { SecaoProfissional } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import type { IdArea } from "../lib/areas";

/*
 * A TELA de cada área PESSOAL que pode não caber na barra (a aba dela e o "Mais" mostram exatamente a
 * mesma coisa). Conversas nunca sai da barra; as áreas da empresa são cinco e sempre cabem.
 * `secao`: a parte interna pedida pelo endereço (Agenda → Regras; Profissional → Atividades). Agenda
 * `pronta`: acabou de ser ativada no Perfil — abre em Atividades com "Sua Agenda está pronta".
 */
export function TelaDaArea({ area, secao }: { area: IdArea; secao?: string | undefined }) {
  const { ativa } = useIdentidadeAtiva();
  const { abrirCom } = useAbrirConversa(ativa?.identidadeId ?? "");
  if (!ativa) return null;
  const pessoa = ativa.tipo === "pessoal";
  switch (area) {
    case "contatos":
      return <TelaContatos key={ativa.identidadeId} aoAbrirConversa={(nomeUsuario) => void abrirCom(nomeUsuario)} />;
    case "entregas":
      return pessoa ? <TelaEntrega /> : null;
    case "agenda":
      return pessoa ? <TelaAgenda key={`${ativa.identidadeId}:${secao ?? "agenda"}`} secaoInicial={secao === "pronta" ? "atividades" : secaoDaAgenda(secao)} recemAtivada={secao === "pronta"} /> : null;
    case "profissional":
      return pessoa ? <TelaPerfilProfissional key={secao ?? "profissional"} secaoInicial={secaoDoProfissional(secao)} /> : null;
    case "perfil":
      // `key`: agindo como a empresa, "meu perfil" é o perfil DA EMPRESA.
      return <TelaPerfil key={ativa.identidadeId} ehEmpresa={ativa.tipo === "empresarial"} empresaId={ativa.tipo === "empresarial" ? ativa.empresa.id : undefined} />;
    default:
      return null;
  }
}

const SECOES_AGENDA: readonly SecaoAgenda[] = ["agenda", "atividades", "regras", "bloqueios", "lembretes"];
const SECOES_PROFISSIONAL: readonly SecaoProfissional[] = ["geral", "atividades", "atendimento", "encontrar"];

const secaoDaAgenda = (secao: string | undefined): SecaoAgenda | undefined => SECOES_AGENDA.find((item) => item === secao);
const secaoDoProfissional = (secao: string | undefined): SecaoProfissional | undefined => SECOES_PROFISSIONAL.find((item) => item === secao);
