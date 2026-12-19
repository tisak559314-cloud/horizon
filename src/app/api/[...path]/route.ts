import { handle, notFound } from "@/lib/server/http";

/**
 * Unknown /api/* paths answer with the API's JSON error shape (404 not_found), not the HTML not-found page.
 * Every real route is more specific and wins over this catch-all.
 */
const unknownApi = handle(async () => {
  throw notFound("Нет такого адреса API");
});

export const GET = unknownApi;
export const HEAD = unknownApi;
export const POST = unknownApi;
export const PUT = unknownApi;
export const PATCH = unknownApi;
export const DELETE = unknownApi;
