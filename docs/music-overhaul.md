# The m0rvidd overhaul: player and music room

Proposal, 2026-12-23; decisions added 2026-12-25. **Built so far: the record's
three faces and the tempo they need.** The rest is a plan. It covers the player (dock, phone,
floating, pop-out) and `music.subsurfaces.net`, using the new m0rvidd identity.
This repo is public, so unreleased titles, track lists and sleeve art stay out
of this file and out of git until release day (see "Releasing something").

## In short

1. ~~**Replace the record's face.**~~ Done: *Score*, *Pressing*, *Disc*.
2. **Give the music room a front door.** It is a popup with a turntable in it
   today. Make it the place to send someone: a shelf, a page per track, a page
   per release, each with its own link and share card.
3. **Measure each track once**, when it is synced: tempo, beat positions,
   loudness, three frequency bands. The best features below all need this.
4. **Build a release page that can wait**, so a record can go up on the day
   without its details sitting in a public repo beforehand.

## What is there now

- `public/music.json`: 44 tracks, one flat list. No releases.
- One player component (`MusicPlayer.tsx`) in four places: dock tab, floating,
  phone, Picture-in-Picture; the room (`MusicShell.tsx`) is the same component
  full-window with a link home.
- It is already good as an instrument: scratching, coasting stop, pitch fader,
  33/45, filters, reverb, dust, needle drop, crossfade, queue. Keep all of it.
- **Audio is encoded twice.** `sync:music` downloads SoundCloud's compressed
  copy, then makes an MP3 of about 5 MB from it. Fine for sketches; a release
  should use `--add` with the master (`docs/music-workflow.md`).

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

## The record (built 2026-12-25)

Chosen in Settings (`\`, "Record"), with `record score|pressing|disc` in the
prompt, or under the record on `music.subsurfaces.net`. Code: `record.ts` (geometry
and drawing), `src/lib/grooves.ts` (reading the audio), `MusicPlayer.module.scss`
(the light).

- **Score** (default), in bone on black. One turn is four bars, so kicks and
  snares become spokes and a drop-out is a dark band you can see coming. The disc
  turns in time with the track, so each spoke meets the needle on its beat, and a
  seek or a scratch eases it back into step.
- **Pressing**, in black. Fine grooves under a light that stays still, with darker
  bands where the arrangement thins out.
- **Disc**: the ringed mark on silver, a fixed rainbow, a red laser moving out from
  the middle.

The bands are read in the browser when the platter decodes a track, so nothing
extra is stored: only `bpm` is in `music.json`. The hand still moves the record at
33⅓ whichever face is showing; at four bars a turn a scratch would be three times
too sensitive. The cover moved to the sleeve, because the label carries the mark.

Later: colour per release for Score and Pressing, and the played part brighter
than what is still to come.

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

**Decided:** the player comes first, then m0rvidd extras, and it is the general
home for music things on the web, including ones that don't exist yet. So the
player sits at `/` and never leaves; everything else is a page around it, and a new
toy is one more entry on the shelf, declared like a room (`src/rooms`).

| Address | What it is |
|---|---|
| `/` | The player, large, with the shelf under it: releases, then sketches, then the workbench |
| `/<track>` | One track: record, liner notes, tempo, key, year, SoundCloud link, "mentioned in" from the garden. `?t=92` starts there |
| `/releases/<name>` | A release: sleeve front and back, both sides, credits, where to buy or stream |
| `/bench` | The workbench: small music toys. First ones could be a break chopper fed by your own tracks, the Score as a printable poster of any track, and a tempo tapper |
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
- Distributors, samples, costs and dates: [releasing-music.md](releasing-music.md).

## The analysis

Built: `bpm`, measured by `npm run music:tempo` and by each sync. A value typed by
hand always wins. Still wanted, in the same step: `firstBeat` (loops and beat jumps
need to know where the bar starts), `lufs` (even volume) and `key` (crate filters).

## Order of work

1. ~~**Faces.**~~ Done.
2. **Player.** Arrangement scrubber, folded deck, even volume, copy a moment.
3. **The room.** Identity, shelf, track pages, share cards.
4. **Releases.** Tables, preview, timed page, links to Bandcamp and the rest.
5. **Extras.** Loops, beat jumps, mixed transitions, crate, `/room`.

Each step ships on its own. If a date is set for the EP, do 1, 3 and 4 first.

## Decided, and still open

Decided 2026-12-25: Score by default and listeners can change it; the room is
player first and a home for music things; the EP goes to SoundCloud and Bandcamp,
then to the streaming services through SoundCloud.

Open:

1. Do the 44 existing tracks sit on the same shelf as releases, or apart as
   sketches? *Suggested: apart.*
2. Is there a date? If so, steps 3 and 4 come before 2.
3. Will Bandcamp charge a fixed price or let people pay what they want?
   *Suggested: a minimum price, with the whole thing free to stream here.*
