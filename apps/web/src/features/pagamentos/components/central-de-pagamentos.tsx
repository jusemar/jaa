"use client";

import type { CentralPagamentos, ProvedorPagamentoDisponivel, TipoConexaoPagamento } from "@jaa/contratos";
import { useCallback, useEffect, useState, type ComponentType } from "react";
import { avisar } from "@/components/ui/avisos";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Aviso, Botao, Cartao, Interruptor, Secao, Selo } from "@/components/ui/primitivos";
import { RecebimentoPixDaEmpresa } from "@/features/pix/components/recebimento-pix";
import { alterarAtivacaoProvedor, desconectarProvedor, iniciarConexaoProvedor, obterCentralPagamentos } from "../lib/api-pagamentos";
import { estadoDoProvedor } from "../lib/estado-do-provedor";

/*
 * CENTRAL DE PAGAMENTOS (Configurações → Central de Pagamentos). Mostra SÓ o que o servidor devolve: provedor planejado ou não
 * liberado nem chega aqui — sem "em breve", sem cartão desabilitado. Lista vazia = a seção não aparece.
 *
 * Cada provedor é um cartão COMPACTO, igual para todos: nome, selo de CONFIGURAÇÃO, o interruptor de
 * ATIVAÇÃO (sem selo repetindo o que ele mostra) e uma linha (aviso ou descrição). Recursos e configuração
 * ficam recolhidos em "Gerenciar". A Central
 * conhece TIPOS de conexão, não provedores: o `Record` obriga a existir um painel para cada tipo do
 * contrato, e um provedor novo com tipo conhecido aparece sem mudar esta tela.
 */
interface PropsPainel {
  empresaId: string;
  provedor: ProvedorPagamentoDisponivel;
  aoMudar: () => void;
}

const PAINEL_POR_TIPO: Record<TipoConexaoPagamento, ComponentType<PropsPainel>> = {
  chave_pix: PainelChavePix,
  oauth: PainelOauth,
};

function PainelChavePix({ empresaId, aoMudar }: PropsPainel) {
  return <RecebimentoPixDaEmpresa empresaId={empresaId} aoMudar={aoMudar} />;
}

const ERRO_CARREGAR = "Sem conexão. Não foi possível carregar a Central de Pagamentos.";

export function CentralDePagamentos({ empresaId }: { empresaId: string }) {
  const [central, setCentral] = useState<CentralPagamentos | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const resultado = await obterCentralPagamentos(empresaId);
    if (resultado.ok) {
      setCentral(resultado.dados);
      setErro(null);
    } else setErro(resultado.status === 0 ? ERRO_CARREGAR : resultado.mensagem);
  }, [empresaId]);

  useEffect(() => {
    let ativo = true;
    void obterCentralPagamentos(empresaId).then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setCentral(resultado.dados);
      else setErro(resultado.status === 0 ? ERRO_CARREGAR : resultado.mensagem);
    });
    // A conexão OAuth termina noutra aba: ao voltar para esta, a Central relê a situação (uma leitura só).
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void obterCentralPagamentos(empresaId).then((resultado) => ativo && resultado.ok && setCentral(resultado.dados));
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      ativo = false;
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [empresaId]);

  // Enquanto carrega, nada: a seção pode nem existir para esta empresa (sem provedor disponível).
  if (!central && !erro) return null;
  if (central && central.provedores.length === 0) return null;

  return (
    <Secao titulo="Central de Pagamentos" descricao="Meios de recebimento da empresa. O dinheiro cai direto na sua conta.">
      {erro && !central ? (
        <Aviso tom="erro">{erro}</Aviso>
      ) : (
        <ul data-central-pagamentos className="flex flex-col gap-2">
          {central?.provedores.map((provedor) => (
            <li key={provedor.id}>
              <CartaoDoProvedor provedor={provedor} empresaId={empresaId} aoMudar={() => void carregar()} />
            </li>
          ))}
        </ul>
      )}
    </Secao>
  );
}

