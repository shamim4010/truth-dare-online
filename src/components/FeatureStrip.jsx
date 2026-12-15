"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FiDownload, FiSmartphone, FiWifiOff, FiZap } from "react-icons/fi";
import { useT } from "@/lib/i18n";

/**
 * Footer APK download band. The APK itself is not embedded here yet;
 * the button goes to the existing /download page.
 */
export default function FeatureStrip() {
  const t = useT();
  const pathname = usePathname();

  if (pathname?.startsWith("/room")) return null;
  if (pathname?.startsWith("/download")) return null;
  if (pathname?.startsWith("/offline")) return null;

  const reasons = [
    { icon: FiWifiOff, text: "strip.downloadReasonOffline" },
    { icon: FiZap, text: "strip.downloadReasonFast" },
    { icon: FiSmartphone, text: "strip.downloadReasonHome" },
  ];

  return (
    <footer className="app-download-strip" aria-label={t("strip.downloadTitle")}>
      <div className="app-download-inner">
        <span className="app-download-ic" aria-hidden>
          <FiSmartphone size={26} />
        </span>
        <h2 className="app-download-title">{t("strip.downloadTitle")}</h2>
        <p className="app-download-sub">{t("strip.downloadSub")}</p>
        <ul className="app-download-reasons">
          {reasons.map((reason) => (
            <li key={reason.text}>
              <reason.icon size={16} aria-hidden />
              <span>{t(reason.text)}</span>
            </li>
          ))}
        </ul>
        <Link href="/download" className="app-download-btn">
          <FiDownload size={18} aria-hidden />
          {t("strip.downloadBtn")}
        </Link>
      </div>
    </footer>
  );
}
