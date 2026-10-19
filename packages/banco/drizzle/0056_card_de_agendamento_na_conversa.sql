ALTER TYPE "public"."tipo_mensagem" ADD VALUE 'agendamento';--> statement-breakpoint
ALTER TABLE "mensagens" DROP CONSTRAINT "mensagens_conteudo_texto_valido";--> statement-breakpoint
ALTER TABLE "mensagens" ADD COLUMN "agendamento_id" uuid;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_agendamento_id_agendamentos_id_fk" FOREIGN KEY ("agendamento_id") REFERENCES "public"."agendamentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mensagens_agendamento_unico" ON "mensagens" USING btree ("agendamento_id") WHERE "mensagens"."agendamento_id" is not null;--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_agendamento_por_tipo" CHECK (("mensagens"."tipo"::text = 'agendamento') = ("mensagens"."agendamento_id" is not null));--> statement-breakpoint
ALTER TABLE "mensagens" ADD CONSTRAINT "mensagens_conteudo_texto_valido" CHECK (("mensagens"."excluida_para_todos_em" is not null and "mensagens"."conteudo" = '') or ("mensagens"."excluida_para_todos_em" is null and "mensagens"."tipo"::text = 'texto' and char_length("mensagens"."conteudo") between 1 and 4000 and "mensagens"."conteudo" ~ '[^[:space:]]') or ("mensagens"."excluida_para_todos_em" is null and "mensagens"."tipo"::text = 'pedido' and "mensagens"."conteudo" = '') or ("mensagens"."excluida_para_todos_em" is null and "mensagens"."tipo"::text = 'imagem' and ("mensagens"."conteudo" = '' or (char_length("mensagens"."conteudo") between 1 and 4000 and "mensagens"."conteudo" ~ '[^[:space:]]'))) or ("mensagens"."excluida_para_todos_em" is null and "mensagens"."tipo"::text = 'audio' and "mensagens"."conteudo" = '') or ("mensagens"."excluida_para_todos_em" is null and "mensagens"."tipo"::text = 'agendamento' and "mensagens"."conteudo" = ''));--> statement-breakpoint
-- CARD DE AGENDAMENTO NA CONVERSA. O card fica na conversa direta entre as DUAS partes do agendamento:
-- o remetente é o cliente (quem marcou) e o profissional é o outro participante. Comparações como texto:
-- o valor 'agendamento' de tipo_mensagem é criado nesta mesma migration.
-- Agendamentos que já existiam não ganham card aqui: a feature ainda não saiu do desenvolvimento local
-- (sem agendamentos em produção) e criar a conversa canônica é do caso de uso, não da migration.
CREATE FUNCTION public.mensagens_agendamento_coerente() RETURNS trigger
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
    -- O compromisso é dos dois: o card não vira tombstone ("apagar para mim" continua valendo).
    IF OLD.tipo::text = 'agendamento' AND NEW.excluida_para_todos_em IS NOT NULL AND OLD.excluida_para_todos_em IS NULL THEN
      RAISE EXCEPTION 'O card de agendamento não é apagado para todos.'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.agendamento_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT agendamento.cliente_identidade_id, perfil.identidade_id INTO v_cliente, v_profissional
  FROM public.agendamentos agendamento
  JOIN public.perfis_profissionais perfil ON perfil.id = agendamento.perfil_id
  WHERE agendamento.id = NEW.agendamento_id;
  IF v_cliente IS NULL
     OR NEW.remetente_identidade_id <> v_cliente
     OR NOT EXISTS (SELECT 1 FROM public.conversas conversa WHERE conversa.id = NEW.conversa_id AND conversa.tipo::text = 'direta')
     OR NOT EXISTS (SELECT 1 FROM public.participantes_conversa participante WHERE participante.conversa_id = NEW.conversa_id AND participante.identidade_id = v_profissional) THEN
    RAISE EXCEPTION 'O card do agendamento % só existe na conversa entre o cliente e o profissional.', NEW.agendamento_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'mensagens_agendamento_coerente';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER mensagens_agendamento_coerente
  BEFORE INSERT OR UPDATE ON public.mensagens
  FOR EACH ROW EXECUTE FUNCTION public.mensagens_agendamento_coerente();
--> statement-breakpoint
-- Todo agendamento NOVO nasce com o seu card, na mesma transação (conferido no commit): não existe
-- agendamento confirmado sem a conversa onde as duas partes o veem.
CREATE FUNCTION public.agendamentos_com_card() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.mensagens WHERE agendamento_id = NEW.id) THEN
    RAISE EXCEPTION 'Agendamento % sem o card na conversa.', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'agendamentos_com_card';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER agendamentos_com_card
  AFTER INSERT ON public.agendamentos
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.agendamentos_com_card();
