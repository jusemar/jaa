-- PRAZO DE ALTERAÇÃO PELO CLIENTE: até quanto antes do início o cliente ainda cancela/reagenda.
-- Configuração do profissional (vale para NOVOS agendamentos) e SNAPSHOT em cada agendamento. Os que já
-- existiam ficam com 0 = "até o início", o comportamento de antes desta migration.
ALTER TABLE "configuracoes_agenda" ADD COLUMN "antecedencia_alteracao_cliente_minutos" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "antecedencia_alteracao_cliente_minutos" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD CONSTRAINT "configuracoes_agenda_alteracao_cliente_valida" CHECK ("configuracoes_agenda"."antecedencia_alteracao_cliente_minutos" between 0 and 10080);--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_alteracao_cliente_valida" CHECK ("agendamentos"."antecedencia_alteracao_cliente_minutos" between 0 and 10080);
--> statement-breakpoint
-- O snapshot da política entra na lista do que nunca muda num agendamento (mesma função da 0055).
CREATE OR REPLACE FUNCTION public.agendamentos_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.perfil_id IS DISTINCT FROM OLD.perfil_id
     OR NEW.servico_oferecido_id IS DISTINCT FROM OLD.servico_oferecido_id
     OR NEW.cliente_identidade_id IS DISTINCT FROM OLD.cliente_identidade_id
     OR NEW.servico_nome IS DISTINCT FROM OLD.servico_nome
     OR NEW.atividade_nome IS DISTINCT FROM OLD.atividade_nome
     OR NEW.preco_centavos IS DISTINCT FROM OLD.preco_centavos
     OR NEW.duracao_minutos IS DISTINCT FROM OLD.duracao_minutos
     OR NEW.fuso_horario IS DISTINCT FROM OLD.fuso_horario
     OR NEW.observacao IS DISTINCT FROM OLD.observacao
     OR NEW.antecedencia_alteracao_cliente_minutos IS DISTINCT FROM OLD.antecedencia_alteracao_cliente_minutos
     OR NEW.id_cliente IS DISTINCT FROM OLD.id_cliente
     OR NEW.criado_em IS DISTINCT FROM OLD.criado_em THEN
    RAISE EXCEPTION 'O que foi contratado no agendamento não muda.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'confirmado' AND NEW.status IN ('cancelado', 'concluido', 'nao_compareceu')) THEN
    RAISE EXCEPTION 'Transição de status inválida: % → %.', OLD.status, NEW.status
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF (NEW.inicio IS DISTINCT FROM OLD.inicio OR NEW.fim IS DISTINCT FROM OLD.fim) AND OLD.status <> 'confirmado' THEN
    RAISE EXCEPTION 'Só agendamento confirmado muda de horário.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;
