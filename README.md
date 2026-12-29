# Chords

**▶ Web: https://yagoestudios.github.io/chords-pwa/**

Chord progression → PDF lead sheet, MIDI and playback. Installable web app (PWA): everything runs in the browser, works offline, no dependencies and no backend.

JavaScript port of [chords-pdf-midi](https://github.com/yagoEstudios/chords-pdf-midi); the `.txt` format is the same, plus endings.

<img src="docs/desktop.png" alt="The app on a computer, playing Autumn Leaves" height="350"> <img src="docs/phone.png" alt="The app on a phone" height="350">

## Example

```
tune="Fujita"
artist="Lewis"
key=C
sig=4/4
bpm=200

= x2
Cmaj7 Bm7b5_E7 Am7 Gm7_C7
Fmaj7 Em7b5_A7 Dm7 Fm_F/G
```

![Rendered chart of the example](docs/fujita.png)

## Endings

`= 1.`, `= 2.`… after a section are its endings. `xN` is the number of passes (default: one per ending).

```
= A x2
Cmaj7 Am7 Dm7 G7
= 1.
Em7 A7 Dm7 G7
= 2.
Dm7 G7 Cmaj7 %
```

![Rendered chart: section A with first and second endings](docs/endings.png)

An extra ending (`x2` with `= 3.`) is drawn but not played. A plain `=` line ends the last ending without starting a named section. D.C./D.S. jumps are not supported: they are ignored when importing.

## Song library

"Select song" lists the files in `songs/`. To add one, put its `.txt` there and commit: a git hook
updates `songs/index.json`. Enable the hook once per clone (needs Node): `git config core.hooksPath .githooks`.

## Run locally

```bash
python -m http.server 8000
```

Open http://localhost:8000 (opening `index.html` directly does not work: ES modules need a server).

## Files

- `js/core.js`: parsing (`.txt`, Real links, MusicXML), transposition, degrees, voicings, MIDI
- `js/draw.js`: lead sheet drawing, shared by the PDF and the on-screen preview
- `js/player.js`: Web Audio playback
- `js/sounds.js`: synthesized instruments
- `js/data.js`: hand-drawn symbols, font widths and chord table
- `fonts/`: Londrina Solid, Alegreya Sans and Courier Prime (SIL Open Font License)
  - `hand-pdf.z`: Londrina Light subset (renamed, deflated TrueType) embedded in the PDF when "Aa" (hand-cut letters) is on
- `sw.js`: offline support (add new files to its list)
