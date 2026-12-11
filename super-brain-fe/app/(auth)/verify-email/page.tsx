import type { Metadata } from "next";
import { VerifyEmail } from "@/components/auth/recovery";

export const metadata: Metadata = { title: "Confirm your email", referrer: "no-referrer" };

export default function VerifyEmailPage() {
  return <VerifyEmail />;
}
