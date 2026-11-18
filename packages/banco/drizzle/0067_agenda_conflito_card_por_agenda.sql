-- O NÚCLEO DA AGENDA PELA AGENDA: o conflito de horário e o card na conversa deixam de passar pelo
-- Perfil Profissional. Só funções e triggers: nenhum dado, coluna, FK ou índice muda (perfil_id
-- continua gravado e imutável no agendamento; o trigger agenda_e_perfil_da_mesma_identidade garante
-- que a agenda é a da identidade do perfil).

-- CONFLITO DE HORÁRIO (0054), agora por AGENDA: dois agendamentos não-cancelados da MESMA agenda não se
-- cruzam, contando o intervalo da configuração DESSA agenda depois de cada um (a mesma conta do motor).
-- A linha da AGENDA é travada antes da conferência: confirmações simultâneas da mesma agenda ficam em
-- fila e a conferência (nova leitura depois da trava, em READ COMMITTED) enxerga o que a anterior
-- gravou; agendas diferentes não se esperam. Mesmo erro e mesma constraint de antes.
CREATE OR REPLACE FUNCTION public.agendamentos_sem_conflito() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  intervalo interval;
BEGIN
  IF NEW.status = 'cancelado' THEN
    RETURN NEW;
  END IF;
  -- Mudança só de status (confirmado → concluído/não compareceu) não ocupa horário novo.
  IF TG_OP = 'UPDATE' AND OLD.status <> 'cancelado' AND NEW.inicio = OLD.inicio AND NEW.fim = OLD.fim AND NEW.agenda_id = OLD.agenda_id THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.agendas WHERE id = NEW.agenda_id FOR UPDATE;
  intervalo := make_interval(mins => coalesce((SELECT c.intervalo_minutos FROM public.configuracoes_agenda c WHERE c.agenda_id = NEW.agenda_id), 0));
  IF EXISTS (
    SELECT 1 FROM public.agendamentos a
     WHERE a.agenda_id = NEW.agenda_id
       AND a.id <> NEW.id
       AND a.status <> 'cancelado'
       AND a.inicio < NEW.fim + intervalo
       AND NEW.inicio < a.fim + intervalo
  ) THEN
    RAISE EXCEPTION 'Horário em conflito com outro agendamento do profissional.'
      USING ERRCODE = 'exclusion_violation', CONSTRAINT = 'agendamentos_sem_conflito';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
-- A coluna que decide agora é agenda_id (perfil_id e agenda_id são imutáveis no agendamento: 0058/0066).
DROP TRIGGER agendamentos_sem_conflito ON public.agendamentos;--> statement-breakpoint
CREATE TRIGGER agendamentos_sem_conflito
  BEFORE INSERT OR UPDATE OF inicio, fim, agenda_id, status ON public.agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.agendamentos_sem_conflito();--> statement-breakpoint

-- CARD NA CONVERSA (0056), com o prestador vindo da AGENDA: a identidade dona da agenda do agendamento.
-- Todas as regras de antes: não troca de agendamento nem de conversa, não é apagado para todos, só existe
-- na conversa direta entre o cliente e o prestador, enviado por um dos dois.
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
  SELECT agendamento.cliente_identidade_id, agenda.identidade_id INTO v_cliente, v_profissional
  FROM public.agendamentos agendamento
  JOIN public.agendas agenda ON agenda.id = agendamento.agenda_id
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
