"""The thinking part of SpendWise.

Everything here is worked out from the user's own records with plain arithmetic, so every
number on screen can be explained. No AI service is involved.
"""
import calendar
import math
import re
from collections import Counter, defaultdict
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from statistics import median
from urllib.parse import urlencode

from django.db.models import Sum
from django.urls import reverse

from .models import Account, Budget, Category, RecurringTransaction, Transaction

ZERO = Decimal('0')
WINDOW = 30           # days of history used for the daily spending rate
HORIZON = 730         # how far ahead the forecast looks
SMALL = Decimal('2000')


def naira(value):
    value = Decimal(value)
    return f"{'−' if value < 0 else ''}₦{abs(value):,.0f}"


def total(queryset):
    return queryset.aggregate(t=Sum('amount'))['t'] or ZERO


# ── balances ──────────────────────────────────────────────────────────────────

def balances(user):
    """[(account, balance)] with one query for the movements."""
    moves = defaultdict(lambda: ZERO)
    rows = Transaction.objects.filter(user=user).values('account_id', 'type').annotate(t=Sum('amount'))
    for row in rows:
        moves[row['account_id']] += row['t'] if row['type'] == 'INCOME' else -row['t']
    return [(a, a.starting_balance + moves[a.pk]) for a in Account.objects.filter(user=user).order_by('pk')]


# ── scheduled money ───────────────────────────────────────────────────────────

def add_months(day, months, anchor=None):
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    month += 1
    return day.replace(year=year, month=month, day=min(anchor or day.day, calendar.monthrange(year, month)[1]))


def next_after(day, frequency, anchor=None):
    if frequency == 'WEEKLY':
        return day + timedelta(days=7)
    if frequency == 'BIWEEKLY':
        return day + timedelta(days=14)
    return add_months(day, 12 if frequency == 'YEARLY' else 1, anchor)


def due_dates(rule, start, end):
    """Dates this rule falls due from start to end. An overdue one counts once, today."""
    day, anchor, dates = rule.next_due_date, rule.next_due_date.day, []
    if day < start:
        dates.append(start)
        while day <= start:
            day = next_after(day, rule.frequency, anchor)
    while day <= end:
        dates.append(day)
        day = next_after(day, rule.frequency, anchor)
    return dates


# ── the forecast ──────────────────────────────────────────────────────────────

def daily_spend(user, today, rules=None):
    """Average spending per day, leaving out bills that are scheduled separately."""
    rules = list(RecurringTransaction.objects.filter(user=user)) if rules is None else rules
    scheduled = {(r.category_id, r.amount) for r in rules if r.type == 'EXPENSE'}
    spending = Transaction.objects.filter(user=user, type='EXPENSE', date__lte=today)
    first = spending.order_by('date').values_list('date', flat=True).first()
    if not first:
        return ZERO
    start = today - timedelta(days=WINDOW - 1)
    spent = sum((amount for category, amount in spending.filter(date__gte=start).values_list('category_id', 'amount')
                 if (category, amount) not in scheduled), ZERO)
    days = min(WINDOW, max(7, (today - first).days + 1))
    return spent / days


def forecast(user, today, extra=ZERO):
    """Walk forward one day at a time until the money runs out.

    `extra` is a purchase being considered today. Only income the user has scheduled is counted.
    """
    rules = list(RecurringTransaction.objects.filter(user=user).select_related('category'))
    balance = sum((b for _, b in balances(user)), ZERO) - extra
    burn = daily_spend(user, today, rules)
    end = today + timedelta(days=HORIZON)
    events = defaultdict(lambda: ZERO)
    for rule in rules:
        for day in due_dates(rule, today, end):
            events[day] += rule.amount if rule.type == 'INCOME' else -rule.amount
    line, broke, money = [], None, balance
    for n in range(HORIZON + 1):
        day = today + timedelta(days=n)
        money += events[day]
        if n:
            money -= burn
        if len(line) <= 60:
            line.append({'date': day, 'balance': money, 'event': events[day]})
        if money <= 0:
            broke = n
            break
    has_records = bool(rules) or balance != 0 or burn > 0
    return {
        'has_records': has_records, 'balance': balance, 'burn': burn, 'line': line,
        'days': broke, 'date': today + timedelta(days=broke) if broke is not None else None,
        'rules': rules,
    }


