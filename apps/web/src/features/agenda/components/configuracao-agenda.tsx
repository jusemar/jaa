"use client";

import { Aviso, Carregando, EstadoVazio } from "@/components/ui/primitivos";
import { usePerfilProfissionalDoDono } from "@/features/profissional/hooks/use-perfil-profissional-do-dono";
import { SecaoBloqueios, SecaoLembretesAgenda, SecaoRegrasAgenda } from "@/features/profissional/components/secao-agenda";

export type ConfiguracaoDaAgenda = "regras" | "bloqueios" | "lembretes";

/**
 * REGRAS, BLOQUEIOS e LEMBRETES dentro da área Agenda. A Agenda ainda pertence ao Perfil Profissional
 * no servidor (`/profissional/perfil/agenda*`): por isso a configuração lê e altera o MESMO perfil que
 * a área Profissional, pelo mesmo hook — só o lugar na tela mudou.
 */
export function ConfiguracaoAgenda({ parte, aoAbrirProfissional }: { parte: ConfiguracaoDaAgenda; aoAbrirProfissional?: (() => void) | undefined }) {
  const { perfil, erroCarga, erroAcao, pendente, aplicar } = usePerfilProfissionalDoDono();

  if (perfil === undefined) return erroCarga ? <Aviso tom="erro">{erroCarga}</Aviso> : <Carregando />;
  if (perfil === null) return <EstadoVazio titulo="Sem Perfil Profissional" descricao="A Agenda usa as atividades e os horários do seu Perfil Profissional." />;

  const props = { perfil, aplicar, pendente };
  return (
    <div data-configuracao-agenda={parte} className="flex flex-col gap-4">
      {erroAcao && <Aviso tom="erro">{erroAcao}</Aviso>}
      {parte === "regras" && <SecaoRegrasAgenda {...props} aoIrParaAtividades={aoAbrirProfissional} />}
      {parte === "bloqueios" && <SecaoBloqueios {...props} />}
      {parte === "lembretes" && <SecaoLembretesAgenda {...props} />}
    </div>
  );
}
