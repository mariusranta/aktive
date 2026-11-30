import { SignIn } from "@clerk/nextjs";
import { authConfigured } from "../../../lib/config";

export const dynamic = "force-dynamic";

export default function SignInPage() {
  if (!authConfigured()) {
    return <main className="setup"><strong>Aktive</strong><h1>Sign in is unavailable</h1><p>You can use Aktive as a guest on this device.</p><a href="/">Back to Aktive</a></main>;
  }
  return (
    <main className="login">
      <span className="brand"><b>A</b> Aktive</span>
      <SignIn path="/sign-in" routing="path" forceRedirectUrl="/" fallbackRedirectUrl="/" />
    </main>
  );
}
