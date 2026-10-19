-- AGENDAMENTO JAA: reserva de horário de um serviço oferecido. Snapshot do que foi contratado, FKs
-- RESTRICT (histórico não some) e idempotência por (cliente, id_cliente), como o Pedido.
-- O índice único (id, perfil_id) de servicos_oferecidos vem ANTES da FK composta que depende dele.
CREATE UNIQUE INDEX "servicos_oferecidos_id_perfil_unico" ON "servicos_oferecidos" USING btree ("id","perfil_id");--> statement-breakpoint
CREATE TYPE "public"."status_agendamento" AS ENUM('confirmado', 'cancelado', 'concluido', 'nao_compareceu');--> statement-breakpoint
CREATE TABLE "agendamentos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"perfil_id" uuid NOT NULL,
	"servico_oferecido_id" uuid NOT NULL,
	"cliente_identidade_id" uuid NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fim" timestamp with time zone NOT NULL,
	"status" "status_agendamento" DEFAULT 'confirmado' NOT NULL,
	"servico_nome" text NOT NULL,
	"atividade_nome" text NOT NULL,
	"preco_centavos" integer NOT NULL,
	"duracao_minutos" integer NOT NULL,
	"fuso_horario" text NOT NULL,
	"observacao" text,
	"id_cliente" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agendamentos_fim_depois_do_inicio" CHECK ("agendamentos"."fim" > "agendamentos"."inicio"),
	CONSTRAINT "agendamentos_duracao_coerente" CHECK ("agendamentos"."duracao_minutos" between 5 and 720 and "agendamentos"."fim" = "agendamentos"."inicio" + make_interval(mins => "agendamentos"."duracao_minutos")),
	CONSTRAINT "agendamentos_preco_positivo" CHECK ("agendamentos"."preco_centavos" > 0),
	CONSTRAINT "agendamentos_observacao_valida" CHECK ("agendamentos"."observacao" is null or (char_length("agendamentos"."observacao") between 1 and 500 and "agendamentos"."observacao" = btrim("agendamentos"."observacao"))),
	CONSTRAINT "agendamentos_textos_validos" CHECK (char_length("agendamentos"."servico_nome") between 1 and 60 and char_length("agendamentos"."atividade_nome") between 1 and 80 and char_length("agendamentos"."fuso_horario") between 1 and 64)
);
--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_perfil_id_perfis_profissionais_id_fk" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfis_profissionais"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_cliente_identidade_id_identidades_id_fk" FOREIGN KEY ("cliente_identidade_id") REFERENCES "public"."identidades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_servico_do_perfil_fk" FOREIGN KEY ("servico_oferecido_id","perfil_id") REFERENCES "public"."servicos_oferecidos"("id","perfil_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agendamentos_id_cliente_por_identidade_unico" ON "agendamentos" USING btree ("cliente_identidade_id","id_cliente");--> statement-breakpoint
CREATE INDEX "agendamentos_perfil_inicio_ativos_idx" ON "agendamentos" USING btree ("perfil_id","inicio") WHERE "agendamentos"."status" <> 'cancelado';--> statement-breakpoint
CREATE INDEX "agendamentos_cliente_inicio_idx" ON "agendamentos" USING btree ("cliente_identidade_id","inicio");
--> statement-breakpoint
-- CONFLITO DE HORÁRIO, garantido no BANCO: dois agendamentos não-cancelados do MESMO perfil (a pessoa,
-- não a atividade) não se cruzam, contando o intervalo da agenda depois de cada um (a mesma conta do
-- motor de disponibilidade). Trigger em vez de EXCLUDE: o EXCLUDE com uuid exigiria a extensão
-- btree_gist, que não é requisito do Jaa (mesma decisão da migration 0033). A linha do PERFIL é travada
-- antes da conferência: confirmações simultâneas do mesmo profissional ficam em fila, e a conferência
-- (nova leitura depois da trava, em READ COMMITTED) enxerga o que a anterior acabou de gravar.
CREATE FUNCTION public.agendamentos_sem_conflito() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  intervalo interval;
BEGIN
  IF NEW.status = 'cancelado' THEN
    RETURN NEW;
  END IF;
  -- Mudança só de status (confirmado → concluído/não compareceu) não ocupa horário novo.
  IF TG_OP = 'UPDATE' AND OLD.status <> 'cancelado' AND NEW.inicio = OLD.inicio AND NEW.fim = OLD.fim AND NEW.perfil_id = OLD.perfil_id THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.perfis_profissionais WHERE id = NEW.perfil_id FOR UPDATE;
  intervalo := make_interval(mins => coalesce((SELECT c.intervalo_minutos FROM public.configuracoes_agenda c WHERE c.perfil_id = NEW.perfil_id), 0));
  IF EXISTS (
    SELECT 1 FROM public.agendamentos a
     WHERE a.perfil_id = NEW.perfil_id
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
$$;
--> statement-breakpoint
CREATE TRIGGER agendamentos_sem_conflito
  BEFORE INSERT OR UPDATE OF inicio, fim, perfil_id, status ON public.agendamentos
  FOR EACH ROW EXECUTE FUNCTION public.agendamentos_sem_conflito();
