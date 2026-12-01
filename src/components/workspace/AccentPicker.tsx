import { effectiveAccent } from "../../lib/workspace";
import { useWorkspace } from "./WorkspaceContext";

const COLORS = { Lavanda: "#a89ccf", Azul: "#588cd4", Turquesa: "#40aeb9", Verde: "#63a57a", Coral: "#e0675a", Oro: "#d5a34e" };

export function AccentPicker() {
  const { ws, tone, update } = useWorkspace();
  const accent = effectiveAccent(ws, tone);
  return <>
    <div className="swatches" role="radiogroup" aria-label="Colores de acento">
      {Object.entries(COLORS).map(([label, value]) => (
        <button key={value} type="button" role="radio" aria-label={label} title={label} aria-checked={accent === value}
          className={`swatch ${accent === value ? "is-selected" : ""}`} style={{ backgroundColor: value }} onClick={() => update({ accent: value })} />
      ))}
    </div>
    <label className="field color-field">
      <span>O elegí cualquier color</span>
      <input type="color" value={accent} aria-label="Elegir un color de acento" onChange={(e) => update({ accent: e.target.value })} />
    </label>
  </>;
}
