import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { currentUser } from "@/lib/server/session";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return <LoginForm />;
}