def mood(days):
    """Page colour and headline width for a number of days left. Mirrors static/js/sapa.js."""
    if days is None:
        days = 45
    t = min(1, max(0, days / 45))
    red, amber, lime = (255, 104, 72), (255, 201, 60), (201, 240, 107)
    a, b, k = (red, amber, t / 0.4) if t < 0.4 else (amber, lime, (t - 0.4) / 0.6)
    return {'colour': 'rgb(%d,%d,%d)' % tuple(round(x + (y - x) * k) for x, y in zip(a, b)), 'width': round(58 + 50 * t)}


# ── what SpendWise noticed ────────────────────────────────────────────────────

def _ledger(**query):
    return f"{reverse('transaction_list')}?{urlencode(query)}"


def noticed(user, today, limit=5):
    """Plain-language findings, most useful first. Each one links to its evidence."""
    found = []
    start, before = today - timedelta(days=WINDOW - 1), today - timedelta(days=2 * WINDOW - 1)
    rows = list(Transaction.objects.filter(user=user, type='EXPENSE', date__gte=before, date__lte=today)
                .values_list('amount', 'date', 'category__name', 'category_id', 'note', 'pk'))
    now = [r for r in rows if r[1] >= start]
    old = [r for r in rows if r[1] < start]
    spent = sum((r[0] for r in now), ZERO)
    since = {'type': 'EXPENSE', 'date_from': start.isoformat()}

    for account, balance in balances(user):
        if balance < 0:
            found.append((100, f"{account.name} is at {naira(balance)}",
                          'An account cannot really be below zero here, so some money you put in was not recorded.',
                          _ledger(account=account.pk)))

    for budget in budget_pace(user, today):
        if budget.finish and budget.finish > today:
            found.append((90, f"{budget.category.name} will finish its budget on {budget.finish:%-d %B}",
                          f"{naira(budget.spent)} of {naira(budget.limit)} is gone. Spend {naira(budget.safe_daily)} a day or less to reach month end.",
                          reverse('budget_list')))

    # Compare like with like only when both months are fully covered.
    first = Transaction.objects.filter(user=user).order_by('date').values_list('date', flat=True).first()
    if first and first <= before + timedelta(days=3):
        new_by, old_by = Counter(), Counter()
        for r in now:
            new_by[r[2]] += r[0]
        for r in old:
            old_by[r[2]] += r[0]
        jumps = [(new_by[n] - old_by[n], n) for n in new_by if n and old_by[n] and new_by[n] >= old_by[n] * Decimal('1.25')]
        if jumps:
            more, name = max(jumps)
            if more >= spent * Decimal('0.03'):
                percent = round(more * 100 / old_by[name])
                found.append((80, f"{name} is up {percent}%",
                              f"{naira(new_by[name])} in the last 30 days against {naira(old_by[name])} in the 30 before. That is {naira(more)} more.",
                              _ledger(q=name, **since)))

    small = [r for r in now if r[0] <= SMALL]
    small_sum = sum((r[0] for r in small), ZERO)
    if len(small) >= 8 and spent and small_sum >= spent * Decimal('0.08'):
        found.append((60, f"{len(small)} small payments cost you {naira(small_sum)}",
                      f"Each was {naira(SMALL)} or less, so none of them felt like spending. Together they are {round(small_sum * 100 / spent)}% of your month.",
                      _ledger(**since)))

    by_day = defaultdict(lambda: ZERO)
    for r in now:
        by_day[r[1]] += r[0]
    if len(by_day) >= 14:
        week = defaultdict(list)
        for n in range(WINDOW):
            d = start + timedelta(days=n)
            week[d.weekday()].append(by_day.get(d, ZERO))
        means = {k: sum(v) / len(v) for k, v in week.items()}
        top = max(means, key=means.get)
        rest = sum(v for k, v in means.items() if k != top) / 6
        if rest and means[top] >= rest * Decimal('1.5'):
            found.append((50, f"{calendar.day_name[top]} is your expensive day",
                          f"You spend about {naira(means[top])} then, against {naira(rest)} on other days.", reverse('reports')))

    groups = defaultdict(list)
    for r in rows:
        groups[r[3]].append(r)
    odd = []
    for items in groups.values():
        if len(items) >= 6:
            usual = median(r[0] for r in items)
            odd += [(r[0] / usual, usual, r) for r in items if r[1] >= start and r[0] >= usual * 3]
    if odd:
        _, usual, r = max(odd, key=lambda o: o[2][0])
        found.append((55, f"{naira(r[0])} on {r[1]:%-d %B} was not normal",
                      f"{r[4] or 'It'} cost far more than your usual {r[2] or 'uncategorised'} payment, about {naira(usual)}. Check it is right.",
                      _ledger(date_from=r[1].isoformat(), date_to=r[1].isoformat())))

    for bill in hidden_bills(user, today):
        found.append((70, f"{bill['name']} looks like a monthly bill",
                      f"You paid {naira(bill['amount'])} each time, {bill['times']} months running. Schedule it so the forecast knows.",
                      f"{reverse('recurring_create')}?{urlencode({'amount': bill['amount'], 'note': bill['name'], 'category': bill['category'] or '', 'account': bill['account'], 'next_due_date': bill['next'].isoformat()})}"))
    found.sort(key=lambda f: -f[0])
    return [{'title': t, 'detail': d, 'url': u} for _, t, d, u in found[:limit]]


