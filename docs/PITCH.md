# PaaniBaari — pitch notes

## Problem

In shared irrigation, a time slot, a farmer’s report that water was released, and the next farmer’s confirmation that it arrived are different facts. When only the first farmer’s report is available, the next household may still be waiting without a shared record of the handover.

## Solution

PaaniBaari makes the handover a short voice exchange between both farmers. Each person confirms their own report. A failed delivery becomes an explicit unresolved status, captures the releasing farmer’s separate flow report, and can reach a channel coordinator. It does not make up arrival estimates or physical causes.

## Initial audience and market assumptions

The prototype targets small-scale farmers who share an irrigation channel, beginning with a Maharashtra use case. The addressable market is not estimated here: a credible estimate needs validated counts of relevant channels, participating farmers, coordinator structures, device access, and local governance arrangements. A proposed 500-farmer pilot is a hypothesis, not a committed scale or measured result.

## Pilot questions and success measures to validate

With farmer and coordinator consent, a small field pilot could test comprehension of release versus receipt, successful completion of both confirmations, speech recognition corrections, unresolved handover handling, and trust in the audit history. Any numeric impact target should be set with local partners after baseline measurement and consent; this prototype makes no impact claim.

## Dependencies and launch path

The demo needs a smartphone or computer browser with microphone access, suitable speech recognition and speech voices, and a channel coordinator willing to validate the sequence. It uses browser speech services for recognition, so language and connectivity are risks. A responsible next step is co-design and field validation with farmers and local irrigation bodies, followed by privacy, identity, reliability, and governance review before any operational deployment.
