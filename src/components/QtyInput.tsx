import { useState } from "react";
import type { Unit } from "../lib/types";
import { BIG, type QtyState } from "../lib/qty";

export function QtyInput({ unit, value, onChange, label = "Cantidad comprada" }: {
  unit: Unit; value: QtyState; onChange: (v: QtyState) => void; label?: string;
}) {
  const [id] = useState(() => `qty-${Math.random().toString(36).slice(2)}`);
  if (unit === "unidad") {
    return (
      <label>{label} (unidades)
        <input type="text" inputMode="decimal" autoComplete="off" value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} />
      </label>
    );
  }
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="qtyrow">
        <input id={id} type="text" inputMode="decimal" autoComplete="off" value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} />
        <div className="seg" role="group" aria-label="Unidad">
          <button type="button" aria-pressed={value.big} onClick={() => onChange({ ...value, big: true })}>{BIG[unit]}</button>
          <button type="button" aria-pressed={!value.big} onClick={() => onChange({ ...value, big: false })}>{unit}</button>
        </div>
      </div>
    </div>
  );
}
