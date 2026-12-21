import { piecesText } from './packs';

// Stock in words customers read easily: grams below 1 kg ("200 g"), kg from there ("1.5 kg"), or
// boxes for the SpiceBox (weight: its pack size)
export function stockAmountText(kg, weight) {
  const pieces = piecesText(kg, weight);
  if (pieces) return pieces;
  const value = Number(kg) || 0;
  if (value < 1) return `${Math.round(value * 1000)} g`;
  return `${Math.round(value * 100) / 100} kg`;
}
