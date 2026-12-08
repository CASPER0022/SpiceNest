// Stock in words customers read easily: grams below 1 kg ("200 g"), kg from there ("1.5 kg")
export function stockAmountText(kg) {
  const value = Number(kg) || 0;
  if (value < 1) return `${Math.round(value * 1000)} g`;
  return `${Math.round(value * 100) / 100} kg`;
}
