"use client";

import { FiBookOpen } from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import { useT } from "@/lib/i18n";
import AnimeBanner from "@/components/AnimeBanner";
import "../banner-cozy.css"; // --banner-cozy art: Midnight banner on this page only

const RULE_KEYS = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"];

function Rules() {
  const t = useT();
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 text-center">
        <div className="lb-trophy lb-trophy--head" aria-hidden>
          <FiBookOpen size={34} />
        </div>
        <h1 className="mt-3 text-2xl font-extrabold sm:text-3xl">{t("rules.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("rules.sub")}</p>
      </div>
      <AnimeBanner variant="cozy" />
      <div className="card p-5 sm:p-6">
        <ol className="rules-list">
          {RULE_KEYS.map((k, i) => (
            <li key={k} className="rule-row">
              <span className="rule-chip tnum" aria-hidden>{i + 1}</span>
              <div className="min-w-0">
                <h2 className="font-bold text-white">{t(`rules.${k}t`)}</h2>
                <p className="mt-1 text-sm leading-6 text-muted">{t(`rules.${k}b`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export default function RulesPage() {
  return (
    <AuthGuard>
      <Rules />
    </AuthGuard>
  );
}
