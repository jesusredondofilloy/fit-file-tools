/** The Material Web components the app uses, with types for JSX. */
import "@material/web/button/filled-button.js";
import "@material/web/button/filled-tonal-button.js";
import "@material/web/button/text-button.js";
import "@material/web/iconbutton/filled-tonal-icon-button.js";
import "@material/web/iconbutton/icon-button.js";
import "@material/web/menu/menu-item.js";
import "@material/web/menu/menu.js";
import "@material/web/progress/linear-progress.js";
import type { MdMenu } from "@material/web/menu/menu.js";
import type { DetailedHTMLProps, HTMLAttributes, Ref } from "react";

type MaterialElement<Props> = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & Props;
type Button = MaterialElement<{ softDisabled?: boolean }>;
type IconButton = MaterialElement<{ disabled?: boolean }>;
type Corner = "start-start" | "start-end" | "end-start" | "end-end";
type Menu = Omit<HTMLAttributes<MdMenu>, "ref"> & {
  ref?: Ref<MdMenu>;
  anchor: string;
  positioning?: "absolute" | "fixed" | "document" | "popover";
  anchorCorner?: Corner;
  menuCorner?: Corner;
  xOffset?: number;
  yOffset?: number;
  onopening?: () => void;
  onclosing?: () => void;
};
type MenuItem = MaterialElement<{ type?: "menuitem" | "link"; href?: string; target?: "_blank" }>;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "md-filled-button": Button;
      "md-filled-tonal-button": Button;
      "md-text-button": Button;
      "md-icon-button": IconButton;
      "md-filled-tonal-icon-button": IconButton;
      "md-menu": Menu;
      "md-menu-item": MenuItem;
      "md-linear-progress": MaterialElement<{ indeterminate?: boolean }>;
    }
  }
}
