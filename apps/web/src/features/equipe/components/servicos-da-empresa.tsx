"use client";

import { useState } from "react";
import { Aviso, Botao, Carregando } from "@/components/ui/primitivos";
import { Folha } from "@/components/ui/folha";
import { ServicosDaAgenda } from "@/features/agenda/components/servicos-da-agenda";
import { useAgendaDaIdentidade } from "@/features/agenda/hooks/use-agenda-da-identidade";
import { ativarAgenda } from "@/features/agenda/lib/api-agenda";
import { sairComProtecao } from "@/lib/saida-protegida";

/**
 * SERVIÇOS DA EMPRESA sem sair do convite: o MESMO cadastro de Agenda → Serviços (incluir, editar nome,
 * preço e duração, desativar ou remover, pelas regras de sempre), numa folha por cima do convite — que fica
 * montado por baixo, com tudo o que já foi preenchido. Não é um segundo cadastro: o que muda aqui é o PREÇO
 * PADRÃO da empresa; o preço combinado com cada profissional fica na proposta do vínculo.
 */
export function ServicosDaEmpresa({ aoFechar, lado = "empresa" }: { aoFechar: () => void; lado?: "empresa" | "profissional" }) {
  // A agenda é a da identidade ATUANTE: a da empresa (agindo como ela) ou a do próprio profissional.
  const { agenda, erroCarga, erroAcao, pendente, aplicar } = useAgendaDaIdentidade();
  const titulo = lado === "empresa" ? "Serviços da empresa" : "Seus serviços";
  // Serviço ou horário não salvo aqui dentro: fechar a folha (X, Esc, fundo, "Voltar à proposta") pergunta antes.
  const fechar = () => sairComProtecao(aoFechar);
  // Com um serviço ou horário em edição, o "Voltar à proposta" sai de cena (o voltar do próprio formulário cobre).
  const [emEdicao, setEmEdicao] = useState(false);
  return (
    <Folha rotulo={titulo} titulo={titulo} subtitulo="O mesmo cadastro de Agenda → Serviços. Aqui ficam o preço e a duração PADRÃO." aoFechar={fechar}>
      <div data-servicos-da-empresa className="flex flex-col gap-4 p-4">
        {agenda === undefined && (erroCarga ? <Aviso tom="erro">{erroCarga}</Aviso> : <Carregando texto="Carregando os serviços…" />)}
        {agenda === null && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-conteudo-suave">Os serviços ficam na Agenda. Ative a Agenda para cadastrar o primeiro serviço.</p>
            <div>
              <Botao data-ativar-agenda-convite carregando={pendente === "agenda-ativar"} textoCarregando="Ativando…" onClick={() => void aplicar(ativarAgenda(), { sucesso: "Agenda ativada", chave: "agenda-ativar" })}>
                Ativar Agenda
              </Botao>
            </div>
          </div>
        )}
        {agenda && <ServicosDaAgenda agenda={agenda} aplicar={aplicar} pendente={pendente} erroAcao={erroAcao} dentroDeFolha aoMudarEdicao={setEmEdicao} />}
        <div hidden={emEdicao}>
          <Botao data-concluir-servicos aparencia="secundario" onClick={fechar}>
            Voltar à proposta
          </Botao>
        </div>
      </div>
    </Folha>
  );
}
