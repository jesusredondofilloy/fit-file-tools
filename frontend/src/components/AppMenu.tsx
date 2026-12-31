import type { MdMenu } from "@material/web/menu/menu.js";
import { useRef, useState } from "react";
import { Icon } from "./Icon.tsx";

export function AppMenu() {
  const menu = useRef<MdMenu>(null);
  const [open, setOpen] = useState(false);

  function toggle(): void {
    if (!menu.current) return;
    menu.current.quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    menu.current.open = !menu.current.open;
  }

  return (
    <div className="app-menu">
      {/* Custom elements get booleans as empty attributes, so aria-expanded is spelled out. */}
      <md-icon-button
        id="app-menu-button"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open ? "true" : "false"}
        onClick={toggle}
      >
        <Icon name="more" />
      </md-icon-button>
      <md-menu
        ref={menu}
        anchor="app-menu-button"
        aria-label="More options"
        positioning="popover"
        anchorCorner="end-end"
        menuCorner="start-end"
        xOffset={12}
        yOffset={4}
        onopening={() => setOpen(true)}
        onclosing={() => setOpen(false)}
      >
        <md-menu-item type="link" href="https://github.com/jesusredondofilloy" target="_blank">
          <Icon name="github" slot="start" />
          <div slot="headline">GitHub</div>
        </md-menu-item>
      </md-menu>
    </div>
  );
}
