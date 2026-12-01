// Single source of truth for colors used outside CSS (Google Maps overlays,
// inline SVG markers, info windows). Mirrors the tokens in index.css.

export const COLORS = {
  // Ink ramp (navy)
  ink: "#2B2D42",
  inkSecondary: "#5A5C70",
  inkMuted: "#7A7C8E",
  hairline: "rgba(43, 45, 66, 0.10)",

  // Paper ramp (cream)
  paper: "#F7F1E6",
  paperRaised: "#EFE7D8",
  surface: "#FFFFFF",

  // Route board orange
  accent: "#FF9F1C",
  accentStrong: "#E07A00",
  accentInk: "#A85A00", // orange used as text on light surfaces
  accentSoft: "#FFD8A8",

  // Semantics, toned to sit inside the palette
  positive: "#1F8A5B",
  negative: "#C8372D",
};

export const FONT_STACK = "'Outfit', system-ui, -apple-system, 'Segoe UI', sans-serif";
export const MONO_STACK = "'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace";

// Shared markup for Google Maps info windows so every popup reads the same.
export function infoWindowHtml({ title, lines = [], meta }) {
  const body = lines
    .map((l) => `<div style="margin-top:2px;color:${COLORS.inkSecondary}">${l}</div>`)
    .join("");
  const metaHtml = meta
    ? `<div style="margin-top:6px;font-family:${MONO_STACK};font-size:11px;color:${COLORS.inkMuted}">${meta}</div>`
    : "";
  return `
    <div style="font-family:${FONT_STACK};font-size:13px;line-height:18px;color:${COLORS.ink};padding:4px 6px;min-width:160px">
      <div style="font-weight:500;font-size:14px">${title}</div>
      ${body}
      ${metaHtml}
    </div>
  `;
}
