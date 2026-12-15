// Local equirectangular view, scaled at Montevideo's latitude, 800 × 430.
export function project([lng, lat]: number[]) {
  return [Math.round((lng + 56.37) * 2222), Math.round((-34.777 - lat) * 2710)];
}
