import {
  CodeXml,
  Cpu,
  FolderKanban,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Shown as a tooltip when the sidebar is collapsed to icons. */
  description: string;
}

/** Main sidebar links. Add a page here and it appears in the sidebar. */
export const MAIN_NAV: NavItem[] = [
  {
    title: "Dashboard",
    href: "/",
    icon: LayoutDashboard,
    description: "Overview of chats, projects and providers",
  },
  {
    title: "Projects",
    href: "/projects",
    icon: FolderKanban,
    description: "Instructions, files and memory shared by every model",
  },
  {
    title: "Coding workspace",
    href: "/workspace",
    icon: CodeXml,
    description: "Edit project files with AI help",
  },
  {
    title: "Model manager",
    href: "/models",
    icon: Cpu,
    description: "Providers, keys and fallback order",
  },
  {
    title: "Settings",
    href: "/settings",
    icon: Settings,
    description: "Theme, preferences and usage",
  },
];

/** True when `href` is the current page or a parent of it. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