def hidden_bills(user, today):
    """Same note and amount about a month apart, at least twice, and not scheduled yet."""
    known = {(r.category_id, r.amount) for r in RecurringTransaction.objects.filter(user=user)}
    seen = defaultdict(list)
    for t in Transaction.objects.filter(user=user, type='EXPENSE', date__gte=today - timedelta(days=130)).exclude(note='').order_by('date'):
        if (t.category_id, t.amount) not in known:
            seen[t.note.strip().lower()].append(t)
    bills = []
    for items in seen.values():
        if len({t.amount for t in items}) > 1:  # food bought at many prices is not a bill
            continue
        gaps = [(b.date - a.date).days for a, b in zip(items, items[1:])]
        if gaps and all(26 <= g <= 35 for g in gaps) and (today - items[-1].date).days <= 35:
            last = items[-1]
            bills.append({'name': last.note.strip(), 'amount': last.amount, 'times': len(items), 'category': last.category_id,
                          'account': last.account_id, 'next': max(today, add_months(last.date, 1))})
    return sorted(bills, key=lambda b: -b['amount'])[:2]


# ── budgets and goals ─────────────────────────────────────────────────────────

def budget_pace(user, today):
    """Budgets with what is spent, what is left, and the day each one finishes at this pace."""
    start = today.replace(day=1)
    last = calendar.monthrange(today.year, today.month)[1]
    after = start + timedelta(days=last)
    spent = dict(Transaction.objects.filter(user=user, type='EXPENSE', date__gte=start, date__lt=after)
                 .values('category_id').annotate(t=Sum('amount')).values_list('category_id', 't'))
    result = []
    for b in Budget.objects.filter(user=user).select_related('category').order_by('pk'):
        b.spent = spent.get(b.category_id, ZERO)
        b.left = max(b.limit - b.spent, ZERO)
        b.overage = max(b.spent - b.limit, ZERO)
        b.is_over_limit = b.spent > b.limit
        b.is_near_limit = not b.is_over_limit and b.spent >= b.limit * Decimal('0.8')
        b.usage_percent = min(int(b.spent * 100 / b.limit), 100)
        b.left_percent = 100 - b.usage_percent
        b.safe_daily = b.left / (last - today.day + 1)
        b.finish = None
        rate = b.spent / today.day
        if b.left and rate and today.day >= 5:
            day = today + timedelta(days=math.floor(b.left / rate))
            if day < start.replace(day=last):
                b.finish = day
        result.append(b)
    return result


