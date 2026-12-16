import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { appDataDir } from "@tauri-apps/api/path";

/** A value the app has to be asked for. Null until it is there, and in a plain browser. */
function useAsked(ask: () => Promise<string>): string | null {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    Promise.resolve()
      .then(ask)
      .then((v) => current && setValue(v))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [ask]);
  return value;
}

/** Where settings and signatures are stored. */
export const useAppFolder = () => useAsked(appDataDir);
export const useAppVersion = () => useAsked(getVersion);
