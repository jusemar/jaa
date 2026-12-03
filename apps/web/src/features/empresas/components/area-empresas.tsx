"use client";

import { MAXIMO_EMPRESAS_CRIADAS_POR_CONTA, avisoLimiteDeEmpresas, podeCriarEmpresa, type Empresa } from "@jaa/contratos";
import { useEffect, useState } from "react";
import { useCapacidadesSessao } from "@/components/navegacao/capacidades-sessao";
import { Botao } from "@/components/ui/primitivos";
import { IconeCheck } from "@/components/ui/icones";
import { LinkDoJaa } from "@/features/link/components/link-do-jaa";
import { listarMinhasEmpresas, obterEmpresa } from "../lib/api-empresas";
import { proximosPassosDaEmpresa, type PassoDaEmpresa } from "../lib/proximos-passos";
import { FluxoCriarEmpresa } from "./fluxo-criar-empresa";
import { ListaEmpresas } from "./lista-empresas";

/*
 * "Minhas empresas" — criar e abrir as empresas desta CONTA.
 *
 * A administração de cada empresa (produtos, pedidos, logística) não mora mais aqui: ela aparece
 * quando a pessoa passa a AGIR COMO aquela empresa, no seletor de identidade. Empilhar tudo numa
 * tela só era exatamente o que deixava a interface ilegível.
 *
 * Visitante (Link do Jaa) vê esta mesma área, sem empresas; "Criar empresa" pede conta.
 *
 * DEPOIS DE CRIAR: confirmação clara, o Link do Jaa da empresa (copiável) e o caminho para administrá-la —
 * "Administrar" troca para a empresa e cada próximo passo abre a área dele já agindo como ela. Sem
 * assistente obrigatório: quem já sabe o caminho só segue.
 */

