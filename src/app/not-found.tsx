import Link from "next/link";

import { GaiaMark } from "@/components/gaia-logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-5 px-6 text-center">
      <GaiaMark className="size-12" />
      <div>
        <h1 className="type-chisel text-2xl font-semibold">This page doesn&apos;t exist</h1>
        <p className="mt-2 text-muted-foreground">Check the address, or go back to the dashboard.</p>
      </div>
      <Button asChild>
        <Link href="/">Go to dashboard</Link>
      </Button>
    </main>
  );
}
