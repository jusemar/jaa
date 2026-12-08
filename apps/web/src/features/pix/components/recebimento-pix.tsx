"use client";

import {
  LIMITES_RECEBIMENTO_PIX,
  ROTULO_TIPO_CHAVE_PIX,
  TIPOS_CHAVE_PIX,
  normalizarChavePix,
  type RecebimentoPix,
  type SituacaoRecebimentoPix,
  type TipoChavePix,
} from "@jaa/contratos";
import { useEffect, useState, type FormEvent } from "react";
import { avisar } from "@/components/ui/avisos";
import { DialogoConfirmacao } from "@/components/ui/confirmacao";
import { Aviso, Botao, Carregando, CampoSelecao, CampoTexto } from "@/components/ui/primitivos";
import { obterRecebimentoPix, removerRecebimentoPix, salvarRecebimentoPix } from "../lib/api-recebimento-pix";
import { exibirChavePix, finalDaChavePix, mascararChavePix } from "../lib/mascara-chave-pix";

/*
 * RECEBIMENTO VIA PIX (Perfil → Recursos, junto da Compra Rápida): a chave Pix da PRÓPRIA empresa. Sem ela
 * a Compra Rápida não abre ao público. Trocar a chave é trocar para onde vai o dinheiro: pede confirmação
 * mostrando só o final da chave nova (o servidor limita as trocas e guarda o histórico). O formulário confere o formato antes de enviar (o servidor confere
 * de novo); o Jaaa NÃO confirma que a chave existe nem que é da empresa — isso só o banco do pagador vê.
 */

const DICA_CHAVE: Record<TipoChavePix, string> = {
  cpf: "Só os números ou com pontuação: 123.456.789-09.",
  cnpj: "Com ou sem pontuação. Aceita o CNPJ alfanumérico.",
  telefone: "Celular com DDD: (31) 98765-4321.",
  email: "O e-mail cadastrado como chave no seu banco.",
  aleatoria: "A chave de 36 caracteres que o seu banco gerou.",
};

interface Formulario {
  tipoChave: TipoChavePix;
  chave: string;
  nomeRecebedor: string;
  cidade: string;
}

function formularioInicial(situacao: SituacaoRecebimentoPix): Formulario {
  const atual = situacao.recebimento;
  return {
    tipoChave: atual?.tipoChave ?? "cnpj",
    chave: atual ? mascararChavePix(atual.tipoChave, atual.chave) : "",
    nomeRecebedor: atual?.nomeRecebedor ?? situacao.sugestao.nomeRecebedor,
    cidade: atual?.cidade ?? situacao.sugestao.cidade,
  };
}

