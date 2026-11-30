import { identify, type Intent, stateLabel } from "./voice-intent.ts";

const cases: [string, Intent][] = [
  ["When is my turn?", "status"],
  ["माझी पाळी कधी आहे?", "status"],
  ["Mera paani ho gaya, ab Ramesh ki baari hai.", "release"],
  ["माझे पाणी झाले", "release"],
  ["पाणी आले", "received"],
  ["अजून पाणी आले नाही", "not_received"],
  ["अभी तक पानी नहीं आया", "not_received"],
  ["Paani nahi aaya", "not_received"],
  ["पानी अभी नहीं मिला", "not_received"],
  ["मला अजून पाणी मिळालं नाही", "not_received"],
  ["Has the water arrived?", "status"],
  ["Majhi paali kadhi aahe?", "status"],
  ["Pani sodla", "release"],
  ["Water hasn't arrived", "not_received"],
  ["Water has not arrived", "not_received"],
  ["Water has arrived", "received"],
  ["I don't know whether water arrived", "unknown"],
  ["हाँ", "yes"],
  ["नाही", "no"],
  ["No, I did not release water", "unknown"],
  ["पाणी अजून वाहत आहे", "flowing"],
  ["The water has stopped", "stopped"],
  ["previous handover", "history"],
  ["", "unknown"],
];

for (const [phrase, expected] of cases) {
  Deno.test(`${JSON.stringify(phrase)} → ${expected}`, () => {
    const actual = identify(phrase);
    if (actual !== expected) throw new Error(`Expected ${expected}, received ${actual}`);
  });
}

Deno.test("release and receipt have distinct localized states", () => {
  for (const locale of ["en", "hi", "mr"] as const) {
    if (stateLabel("HANDOVER_PENDING", locale) === stateLabel("RECEIVED_CONFIRMED", locale)) {
      throw new Error(`Missing distinction for ${locale}`);
    }
  }
});
