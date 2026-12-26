import json
from datetime import timedelta
from decimal import Decimal as D

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from .demo import fill, new_visitor
from .models import Account, Category, RecurringTransaction, SavingsGoal, Transaction

PAGES = ['dashboard', 'transaction_list', 'account_list', 'budget_list', 'recurring_list', 'savings_list', 'category_list', 'reports', 'story', 'profile',
         'transaction_create', 'budget_create', 'recurring_create', 'savings_create', 'account_create', 'category_create', 'import_csv']


class AppTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user('ada', password='pw-12345-x')
        self.other = User.objects.create_user('bola', password='pw-12345-x')
        self.account = self.user.accounts.get()
        self.food = self.user.categories.get(name='Food & Dining')
        self.today = timezone.localdate()
        self.client.force_login(self.user)

    def post(self, url, data=None):
        return self.client.post(url, json.dumps(data or {}), content_type='application/json')

    def test_every_page_opens_empty_and_full(self):
        for state in ('empty', 'full'):
            if state == 'full':
                fill(self.user)
            for name in PAGES:
                self.assertEqual(self.client.get(reverse(name)).status_code, 200, f'{name} {state}')

    def test_pages_need_a_login(self):
        for name in PAGES + ['say', 'what_if']:
            self.assertEqual(Client().get(reverse(name)).status_code, 302, name)

    def test_pages_do_not_show_invented_facts(self):
        fill(self.user)
        for name in PAGES:
            page = self.client.get(reverse(name)).content.decode()
            for claim in ('SHA-256', 'Settled', 'Verified', '812 000 0000', 'Connect to live data', 'audited'):
                self.assertNotIn(claim, page, name)

    def test_a_note_cannot_run_as_code(self):
        Transaction.objects.create(user=self.user, account=self.account, amount=D(10), type='EXPENSE', note='"><script>alert(1)</script>')
        for name in ('dashboard', 'transaction_list', 'reports'):
            self.assertNotIn('<script>alert(1)', self.client.get(reverse(name)).content.decode())

    # say it
    def test_say_reads_then_saves_then_undoes(self):
        read = self.post(reverse('say'), {'text': '2k shawarma, 500 okada'}).json()
        self.assertEqual([i['note'] for i in read['items']], ['Shawarma', 'Okada'])
        self.assertFalse(self.user.transactions.exists())
        self.assertEqual(self.post(reverse('say'), {'items': read['items']}).json()['saved'], 2)
        self.assertEqual(self.user.transactions.get(note='Shawarma').category, self.food)
        self.assertEqual(self.post(reverse('say_undo')).json()['removed'], 2)
        self.assertEqual(self.post(reverse('say_undo')).json()['removed'], 0)

    def test_say_refuses_other_peoples_accounts_and_saves_nothing(self):
        good = {'amount': '100', 'type': 'EXPENSE', 'account': self.account.pk, 'category': None, 'note': 'a', 'date': self.today.isoformat()}
        bad = {**good, 'account': self.other.accounts.get().pk}
        self.assertEqual(self.post(reverse('say'), {'items': [good, bad]}).status_code, 400)
        self.assertFalse(Transaction.objects.exists())

    def test_say_handles_nonsense(self):
        for data in ([], {'items': 'x'}, {'items': []}, {'items': [1]}, {'items': [{'amount': 'NaN'}]}):
            self.assertEqual(self.client.post(reverse('say'), json.dumps(data), content_type='application/json').status_code, 400, data)

    def test_what_if(self):
        self.account.starting_balance = D(70000)
        self.account.save()
        Transaction.objects.create(user=self.user, account=self.account, amount=D(7000), type='EXPENSE')
        r = self.client.get(reverse('what_if'), {'amount': '20,000'}).json()
        self.assertEqual((r['days'], r['lost'], r['can']), (43, 20, True))
        self.assertFalse(self.client.get(reverse('what_if'), {'amount': '90000'}).json()['can'])
        self.assertEqual(self.client.get(reverse('what_if'), {'amount': 'x'}).status_code, 400)

    # bills
    def bill(self, **more):
        return RecurringTransaction.objects.create(**{'user': self.user, 'account': self.account, 'amount': D(5000), 'type': 'EXPENSE', 'note': 'Data', 'frequency': 'MONTHLY', 'next_due_date': self.today, **more})

    def test_paying_a_bill_records_it_once_and_moves_it_on(self):
        bill = self.bill()
        data = {'due': bill.next_due_date.isoformat()}
        self.client.post(reverse('recurring_pay', args=[bill.pk]), data)
        self.client.post(reverse('recurring_pay', args=[bill.pk]), data)  # a double tap
        bill.refresh_from_db()
        self.assertEqual(self.user.transactions.filter(note='Data').count(), 1)
        self.assertGreater(bill.next_due_date, self.today)

    def test_nobody_can_pay_someone_elses_bill(self):
        bill = self.bill(user=self.other, account=self.other.accounts.get())
        self.assertEqual(self.client.post(reverse('recurring_pay', args=[bill.pk]), {'due': bill.next_due_date.isoformat()}).status_code, 404)

    # editing
    def test_date_and_amount_can_be_changed(self):
        tx = Transaction.objects.create(user=self.user, account=self.account, amount=D(100), type='EXPENSE')
        day = self.today - timedelta(days=3)
        url = reverse('transaction_update_ajax', args=[tx.pk])
        self.assertEqual(self.post(url, {'date': day.isoformat(), 'amount': '1,250.50'}).status_code, 200)
        tx.refresh_from_db()
        self.assertEqual((tx.date, tx.amount), (day, D('1250.50')))
        self.assertEqual(self.post(url, {'date': 'soon'}).status_code, 400)

    def test_splitting_keeps_the_total(self):
        tx = Transaction.objects.create(user=self.user, account=self.account, amount=D(9000), type='EXPENSE', note='Dinner')
        url = reverse('split_transaction_save', args=[tx.pk])
        self.assertEqual(self.post(url, {'personal_share': 9000}).status_code, 400)
        self.assertEqual(self.post(url, {'personal_share': 3000, 'participants': 'Tunde'}).status_code, 200)
        self.assertEqual(sorted(self.user.transactions.values_list('amount', flat=True)), [D(3000), D(6000)])

    # goals, sessions, demo
    def test_two_goals_do_not_count_the_same_money(self):
        self.account.starting_balance = D(50000)
        self.account.save()
        for n, name in enumerate(('First', 'Second'), 1):
            SavingsGoal.objects.create(user=self.user, account=self.account, name=name, target_amount=D(40000), target_date=self.today + timedelta(days=70 * n))
        goals = self.client.get(reverse('savings_list')).context['goals']
        self.assertEqual([g.plan['saved'] for g in goals], [D(40000), D(10000)])

    def test_signing_out_other_devices_really_does(self):
        phone, stranger = Client(), Client()
        phone.force_login(self.user)
        stranger.force_login(self.other)
        self.client.post(reverse('profile'), {'action': 'revoke_sessions'})
        self.assertEqual(phone.get(reverse('dashboard')).status_code, 302)
        self.assertEqual(self.client.get(reverse('dashboard')).status_code, 200)
        self.assertEqual(stranger.get(reverse('dashboard')).status_code, 200)

    def test_demo_is_private_and_cleaned_up(self):
        old = new_visitor()
        User.objects.filter(pk=old.pk).update(date_joined=timezone.now() - timedelta(days=2))
        keep = User.objects.create_user('demo-real-person', password='pw-12345-x')
        User.objects.filter(pk=keep.pk).update(date_joined=timezone.now() - timedelta(days=2))
        page = Client().post(reverse('try_demo'), follow=True)
        self.assertContains(page, 'sample account')
        self.assertFalse(User.objects.filter(pk=old.pk).exists())
        self.assertTrue(User.objects.filter(pk=keep.pk).exists())
        self.assertEqual(Client().get(reverse('try_demo')).status_code, 405)

    def test_ledger_pages_keep_the_search(self):
        Transaction.objects.bulk_create(Transaction(user=self.user, account=self.account, amount=D(100), type='EXPENSE', note='Okada', date=self.today) for _ in range(61))
        self.assertContains(self.client.get(reverse('transaction_list'), {'q': 'okada'}), 'q=okada&amp;page=2')
