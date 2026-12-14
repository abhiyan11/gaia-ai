import { Suspense } from "react";

import { AppHeader } from "@/components/app-header";
import { AppSidebar } from "@/components/app-sidebar";
import { AppSidebarProvider } from "@/components/app-sidebar-provider";
import { RecentConversationsSkeleton } from "@/components/recent-conversations";
import { SidebarAccount, SidebarRecentConversations } from "@/components/sidebar-data";
import { SidebarInset } from "@/components/ui/sidebar";
import { UserMenuSkeleton } from "@/components/user-menu";

/**
 * Shell shared by every page inside the (app) folder: sidebar on the left,
 * header and page content on the right.
 *
 * The folder name "(app)" is in brackets, which tells Next.js it is only a
 * grouping folder. It does not appear in the URL. Signed-out visitors never
 * reach these pages: src/proxy.ts sends them to /login first.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppSidebarProvider>
      <AppSidebar
        recent={
          <Suspense fallback={<RecentConversationsSkeleton />}>
            <SidebarRecentConversations />
          </Suspense>
        }
        account={
          <Suspense fallback={<UserMenuSkeleton />}>
            <SidebarAccount />
          </Suspense>
        }
      />
      <SidebarInset>
        <AppHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
      </SidebarInset>
    </AppSidebarProvider>
  );
}
