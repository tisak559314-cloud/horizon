import { pageMetadata } from "@/components/shell/meta";
import { NotFoundView } from "@/components/shell/NotFoundView";

/** Translated tab title «Страница не найдена · Aniq» (the page itself is a client view: it reads the session). */
export const generateMetadata = () => pageMetadata("meta.notFound");

export default function NotFound() {
  return <NotFoundView />;
}
