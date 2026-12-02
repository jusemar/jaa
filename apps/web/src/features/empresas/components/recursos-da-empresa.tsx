"use client";

import {
  CAPACIDADES_COM_TELA,
  DESCRICAO_CAPACIDADE,
  NOME_SEGMENTO,
  ROTULO_CAPACIDADE,
  type CapacidadeEmpresa,
  type CatalogoTiposEmpresa,
  type Empresa,
  type SegmentoEmpresa,
} from "@jaa/contratos";
import { useEffect, useState } from "react";
import { avisar } from "@/components/ui/avisos";
import { Aviso, Botao, Carregando, CampoSelecao, CampoTexto, Cartao, Interruptor, Secao } from "@/components/ui/primitivos";
import { alterarCapacidadeEmpresa, definirTipoEmpresa, listarTiposEmpresa, obterEmpresa } from "../lib/api-empresas";
import { erroDaDescricao } from "../lib/criacao-empresa";
import { QrCodeDoEstabelecimento } from "@/features/compra-rapida/components/qr-code-do-estabelecimento";

/*
 * RECURSOS DA EMPRESA (Perfil → Recursos): o TIPO principal e o que a empresa usa. Ligar traz o que o
 * recurso exige; desligar é recusado pelo servidor se outro recurso depende dele ou se ele está em uso
 * (a mensagem dele aparece aqui). Trocar o tipo nunca desliga nada. Cada mudança relê as identidades,
 * para o menu acompanhar.
 */
