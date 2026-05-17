# Call Timing — "MERN Testing Calls" Agent

A plain-language explanation of how fast the agent responds, how long the
pauses are, when barge-in happens, and every situation handled during a call.

> Based on this agent's actual configuration (see screenshots / Agent Setup).

---

## 1. This agent's setup

| Part | What it uses | Speed character |
|---|---|---|
| **Ears (STT)** | Deepgram — `nova-3` (keywords: React, props, state, useEffect, Node.js, Express, SQLite, primary key, asynchronous, API) | Fast — sends live partial text + voice signals |
| **Brain (LLM)** | Google Gemini — `gemini-2.5-flash` (max tokens 80, temperature 0.2) | Medium — slower to start than Groq |
| **Voice (TTS)** | Cartesia — `sonic-2`, voice "Arushi", speed 0.85 | Fast — streams audio as it generates |
| **Engine** | Pipeline (Real conversation — STT + LLM + TTS) | — |

Notes on two settings:
- **Max tokens = 80** → the engine forces a minimum of 120, so each reply is
  capped at ~90 words. Good for speed; a very long question could be cut short.
- **Speed rate = 0.85** → the voice speaks slightly slower / clearer.
- **Buffer Size 200** → not used by the engine; changing it has no effect.

---

## 2. One back-and-forth — with real numbers

```
Candidate speaks  →  [Deepgram hears]  →  [wait]  →  [Gemini thinks]  →  [Cartesia speaks]  →  repeat
```

| Step | What happens | Time |
|---|---|---|
| 1 | Deepgram confirms the candidate stopped + sends the text | **0.3 – 0.8 sec** |
| 2 | Wait window — bridge pauses in case they say more | **1.2 – 3.0 sec** |
| 3 | Gemini reads the answer and starts the reply | **1.0 – 2.0 sec** |
| 4 | Cartesia speaks — first sound reaches the candidate | **0.2 – 0.5 sec** |

### Total gap: candidate stops → hears the agent

| Case | Time |
|---|---|
| Best (short clear answer like "yes") | **~3.0 sec** |
| Typical (normal answer) | **~4.0 – 4.5 sec** |
| Worst (slow internet / Gemini stalls + retry) | **~8 – 9 sec** |

**Gemini is the slowest link** (~1–2 sec to start). Switching the LLM to Groq
Llama would cut roughly **1–1.5 sec off every turn**.

---

## 3. The pauses — why the agent waits before replying

The agent waits a little after the candidate stops, so it doesn't cut them off.
How long depends on how the answer sounded:

| Candidate's answer sounded like… | Agent waits |
|---|---|
| Quick "yes" / "okay" / "I'm ready" | 0.35 – 0.9 sec |
| A full, finished sentence | 1.2 – 1.6 sec |
| Complete but short — might add more | 1.9 – 2.8 sec |
| Cut off / paused mid-thought | 2.6 – 3.0 sec |
| Ended on "and / to / because…" | 3.2 sec |

Deepgram safety net: if the candidate goes fully silent, Deepgram waits **2.0
sec** of silence to be 100% sure they're done.

---

## 4. Barge-in — when the candidate interrupts the agent

| Setting | How fast the agent stops | Feel |
|---|---|---|
| **Now (`MEDIABRIDGE_VAD_BARGE_IN` OFF)** | ~0.5 – 1.5 sec after the candidate starts | Agent talks over them a little |
| **If turned ON** | ~0.1 – 0.3 sec | Natural — stops to listen like a human |

Safety rules:
- First **180 ms** of agent audio → ignored (echo, not the candidate).
- First **1.5 sec** of each agent sentence → protected from false cut-offs.
- Candidate speaking within **1.5 sec** of the agent starting → treated as them
  *finishing their earlier answer*, not interrupting.
- A single stray word ("um") won't trigger a stop — needs **2+ words**.
- During the **welcome message** (~7–8 sec) the candidate **cannot interrupt**.

---

## 5. Silence — when nobody talks

| Situation | Agent does | Time |
|---|---|---|
| Candidate quiet after the welcome | Checks in: "Can you hear me?" | after 6 sec |
| Candidate goes silent mid-call | Hangs up automatically | after 20 sec |
| Candidate says "hold on / one minute" | Stays quiet, extends the limit | up to 120 sec |
| Call runs too long | Hard cut-off | 10 min |

---

## 6. Every situation handled during the call

| Candidate does… | Agent does… | Call ends? |
|---|---|---|
| Picks up, says "yes" | Asks for self-introduction | No |
| Gives a normal answer | "Got it" + next question | No |
| Pauses mid-sentence (~0.5 sec) | Waits, joins the two halves | No |
| Says "repeat / say again" | Repeats the same question (never gives the answer) | No |
| Says "I don't know" | "No problem" + moves on | No |
| Says "skip" (any number of times) | Acknowledges + asks next question | **No** (does not end on skips) |
| Interrupts the agent | Agent stops & listens | No |
| Speaks another language | "Please answer in English" | Ends after 2 reminders |
| Says "call me later / I'm busy" | Polite goodbye | Yes, ~3 sec after |
| Says "stop / not interested" | Polite thank-you | Yes, ~3 sec after |
| Goes silent | Waits, then hangs up | Yes, after 20 sec |
| Hangs up the phone | Detected at once | Yes |
| Answers all questions | Closing message | Yes |

---

## 7. Plain summary

> The agent listens with **Deepgram**, thinks with **Gemini**, speaks with
> **Cartesia**. When the candidate finishes, the agent waits **1–3 seconds** to
> be sure they're done, **Gemini takes 1–2 seconds to think**, so a reply is
> heard after about **4 seconds** on average. If the candidate interrupts, the
> agent stops in about **1 second** today (can be made near-instant by enabling
> fast barge-in). The call ends on its own if the candidate asks to stop, stays
> silent for 20 seconds, hangs up, or finishes all questions.

**Two ways to make this agent faster/smoother:**
1. Switch the LLM to Groq — saves ~1–1.5 sec per turn (Gemini is the slowest part).
2. Turn on fast barge-in (`MEDIABRIDGE_VAD_BARGE_IN=1`) — interruptions feel natural.
