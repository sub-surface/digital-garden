# The m0rvidd overhaul: player and music room

Proposal, 2026-12-23. Nothing here is built. It covers the player (dock, phone,
floating, pop-out) and `music.subsurfaces.net`, using the new m0rvidd identity.
This repo is public, so unreleased titles, track lists and sleeve art stay out
of this file and out of git until release day (see "Releasing something").

## In short

1. **Replace the record's face.** Three new ones: *Score*, *Pressing*, *Disc*.
2. **Give the music room a front door.** It is a popup with a turntable in it
   today. Make it the place to send someone: a shelf, a page per track, a page
   per release, each with its own link and share card.
3. **Measure each track once**, when it is synced: tempo, beat positions,
   loudness, three frequency bands. The best features below all need this.
4. **Build a release page that can wait**, so a record can go up on the day
   without its details sitting in a public repo beforehand.

## What is there now

- `public/music.json`: 40 tracks, one flat list, newest first. No releases.
- One player component (`MusicPlayer.tsx`) in four places: dock tab, floating,
  phone, Picture-in-Picture; the room (`MusicShell.tsx`) is the same component
  full-window with a link home.
- It is already good as an instrument: scratching, coasting stop, pitch fader,
  33/45, filters, reverb, dust, needle drop, crossfade, queue. Keep all of it.
- **The record is a grey smudge.** Its rings are the track's loudness, 240
  slices of it. Mastered music hardly varies: the middle 80% of *Eden* sits
  between 0.69 and 0.92 of its peak, so every ring gets nearly the same grey, on
  lines under a pixel wide.
- **Audio is encoded twice.** `sync:music` downloads SoundCloud's compressed
  copy, then makes an MP3 of about 5 MB from it. Fine for sketches, not for a
  release.
- Four track notes in `content/Music/` (Aokigahara, CamsChords, hello, Reloading)
  and the homepage's "Hello!" name tracks the library doesn't have, so their play
  links lead nowhere (`npm test` lists them).

## Identity

From the brand kit in the `m0rvidd` project. Copy the SVGs from its
`brand/logo/`; never redraw the mark.

| | Use |
|---|---|
| Black `#0B0B0C`, bone `#E9E6DF` | Ground and text in the room. Bone on black by default; black on bone for the light theme |
| Signal `#D00A04` | One accent: the needle, the played part, the current track |
| Violet `#8F6FE0`, mint `#93E6DC` | Pressings and per-release colour only |
| Archivo Expanded | Track and release titles |
| Michroma | Sleeves and discs only |
| IBM Plex Mono | Times, tempos, catalogue lines (already on the site) |

The ringed mark is for the room's header, favicon and share cards; the **bare**
mark goes on record labels, since a label is already a circle. Two fonts to
self-host, Latin subset only, loaded only by the room and the open player.

**In the garden's dock the player stays a guest:** the garden's fonts and accent,
with the brand on the record itself. The full identity belongs to the room.

## The record

A working study of all four, drawn from a real track, exists as a private page
(link given to Leon). In order of preference:

**Score** (default for anything with a steady tempo). The song is wound into a
spiral in which one turn is a whole number of bars, so drums line up. Kicks and
snares become spokes, a break becomes a repeating pattern, and a drop-out is a dark
band you can see coming. The low end is drawn in the release's colour, hats and
snares in bone. It answers the same wish as the current rings (the record shows
the song) with something that can be read.

- One bar per turn at 161 BPM is 40 rpm: jungle tempos sit between the two real
  turntable speeds. Four bars per turn reads best at dock size, one bar at full
  window. Whichever is chosen, the scratch must use the same figure for how far
  a hand movement goes (`MusicPlayer.tsx` assumes 33⅓ today).
- Drawn once per track to a canvas, then turned by CSS as now. The unplayed part
  can sit at half brightness and light up behind the needle.

**Pressing** (fallback, needs no analysis). Coloured vinyl. What sells a record
is that the light stays still while the disc turns: a fixed CSS conic gradient
over a spinning layer, plus fine grooves and dark gaps where the arrangement
thins out. Colour from the cover, or set per release.

**Disc** (for releases). The brand sheet's CD: the mark in black on silver, the
rainbow fixed. A CD reads from the centre outwards, so the needle is a small
laser moving out and "tap to seek" runs the other way. Suits the PS2 and
sample-CD side of the project better than vinyl does.

A track's face is chosen by its release, then by whether it has a tempo. A
`face` command in the prompt and a long press on the label override it.

## The player

