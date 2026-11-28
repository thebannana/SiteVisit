import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { currentUser } from "@/lib/server/session";

/** Everything inside (app)/ requires a fully signed-in user (password + SMS code). */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <AppShell user={{ firstName: user.firstName, lastName: user.lastName, role: user.role }}>{children}</AppShell>;
}
