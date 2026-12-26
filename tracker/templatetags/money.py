from decimal import Decimal, InvalidOperation

from django import template
from django.utils.html import format_html

register = template.Library()


def _text(value, sign=False, places=None):
    try:
        number = Decimal(str(value or 0))
    except InvalidOperation:
        return ''
    if places is None:
        places = 0 if number == number.to_integral_value() else 2
    mark = '−' if number < 0 else ('+' if sign and number > 0 else '')
    return f'{mark}₦{abs(number):,.{places}f}'


@register.filter
def naira(value):
    """₦1,250 that blurs when the user hides amounts."""
    return format_html('<span class="n">{}</span>', _text(value))


@register.filter
def round_naira(value):
    return format_html('<span class="n">{}</span>', _text(value, places=0))


@register.filter
def flow(tx):
    """A signed amount for a transaction or a schedule."""
    return format_html('<span class="n">{}</span>', _text(tx.amount if tx.type == 'INCOME' else -tx.amount, sign=True))


@register.filter
def kobo(value):
    return _text(value, places=2)


@register.filter
def positive(value):
    return abs(value)
