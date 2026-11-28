"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Loader2, UserPlus } from "lucide-react";
import type { UserListEntry } from "@/lib/server/users";
import { callApi, postJson } from "./api";
import { useI18n } from "./i18n";

type Delivery = { smsSent: boolean; smsError?: string; demoTempPassword?: string };
const EMPTY = { firstName: "", lastName: "", username: "", email: "", phone: "", role: "user" as "user" | "admin" };

export function AdminUsers() {
  const { t } = useI18n();
  const [users, setUsers] = useState<UserListEntry[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ who: string; d: Delivery } | null>(null);

  const load = async () => {
    const r = await callApi<{ users: UserListEntry[] }>("/api/admin/users");
    if (r.kind === "ok") setUsers(r.data.users);
    else setError(r.kind === "error" ? r.message : t("users.err.load"));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await postJson<Delivery & { id: string }>("/api/admin/users", form);
    setBusy(false);
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : t("common.serverUnreachable"));
    setNotice({ who: `${form.firstName} ${form.lastName}`, d: r.data });
    setForm(EMPTY);
    load();
  };

  const reset = async (u: UserListEntry) => {
    if (!window.confirm(t("users.confirmReset", { name: `${u.firstName} ${u.lastName}` }))) return;
    setNotice(null);
    const r = await postJson<Delivery>(`/api/admin/users/${u.id}/reset`, {});
    if (r.kind !== "ok") return setError(r.kind === "error" ? r.message : t("common.serverUnreachable"));
    setNotice({ who: `${u.firstName} ${u.lastName}`, d: r.data });
    load();
  };

  const statusPill = (u: UserListEntry) =>
    u.pendingFirstLogin ? (
      <span className="inline-flex items-center gap-1 rounded-full bg-warn-bg px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-current" /> {t("users.pending")}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-ok">
        <span className="h-1.5 w-1.5 rounded-full bg-current" /> {t("users.active")}
      </span>
    );

  const adminTag = <span className="ml-1.5 rounded-full bg-tag-bg px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-tag uppercase">{t("shell.admin")}</span>;

  const resetButton = (u: UserListEntry) => (
    <button type="button" onClick={() => reset(u)} className="btn-secondary h-9 px-3 text-xs">
      <KeyRound className="h-3.5 w-3.5" strokeWidth={1.8} /> {t("users.newPassword")}
    </button>
  );

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-semibold tracking-tight">{t("users.title")}</h1>
      <p className="mt-1 max-w-2xl text-sm text-fg-2">{t("users.intro")}</p>

      <form onSubmit={create} className="card mt-6 p-5 sm:p-6">
        <p className="mb-4 flex items-center gap-2 text-sm font-semibold">
          <UserPlus className="h-4 w-4" strokeWidth={1.6} /> {t("users.newUser")}
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Input label={t("users.firstName")} value={form.firstName} onChange={set("firstName")} autoComplete="off" />
          <Input label={t("users.lastName")} value={form.lastName} onChange={set("lastName")} autoComplete="off" />
          <Input label={t("users.username")} value={form.username} onChange={set("username")} autoComplete="off" />
          <Input label={t("users.email")} type="email" value={form.email} onChange={set("email")} autoComplete="off" />
          <Input label={t("users.phone")} type="tel" value={form.phone} onChange={set("phone")} placeholder="+387 62 123 456" autoComplete="off" />
          <label className="block text-sm font-medium">
            {t("users.role")}
            <select value={form.role} onChange={set("role")} className="field mt-1.5 h-11 sm:h-10">
              <option value="user">{t("users.role.user")}</option>
              <option value="admin">{t("users.role.admin")}</option>
            </select>
          </label>
        </div>
        <button type="submit" disabled={busy} className="btn-primary mt-5 h-11 w-full sm:h-10 sm:w-auto">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" strokeWidth={1.8} />} {t("users.create")}
        </button>
      </form>

      <div aria-live="polite">
        {error && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm text-bad">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.8} /> {error}
          </p>
        )}
        {notice && (
          <div className="mt-3 rounded-xl bg-ok-bg px-4 py-3 text-sm text-ok">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} />
              {notice.d.smsSent ? t("users.smsSent", { who: notice.who }) : t("users.noSms", { who: notice.who })}
            </p>
            {notice.d.smsError && <p className="mt-1 text-bad">{t("users.smsError", { error: notice.d.smsError })}</p>}
            {notice.d.demoTempPassword && (
              <p className="mt-1">
                {t("users.demoPassword")} <code className="rounded-md bg-surface px-1.5 py-0.5 font-mono text-fg">{notice.d.demoTempPassword}</code>
              </p>
            )}
          </div>
        )}
      </div>

      <h2 className="eyebrow mt-8 mb-2">{t("users.allUsers")}</h2>
      {!users ? (
        <div className="card flex justify-center p-8">
          <Loader2 className="h-5 w-5 animate-spin text-fg-3" />
        </div>
      ) : (
        <>
          {/* Mobile: stacked cards */}
          <ul className="space-y-2 md:hidden">
            {users.map((u) => (
              <li key={u.id} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-sm font-semibold break-words">
                    {u.firstName} {u.lastName}
                    {u.role === "admin" && adminTag}
                  </p>
                  {statusPill(u)}
                </div>
                <dl className="mt-2 space-y-0.5 text-xs text-fg-2">
                  <div className="truncate">
                    <dt className="inline text-fg-3">{t("users.col.username")}: </dt>
                    <dd className="inline">{u.username}</dd>
                  </div>
                  <div className="truncate">
                    <dt className="inline text-fg-3">{t("users.col.email")}: </dt>
                    <dd className="inline">{u.email}</dd>
                  </div>
                  <div>
                    <dt className="inline text-fg-3">{t("users.col.phone")}: </dt>
                    <dd className="inline font-mono">{u.phoneHint}</dd>
                  </div>
                </dl>
                <div className="mt-3">{resetButton(u)}</div>
              </li>
            ))}
          </ul>

          {/* md+: table */}
          <div className="card hidden overflow-hidden md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-subtle text-[11px] tracking-wider text-fg-3 uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">{t("users.col.name")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("users.col.username")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("users.col.email")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("users.col.phone")}</th>
                  <th className="px-4 py-2.5 font-semibold">{t("users.col.status")}</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">
                      {u.firstName} {u.lastName}
                      {u.role === "admin" && adminTag}
                    </td>
                    <td className="px-4 py-3 text-fg-2">{u.username}</td>
                    <td className="max-w-[16rem] truncate px-4 py-3 text-fg-2">{u.email}</td>
                    <td className="px-4 py-3 font-mono text-xs text-fg-2">{u.phoneHint}</td>
                    <td className="px-4 py-3">{statusPill(u)}</td>
                    <td className="px-4 py-3 text-right">{resetButton(u)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}

function Input({ label, ...rest }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input required {...rest} className="field mt-1.5 h-11 sm:h-10" />
    </label>
  );
}
