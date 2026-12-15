import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, FolderOpen, X } from "lucide-react";
import { Icon } from "../components/Icon";
import { doneTitle, savedAs } from "../lib/jobText";
import { useJob } from "../store/job";
import { revealFile } from "../store/saveActions";
import { useUi } from "../store/ui";

const SHOWN_MS = 6000;

/** False while another window is in front, such as the folder that opens after an export. */
function useWindowFocus(): boolean {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const update = () => setFocused(document.hasFocus());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return focused;
}

/**
 * Says that a job has finished, beside the button that started it. Jobs often take a fraction of a
 * second, so the progress bar alone is easy to miss. Goes away by itself, but only counts time in
 * which the user can see it.
 */
export function DoneToast() {
  const job = useJob((s) => s.job);
  const [closedId, setClosedId] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const focused = useWindowFocus();
  // The page board has its own bar at the bottom. Stay above it.
  const raised = useUi((s) => s.screen === "workspace" && s.tool === "merge");
  const shown = job?.status === "done" && job.jobId !== closedId ? job : null;
  const jobId = shown?.jobId;

  useEffect(() => setHovered(false), [jobId]);
  useEffect(() => {
    if (!jobId || hovered || !focused) return;
    const timer = setTimeout(() => setClosedId(jobId), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [jobId, hovered, focused]);

  const first = shown?.outputPaths[0];
  return (
    <div role="status" className={`pointer-events-none fixed right-84 z-30 ${raised ? "bottom-25" : "bottom-11"}`}>
      <AnimatePresence mode="wait">
        {shown && (
          <motion.div
            key={shown.jobId}
            data-done-toast
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className="pointer-events-auto flex max-w-110 items-center gap-3 bg-bg-inverse p-3 text-text-inverse"
          >
            {first && (
              <span className="flex size-8 shrink-0 items-center justify-center bg-data-positive text-text-on-signal">
                <Icon icon={Check} size={18} />
              </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-label-lg">{doneTitle(shown)}</span>
              <span className="t-body-sm truncate">{savedAs(shown.outputPaths)}</span>
            </span>
            {first && (
              <button
                type="button"
                onClick={() => revealFile(first)}
                className="t-label-lg flex h-8 shrink-0 items-center gap-1.5 px-2.5 hover:bg-bg-inverse-hover"
              >
                <Icon icon={FolderOpen} size={14} />
                Show
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setClosedId(shown.jobId)}
              className="flex size-8 shrink-0 items-center justify-center hover:bg-bg-inverse-hover"
            >
              <Icon icon={X} size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
