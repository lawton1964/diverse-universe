# Backlog

Built and tested, but not live. Nothing here goes out until Chris says so.

## 1. Errand run (being tried out, 23 Dec 2026)

Branch `errand-run`. Hidden unless an account listed in `app_config.errand_users` opens the app once with `?lab=errands`. The server checks the account before anything shows.

- Name the shops, tap Plan my route: finds branches near you and picks the set with the least driving and parking
- Home as the last stop, saved places by most used, saved runs, swap a branch, always use a branch
- Needs `supabase/2026-12-23-shop-search.sql`, the `places` function and the secret `GOOGLE_PLACES_KEY`
- Stops at 4,500 lookups a month and 60 a day each. Google's free amount was 5,000 a month when checked

Before everyone gets it:

- [ ] Real trips in the car, including changing a stop and sending the new route
- [ ] Copy the privacy wording to the website
- [ ] Android app: location permission and the Google Play data safety answers

Known limits: distances are straight lines, not live traffic. Google Maps can't be stopped by the app.

## 2. New labels in shared lists (parked 22 Dec 2026)

App part is on `errand-run`. The page other people see is on `new-in-lists` in the website repo.

- "2 new" on the Shared button and the list's card, and a New group at the top of the list
- Hidden with Errand run for now (`erLab()` in `shAdded`)
- Can go live without Errand run, once it's split out
- Doesn't cover people who only get single tasks yet
