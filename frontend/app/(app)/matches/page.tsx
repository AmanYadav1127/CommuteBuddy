import { redirect } from "next/navigation";

export default function MatchesRedirectPage() {
  redirect("/planner?tab=matches");
}
