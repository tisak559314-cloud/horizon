import { Suspense } from "react";
import { pageMetadata } from "@/components/shell/meta";
import { LoginForm } from "./LoginForm";

export const generateMetadata = () => pageMetadata("meta.login");

export default function LoginPage() {
  // LoginForm reads ?next= via useSearchParams → needs a Suspense boundary
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
