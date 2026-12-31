import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";

interface Props {
  tone: "info" | "warning" | "error";
  title?: string;
  id?: string;
  children: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
}

export function Notice({ tone, title, id, children, onDismiss, dismissLabel = "Dismiss" }: Props) {
  return (
    <div className="notice" data-tone={tone} id={id}>
      <Icon name={tone} />
      <div className="notice-text">
        {title && <p className="notice-title">{title}</p>}
        <p>{children}</p>
      </div>
      {onDismiss && (
        <md-icon-button aria-label={dismissLabel} onClick={onDismiss}>
          <Icon name="close" />
        </md-icon-button>
      )}
    </div>
  );
}
