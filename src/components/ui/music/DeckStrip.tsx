import { useState } from "react"
import { PITCH_RANGE, useMusic } from "./MusicContext"
import { HIGHPASS_RANGE, LOWPASS_RANGE, formatHz, freqFromSlider, sliderFromFreq } from "./musicEffects"
import styles from "./MusicPlayer.module.scss"

/**
 * The deck's own controls, one quiet line under the transport:
 * 33 / 45 · the pitch fader (±8%, double-click to zero) · fx · dust.
 * `fx` folds out three sliders: a high-pass and a low-pass to sweep (both
 * logarithmic, so every octave is the same travel) and a reverb send.
 * Every one of these is also a prompt command (`rpm`, `pitch`, `fx`, `dust`).
 */
export function DeckStrip() {
  const {
    pitch, setPitch, rpm, setRpm,
    highpassHz, setHighpassHz, lowpassHz, setLowpassHz,
    reverb, setReverb, crackle, setCrackle,
  } = useMusic()
  const [fxOpen, setFxOpen] = useState(false)
  const fxActive = highpassHz > HIGHPASS_RANGE[0] || lowpassHz < LOWPASS_RANGE[1] || reverb > 0
  const pct = pitch * 100

  return (
    <div className={styles.deck}>
      <div className={styles.deckRow}>
        <div className={styles.rpm} role="group" aria-label="Speed">
          {([33, 45] as const).map((r) => (
            <button
              key={r}
              className={styles.deckBtn}
              aria-pressed={rpm === r}
              onClick={() => setRpm(r)}
              title={r === 33 ? "33⅓ rpm" : "45 rpm (for LPs, entirely wrong)"}
            >
              {r}
            </button>
          ))}
        </div>
        <label className={styles.pitch} title="Pitch: ±8%, double-click to zero">
          <span className={styles.srOnly}>Pitch</span>
          <input
            type="range"
            min={-PITCH_RANGE * 100}
            max={PITCH_RANGE * 100}
            step={0.1}
            value={pct}
            onChange={(e) => {
              const v = parseFloat(e.target.value)
              setPitch((Math.abs(v) < 0.3 ? 0 : v) / 100)   // a detent at zero
            }}
            onDoubleClick={() => setPitch(0)}
            className={styles.deckSlider}
            data-centred=""
          />
          <output className={styles.deckValue}>{pct === 0 ? "±0" : `${pct > 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}`}</output>
        </label>
        <button
          className={styles.deckBtn}
          aria-expanded={fxOpen}
          data-lit={fxActive || undefined}
          onClick={() => setFxOpen(!fxOpen)}
          title="Filters and reverb"
        >
          fx
        </button>
        <button
          className={styles.deckBtn}
          aria-pressed={crackle}
          onClick={() => setCrackle(!crackle)}
          title="Dust: the sound of the record's surface"
        >
          dust
        </button>
      </div>

      {fxOpen && (
        <div className={styles.fx}>
          <FxSlider
            label="hp"
            value={sliderFromFreq(highpassHz, HIGHPASS_RANGE)}
            onChange={(x) => setHighpassHz(freqFromSlider(x, HIGHPASS_RANGE))}
            reset={() => setHighpassHz(HIGHPASS_RANGE[0])}
            readout={highpassHz <= HIGHPASS_RANGE[0] ? "off" : formatHz(highpassHz)}
            title="High-pass: thin it out from below"
          />
          <FxSlider
            label="lp"
            value={sliderFromFreq(lowpassHz, LOWPASS_RANGE)}
            onChange={(x) => setLowpassHz(freqFromSlider(x, LOWPASS_RANGE))}
            reset={() => setLowpassHz(LOWPASS_RANGE[1])}
            readout={lowpassHz >= LOWPASS_RANGE[1] ? "off" : formatHz(lowpassHz)}
            title="Low-pass: muffle it from above, as if through a wall"
          />
          <FxSlider
            label="verb"
            value={reverb}
            onChange={setReverb}
            reset={() => setReverb(0)}
            readout={reverb === 0 ? "off" : `${Math.round(reverb * 100)}`}
            title="Reverb: a bigger room"
          />
        </div>
      )}
    </div>
  )
}

function FxSlider({ label, value, onChange, reset, readout, title }: {
  label: string
  value: number
  onChange: (x: number) => void
  reset: () => void
  readout: string
  title: string
}) {
  return (
    <label className={styles.fxRow} title={`${title} (double-click to reset)`}>
      <span className={styles.fxLabel}>{label}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.005}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onDoubleClick={reset}
        className={styles.deckSlider}
      />
      <output className={styles.deckValue}>{readout}</output>
    </label>
  )
}
