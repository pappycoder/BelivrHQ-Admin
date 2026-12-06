import Image from "next/image";
import { BRAND_NAME } from "../lib/brand";

/** Use actual outlined artwork matching the active surface theme. */
export default function Brand({
  tone = "auto",
  subtitle = true,
}: {
  tone?: "auto" | "light" | "navy";
  subtitle?: boolean;
}) {
  const artwork = (kind: "wordmark" | "symbol") =>
    (tone === "auto" ? (["navy", "light"] as const) : [tone]).map(
      (selected) => (
        <Image
          key={selected}
          className={tone === "auto" ? `brand-art-${selected}` : undefined}
          src={`/brand/belivrhq-${kind}-${selected}.svg`}
          alt={BRAND_NAME}
          width={kind === "wordmark" ? 916 : 460}
          height={kind === "wordmark" ? 245 : 542}
          unoptimized
          priority={kind === "wordmark"}
        />
      ),
    );
  return (
    <div className={`brand-official ${tone}`} data-brand-tone={tone}>
      <span className="brand-lockup">{artwork("wordmark")}</span>
      <span className="brand-compact">{artwork("symbol")}</span>
      {subtitle && <small>ADMIN CONTROL CENTRE</small>}
    </div>
  );
}
