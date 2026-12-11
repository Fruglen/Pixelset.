/* eslint-disable @next/next/no-img-element */
import { PIXORA_LOGO } from "@/lib/brand-logo";

/**
 * Pixora wordmark: the original Pixora logo (teal aperture in the "o").
 * The light version swaps the dark letters for white on dark backgrounds.
 */
export function Wordmark({ tone = "ink", className = "" }: { tone?: "ink" | "light"; className?: string }) {
  return (
    <img
      src={tone === "light" ? PIXORA_LOGO.wordmarkLight : PIXORA_LOGO.wordmark}
      alt="Pixora"
      width={104}
      height={28}
      className={`h-7 w-auto select-none ${className}`}
      draggable={false}
    />
  );
}
