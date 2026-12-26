from django.contrib.auth.models import User
from django.core.management.base import BaseCommand

from tracker.demo import fill


class Command(BaseCommand):
    help = 'Creates (or resets) the demo user with two months of sample records'

    def handle(self, *args, **kwargs):
        User.objects.filter(username='demo').delete()
        fill(User.objects.create_user(username='demo', password='demo12345', first_name='Ada'))
        self.stdout.write(self.style.SUCCESS('Demo ready: demo / demo12345'))
