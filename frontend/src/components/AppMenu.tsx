import type { MdMenu } from "@material/web/menu/menu.js";
import { useRef, useState } from "react";
import { Icon } from "./Icon.tsx";

/** The menu fades and grows a little from its button, and leaves faster than it came. */
const OPEN = { duration: 240, easing: "cubic-bezier(0.05, 0.7, 0.1, 1)" };
const CLOSE = { duration: 140, easing: "ease-in" };
const HIDDEN = { opacity: 0, transform: "translateY(-6px) scale(0.95)", transformOrigin: "top right" };
const SHOWN = { opacity: 1, transform: "none", transformOrigin: "top right" };

/**
 * Material Web unrolls the menu's height and has no option to change it. It
 * waits for that animation to end, so this rewrites it and drops the others.
 */
function restyleMotion(menu: MdMenu | null, opening: boolean): void {
  const surface = menu?.shadowRoot?.querySelector(".menu");
  if (!menu || !surface) return;
  for (const animation of [...surface.getAnimations({ subtree: true }), ...menu.getAnimations({ subtree: true })]) {
    const { effect } = animation;
    // The items' hover and the ripple are not part of opening or closing.
    if (!(effect instanceof KeyframeEffect) || animation instanceof CSSTransition) continue;
    if (effect.target === surface && effect.getKeyframes().some((frame) => "height" in frame)) {
      effect.setKeyframes(opening ? [HIDDEN, SHOWN] : [SHOWN, HIDDEN]);
      effect.updateTiming(opening ? OPEN : CLOSE);
    } else if (opening) {
      // Finishing, not cancelling, is what makes the items visible.
      animation.finish();
    } else {
      animation.cancel();
    }
  }
}

export function AppMenu() {
  const menu = useRef<MdMenu>(null);
  const [open, setOpen] = useState(false);

  function toggle(): void {
    if (!menu.current) return;
    menu.current.quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    menu.current.open = !menu.current.open;
  }

  function handleMotion(opening: boolean): void {
    setOpen(opening);
    // The event comes just before the animations are created.
    queueMicrotask(() => restyleMotion(menu.current, opening));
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
        onopening={() => handleMotion(true)}
        onclosing={() => handleMotion(false)}
      >
        <md-menu-item type="link" href="https://github.com/jesusredondofilloy" target="_blank">
          <Icon name="github" slot="start" />
          <div slot="headline">GitHub</div>
        </md-menu-item>
      </md-menu>
    </div>
  );
}
