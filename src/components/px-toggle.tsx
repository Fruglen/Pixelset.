"use client";

// Run 3 wave A: on/off switch (ink when on).
export function PxToggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-ink" : "bg-neutral-300"} ${
        disabled ? "opacity-60 cursor-not-allowed" : ""
      }`}
    >
      {/* Design playbook B9: the knob springs across with a slight overshoot. */}
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none ${checked ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}
