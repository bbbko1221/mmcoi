import type { Transition, Variants } from "motion/react";

/** Ressort partagé de la refonte : rapide, sans rebond excessif. */
export const spring: Transition = {
  type: "spring",
  stiffness: 260,
  damping: 28,
  mass: 0.9,
};

/** Transition neutre pour les cas où le mouvement doit rester minimal. */
export const reducedMotion: Transition = { duration: 0 };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: { opacity: 1, y: 0, transition: spring },
  exit: { opacity: 0, y: 10, transition: spring },
};

export const fade: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: spring },
  exit: { opacity: 0, transition: spring },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: spring },
  exit: { opacity: 0, scale: 0.98, transition: spring },
};

export const drawer: Variants = {
  hidden: { x: "100%" },
  visible: { x: 0, transition: spring },
  exit: { x: "100%", transition: spring },
};

/**
 * Respecte prefers-reduced-motion sans hook : les composants peuvent aussi
 * combiner ce helper avec useReducedMotion de motion/react.
 */
export function reduceMotion(transition: Transition = spring): Transition {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return reducedMotion;
  }

  return transition;
}