export function RecursosDaEmpresa({ empresaId, aoMudar }: { empresaId: string; aoMudar: () => void }) {
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState<CapacidadeEmpresa | "tipo" | null>(null);
  const [trocandoTipo, setTrocandoTipo] = useState(false);

  useEffect(() => {
    let ativo = true;
    void obterEmpresa(empresaId).then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) setEmpresa(resultado.dados);
      else setErro(resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  async function alternar(capacidade: CapacidadeEmpresa, ativa: boolean) {
    setPendente(capacidade);
    const resultado = await alterarCapacidadeEmpresa(empresaId, capacidade, ativa);
    setPendente(null);
    if (!resultado.ok) return avisar.erro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    setEmpresa(resultado.dados);
    avisar.sucesso(ativa ? `${ROTULO_CAPACIDADE[capacidade]}: ligado` : `${ROTULO_CAPACIDADE[capacidade]}: desligado`);
    aoMudar();
  }

  if (!empresa) return erro ? <Aviso tom="erro">{erro}</Aviso> : <Carregando />;

  return (
    <div data-recursos-da-empresa className="flex flex-col gap-6">
      <Secao titulo="Tipo da empresa" descricao="O tipo sugere os recursos. Trocar o tipo nunca desliga um recurso que você já usa.">
        <Cartao className="flex flex-col gap-3 p-4">
          {!trocandoTipo ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span data-tipo-atual={empresa.tipo?.codigo ?? "nenhum"}>
                {empresa.tipo ? (
                  <>
                    <span className="font-medium">{empresa.tipoDescricao ?? empresa.tipo.nome}</span>
                    <span className="text-conteudo-suave"> · {NOME_SEGMENTO[empresa.tipo.segmento]}</span>
                  </>
                ) : (
                  <span className="text-conteudo-suave">Você ainda não escolheu o tipo da sua empresa.</span>
                )}
              </span>
              <Botao aparencia="secundario" data-trocar-tipo onClick={() => setTrocandoTipo(true)}>
                {empresa.tipo ? "Trocar tipo" : "Escolher tipo"}
              </Botao>
            </div>
          ) : (
            <TrocarTipo
              empresa={empresa}
              salvando={pendente === "tipo"}
              aoCancelar={() => setTrocandoTipo(false)}
              aoSalvar={async (tipoEmpresaId, tipoDescricao) => {
                setPendente("tipo");
                const resultado = await definirTipoEmpresa(empresaId, { tipoEmpresaId, ...(tipoDescricao ? { tipoDescricao } : {}) });
                setPendente(null);
                if (!resultado.ok) return avisar.erro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
                setEmpresa(resultado.dados);
                setTrocandoTipo(false);
                avisar.sucesso("Tipo salvo");
                aoMudar();
              }}
            />
          )}
        </Cartao>
      </Secao>

      <Secao titulo="Recursos" descricao="O que aparece no menu da empresa. Desligar não apaga nada: só fecha a área.">
        <Cartao className="flex flex-col divide-y divide-borda px-4">
          {CAPACIDADES_COM_TELA.map((capacidade) => (
            <div key={capacidade} data-recurso={capacidade} className="py-3">
              <Interruptor
                id={`recurso-${capacidade}`}
                rotulo={ROTULO_CAPACIDADE[capacidade]}
                descricao={DESCRICAO_CAPACIDADE[capacidade]}
                ligado={empresa.capacidades.includes(capacidade)}
                disabled={pendente !== null}
                aoMudar={(ligado) => void alternar(capacidade, ligado)}
              />
            </div>
          ))}
        </Cartao>
      </Secao>

      {/* Compra Rápida: o QR Code PERMANENTE do balcão (o link público). O QR Code Pix é outro, por pedido. */}
      {empresa.capacidades.includes("compra_rapida") && (
        <Secao titulo="QR Code do balcão" descricao="Abre a compra rápida da sua empresa. Escolha no cadastro de cada produto o que aparece nela.">
          <QrCodeDoEstabelecimento nome={empresa.nome} nomeUsuario={empresa.nomeUsuario} />
        </Secao>
      )}
    </div>
  );
}

function TrocarTipo({
  empresa,
  salvando,
  aoCancelar,
  aoSalvar,
}: {
  empresa: Empresa;
  salvando: boolean;
  aoCancelar: () => void;
  aoSalvar: (tipoEmpresaId: string, tipoDescricao: string | null) => Promise<void>;
}) {
  const [catalogo, setCatalogo] = useState<CatalogoTiposEmpresa | null>(null);
  const [segmento, setSegmento] = useState<SegmentoEmpresa>(empresa.tipo?.segmento ?? "alimentacao");
  const [tipoId, setTipoId] = useState(empresa.tipo?.id ?? "");
  const [descricao, setDescricao] = useState(empresa.tipoDescricao ?? "");

  useEffect(() => {
    let ativo = true;
    void listarTiposEmpresa().then((resultado) => ativo && resultado.ok && setCatalogo(resultado.dados));
    return () => {
      ativo = false;
    };
  }, []);

  if (!catalogo) return <Carregando />;
  const tipos = catalogo.segmentos.find((item) => item.segmento === segmento)?.tipos ?? [];
  const tipo = tipos.find((item) => item.id === tipoId) ?? null;
  const erroDescricao = tipo && descricao.trim() !== "" ? erroDaDescricao(tipo, descricao) : null;
  const pronto = tipo !== null && erroDaDescricao(tipo, descricao) === null;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoSelecao
          id="trocar-segmento"
          rotulo="Segmento"
          value={segmento}
          onChange={(evento) => {
            setSegmento(evento.target.value as SegmentoEmpresa);
            setTipoId("");
          }}
        >
          {catalogo.segmentos.map((item) => (
            <option key={item.segmento} value={item.segmento}>
              {item.nome}
            </option>
          ))}
        </CampoSelecao>
        <CampoSelecao id="trocar-tipo" rotulo="Tipo" value={tipoId} onChange={(evento) => setTipoId(evento.target.value)}>
          <option value="">Escolha…</option>
          {tipos.map((item) => (
            <option key={item.id} value={item.id}>
              {item.nome}
            </option>
          ))}
        </CampoSelecao>
      </div>
      {tipo?.exigeDescricao && (
        <CampoTexto id="trocar-descricao" rotulo="Qual é a sua atividade?" value={descricao} maxLength={60} erro={erroDescricao} onChange={(evento) => setDescricao(evento.target.value)} />
      )}
      {tipo && <p className="text-xs text-conteudo-suave">Recursos do tipo que você ainda não usa serão ligados. Nenhum recurso será desligado.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Botao aparencia="secundario" onClick={aoCancelar}>
          Cancelar
        </Botao>
        <Botao data-salvar-tipo disabled={!pronto} carregando={salvando} onClick={() => tipo && void aoSalvar(tipo.id, tipo.exigeDescricao ? descricao : null)}>
          Salvar tipo
        </Botao>
      </div>
    </div>
  );
}
