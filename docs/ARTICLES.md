# Articles

The articles at [varun.surf/articles](https://varun.surf/articles) are JSON files. Adding one takes
no code: an entry in the index and a file per language.

```
src/main/resources/articles/
├── index.json               # one entry per article: slug, dates, cover
├── en/<slug>.json           # the text, a file per language, the same name in each
├── pl/<slug>.json
├── ...
├── labels/<language>.json   # the copy around the articles (buttons, headings)
└── seasons.json             # the windy months of the spots on the season map
src/frontend/images/articles/  # pictures that are not spot photos
```

## Adding an article

1. Pick a slug, e.g. `best-kitesurfing-spots-in-greece`: lowercase letters, digits and hyphens. It is the
   address in every language, so do not change it once published.
2. Add an entry to `index.json`. The newest `published` date comes first on the list.

   ```json
   {
     "slug": "best-kitesurfing-spots-in-greece",
     "published": "2027-02-01",
     "updated": "2027-02-01",
     "image": "spots/805332.jpg"
   }
   ```
3. Write `en/<slug>.json` and translate it into the other languages. Block order, spots, pictures and links
   stay the same, only the wording changes.
4. Run `./gradlew test --tests '*Articles*'`. It fails on a missing language, an unknown spot, a missing
   picture, a dead link or a translation built differently from the English text.
5. Restart the application (the files are read at startup).

After changing a published article move `updated`: search engines read it from the page and the sitemap.

## The text file

```json
{
  "title": "The best kitesurfing spots in Greece",
  "description": "One or two sentences for the search results, about 160 characters.",
  "imageAlt": "What the cover shows",
  "blocks": [ ... ]
}
```

Texts take `**bold**`, `*emphasis*` and `[links](/spot/jastarnia)`. A link to another article is written without
a language (`/article/<slug>`) and leads to the reader's one. HTML is shown as text.

| Block | Fields | What it shows |
|-------|--------|---------------|
| `text` | `text` | A paragraph |
| `heading` | `text` | A section heading, also listed in the contents |
| `list` | `items`, `ordered` (optional) | A list |
| `tip` | `text` | A highlighted paragraph |
| `image` | `image`, `alt`, `caption` (optional) | A picture |
| `gallery` | `images`: a list of `image`, `alt`, `caption` | Pictures side by side |
| `video` | `video` (YouTube id), `text` (title) | A video, loaded when clicked |
| `spot` | `spot` (slug), `text`, `image` and `alt` (optional) | A spot: photo, your text, facts from `spot-info`, live wind and the coming days |
| `spot-3d` | `spot` (slug) | The 3D view of the spot page: terrain, water and the current wind. Desktop with WebGL 2 only, so put it next to the `spot` block rather than in place of it |
| `spots-wind` | `spots` (optional) | Live ranking: where it is windiest now, in 24 h, in 3 days |
| `spots-map` | `spots` (optional) | Map with the wind and a slider 72 hours ahead |
| `spots-table` | `spots` (optional) | Comparison table |
| `calculator` | | Kite size calculator |
| `season-map` | | World map of the average wind with a month slider and the spots of `seasons.json` |
| `season-table` | | The same spots as a calendar, readable without JavaScript |
| `faq` | `questions`: a list of `question`, `answer` | Questions, also published as structured data |

`spots` is a list of slugs. Without it a widget shows every spot that has a `spot` block in the article.

`seasons.json` has an entry per spot: its slug, rounded coordinates and `months`, a digit per month from January
(0 off season, 1 good, 2 high season). Keep it in line with the season in `spot-info`. The wind under the map is
`src/frontend/js/data/windClimate.json`: wind in knots averaged over 1991-2020, per month on a 2.5° grid
(`u` eastward, `v` northward, `speed`; rows from north to south), from the NCEP/NCAR Reanalysis long term means
published by [NOAA PSL](https://psl.noaa.gov/data/gridded/data.ncep.reanalysis.html).

Pictures are paths under `src/frontend/images`: `spots/500760.jpg` is a photo of a spot,
`articles/wind-window.jpg` a file you add to `src/frontend/images/articles/` (png, jpg, webp or svg).
Around 900 px wide is enough; covers are cropped to 900 × 420.

## What search engines and AI assistants get

- The whole text in the HTML, no JavaScript needed (`ArticleRenderer`). Only the live widgets are drawn in the browser.
- An address per language: `/article/<slug>` in English, `/pl/article/<slug>`, `/pt-br/article/<slug>` and so on,
  tied together with `hreflang` in the page and in `/sitemap.xml`.
- Structured data: `Article`, `BreadcrumbList`, `ItemList` of the spots and `FAQPage`.
- Markdown at `/llms/articles.md` and `/llms/articles/<slug>.md?language=pl`, linked from `/llms.txt`, and the MCP
  tools `list_articles` and `get_article`.

Writing that helps both: answer the title's question in the first paragraph, name the spots in it, and phrase the FAQ
the way people ask.
