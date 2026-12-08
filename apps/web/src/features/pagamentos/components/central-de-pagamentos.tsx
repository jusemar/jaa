"use client";

import { ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO, type CentralPagamentos, type ProvedorPagamentoDisponivel, type TipoConexaoPagamento } from "@jaa/contratos";
import { useCallback, useEffect, useState, type ComponentType } from "react";
import { Aviso, Cartao, Secao, Selo } from "@/components/ui/primitivos";
import { RecebimentoPixDaEmpresa } from "@/features/pix/components/recebimento-pix";
import { obterCentralPagamentos } from "../lib/api-pagamentos";

/*
 * CENTRAL DE PAGAMENTOS (Perfil → Recursos). Mostra SÓ o que o servidor devolve: provedor planejado ou não
 * liberado nem chega aqui — sem "em breve", sem cartão desabilitado. Lista vazia = a seção não aparece.
 *
 * A Central conhece TIPOS de conexão, não provedores: cada tipo tem o seu componente de configuração (o
 * `Record` obriga a existir um para cada tipo do contrato). Um provedor novo com um tipo já conhecido
 * aparece sem mudar esta tela.
 */
const CONFIGURACAO_POR_TIPO: Record<TipoConexaoPagamento, ComponentType<{ empresaId: string; aoMudar: () => void }>> = {
  chave_pix: RecebimentoPixDaEmpresa,
};

export function CentralDePagamentos({ empresaId }: { empresaId: string }) {
  const [central, setCentral] = useState<CentralPagamentos | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const resultado = await obterCentralPagamentos(empresaId);
    if (resultado.ok) {
      setCentral(resultado.dados);
      setErro(null);
    } else setErro(resultado.status === 0 ? "Sem conexão. Não foi possível carregar a Central de Pagamentos." : resultado.mensagem);
  }, [empresaId]);

  useEffect(() => {
    let ativo = true;
    void obterCentralPagamentos(empresaId).then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setCentral(resultado.dados);
      else setErro(resultado.status === 0 ? "Sem conexão. Não foi possível carregar a Central de Pagamentos." : resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  // Enquanto carrega, nada: a seção pode nem existir para esta empresa (sem provedor disponível).
  if (!central && !erro) return null;
  if (central && central.provedores.length === 0) return null;

  return (
    <Secao titulo="Central de Pagamentos" descricao="Por onde a sua empresa recebe os pagamentos. O dinheiro cai direto na sua conta.">
      {erro && !central ? (
        <Aviso tom="erro">{erro}</Aviso>
      ) : (
        <div data-central-pagamentos className="flex flex-col gap-3">
          {central?.provedores.map((provedor) => <CartaoDoProvedor key={provedor.id} provedor={provedor} empresaId={empresaId} aoMudar={() => void carregar()} />)}
        </div>
      )}
    </Secao>
  );
}

function CartaoDoProvedor({ provedor, empresaId, aoMudar }: { provedor: ProvedorPagamentoDisponivel; empresaId: string; aoMudar: () => void }) {
  const Configuracao = CONFIGURACAO_POR_TIPO[provedor.tipoConexao];
  const configurado = provedor.conexao.situacao === "configurada";
  return (
    <Cartao className="flex flex-col gap-3 p-4">
      <article data-provedor-pagamento={provedor.id} data-situacao-conexao={provedor.conexao.situacao} aria-labelledby={`provedor-${provedor.id}`} className="flex flex-col gap-3">
        <header className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={`provedor-${provedor.id}`} className="text-base font-semibold text-conteudo">
              {provedor.nome}
            </h3>
            <Selo tom={configurado ? "marca" : "atencao"}>{configurado ? "Configurado" : "Não configurado"}</Selo>
            {!provedor.liberadoParaUso && <Selo>Aguardando liberação</Selo>}
          </div>
          <p className="text-sm text-conteudo-suave">{provedor.descricao}</p>
          <ul aria-label="Recursos" className="flex flex-wrap gap-1.5">
            {provedor.capacidades.map((capacidade) => (
              <li key={capacidade} className="rounded-full border border-borda px-2 py-0.5 text-xs text-conteudo-suave">
                {ROTULO_CAPACIDADE_PROVEDOR_PAGAMENTO[capacidade]}
              </li>
            ))}
          </ul>
        </header>
        <Configuracao empresaId={empresaId} aoMudar={aoMudar} />
      </article>
    </Cartao>
  );
}
