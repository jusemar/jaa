import type { MetadataRoute } from "next";
import {
  origemPublica,
  solucoesPublicas,
} from "@/features/landing/solucoes/catalogo";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", ...solucoesPublicas.map(({ href }) => href)].map((href) => ({
    url: new URL(href, origemPublica).href,
  }));
}
