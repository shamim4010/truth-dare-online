"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import LoadingScreen from "@/components/LoadingScreen";

export default function AuthGuard({ children }) {
  const user = useStore((s) => s.user);
  const authLoading = useStore((s) => s.authLoading);
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login");
  }, [authLoading, user, router]);

  if (authLoading) {
    return <LoadingScreen />;
  }
  if (!user) return null;
  return children;
}
