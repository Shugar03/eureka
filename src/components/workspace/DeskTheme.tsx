import { useId, useRef } from "react";
import type { Theme } from "../../lib/theme";
import { Icon, type IconName } from "../Icon";
import { useWorkspace } from "./WorkspaceContext";

const choices: { id: Theme; label: string; icon: IconName }[] = [
  { id: "light", label: "Claro", icon: "sun" },
  { id: "dark", label: "Oscuro", icon: "moon" },
  { id: "system", label: "Sistema", icon: "half" },
];

export function DeskTheme({ customize }: { customize: () => void }) {
  const { theme, setTheme } = useWorkspace();
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const choice = choices.find(item => item.id === theme)!;
  return <div className="desk-theme">
    <button ref={trigger} popoverTarget={id} className="desk-theme-trigger" aria-label={`Tema: ${choice.label}`}>
      <Icon name={choice.icon} /><span>Tema</span>
    </button>
    <div id={id} popover="auto" ref={popover} className="desk-theme-pop" role="group" aria-label="Apariencia">
      <strong>Apariencia</strong>
      <div className="desk-theme-options">{choices.map(item =>
        <button key={item.id} aria-pressed={theme === item.id} onClick={() => {
          setTheme(item.id);
          popover.current?.hidePopover();
          trigger.current?.focus();
        }}>
          <span className={`desk-sample sample-${item.id}`} aria-hidden="true" />{item.label}
        </button>)}</div>
      <button className="desk-customize" onClick={() => { popover.current?.hidePopover(); customize(); }}>
        Personalizar color de acento <Icon name="arrow" size={14} />
      </button>
    </div>
  </div>;
}