def goal_plan(goal, balance, today):
    """What has to go in each week to reach a savings goal on time."""
    left = max(goal.target_amount - balance, ZERO)
    days = (goal.target_date - today).days
    return {
        'saved': balance, 'left': left, 'days': days,
        'percent': max(0, min(100, int(balance * 100 / goal.target_amount))) if goal.target_amount > 0 else 100,
        'weekly': left * 7 / days if left and days > 0 else ZERO,
    }


# ── "2k shawarma, 500 okada yesterday" ────────────────────────────────────────

AMOUNT = re.compile(r'(?<![\w.])(₦|n(?=\d)|ngn\s*)?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(k|m|thousand|million)?(?![\w%])', re.I)
SPLIT = re.compile(r'\s*(?:[\n;]+|,(?!\d{3}(?!\d))|\+|\band\b|\bthen\b|\bplus\b)\s*', re.I)
WEEKDAYS = {name.lower(): i for i, name in enumerate(calendar.day_name)}
DAY = re.compile(r'\b(?:on\s+|last\s+)?(today|yesterday|' + '|'.join(WEEKDAYS) + r'|(\d{1,2})\s+days?\s+ago)\b', re.I)
INCOME = re.compile(r'\b(salary|received|got\s+(?:paid|(?:₦|n)?\d[\w,.]*)|paid\s+me|sent\s+me|gave\s+me|refund(?:ed)?|allowance|sold|income|earned|stipend)\b', re.I)
FILLER = r'(?:i|we|got|received|just|bought|buy|paid|pay|spent|spend|on|for|of|the|a|an|to|from|at|in|with|my|some|was|is|cost|as)'
WORDS = {
    'food': 'food shawarma rice jollof beans amala eba fufu garri suya bread indomie noodles egg eggs chicken meat fish lunch dinner breakfast snack snacks drink drinks coke water juice pizza burger restaurant buka eatery ice-cream akara moimoi yam plantain dodo pepper soup',
    'groceries': 'groceries grocery market provisions foodstuff foodstuffs tomatoes onions supermarket',
    'transport': 'transport okada bike bus danfo keke napep taxi cab uber bolt indrive fuel petrol diesel fare train flight ticket park toll',
    'data': 'data airtime recharge mtn glo airtel 9mobile subscription wifi internet',
    'utilities': 'nepa phcn light electricity token gen generator gas bill',
    'rent': 'rent landlord house agent caution',
    'health': 'drugs drug medicine pharmacy hospital clinic doctor gym test',
    'entertainment': 'movie cinema netflix spotify showmax dstv gotv game games party club concert owambe football bet',
    'shopping': 'shoe shoes sneakers cloth clothes shirt trouser jeans bag phone charger earpiece asoebi perfume cream hair barber salon laundry',
    'salary': 'salary paid income stipend allowance', 'freelance': 'freelance client gig project', 'gift': 'gift gave sent dash',
}
FALLBACK = {'data': ['data', 'utilit'], 'groceries': ['grocer', 'food'], 'transport': ['transport'], 'rent': ['rent', 'hous'], 'gift': ['gift'], 'salary': ['salary']}
LOOKUP = {w: topic for topic, words in WORDS.items() for w in words.split()}


def _amount(match):
    number = Decimal(match[2].replace(',', '') + (match[3] or ''))
    unit = (match[4] or '').lower()
    if unit in ('k', 'thousand'):
        number *= 1000
    elif unit in ('m', 'million'):
        number *= 1000000
    return number


def _amounts(text):
    """Real amounts only: "2 shawarma for 3k" has a quantity (2) and one amount (3k)."""
    text = DAY.sub(lambda m: ' ' * len(m[0]), text)
    every = list(AMOUNT.finditer(text))
    money = [m for m in every if m[1] or m[4] or _amount(m) >= 50]
    return money or every[:1]


def _pieces(text):
    waiting = ''
    for part in SPLIT.split(text):
        if not part.strip():
            continue
        found = _amounts(part)
        if not found:
            waiting = f'{waiting} {part}'.strip()
            continue
        part_text, shift = (f'{waiting} {part}', len(waiting) + 1) if waiting else (part, 0)
        waiting = ''
        if len(found) == 1:
            yield part_text
            continue
        leading = not part[:found[0].start()].strip(' ₦')
        cuts = [m.start() + shift for m in found[1:]] if leading else [m.end() + shift for m in found[:-1]]
        for a, b in zip([0, *cuts], [*cuts, len(part_text)]):
            yield part_text[a:b]


