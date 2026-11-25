export const liquidGlassCss = `
.liquid-glass-button:not(.liquid-glass-button--text) {
  border: 1px solid rgba(255,255,255,.58) !important;
  background-image: linear-gradient(145deg, rgba(255,255,255,.22), rgba(255,255,255,.04) 48%, rgba(68,58,53,.08)) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.16);
  backdrop-filter: blur(14px) saturate(1.16);
  box-shadow: 0 8px 22px rgba(37,37,37,.12), inset 0 1px 0 rgba(255,255,255,.46) !important;
  transition: transform 180ms cubic-bezier(.2,.75,.25,1), box-shadow 180ms ease, filter 180ms ease;
  transform-origin: center;
}
.liquid-glass-button--filled-light { background-color: rgba(68,58,53,.88) !important; }
.liquid-glass-button--filled-dark { background-color: rgba(197,180,157,.88) !important; }
.liquid-glass-button--outlined-light { background-color: rgba(255,255,255,.48) !important; }
.liquid-glass-button--outlined-dark { background-color: rgba(228,221,204,.12) !important; }
.liquid-glass-button--text { transition: transform 180ms cubic-bezier(.2,.75,.25,1); }
.liquid-glass-button:hover { transform: translateY(-1px); box-shadow: 0 11px 26px rgba(37,37,37,.16), inset 0 1px 0 rgba(255,255,255,.56) !important; }
.liquid-glass-button:active { transform: translateY(1px) scale(.985); filter: brightness(1.04); }
.liquid-glass-button:focus-visible, [aria-selected="true"]:focus-visible, [aria-pressed="true"]:focus-visible { outline: 2px solid #C5B49D; outline-offset: 2px; }
[aria-selected="true"], [aria-pressed="true"], [data-selected="true"] {
  -webkit-backdrop-filter: blur(12px) saturate(1.14);
  backdrop-filter: blur(12px) saturate(1.14);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.48), 0 5px 16px rgba(37,37,37,.1);
}
@media (prefers-reduced-motion: reduce) {
  .liquid-glass-button, [aria-selected="true"], [aria-pressed="true"], [data-selected="true"] { transition: none !important; }
}
@media (forced-colors: active) {
  .liquid-glass-button, [aria-selected="true"], [aria-pressed="true"], [data-selected="true"] { backdrop-filter: none; -webkit-backdrop-filter: none; border-color: ButtonText !important; box-shadow: none !important; }
}
`;
