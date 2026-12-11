// The helper (the program that reads the game from outside DeSmuME): whether it can be downloaded, the ones paired with this account, and a pairing code.
// The routes are the site's (/api/helper/...) or, in the design preview, its stand-ins (/preview-api/helper/...): `apiBase()` says which.
import { useEffect, useRef, useState } from "react";
import { errorText, get, post } from "../api";
import { apiBase } from "../preview/api";
import { usePolling } from "./usePolling";

export interface HelperDevice {
  id: string;
  name: string;
  /** The run it reads for. */
  run: string | null;
  created: string;
}

export interface HelperDownload {
  available: boolean;
  link?: string;
  version?: string;
  sha256?: string;
}

export interface PairingCode {
  code: string;
  /** When it runs out, in the browser's clock. */
  expiresAt: number;
}

// While a code is showing the list is looked at often (to notice the helper pairing); otherwise now and then.
const WAITING_MS = 2000;
const IDLE_MS = 15000;

export function useHelper() {
  const [download, setDownload] = useState<HelperDownload | null>(null);
  const [devices, setDevices] = useState<HelperDevice[] | null>(null);
  const [code, setCode] = useState<PairingCode | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const countWhenAsked = useRef(0);

  useEffect(() => {
    get<HelperDownload>(`${apiBase()}/helper/download`).then(setDownload, () => setDownload({ available: false }));
  }, []);

  async function load() {
    try {
      setDevices((await get<{ devices: HelperDevice[] }>(`${apiBase()}/helper/devices`)).devices);
    } catch (failure) {
      setProblem(errorText(failure));
    }
  }
  usePolling(load, code ? WAITING_MS : IDLE_MS);

  // A code is used up when a helper pairs with it, which shows as one more in the list.
  useEffect(() => {
    if (code && devices && devices.length > countWhenAsked.current) setCode(null);
  }, [devices, code]);

  async function ask() {
    setProblem(null);
    try {
      const reply = await post<{ code: string; expires_in: number }>(`${apiBase()}/helper/code`);
      countWhenAsked.current = devices?.length ?? 0;
      setCode({ code: reply.code, expiresAt: Date.now() + reply.expires_in * 1000 });
    } catch (failure) {
      setProblem(errorText(failure));
    }
  }

  async function remove(id: string) {
    setProblem(null);
    try {
      await post(`${apiBase()}/helper/revoke`, { id });
      await load();
    } catch (failure) {
      setProblem(errorText(failure));
    }
  }

  return { download, devices, code, problem, ask, remove };
}
