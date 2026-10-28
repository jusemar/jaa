-- AGENDA COMO ENTIDADE PRÓPRIA (fase aditiva). A agenda passa a existir por si, pertencente a uma
-- IDENTIDADE; cada Perfil Profissional existente ganha a SUA agenda com o MESMO id
-- (agendas.id = perfis_profissionais.id), então agenda_id = perfil_id nas tabelas da agenda e nenhum
-- registro é remapeado. Nada é removido nem renomeado: perfil_id, suas FKs, índices e triggers
-- continuam sendo o que o domínio usa nesta fase. agenda_id nasce NULL-ável (linhas criadas depois
-- desta migration ainda não o preenchem; a fase seguinte completa e o torna obrigatório).
CREATE TABLE "agendas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"identidade_id" uuid NOT NULL,
	"fuso_horario" text DEFAULT 'America/Sao_Paulo' NOT NULL,
	"ativa" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agendas_fuso_horario_valido" CHECK (char_length("agendas"."fuso_horario") between 1 and 64)
);
--> statement-breakpoint
ALTER TABLE "agendas" ADD CONSTRAINT "agendas_identidade_id_identidades_id_fk" FOREIGN KEY ("identidade_id") REFERENCES "public"."identidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agendas_identidade_unico" ON "agendas" USING btree ("identidade_id");--> statement-breakpoint
-- Backfill: uma agenda por perfil, com o id, a identidade e o fuso dele. `ativa` = true para todas: a
-- agenda existe e ninguém a desligou (não há "desligar agenda" hoje); quem decide se ela RECEBE
-- agendamento continua sendo o perfil ativo + atividade com "Permitir agendamento", como antes.
-- criado_em = o do perfil (a agenda existe desde que o perfil existe).
INSERT INTO "agendas" ("id", "identidade_id", "fuso_horario", "ativa", "criado_em", "atualizado_em")
SELECT "id", "identidade_id", "fuso_horario", true, "criado_em", "criado_em" FROM "perfis_profissionais";--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD COLUMN "agenda_id" uuid;--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ADD COLUMN "agenda_id" uuid;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD COLUMN "agenda_id" uuid;--> statement-breakpoint
ALTER TABLE "servicos_oferecidos" ADD COLUMN "agenda_id" uuid;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD COLUMN "agenda_id" uuid;--> statement-breakpoint
-- agenda_id = perfil_id (a equivalência deliberada dos ids). Nenhum trigger de agendamentos olha
-- agenda_id: o de conflito só dispara por inicio/fim/perfil_id/status e o de alteração não a confere.
UPDATE "configuracoes_agenda" SET "agenda_id" = "perfil_id";--> statement-breakpoint
UPDATE "bloqueios_agenda" SET "agenda_id" = "perfil_id";--> statement-breakpoint
UPDATE "servicos_perfil" SET "agenda_id" = "perfil_id";--> statement-breakpoint
UPDATE "servicos_oferecidos" SET "agenda_id" = "perfil_id";--> statement-breakpoint
UPDATE "agendamentos" SET "agenda_id" = "perfil_id";--> statement-breakpoint
-- Alvos das FKs compostas antes delas (a atividade e o serviço são da MESMA agenda).
CREATE UNIQUE INDEX "servicos_perfil_id_agenda_unico" ON "servicos_perfil" USING btree ("id","agenda_id");--> statement-breakpoint
CREATE INDEX "servicos_perfil_agenda_idx" ON "servicos_perfil" USING btree ("agenda_id");--> statement-breakpoint
CREATE UNIQUE INDEX "servicos_oferecidos_id_agenda_unico" ON "servicos_oferecidos" USING btree ("id","agenda_id");--> statement-breakpoint
CREATE INDEX "bloqueios_agenda_agenda_fim_idx" ON "bloqueios_agenda" USING btree ("agenda_id","data_fim");--> statement-breakpoint
-- Uma configuração por agenda (vira a chave primária quando perfil_id sair).
CREATE UNIQUE INDEX "configuracoes_agenda_agenda_unico" ON "configuracoes_agenda" USING btree ("agenda_id");--> statement-breakpoint
CREATE INDEX "agendamentos_agenda_inicio_ativos_idx" ON "agendamentos" USING btree ("agenda_id","inicio") WHERE "agendamentos"."status" <> 'cancelado';--> statement-breakpoint
-- FKs (as mesmas regras de remoção das de perfil_id: cascata na agenda; agendamento RESTRICT).
ALTER TABLE "configuracoes_agenda" ADD CONSTRAINT "configuracoes_agenda_agenda_id_agendas_id_fk" FOREIGN KEY ("agenda_id") REFERENCES "public"."agendas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ADD CONSTRAINT "bloqueios_agenda_agenda_id_agendas_id_fk" FOREIGN KEY ("agenda_id") REFERENCES "public"."agendas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD CONSTRAINT "servicos_perfil_agenda_id_agendas_id_fk" FOREIGN KEY ("agenda_id") REFERENCES "public"."agendas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicos_oferecidos" ADD CONSTRAINT "servicos_oferecidos_atividade_da_agenda_fk" FOREIGN KEY ("servico_perfil_id","agenda_id") REFERENCES "public"."servicos_perfil"("id","agenda_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_agenda_id_agendas_id_fk" FOREIGN KEY ("agenda_id") REFERENCES "public"."agendas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_servico_da_agenda_fk" FOREIGN KEY ("servico_oferecido_id","agenda_id") REFERENCES "public"."servicos_oferecidos"("id","agenda_id") ON DELETE restrict ON UPDATE no action;
