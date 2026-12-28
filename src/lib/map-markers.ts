import { datasetSpriteUrl, type DatasetIconName } from "./dataset-icons";

let sprite: Promise<Document> | undefined;

/** A round marker with an icon of the site, for a map. */
export async function markerImage(icon: DatasetIconName, color: string) {
  sprite ??= fetch(datasetSpriteUrl).then(async (response) => {
    if (!response.ok) throw new Error(datasetSpriteUrl);
    return new DOMParser().parseFromString(await response.text(), "image/svg+xml");
  });
  sprite.catch(() => { sprite = undefined; });
  const symbol = (await sprite).getElementById(icon);
  if (!symbol) throw new Error(`Missing dataset icon ${icon}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="${color}" stroke="white" stroke-width="1.4"/><g transform="translate(4.6 4.6) scale(.617)" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${symbol.innerHTML}</g></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}