- **Layout.** Record, title, one row of transport, then the deck. Today the deck
  strip competes with the transport; fold it behind one "deck" control and
  remember whether it was open.
- **The scrubber becomes the arrangement.** A strip of the three bands under the
  title, with section marks where the energy changes. Drag to seek; the current
  bar number sits at its end ("bar 65 of 183").
- **Crate instead of a list.** Sleeves you flick through, grouped by release then
  year, with a filter by tempo and key. The list stays for keyboards and phones.
- **Phone.** The record fills the width; swipe left or right for the next sleeve,
  up for the crate.
- **Beat-aware extras** (all need the analysis):
  - *Loop*: hold for one, two or four bars, always in time.
  - *Beat jump*: arrow keys move by four bars rather than five seconds.
  - *Mixed transitions*: the crossfade lines up the bars, and pitches the next
    track to match when it is within the fader's ±8%.
  - *Garden sync*: `state.pulse` comes from the known beat instead of being
    detected live, so backgrounds and glorp stop missing quiet kicks.
- **Even volume.** Measure loudness (LUFS) at sync and turn tracks down to match,
  never up.
- **Moments.** `music:Eden@1:32` works in notes since 2026-12-23. Add the
  same to the player: a "copy this moment" button, and marks on the scrubber for
  moments that notes in the garden cite, linking back to the paragraph.

## music.subsurfaces.net

| Address | What it is |
|---|---|
| `/` | The shelf: the latest release large, everything else as sleeves, the player along the bottom |
| `/<track>` | One track: record, liner notes, tempo, key, year, SoundCloud link, "mentioned in" from the garden. `?t=92` starts there |
| `/releases/<name>` | A release: sleeve front and back, both sides, credits, where to buy or stream |
| `/room` | Full window, no chrome: the record or one of the garden's backgrounds, for a second screen |

- The Worker already injects titles and `og:image` per route; extend it to these,
  with share cards drawn from the Score face (`scripts/og-system.ts` pattern).
- Music keeps playing between pages: they are views in one app, and the player
  sits outside them.
- The player's "its own window" button keeps working and opens `/<track>?t=…`.
- Installable, with lock-screen controls (Media Session is already wired).
- Lead the page with sound: one press on the big record plays the latest release.

## Releasing something

`public/music.json` and this repo are public, so a coming release must not be
committed early.

- New D1 tables `releases` and `release_tracks`, with `release_at`; audio and
  sleeves in the private `subsurfaces-media` bucket until then. The Worker
  answers 404 before the time for everyone but the owner, who sees a preview.
- Before the day: an optional page with the mark, a date and one clip.
- On the day: nothing to deploy; the time passes and the page is there.
- Audio from the master files, not from SoundCloud: Opus at about 160 kbps with an
  AAC copy for older Safari, plus an optional lossless download.
- Check sample rights before distributors or paid downloads.

## The analysis

A new step in `npm run sync:music` (local, ffmpeg plus a small script; the
prototype did one track in a few seconds):

| Field | Where | For |
|---|---|---|
| `bpm`, `firstBeat`, `key`, `lufs` | `music.json` | Score, loops, matching, even volume, filters |
| `bars/<slug>.bin` | R2 | Low, mid and high energy, 64 steps a bar: about 35 KB before compression for a four-and-a-half-minute track |

Tempo detection confuses 80 with 160, so the script prints what it found and a
value typed into `music.json` by hand always wins. Tracks without a steady tempo
get no `bpm` and use Pressing.

## Order of work

1. **Faces.** Pressing, then the analysis, then Score. Dock only. The biggest
   visible change for the least work.
2. **Player.** Arrangement scrubber, folded deck, even volume, copy a moment.
3. **The room.** Identity, shelf, track pages, share cards.
4. **Releases.** Tables, preview, timed page, Disc face, master-quality audio.
5. **Extras.** Loops, beat jumps, mixed transitions, crate, `/room`.

Each step ships on its own. If a date is set for the EP, do 1, 3 and 4 first.

## Open questions

1. Which face should be the default, and should listeners be able to change it?
   *Suggested: Score, and yes.*
2. Should the room be all m0rvidd, or m0rvidd inside subsurfaces?
   *Suggested: all m0rvidd, with a small link home.*
3. Are the 40 existing tracks a back catalogue on the same shelf as releases, or
   kept apart as sketches? *Suggested: apart, under "Sketches".*
4. Will the EP be sold (Bandcamp, distributor) or free here first? This decides
   whether the release page needs buy links, downloads or neither.
5. Is there a date to work towards?
6. For the four tracks with dead play links: put them back on SoundCloud,
   or remove the notes?
