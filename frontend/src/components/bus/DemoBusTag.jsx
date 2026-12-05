import React from "react";
import { DEMO_BUS_EXPLANATION } from "@/lib/demoBus";

/** Small "Demo" label for a simulated bus, with the explanation on hover and for screen readers. */
export default function DemoBusTag({ label = "Demo" }) {
  return (
    <span className="ui-tag ui-tag--demo" title={DEMO_BUS_EXPLANATION}>
      {label}
      <span className="sr-only">: {DEMO_BUS_EXPLANATION}</span>
    </span>
  );
}
