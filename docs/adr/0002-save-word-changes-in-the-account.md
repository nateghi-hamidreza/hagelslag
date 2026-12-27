# Save word changes in the account, over the built-in list

Learners can add, edit and delete words, for themselves only. The built-in list stays in the app. The account's document, which already holds the marks, gets one entry for each word the learner added, edited or deleted, by word id. The words to practise are the built-in list with those entries laid over it.

An entry for an added or edited word is always written whole, so when two devices change the same word, the last to reach the account wins and their versions never mix.

## Considered Options

- **Copy the whole list into each account**: simple to edit, but corrections and new words in the app would never reach existing learners.
- **One shared list that learners edit**: needs an admin role, and one learner's change would affect everyone.
- **A separate document for the words**: leaves more room, but words and marks could then arrive or fail apart. One document keeps the saving, syncing and access rules as they are.

## Consequences

- A learner who edited a built-in word doesn't get later corrections to it, unless they restore the original.
- A deleted built-in word needs an entry saying so, since the app still ships it. An added word's entry is just removed.
- Built-in ids must stay stable for these entries too, not only for marks.
- Marks and words share the 1 MiB a document can hold: enough for thousands of words.
