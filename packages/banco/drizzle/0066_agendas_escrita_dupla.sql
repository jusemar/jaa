-- AGENDA OBRIGATÓRIA (escrita dupla). Desde a 0065 o servidor passa a gravar agenda_id junto com
-- perfil_id; esta migration completa o que nasceu entre as duas (perfis sem agenda, filhos com
-- agenda_id NULL), confere que tudo bate e torna agenda_id obrigatório. O domínio continua LENDO por
-- perfil_id: nenhum comportamento muda.
--
-- A relação é PELA IDENTIDADE (perfil.identidade_id = agenda.identidade_id), nunca pela igualdade dos
-- ids: a 0065 reaproveitou o id do perfil, mas uma identidade que já tinha agenda continua com a dela.

-- 1. Agenda para todo perfil cuja identidade ainda não tem: o id, o fuso e a data do perfil.
INSERT INTO "agendas" ("id", "identidade_id", "fuso_horario", "ativa", "criado_em", "atualizado_em")
SELECT "perfil"."id", "perfil"."identidade_id", "perfil"."fuso_horario", true, "perfil"."criado_em", "perfil"."criado_em"
FROM "perfis_profissionais" "perfil"
WHERE NOT EXISTS (SELECT 1 FROM "agendas" WHERE "agendas"."identidade_id" = "perfil"."identidade_id");--> statement-breakpoint

-- 2. agenda_id que faltou = a agenda da identidade do perfil (uma só: agendas_identidade_unico). Na ordem
--    das FKs compostas: atividade, depois o serviço DELA, depois o agendamento do serviço.
UPDATE "configuracoes_agenda" SET "agenda_id" = "agenda"."id"
FROM "perfis_profissionais" "perfil" JOIN "agendas" "agenda" ON "agenda"."identidade_id" = "perfil"."identidade_id"
WHERE "configuracoes_agenda"."agenda_id" IS NULL AND "perfil"."id" = "configuracoes_agenda"."perfil_id";--> statement-breakpoint
UPDATE "bloqueios_agenda" SET "agenda_id" = "agenda"."id"
FROM "perfis_profissionais" "perfil" JOIN "agendas" "agenda" ON "agenda"."identidade_id" = "perfil"."identidade_id"
WHERE "bloqueios_agenda"."agenda_id" IS NULL AND "perfil"."id" = "bloqueios_agenda"."perfil_id";--> statement-breakpoint
UPDATE "servicos_perfil" SET "agenda_id" = "agenda"."id"
FROM "perfis_profissionais" "perfil" JOIN "agendas" "agenda" ON "agenda"."identidade_id" = "perfil"."identidade_id"
WHERE "servicos_perfil"."agenda_id" IS NULL AND "perfil"."id" = "servicos_perfil"."perfil_id";--> statement-breakpoint
UPDATE "servicos_oferecidos" SET "agenda_id" = "atividade"."agenda_id"
FROM "servicos_perfil" "atividade"
WHERE "servicos_oferecidos"."agenda_id" IS NULL AND "atividade"."id" = "servicos_oferecidos"."servico_perfil_id";--> statement-breakpoint
UPDATE "agendamentos" SET "agenda_id" = "servico"."agenda_id"
FROM "servicos_oferecidos" "servico"
WHERE "agendamentos"."agenda_id" IS NULL AND "servico"."id" = "agendamentos"."servico_oferecido_id";--> statement-breakpoint

-- 3. Conferência: nada sem agenda e nenhuma agenda de OUTRA identidade que não a do perfil. Caso
--    inconsistente não é "consertado" por escolha arbitrária: a migration para aqui.
DO $$
DECLARE
  problema text;
BEGIN
  SELECT tabela INTO problema FROM (
    SELECT 'configuracoes_agenda' AS tabela, c.agenda_id, c.perfil_id FROM configuracoes_agenda c
    UNION ALL SELECT 'bloqueios_agenda', b.agenda_id, b.perfil_id FROM bloqueios_agenda b
    UNION ALL SELECT 'servicos_perfil', s.agenda_id, s.perfil_id FROM servicos_perfil s
    UNION ALL SELECT 'servicos_oferecidos', o.agenda_id, o.perfil_id FROM servicos_oferecidos o
    UNION ALL SELECT 'agendamentos', a.agenda_id, a.perfil_id FROM agendamentos a
  ) filhos
  WHERE filhos.agenda_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM agendas agenda JOIN perfis_profissionais perfil ON perfil.identidade_id = agenda.identidade_id
       WHERE agenda.id = filhos.agenda_id AND perfil.id = filhos.perfil_id
     )
  LIMIT 1;
  IF problema IS NOT NULL THEN
    RAISE EXCEPTION 'Agenda inconsistente em % (agenda_id ausente ou de outra identidade que não a do perfil).', problema;
  END IF;
END;
$$;--> statement-breakpoint

-- 4. Obrigatório daqui em diante.
ALTER TABLE "configuracoes_agenda" ALTER COLUMN "agenda_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ALTER COLUMN "agenda_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ALTER COLUMN "agenda_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "servicos_oferecidos" ALTER COLUMN "agenda_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agendamentos" ALTER COLUMN "agenda_id" SET NOT NULL;--> statement-breakpoint

-- 5. O MESMO DONO: a agenda gravada é a da identidade do perfil. Vale nas raízes (configuração, bloqueio,
--    atividade); serviço e agendamento herdam pela FK composta com a atividade e com o serviço.
CREATE FUNCTION public.agenda_e_perfil_da_mesma_identidade() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  -- Sem agenda: quem responde é o NOT NULL da coluna (erro mais claro).
  IF NEW.agenda_id IS NULL THEN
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
CREATE TRIGGER agenda_e_perfil_da_mesma_identidade
  BEFORE INSERT OR UPDATE OF perfil_id, agenda_id ON public.configuracoes_agenda
  FOR EACH ROW EXECUTE FUNCTION public.agenda_e_perfil_da_mesma_identidade();--> statement-breakpoint
CREATE TRIGGER agenda_e_perfil_da_mesma_identidade
  BEFORE INSERT OR UPDATE OF perfil_id, agenda_id ON public.bloqueios_agenda
  FOR EACH ROW EXECUTE FUNCTION public.agenda_e_perfil_da_mesma_identidade();--> statement-breakpoint
CREATE TRIGGER agenda_e_perfil_da_mesma_identidade
  BEFORE INSERT OR UPDATE OF perfil_id, agenda_id ON public.servicos_perfil
  FOR EACH ROW EXECUTE FUNCTION public.agenda_e_perfil_da_mesma_identidade();--> statement-breakpoint

-- 6. A agenda do agendamento é estrutural, como o perfil: reagendar muda horário, nunca de agenda.
--    Mesma função da 0058, com agenda_id na lista do que foi contratado (o backfill acima já rodou).
CREATE OR REPLACE FUNCTION public.agendamentos_alteracao_valida() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.perfil_id IS DISTINCT FROM OLD.perfil_id
     OR NEW.agenda_id IS DISTINCT FROM OLD.agenda_id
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
