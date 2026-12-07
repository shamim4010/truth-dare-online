import { redirect } from "next/navigation";
import { POINTS_ENABLED } from "@/lib/features";
import LeaderboardClient from "./LeaderboardClient";

// Force per-request rendering: a statically prerendered redirect() only
// emits a client-side stub page (307 with no Location header), while a
// dynamic render produces a real HTTP redirect to the dashboard.
export const dynamic = "force-dynamic";

/**
 * The leaderboard belongs to the points system, which is temporarily OFF
 * (see src/lib/features.js). While off, /leaderboard redirects straight
 * to the dashboard. The full page lives on in LeaderboardClient.jsx —
 * flipping POINTS_ENABLED (client) + POINTS_ENABLED=true (server env)
 * brings this route back exactly as it was.
 */
export default function LeaderboardPage() {
  if (!POINTS_ENABLED) redirect("/");
  return <LeaderboardClient />;
}
