import { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ImageOff } from "lucide-react";
import { Message } from "./Message";

/** Fits the window. A click shows it at full size, another one fits it again. */
export function ImagePreview({ path, onFacts }: { path: string; onFacts: (facts: string) => void }) {
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  const [full, setFull] = useState(false);
  if (state === "failed") {
    return <Message icon={ImageOff} title="This image cannot be shown" text="It is damaged, or of a type this system cannot read." error />;
  }
  return (
    <div className="flex min-h-0 flex-1 overflow-auto bg-bg-raised p-4">
      <button
        type="button"
        aria-label={full ? "Fit to window" : "Show at full size"}
        title={full ? "Fit to window" : "Show at full size"}
        onClick={() => setFull(!full)}
        className={full ? "m-auto shrink-0" : "flex min-h-0 min-w-0 flex-1 items-center justify-center"}
      >
        <img
          src={convertFileSrc(path)}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth, naturalHeight } = e.currentTarget;
            // An SVG may have no size of its own.
            if (naturalWidth > 0) onFacts(`${naturalWidth} X ${naturalHeight} PX`);
            setState("shown");
          }}
          onError={() => setState("failed")}
          className={`${full ? "max-w-none" : "max-h-full max-w-full object-contain"} ${state === "loading" ? "opacity-0" : ""}`}
        />
      </button>
    </div>
  );
}
