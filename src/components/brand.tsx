import Image from "next/image";
import { BRAND_NAME } from "../lib/brand";
export default function Brand({
  tone = "light",
  subtitle = true,
}: {
  tone?: "light" | "navy";
  subtitle?: boolean;
}) {
  return (
    <div className={`brand-official ${tone}`}>
      <span className="brand-lockup">
        <Image
          src="/brand/belivrhq-emblem.png"
          alt={BRAND_NAME}
          width={512}
          height={512}
          unoptimized
          priority
        />
        <strong>{BRAND_NAME}</strong>
      </span>
      <span className="brand-compact">
        <Image
          src="/brand/belivrhq-emblem.png"
          alt={BRAND_NAME}
          width={512}
          height={512}
          unoptimized
        />
      </span>
      {subtitle && <small>ADMIN CONTROL CENTRE</small>}
    </div>
  );
}
