import { ReactNode } from "react";
import ScribbleOverlay from "./ScribbleOverlay";

type Tint = "none" | "cold" | "sage" | "lavender" | "night";

const tintBg: Record<Tint, string> = {
  none:     "var(--grad-section-base)",
  cold:     "var(--grad-section-cold)",
  sage:     "var(--grad-section-sage)",
  lavender: "var(--grad-section-lavender)",
  night:    "var(--grad-section-night)",
};

export default function Paper({
  children,
  tint = "none",
  className = "",
  seed,
  page,
}: {
  children: ReactNode;
  tint?: Tint;
  className?: string;
  /** Semilla de los rayones: cada página tiene los suyos. */
  seed?: string | number;
  page?: number;
}) {
  return (
    <div
      className={`paper-texture relative min-h-full w-full ${className}`}
      style={{ background: tintBg[tint] }}
    >
      {children}
      <ScribbleOverlay seed={seed ?? `paper-${tint}`} page={page} />
    </div>
  );
}
