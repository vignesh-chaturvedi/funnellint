# FunnelLint

FunnelLint helps developers catch changes that make a saved funnel miss a working signup.

## Visual language

The mark combines two narrowing event rows and a check. Use the
[original vector](docs/assets/mark.svg) for avatars and favicons. Keep a margin
of one row around the mark. The reversible event paths in the banner show
before and after. Always pair status colors with text.

| Role | Color |
| --- | --- |
| Ink and terminal | `#102d27` |
| Active check | `#bdff68` |
| Page | `#f8f9f3` |
| Regression on ink | `#ff987d` |
| Body | `#36554b` |

Use a compact system sans for headlines and a system monospace for event names,
CLI output and figures. Keep the interface navigable without color or motion.

## Voice

Use short statements. Name the event, show the observed difference, and tell
the reader what to check. Describe a rename as a possibility. Keep examples
synthetic and distinguish a UI success from an analytics result.
