"use client";

import { api } from "@/lib/api";
import { useFeatures } from "@/lib/hooks";
import type { OAuthProvider } from "@/lib/types";
import { cn } from "@/lib/utils";

export const PROVIDER_LABEL: Record<OAuthProvider, string> = { google: "Google", github: "GitHub" };

export function ProviderIcon({ provider, className }: { provider: OAuthProvider; className?: string }) {
  if (provider === "google") {
    return (
      <svg viewBox="0 0 24 24" className={cn("size-4", className)} aria-hidden>
        <path fill="#4285F4" d="M23.5 12.27c0-.82-.07-1.6-.2-2.36H12v4.46h6.46a5.53 5.53 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.72z" />
        <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3.01c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z" />
        <path fill="#FBBC05" d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28V6.61H1.28a12 12 0 0 0 0 10.78l4.01-3.11z" />
        <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.61l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4", className)} fill="currentColor" aria-hidden>
      <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.2-3.1-.1-.4-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.3 2.8.1 3.2.8.8 1.2 1.9 1.2 3.1 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" />
    </svg>
  );
}

/** Messages for the error codes the API sends back after a failed sign-in or connect. */
export const OAUTH_ERROR_MESSAGE: Record<string, string> = {
  denied: "Sign-in was cancelled.",
  invalid_state: "That sign-in link expired or was opened in another browser. Please try again.",
  exchange_failed: "We couldn’t finish signing you in. Please try again.",
  invalid_token: "We couldn’t verify that sign-in. Please try again.",
  unverified_email: "Your account with that provider has no verified email address. Verify it there, then try again.",
  email_in_use: "An account with this email already exists. Sign in with your password (or reset it with “Forgot password?”), then connect it in Settings → Connected accounts.",
  identity_in_use: "That account is already connected to a different SuperBrain account.",
  provider_already_linked: "Another account from this provider is already connected. Disconnect it first.",
  link_session_mismatch: "Your session changed while connecting. Please try again.",
  not_configured: "That sign-in option isn’t available on this server.",
};

/** "Continue with Google / GitHub", shown only for providers the server has configured. */
export function OAuthButtons({ next }: { next: string }) {
  const features = useFeatures();
  const providers = features?.oauth ?? [];
  if (!providers.length) return null;
  return (
    <div className="mt-8">
      <div className="grid gap-2">
        {providers.map((p) => (
          // A full navigation (not fetch): the provider redirect and state cookie need a top-level request.
          <a
            key={p}
            href={api.auth.oauthStartUrl(p, { next })}
            className="flex h-11 items-center justify-center gap-2.5 border border-ink bg-card text-[14px] font-medium text-ink transition-colors hover:bg-ink hover:text-paper"
          >
            <ProviderIcon provider={p} /> Continue with {PROVIDER_LABEL[p]}
          </a>
        ))}
      </div>
      <div className="mt-6 flex items-center gap-3 text-xs uppercase tracking-[0.08em] text-ink-3" aria-hidden>
        <span className="h-px flex-1 bg-line-strong" /> or <span className="h-px flex-1 bg-line-strong" />
      </div>
    </div>
  );
}
