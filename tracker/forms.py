from django import forms
from .models import Account, Category, Transaction, Budget, RecurringTransaction, SavingsGoal

class AccountForm(forms.ModelForm):
    class Meta:
        model = Account
        fields = ['name', 'type', 'starting_balance']
        labels = {'name': 'What do you call it?', 'type': 'What is it?', 'starting_balance': 'Money in it before your first record here (₦)'}

class CategoryForm(forms.ModelForm):
    class Meta:
        model = Category
        fields = ['name', 'type', 'icon']
        labels = {'type': 'Which way does the money go?', 'icon': 'Emoji (optional)'}
        help_texts = {'icon': ''}

class TransactionForm(forms.ModelForm):
    class Meta:
        model = Transaction
        fields = ['type', 'amount', 'note', 'category', 'account', 'date', 'receipt']
        labels = {'type': 'Which way did it go?', 'amount': 'Amount (₦)', 'note': 'What was it?', 'receipt': 'Photo of the receipt (optional)'}
        widgets = {
            'date': forms.DateInput(format='%Y-%m-%d', attrs={'type': 'date'}),
            'note': forms.TextInput(attrs={'maxlength': 200}),
            'amount': forms.NumberInput(attrs={'inputmode': 'decimal', 'step': '0.01', 'min': '0.01'}),
        }
    
    def __init__(self, *args, **kwargs):
        user = kwargs.pop('user', None)
        super().__init__(*args, **kwargs)
        if user:
            self.fields['account'].queryset = Account.objects.filter(user=user)
            self.fields['category'].queryset = Category.objects.filter(user=user)

class BudgetForm(forms.ModelForm):
    class Meta:
        model = Budget
        fields = ['category', 'limit', 'alerts_enabled', 'alert_threshold']
        labels = {'category': 'Budget for', 'limit': 'The most to spend in a month (₦)', 'alerts_enabled': 'Warn me before it finishes', 'alert_threshold': 'Warn me at'}

    def __init__(self, *args, **kwargs):
        user = kwargs.pop('user', None)
        super().__init__(*args, **kwargs)
        if user:
            self.fields['category'].queryset = Category.objects.filter(user=user, type='EXPENSE')

class RecurringTransactionForm(forms.ModelForm):
    class Meta:
        model = RecurringTransaction
        fields = ['type', 'note', 'amount', 'frequency', 'next_due_date', 'category', 'account']
        labels = {'type': 'Which way does it go?', 'amount': 'Amount (₦)', 'note': 'What is it?', 'frequency': 'How often?', 'next_due_date': 'Next date'}
        widgets = {
            'next_due_date': forms.DateInput(format='%Y-%m-%d', attrs={'type': 'date'}),
            'note': forms.TextInput(attrs={'maxlength': 200, 'placeholder': 'Rent, Netflix, salary'}),
            'amount': forms.NumberInput(attrs={'inputmode': 'decimal', 'step': '0.01', 'min': '0.01'}),
        }

    def __init__(self, *args, **kwargs):
        user = kwargs.pop('user', None)
        super().__init__(*args, **kwargs)
        if user:
            self.fields['account'].queryset = Account.objects.filter(user=user)
            self.fields['category'].queryset = Category.objects.filter(user=user)

class SavingsGoalForm(forms.ModelForm):
    class Meta:
        model = SavingsGoal
        fields = ['name', 'target_amount', 'target_date', 'account']
        labels = {'name': 'What are you saving for?', 'target_amount': 'How much does it cost? (₦)', 'target_date': 'When do you want it?', 'account': 'Which account holds the savings?'}
        help_texts = {'account': 'Whatever is in this account counts as saved.'}
        widgets = {
            'target_date': forms.DateInput(format='%Y-%m-%d', attrs={'type': 'date'}),
        }

    def __init__(self, *args, **kwargs):
        user = kwargs.pop('user', None)
        super().__init__(*args, **kwargs)
        if user:
            savings_accs = Account.objects.filter(user=user, type='SAVINGS')
            if savings_accs.exists():
                self.fields['account'].queryset = savings_accs
            else:
                self.fields['account'].queryset = Account.objects.filter(user=user)
