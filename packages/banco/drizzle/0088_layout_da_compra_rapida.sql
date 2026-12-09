CREATE TYPE "public"."layout_compra_rapida" AS ENUM('lista', 'grade');--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "layout_compra_rapida" "layout_compra_rapida" DEFAULT 'lista' NOT NULL;