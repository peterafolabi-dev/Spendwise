from django.conf import settings
from django.utils import timezone
from django.utils.functional import SimpleLazyObject

from . import insight


def social_login_providers(_request):
    return {
        'google_login_enabled': bool(
            settings.GOOGLE_OAUTH_CLIENT_ID and settings.GOOGLE_OAUTH_CLIENT_SECRET
        ),
    }


def sapa(request):
    """The mood of every signed-in page: how many days the money will last. Worked out only if used."""
    def work_out():
        user = getattr(request, 'user', None)
        f = insight.forecast(user, timezone.localdate()) if user is not None and user.is_authenticated else {'days': None}
        return {**f, **insight.mood(f['days'])}
    return {'sapa': SimpleLazyObject(work_out)}
