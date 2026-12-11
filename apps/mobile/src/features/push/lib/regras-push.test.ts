/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CANAIS_PUSH, PREFERENCIAS_PUSH_PADRAO } from "@jaa/contratos";
import { alertaDoSistema, apresentacaoEmPrimeiroPlano, canaisAndroid, canalEmUso, comSom, destinoDoToque, ofertaDeAvisos } from "./regras-push.ts";

const PESSOAL = "0199b000-0000-7000-8000-000000000001";
const EMPRESA = "0199b000-0000-7000-8000-000000000002";
const OUTRA = "0199b000-0000-7000-8000-000000000003";
const ID = "0199b000-0000-7000-8000-000000000004";
const operaveis = [{ identidadeId: PESSOAL }, { identidadeId: EMPRESA }];
// O formato dos APKs instalados (0.7.0): nada a mais no `data` da mensagem.
const toque = (identidadeId: string) => ({ v: 1, evento: "nova-mensagem", identidadeId, conversaId: ID });

describe("push no app", () => {
  const silencio = { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
  const aviso = { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false };

  it("primeiro plano, push da identidade ATIVA com o realtime conectado: silêncio — o realtime e o som do Jaaa já avisaram", () => {
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(PESSOAL), PESSOAL, true), silencio);
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(EMPRESA), EMPRESA, true), silencio);
  });

  it("primeiro plano, push de OUTRA identidade operada: banner, bandeja e som (o realtime desta conexão não o entregou)", () => {
    // Agindo como pessoa, mensagem para a empresa (ou o Suporte): é o único aviso.
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(EMPRESA), PESSOAL, true), aviso);
    // Agindo como uma empresa, mensagem para outra empresa ou para a pessoal.
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(OUTRA), EMPRESA, true), aviso);
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(PESSOAL), EMPRESA, true), aviso);
  });

  it("primeiro plano sem realtime conectado (ou identidade ainda desconhecida): o push é o aviso", () => {
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(PESSOAL), PESSOAL, false), aviso);
    assert.deepEqual(apresentacaoEmPrimeiroPlano(toque(PESSOAL), null, true), aviso);
  });

  it("primeiro plano com payload estranho: nada aparece", () => {
    assert.deepEqual(apresentacaoEmPrimeiroPlano({ qualquer: 1 }, PESSOAL, true), silencio);
    assert.deepEqual(apresentacaoEmPrimeiroPlano(null, PESSOAL, false), silencio);
  });

  it("toque na identidade já ativa: abre sem trocar; agendamento também é destino", () => {
    assert.deepEqual(destinoDoToque(toque(PESSOAL), operaveis, PESSOAL), { tipo: "abrir", dados: toque(PESSOAL), trocarIdentidade: false });
    const agendamento = { v: 1, evento: "agendamento", identidadeId: PESSOAL, agendamentoId: ID, papel: "cliente" };
    assert.deepEqual(destinoDoToque(agendamento, operaveis, PESSOAL), { tipo: "abrir", dados: agendamento, trocarIdentidade: false });
  });

  it("toque em push da EMPRESA (ou do Suporte) agindo como pessoa: abre trocando para ela", () => {
    const destino = destinoDoToque(toque(EMPRESA), operaveis, PESSOAL);
    assert.equal(destino.tipo === "abrir" && destino.trocarIdentidade, true);
  });

  it("identidade que a conta NÃO opera (outra conta no aparelho, vínculo removido) ou payload estranho: ignora", () => {
    assert.deepEqual(destinoDoToque(toque(OUTRA), operaveis, PESSOAL), { tipo: "ignorar" });
    assert.deepEqual(destinoDoToque({ ...toque(PESSOAL), v: 2 }, operaveis, PESSOAL), { tipo: "ignorar" });
    assert.deepEqual(destinoDoToque({ evento: "url", url: "https://exemplo" }, operaveis, PESSOAL), { tipo: "ignorar" });
    assert.deepEqual(destinoDoToque(null, operaveis, PESSOAL), { tipo: "ignorar" });
  });

  it("oferta de permissão: pede enquanto o Android pergunta; depois orienta às configurações; 'Agora não' encerra", () => {
    assert.equal(ofertaDeAvisos({ status: "undetermined", podePerguntar: true }, false), "pedir");
    assert.equal(ofertaDeAvisos({ status: "denied", podePerguntar: true }, false), "pedir");
    assert.equal(ofertaDeAvisos({ status: "denied", podePerguntar: false }, false), "configuracoes");
    assert.equal(ofertaDeAvisos({ status: "granted", podePerguntar: false }, false), "nenhuma");
    assert.equal(ofertaDeAvisos({ status: "undetermined", podePerguntar: true }, true), "nenhuma");
    assert.equal(ofertaDeAvisos(null, false), "nenhuma", "antes de saber a permissão, nada aparece");
  });

  it("som padrão: mensagens e agendamentos usam os canais COM som (os mesmos ids de antes)", () => {
    assert.equal(canalEmUso("mensagens", PREFERENCIAS_PUSH_PADRAO), "mensagens");
    assert.equal(canalEmUso("agendamentos", PREFERENCIAS_PUSH_PADRAO), "agendamentos");
  });

  it("desligar só mensagens / só agendamentos / religar: cada categoria muda sozinha", () => {
    const semSomMensagens = comSom(PREFERENCIAS_PUSH_PADRAO, "mensagens", false);
    assert.deepEqual(semSomMensagens, { somMensagens: false, somAgendamentos: true });
    assert.equal(canalEmUso("mensagens", semSomMensagens), CANAIS_PUSH.mensagensSemSom.id);
    assert.equal(canalEmUso("agendamentos", semSomMensagens), CANAIS_PUSH.agendamentos.id);
    const semSomAgenda = comSom(PREFERENCIAS_PUSH_PADRAO, "agendamentos", false);
    assert.equal(canalEmUso("mensagens", semSomAgenda), CANAIS_PUSH.mensagens.id);
    assert.equal(canalEmUso("agendamentos", semSomAgenda), CANAIS_PUSH.agendamentosSemSom.id);
    assert.deepEqual(comSom(semSomMensagens, "mensagens", true), PREFERENCIAS_PUSH_PADRAO);
    assert.deepEqual(PREFERENCIAS_PUSH_PADRAO, { somMensagens: true, somAgendamentos: true }, "a troca não altera o original");
  });

  it("canais: quatro ids fixos (recriar não duplica); os de som sem `sound` como sempre, os sem som com `sound: null`", () => {
    const canais = canaisAndroid();
    assert.deepEqual(canais.map((canal) => canal.id), ["mensagens", "mensagens_sem_som", "agendamentos", "agendamentos_sem_som"]);
    assert.deepEqual(canaisAndroid(), canais, "a mesma especificação a cada abertura");
    for (const canal of canais) {
      const semSom = canal.id.endsWith("_sem_som");
      assert.equal("sound" in canal, semSom, canal.id);
      if (semSom) assert.equal(canal.sound, null);
    }
    assert.deepEqual(canais.slice(0, 1).map(({ id, name }) => [id, name]), [["mensagens", "Mensagens"]], "o canal existente mantém id e nome");
  });

  it("Android acima do Jaaa: canal silenciado ou bloqueado lá vira ALERTA, nunca é recriado nem sobrescrito", () => {
    assert.equal(alertaDoSistema(true, { bloqueado: false, comSom: true }), "nenhum");
    assert.equal(alertaDoSistema(true, { bloqueado: false, comSom: false }), "silenciado", "a pessoa tirou o som no Android");
    assert.equal(alertaDoSistema(true, { bloqueado: true, comSom: false }), "bloqueado");
    assert.equal(alertaDoSistema(false, { bloqueado: true, comSom: false }), "bloqueado", "bloqueado some até sem som");
    assert.equal(alertaDoSistema(false, { bloqueado: false, comSom: true }), "nenhum", "som ligado no Android, no canal sem som: escolha dela");
    assert.equal(alertaDoSistema(false, { bloqueado: false, comSom: false }), "nenhum");
    assert.equal(alertaDoSistema(true, null), "nenhum", "sem canal (iOS ou ainda não criado): nada a dizer");
  });
});
