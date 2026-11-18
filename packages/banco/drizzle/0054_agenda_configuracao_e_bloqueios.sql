-- AGENDA PROFISSIONAL (sem reserva ainda): CONFIGURAÇÃO por perfil (antecedência mínima, janela de
-- dias à frente, intervalo depois de cada atendimento; linha opcional com padrões) e BLOQUEIOS por data
-- (dia inteiro, período de dias ou trecho de um dia), em datas/horas LOCAIS do perfil. A grade semanal
-- continua sendo `periodos_atendimento`.
CREATE TABLE "bloqueios_agenda" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfil_id" uuid NOT NULL,
	"data_inicio" date NOT NULL,
	"data_fim" date NOT NULL,
	"hora_inicio" time,
	"hora_fim" time,
	"motivo" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bloqueios_agenda_datas_em_ordem" CHECK ("bloqueios_agenda"."data_fim" >= "bloqueios_agenda"."data_inicio"),
	CONSTRAINT "bloqueios_agenda_ate_um_ano" CHECK ("bloqueios_agenda"."data_fim" - "bloqueios_agenda"."data_inicio" <= 366),
	CONSTRAINT "bloqueios_agenda_horas_coerentes" CHECK (("bloqueios_agenda"."hora_inicio" is null and "bloqueios_agenda"."hora_fim" is null)
       or ("bloqueios_agenda"."hora_inicio" is not null and "bloqueios_agenda"."hora_fim" is not null and "bloqueios_agenda"."data_inicio" = "bloqueios_agenda"."data_fim"
           and "bloqueios_agenda"."hora_inicio" < "bloqueios_agenda"."hora_fim" and "bloqueios_agenda"."hora_fim" <= '24:00'::time
           and extract(second from "bloqueios_agenda"."hora_inicio") = 0 and extract(second from "bloqueios_agenda"."hora_fim") = 0)),
	CONSTRAINT "bloqueios_agenda_motivo_valido" CHECK ("bloqueios_agenda"."motivo" is null or (char_length("bloqueios_agenda"."motivo") between 1 and 80 and "bloqueios_agenda"."motivo" = btrim("bloqueios_agenda"."motivo")))
);
--> statement-breakpoint
CREATE TABLE "configuracoes_agenda" (
	"perfil_id" uuid PRIMARY KEY NOT NULL,
	"antecedencia_minima_minutos" integer DEFAULT 60 NOT NULL,
	"janela_maxima_dias" integer DEFAULT 30 NOT NULL,
	"intervalo_minutos" integer DEFAULT 0 NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "configuracoes_agenda_antecedencia_valida" CHECK ("configuracoes_agenda"."antecedencia_minima_minutos" between 0 and 10080),
	CONSTRAINT "configuracoes_agenda_janela_valida" CHECK ("configuracoes_agenda"."janela_maxima_dias" between 1 and 180),
	CONSTRAINT "configuracoes_agenda_intervalo_valido" CHECK ("configuracoes_agenda"."intervalo_minutos" between 0 and 120)
);
--> statement-breakpoint
ALTER TABLE "bloqueios_agenda" ADD CONSTRAINT "bloqueios_agenda_perfil_id_perfis_profissionais_id_fk" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfis_profissionais"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "configuracoes_agenda" ADD CONSTRAINT "configuracoes_agenda_perfil_id_perfis_profissionais_id_fk" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfis_profissionais"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bloqueios_agenda_perfil_fim_idx" ON "bloqueios_agenda" USING btree ("perfil_id","data_fim");