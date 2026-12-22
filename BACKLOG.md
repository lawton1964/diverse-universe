# Backlog

Built and tested, but not live. Nothing here goes out until Chris says so.

## 1. Errand run (parked 22 Dec 2026)

Branch `errand-run`.

- Places with their own lists, linked tasks and shared lists
- Saved runs: add, name, edit, delete, and change one while out
- Sort my stops: the AI finds roughly where places are, the app works out the order. Uses location once, or a typed suburb
- Opens the route in Google Maps, four stops at a time, then shows one stop at a time

Before it goes live:

- [ ] Get the score from "Run 20 trips" on the private draft page
- [ ] Park, change a stop, tap "Send new route to Maps" and check the car screen updates
- [ ] Try one real sort through the app's own AI
- [ ] Copy the new privacy wording to the website's privacy page
- [ ] Merge the latest `main`, bump the cache version in `sw.js`, re-run the tests

Later:

- [ ] Android app: add location permission and check the Google Play data safety answers

Known limit: Google Maps can't be changed or stopped by the app once a route is open.

## 2. New labels in shared lists (parked 22 Dec 2026)

App part is on `errand-run`. The page other people see is on `new-in-lists` in the website repo.

- "2 new" on the Shared button and the list's card, and a New group at the top of the list
- Can go live without Errand run, once it's split out
- Doesn't cover people who only get single tasks yet
