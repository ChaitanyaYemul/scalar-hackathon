# Ideation: PaaniBaari

## Problem and users

Small-scale farmers who share an irrigation channel need to coordinate handovers while doing physical work. A scheduled time tells a farmer when their turn is allocated; it does not establish that the preceding farmer released water, or that water reached the receiving field. Lack of this distinction can lead to avoidable waiting, repeat calls, and disagreement about what happened. The initial fictional setting is a shared channel in Maharashtra.

## Product idea

PaaniBaari is a voice-first, two-sided handover record. The releasing farmer speaks a report, hears a read-back, and confirms it. The recipient receives an in-app simulated call, reports whether water arrived, hears that report read back, and explicitly approves it. Release and receipt timestamps remain independent. If delivery is negative, the system records it as Not Received, asks the releasing farmer whether water is still flowing, and keeps that report separate from recipient receipt. An unresolved report can be escalated to the coordinator.

## Differentiation

The prototype focuses on reconciliation between the two people at a handover. It does not infer physical arrival from a schedule or from the release report. It does not guess why delivery failed. Voice keeps the key action available without making a farmer navigate a register, while the text transcript and coordinator history keep events reviewable.

## Validation hypotheses

These are questions for a pilot, not measured findings:

- Can farmers comfortably report and confirm handovers by voice in Marathi, Hindi, and mixed speech while working?
- Does a separate release/receipt record reduce uncertainty or calls during channel handovers?
- Which event fields and escalation rules are trusted by farmers and coordinators?
- Can channel coordinators maintain a current, fair sequence without turning the product into a surveillance tool?

No farmer interviews, field trials, adoption, or impact measurements are claimed by this prototype.
