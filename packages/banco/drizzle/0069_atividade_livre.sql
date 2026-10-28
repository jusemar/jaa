-- ATIVIDADE LIVRE: uma atividade da agenda pode ter NOME PRÓPRIO em vez de vir do catálogo profissional
-- ("Aulas particulares", sem escolher profissão). Exatamente uma origem por atividade; atividade do Perfil
-- Profissional continua sempre do catálogo. As existentes (todas do catálogo) não mudam: `nome` fica nulo.
-- Especialidades, opções e áreas seguem exigindo catálogo/perfil pelas FKs compostas de sempre.
ALTER TABLE "servicos_perfil" ALTER COLUMN "servico_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD COLUMN "nome" text;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD COLUMN "nome_normalizado" text GENERATED ALWAYS AS (jaa_normalizar(nome)) STORED;--> statement-breakpoint
CREATE UNIQUE INDEX "servicos_perfil_nome_por_agenda_unico" ON "servicos_perfil" USING btree ("agenda_id","nome_normalizado") WHERE "servicos_perfil"."nome" is not null;--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD CONSTRAINT "servicos_perfil_origem_unica" CHECK (("servicos_perfil"."servico_id" is null) = ("servicos_perfil"."nome" is not null));--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD CONSTRAINT "servicos_perfil_perfil_exige_catalogo" CHECK ("servicos_perfil"."perfil_id" is null or "servicos_perfil"."servico_id" is not null);--> statement-breakpoint
ALTER TABLE "servicos_perfil" ADD CONSTRAINT "servicos_perfil_nome_valido" CHECK ("servicos_perfil"."nome" is null or (char_length("servicos_perfil"."nome") between 1 and 60 and "servicos_perfil"."nome" = btrim("servicos_perfil"."nome")));