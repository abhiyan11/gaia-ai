"use client";

import { MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

import { GaiaLogo, GaiaMark } from "@/components/gaia-logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { MAIN_NAV, isActivePath } from "@/config/navigation";

/**
 * The main left sidebar.
 *
 * Desktop: can collapse to an icon rail (Ctrl/Cmd + B, or the button in the
 * header). Mobile: opens as a slide-over panel and closes after you pick a
 * link.
 */
export function AppSidebar({
  recent,
  account,
}: {
  /** Recent chats, rendered on the server (see sidebar-data.tsx). */
  recent: React.ReactNode;
  /** The account button, rendered on the server. */
  account: React.ReactNode;
}) {
  const closeOnMobile = useCloseOnMobile();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-3 pt-3">
        <Link
          href="/"
          onClick={closeOnMobile}
          className="flex h-9 items-center rounded-md px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          aria-label="Gaia AI home"
        >
          <GaiaLogo className="group-data-[collapsible=icon]:hidden" />
          <GaiaMark className="hidden size-6 group-data-[collapsible=icon]:inline-block" />
        </Link>

        <Suspense fallback={<NewChatMenu pathname={null} />}>
          <CurrentPath>{(pathname) => <NewChatMenu pathname={pathname} />}</CurrentPath>
        </Suspense>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <Suspense fallback={<MainNavMenu pathname={null} />}>
              <CurrentPath>{(pathname) => <MainNavMenu pathname={pathname} />}</CurrentPath>
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Recent conversations</SidebarGroupLabel>
          <SidebarGroupContent>{recent}</SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        {account}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** On phones the sidebar covers the page, so close it after navigating. */
function useCloseOnMobile() {
  const { isMobile, setOpenMobile } = useSidebar();
  return () => {
    if (isMobile) setOpenMobile(false);
  };
}

/**
 * Reads the current address. On pages whose address holds an id (a chat,
 * a project) it is only known at request time, so with Cache Components
 * every use sits inside <Suspense>; the fallback draws the same links with
 * nothing highlighted, so the frame still prerenders.
 */
export function CurrentPath({ children }: { children: (pathname: string) => React.ReactNode }) {
  return children(usePathname());
}

function NewChatMenu({ pathname }: { pathname: string | null }) {
  const closeOnMobile = useCloseOnMobile();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          tooltip="New chat"
          isActive={pathname === "/chat"}
          className="bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 hover:text-sidebar-primary-foreground active:bg-sidebar-primary/90 active:text-sidebar-primary-foreground data-[active=true]:bg-sidebar-primary data-[active=true]:text-sidebar-primary-foreground"
        >
          <Link href="/chat" onClick={closeOnMobile}>
            <MessageSquarePlus />
            <span className="font-medium">New chat</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function MainNavMenu({ pathname }: { pathname: string | null }) {
  const closeOnMobile = useCloseOnMobile();
  return (
    <SidebarMenu>
      {MAIN_NAV.map((item) => (
        <SidebarMenuItem key={item.href}>
          <SidebarMenuButton
            asChild
            isActive={pathname !== null && isActivePath(pathname, item.href)}
            tooltip={item.title}
          >
            <Link href={item.href} onClick={closeOnMobile}>
              <item.icon />
              <span>{item.title}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
