# SpendWise: when will sapa catch you?

Sapa is what Nigerians call being completely broke. SpendWise reads your own records and names the day it will reach you, then helps you push it back.

[![CI](https://github.com/peterafolabi-dev/spendwise/actions/workflows/ci.yml/badge.svg)](https://github.com/peterafolabi-dev/spendwise/actions/workflows/ci.yml)

**Live:** https://spendwise-topaz-nine.vercel.app. Press **Try the demo** for a private sample account, no sign-up needed.

## What it does

- **Names the date.** It walks forward one day at a time from your balance, taking away your usual spending and each scheduled bill on the day it is due.
- **Understands how you talk.** Type `2k shawarma, 500 okada yesterday and got 50k from client` and it becomes three records with amounts, dates and categories. It learns categories from your own past notes.
- **Can I buy it?** Type a price and see how many days closer sapa comes. The whole page changes colour with the answer.
- **Notices things.** Spending that jumped, small payments that add up, a payment that is not normal, a monthly bill you never scheduled, an account that cannot be right. Each one links to the records behind it.
- **Budgets that drain**, with the date each one finishes at your pace.
- **Your month as a story**, with a picture to share that shows percentages and never amounts.
- Bills you can mark as paid, goals with a weekly amount, bill splitting to WhatsApp, CSV and JSON in and out, and passkey sign-in.

## How it works

| Part | Where |
|---|---|
| Forecast, sentence reader, patterns, budgets, reports | `tracker/insight.py`. Plain arithmetic, no AI, so every number can be explained |
| Pages and actions | `tracker/views.py`, `templates/` |
| The pile of notes | `static/js/pile.js`, drawn on a canvas with no libraries |
| Behaviour | `static/js/app.js`, `story.js`, `sapa.js` |
| Money coach (optional) | Groq. It is sent the balance, this month's spending, what is left in budgets and the top category, never the list of transactions |

Django 6 on PostgreSQL. No front-end framework and no build step.

## Honest limits

- The forecast assumes you keep spending at your last 30 days' average. It is an estimate, not a promise.
- It is not connected to any bank. If you do not record something, it does not know.
- Records are stored on the server under your account. They are not end-to-end encrypted.
- Hiding amounts only blurs them on screen.

## Run it

```bash
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate && python manage.py createcachetable
python manage.py seed_demo      # demo / demo12345
python manage.py runserver
```

## Tests

```bash
python manage.py test
node --test static_tests/*.test.js
```

They cover the forecast (month ends, overdue bills, no double counting), the sentence reader, ownership of every record, double taps on a bill, undo, passkeys, imports and the demo.
