// The administrator's page: the tools only they can use. Anyone else is refused by the server.
import { Loading } from "../preview/Loading";
import { useEffect, useState } from "react";
import { Button } from "../preview/parts";
import { listPacks, type PackInfo } from "./editorApi";

export function AdminDashboard({ onEditor, onExit }: { onEditor: () => void; onExit: () => void }) {
  const [packs, setPacks] = useState<PackInfo[] | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    listPacks().then(setPacks, (error: Error) => setRefused(error.message));
  }, []);

  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-[#1b2540] text-ink">
      <header className="flex items-center justify-between gap-3 border-b-2 border-black/40 bg-[#101a33] px-4 py-3 text-white">
        <h1 className="text-2xl">Admin</h1>
        <Button onClick={onExit}>Back to the app</Button>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 p-4">
        {refused && <p role="alert" className="panel p-4">{refused}</p>}

        <section className="panel overflow-hidden">
          <div className="nav-title px-3 py-2"><h2 className="text-lg">Tools</h2></div>
          <div className="grid gap-3 p-3 sm:grid-cols-2">
            <article className="rounded-xl border-2 border-line bg-white p-3">
              <h3 className="text-lg">Map editor</h3>
              <p className="mb-3 text-muted">Paint on a game's map with its own tiles, and fix what the map builder left behind.</p>
              <Button variant="primary" onClick={onEditor} disabled={!!refused}>Open the map editor</Button>
            </article>
          </div>
        </section>

        <section className="panel overflow-hidden">
          <div className="nav-title px-3 py-2"><h2 className="text-lg">Map packs</h2></div>
          {!packs && !refused && <Loading kind="bare" label="Loading" />}
          {packs && (
            <table className="w-full text-left">
              <thead>
                <tr className="text-muted"><th className="px-3 py-1.5">Game</th><th>Version</th><th>Published</th><th>Edited squares</th></tr>
              </thead>
              <tbody>
                {packs.map((pack, index) => (
                  <tr key={pack.fingerprint} className="border-t-2 border-line">
                    <td className="px-3 py-1.5">{pack.game}{index === packs.findIndex((one) => one.game === pack.game) && <span className="ml-2 text-muted">newest</span>}</td>
                    <td><code>{pack.fingerprint.slice(0, 8)}</code></td>
                    <td>{new Date(pack.published).toLocaleString()}</td>
                    <td>{pack.edited}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </div>
  );
}
