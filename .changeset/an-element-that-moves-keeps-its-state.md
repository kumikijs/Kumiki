---
"@kumikijs/runtime": minor
---

An element made with `defineKumikiElement` keeps its app when it is moved in the page, and disposing an app runs its `app.stop` reducers.

An element put elsewhere in the task that takes it out, as a framework does with a list it reorders,
used to start over with new slots. It now goes on, with `moveBefore` as well, and one that stays out
is disposed when that task is over instead of at once. `app.stop` used to run only as the page
closed; it now also runs as the first step of `dispose`, but not a second time for a page that is
closing and has changed no slot since.

While its element is out, an app does not follow Back and Forward or the other events of the page,
until it is put back. The one app several elements of a tag share goes on while any of them, or a
`mount`, shows it, where an element put in for the last one used to start it over. Apps on one page
give the document its title back in whatever order they are disposed.
