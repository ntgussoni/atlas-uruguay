import { datasetSpriteUrl, type DatasetIconName } from "@/lib/dataset-icons";

export default function DatasetIcon({
  name,
  color,
}: {
  name: DatasetIconName;
  color?: string;
}) {
  return (
    <svg
      className="dataset-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={color ? { color } : undefined}
    >
      <use href={`${datasetSpriteUrl}#${name}`} />
    </svg>
  );
}
