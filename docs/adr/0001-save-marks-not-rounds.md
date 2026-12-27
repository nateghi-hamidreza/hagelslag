# Save marks, not rounds

The account stores one mark per word, when each filter's round started, and the settings. What is left, missed and learned, and how a round ended, are calculated from those. Saving the rounds themselves meant keeping several lists in agreement on every grade, and merging whole rounds by hand when two devices saved.

The order of the cards is calculated too, from a random seed saved with the deck, the round's start and the word. Without the seed, every learner would get the same first round.

## Considered Options

- **Save each round's lists**, as before: one device's round replaces the other's, and the lists need repair after a merge.
- **Save only the last grade of each word**: simpler, but a late miss from an offline device would erase a word learned on another. A mark therefore holds learned and missed separately, and learned wins.
- **Order events by clock time**: device clocks disagree, so marks and rounds use a counter, one higher than the highest number already saved.

## Consequences

- Counters from two offline devices can overlap, so a missed word may come back one round early or late.
- Words learned on an offline device return as learned if they were forgotten elsewhere in the meantime.
