import { Suspense } from "react";
import { pageMetadata } from "@/components/shell/meta";
import { RegisterForm } from "./RegisterForm";

export const generateMetadata = () => pageMetadata("meta.register");

export default function RegisterPage() {
  // RegisterForm reads ?next= via useSearchParams → needs a Suspense boundary
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
