import { useEffect, useState } from "react";
import { Alert, Card, LinkButton } from "./ui";

const PROBLEMS: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in attempt expired. Try again.",
  failed: "Discord sign-in failed. Try again in a moment.",
};

export function SignIn() {
  // Read once, then tidy the address bar.
  const [problem] = useState(
    () => PROBLEMS[new URLSearchParams(location.search).get("signin") ?? ""]);
  useEffect(() => {
    if (location.search) history.replaceState(null, "", "/");
  }, []);

  return (
    <section className="mx-auto max-w-md pt-12 text-center">
      {problem && <div className="mb-4 text-left"><Alert>{problem}</Alert></div>}
      <Card className="px-8 py-10">
        <h2 className="text-2xl font-semibold tracking-tight">Two runs, one fate</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Track your Pokémon Platinum soul link live from DeSmuME. Sign in so the tracker knows
          which game is yours.
        </p>
        <LinkButton variant="discord" href="/auth/discord/login" className="mt-7 w-full py-2.5">
          Sign in with Discord
        </LinkButton>
        <p className="mt-4 text-xs text-muted">Only your Discord ID, name and picture are read.</p>
      </Card>
    </section>
  );
}
