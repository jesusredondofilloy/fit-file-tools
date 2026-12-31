import { useEffect, useState } from "react";

export interface SnackbarMessage {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

const SHOWN_MS = 7000;

/** Material Web has no snackbar, so this follows the Material 3 spec directly. */
export function Snackbar({ message, onClose }: { message: SnackbarMessage | undefined; onClose: () => void }) {
  // Stays while someone is reaching for the button.
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!message || held) return;
    const timer = setTimeout(onClose, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [message, held, onClose]);

  return (
    <div className="snackbar-area" role="status">
      {message && (
        <div
          key={message.id}
          className="snackbar"
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          <p>{message.text}</p>
          {message.action && (
            <md-text-button
              onClick={() => {
                setHeld(false);
                message.action?.run();
              }}
            >
              {message.action.label}
            </md-text-button>
          )}
        </div>
      )}
    </div>
  );
}