// `aoMudar`: avisa quem mostra o resumo (a Central de Pagamentos) que a chave foi salva ou removida.
export function RecebimentoPixDaEmpresa({ empresaId, aoMudar }: { empresaId: string; aoMudar?: () => void }) {
  const [situacao, setSituacao] = useState<SituacaoRecebimentoPix | null>(null);
  const [erroCarregar, setErroCarregar] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);

  useEffect(() => {
    let ativo = true;
    void obterRecebimentoPix(empresaId).then((resultado) => {
      if (!ativo) return;
      if (resultado.ok) {
        setSituacao(resultado.dados);
        setEditando(resultado.dados.recebimento === null);
      } else setErroCarregar(resultado.mensagem);
    });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  if (erroCarregar) return <Aviso tom="erro">{erroCarregar}</Aviso>;
  if (!situacao) return <Carregando texto="Carregando o recebimento Pix…" />;

  const atualizar = (recebimento: RecebimentoPix | null) => {
    setSituacao({ ...situacao, recebimento });
    setEditando(recebimento === null);
    aoMudar?.();
  };

  return (
    <div data-recebimento-pix className="flex flex-col gap-3">
      {situacao.liberado === false ? (
        <Aviso>
          O recebimento via Pix desta empresa ainda não foi liberado pelo Jaaa. Você já pode cadastrar a chave: a compra rápida e o autoatendimento abrem ao público assim que a liberação
          acontecer.
        </Aviso>
      ) : situacao.recebimento === null ? (
        <Aviso tom="atencao">Cadastre a chave Pix para abrir a compra rápida e o autoatendimento ao público. Sem ela, os clientes não conseguem fazer pedidos.</Aviso>
      ) : null}
      {situacao.recebimento && !editando ? (
        <ResumoRecebimento recebimento={situacao.recebimento} aoAlterar={() => setEditando(true)} empresaId={empresaId} aoRemover={() => atualizar(null)} />
      ) : (
        <FormularioRecebimento
          empresaId={empresaId}
          inicial={formularioInicial(situacao)}
          existente={situacao.recebimento !== null}
          aoSalvar={atualizar}
          aoCancelar={situacao.recebimento ? () => setEditando(false) : null}
        />
      )}
      <Aviso>
        O Jaaa confere só o formato da chave: não consulta o seu banco. Depois de salvar, faça um Pix de teste de poucos centavos e confira se o nome mostrado pelo banco é o da sua empresa. O
        dinheiro cai direto na sua conta, sem taxa do Jaaa, e quem confirma cada pagamento é você.
      </Aviso>
    </div>
  );
}

function ResumoRecebimento({ recebimento, empresaId, aoAlterar, aoRemover }: { recebimento: RecebimentoPix; empresaId: string; aoAlterar: () => void; aoRemover: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  const [removendo, setRemovendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function remover() {
    setRemovendo(true);
    const resultado = await removerRecebimentoPix(empresaId);
    setRemovendo(false);
    if (!resultado.ok) return setErro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    setConfirmando(false);
    avisar.sucesso("Chave Pix removida");
    aoRemover();
  }

  return (
    <div className="rounded-jaa border border-borda bg-superficie p-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-conteudo-suave">{ROTULO_TIPO_CHAVE_PIX[recebimento.tipoChave]}</dt>
        <dd data-chave-pix className="min-w-0 font-medium [overflow-wrap:anywhere]">
          {exibirChavePix(recebimento.tipoChave, recebimento.chave)}
        </dd>
        <dt className="text-conteudo-suave">Recebedor</dt>
        <dd className="font-medium">{recebimento.nomeRecebedor}</dd>
        <dt className="text-conteudo-suave">Cidade</dt>
        <dd className="font-medium">{recebimento.cidade}</dd>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <Botao aparencia="secundario" onClick={aoAlterar}>
          Alterar chave
        </Botao>
        <Botao aparencia="discreto" onClick={() => setConfirmando(true)}>
          Remover
        </Botao>
      </div>
      {confirmando && (
        <DialogoConfirmacao
          titulo="Remover a chave Pix?"
          texto="A compra rápida deixa de aceitar pedidos novos. Os pedidos já feitos continuam com o Pix que receberam."
          rotuloConfirmar="Remover chave"
          perigosa
          ocupado={removendo}
          erro={erro}
          aoConfirmar={() => void remover()}
          aoCancelar={() => {
            setConfirmando(false);
            setErro(null);
          }}
          idTitulo="titulo-remover-chave-pix"
        />
      )}
    </div>
  );
}

function FormularioRecebimento({
  empresaId,
  inicial,
  existente,
  aoSalvar,
  aoCancelar,
}: {
  empresaId: string;
  inicial: Formulario;
  existente: boolean;
  aoSalvar: (recebimento: RecebimentoPix) => void;
  aoCancelar: (() => void) | null;
}) {
  const [formulario, setFormulario] = useState<Formulario>(inicial);
  const [erroChave, setErroChave] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // Troca de chave existente: confirmação explícita com o final da chave nova antes de gravar.
  const [confirmarTroca, setConfirmarTroca] = useState<string | null>(null);
  const mudar = (campo: keyof Formulario, valor: string) => setFormulario((atual) => ({ ...atual, [campo]: valor }));
  const mudarTipo = (tipo: TipoChavePix) => setFormulario((atual) => ({ ...atual, tipoChave: tipo, chave: mascararChavePix(tipo, atual.chave) }));

  async function gravar() {
    setSalvando(true);
    const resultado = await salvarRecebimentoPix(empresaId, formulario);
    setSalvando(false);
    setConfirmarTroca(null);
    if (!resultado.ok) return avisar.erro(resultado.status === 0 ? "Sem conexão. Tente de novo." : resultado.mensagem);
    avisar.sucesso(existente ? "Chave Pix alterada" : "Chave Pix cadastrada");
    aoSalvar(resultado.dados);
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    const chave = normalizarChavePix(formulario.tipoChave, formulario.chave);
    if (!chave.ok) return setErroChave(chave.mensagem);
    setErroChave(null);
    if (existente) return setConfirmarTroca(chave.chave);
    void gravar();
  }

  return (
    <form data-formulario-recebimento-pix onSubmit={enviar} className="flex flex-col gap-3 rounded-jaa border border-borda bg-superficie p-4">
      <CampoSelecao id="pix-tipo-chave" rotulo="Tipo de chave" value={formulario.tipoChave} onChange={(evento) => mudarTipo(evento.target.value as TipoChavePix)}>
        {TIPOS_CHAVE_PIX.map((tipo) => (
          <option key={tipo} value={tipo}>
            {ROTULO_TIPO_CHAVE_PIX[tipo]}
          </option>
        ))}
      </CampoSelecao>
      <CampoTexto
        id="pix-chave"
        rotulo="Chave Pix"
        dica={DICA_CHAVE[formulario.tipoChave]}
        erro={erroChave}
        value={formulario.chave}
        onChange={(evento) => mudar("chave", mascararChavePix(formulario.tipoChave, evento.target.value))}
        inputMode={formulario.tipoChave === "cpf" || formulario.tipoChave === "telefone" ? "numeric" : formulario.tipoChave === "email" ? "email" : "text"}
        autoComplete="off"
        spellCheck={false}
        maxLength={120}
        required
      />
      <CampoTexto
        id="pix-nome-recebedor"
        rotulo="Nome do recebedor"
        dica={`Até ${LIMITES_RECEBIMENTO_PIX.nomeMaximo} letras, sem acento no QR Code. O banco do cliente mostra o nome cadastrado na chave.`}
        value={formulario.nomeRecebedor}
        onChange={(evento) => mudar("nomeRecebedor", evento.target.value)}
        maxLength={LIMITES_RECEBIMENTO_PIX.nomeMaximo}
        required
      />
      <CampoTexto
        id="pix-cidade"
        rotulo="Cidade"
        dica={`Até ${LIMITES_RECEBIMENTO_PIX.cidadeMaxima} letras (abrevie se precisar).`}
        value={formulario.cidade}
        onChange={(evento) => mudar("cidade", evento.target.value)}
        maxLength={LIMITES_RECEBIMENTO_PIX.cidadeMaxima}
        required
      />
      {existente && <p className="text-xs text-conteudo-suave">Pedidos já feitos continuam com o Pix que receberam; a chave nova vale para os próximos.</p>}
      <div className="flex flex-wrap gap-2">
        <Botao type="submit" carregando={salvando}>
          {existente ? "Salvar nova chave" : "Cadastrar chave Pix"}
        </Botao>
        {aoCancelar && (
          <Botao aparencia="discreto" onClick={aoCancelar}>
            Cancelar
          </Botao>
        )}
      </div>
      {confirmarTroca && (
        <DialogoConfirmacao
          titulo="Trocar a chave Pix?"
          texto={`Os próximos pagamentos irão para a conta da chave ${finalDaChavePix(confirmarTroca)}. Confira se ela é mesmo da sua empresa.`}
          rotuloConfirmar="Trocar chave"
          ocupado={salvando}
          erro={null}
          aoConfirmar={() => void gravar()}
          aoCancelar={() => setConfirmarTroca(null)}
          idTitulo="titulo-trocar-chave-pix"
        />
      )}
    </form>
  );
}
