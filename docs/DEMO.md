# Demo script (under three minutes)

Use Chrome or Edge on a device with a working microphone and speech voices. Start with a clean database or press **Reset demo** and confirm. Profile changes are fictional demo switching, not sign-in.

| Time | Action | What judges should observe |
|---|---|---|
| 0:00–0:20 | Introduce Suresh’s scheduled turn and the three-step distinction: scheduled, released, received. | Demo data labels; schedule sequence Suresh → Ramesh → Mahesh. |
| 0:20–0:55 | As Suresh, tap the large microphone and say “माझं पाणी झालं, रमेशला पाणी सोडलं” or “Mera paani ho gaya, Ramesh ko paani chhod diya.” Say “हो” / “हाँ” after the read-back. | The app asks before saving. Then Suresh sees **Water released · receipt unconfirmed**. |
| 0:55–1:15 | Switch to Ramesh. Tap the incoming call banner, then microphone and say “नहीं, अभी तक पानी नहीं आया।” Confirm with “हाँ”. | Call transport is explicitly simulated. Negative receipt becomes **Not received**, never Received. |
| 1:15–1:40 | Switch to coordinator. | Both reports and their timestamps appear; the physical cause remains unknown. Escalation is available after the configured demo wait. |
| 1:40–2:05 | Switch back to Suresh and record whether flow is still moving using the separate flow report. | Flow report is not treated as receipt. Ramesh is asked again. |
| 2:05–2:40 | Switch to Ramesh, hear the retry prompt, state that water has arrived only if choosing to resolve the demo, and approve its read-back. | Receipt timestamp is added separately, Suresh is notified, and the unresolved escalation is resolved. |
| 2:40–3:00 | Show coordinator history and note speech/browser limitations. | Persistent audit trail, independent timestamps, and honest simulated-call label. |

If browser speech recognition is unavailable or microphone access is denied, use the explicitly labelled **transcript tester** to demonstrate backend intent handling; identify it as a debugging fallback rather than microphone input. The main farmer control remains the live microphone.
