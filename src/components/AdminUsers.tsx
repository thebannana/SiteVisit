"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Loader2, UserPlus } from "lucide-react";
import type { UserListEntry } from "@/lib/server/users";
import { callApi, postJson } from "./api";

type Delivery = { smsSent: boolean; smsError?: string; demoTempPassword?: string };
const EMPTY = { firstName: "", lastName: "", username: "", email: "", phone: "", role: "user" as "user" | "admin" };

export function AdminUsers() {
  const [users, setUsers] = useState<UserListEntry[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ who: string; d: Delivery } | null>(null);

  const load = async () => {
    const r = await callApi<{ users: UserListEntry[] }>("/api/admin/users");
    if (r.kind === "ok") setUsers(r.data.users);
    else setError(r.kind === "error" ? r.message : "Could not load users.");
  };
  useEffect(() => {
    load();
  }, []);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await postJson<Delivery & { id: string }>("/api/admin/users", form);
    setBusy(false);
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : "The server is not reachable.");
    setNotice({ who: `${form.firstName} ${form.lastName}`, d: r.data });
    setForm(EMPTY);
    load();
  };

  const reset = async (u: UserListEntry) => {
    if (!window.confirm(`Send ${u.firstName} ${u.lastName} a new temporary password? Their current password stops working.`)) return;
    setNotice(null);
    const r = await postJson<Delivery>(`/api/admin/users/${u.id}/reset`, {});
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : "The server is not reachable.");
    setNotice({ who: `${u.firstName} ${u.lastName}`, d: r.data });
    load();
  };

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <h1 className="text-xl font-bold text-slate-900">Users</h1>
      <p className="text-sm text-slate-500">New users get a temporary password by SMS (valid 24 hours). On first sign-in they confirm an SMS code and choose their own password.</p>

      <form onSubmit={create} className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
        <Input label="First name" value={form.firstName} onChange={set("firstName")} autoComplete="off" />
        <Input label="Last name" value={form.lastName} onChange={set("lastName")} autoComplete="off" />
        <Input label="Username" value={form.username} onChange={set("username")} autoComplete="off" />
        <Input label="Email" type="email" value={form.email} onChange={set("email")} autoComplete="off" />
        <Input label="Mobile phone (international)" type="tel" value={form.phone} onChange={set("phone")} placeholder="+387 62 123 456" autoComplete="off" />
        <label className="block text-xs font-medium text-slate-700">
          Role
          <select value={form.role} onChange={set("role")} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <div className="flex items-end sm:col-span-2 lg:col-span-3">
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Create user & send password
          </button>
        </div>
      </form>

      {error && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-600">
          <AlertCircle className="h-4 w-4" /> {error}
        </p>
      )}
      {notice && (
        <div className="mt-3 rounded-lg bg-emerald-50 px-4 py-3 text-xs text-emerald-900 ring-1 ring-emerald-200">
          <p className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4" />
            {notice.d.smsSent ? `Temporary password sent to ${notice.who} by SMS.` : `Password set for ${notice.who}, but no SMS was sent.`}
          </p>
          {notice.d.smsError && <p className="mt-1 text-rose-700">SMS error: {notice.d.smsError}. Use “New password” to try again.</p>}
          {notice.d.demoTempPassword && (
            <p className="mt-1">
              Demo mode: SMS is switched off, so here is the temporary password to pass on: <code className="rounded bg-white px-1.5 py-0.5 font-mono">{notice.d.demoTempPassword}</code>
            </p>
          )}
        </div>
      )}

      <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-2 font-semibold">Name</th>
              <th className="px-4 py-2 font-semibold">Username</th>
              <th className="px-4 py-2 font-semibold">Email</th>
              <th className="px-4 py-2 font-semibold">Phone</th>
              <th className="px-4 py-2 font-semibold">Status</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!users ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    {u.firstName} {u.lastName}
                    {u.role === "admin" && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">ADMIN</span>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{u.username}</td>
                  <td className="px-4 py-2.5 text-slate-600">{u.email}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{u.phoneHint}</td>
                  <td className="px-4 py-2.5 text-xs">{u.pendingFirstLogin ? <span className="text-amber-700">Waiting for first sign-in</span> : <span className="text-emerald-700">Active</span>}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => reset(u)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">
                      <KeyRound className="h-3.5 w-3.5" /> New password
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Input({ label, ...rest }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      <input required {...rest} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500" />
    </label>
  );
}
