-- NOTIFICAÇÕES DO JAAA (avisos do próprio Jaaa, persistidos, um por ocorrência e destinatário) e os
-- LEMBRETES do agendamento escolhidos pelo profissional (padrão: 24 h e 1 h antes, os dois ligados).
CREATE TYPE "public"."tipo_notificacao" AS ENUM('agendamento_novo', 'agendamento_reagendado', 'agendamento_cancelado', 'agendamento_lembrete');--> statement-breakpoint
CREATE TABLE "notificacoes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"identidade_id" uuid NOT NULL,
	"tipo" "tipo_notificacao" NOT NULL,
	"agendamento_id" uuid NOT NULL,
	"chave" text NOT NULL,
	"dados" jsonb NOT NULL,
	"lida_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD COLUMN "lembretes_minutos" integer[] DEFAULT '{1440,60}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_identidade_id_identidades_id_fk" FOREIGN KEY ("identidade_id") REFERENCES "public"."identidades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notificacoes_ocorrencia_unica" ON "notificacoes" USING btree ("identidade_id","agendamento_id","chave");--> statement-breakpoint
CREATE INDEX "notificacoes_identidade_id_idx" ON "notificacoes" USING btree ("identidade_id","id");--> statement-breakpoint
CREATE INDEX "notificacoes_nao_lidas_idx" ON "notificacoes" USING btree ("identidade_id") WHERE "notificacoes"."lida_em" is null;--> statement-breakpoint
CREATE INDEX "notificacoes_agendamento_idx" ON "notificacoes" USING btree ("agendamento_id");--> statement-breakpoint
CREATE INDEX "agendamentos_confirmados_inicio_idx" ON "agendamentos" USING btree ("inicio") WHERE "agendamentos"."status" = 'confirmado';--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD CONSTRAINT "configuracoes_agenda_lembretes_validos" CHECK ("configuracoes_agenda"."lembretes_minutos" <@ '{1440,60}'::integer[] and cardinality("configuracoes_agenda"."lembretes_minutos") <= 2);