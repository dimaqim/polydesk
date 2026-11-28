// Critically damped springs: preserve velocity without overshooting financial controls.
export const surfaceSpring = {
  type: "spring",
  stiffness: 450,
  damping: 43,
  mass: 1,
} as const;
export const fastSpring = {
  type: "spring",
  stiffness: 520,
  damping: 46,
  mass: 1,
} as const;