function CartaoDoProvedor({ provedor, empresaId, aoMudar }: PropsPainel) {
  const estado = estadoDoProvedor(provedor);
  const [aberto, setAberto] = useState(false);
  const [alternando, setAlternando] = useState(false);
  const [confirmarDesativar, setConfirmarDesativar] = useState(false);
  const [conectando, setConectando] = useState(false);
  const Painel = PAINEL_POR_TIPO[provedor.tipoConexao];
  const idTitulo = `provedor-${provedor.id}`;
  const idPainel = `detalhes-${provedor.id}`;

  async function alternar(ativo: boolean) {
    setAlternando(true);
    const resultado = await alterarAtivacaoProvedor(empresaId, provedor.id, ativo);
    setAlternando(false);
    setConfirmarDesativar(false);
    if (!resultado.ok) return avisar.erro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    avisar.sucesso(ativo ? `${provedor.nome} ativado` : `${provedor.nome} desativado`);
    aoMudar();
  }

  async function acaoPrincipal() {
    if (estado.acaoPrincipal?.tipo === "configurar") return setAberto(true);
    setConectando(true);
    await conectarOauth(empresaId, provedor);
    setConectando(false);
  }

  return (
    <Cartao className="p-3">
      <article data-provedor-pagamento={provedor.id} data-situacao-conexao={provedor.conexao.situacao} data-ativo={provedor.ativo} aria-labelledby={idTitulo} className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h3 id={idTitulo} className="text-base font-semibold text-conteudo">
              {provedor.nome}
            </h3>
            <Selo tom={estado.configuracao.tom}>{estado.configuracao.texto}</Selo>
            {estado.teste && <Selo>Teste</Selo>}
          </div>
          {estado.podeAlternar && (
            <Interruptor
              id={`ativo-${provedor.id}`}
              rotulo={`${provedor.nome} ${provedor.ativo ? "ativo" : "desativado"}`}
              ligado={provedor.ativo}
              disabled={alternando}
              somenteControle
              aoMudar={(ligado) => (ligado ? void alternar(true) : setConfirmarDesativar(true))}
            />
          )}
        </div>

        {/* Uma linha só: o aviso quando há algo a fazer ou saber; senão, a descrição curta. */}
        {provedor.aviso ? (
          <p data-aviso-provedor className={`text-sm ${estado.acaoPrincipal || !provedor.ativo ? "font-medium text-aviso" : "text-conteudo-suave"}`}>
            {provedor.aviso}
          </p>
        ) : (
          <p className="text-sm text-conteudo-suave">{provedor.descricao}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {estado.acaoPrincipal && !(estado.acaoPrincipal.tipo === "configurar" && aberto) && (
            <Botao className="min-h-9 px-3" carregando={conectando} textoCarregando="Abrindo…" onClick={() => void acaoPrincipal()}>
              {estado.acaoPrincipal.texto}
            </Botao>
          )}
          {(estado.acaoPrincipal?.tipo !== "configurar" || aberto) && (
            <Botao aparencia="discreto" className="min-h-9 px-3" aria-expanded={aberto} aria-controls={idPainel} onClick={() => setAberto(!aberto)}>
              {aberto ? "Fechar" : "Gerenciar"}
            </Botao>
          )}
        </div>

        {aberto && (
          <div id={idPainel} data-gerenciar-provedor className="flex flex-col gap-3 border-t border-borda pt-3">
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-conteudo-suave">Recursos</p>
              <ul className="flex flex-wrap gap-1.5" aria-label={`Recursos do ${provedor.nome}`}>
                {estado.recursos.map((recurso) => (
                  <li key={recurso}>
                    <Selo>{recurso}</Selo>
                  </li>
                ))}
              </ul>
            </div>
            <Painel empresaId={empresaId} provedor={provedor} aoMudar={aoMudar} />
          </div>
        )}
      </article>

      {confirmarDesativar && (
        <DialogoConfirmacao
          titulo={`Desativar ${provedor.nome}?`}
          texto="Ele deixa de ser usado nas vendas novas até você reativar. A configuração continua salva e os pedidos já feitos não mudam."
          rotuloConfirmar="Desativar"
          perigosa
          ocupado={alternando}
          erro={null}
          aoConfirmar={() => void alternar(false)}
          aoCancelar={() => setConfirmarDesativar(false)}
          idTitulo={`titulo-desativar-${provedor.id}`}
        />
      )}
    </Cartao>
  );
}

/*
 * Abre a autorização do provedor numa ABA NOVA. A aba é aberta já no clique (senão o navegador bloqueia
 * o pop-up) e só depois recebe o endereço vindo do servidor; `opener = null` impede a página do provedor
 * de mexer nesta aba. Ao voltar, a Central relê a situação sozinha.
 */
async function conectarOauth(empresaId: string, provedor: ProvedorPagamentoDisponivel) {
  const aba = window.open("about:blank", "_blank");
  if (aba) aba.opener = null;
  const resultado = await iniciarConexaoProvedor(empresaId, provedor.id);
  if (!resultado.ok) {
    aba?.close();
    return avisar.erro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
  }
  if (aba) aba.location.href = resultado.dados.urlAutorizacao;
  else window.location.assign(resultado.dados.urlAutorizacao);
}

function PainelOauth({ empresaId, provedor, aoMudar }: PropsPainel) {
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const { situacao, atualizadaEm, modoTeste } = provedor.conexao;

  async function desconectar() {
    setOcupado(true);
    const resultado = await desconectarProvedor(empresaId, provedor.id);
    setOcupado(false);
    if (!resultado.ok) return setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    setConfirmando(false);
    avisar.sucesso(`${provedor.nome} desconectado`);
    aoMudar();
  }

  if (situacao === "nao_configurada") {
    return <p className="text-sm text-conteudo-suave">Use “Conectar” para autorizar a conta da empresa no {provedor.nome}. A autorização abre numa aba nova.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-conteudo-suave">Conexão</dt>
        <dd className="font-medium">{situacao === "expirada" ? "Expirada" : situacao === "revogada" ? "Autorização desfeita no provedor" : "Ativa"}</dd>
        {atualizadaEm && (
          <>
            <dt className="text-conteudo-suave">Desde</dt>
            <dd className="font-medium">{new Date(atualizadaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</dd>
          </>
        )}
        {modoTeste !== null && (
          <>
            <dt className="text-conteudo-suave">Ambiente</dt>
            <dd className="font-medium">{modoTeste ? "Teste (sandbox)" : "Real"}</dd>
          </>
        )}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Botao aparencia="secundario" className="min-h-9 px-3" onClick={() => void conectarOauth(empresaId, provedor)}>
          Reconectar
        </Botao>
        <Botao aparencia="discreto" className="min-h-9 px-3" onClick={() => setConfirmando(true)}>
          Desconectar
        </Botao>
      </div>
      {confirmando && (
        <DialogoConfirmacao
          titulo={`Desconectar ${provedor.nome}?`}
          texto={`O Jaaa apaga o acesso à conta. Para revogar a autorização também no ${provedor.nome}, faça isso na sua conta de lá.`}
          rotuloConfirmar="Desconectar"
          perigosa
          ocupado={ocupado}
          erro={erro}
          aoConfirmar={() => void desconectar()}
          aoCancelar={() => {
            setConfirmando(false);
            setErro(null);
          }}
          idTitulo={`titulo-desconectar-${provedor.id}`}
        />
      )}
    </div>
  );
}
