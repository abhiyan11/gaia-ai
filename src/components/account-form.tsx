"use client";

import { CircleAlert, LogOut } from "lucide-react";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signOut } from "@/lib/auth/actions";
import { updateProfile, type ProfileFormState } from "@/lib/data/profile-actions";

/** Change your display name, see your email, sign out. */
export function AccountForm({ displayName, email }: { displayName: string; email: string | null }) {
  const [state, formAction, pending] = useActionState<ProfileFormState, FormData>(updateProfile, {});

  useEffect(() => {
    if (state.saved) toast.success("Name saved");
  }, [state]);

  return (
    <div className="grid gap-6">
      <form action={formAction} className="grid gap-4 sm:max-w-sm">
        <div className="grid gap-1.5">
          <Label htmlFor="displayName">Display name</Label>
          <Input id="displayName" name="displayName" required maxLength={80} defaultValue={displayName} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" value={email ?? ""} readOnly disabled />
        </div>
        {state.error ? (
          <p role="alert" className="flex gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {state.error}
          </p>
        ) : null}
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save name"}
          </Button>
        </div>
      </form>
      <form action={signOut} className="border-t pt-5">
        <Button type="submit" variant="outline">
          <LogOut />
          Sign out
        </Button>
      </form>
    </div>
  );
}
