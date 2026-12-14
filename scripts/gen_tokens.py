import json, sys
t = json.load(open(sys.argv[1]))
v = lambda n: '--' + n.replace('/', '-')
L = ["/* MECH Office tokens - generated from Figma 'MECH Design Factory' variables (Color: Light/Dark, Spacing, text styles).",
     "   Do not edit by hand. Re-export from Figma and regenerate. */", "", ":root, [data-theme='light'] {"]
for n, m in t["color"].items(): L.append(f"  {v(n)}: {m['Light']};")
L.append("")
for n, px in t["spacing"].items(): L.append(f"  {v(n)}: {px}px;")
L.append("")
L += ["  --font-grotesk: 'Space Grotesk', system-ui, sans-serif;",
      "  --font-body: 'Poppins', system-ui, sans-serif;",
      "  --font-mono: 'JetBrains Mono', ui-monospace, monospace;",
      "  --radius-none: 0px;", "  --radius-full: 9999px; /* toggle track only */",
      "  --duration-instant: 80ms;", "  --duration-fast: 150ms;", "  --duration-base: 200ms;", "  --duration-slow: 300ms;",
      "  --ease-default: cubic-bezier(0.4, 0, 0.2, 1);", "  --ease-out: cubic-bezier(0, 0, 0.2, 1);", "}", "",
      "[data-theme='dark'] {"]
for n, m in t["color"].items():
    if m["Dark"] != m["Light"]: L.append(f"  {v(n)}: {m['Dark']};")
L += ["}", "", "/* Text styles */"]
fam = {"Space Grotesk": "var(--font-grotesk)", "Poppins": "var(--font-body)", "JetBrains Mono": "var(--font-mono)"}
for row in t["typo"]:
    n, f, w, s, lh, ls = row.split("|")
    caps = "\n  text-transform: uppercase;" if n.endswith("caps") else ""
    L.append(f".t-{n.replace('/', '-')} {{\n  font-family: {fam[f]};\n  font-weight: {w};\n  font-size: {s}px;\n  line-height: {lh};\n  letter-spacing: {ls};{caps}\n}}")
print("\n".join(L))
