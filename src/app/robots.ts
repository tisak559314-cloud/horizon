import type { MetadataRoute } from "next";

/** Public pages may be indexed; the API and everything behind the login may not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/deals", "/settings", "/notifications"],
    },
  };
}
