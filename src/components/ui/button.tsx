import { forwardRef, type ButtonHTMLAttributes } from "react";

import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive" | "danger";
export type ButtonSize = "sm" | "md";

// Pressing gives a little under the pointer (not a menu's button: its menu is measured from it), and
// not under reduced motion. `aria-disabled` keeps a button that says why it is off focusable.
const BASE =
  "inline-flex items-center justify-center gap-2 rounded border font-medium " +
  "select-none whitespace-nowrap focus-ring " +
  "transition-[color,background-color,border-color,box-shadow,filter,scale] duration-[120ms] ease-out " +
  "motion-safe:enabled:not-aria-disabled:[&:not([aria-haspopup])]:active:scale-[0.97] " +
  "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * A switch that is on (aria-pressed): a soft accent fill, an accent edge and a bar at its foot, so it
 * is not colour alone. The solid accent stays for the tool in use and the one primary action
 * (design review 2026-12-30: every switch filled left no way to see which tool was armed).
 */
const PRESSED =
  "aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:shadow-[inset_0_-2px_0_0_var(--accent)] " +
  "aria-pressed:enabled:not-aria-disabled:hover:bg-accent-soft";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "border-accent bg-accent text-accent-fg enabled:not-aria-disabled:hover:brightness-110",
  secondary:
    `border-strong bg-transparent text-text enabled:not-aria-disabled:hover:bg-surface-3 ${PRESSED}`,
  ghost:
    `border-transparent bg-transparent text-text enabled:not-aria-disabled:hover:border-border enabled:not-aria-disabled:hover:bg-surface-3 ${PRESSED} aria-pressed:enabled:not-aria-disabled:hover:border-accent`,
  destructive:
    "border-danger bg-transparent text-danger enabled:hover:bg-surface-3",
  // Danger-filled primary for confirmations of destructive actions (UX-DR32).
  danger:
    "border-danger bg-danger text-accent-fg enabled:hover:brightness-110",
};

// sm = 28 px (workspace), md = 40 px (admin and auth forms).
const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 px-3 text-ws-lg",
  md: "h-10 px-4 text-ad-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", type = "button", className, ...props },
  ref,
) {
  const classes = cx(BASE, VARIANTS[variant], SIZES[size], className);
  return (
    <button
      ref={ref}
      type={type}
      data-variant={variant}
      className={classes}
      {...props}
    />
  );
});
