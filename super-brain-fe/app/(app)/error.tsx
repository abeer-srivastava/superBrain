"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * Catches render errors inside app pages. Living under the (app) layout keeps
 * the sidebar and navigation usable, so one broken page never strands you.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center px-6 text-center">
      <h1 className="font-display text-4xl text-ink">This page hit a snag.</h1>
      <p className="mt-3 max-w-sm text-ink-2">Your library is safe. Try again, or pick another section from the sidebar.</p>
      <Button className="mt-6" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
