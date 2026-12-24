// Fit the full STM stop inventory, including the northern fringe, in 800 × 430.
export function project([lng, lat]: number[]) {
  return [Math.round(400 + (lng + 56.21) * 1380), Math.round((-34.69 - lat) * 1680)];
}
