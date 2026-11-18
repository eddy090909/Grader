import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import AdminView from "./AdminView";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (session.profile.role !== "admin") redirect("/");
  const { data: assignments } = await session.supabase.from("assignments").select("id, title, updated_at, created_by").order("updated_at", { ascending: false });
  return <AdminView assignments={assignments ?? []} />;
}
