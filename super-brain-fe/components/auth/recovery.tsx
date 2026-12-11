"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Check, MailCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useClearCache, useFeatures, useMe } from "@/lib/hooks";
import { clearFragmentToken, useFragmentToken } from "@/lib/fragment-token";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";

const linkClass = "wipe px-1 font-medium text-ink underline decoration-line-strong underline-offset-4";

function Heading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <>
      <h1 className="font-display text-[44px] leading-[1] text-ink">{title}</h1>
      {children && <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{children}</p>}
    </>
  );
}

function EmailUnavailable() {
  return (
    <div>
      <Heading title="Not available here">This server isn’t set up to send email, so password reset is unavailable. Ask whoever runs it for help.</Heading>
      <p className="mt-8 text-sm">
        <Link href="/signin" className={linkClass}>
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const features = useFeatures();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);

  if (features && features.email === false) return <EmailUnavailable />;

  if (sentTo) {
    return (
      <div className="animate-fade-up">
        <MailCheck className="size-10 text-ink" strokeWidth={1.25} />
        <Heading title="Check your inbox">
          If an account exists for <span className="font-medium text-ink">{sentTo}</span>, we’ve sent a link to choose a new password. It expires in 30 minutes. Check spam if it
          doesn’t arrive.
        </Heading>
        <p className="mt-8 text-sm text-ink-3">
          <button onClick={() => setSentTo(null)} className={linkClass}>
            Use a different email
          </button>{" "}
          ·{" "}
          <Link href="/signin" className={linkClass}>
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <Heading title="Forgot your password?">Enter your account’s email and we’ll send you a link to choose a new one.</Heading>
      <form
        className="mt-8 space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setLoading(true);
          setError(null);
          try {
            await api.auth.forgotPassword(email.trim());
            setSentTo(email.trim());
          } catch (err) {
            setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong"));
          } finally {
            setLoading(false);
          }
        }}
      >
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required invalid={!!error} />
          <FieldError>{error?.fieldError("email") ?? error?.message}</FieldError>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!email.includes("@")}>
          Send reset link
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-ink-3">
        Remembered it?{" "}
        <Link href="/signin" className={linkClass}>
          Sign in
        </Link>
      </p>
    </div>
  );
}

export function ResetPasswordForm() {
  const token = useFragmentToken();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const clearCache = useClearCache();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);

  if (!token) {
    return (
      <div>
        <Heading title="Link incomplete">This page needs the full link from your email. Open the link again, or request a new one.</Heading>
        <p className="mt-8 text-sm">
          <Link href="/forgot-password" className={linkClass}>
            Request a new link
          </Link>
        </p>
      </div>
    );
  }

  const mismatch = confirm.length > 0 && confirm !== password;
  const expired = !!error?.fieldError("token");

  return (
    <div>
      <Heading title="Choose a new password">You’ll be signed in, and signed out everywhere else.</Heading>
      <form
        className="mt-8 space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (mismatch) return;
          setLoading(true);
          setError(null);
          try {
            const r = await api.auth.resetPassword(token, password);
            clearFragmentToken();
            // A different account may have been signed in on this browser.
            clearCache();
            await mutate("auth/me", r, { revalidate: false });
            toast.success("Password updated", { description: "Every other device has been signed out." });
            router.replace("/library");
          } catch (err) {
            setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong"));
            setLoading(false);
          }
        }}
      >
        <div>
          <Label htmlFor="new-password" hint="At least 8 characters">
            New password
          </Label>
          <Input id="new-password" type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} required invalid={!!error?.fieldError("newPassword")} />
          <FieldError>{error?.fieldError("newPassword")}</FieldError>
        </div>
        <div>
          <Label htmlFor="confirm-password">Confirm new password</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required invalid={mismatch} />
          <FieldError>{mismatch ? "Passwords don’t match" : undefined}</FieldError>
        </div>
        {error && !error.fieldError("newPassword") && (
          <p role="alert" className="bg-danger-soft px-3 py-2.5 text-[13px] text-danger">
            {error.message}{" "}
            {expired && (
              <Link href="/forgot-password" className="font-medium underline underline-offset-4">
                Request a new link
              </Link>
            )}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={loading} disabled={password.length < 8 || confirm !== password}>
          Set new password
        </Button>
      </form>
    </div>
  );
}

/**
 * Confirms only on an explicit click: email security scanners open links
 * automatically, and a page that redeemed the token on load would let them
 * use it up.
 */
export function VerifyEmail() {
  const token = useFragmentToken();
  const { user, mutate } = useMe();
  const [state, setState] = useState<"idle" | "verifying" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const resend = async () => {
    setResending(true);
    try {
      const r = await api.auth.resendVerification();
      toast.success(r.alreadyVerified ? "Your email is already confirmed" : "New link sent", { description: r.alreadyVerified ? undefined : `Check ${user?.email}.` });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not send a new link");
    } finally {
      setResending(false);
    }
  };

  if (state === "done") {
    return (
      <div className="animate-fade-up">
        <span className="flex size-12 items-center justify-center bg-success/15 text-success">
          <Check className="size-6" />
        </span>
        <Heading title="Email confirmed">Thanks! Your account can now be recovered by email.</Heading>
        <Link href={user ? "/library" : "/signin"} className="mt-8 inline-block">
          <Button size="lg">{user ? "Go to your library" : "Sign in"}</Button>
        </Link>
      </div>
    );
  }

  if (!token) {
    return (
      <div>
        <Heading title="Link incomplete">This page needs the full link from your email. Open the link again{user ? ", or send a new one" : ""}.</Heading>
        {user && (
          <Button className="mt-8" variant="secondary" loading={resending} onClick={resend}>
            Send a new link
          </Button>
        )}
      </div>
    );
  }

  return (
    <div>
      <Heading title="Confirm your email">One click and you’re done.</Heading>
      <Button
        size="lg"
        className="mt-8 w-full"
        loading={state === "verifying"}
        onClick={async () => {
          setState("verifying");
          setError(null);
          try {
            await api.auth.verifyEmail(token);
            clearFragmentToken();
            setState("done");
            if (user) void mutate();
          } catch (e) {
            setError(e instanceof ApiError ? e.message : "Could not confirm your email");
            setState("idle");
          }
        }}
      >
        Confirm my email
      </Button>
      {error && (
        <div role="alert" className="mt-4 bg-danger-soft px-3 py-2.5 text-[13px] text-danger">
          {error}{" "}
          {user ? (
            <button onClick={resend} disabled={resending} className="font-medium underline underline-offset-4">
              Send a new link
            </button>
          ) : (
            <Link href="/signin?next=%2Fsettings%23profile" className="font-medium underline underline-offset-4">
              Sign in to get a new link
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
