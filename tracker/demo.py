"""A believable student's money, for people who want to look around first."""
import random
from datetime import timedelta
from decimal import Decimal as D

from django.contrib.auth.models import User
from django.utils import timezone
from django.utils.crypto import get_random_string

from .models import Account, Budget, Category, RecurringTransaction, SavingsGoal, Transaction

PREFIX = 'demo-'
LIFE = timedelta(hours=24)
DAILY = [
    ('Food & Dining', [('Mama Put', 1500, 2500), ('Shawarma', 2500, 3500), ('Indomie and egg', 1200, 1800), ('Jollof rice', 1800, 3000), ('Suya', 2000, 4000)], .85),
    ('Transportation', [('Okada', 300, 800), ('Keke', 200, 500), ('Bolt', 1800, 4200), ('Bus to town', 500, 1200)], .7),
    ('Entertainment', [('Cinema', 5000, 8000), ('Hangout', 6000, 14000), ('Football viewing', 500, 1500)], .1),
    ('Shopping', [('Barber', 1500, 2500), ('T-shirt', 6000, 9000), ('Toiletries', 3000, 6500)], .12),
]


def fill(user, seed=7):
    """Replace whatever the user has with two months of sample records."""
    rng, today = random.Random(seed), timezone.localdate()
    user.accounts.all().delete()
    bank = Account.objects.create(user=user, name='Bank', type='BANK', starting_balance=D(62000))
    cash = Account.objects.create(user=user, name='Cash', type='CASH', starting_balance=D(48000))
    saved = Account.objects.create(user=user, name='Savings', type='SAVINGS', starting_balance=D(45000))
    cat = {c.name: c for c in Category.objects.filter(user=user).order_by('-pk')}
    rows = []

    def add(ago, amount, note, name, account=bank, kind='EXPENSE'):
        if ago >= 0:
            rows.append(Transaction(user=user, account=account, amount=D(amount), type=kind, note=note, category=cat[name], date=today - timedelta(days=ago)))

    for ago in range(61, -1, -1):
        for name, things, chance in DAILY:
            if rng.random() < chance * (1.15 if ago < 30 else .9):
                note, low, high = rng.choice(things)
                add(ago, rng.randrange(low, high + 1, 100), note, name, cash if name == 'Transportation' and high < 1300 else bank)
        if (today - timedelta(days=ago)).weekday() == 5 and rng.random() < .8:
            add(ago, rng.randrange(7000, 15000, 500), 'Market foodstuff', 'Groceries')
    add(52, 160000, 'Allowance from home', 'Gifts', kind='INCOME')
    add(22, 160000, 'Allowance from home', 'Gifts', kind='INCOME')
    add(36, 45000, 'Logo for a client', 'Freelance', kind='INCOME')
    for ago in (57, 27):
        add(ago, 4400, 'Movie subscription', 'Entertainment')
    add(11, 18500, 'Phone screen repair', 'Shopping')
    Transaction.objects.bulk_create(rows)
    for note, amount, days, every, name in [('Data bundle', 5500, 3, 'MONTHLY', 'Utilities'), ('Hostel levy', 20000, 12, 'MONTHLY', 'Rent & Housing'), ('Gym', 3000, 5, 'WEEKLY', 'Health & Fitness')]:
        RecurringTransaction.objects.create(user=user, account=bank, amount=D(amount), type='EXPENSE', category=cat[name], note=note, frequency=every, next_due_date=today + timedelta(days=days))
    month = today.replace(day=1)
    for name, share in [('Food & Dining', '1.25'), ('Transportation', '1.6'), ('Entertainment', '.8'), ('Groceries', '2.2')]:
        spent = sum((r.amount for r in rows if r.category == cat[name] and r.date >= month), D(0))
        Budget.objects.update_or_create(category=cat[name], defaults={'user': user, 'limit': max(D(10000), (spent * D(share) / 1000).quantize(D(1)) * 1000)})
    SavingsGoal.objects.create(user=user, account=saved, name='Laptop', target_amount=D(120000), target_date=today + timedelta(days=150))


def new_visitor():
    """A private throwaway account. Old ones are cleared as new ones are made."""
    User.objects.filter(username__startswith=PREFIX, date_joined__lt=timezone.now() - LIFE, password__startswith='!').delete()
    user = User.objects.create_user(PREFIX + get_random_string(10, 'abcdefghjkmnpqrstuvwxyz23456789'), first_name='Ada')
    fill(user)
    return user


