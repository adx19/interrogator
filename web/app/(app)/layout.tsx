import type { ReactNode } from "react";

import { AppHeader } from "../../components/AppHeader";
import { AuthGuard } from "../../components/AuthGuard";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <div className="flex min-h-dvh flex-col">
        <AppHeader />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </AuthGuard>
  );
}
