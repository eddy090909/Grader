import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import CanvasSettings from "./CanvasSettings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <CanvasSettings />
    </div>
  );
}
