import { RecentConversationLinks } from "@/components/recent-conversations";
import { UserMenu } from "@/components/user-menu";
import { listRecentConversations } from "@/lib/data/conversations";
import { getAccount } from "@/lib/data/profile";

/**
 * Server Components that load the sidebar's per-user data. The layout wraps
 * each in <Suspense>, so the sidebar frame shows instantly and these fill in.
 */

export async function SidebarRecentConversations() {
  const conversations = await listRecentConversations(15);
  return (
    <RecentConversationLinks conversations={conversations.map(({ id, title }) => ({ id, title }))} />
  );
}

export async function SidebarAccount() {
  const account = await getAccount();
  return <UserMenu displayName={account.displayName} email={account.email} />;
}
