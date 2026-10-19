-- PASSO DOS HORÁRIOS DE INÍCIO (15, 30 ou 60 min): de quanto em quanto tempo saem os inícios oferecidos.
-- Não é duração nem intervalo. Quem já existia fica com 15 = o comportamento de antes desta migration.
-- Agendamentos já feitos não mudam (o horário de cada um continua o que foi confirmado).
ALTER TABLE "configuracoes_agenda" ADD COLUMN "passo_horarios_minutos" integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD CONSTRAINT "configuracoes_agenda_passo_horarios_valido" CHECK ("configuracoes_agenda"."passo_horarios_minutos" in (15, 30, 60));