export function AreaEmpresas({ aoEmpresaCriada, aoAdministrar }: { aoEmpresaCriada: () => void; aoAdministrar?: ((empresa: Empresa, area: PassoDaEmpresa["area"]) => void) | undefined }) {
  const { visitante, exigirConta } = useCapacidadesSessao();
  // null = a lista ainda não chegou: antes disso não se sabe se a conta já criou a empresa dela.
  // Visitante não tem empresa (nem pode ter): a lista nem é pedida.
  const [empresas, setEmpresas] = useState<Empresa[] | null>(() => (visitante ? [] : null));
  // Teto EFETIVO desta conta, dito pela API (a regra geral, ou a exceção da operação para esta conta).
  const [maximoCriadas, setMaximoCriadas] = useState(MAXIMO_EMPRESAS_CRIADAS_POR_CONTA);
  const podeCriar = empresas !== null && podeCriarEmpresa(empresas, maximoCriadas);
  // Já criou a dela: o botão continua à vista, DESATIVADO, com o motivo ao lado (a API recusaria).
  const limiteAtingido = empresas !== null && !podeCriar;
  const [aberta, setAberta] = useState<Empresa | null>(null);
  const [criando, setCriando] = useState(false);
  const [criada, setCriada] = useState<Empresa | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function carregar() {
    const resultado = await listarMinhasEmpresas();
    if (resultado.ok) {
      setEmpresas(resultado.dados.empresas);
      setMaximoCriadas(resultado.dados.maximoEmpresasCriadas ?? MAXIMO_EMPRESAS_CRIADAS_POR_CONTA);
    } else setErro(resultado.mensagem);
  }

  useEffect(() => {
    if (visitante) return;
    let ativo = true;
    void listarMinhasEmpresas().then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) {
        setEmpresas(resultado.dados.empresas);
        setMaximoCriadas(resultado.dados.maximoEmpresasCriadas ?? MAXIMO_EMPRESAS_CRIADAS_POR_CONTA);
      } else setErro(resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [visitante]);

  async function abrir(empresa: Empresa) {
    // Sempre relê do servidor: a lista local não é autorização.
    const resultado = await obterEmpresa(empresa.id);
    if (!resultado.ok) {
      setErro(resultado.mensagem);
      setAberta(null);
      return;
    }
    setErro(null);
    setAberta(resultado.dados);
  }

  async function aoCriada(empresa: Empresa) {
    setCriando(false);
    setCriada(empresa);
    setAberta(null);
    await carregar();
    aoEmpresaCriada();
  }

  return (
    <section aria-label="Minhas empresas" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Minhas empresas</h2>
        <span className="flex flex-col items-end gap-1">
          <button
            type="button"
            data-criar-empresa
            disabled={!podeCriar}
            aria-describedby={limiteAtingido ? "limite-de-empresas" : undefined}
            onClick={() => {
              if (visitante) exigirConta("Para criar uma empresa, você precisa de uma conta no Jaaa.");
              else if (podeCriar) setCriando((atual) => !atual);
            }}
            className="rounded-jaa border px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            {podeCriar && criando ? "Cancelar" : "+ Criar empresa"}
          </button>
          {limiteAtingido && (
            <span id="limite-de-empresas" data-limite-de-empresas className="text-xs text-conteudo-suave">
              {avisoLimiteDeEmpresas(maximoCriadas)}
            </span>
          )}
        </span>
      </div>

      {podeCriar && criando && <FluxoCriarEmpresa aoCriada={(empresa) => void aoCriada(empresa)} />}

      {criada && <EmpresaCriada empresa={criada} aoAdministrar={aoAdministrar} aoFechar={() => setCriada(null)} />}

      <ListaEmpresas empresas={empresas ?? []} aoAbrir={(empresa) => void abrir(empresa)} {...(aoAdministrar ? { aoAdministrar: (empresa: Empresa) => aoAdministrar(empresa, "perfil") } : {})} />

      {aberta && (
        <dl aria-label="Empresa aberta" className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-jaa bg-superficie-suave p-3 text-sm">
          <dt className="text-conteudo-suave">Empresa</dt>
          <dd>{aberta.nome}</dd>
          <dt className="text-conteudo-suave">Tipo</dt>
          <dd data-tipo-empresa>{aberta.tipo ? (aberta.tipoDescricao ?? aberta.tipo.nome) : "Não escolhido"}</dd>
          <dt className="text-conteudo-suave">@usuario</dt>
          <dd>@{aberta.nomeUsuario}</dd>
          <dt className="text-conteudo-suave">Link</dt>
          <dd className="min-w-0">
            <LinkDoJaa nomeUsuario={aberta.nomeUsuario} />
          </dd>
          <dt className="text-conteudo-suave">Seu papel</dt>
          <dd data-papel={aberta.papel}>Proprietário</dd>
          <dt className="text-conteudo-suave">Status</dt>
          <dd>{aberta.status === "ativa" ? "Ativa" : aberta.status}</dd>
        </dl>
      )}

      {erro && (
        <p role="alert" className="text-sm text-perigo">
          {erro}
        </p>
      )}
    </section>
  );
}

/** "Empresa criada": confirmação, o Link do Jaa e o caminho para administrar (agir como a empresa). */
function EmpresaCriada({ empresa, aoAdministrar, aoFechar }: { empresa: Empresa; aoAdministrar?: ((empresa: Empresa, area: PassoDaEmpresa["area"]) => void) | undefined; aoFechar: () => void }) {
  const passos = proximosPassosDaEmpresa(empresa.capacidades, empresa.tipo?.segmento ?? null);
  return (
    <div data-empresa-criada={empresa.id} role="status" className="flex flex-col gap-3 rounded-jaa border border-marca/40 bg-marca-suave/40 p-3 text-sm sm:p-4">
      <p className="flex items-center gap-2 font-semibold text-conteudo">
        <IconeCheck className="h-5 w-5 text-marca" /> {empresa.nome} foi criada
      </p>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-conteudo">Link da empresa no Jaaa</span>
        <LinkDoJaa nomeUsuario={empresa.nomeUsuario} />
      </div>
      <p className="text-conteudo-suave">
        Você continua agindo como <span className="font-medium text-conteudo">você</span>. Para administrar a empresa, passe a <span className="font-medium text-conteudo">agir como {empresa.nome}</span>: o menu muda para as áreas dela. Para voltar, toque no seu nome no menu e escolha você.
      </p>
      {aoAdministrar && (
        <>
          <div>
            <Botao data-administrar-criada onClick={() => aoAdministrar(empresa, "perfil")}>
              Administrar {empresa.nome}
            </Botao>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-conteudo">Próximos passos</span>
            <ul className="flex flex-col divide-y divide-borda overflow-hidden rounded-jaa border border-borda bg-superficie">
              {passos.map((passo) => (
                <li key={passo.id}>
                  <button type="button" data-proximo-passo={passo.id} onClick={() => aoAdministrar(empresa, passo.area)} className="flex min-h-12 w-full flex-col items-start px-3 py-2 text-left hover:bg-superficie-suave">
                    <span className="font-medium text-conteudo">{passo.titulo}</span>
                    <span className="text-xs text-conteudo-suave">{passo.descricao}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <div>
        <Botao aparencia="discreto" onClick={aoFechar}>
          Fechar
        </Botao>
      </div>
    </div>
  );
}
