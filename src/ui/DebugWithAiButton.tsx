"use client";

import { useId, useRef, useState } from "react";
import { cn } from "../util/format";

export interface DebugWithAiButtonProps {
  /** Heading for the dialog, e.g. the operation being debugged. */
  title: string;
  /** Builds the prompt from the user's optional goal; called on every render. */
  buildPrompt: (request: string) => string;
  /** Icon-only trigger for dense rows. */
  compact?: boolean;
  /** Called after the prompt is copied (e.g. to show a toast). */
  onCopied?: (prompt: string) => void;
  /** Called when the clipboard write fails. */
  onCopyError?: (error: unknown) => void;
}

const buttonClass =
  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * "Debug with AI": opens a native `<dialog>` showing a prompt that describes
 * the captured DB stats, lets the user add a goal, and copies the result for
 * pasting into an AI coding agent. Nothing is sent anywhere.
 */
export const DebugWithAiButton = ({
  title,
  buildPrompt,
  compact = false,
  onCopied,
  onCopyError,
}: DebugWithAiButtonProps) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState("");
  const [copied, setCopied] = useState(false);
  const headingId = useId();
  const prompt = buildPrompt(request);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      onCopied?.(prompt);
    } catch (error) {
      onCopyError?.(error);
    }
  };

  return (
    <>
      <button
        type="button"
        title="Debug with AI"
        aria-label={compact ? "Debug with AI" : undefined}
        className={cn(buttonClass, compact && "border-transparent px-1.5")}
        onClick={() => dialogRef.current?.showModal()}
      >
        <span aria-hidden="true">✦</span>
        {!compact && "Debug with AI"}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={headingId}
        className="w-[min(40rem,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-lg backdrop:bg-black/40"
      >
        <div className="space-y-3 p-4">
          <h2 id={headingId} className="text-base font-semibold">
            Debug with AI
          </h2>
          <p className="text-sm text-muted-foreground">
            {title}: copy this prompt into your AI coding agent to debug and
            optimize the database usage.
          </p>
          <textarea
            value={request}
            onChange={(event) => setRequest(event.target.value)}
            placeholder="Optional: describe your goal (e.g. “this page is slow for large accounts”)"
            rows={2}
            className="w-full rounded-md border bg-background p-2 text-sm"
          />
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/50 p-3 text-xs">
            {prompt}
          </pre>
          <div className="flex justify-end gap-2">
            <button type="button" className={buttonClass} onClick={() => dialogRef.current?.close()}>
              Close
            </button>
            <button
              type="button"
              className={cn(buttonClass, "bg-foreground text-background hover:bg-foreground/90")}
              onClick={copy}
            >
              {copied ? "Copied" : "Copy prompt"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
};
