ALTER TABLE "agendamentos" ALTER COLUMN "cliente_identidade_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots_financeiros_atendimento" ALTER COLUMN "cliente_identidade_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "cliente_externo_nome" text;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "cliente_externo_telefone" text;--> statement-breakpoint
CREATE UNIQUE INDEX "agendamentos_id_cliente_externo_unico" ON "agendamentos" USING btree ("agenda_id","id_cliente") WHERE "agendamentos"."cliente_identidade_id" is null;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_cliente_unico" CHECK (("agendamentos"."cliente_identidade_id" is null) = ("agendamentos"."cliente_externo_nome" is not null) and ("agendamentos"."cliente_externo_telefone" is null or "agendamentos"."cliente_externo_nome" is not null));--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_cliente_externo_valido" CHECK (("agendamentos"."cliente_externo_nome" is null or (char_length("agendamentos"."cliente_externo_nome") between 1 and 80 and "agendamentos"."cliente_externo_nome" = btrim("agendamentos"."cliente_externo_nome"))) and ("agendamentos"."cliente_externo_telefone" is null or "agendamentos"."cliente_externo_telefone" ~ '^\+55[0-9]{10,11}$'));--> statement-breakpoint
-- Cliente sem conta: nome e telefone fazem parte do CONTRATADO (snapshot), como a identidade do cliente — não mudam.
CREATE OR REPLACE FUNCTION public.agendamentos_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_troca boolean := NEW.agenda_id IS DISTINCT FROM OLD.agenda_id OR NEW.vinculo_id IS DISTINCT FROM OLD.vinculo_id OR NEW.servico_vinculo_id IS DISTINCT FROM OLD.servico_vinculo_id;
BEGIN
  IF v_troca AND (OLD.vinculo_id IS NULL OR NEW.vinculo_id IS NULL OR OLD.status <> 'confirmado' OR OLD.inicio_real_em IS NOT NULL) THEN
    RAISE EXCEPTION 'Só atendimento pela empresa, ainda não iniciado, troca de profissional.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF NEW.perfil_id IS DISTINCT FROM OLD.perfil_id
     OR NEW.servico_oferecido_id IS DISTINCT FROM OLD.servico_oferecido_id
     OR NEW.cliente_identidade_id IS DISTINCT FROM OLD.cliente_identidade_id
     OR NEW.cliente_externo_nome IS DISTINCT FROM OLD.cliente_externo_nome
     OR NEW.cliente_externo_telefone IS DISTINCT FROM OLD.cliente_externo_telefone
     OR NEW.servico_nome IS DISTINCT FROM OLD.servico_nome
     OR NEW.atividade_nome IS DISTINCT FROM OLD.atividade_nome
     OR NEW.preco_centavos IS DISTINCT FROM OLD.preco_centavos
     OR NEW.duracao_minutos IS DISTINCT FROM OLD.duracao_minutos
     OR NEW.fuso_horario IS DISTINCT FROM OLD.fuso_horario
     OR NEW.observacao IS DISTINCT FROM OLD.observacao
     OR NEW.antecedencia_alteracao_cliente_minutos IS DISTINCT FROM OLD.antecedencia_alteracao_cliente_minutos
     OR NEW.id_cliente IS DISTINCT FROM OLD.id_cliente
     OR NEW.encaixe IS DISTINCT FROM OLD.encaixe
     OR NEW.retorno_de_id IS DISTINCT FROM OLD.retorno_de_id
     OR NEW.minutos_extras < OLD.minutos_extras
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
  IF NEW.inicio IS DISTINCT FROM OLD.inicio AND OLD.inicio_real_em IS NOT NULL THEN
    RAISE EXCEPTION 'Atendimento já iniciado não muda de início.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  IF (OLD.chegada_em IS NOT NULL AND NEW.chegada_em IS DISTINCT FROM OLD.chegada_em)
     OR (OLD.inicio_real_em IS NOT NULL AND NEW.inicio_real_em IS DISTINCT FROM OLD.inicio_real_em)
     OR (OLD.conclusao_real_em IS NOT NULL AND NEW.conclusao_real_em IS DISTINCT FROM OLD.conclusao_real_em)
     OR (OLD.profissional_original_id IS NOT NULL AND NEW.profissional_original_id IS DISTINCT FROM OLD.profissional_original_id)
     OR (OLD.status <> 'confirmado' AND (NEW.chegada_em IS DISTINCT FROM OLD.chegada_em OR NEW.inicio_real_em IS DISTINCT FROM OLD.inicio_real_em)) THEN
    RAISE EXCEPTION 'Os fatos do atendimento só são registrados uma vez, com ele em aberto.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_alteracao_valida';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- O card continua obrigatório para todo agendamento COM cliente do Jaaa; o cliente sem conta não tem conversa.
CREATE OR REPLACE FUNCTION public.agendamentos_com_card() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.cliente_identidade_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.mensagens WHERE agendamento_id = NEW.id) THEN
    RAISE EXCEPTION 'Agendamento % sem o card na conversa.', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_com_card';
  END IF;
  RETURN NULL;
END;
$$;
