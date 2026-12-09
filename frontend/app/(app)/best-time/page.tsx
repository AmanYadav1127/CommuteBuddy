import { redirect } from "next/navigation";

export default function BestTimeRedirectPage() {
  redirect("/planner?tab=best-time");
}
