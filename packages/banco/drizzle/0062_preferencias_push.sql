-- SOM dos avisos no celular, por conta. Sem linha = som ligado (contas existentes não precisam de nada).
-- O servidor usa isto para escolher o canal Android com som ou o "sem som" de cada categoria.
CREATE TABLE "preferencias_push" (
	"usuario_id" text PRIMARY KEY NOT NULL,
	"som_mensagens" boolean DEFAULT true NOT NULL,
	"som_agendamentos" boolean DEFAULT true NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "preferencias_push" ADD CONSTRAINT "preferencias_push_usuario_id_users_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;