def _when(text, today):
    m = DAY.search(text)
    if not m:
        return None
    word = m[1].lower()
    if word == 'today':
        return today
    if word == 'yesterday':
        return today - timedelta(days=1)
    if m[2]:
        return today - timedelta(days=int(m[2]))
    return today - timedelta(days=(today.weekday() - WEEKDAYS[word]) % 7 or 7)


class Reader:
    """Turns a typed sentence into transactions, learning categories from past notes."""

    def __init__(self, user, today):
        self.user, self.today = user, today
        self.categories = list(Category.objects.filter(user=user).order_by('pk'))
        self.accounts = list(Account.objects.filter(user=user).order_by('pk'))
        used, self.learned, by_account = Counter(), defaultdict(Counter), Counter()
        recent = Transaction.objects.filter(user=user).order_by('-date', '-pk').values_list('note', 'category_id', 'account_id', 'type')[:600]
        for note, category, account, kind in recent:
            if kind == 'EXPENSE':
                by_account[account] += 1
            if category:
                used[category] += 1
                for word in set(re.findall(r'[a-z]{3,}', (note or '').lower())):
                    self.learned[word][category] += 1
        self.used = used
        self.account = next((a for a in self.accounts if by_account and a.pk == by_account.most_common(1)[0][0]), self.accounts[0] if self.accounts else None)

    def category(self, note, kind):
        options = {c.pk: c for c in self.categories if c.type == kind}
        words = re.findall(r'[a-z0-9]+', note.lower())
        score = Counter()
        for word in words:
            for pk, n in self.learned.get(word, {}).items():
                if pk in options:
                    score[pk] += n
        if score:
            return options[score.most_common(1)[0][0]]
        for word in words:
            topic = LOOKUP.get(word) or LOOKUP.get(word.rstrip('s'))
            for stem in FALLBACK.get(topic, [topic] if topic else []) + [word if len(word) > 3 else '\0']:
                match = [c for c in options.values() if stem in c.name.lower()]
                if match:
                    return max(match, key=lambda c: (self.used[c.pk], -c.pk))
        return None

    def read(self, text):
        text = ' '.join(text[:500].replace('\n', ' ; ').split())
        days = DAY.findall(text)
        shared = _when(text, self.today) if len(days) == 1 else None
        items = []
        for piece in list(_pieces(text))[:20]:
            found = _amounts(piece)
            if not found:
                continue
            best = max(found, key=lambda m: (bool(m[1] or m[4]), _amount(m)))
            amount = _amount(best).quantize(Decimal('0.01'))
            if not 0 < amount < Decimal('10000000000'):
                continue
            kind = 'INCOME' if INCOME.search(piece) else 'EXPENSE'
            note = DAY.sub(' ', piece[:best.start()] + ' ' + piece[best.end():])
            account = self.account
            for a in self.accounts:
                hit = re.search(r'\b(?:from|with|in|into)\s+(?:my\s+)?' + re.escape(a.name), note, re.I)
                if hit:
                    account, note = a, note[:hit.start()] + note[hit.end():]
            words = note.replace('₦', ' ').strip(' ,.-:;')
            words = re.sub(rf'^(?:{FILLER}\s+)+', '', ' '.join(words.split()), flags=re.I)
            words = re.sub(rf'(?:\s+{FILLER})+$|^{FILLER}$', '', words, flags=re.I).strip(' ,.-:;')
            category = self.category(words or piece, kind)
            items.append({
                'amount': amount, 'type': kind, 'note': (words[:1].upper() + words[1:])[:200],
                'category': category, 'account': account, 'date': _when(piece, self.today) or shared or self.today,
            })
        return items


# ── reports ───────────────────────────────────────────────────────────────────

