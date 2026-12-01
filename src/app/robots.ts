import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://lifeosly.vercel.app";

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/demo", "/login", "/privacy", "/terms"],
        disallow: [
          "/dashboard",
          "/finance",
          "/time",
          "/academics",
          "/career",
          "/vault",
          "/habits",
          "/brain",
          "/capture",
          "/ai",
          "/timeline",
          "/settings",
          "/onboarding",
          "/api/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
