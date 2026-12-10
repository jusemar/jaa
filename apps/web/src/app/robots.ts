import type { MetadataRoute } from "next";
import { origemPublica } from "@/features/landing/solucoes/catalogo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${origemPublica}/sitemap.xml`,
  };
}
