import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "Garmin × Intervals.icu 统一训练与恢复看板",
  description:
    "Garmin Connect 与 Intervals.icu 网页端 2 合 1 统一驾驶舱：体能负荷、健康恢复、双源活动去重融合与课表对照。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="min-h-screen bg-[#080c14] text-slate-200 antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
