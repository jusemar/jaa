import { capacidadesDaEmpresaOperavel } from "@jaa/contratos";
import { TelaAgenda, type SecaoAgenda } from "@/features/agenda/components/tela-agenda";
import { TelaContatos } from "@/features/contatos/components/tela-contatos";
import { useAbrirConversa } from "@/features/conversas/hooks/use-abrir-conversa";
import { TelaEntrega } from "@/features/entregas/components/tela-entrega";
import { TelaEquipe, TelaVinculos } from "@/features/equipe/components/telas-equipe";
import { useIdentidadeAtiva } from "@/features/identidades/components/provedor-identidade-ativa";
import { TelaLogisticaEmpresa } from "@/features/logistica/components/tela-logistica-empresa";
import { TelaPedidosEmpresa } from "@/features/pedidos/components/tela-pedidos-empresa";
import { TelaPerfil } from "@/features/perfil/components/tela-perfil";
import { TelaProdutosEmpresa } from "@/features/produtos/components/tela-produtos-empresa";
import { TelaPerfilProfissional } from "@/features/profissional/components/tela-perfil-profissional";
import type { SecaoProfissional } from "@/features/profissional/lib/apresentacao-perfil-profissional";
import type { IdArea } from "../lib/areas";

/*
 * A TELA de cada área que pode não caber na barra (a aba dela e o "Mais" mostram exatamente a mesma
 * coisa). Conversas nunca sai da barra. A empresa com Agenda tem seis áreas: Produtos e Perfil podem ir
 * para o "Mais", com as MESMAS telas das abas.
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
      // A agenda da identidade ATUANTE (pessoa ou empresa; a oficial não tem). `key`: trocar de identidade remonta.
      return pessoa || !ativa.oficial ? <TelaAgenda key={`${ativa.identidadeId}:${secao ?? "agenda"}`} secaoInicial={secao === "pronta" ? "atividades" : secaoDaAgenda(secao)} recemAtivada={secao === "pronta"} /> : null;
    case "profissional":
      return pessoa ? <TelaPerfilProfissional key={secao ?? "profissional"} secaoInicial={secaoDoProfissional(secao)} /> : null;
    case "pedidos":
      return pessoa ? null : <TelaPedidosEmpresa key={ativa.empresa.id} empresaId={ativa.empresa.id} nomeEmpresa={ativa.nomeExibicao} aoAbrirConversa={(nomeUsuario) => void abrirCom(nomeUsuario)} />;
    case "produtos":
      return pessoa ? null : (
        <TelaProdutosEmpresa
          key={ativa.empresa.id}
          empresaId={ativa.empresa.id}
          nomeEmpresa={ativa.nomeExibicao}
          recursos={{ opcoes: capacidadesDaEmpresaOperavel(ativa.empresa).includes("opcoes_produto"), programacaoSemanal: capacidadesDaEmpresaOperavel(ativa.empresa).includes("programacao_semanal") }}
        />
      );
    case "logistica":
      return pessoa ? null : <TelaLogisticaEmpresa key={ativa.empresa.id} empresaId={ativa.empresa.id} nomeEmpresa={ativa.nomeExibicao} aoAbrirConversa={(nomeUsuario) => void abrirCom(nomeUsuario)} />;
    case "vinculos":
      return pessoa ? <TelaVinculos /> : null;
    case "equipe":
      return pessoa || ativa.oficial ? null : <TelaEquipe key={ativa.empresa.id} empresaId={ativa.empresa.id} empresaIdentidadeId={ativa.identidadeId} />;
    case "perfil":
      // `key`: agindo como a empresa, "meu perfil" é o perfil DA EMPRESA.
      return (
        <TelaPerfil
          key={ativa.identidadeId}
          ehEmpresa={ativa.tipo === "empresarial"}
          empresaId={ativa.tipo === "empresarial" ? ativa.empresa.id : undefined}
          capacidades={ativa.tipo === "empresarial" ? capacidadesDaEmpresaOperavel(ativa.empresa) : undefined}
        />
      );
    default:
      return null;
  }
}

const SECOES_AGENDA: readonly SecaoAgenda[] = ["agenda", "atividades", "regras", "bloqueios", "lembretes"];
const SECOES_PROFISSIONAL: readonly SecaoProfissional[] = ["geral", "atividades", "atendimento", "encontrar"];

const secaoDaAgenda = (secao: string | undefined): SecaoAgenda | undefined => SECOES_AGENDA.find((item) => item === secao);
const secaoDoProfissional = (secao: string | undefined): SecaoProfissional | undefined => SECOES_PROFISSIONAL.find((item) => item === secao);
