import { IconeSino } from "@/components/ui/icones";
import { Botao } from "@/components/ui/primitivos";

/**
 * FILA DE ESPERA, só quando hoje não tem horário livre para o serviço. Texto VERDADEIRO sobre o que a fila existente
 * faz: o cliente entra na fila de hoje e recebe um aviso quando a empresa o CHAMA. A fila não avisa quando um horário
 * é liberado, e a API não diz se o dia está lotado ou fechado — por isso nada de "todos os horários estão ocupados".
 */
export function FilaDeHoje({ naFila, enviando, aoEntrar }: { naFila: boolean; enviando: boolean; aoEntrar: () => void }) {
  return (
    <div data-fila-de-hoje className="flex flex-col gap-2 rounded-jaa border border-borda bg-superficie-suave p-4">
      {naFila ? (
        <p data-na-fila className="text-sm text-marca-forte">Você entrou na fila de espera de hoje. Você recebe um aviso quando for chamado; acompanhe em Seus agendamentos.</p>
      ) : (
        <>
          <p className="text-sm font-semibold text-conteudo">Hoje não há horário livre para este serviço.</p>
          <p className="text-sm text-conteudo-suave">Se preferir ser atendido hoje, entre na fila de espera: você recebe um aviso quando for chamado. Ou escolha outro dia.</p>
          <Botao data-entrar-fila aparencia="secundario" className="self-start" disabled={enviando} onClick={aoEntrar}>
            <span className="inline-flex items-center gap-2">
              <IconeSino className="h-4 w-4" /> Entrar na fila de espera de hoje
            </span>
          </Botao>
        </>
      )}
    </div>
  );
}
