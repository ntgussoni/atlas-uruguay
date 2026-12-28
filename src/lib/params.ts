/** Search parameters of a page. A repeated one keeps no value. */
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export const single = async (params: SearchParams) =>
  Object.fromEntries(Object.entries(await params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
