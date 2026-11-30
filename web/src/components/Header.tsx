import type { User } from "../types";
import { Avatar, Button } from "./ui";

export function Header({ user, onSignOut }: { user: User | null; onSignOut: () => void }) {
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <div className="flex items-center gap-2.5">
        <img src="/favicon.svg" alt="" className="size-8" />
        <h1 className="text-base font-semibold tracking-tight">Soul Link Tracker</h1>
      </div>
      {user && (
        <div className="flex items-center gap-2">
          <Avatar user={user} />
          <span className="hidden max-w-40 truncate text-sm sm:block">{user.name}</span>
          <Button variant="ghost" onClick={onSignOut}>Sign out</Button>
        </div>
      )}
    </header>
  );
}
