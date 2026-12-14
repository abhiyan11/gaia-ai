"use client";

import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from "@/components/ui/sidebar";

/** The sidebar's list of recent chats. Data comes from the server. */
export function RecentConversationLinks({
  conversations,
}: {
  conversations: { id: string; title: string }[];
}) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();

  if (conversations.length === 0) {
    return (
      <p className="px-2 py-1.5 text-[0.8rem] leading-relaxed text-sidebar-foreground/60">
        Chats you start will be listed here.
      </p>
    );
  }

  return (
    <SidebarMenu>
      {conversations.map((chat) => (
        <SidebarMenuItem key={chat.id}>
          <SidebarMenuButton asChild size="sm" isActive={pathname === `/chat/${chat.id}`}>
            <Link href={`/chat/${chat.id}`} onClick={() => isMobile && setOpenMobile(false)}>
              <MessageSquare />
              <span className="truncate">{chat.title}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

export function RecentConversationsSkeleton() {
  return (
    <SidebarMenu aria-busy="true">
      {[0, 1, 2].map((i) => (
        <SidebarMenuItem key={i}>
          <SidebarMenuSkeleton width={["78%", "62%", "70%"][i]} />
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
