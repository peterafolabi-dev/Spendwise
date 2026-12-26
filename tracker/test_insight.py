from datetime import date, timedelta
from decimal import Decimal as D

from django.contrib.auth.models import User
from django.test import SimpleTestCase, TestCase

from . import insight
from .models import Account, Budget, Category, RecurringTransaction, SavingsGoal, Transaction

TODAY = date(2026, 12, 26)  # a Saturday


class Base(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('ada', password='x')
        self.bank = Account.objects.create(user=self.user, name='GTBank', type='BANK', starting_balance=D('100000'))
        Account.objects.filter(user=self.user).exclude(pk=self.bank.pk).delete()

    def cat(self, name):
        return Category.objects.filter(user=self.user, name=name).first()

    def spend(self, amount, ago=0, category=None, note='', kind='EXPENSE'):
        return Transaction.objects.create(user=self.user, account=self.bank, amount=D(amount), type=kind, note=note,
                                          category=self.cat(category) if category else None, date=TODAY - timedelta(days=ago))


class DateTests(SimpleTestCase):
    def test_monthly_bill_on_the_31st_comes_back_to_the_31st(self):
        rule = RecurringTransaction(frequency='MONTHLY', next_due_date=date(2027, 1, 31))
        self.assertEqual(insight.due_dates(rule, date(2027, 1, 1), date(2027, 4, 1)), [date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31)])

    def test_overdue_bill_counts_once_today_then_carries_on(self):
        rule = RecurringTransaction(frequency='WEEKLY', next_due_date=TODAY - timedelta(days=16))
        self.assertEqual(insight.due_dates(rule, TODAY, TODAY + timedelta(days=8)), [TODAY, TODAY + timedelta(days=5)])


class ForecastTests(Base):
    def test_counts_the_days_until_money_runs_out(self):
        for n in range(30):
            self.spend('1000', ago=n)
        f = insight.forecast(self.user, TODAY)
        self.assertEqual((f['balance'], f['burn'], f['days']), (D('70000'), D('1000'), 70))

    def test_a_purchase_brings_the_day_closer(self):
        for n in range(30):
            self.spend('1000', ago=n)
        self.assertEqual(insight.forecast(self.user, TODAY, extra=D('20000'))['days'], 50)

    def test_scheduled_bill_is_not_counted_twice(self):
        for n in range(30):
            self.spend('1000', ago=n)
        self.spend('10000', ago=10, category='Rent & Housing')
        RecurringTransaction.objects.create(user=self.user, account=self.bank, amount=D('10000'), type='EXPENSE', category=self.cat('Rent & Housing'),
                                            frequency='MONTHLY', next_due_date=TODAY + timedelta(days=20))
        f = insight.forecast(self.user, TODAY)
        self.assertEqual(f['burn'], D('1000'))
        self.assertEqual(f['days'], 50)  # 60,000 less one 10,000 bill on day 20 leaves 50 days; the next bill is day 51

    def test_scheduled_income_can_keep_sapa_away(self):
        for n in range(30):
            self.spend('1000', ago=n)
        RecurringTransaction.objects.create(user=self.user, account=self.bank, amount=D('50000'), type='INCOME', frequency='MONTHLY', next_due_date=TODAY + timedelta(days=5))
        self.assertIsNone(insight.forecast(self.user, TODAY)['days'])

    def test_one_day_of_records_is_not_treated_as_a_habit(self):
        self.spend('7000')
        self.assertEqual(insight.daily_spend(self.user, TODAY), D('1000'))

    def test_new_user_has_nothing_to_forecast(self):
        self.bank.starting_balance = 0
        self.bank.save()
        self.assertFalse(insight.forecast(self.user, TODAY)['has_records'])


