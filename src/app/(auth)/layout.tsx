import { GaiaLogo } from "@/components/gaia-logo";

/** Simple centered layout for sign-in, sign-up and setup (no sidebar). */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="px-6 py-5">
        <GaiaLogo />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[6vh] pb-16 sm:items-center sm:pt-0">
        {children}
      </main>
    </div>
  );
}
