# re:Invent 2026 expo floor map

An interactive map of the AWS re:Invent 2026 Level 2 Expo. Search booths, plan
which ones to visit, mark them visited, flag follow-ups, keep notes, and export
everything to a file.

**Vibe coded by Ekko and Claude.**

Unofficial and not affiliated with AWS. Free to use, not for sale or profit.
Built from the Level 2 Expo floor plan as published on November 26, 2026.
Booths can still move, so check the AWS Events app. May contain errors or
incorrect tags. Feedback for improvements is welcome: please open an issue.

## Open it

Open `index.html` in a browser, or publish the repository with GitHub Pages
(Settings, Pages, deploy from the `main` branch, root folder) and open the URL
it gives you. When served from a website, the map keeps a copy for offline use after the
first visit.

## How to use the map

**Getting around**

- Drag to move, pinch or scroll to zoom. **Fit** shows the whole floor again.
- Type in the search box to find a booth by company name, booth number or
  topic (for example `kubernetes` or `backup`). Matching booths are outlined
  on the map.
- **List** opens every booth in alphabetical order. Tap one to jump to it.

**Marking booths**

- **Tap** a booth to open its details: name, booth number, field and tags.
- **Double-tap** a booth to add it to **To visit** (amber, ★).
- **Double-tap it again** to mark it **Visited** (green, ✓).
- Double-tapping a visited booth does nothing, so a stray tap can't undo a
  visit. To change or clear a mark, use the buttons in the booth's details.
- **Follow up** in the details flags a booth to come back to (purple, ⚑).
- The notes box in the details holds up to 1,000 characters per booth.
- **Edit name** lets you correct a booth's name if the sign says otherwise.

**Filters and colours**

- The **To visit**, **Visited** and **Follow up** chips dim everything else.
- **Colour by field** tints each booth by its field (Security, AI, Data and so
  on). A second row of chips then switches each field on or off.
- Tap a tag in a booth's details to highlight every booth with that tag.

**Menu: notes and backup**

- **Export my notes** saves `reinvent-2026-notes.json`: every booth you
  marked, with its field, tags, visit time, follow-up flag and your notes.
- **Copy notes** puts the same data on the clipboard.
- **Restore from a file** loads an export back in and merges it with what is
  already there. Use it to move your marks to another device.
- **Clear all marks** removes every mark, note and renamed booth. It asks for
  a second tap first.

Marks and notes are saved in the browser on each device and are not shared
between devices, so export now and then as a backup.

## Change it

The map is one generated file, `index.html`. Edit the source files below and
rebuild; don't edit `index.html` by hand.

| File | What it holds |
| --- | --- |
| `data/tags.txt` | One line per company: `Name|Field|tag;tag`. Edit this to fix or add tags. |
| `data/booths.json` | Booth numbers, names, types and outlines, one booth per line. |
| `data/landmarks.json` | Labels such as the entrance and walkways. |
| `data/floor.webp` | The hall drawing underneath the booths. |
| `src/index.html` | The page structure. |
| `src/styles.css` | Colours, fonts and layout, in numbered sections. |
| `src/app.js` | Behaviour, in numbered sections listed at the top of the file. |
| `build.py` | Puts all of the above into `index.html`. |
| `sw.js` | Keeps a copy of the map for offline use. |

```
python3 build.py
```

Field colours are set in `FIELD_COLOURS` at the top of `src/app.js`. A new
field name in `data/tags.txt` needs an entry there to get its own colour.

## Update the floor plan

`tools/` holds the two scripts used to read the booths out of the Map Your
Show floor plan PDF. They are rough: the PDF path and image offsets are written
into them, and they need `pdfplumber` and `Pillow`. A new export of the PDF may
need those values adjusted.