class ReaderTests(Base):
    def read(self, text):
        return [(int(i['amount']), i['note'], i['category'].name if i['category'] else None, i['date']) for i in insight.Reader(self.user, TODAY).read(text)]

    def test_reads_several_things_from_one_sentence(self):
        self.assertEqual(self.read('2k shawarma, 500 okada'), [(2000, 'Shawarma', 'Food & Dining', TODAY), (500, 'Okada', 'Transportation', TODAY)])

    def test_works_without_commas_in_either_order(self):
        want = [(2000, 'Shawarma', 'Food & Dining', TODAY), (500, 'Okada', 'Transportation', TODAY)]
        self.assertEqual(self.read('2k shawarma 500 okada'), want)
        self.assertEqual(self.read('shawarma 2k okada 500'), want)

    def test_understands_days(self):
        self.assertEqual(self.read('bought data for 1,500 yesterday')[0], (1500, 'Data', 'Utilities', TODAY - timedelta(days=1)))
        self.assertEqual(self.read('3k fuel on Friday')[0][3], date(2026, 12, 25))
        self.assertEqual(self.read('3k fuel 3 days ago')[0][::3], (3000, date(2026, 12, 23)))

    def test_quantity_is_not_the_price(self):
        self.assertEqual(self.read('2 shawarma for 3.5k')[0][:2], (3500, '2 shawarma'))

    def test_income(self):
        item = insight.Reader(self.user, TODAY).read('received 50k from client')[0]
        self.assertEqual((item['type'], item['amount']), ('INCOME', D('50000')))
        kinds = [(i['type'], i['note'], i['category'].name) for i in insight.Reader(self.user, TODAY).read('2k shawarma and got 50k from client')]
        self.assertEqual(kinds, [('EXPENSE', 'Shawarma', 'Food & Dining'), ('INCOME', 'Client', 'Freelance')])
        self.assertEqual(insight.Reader(self.user, TODAY).read('got shoes for 5k')[0]['type'], 'EXPENSE')

    def test_learns_from_past_notes(self):
        self.spend('5000', category='Health & Fitness', note='Mama Nkechi')
        self.assertEqual(self.read('2k mama nkechi')[0][2], 'Health & Fitness')

    def test_nothing_to_read(self):
        self.assertEqual(self.read('hello there'), [])
        self.assertEqual(self.read(''), [])

    def test_naming_an_account(self):
        opay = Account.objects.create(user=self.user, name='Opay', type='BANK')
        item = insight.Reader(self.user, TODAY).read('₦1200 bread from opay')[0]
        self.assertEqual((item['account'], item['note']), (opay, 'Bread'))


class NoticedTests(Base):
    def titles(self):
        return ' | '.join(f['title'] for f in insight.noticed(self.user, TODAY, limit=20))

    def test_quiet_records_make_no_noise(self):
        self.spend('3000')
        self.assertEqual(insight.noticed(self.user, TODAY), [])

    def test_a_jump_is_reported_with_both_numbers(self):
        for n in range(30):
            self.spend('3000', ago=n, category='Groceries')
            self.spend('2000', ago=n + 30, category='Groceries')
        self.assertIn('Groceries is up 50%', self.titles())

    def test_no_comparison_without_a_full_earlier_month(self):
        for n in range(35):
            self.spend('3000', ago=n, category='Groceries')
        self.assertNotIn('is up', self.titles())

    def test_finds_a_bill_nobody_scheduled(self):
        for ago in (5, 35, 66):
            self.spend('4400', ago=ago, category='Entertainment', note='Netflix')
        for ago in (5, 20, 35):
            self.spend('3500' if ago != 20 else '2500', ago=ago, category='Food & Dining', note='Shawarma')
        self.assertIn('Netflix looks like a monthly bill', self.titles())
        self.assertNotIn('Shawarma looks', self.titles())

    def test_flags_an_impossible_balance(self):
        self.spend('150000')
        self.assertIn('GTBank is at −₦50,000', self.titles())


class PlanTests(Base):
    def test_budget_finish_date(self):
        Budget.objects.create(user=self.user, category=self.cat('Groceries'), limit=D('30000'))
        self.spend('26000', ago=3, category='Groceries')
        b = insight.budget_pace(self.user, TODAY)[0]
        self.assertEqual((b.left, b.finish), (D('4000'), date(2026, 12, 30)))

    def test_goal_needs_a_weekly_amount(self):
        goal = SavingsGoal(target_amount=D('800000'), target_date=TODAY + timedelta(days=70))
        plan = insight.goal_plan(goal, D('100000'), TODAY)
        self.assertEqual((plan['weekly'], plan['percent']), (D('70000'), 12))

    def test_running_month_is_compared_with_the_same_days(self):
        self.spend('1000', ago=0)
        Transaction.objects.create(user=self.user, account=self.bank, amount=D('500'), type='EXPENSE', date=date(2026, 11, 26))
        Transaction.objects.create(user=self.user, account=self.bank, amount=D('9000'), type='EXPENSE', date=date(2026, 11, 28))
        report = insight.month_report(self.user, date(2026, 12, 1), TODAY)
        self.assertEqual((report['old_spent'], report['change']), (D('500'), 100))
