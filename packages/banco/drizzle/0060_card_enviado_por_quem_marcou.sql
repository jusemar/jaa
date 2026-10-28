-- O PROFISSIONAL também marca (agenda o cliente direto): o card do agendamento passa a ser "enviado" por
-- QUEM MARCOU — o cliente ou o profissional. Continua valendo: o card fica na conversa direta entre as
-- DUAS partes do agendamento, nunca muda de agendamento ou conversa e não é apagado para todos.
CREATE OR REPLACE FUNCTION public.mensagens_agendamento_coerente() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  v_cliente uuid;
  v_profissional uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.agendamento_id IS DISTINCT FROM OLD.agendamento_id
       OR (OLD.agendamento_id IS NOT NULL AND (NEW.conversa_id IS DISTINCT FROM OLD.conversa_id OR NEW.remetente_identidade_id IS DISTINCT FROM OLD.remetente_identidade_id)) THEN
      RAISE EXCEPTION 'O card de agendamento não muda de agendamento nem de conversa.'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
    END IF;
    IF OLD.tipo::text = 'agendamento' AND NEW.excluida_para_todos_em IS NOT NULL AND OLD.excluida_para_todos_em IS NULL THEN
      RAISE EXCEPTION 'O card de agendamento não é apagado para todos.'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.agendamento_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT agendamento.cliente_identidade_id, perfil.identidade_id INTO v_cliente, v_profissional
  FROM public.agendamentos agendamento
  JOIN public.perfis_profissionais perfil ON perfil.id = agendamento.perfil_id
  WHERE agendamento.id = NEW.agendamento_id;
  IF v_cliente IS NULL
     OR NEW.remetente_identidade_id NOT IN (v_cliente, v_profissional)
     OR NOT EXISTS (SELECT 1 FROM public.conversas conversa WHERE conversa.id = NEW.conversa_id AND conversa.tipo::text = 'direta')
     OR NOT EXISTS (SELECT 1 FROM public.participantes_conversa participante WHERE participante.conversa_id = NEW.conversa_id AND participante.identidade_id = v_cliente)
     OR NOT EXISTS (SELECT 1 FROM public.participantes_conversa participante WHERE participante.conversa_id = NEW.conversa_id AND participante.identidade_id = v_profissional) THEN
    RAISE EXCEPTION 'O card do agendamento % só existe na conversa entre o cliente e o profissional.', NEW.agendamento_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
  END IF;
  RETURN NEW;
END;
$$;
