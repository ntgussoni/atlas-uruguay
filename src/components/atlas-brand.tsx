import Image from "next/image";
import mark from "@/app/icon.svg";

export function AtlasMark({ size = 36 }: { size?: number }) {
  return <Image src={mark} width={size} height={size} alt="" loading="eager" />;
}

export default function AtlasBrand() {
  return (
    <>
      <AtlasMark />
      <strong>atlas</strong>
    </>
  );
}