def month_report(user, first, today):
    """Everything the report and story pages say about one calendar month."""
    after, prev = add_months(first, 1), add_months(first, -1)
    last_day = min(today, after - timedelta(days=1))
    rows = list(Transaction.objects.filter(user=user, date__gte=first, date__lt=after)
                .values_list('amount', 'type', 'date', 'category__name', 'category__icon', 'note'))
    out = [r for r in rows if r[1] == 'EXPENSE']
    spent = sum((r[0] for r in out), ZERO)
    income = sum((r[0] for r in rows if r[1] == 'INCOME'), ZERO)

    # A month still running is compared with the same number of days last month.
    cut = after if last_day == after - timedelta(days=1) else first + timedelta(days=last_day.day)
    prev_end = first if cut == after else min(first, prev + timedelta(days=last_day.day))
    old = dict(Transaction.objects.filter(user=user, type='EXPENSE', date__gte=prev, date__lt=prev_end)
               .values('category__name').annotate(t=Sum('amount')).values_list('category__name', 't'))
    old_spent = sum(old.values(), ZERO)

    cats, icons, by_day, notes = Counter(), {}, defaultdict(lambda: ZERO), Counter()
    for amount, _, day, name, icon, note in out:
        cats[name or 'No category'] += amount
        icons[name or 'No category'] = icon or ''
        by_day[day] += amount
        if note:
            notes[note.strip()] += amount
    categories = [{'name': n, 'icon': icons[n], 'total': t, 'percent': round(t * 100 / spent) if spent else 0,
                   'width': float(t * 100 / max(cats.values())), 'change': t - old.get(n if n != 'No category' else None, ZERO),
                   'had_before': bool(old.get(n if n != 'No category' else None))} for n, t in cats.most_common()]
    top_day = max(by_day, key=by_day.get) if by_day else None
    peak = max(by_day.values()) if by_day else ZERO
    cells = [None] * first.weekday()
    for n in range((after - first).days):
        d = first + timedelta(days=n)
        cells.append({'date': d, 'total': by_day.get(d, ZERO), 'heat': round(float(by_day.get(d, ZERO) / peak), 2) if peak else 0, 'future': d > today})
    passed = max(1, (last_day - first).days + 1)
    small = [r[0] for r in out if r[0] <= SMALL]
    return {
        'first': first, 'prev': prev, 'next': after if after <= today else None, 'running': last_day < after - timedelta(days=1),
        'days': passed, 'spent': spent, 'income': income, 'kept': income - spent,
        'kept_rate': round((income - spent) * 100 / income) if income else None,
        'per_day': spent / passed, 'old_spent': old_spent,
        'change': round((spent - old_spent) * 100 / old_spent) if old_spent else None,
        'categories': categories, 'cells': cells, 'top_day': top_day, 'top_day_total': by_day[top_day] if top_day else ZERO,
        'quiet_days': sum(1 for n in range(passed) if not by_day.get(first + timedelta(days=n))),
        'notes': notes.most_common(5), 'small_count': len(small), 'small_total': sum(small, ZERO), 'count': len(out),
    }


def year_bars(user, today):
    """Money in and out for the last twelve months."""
    months = [add_months(today.replace(day=1), -n) for n in range(11, -1, -1)]
    totals = defaultdict(lambda: ZERO)
    for amount, kind, day in Transaction.objects.filter(user=user, date__gte=months[0], date__lte=today).values_list('amount', 'type', 'date'):
        totals[(day.year, day.month, kind)] += amount
    top = max(totals.values(), default=ZERO)
    bars = []
    for m in months:
        money_in, money_out = totals[(m.year, m.month, 'INCOME')], totals[(m.year, m.month, 'EXPENSE')]
        bars.append({'month': m, 'in': money_in, 'out': money_out,
                     'in_height': float(money_in * 100 / top) if top else 0, 'out_height': float(money_out * 100 / top) if top else 0})
    return bars


def to_amount(value):
    """A positive amount from user input, or None."""
    try:
        number = Decimal(str(value).replace(',', '').replace('₦', '').strip())
    except (InvalidOperation, ValueError):
        return None
    return number if number.is_finite() and 0 < number < Decimal('10000000000') else None
