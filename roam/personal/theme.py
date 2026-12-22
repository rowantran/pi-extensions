"""Writes theme.css: Berkeley Mono everywhere, and Gruvbox over Pi Roam's dark palette. Run: python3 theme.py"""

STEPS = [10, 20, 25, 60, 80, 100, 140, 180, 200, 300, 400, 420, 460, 500, 520, 540, 560, 580, 600, 640, 680, 700, 740, 770, 800, 820, 860, 880, 900]
# Gruvbox's greys at the steps the dark theme uses for text, borders and surfaces (900 is the darkest).
GREYS = {10: "fbf1c7", 200: "d5c4a1", 300: "bdae93", 400: "928374", 500: "7c6f64", 600: "665c54", 700: "504945", 770: "45403d", 800: "3c3836", 880: "282828", 900: "1d2021"}
# Accents: Pi Roam's palette name -> Gruvbox's bright, normal and faded shades.
ACCENTS = {
    "cerulian-blue": ("83a598", "458588", "076678"),
    "calamine-blue": ("8ec07c", "689d6a", "427b58"),
    "coral-red": ("fb4934", "cc241d", "9d0006"),
    "turquoise-green": ("b8bb26", "98971a", "79740e"),
    "cream-yellow": ("fabd2f", "d79921", "b57614"),
    "amethyst-violet": ("d3869b", "b16286", "8f3f71"),
}
MONO = '"BerkeleyMono Nerd Font", "Berkeley Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace'


def rgb(value): return [int(value[i : i + 2], 16) for i in (0, 2, 4)]


def ramp(stops):
    keys = sorted(stops)
    for step in STEPS:
        low = max([k for k in keys if k <= step], default=keys[0])
        high = min([k for k in keys if k >= step], default=keys[-1])
        part = 0 if low == high else (step - low) / (high - low)
        yield step, "#" + "".join(f"{round(a + (b - a) * part):02x}" for a, b in zip(rgb(stops[low]), rgb(stops[high])))


lines = ["--primitive-color-white: #ebdbb2;", "--primitive-color-black: #1d2021;", "--primitive-color-graphite: #928374;"]
lines += [f"--primitive-color-graphite-{step}: {color};" for step, color in ramp(GREYS)]
for name, (bright, normal, faded) in ACCENTS.items():
    lines.append(f"--primitive-color-{name}: #{bright};")
    lines += [f"--primitive-color-{name}-{s}: {c};" for s, c in ramp({10: "fbf1c7", 300: bright, 500: normal, 640: faded, 900: "1d2021"})]


def block(selector, indent=""):
    return "\n".join([f"{indent}{selector} {{", *(f"{indent}\t{line}" for line in lines), f"{indent}}}"])


fonts = "\n".join(f"\t--primitive-font-family-{kind}: {MONO};" for kind in ("mono", "sans-serif", "serif"))
with open(__file__.replace("theme.py", "theme.css"), "w") as out:
    out.write(f"""/* Written by theme.py: change it there. :root is doubled to win over the brand's tokens whatever the load order. */
:root:root {{
{fonts}
}}

{block(':root:root[data-color-scheme="dark"]')}

@media (prefers-color-scheme: dark) {{
{block(':root:root:not([data-color-scheme="light"])', "	")}
}}
""")
