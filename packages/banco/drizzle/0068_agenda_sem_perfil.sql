-- AGENDA SEM PERFIL (estrutural): o Perfil Profissional deixa de ser obrigatório para os dados da
-- agenda. A integridade fica centrada na AGENDA (as FKs compostas por agenda_id da 0065 continuam) e o
-- perfil, quando preenchido, continua obrigado a ser o da MESMA identidade e o MESMO da origem.
-- Nada é apagado: os dados atuais seguem com perfil_id preenchido; só a obrigação sai.

-- 1. A configuração é da AGENDA: a chave passa de perfil_id para agenda_id (já preenchida, NOT NULL e
--    única desde a 0066). O índice único próprio fica redundante com a chave.
ALTER TABLE "configuracoes_agenda" DROP CONSTRAINT "configuracoes_agenda_pkey";--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD CONSTRAINT "configuracoes_agenda_pkey" PRIMARY KEY ("agenda_id");--> statement-breakpoint
DROP INDEX "configuracoes_agenda_agenda_unico";--> statement-breakpoint

-- 2. perfil_id opcional nas tabelas da agenda (as FKs para o perfil continuam valendo quando preenchido;
--    as compostas por perfil, MATCH SIMPLE, só conferem quando ele existe).
ALTER TABLE "configuracoes_agenda" ALTER COLUMN "perfil_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ALTER COLUMN "perfil_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ALTER COLUMN "perfil_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "servicos_oferecidos" ALTER COLUMN "perfil_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ALTER COLUMN "perfil_id" DROP NOT NULL;--> statement-breakpoint

-- 3. A mesma atividade do catálogo não se repete na AGENDA (o índice por perfil não pega perfil nulo).
CREATE UNIQUE INDEX "servicos_perfil_servico_por_agenda_unico" ON "servicos_perfil" USING btree ("agenda_id","servico_id");--> statement-breakpoint

-- 4. O MESMO DONO (0066) com perfil opcional: sem perfil, a agenda basta; com perfil, ele tem de ser da
--    identidade dona da agenda.
CREATE OR REPLACE FUNCTION public.agenda_e_perfil_da_mesma_identidade() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  -- Sem agenda: quem responde é o NOT NULL da coluna. Sem perfil: agenda sem Perfil Profissional.
  IF NEW.agenda_id IS NULL OR NEW.perfil_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.agendas agenda JOIN public.perfis_profissionais perfil ON perfil.identidade_id = agenda.identidade_id
    WHERE agenda.id = NEW.agenda_id AND perfil.id = NEW.perfil_id
  ) THEN
    RAISE EXCEPTION 'A agenda % não é da identidade do perfil %.', NEW.agenda_id, NEW.perfil_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agenda_e_perfil_da_mesma_identidade';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

-- 5. O perfil do serviço é o da sua atividade, e o do agendamento é o do seu serviço — inclusive NULO
--    (a FK composta por perfil não confere quando ele falta). A agenda já é conferida pelas FKs
--    compostas por agenda_id.
CREATE FUNCTION public.perfil_igual_ao_da_origem() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  esperado uuid;
BEGIN
  IF TG_TABLE_NAME = 'servicos_oferecidos' THEN
    SELECT atividade.perfil_id INTO esperado FROM public.servicos_perfil atividade WHERE atividade.id = NEW.servico_perfil_id;
  ELSE
    SELECT servico.perfil_id INTO esperado FROM public.servicos_oferecidos servico WHERE servico.id = NEW.servico_oferecido_id;
  END IF;
  IF FOUND AND NEW.perfil_id IS DISTINCT FROM esperado THEN
    RAISE EXCEPTION 'O perfil de % não é o da origem (%).', TG_TABLE_NAME, esperado
      USING ERRCODE = 'check_violation', CONSTRAINT = 'perfil_igual_ao_da_origem';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER perfil_igual_ao_da_origem
  BEFORE INSERT OR UPDATE OF perfil_id, servico_perfil_id ON public.servicos_oferecidos
  FOR EACH ROW EXECUTE FUNCTION public.perfil_igual_ao_da_origem();--> statement-breakpoint
CREATE TRIGGER perfil_igual_ao_da_origem
  BEFORE INSERT OR UPDATE OF perfil_id, servico_oferecido_id ON public.agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.perfil_igual_ao_da_origem();
