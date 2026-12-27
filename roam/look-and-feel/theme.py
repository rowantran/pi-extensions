"""Writes theme.css from the CLI's Gruvbox themes, so Roam and the terminal share every color.

Run it after changing a theme: python3 theme.py
The rest of the look (sizes, which part gets which color) is look.css, written by hand.
"""

import json
from pathlib import Path

THEMES = Path.home() / ".pi/agent/themes"
STEPS = [10, 20, 25, 60, 80, 100, 140, 180, 200, 300, 400, 420, 460, 500, 520, 540, 560, 580, 600, 640, 680, 700, 740, 770, 800, 820, 860, 880, 900]
# Pi Roam's palettes, by the theme color each becomes.
ACCENTS = {
    "cerulian-blue": "blue",
    "calamine-blue": "aqua",
    "coral-red": "red",
    "turquoise-green": "green",
    "cream-yellow": "yellow",
    "amethyst-violet": "purple",
}
# Pi Roam's text tokens, by the theme's own names for the same thing.
TEXT = {
    "text-primary": "text",
    "text-secondary": "muted",
    "text-link": "mdLink",
    "text-code": "mdCodeBlock",
    "text-code-comment": "syntaxComment",
    "text-code-function": "syntaxFunction",
    "text-code-keyword": "syntaxKeyword",
    "text-code-number": "syntaxNumber",
    "text-code-punctuation": "syntaxPunctuation",
    "text-code-string": "syntaxString",
    "text-code-type": "syntaxType",
    "text-code-variable": "syntaxVariable",
}
# What look.css colors: --terminal-<name>.
TERMINAL = {
    "agent-bg": "customMessageBg",
    "user-bg": "userMessageBg",
    "tool": "toolTitle",
    "dim": "dim",
    "warning": "warning",
    "success": "success",
    "error": "error",
    "machine": "accent",
    "context": "thinkingHigh",
    "heading": "mdHeading",
    "code": "mdCode",
    "bullet": "mdListBullet",
    "quote": "mdQuote",
}


def mix(low, high, part):
    pairs = [(int(low[i : i + 2], 16), int(high[i : i + 2], 16)) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(a + (b - a) * part):02x}" for a, b in pairs)


def ramp(stops):
    keys = sorted(stops)
    for step in STEPS:
        low = max((k for k in keys if k <= step), default=keys[0])
        high = min((k for k in keys if k >= step), default=keys[-1])
        yield step, stops[low] if low == high else mix(stops[low], stops[high], (step - low) / (high - low))


def scheme(name):
    theme = json.loads((THEMES / f"gruvbox-{name}.json").read_text())
    v = theme["vars"]
    color = lambda key: v.get(theme["colors"][key], theme["colors"][key])
    if name == "dark":
        greys = {10: v["fg0"], 200: v["fg2"], 300: v["fg3"], 400: v["gray"], 500: v["bg4"], 600: v["bg3"], 700: v["bg2"], 800: v["bg1"], 880: v["bg0"], 900: v["bg0Hard"]}
        accent = lambda c: {10: v["fg0"], 300: c, 500: mix(c, v["bg0"], 0.3), 640: mix(c, v["bg0"], 0.5), 800: mix(c, v["bg0"], 0.8), 900: v["bg0Hard"]}
        white, black = v["fg1"], v["bg0Hard"]
    else:
        greys = {10: v["bg0"], 20: v["bg0Soft"], 60: v["bg1"], 100: v["bg2"], 300: v["bg4"], 500: v["gray"], 600: v["fg4"], 700: v["fg2"], 900: v["fg0"]}
        accent = lambda c: {10: v["bg0"], 60: mix(v["bg0"], c, 0.15), 300: mix(v["bg0"], c, 0.6), 500: c, 700: c, 900: v["fg0"]}
        white, black = v["bg0"], v["fg1"]
    lines = [f"--primitive-color-white: {white};", f"--primitive-color-black: {black};", f"--primitive-color-graphite: {v['gray']};"]
    lines += [f"--primitive-color-graphite-{step}: {c};" for step, c in ramp(greys)]
    for palette, key in ACCENTS.items():
        lines.append(f"--primitive-color-{palette}: {v[key]};")
        lines += [f"--primitive-color-{palette}-{step}: {c};" for step, c in ramp(accent(v[key]))]
    lines += [f"--semantic-color-{token}: {color(key)};" for token, key in TEXT.items()]
    lines += [f"--terminal-{part}: {color(key)};" for part, key in TERMINAL.items()]
    return lines


def block(selector, lines, indent=""):
    return "\n".join([f"{indent}{selector} {{", *(f"{indent}\t{line}" for line in lines), f"{indent}}}"])


light, dark = scheme("light"), scheme("dark")
# :root is doubled to win over the brand's tokens whatever the load order.
Path(__file__).with_name("theme.css").write_text(f"""/* Written by theme.py from ~/.pi/agent/themes: change it there. */
{block(":root:root", light)}

@media (prefers-color-scheme: dark) {{
{block(':root:root:not([data-color-scheme="light"])', dark, "	")}
}}

{block(':root:root[data-color-scheme="dark"]', dark)}
""")
