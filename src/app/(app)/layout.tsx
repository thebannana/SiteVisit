import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { currentUser } from "@/lib/server/session";

/** Everything inside (app)/ requires a fully signed-in user (password + SMS code). */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900 print:block print:h-auto print:bg-white">
      <AppHeader user={{ firstName: user.firstName, lastName: user.lastName, role: user.role }} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto print:block print:overflow-visible">{children}</div>
    </div>
  );
}
