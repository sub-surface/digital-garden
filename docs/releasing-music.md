# Releasing music: a first-timer's guide

For putting out a record on SoundCloud and Bandcamp, then Spotify, YouTube Music,
Apple Music and the rest through SoundCloud's distribution. Written 2026-12-25;
prices and rules change, so check the linked page before paying for anything.
Points marked † are general practice rather than something looked up.

This repo is public: no unreleased titles, dates or sleeves in here.

## The short version

1. Check every sample first. It decides which tracks can go to Spotify at all.
2. Pick a Friday at least five weeks away.
3. Take the SoundCloud plan that fits (probably Artist Pro), upload the masters
   to distribution, and leave **YouTube Content ID off** if you used any loops or
   samples that other people can also use.
4. Pitch one track to Spotify's editors at least a week before.
5. On the day: Bandcamp, SoundCloud and `music.subsurfaces.net` together.

## Samples

The step most likely to stop a sample-based record.

- SoundCloud [won't distribute tracks with uncleared samples][daw]. Clearing one
  usually takes [two permissions][reject]: the composition and the recording.
- Breaks, game audio and film dialogue all count. A sample pack's licence has to
  [cover distribution by name][reject].
- **Content ID** claims every video on YouTube that contains your audio. With a
  loop anyone can license, it would claim other people's music too, so SoundCloud
  asks you to [leave it (and TikTok and Meta) off][drm] for those tracks.
- The matching is automatic and sometimes flags original work. You can dispute
  it with [project files][reject], so keep the Ableton sets.
- If a track can't be cleared, replay or resynthesise the part, or leave that
  track out of distribution. Putting it only on Bandcamp or SoundCloud makes a
  rejection less likely; it doesn't clear the sample.

## What it costs

| | |
|---|---|
| SoundCloud Artist | [$39 a year][plans]: 2 distributed tracks a month |
| SoundCloud Artist Pro | [$99 a year][plans]: unlimited, plus scheduled releases and splits |
| Royalties from distribution | [100% yours][plans] on both |
| Bandcamp | Free; it keeps [15% of digital, 10% of merch][fair], and payment fees are separate |
| Spotify | Pays a recording only after [1,000 streams in 12 months][spot1k] |

An EP of more than two tracks points to Artist Pro. Before relying on one year of
it, read SoundCloud's page on [what happens when you cancel][cancel]: some
distributors take releases down†, and I couldn't confirm what SoundCloud does.

Bandcamp is where a small audience pays most: one £5 sale is worth more than a
thousand streams†. Lead with it, and treat Spotify as a way to be found.

## Timetable

| When | What |
|---|---|
| 6 weeks before | Masters and artwork done; samples settled; every title spelled one way |
| 5 weeks | Submit to SoundCloud distribution. It advises [at least 4 weeks][best], [4–6 for a first release][first] |
| 4 weeks | Claim Spotify for Artists and Apple Music for Artists once the release appears† |
| 2–3 weeks | [Pitch one track][pitch] to Spotify. At least 7 days before also puts it in followers' Release Radar |
| 1 week | Bandcamp page finished and private; check every link |
| The day | Everything public. Post one track, not all of them |
| After | The next Bandcamp Friday, when Bandcamp waives its cut, is a second reason to post |

Bandcamp Fridays in 2027 are [reported][bcf] as 5 February, 5 March, 7 May,
6 August, 3 September, 1 October, 5 November and 3 December.

Bandcamp itself suggests that [newer artists skip the pre-order][pre].

## Files

- **Masters:** 24-bit WAV at the project's sample rate, true peak no higher than
  -1 dB†. Bandcamp takes [lossless files only][bcfaq].
- **Artwork:** [3000 × 3000][art], square, JPEG or PNG, no web addresses or
  logos you don't own.
- **ISRC:** a code for each recording. Note the ones the distributor gives you and
  use the same ones on Bandcamp, so plays are counted together†.
- **One distributor** per release. Two will collide†.

## Money you'd otherwise miss (UK)

If you write, produce and own the recordings, you are three different people to
the royalty societies. **PRS for Music** pays the [songwriter][ppl]; **PPL** pays
the performer and the owner of the recording, and [is free to join][ppl]. Join PPL
as both, because [people often register only as performers][ppl2].

## On this site

- `npm run sync:music -- --add=master.wav --title="…" --cover=sleeve.png --year=2027`
  adds a track from the master instead of SoundCloud's compressed copy.
- `public/music.json` and the audio bucket are public, so run it on the day.
- The timed release page is step 4 in [music-overhaul.md](music-overhaul.md).

[plans]: https://soundcloud.com/getstarted/pricing/
[daw]: https://help.soundcloud.com/hc/en-us/articles/22353035482523-DAW-AI-Integrations
[reject]: https://help.soundcloud.com/hc/en-us/articles/48881707977627-Distribution-Rejections-How-to-Resolve-Them
[drm]: https://help.soundcloud.com/hc/en-us/articles/32756347993243-Digital-Rights-Management-DRM-and-Content-ID-FAQs
[best]: https://help.soundcloud.com/hc/en-us/articles/360051802133-Distribution-Best-Practices
[first]: https://help.soundcloud.com/hc/en-us/articles/50322856448539-Your-first-release-What-to-expect
[cancel]: https://help.soundcloud.com/hc/en-us/articles/49458260422043
[art]: https://help.soundcloud.com/hc/en-us/articles/40259650089243-Artwork-Guidelines-for-Digital-Distribution
[fair]: https://bandcamp.com/fair_trade_music_policy
[pre]: https://get.bandcamp.help/en/articles/15263066-how-do-i-set-up-a-pre-order
[bcfaq]: https://www.soundguys.com/bandcamp-review-46252
[bcf]: https://noisedition.com/stories/bandcamp-friday-2027-dates/
[pitch]: https://support.spotify.com/ie/artists/article/pitching-music-and-videos-to-playlist-editors/
[spot1k]: https://support.spotify.com/ie/artists/article/track-monetization-eligibility/
[ppl]: https://www.ppluk.com/royalties/getting-started-with-royalties/
[ppl2]: https://www.udmusic.org/blog/featured/the-long-read-who-are-ppl-how-do-i-get-paid/
