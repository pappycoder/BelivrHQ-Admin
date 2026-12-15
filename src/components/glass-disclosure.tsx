import type { ComponentProps, ReactNode } from "react";
import { ChevronDown } from "lucide-react";

type Props = Omit<ComponentProps<"details">, "title"> & { title: ReactNode };

export default function GlassDisclosure({ title, children, className = "", ...props }: Props) {
  return <details {...props} className={`glass-disclosure ${className}`}>
    <summary className="glass-disclosure-trigger">
      <span>{title}</span>
      <ChevronDown className="glass-disclosure-chevron" aria-hidden="true" />
    </summary>
    <div className="glass-disclosure-body">{children}</div>
  </details>;
}
